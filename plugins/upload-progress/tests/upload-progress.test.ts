import { expect, mock, test } from 'claude-code/testing'

import { describe as read } from '../hooks/register'
import type { Transfer } from '../types'

const BAND = {
  plugin: 'upload-progress',
  component: 'AbovePrompt',
  surface: 'desktop',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const

const up: Transfer = {
  pid: 7, direction: 'up', name: 'ScoutAI-v3.8.2-mac-intel.zip', place: 'ti-mak/scoutai', index: 2, count: 3,
  done: 25_000_000, size: 50_000_000, speed: 100_000, phase: 'moving',
}
const down: Transfer = { ...up, direction: 'down', name: 'big.iso', place: 'example.com', index: 1, count: 1 }

test('what the bar says for each state', async ($, on) => {
  let shown: Transfer[] = []
  on('state.get', () => ({ value: { value: shown, version: 1 } }))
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
  hook('ui.render', (_: unknown, e: unknown, next: (e: unknown) => unknown) => next(e)) // the engine's own empty band
  hook('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  hook('process.run', (_: unknown, e: { argv: string[] }) => {
    const script = e.argv[2] ?? ''
    let stdout = ''
    if (script.includes('nettop')) stdout = run.list
    else if (script.includes('lsof')) stdout = run.files ?? ''
    else if (script.includes('/bin/ls')) stdout = run.beside ?? ''
    else if (script.includes('stat -f')) stdout = run.onDisk ?? ''
    else if (script.includes('curl -sIL')) { asked.push(e.argv[4] ?? ''); stdout = run.site ?? '' }
    return { value: { exitCode: 0, stdout, stderr: '' } }
  })
  await engine.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const text = async () => {
    const ui = await engine.ui.mount(BAND)
    const found = (await ui.find({ type: 'Text' }))?.text ?? ''
    await ui.unmount()
    return found as string
  }
  return { clock, text, asked }
}

test('it follows a release upload from the first byte to the end, then clears away', async ($, on) => {
  const run: Run = {
    list: '',
    files: 'r\t50000000\t/x/My Files/ScoutAI-v3.8.2-mac-intel.zip\n',
    beside: 'ScoutAI-v3.8.1-mac-intel.zip\nScoutAI-v3.8.2-mac-apple-silicon.zip\nScoutAI-v3.8.2-mac-intel.zip\nnotes.md\n',
  }
  const { clock, text } = await follow($ as never, on as never, run)
  const sent = (n: number) => `7\t1\t0\t${n}\tgh release upload v3.8.2 dist/ScoutAI-v3.8.2-mac-intel.zip -R ti-mak/scoutai --clobber\n`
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
    run.list = `8\t1\t${n * 1.03}\t900\tcurl -fsSLo big.iso https://example.com/big.iso\n`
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
  run.list = '9\t1\t40000\t900\tcurl -s https://api.example.com/x\n'
  await clock.advance(1500)
  expect(await text()).toBe('')
  const clone = (n: number) => `10\t1\t0\t0\tgit clone https://github.com/a/b\n11\t10\t0\t0\tgit remote-https origin\n12\t11\t${n}\t5000\tgit-remote-https origin https://github.com/a/b\n`
  for (const n of [1_030_000, 5_150_000]) { run.list = clone(n); await clock.advance(1500) }
  expect(await text()).toMatch(/^Downloading git clone from github\.com.*5\.0 MB so far/)
  await clock.advance(15000)
  expect(await text()).toBe('')
})
