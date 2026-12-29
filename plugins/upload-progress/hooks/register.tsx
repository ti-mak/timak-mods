// A progress bar above the prompt for everything a command run by Claude uploads or downloads, and for every
// `gh release upload` on this Mac, whoever started it. Most tools say nothing to Claude while they work, so
// macOS is asked how many bytes each process has moved (nettop) and which files it has open (lsof). The
// buttons under a bar use signals every program obeys: STOP freezes it, CONT lets it go on, TERM ends it.
import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Asking, Transfer, View } from '../types'

const transfers = atom({ plugin: 'upload-progress', key: 'transfers' } as const, [])
const asking = atom({ plugin: 'upload-progress', key: 'asking' } as const, null as Asking)
const view = atom({ plugin: 'upload-progress', key: 'view' } as const, 'short' as View)

const POLL_MS = 1500
const KEEP_FINISHED_MS = 20000
const SPEED_WINDOW_MS = 15000
const IDLE_MS = 12000 // a command that moves nothing for this long has gone on to other work
const OVERHEAD = 1.03 // measured: what goes over the network is about 3% more than the file
const SHOW_FROM = 500_000 // less than this is a web request, not a transfer
const SHOW_OTHER_FROM = 3_000_000 // the same for programs this file does not know

// What several transfers come to, in one line: "3 transfers · ↓ 6.4 MB/s · ↑ 1.2 MB/s · 1 paused".
export const sum = (list: readonly Transfer[]) => {
  const speed = (direction: Transfer['direction']) => list.reduce((all, t) => all + (t.phase === 'moving' && t.direction === direction ? t.speed : 0), 0)
  const [down, up] = [speed('down'), speed('up')]
  const count = (phase: Transfer['phase']) => list.filter(t => t.phase === phase).length
  return [
    `${list.length} ${list.length === 1 ? 'transfer' : 'transfers'}`,
    down > 1000 ? `↓ ${mb(down)}/s` : '',
    up > 1000 ? `↑ ${mb(up)}/s` : '',
    ...(['paused', 'finished', 'stopped', 'cancelled'] as const).map(phase => (count(phase) ? `${count(phase)} ${phase}` : '')),
  ].filter(Boolean).join(' · ')
}

// The line under the message box while the bars are hidden: how many there are, and the way back.
const noteOf = (list: readonly Transfer[]) => {
  const stopped = list.filter(t => t.phase === 'stopped').length
  return `${list.length} ${list.length === 1 ? 'transfer' : 'transfers'} hidden${stopped ? ` (${stopped} stopped)` : ''} · type /transfers to show`
}

// Every process under a command Claude runs (its shells start from ~/.claude/shell-snapshots), every gh
// release upload, and the pids given: pid, parent, bytes in, bytes out, state (T: frozen), the shell Claude
// runs the whole command in (0: none), command line. -t external leaves out
// traffic inside this Mac, such as a local web server's.
const LIST = `{ /usr/bin/nettop -P -n -L1 -x -t external -J bytes_in,bytes_out 2>/dev/null | /usr/bin/awk -F, 'NR>1{p=$1; sub(/.*\\./,"",p); print "N", p, $(NF-2), $(NF-1)}'; /bin/ps -axww -o pid=,ppid=,state=,args=; } | /usr/bin/awk -v keep=" $* " '
$1=="N" {i[$2]=$3; o[$2]=$4; next}
/^ *[0-9]+ +[0-9]+ +[^ ]+ +[^ ]/ {
  p=$1; up[p]=$2; st[p]=substr($3,1,1); a=$0; sub(/^ *[0-9]+ +[0-9]+ +[^ ]+ +/,"",a); gsub(/\\t/," ",a); args[p]=substr(a,1,1500)
  if (a ~ /^([^ ]*\\/)?(zsh|bash|sh) .*\\.claude\\/shell-snapshots\\//) shell[p]=1
  else if (a ~ /^([^ ]*\\/)?gh release (upload|create) / || index(keep," " p " ")) mine[p]=1
}
END {
  for (p in up) { if (shell[p]) continue; q=p; n=0; ok=0; root=0; while (q>1 && n++<40) { if (mine[q]) ok=1; if (shell[q] && !shell[up[q]]) { ok=1; root=q; break } q=up[q] } if (ok) print p "\\t" up[p] "\\t" i[p]+0 "\\t" o[p]+0 "\\t" st[p] "\\t" root "\\t" args[p] }
}'`

