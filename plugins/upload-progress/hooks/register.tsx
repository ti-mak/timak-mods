// A progress bar above the prompt for every `gh release upload` (or `gh release create`) running on this Mac,
// whoever started it. gh itself reports nothing while it sends, so macOS is asked how many bytes the
// process has sent (nettop) and which file it has open (lsof). Nothing is sent anywhere.
import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Upload } from '../types'

const uploads = atom({ plugin: 'upload-progress', key: 'uploads' } as const, [])

const POLL_MS = 1500
const KEEP_FINISHED_MS = 20000
const SPEED_WINDOW_MS = 15000
const OVERHEAD = 1.03 // measured: what goes over the network is about 3% more than the file

// One line per running upload: pid, bytes sent so far, command line.
const LIST = `for p in $(/usr/bin/pgrep -f '^([^ ]*/)?gh release (upload|create) '); do
  b=$(/usr/bin/nettop -P -n -L1 -x -J bytes_out -p "$p" 2>/dev/null | /usr/bin/awk -F, 'NR==2{print $2}')
  printf '%s\\t%s\\t%s\\n' "$p" "\${b:-0}" "$(/bin/ps -o args= -p "$p")"
done`

// The largest regular file the process has open for upload, with the files of the same version beside it.
const FILE = `f=$(/usr/sbin/lsof -a -p "$1" -d 3-60 -F tsn 2>/dev/null | /usr/bin/awk '/^t/{t=$0} /^s/{s=substr($0,2)} /^n/{if(t=="tREG"&&s+0>m){m=s+0;n=substr($0,2)} s=0} END{if(n)print m"\\t"n}')
[ -n "$f" ] && printf '%s\\n' "$f" && /bin/ls "$(/usr/bin/dirname "$(printf '%s' "$f" | /usr/bin/cut -f2)")"`

const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`

/** "ScoutAI-v3.8.2-mac-intel.zip" -> "ScoutAI-v3.8.2": files that start alike belong to one release. */
export const versionOf = (name: string) => /^.*?v?\d+(?:\.\d+)+/.exec(name)?.[0] ?? null

export function timeLeft(seconds: number) {
  if (seconds < 60) return 'under a minute left'
  const m = Math.round(seconds / 60)
  return `about ${m} minute${m === 1 ? '' : 's'} left`
}

type Tracked = { upload: Upload; samples: { at: number; sent: number }[]; endedAt: number | null }

export const register: Register = on => {
  const tracked = new Map<number, Tracked>()
  let isPolling = false

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await update($, uploads, () => []) // nothing left over from before a reload

    const identify = async (pid: number, args: string): Promise<Upload | null> => {
      const { stdout } = await $.process.run(['/bin/sh', '-c', FILE, 'sh', String(pid)])
      const [first, ...names] = stdout.split('\n').filter(Boolean)
      if (!first) return null // gh has not opened the file yet
      const tab = first.indexOf('\t')
      const file = first.slice(tab + 1).split('/').pop() ?? ''
      const version = versionOf(file)
      const family = version ? names.filter(n => versionOf(n) === version).sort() : [file]
      return {
        pid, file, size: Number(first.slice(0, tab)), sent: 0, speed: 0, phase: 'sending',
        repo: /(?:-R|--repo)[ =](\S+)/.exec(args)?.[1] ?? '',
        index: Math.max(1, family.indexOf(file) + 1), count: Math.max(1, family.length),
      }
    }

    const poll = async () => {
      if (isPolling) return
      isPolling = true
      try {
        const now = await $.clock.now()
        const { stdout } = await $.process.run(['/bin/sh', '-c', LIST])
        const running = new Set<number>()
        for (const line of stdout.split('\n').filter(Boolean)) {
          const [p, b, args = ''] = line.split('\t')
          const pid = Number(p)
          running.add(pid)
          let t = tracked.get(pid)
          if (!t) {
            const upload = await identify(pid, args)
            if (!upload) continue
            t = { upload, samples: [], endedAt: null }
            tracked.set(pid, t)
          }
          const sent = Math.max(t.upload.sent, Number(b) || 0)
          t.samples = [...t.samples.filter(s => now - s.at <= SPEED_WINDOW_MS), { at: now, sent }]
          const oldest = t.samples[0]
          const speed = oldest && now - oldest.at >= 2000 ? ((sent - oldest.sent) * 1000) / (now - oldest.at) : 0
          t.upload = { ...t.upload, sent, speed }
        }
        for (const [pid, t] of tracked) {
          if (running.has(pid)) continue
          if (t.endedAt === null) {
            t.endedAt = now
            t.upload = { ...t.upload, speed: 0, phase: t.upload.sent >= t.upload.size ? 'sent' : 'stopped' }
          }
          // A finished file makes way for the next one at once, or goes away by itself.
          if (running.size > 0 || now - t.endedAt > KEEP_FINISHED_MS) tracked.delete(pid)
        }
        const shown = [...tracked.values()].map(t => t.upload)
        const before = await read($, uploads)
        if (JSON.stringify(shown) !== JSON.stringify(before)) await update($, uploads, () => shown)
      } catch {
        // Not a Mac, or a tool is missing: no bar.
      } finally {
        isPolling = false
      }
    }

    await $.clock.every(POLL_MS, poll)
    return started
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const list = await read($, uploads)
    if (e.props.hasSurvey || list.length === 0) return next(e)
    const { Box, Progress, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="column">
        {list.map(u => {
          const which = u.count > 1 ? ` (file ${u.index} of ${u.count})` : ''
          const to = u.repo ? ` to ${u.repo}` : ''
          if (u.phase === 'sent') return <Text color="success">Uploaded {u.file}{which}{to}</Text>
          const real = u.sent / OVERHEAD
          if (u.phase === 'stopped') return <Text color="warning">Upload stopped: {u.file}{which}, {mb(real)} of {mb(u.size)} sent</Text>
          const sent = Math.min(real, u.size * 0.99) // never full before gh itself is done
          const detail = [
            `${Math.floor((sent / u.size) * 100)}%`,
            `${mb(sent)} of ${mb(u.size)}`,
            u.speed > 0 ? `${mb(u.speed / OVERHEAD)}/s` : '',
            real >= u.size * 0.99 ? 'finishing' : u.speed > 1000 ? timeLeft(((u.size - sent) * OVERHEAD) / u.speed) : '',
          ].filter(Boolean).join(' · ')
          return (
            <Box flexDirection="column">
              <Progress label={`Uploading ${u.file}${which}${to}`} value={sent} max={u.size} valueText={detail} />
            </Box>
          )
        })}
      </Box>
    )
  })
}
