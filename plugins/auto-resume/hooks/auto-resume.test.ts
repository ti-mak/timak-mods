import { expect, mock, test } from 'claude-code/testing'

const T0 = Date.parse('2026-12-10T12:00:00Z')
const RESET = Date.parse('2026-12-10T15:00:00Z')

function engine(on: any, opts: { resetsAt?: string } = {}) {
  const clock = mock.clock(on, { now: T0 })
  const sent: string[] = []
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.usage', () => ({
    value: {
      startedAt: T0,
      context: {},
      rateLimits: opts.resetsAt ? [{ kind: 'five_hour', percentUsed: 100, resetsAt: opts.resetsAt }] : [],
    },
  }))
  on('prompt.submit', (_: any, e: any) => {
    sent.push(e.text)
    return { text: e.text }
  })
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('classic.StopFailure', () => ({}))
  return { clock, sent }
}

test('a limit stop resumes 2 minutes after the reset, not before', async ($, on) => {
  const { clock, sent } = engine(on, { resetsAt: new Date(RESET).toISOString() })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.classic.StopFailure({ error: 'rate_limit' } as any)

  await clock.set(RESET + 60_000)
  expect(sent.length).toBe(0)
  await clock.set(RESET + 2 * 60_000 + 1)
  expect(sent.length).toBe(1)
  expect(sent[0]).toContain('usage limit has reset')
})

test('with no reset time known, it tries again in 30 minutes', async ($, on) => {
  const { clock, sent } = engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.classic.StopFailure({ error: 'rate_limit' } as any)
  await clock.advance(29 * 60_000)
  expect(sent.length).toBe(0)
  await clock.advance(2 * 60_000)
  expect(sent.length).toBe(1)
})

test('other errors do nothing', async ($, on) => {
  const { clock, sent } = engine(on, { resetsAt: new Date(RESET).toISOString() })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.classic.StopFailure({ error: 'server_error' } as any)
  await clock.advance(24 * 3600_000)
  expect(sent.length).toBe(0)
})

test('a message from the person cancels the pending resume', async ($, on) => {
  const { clock, sent } = engine(on, { resetsAt: new Date(RESET).toISOString() })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.classic.StopFailure({ error: 'rate_limit' } as any)
  await $.prompt.submit({ text: 'never mind' } as any)
  await clock.advance(24 * 3600_000)
  expect(sent).toEqual(['never mind'])
})