// The regular files these processes have open: access (r, w, u), size, path. -nP: without it lsof looks up
// the name of every address, which took 24 seconds.
const FILES = `/usr/sbin/lsof -nPw -a -p "$1" -d 3-60 -F atsn 2>/dev/null | /usr/bin/awk '/^f/{a="";t="";s=0} /^a/{a=substr($0,2)} /^t/{t=$0} /^s/{s=substr($0,2)} /^n/{if(t=="tREG")print a"\\t"s"\\t"substr($0,2)}'`
// Signals a process and everything under it: $1 pause, resume or end; $2 the process; $3 its command line as
// last seen, so that a number macOS has since given to another program is left alone; $4 the shell to end
// instead, with all it runs. Prints ok, gone, or refused.
const ACT = `t=$2
a=$(/bin/ps -ww -o args= -p "$2" 2>/dev/null | /usr/bin/awk 'NR==1{gsub(/\\t/," "); print substr($0,1,1500)}')
[ -n "$a" ] && [ "$a" = "$3" ] || { echo gone; exit 0; }
if [ "\${4:-0}" -gt 1 ]; then
  t=$4
  /bin/ps -ww -o args= -p "$t" | /usr/bin/grep -q '\\.claude/shell-snapshots/' || { echo gone; exit 0; }
fi
pids=$(/bin/ps -ax -o pid=,ppid= | /usr/bin/awk -v t="$t" '{up[$1]=$2} END{print t; for(p in up){q=up[p];n=0;while(q>1&&n++<40){if(q==t){print p;break}q=up[q]}}}')
case "$1" in
  pause) kill -STOP $pids 2>/dev/null ;;
  resume) kill -CONT $pids 2>/dev/null ;;
  end) kill -TERM $pids 2>/dev/null; r=$?; kill -CONT $pids 2>/dev/null; n=0
    while kill -0 $pids 2>/dev/null && [ $n -lt 10 ]; do sleep 0.2; n=$((n+1)); done
    for p in $pids; do kill -0 $p 2>/dev/null && kill -KILL $p 2>/dev/null; done; [ $r = 0 ] ;;
esac && echo ok || echo refused`
const BESIDE = `/bin/ls "$(/usr/bin/dirname "$1")"`
const SIZE_OF = `/usr/bin/stat -f %z "$1" 2>/dev/null`
// Asks the site being downloaded from how big the file is, without fetching it.
const ASK_SITE = `/usr/bin/curl -sIL --proto '=http,https' --max-time 10 --url "$1" | /usr/bin/awk 'tolower($1)~/^http/{n=0} tolower($1)=="content-length:"{n=$2+0} END{print n}'`
const ASK_GITHUB = `PATH="$PATH:/opt/homebrew/bin:/usr/local/bin" gh release view "$1" -R "$2" --json assets --jq '.assets[]|"\\(.size)\\t\\(.name)"'`

