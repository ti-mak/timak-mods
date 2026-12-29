import { expect, mock, test } from 'claude-code/testing'

import { describe as read, sum } from '../hooks/register'
import type { Transfer } from '../types'

const BAND = {
  plugin: 'upload-progress',
  component: 'AbovePrompt',
  surface: 'desktop',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const

const up: Transfer = {
  pid: 7, direction: 'up', name: 'ScoutAI-v3.8.2-mac-intel.zip', place: 'ti-mak/scoutai', index: 2, count: 3,
  done: 25_000_000, size: 50_000_000, speed: 100_000, phase: 'moving', root: 0,
}
const down: Transfer = { ...up, direction: 'down', name: 'big.iso', place: 'example.com', index: 1, count: 1 }

test('what the bar says for each state', async ($, on) => {
  let shown: Transfer[] = []
  on('state.get', (_: unknown, e: any, next: any) => (e.key === 'transfers' ? { value: { value: shown, version: 1 } } : next(e)))
  const text = async (list: Transfer[]) => {
    shown = list
    const ui = await $.ui.mount(BAND as never)
    const found = (await ui.find({ type: 'Text' }))?.text
    await ui.unmount()
    return found
  }
  expect(await text([up])).toBe('Uploading ScoutAI-v3.8.2-mac-intel.zip (file 2 of 3) to ti-mak/scoutai 50% · 25.0 MB of 50.0 MB · 0.1 MB/s · about 4 minutes left')
  expect(await text([down])).toBe('Downloading big.iso from example.com 50% · 25.0 MB of 50.0 MB · 0.1 MB/s · about 4 minutes left')
  expect(await text([{ ...down, name: 'npm install', place: '', size: 0 }])).toMatch(/^Downloading npm install.*25\.0 MB so far · 0\.1 MB\/s$/)
  expect(await text([{ ...up, phase: 'finished' }])).toBe('Uploaded ScoutAI-v3.8.2-mac-intel.zip (file 2 of 3) to ti-mak/scoutai')
  expect(await text([{ ...down, phase: 'finished' }])).toBe('Downloaded big.iso from example.com')
  expect(await text([{ ...down, name: 'npm install', place: '', size: 0, phase: 'finished' }])).toBe('Ended: npm install, 25.0 MB downloaded')
  expect(await text([{ ...down, phase: 'stopped' }])).toBe('Download stopped: big.iso, 25.0 MB of 50.0 MB')
})

test('it knows the tools, and the way they go', async () => {
  const is = (args: string) => { const c = read(args); return [c.name, c.direction ?? '', c.isKnown] }
  expect(is('/opt/homebrew/bin/gh release upload v1 a.zip -R me/app')).toEqual(['release', 'up', true])
  expect(is('git -C /x -c a=b clone https://github.com/me/app')).toEqual(['git clone', 'down', true])
  expect(is('git push origin main')).toEqual(['git push', 'up', true])
  expect(is('node /opt/homebrew/bin/npm install left-pad')).toEqual(['npm install', 'down', true])
  expect(is('npm run dev')).toEqual(['npm', '', false])
  expect(is('/usr/bin/python3 -m pip install torch')).toEqual(['pip install', 'down', true])
  expect(is('/usr/bin/ruby -W1 /opt/homebrew/Library/Homebrew/brew.rb install ffmpeg')).toEqual(['brew install', 'down', true])
  expect(is('curl -fsSLo a.zip https://example.com/files/a%20b.zip?x=1')).toEqual(['a b.zip', '', true])
  expect(is('curl -T a.zip https://example.com/put')).toEqual(['put', 'up', true])
  expect(is('python3 -c import secret_thing')).toEqual(['a python3 script', '', false])
})

test('a site is asked for the size only when nothing private goes along', async () => {
  expect(read('curl -fsSL -o a.zip https://example.com/a.zip').url).toBe('https://example.com/a.zip')
  for (const args of ['-H Authorization:x https://example.com/a', '-uada:pw https://example.com/a', '-d x=1 https://example.com/a', '--header=x https://example.com/a',
    '-sXPOST https://example.com/a', 'https://ada:pw@example.com/a', 'https://a.com/1 https://b.com/2', '-F f=@a.zip https://example.com/a', '--oauth2-bearer t https://example.com/a'])
    expect(read(`curl ${args}`).url).toBe(undefined)
})

test('keys in a command line never reach the bar', async () => {
  for (const args of ['curl -H Authorization:Bearer_SECRET https://example.com/a?key=SECRET', 'node upload.js --token SECRET', 'python3 -c SECRET', 'aws s3 cp a s3://SECRET', 'npm install https://SECRET@x.com/a.tgz', 'git clone https://SECRET@github.com/a/b'])
    expect(JSON.stringify([read(args).name, read(args).place]).includes('SECRET')).toBe(false)
})

type Run = { list: string; files?: string; beside?: string; site?: string; onDisk?: string }
const follow = async ($: never, on: never, run: Run) => {
  const engine = $ as any
  const hook = on as any
  const clock = mock.clock(hook)
  const asked: string[] = []
  const acts: string[][] = []
  const told: string[] = []
  hook('ui.render', (_: unknown, e: unknown, next: (e: unknown) => unknown) => next(e)) // the engine's own empty band
  hook('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  hook('command.register', () => ({ value: { command: 'transfers' } }))
  hook('process.run', (_: unknown, e: { argv: string[] }) => {
    const script = e.argv[2] ?? ''
    let stdout = ''
    if (script.includes('kill -STOP')) { acts.push(e.argv.slice(4)); stdout = 'ok\n' }
    else if (script.includes('nettop')) stdout = run.list
    else if (script.includes('lsof')) stdout = run.files ?? ''
    else if (script.includes('/bin/ls')) stdout = run.beside ?? ''
    else if (script.includes('stat -f')) stdout = run.onDisk ?? ''
    else if (script.includes('curl -sIL')) { asked.push(e.argv[4] ?? ''); stdout = run.site ?? '' }
    return { value: { exitCode: 0, stdout, stderr: '' } }
  })
  hook('session.append', (_: unknown, e: any, next: (e: unknown) => unknown) => { told.push(e.message.content[0].text); return next(e) })
  await engine.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const text = async () => {
    const ui = await engine.ui.mount(BAND)
    const found = (await ui.find({ type: 'Text' }))?.text ?? ''
    await ui.unmount()
    return found as string
  }
  return { clock, text, asked, acts, told }
}

test('it follows a release upload from the first byte to the end, then clears away', async ($, on) => {
  const run: Run = {
    list: '',
    files: 'r\t50000000\t/x/My Files/ScoutAI-v3.8.2-mac-intel.zip\n',
    beside: 'ScoutAI-v3.8.1-mac-intel.zip\nScoutAI-v3.8.2-mac-apple-silicon.zip\nScoutAI-v3.8.2-mac-intel.zip\nnotes.md\n',
  }
  const { clock, text } = await follow($ as never, on as never, run)
  const sent = (n: number) => `7\t1\t0\t${n}\tS\t5\tgh release upload v3.8.2 dist/ScoutAI-v3.8.2-mac-intel.zip -R ti-mak/scoutai --clobber\n`
  await clock.advance(1500)
  expect(await text()).toBe('')
  for (const n of [0, 600_000, 10_300_000, 20_600_000]) { run.list = sent(n); await clock.advance(1500) }
  expect(await text()).toMatch(/^Uploading ScoutAI-v3\.8\.2-mac-intel\.zip \(file 2 of 2\) to ti-mak\/scoutai 40% · 20\.0 MB of 50\.0 MB · .* · under a minute left$/)
  run.list = sent(51_500_000)
  await clock.advance(1500)
  expect(await text()).toMatch(/99%.*finishing/)
  run.list = ''
  await clock.advance(1500)
  expect(await text()).toMatch(/^Uploaded ScoutAI/)
  await clock.advance(30000)
  expect(await text()).toBe('')
})

test('it follows a download, asks for its size once, and says when it was cut short', async ($, on) => {
  const run: Run = { list: '', site: '40000000\n' }
  const { clock, text, asked } = await follow($ as never, on as never, run)
  for (const n of [1_000_000, 10_000_000, 20_000_000]) {
    run.list = `8\t1\t${n * 1.03}\t900\tS\t5\tcurl -fsSLo big.iso https://example.com/big.iso\n`
    run.files = `w\t${n}\t/x/big.iso\n`
    await clock.advance(1500)
  }
  expect(await text()).toMatch(/^Downloading big\.iso from example\.com 50% · 20\.0 MB of 40\.0 MB · /)
  expect(asked).toEqual(['https://example.com/big.iso'])
  run.list = ''
  run.onDisk = '21000000\n'
  await clock.advance(1500)
  expect(await text()).toBe('Download stopped: big.iso, 21.0 MB of 40.0 MB')
})

test('a tool and its helpers are one bar; small requests and idle commands show nothing', async ($, on) => {
  const run: Run = { list: '' }
  const { clock, text } = await follow($ as never, on as never, run)
  run.list = '9\t1\t40000\t900\tS\t5\tcurl -s https://api.example.com/x\n'
  await clock.advance(1500)
  expect(await text()).toBe('')
  const clone = (n: number) => `10\t1\t0\t0\tS\t5\tgit clone https://github.com/a/b\n11\t10\t0\t0\tS\t5\tgit remote-https origin\n12\t11\t${n}\t5000\tS\t5\tgit-remote-https origin https://github.com/a/b\n`
  for (const n of [1_030_000, 5_150_000]) { run.list = clone(n); await clock.advance(1500) }
  expect(await text()).toMatch(/^Downloading git clone from github\.com.*5\.0 MB so far/)
  await clock.advance(15000)
  expect(await text()).toBe('')
})

test('the buttons pause, resume, cancel after asking, and tell Claude', async ($, on) => {
  const engine = $ as any
  const run: Run = { list: '', files: 'r\t50000000\t/x/a-v1.0.zip\n', beside: 'a-v1.0.zip\n' }
  const { clock, text, acts, told } = await follow($ as never, on as never, run)
  const args = 'gh release upload v1 a-v1.0.zip -R me/app'
  const sent = (state: string, root = 5) => `7\t6\t0\t10300000\t${state}\t${root}\t${args}\n`
  const press = async (key: string) => {
    const ui = await engine.ui.mount(BAND)
    await ui.press({ key })
    await ui.unmount()
  }
  const has = async (key: string) => {
    const ui = await engine.ui.mount(BAND)
    const found = await ui.find({ type: 'Button', key })
    await ui.unmount()
    return Boolean(found)
  }
  run.list = sent('S')
  await clock.advance(3000)
  expect(await has('pause-7')).toBe(true)

  run.list = sent('T')
  await press('pause-7')
  expect(acts[0]).toEqual(['pause', '7', args, '0'])
  expect(await text()).toMatch(/^Paused: a-v1\.0\.zip.*paused$/)
  await clock.advance(60000) // however long it stays paused, its bar stays
  expect(await text()).toMatch(/^Paused: /)
  run.list = sent('S')
  await press('pause-7')
  expect(acts[1]).toEqual(['resume', '7', args, '0'])
  expect(await text()).toMatch(/^Uploading /)

  await press('cancel-7')
  expect(acts.length).toBe(2) // only asked so far
  await press('no-7')
  expect(await has('cancel-7')).toBe(true)
  await press('cancel-7')
  run.list = ''
  await press('yes-7')
  expect(acts[2]).toEqual(['end', '7', args, '0'])
  expect(told.length).toBe(1)
  expect(told[0]).toMatch(/pressed Cancel.*upload of a-v1\.0\.zip.*Do not start that upload again/)
  expect(await text()).toBe('Upload cancelled: a-v1.0.zip, 10.0 MB of 50.0 MB')
})

test('Stop all ends the whole command, and is offered only for a command Claude runs', async ($, on) => {
  const engine = $ as any
  const run: Run = { list: '', files: 'r\t50000000\t/x/a-v1.0.zip\n', beside: 'a-v1.0.zip\n' }
  const { clock, acts, told } = await follow($ as never, on as never, run)
  const sent = (root: number) => `7\t6\t0\t10300000\tS\t${root}\tgh release upload v1 a-v1.0.zip\n`
  run.list = sent(0)
  await clock.advance(3000)
  let ui = await engine.ui.mount(BAND)
  expect(await ui.find({ type: 'Button', key: 'stop-7' })).toBe(undefined)
  await ui.unmount()
  run.list = sent(0).replace('7\t', '8\t').replace('S\t0', 'S\t5')
  await clock.advance(3000)
  ui = await engine.ui.mount(BAND)
  await ui.press({ key: 'stop-8' })
  await ui.unmount()
  ui = await engine.ui.mount(BAND)
  await ui.press({ key: 'yes-8' })
  await ui.unmount()
  expect(acts[0]?.slice(0, 2)).toEqual(['end', '8'])
  expect(acts[0]?.[3]).toBe('5')
  expect(told[0]).toMatch(/pressed Stop all/)
})

test('the one line adds up what is moving', async () => {
  const big = { ...up, speed: 1_200_000 }
  expect(sum([{ ...down, speed: 4_000_000 }, { ...down, speed: 2_400_000 }, big, { ...down, phase: 'paused', speed: 0 }])).toBe('4 transfers · ↓ 6.4 MB/s · ↑ 1.2 MB/s · 1 paused')
  expect(sum([big, { ...down, phase: 'stopped' }])).toBe('2 transfers · ↑ 1.2 MB/s · 1 stopped')
})

test('several become one line that opens, closes, hides and comes back, and nothing is sent to the transfers', async ($, on) => {
  const engine = $ as any
  const run: Run = { list: '' }
  const { clock, acts, told } = await follow($ as never, on as never, run)
  let sent = 0
  const go = async (pids: number[]) => {
    sent += 5_150_000
    run.list = pids.map(p => `${p}\t1\t${sent}\t900\tS\t5\tgit clone https://github.com/a/r${p}\n`).join('')
    await clock.advance(1500)
  }
  const look = async (press?: string) => {
    let ui = await engine.ui.mount(BAND)
    if (press) { await ui.press({ key: press }); await ui.unmount(); ui = await engine.ui.mount(BAND) }
    const line = (await ui.find({ type: 'Text', text: /^\d+ transfers/ }))?.text
    const show = (await ui.find({ type: 'Button', key: 'show' }))?.text
    const bars: boolean[] = []
    for (const p of [21, 22, 23, 24, 25, 26]) bars.push(Boolean(await ui.find({ type: 'Button', key: `pause-${p}` })))
    await ui.unmount()
    return { line, show, bars: bars.filter(Boolean).length }
  }
  const command = () => engine.command.run({ command: 'transfers', args: '' })

  await go([21]); await go([21])
  expect(await look()).toEqual({ line: undefined, show: undefined, bars: 1 }) // one alone is as it always was
  const six = [21, 22, 23, 24, 25, 26]
  await go(six); await go(six)
  const short = await look()
  expect(short.line).toMatch(/^6 transfers · ↓ /)
  expect(short.bars).toBe(0)
  expect((await look('more')).bars).toBe(6)
  await go(six)
  expect((await look()).bars).toBe(6) // stays open while they move
  expect((await look('more')).bars).toBe(0)
  expect(await look('hide')).toEqual({ line: undefined, show: 'Show 6 transfers', bars: 0 })
  await go(six)
  expect((await look()).line).toBe(undefined) // stays hidden while they move
  const back = await look('show')
  expect(back.line).toMatch(/^6 transfers/)
  expect(back.show).toBe(undefined)
  await command()
  expect((await look()).show).toBe('Show 6 transfers')
  await command()
  expect((await look()).line).toMatch(/^6 transfers/)
  await command()
  expect((await look()).line).toBe(undefined)
  run.list = ''
  await clock.advance(1500)
  await clock.advance(30000)
  expect((await look()).show).toBe(undefined)
  await go([31, 32]); await go([31, 32])
  expect((await look()).line).toMatch(/^2 transfers/) // the next ones are seen again
  expect(acts).toEqual([])
  expect(told).toEqual([])
})
