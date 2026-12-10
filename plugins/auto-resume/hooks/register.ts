import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Pending } from '../types'

const pending = atom({ plugin: 'auto-resume', key: 'pending' } as const, null as Pending | null)

const BUFFER_MS = 2 * 60_000 // wait 2 minutes past the reset, to be safe
const FALLBACK_MS = 30 * 60_000 // reset time unknown: try again in 30 minutes
const MAX_TRIES = 12 // stop after this many refused tries in a row
export const RESUME_TEXT =
  'The usage limit has reset. Carry on with the task you were doing when the limit stopped you, from where you left off.'

let timer: { cancel: () => void } | undefined
let isOurs = false

async function clear($: EngineInterface) {
  timer?.cancel()
  timer = undefined
  $.ui.status(undefined)
  await update($, pending, () => null)
}

async function arm($: EngineInterface, p: Pending) {
  timer?.cancel()
  await update($, pending, () => p)
  const wait = Math.max(0, p.at - (await $.clock.now()))
  const when = new Date(p.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  $.ui.status(`Auto-resume at ${when}`)
  timer = $.clock.after(wait, () => {
    timer = undefined
    $.ui.status(undefined)
    isOurs = true
    void $.prompt.submit({ text: RESUME_TEXT })
  })
}

async function resetTime($: EngineInterface, now: number) {
  const { rateLimits } = await $.session.usage()
  const resets = rateLimits
    .filter(w => w.percentUsed >= 100 && w.resetsAt)
    .map(w => Date.parse(w.resetsAt as string))
    .filter(t => t > now)
  return resets.length ? Math.max(...resets) + BUFFER_MS : now + FALLBACK_MS
}

async function onLimit($: EngineInterface) {
  const tries = ((await read($, pending))?.tries ?? 0) + 1
  if (tries > MAX_TRIES) {
    await clear($)
    $.ui.toast('Auto-resume gave up after several tries. Send a message to carry on.')
    return
  }
  const now = await $.clock.now()
  await arm($, { at: await resetTime($, now), tries })
}

export const register: Register = on => {
  timer = undefined
  isOurs = false

  // A reload or restart forgets timers: set one again from what was saved.
  on('session.start', async ($, e, next) => {
    const r = await next(e)
    try {
      const p = await read($, pending)
      if (p) await arm($, p)
    } catch {
      // nothing saved to pick up
    }
    return r
  })

  // The usage limit stopped the chat: wait for the reset, then carry on.
  on('classic.StopFailure', async ($, e, next) => {
    const r = await next(e)
    if (e.error !== 'rate_limit') return r
    try {
      await onLimit($)
    } catch {
      $.ui.toast('Auto-resume could not set a timer. Send a message once the limit resets.')
    }
    return r
  })

  // Someone else sent a message: they took over, so stand down.
  on('prompt.submit', async ($, e, next) => {
    try {
      if (isOurs) isOurs = false
      else if (timer || (await read($, pending))) await clear($)
    } catch {
      // never hold up a message because of this mod
    }
    return next(e)
  })

  // A turn that got an answer means the limit is past.
  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    try {
      if (e.reason === 'answer' && (await read($, pending))) await clear($)
    } catch {
      // leave it
    }
    return r
  })
}