const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`
const base = (path: string) => path.split('/').pop() ?? ''

/** "ScoutAI-v3.8.2-mac-intel.zip" -> "ScoutAI-v3.8.2": files that start alike belong to one release. */
export const versionOf = (name: string) => /^.*?v?\d+(?:\.\d+)+/.exec(name)?.[0] ?? null

export function timeLeft(seconds: number) {
  if (seconds < 60) return 'under a minute left'
  const m = Math.round(seconds / 60)
  return `about ${m} minute${m === 1 ? '' : 's'} left`
}

export type Command = {
  /** What to call it when it has no one file. Never holds the rest of the command line: that can hold keys. */
  name: string
  place: string
  /** Undefined: whichever way more bytes go. */
  direction?: 'up' | 'down'
  /** Moves one file at a time, which can be named and measured. */
  isOneFile: boolean
  isKnown: boolean
  isRelease?: boolean
  url?: string
  release?: { tag: string; repo: string }
}

const INSTALLERS = /^(i|install|ci|add|update|upgrade|up|reinstall|fetch|sync|download|pull|publish)$/
const DOWN_TOOLS = /^(npm|pnpm|yarn|bun|pip3?|uv|poetry|brew|gem|cargo|composer|go|ollama|hf|huggingface-cli|playwright)$/
// Anything that signs in or sends something: the site is then not asked for the size.
const PRIVATE_CURL = /\s(-[a-zA-Z]*[HudFTXbKE]|--(header|user|data\S*|form\S*|json|upload-file|request|cookie|config|cert|key|oauth2\S*|netrc\S*|proxy\S*|post\S*|body\S*|method|password|http-\S+))(\s|=|$|(?<=\s-[a-zA-Z]*[HudFTXbKE])\S)/

/** What a command line moves, from its program and first words only. */
export function describe(args: string): Command {
  const words = args.trim().split(/\s+/)
  let program = base(words.shift() ?? '')
  if (/^(node|python[\d.]*|Python|ruby|perl|deno)$/.test(program)) {
    while (words[0]?.startsWith('-') && words[0] !== '-m' && words[0] !== '-c' && words[0] !== '-e') words.shift()
    if (words[0] === '-c' || words[0] === '-e' || !words[0]) return { name: `a ${program} script`, place: '', isOneFile: false, isKnown: false }
    if (words[0] === '-m') words.shift()
    program = base(words.shift() ?? '').replace(/(-cli)?\.(c?js|mjs|rb)$/, '')
  }
  if (program === 'git') while (words[0]?.startsWith('-')) words.splice(0, /^-[Cc]$/.test(words[0]) ? 2 : 1)
  const [first = '', second = ''] = words.filter(w => !w.startsWith('-'))
  const url = /(?:^|\s)(https?:\/\/[^\s'"]+)/.exec(words.join(' '))?.[1]
  let host = ''
  try { host = url ? new URL(url).hostname : '' } catch { /* not a web address after all */ }
  const repo = /(?:-R|--repo)[ =](\S+)/.exec(args)?.[1] ?? ''

  if (program === 'gh') {
    if (first === 'release' && /^(upload|create)$/.test(second)) return { name: 'release', place: repo, direction: 'up', isOneFile: true, isKnown: true, isRelease: true }
    if (first === 'release' && second === 'download') {
      const tag = words[words.indexOf('download') + 1] ?? ''
      return { name: 'release files', place: repo, direction: 'down', isOneFile: true, isKnown: true, ...(repo && tag && !tag.startsWith('-') ? { release: { tag, repo } } : {}) }
    }
    if (/^(run|repo)$/.test(first) && /^(download|clone)$/.test(second)) return { name: `gh ${first} ${second}`, place: repo, direction: 'down', isOneFile: false, isKnown: true }
  }
  if (program === 'git' && /^(clone|fetch|pull|push|lfs|submodule)$/.test(first))
    return { name: `git ${first}`, place: host, ...(first === 'lfs' ? {} : { direction: first === 'push' ? 'up' as const : 'down' as const }), isOneFile: false, isKnown: true }
  if (program === 'curl' || program === 'wget') {
    const line = ` ${words.join(' ')}`
    const isUp = /\s(-T|--upload-file|-F|--form|--data-binary|--post-file)(\s|=|\S)/.test(line)
    let file = ''
    try { file = url ? decodeURIComponent(base(new URL(url).pathname)) : '' } catch { /* odd characters: no name */ }
    const isOpen = url && !isUp && !PRIVATE_CURL.test(line) && !/\/\/[^/]*@/.test(url) && line.split(/https?:\/\//).length === 2
    return { name: file || host || program, place: host, ...(isUp ? { direction: 'up' as const } : {}), isOneFile: true, isKnown: true, ...(isOpen ? { url } : {}) }
  }
  if (/^(scp|rsync|sftp|aria2c|yt-dlp)$/.test(program)) return { name: program, place: '', ...(/^(aria2c|yt-dlp)$/.test(program) ? { direction: 'down' as const } : {}), isOneFile: true, isKnown: true }
  if (DOWN_TOOLS.test(program) && (INSTALLERS.test(first) || (program === 'yarn' && !first) || (program === 'uv' && first === 'pip')))
    return { name: `${program} ${first}`.trim(), place: '', direction: first === 'publish' ? 'up' : 'down', isOneFile: false, isKnown: true }
  if (/^(rclone|aws|gsutil|gcloud|vercel|netlify|wrangler|firebase)$/.test(program)) return { name: program, place: '', isOneFile: false, isKnown: true }
  return { name: program || 'a command', place: '', isOneFile: false, isKnown: false }
}

type Process = { pid: number; parent: number; bytesIn: number; bytesOut: number; state: string; root: number; args: string }
type Tracked = {
  command: Command
  /** The command line, to know the process again before a signal is sent. Never shown. */
  args: string
  isCancelled: boolean
  transfer: Transfer
  pids: number[]
  /** Last counts by process: a closed connection can make them fall, so only rises are added up. */
  last: Map<number, [number, number]>
  moved: [number, number]
  path: string
  sizes: Map<string, number> | null
  samples: { at: number; done: number }[]
  movedAt: number
  endedAt: number | null
}

export const register: Register = on => {
  const tracked = new Map<number, Tracked>()
  let isPolling = false
  let refresh = async () => {}

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await update($, transfers, () => []) // nothing left over from before a reload
    await update($, asking, () => null)
    await update($, view, () => 'short')
    $.ui.status(undefined)
    try {
      await $.command.register({ name: 'transfers', description: 'Hide the upload and download bars, or bring them back', immediate: true })
    } catch {
      // Another command has the name: the bars still work, and come back by themselves for the next transfers.
    }

    const sh = async (script: string, ...args: string[]) => (await $.process.run(['/bin/sh', '-c', script, 'sh', ...args])).stdout
    const lines = (text: string) => text.split('\n').filter(Boolean)

    const list = async () => {
      const found = new Map<number, Process>()
      for (const line of lines(await sh(LIST, ...[...tracked.values()].filter(t => t.endedAt === null).map(t => String(t.transfer.pid))))) {
        const [pid, parent, bytesIn, bytesOut, state = '', root, args = ''] = line.split('\t')
        found.set(Number(pid), { pid: Number(pid), parent: Number(parent), bytesIn: Number(bytesIn), bytesOut: Number(bytesOut), state, root: Number(root), args })
      }
      return found
    }

    // Once, and without waiting for it: how big each file is going to be.
    const askSizes = async (t: Tracked) => {
      t.sizes = new Map()
      const { url, release } = t.command
      try {
        if (url) t.sizes.set('', Number((await sh(ASK_SITE, url)).trim()) || 0)
        if (release) for (const line of lines(await sh(ASK_GITHUB, release.tag, release.repo))) {
          const [size, name = ''] = line.split('\t')
          t.sizes.set(name, Number(size))
        }
      } catch { /* the bar then shows no percentage */ }
    }

    const measure = async (t: Tracked) => {
      const { command } = t
      const [got, gave] = t.moved
      const direction = command.direction ?? (gave > got ? 'up' : 'down')
      let { name, size, index, count } = t.transfer
      let done = (direction === 'up' ? gave : got) / OVERHEAD
      if (command.isOneFile) {
        const open = lines(await sh(FILES, t.pids.join(','))).map(l => l.split('\t')).map(([access = '', s, path = '']) => ({ access, size: Number(s), path }))
        const file = open.filter(f => (direction === 'up') === (f.access === 'r') && f.size > 0).sort((a, b) => b.size - a.size)[0]
        if (file && direction === 'up') {
          if (file.path !== t.path) {
            t.path = file.path
            name = base(file.path)
            size = file.size
            const version = command.isRelease ? versionOf(name) : null
            const family = version ? lines(await sh(BESIDE, file.path)).filter(n => versionOf(n) === version).sort() : [name]
            index = Math.max(1, family.indexOf(name) + 1)
            count = Math.max(1, family.length)
          }
        } else if (file) {
          t.path = file.path
          name = base(file.path).replace(/^\.(.+)\.\w{6}$/, '$1') // rsync's name for a file it has not finished
          if (!/aria2c|yt-dlp/.test(command.name)) done = file.size
        }
        if (direction === 'down') size = t.sizes?.get('') || t.sizes?.get(name) || 0
      }
      if (size && done > size * 1.1) size = 0 // more than one file, or the wrong one: no figure beats a wrong one
      t.transfer = { ...t.transfer, direction, name, size, index, count, done: Math.max(done, name === t.transfer.name ? t.transfer.done : 0) }
    }

    // The command is gone. Between the last look and its end it may have moved a little more.
    const finish = async (t: Tracked, now: number) => {
      t.endedAt = now
      const x = t.transfer
      if (t.isCancelled) { t.transfer = { ...x, speed: 0, phase: 'cancelled' }; return }
      const onDisk = x.direction === 'down' && t.path ? Number((await sh(SIZE_OF, t.path)).trim()) || 0 : 0
      const done = Math.max(x.done, onDisk)
      const isWhole = !x.size || done >= x.size || (!onDisk && done + x.speed * 3 >= x.size * 0.99)
      t.transfer = { ...x, done: isWhole && x.size ? x.size : done, speed: 0, phase: isWhole ? 'finished' : 'stopped' }
    }

    const isShown = (t: Tracked, now: number) => {
      const { done, size } = t.transfer
      if (t.command.isRelease) return size > 0
      if (t.endedAt === null && !size && now - t.movedAt > IDLE_MS) return false
      return done >= (t.command.isKnown ? SHOW_FROM : SHOW_OTHER_FROM)
    }

    const poll = async () => {
      if (isPolling) return
      isPolling = true
      try {
        const now = await $.clock.now()
        const processes = await list()
        // A tool and the helpers it starts count as one: the topmost one that is known, or the process itself.
        const groups = new Map<number, { command: Command; members: Process[] }>()
        for (const p of processes.values()) {
          let top = p
          let command = describe(p.args)
          for (let q = processes.get(p.parent), n = 0; q && n < 40; q = processes.get(q.parent), n++) {
            const c = describe(q.args)
            if (c.isKnown) { top = q; command = c }
          }
          if (top === p && /^claude/.test(command.name)) continue
          const group = groups.get(top.pid) ?? { command, members: [] }
          group.members.push(p)
          groups.set(top.pid, group)
        }
        for (const [pid, { command, members }] of groups) {
          let t = tracked.get(pid)
          if (!t) {
            if (!command.isRelease && !members.some(m => m.bytesIn + m.bytesOut > 0)) continue
            t = {
              command, args: processes.get(pid)?.args ?? '', isCancelled: false, pids: [], last: new Map(), moved: [0, 0], path: '', sizes: null, samples: [], movedAt: now, endedAt: null,
              transfer: { pid, direction: command.direction ?? 'down', name: command.name, place: command.place, index: 1, count: 1, done: 0, size: 0, speed: 0, phase: 'moving', root: processes.get(pid)?.root ?? 0 },
            }
            tracked.set(pid, t)
          }
          t.pids = members.map(m => m.pid)
          const before = t.moved[0] + t.moved[1]
          for (const m of members) {
            const [i, o] = t.last.get(m.pid) ?? [0, 0]
            t.moved = [t.moved[0] + (m.bytesIn >= i ? m.bytesIn - i : m.bytesIn), t.moved[1] + (m.bytesOut >= o ? m.bytesOut - o : m.bytesOut)]
            t.last.set(m.pid, [m.bytesIn, m.bytesOut])
          }
          const total = t.moved[0] + t.moved[1]
          const isPaused = processes.get(pid)?.state === 'T'
          t.transfer = { ...t.transfer, phase: isPaused ? 'paused' : 'moving' }
          if (total - before > 20_000 || isPaused) t.movedAt = now
          if (!command.isRelease && total < SHOW_FROM) continue // too little yet to look any closer
          if (!t.sizes) void askSizes(t)
          const name = t.transfer.name
          await measure(t)
          if (t.transfer.name !== name) t.samples = []
          const done = t.transfer.done
          if (isPaused) { t.samples = []; t.transfer = { ...t.transfer, speed: 0 }; continue }
          t.samples = [...t.samples.filter(s => now - s.at <= SPEED_WINDOW_MS), { at: now, done }]
          const oldest = t.samples[0]
          t.transfer = { ...t.transfer, speed: oldest && now - oldest.at >= 1400 ? ((done - oldest.done) * 1000) / (now - oldest.at) : 0 }
        }
        for (const [pid, t] of tracked) {
          if (groups.has(pid)) continue
          if (t.endedAt === null) await finish(t, now)
          // A finished one makes way for the next at once, or goes away by itself.
          const hasNext = [...tracked.values()].some(x => x.endedAt === null && isShown(x, now))
          if (hasNext || !isShown(t, now) || now - (t.endedAt ?? now) > KEEP_FINISHED_MS) tracked.delete(pid)
        }
        const shown = [...tracked.values()].filter(t => isShown(t, now)).map(t => t.transfer)
        const before = await read($, transfers)
        if (JSON.stringify(shown) !== JSON.stringify(before)) {
          await update($, transfers, () => shown)
          // Hiding, and Show all, last until everything running has ended: the next transfer is seen again.
          if (shown.length === 0) await update($, view, () => 'short')
          $.ui.status(shown.length > 0 && (await read($, view)) === 'hidden' ? noteOf(shown) : undefined)
        }
      } catch {
        // Not a Mac, or a tool is missing: no bar.
      } finally {
        isPolling = false
      }
    }

    refresh = poll
    await $.clock.every(POLL_MS, poll)
    return started
  })

  // Nothing stays frozen with nobody left to let it go on.
  on('session.end', async ($, e, next) => {
    for (const [pid, t] of tracked) if (t.transfer.phase === 'paused') await $.process.run(['/bin/sh', '-c', ACT, 'sh', 'resume', String(pid), t.args])
    return next(e)
  })

  // Only what is drawn changes here; the transfers know nothing of it.
  on('command.run', { command: 'transfers' }, async $ => {
    const list = await read($, transfers)
    if (list.length === 0) return { text: 'Nothing is uploading or downloading right now.' }
    const isHidden = (await read($, view)) === 'hidden'
    await update($, asking, () => null)
    await update($, view, () => (isHidden ? 'short' : 'hidden'))
    $.ui.status(isHidden ? undefined : noteOf(list))
    return { text: isHidden ? 'The transfer bars are back.' : 'The transfer bars are hidden; the transfers carry on. Type /transfers to show them.' }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const list = await read($, transfers)
    if (e.props.hasSurvey || list.length === 0) return next(e)
    const how = await read($, view)
    if (how === 'hidden') return next(e)
    const { Box, Button, Progress, Text } = $.ui.resolve(e)
    const asked = await read($, asking)

    const act = async (t: Transfer, action: 'pause' | 'resume' | 'end', root = 0) => {
      const { stdout } = await $.process.run(['/bin/sh', '-c', ACT, 'sh', action, String(t.pid), tracked.get(t.pid)?.args ?? '', String(root)])
      const answer = stdout.trim()
      if (answer === 'gone') await $.ui.toast(`${t.name} had already ended`)
      else if (answer !== 'ok') await $.ui.toast(`macOS would not ${action} ${t.name}`)
      return answer === 'ok'
    }
    // Claude sees a cancelled command as a failed one, and would try again. So it is told, with its next step.
    const tell = (text: string) => $.session.append({ message: { type: 'user', content: [{ type: 'text', text }] } })
    const end = async (t: Transfer, what: 'cancel' | 'stop') => {
      await update($, asking, () => null)
      const hit = [...tracked.values()].filter(x => x.endedAt === null && (what === 'stop' ? x.transfer.root === t.root : x.transfer.pid === t.pid))
      for (const x of hit) x.isCancelled = true
      const doing = t.direction === 'up' ? 'upload' : 'download'
      await tell(what === 'stop'
        ? `The user pressed Stop all on the progress bar, which ended the command that was running the ${doing} of ${t.name}, and everything it still had to do. They did this on purpose; it is not a failure. Do not start it again unless they ask.`
        : `The user pressed Cancel on the progress bar for the ${doing} of ${t.name}. They did this on purpose; it is not a failure. Do not start that ${doing} again unless they ask.`)
      if (!(await act(t, 'end', what === 'stop' ? t.root : 0))) for (const x of hit) x.isCancelled = false
      await refresh()
    }
    const buttons = (t: Transfer) => {
      const doing = t.direction === 'up' ? 'upload' : 'download'
      if (asked?.pid === t.pid) {
        const { what } = asked
        return (
          <Box flexDirection="row" gap={1}>
            <Text>{what === 'stop' ? 'Stop the whole command, and everything it still has to do?' : `Cancel this ${doing}? It can't be picked up again from here.`}</Text>
            <Button key={`yes-${t.pid}`} variant="primary" onPress={() => end(t, what)}>{what === 'stop' ? 'Yes, stop all' : 'Yes, cancel'}</Button>
            <Button key={`no-${t.pid}`} onPress={() => update($, asking, () => null)}>Keep going</Button>
          </Box>
        )
      }
      const isPaused = t.phase === 'paused'
      return (
        <Box flexDirection="row" gap={1}>
          <Button key={`pause-${t.pid}`} onPress={async () => { await act(t, isPaused ? 'resume' : 'pause'); await refresh() }}>{isPaused ? 'Resume' : 'Pause'}</Button>
          <Button key={`cancel-${t.pid}`} onPress={() => update($, asking, () => ({ pid: t.pid, what: 'cancel' }))}>Cancel</Button>
          {t.root > 1 ? <Button key={`stop-${t.pid}`} onPress={() => update($, asking, () => ({ pid: t.pid, what: 'stop' }))}>Stop all</Button> : null}
        </Box>
      )
    }

    const isMany = list.length > 1
    // A question waiting for its answer goes with the bar it is under.
    const show = async (to: View) => {
      await update($, asking, () => null)
      await update($, view, () => to)
      if (to === 'hidden') $.ui.status(noteOf(await read($, transfers)))
    }

    return (
      <Box flexDirection="column" gap={how === 'all' && isMany ? 1 : 0}>
        {isMany ? (
          <Box flexDirection="row" gap={1} justifyContent="space-between">
            <Text>{sum(list)}</Text>
            <Box flexDirection="row" gap={1}>
              <Button key="more" onPress={() => show(how === 'all' ? 'short' : 'all')}>{how === 'all' ? 'Show less' : 'Show all'}</Button>
              <Button key="hide" onPress={() => show('hidden')}>Hide</Button>
            </Box>
          </Box>
        ) : null}
        {(isMany && how !== 'all' ? [] : list).map(t => {
          const isUp = t.direction === 'up'
          const which = t.count > 1 ? ` (file ${t.index} of ${t.count})` : ''
          const place = t.place && t.place !== t.name ? ` ${isUp ? 'to' : 'from'} ${t.place}` : ''
          const amount = t.size ? `${mb(t.done)} of ${mb(t.size)}` : mb(t.done)
          if (t.phase === 'finished') {
            // With no size to compare with, only the end is certain, not that it went well.
            return t.size
              ? <Text color="success">{isUp ? 'Uploaded' : 'Downloaded'} {t.name}{which}{place}</Text>
              : <Text>Ended: {t.name}{place}, {amount} {isUp ? 'uploaded' : 'downloaded'}</Text>
          }
          if (t.phase === 'cancelled') return <Text>{isUp ? 'Upload' : 'Download'} cancelled: {t.name}{which}, {amount}</Text>
          if (t.phase === 'stopped') return <Text color="warning">{isUp ? 'Upload' : 'Download'} stopped: {t.name}{which}, {amount}</Text>
          const isPaused = t.phase === 'paused'
          const label = `${isPaused ? 'Paused:' : isUp ? 'Uploading' : 'Downloading'} ${t.name}${which}${place}`
          const speed = t.speed > 1000 ? `${mb(t.speed)}/s` : ''
          if (!t.size) return <Box flexDirection="column"><Progress label={label} valueText={[`${amount} so far`, speed].filter(Boolean).join(' · ')} />{buttons(t)}</Box>
          const done = Math.min(t.done, t.size * 0.99) // never full before the command itself is done
          const detail = [
            `${Math.floor((done / t.size) * 100)}%`,
            `${mb(done)} of ${mb(t.size)}`,
            speed,
            isPaused ? 'paused' : t.done >= t.size * 0.99 ? 'finishing' : speed ? timeLeft((t.size - done) / t.speed) : '',
          ].filter(Boolean).join(' · ')
          return <Box flexDirection="column"><Progress label={label} value={done} max={t.size} valueText={detail} />{buttons(t)}</Box>
        })}
      </Box>
    )
  })
}
