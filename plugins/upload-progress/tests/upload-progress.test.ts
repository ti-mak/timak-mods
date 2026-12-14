import { expect, mock, test } from 'claude-code/testing'

import type { Upload } from '../types'

const BAND = {
  plugin: 'upload-progress',
  component: 'AbovePrompt',
  surface: 'desktop',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const

const upload: Upload = {
  pid: 7, file: 'ScoutAI-v3.8.2-mac-intel.zip', repo: 'ti-mak/scoutai', index: 2, count: 3,
  sent: 25_750_000, size: 50_000_000, speed: 103_000, phase: 'sending',
}

test('an upload shows its file, place, percent, size, speed and time left', async ($, on) => {
  on('state.get', () => ({ value: { value: [upload], version: 1 } }))
  const ui = await $.ui.mount(BAND as never)
  expect((await ui.find({ type: 'Text' }))?.text).toBe(
    'Uploading ScoutAI-v3.8.2-mac-intel.zip (file 2 of 3) to ti-mak/scoutai 50% · 25.0 MB of 50.0 MB · 0.1 MB/s · about 4 minutes left',
  )
  await ui.unmount()
})

test('a finished upload and a stopped one say so', async ($, on) => {
  let phase: Upload['phase'] = 'sent'
  on('state.get', () => ({ value: { value: [{ ...upload, phase }], version: 1 } }))
  let ui = await $.ui.mount(BAND as never)
  expect((await ui.find({ type: 'Text', text: /Uploaded/ } as never))?.text).toBe('Uploaded ScoutAI-v3.8.2-mac-intel.zip (file 2 of 3) to ti-mak/scoutai')
  await ui.unmount()
  phase = 'stopped'
  ui = await $.ui.mount(BAND as never)
  expect((await ui.find({ type: 'Text', text: /stopped/ } as never))?.text).toBe('Upload stopped: ScoutAI-v3.8.2-mac-intel.zip (file 2 of 3), 25.0 MB of 50.0 MB sent')
  await ui.unmount()
})

test('it follows gh from the first byte to the end, then clears away', async ($, on) => {
  const clock = mock.clock(on)
  on('ui.render', (_, e, next) => next(e)) // nothing of the mod's: the engine's own empty band
  let sent: number | null = null
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.run', (_, e) => {
    const isFile = e.argv.length > 3
    const stdout = isFile
      ? '50000000\t/x/My Files/ScoutAI-v3.8.2-mac-intel.zip\nScoutAI-v3.8.1-mac-intel.zip\nScoutAI-v3.8.2-mac-apple-silicon.zip\nScoutAI-v3.8.2-mac-intel.zip\nnotes.md\n'
      : sent === null ? '' : `7\t${sent}\tgh release upload v3.8.2 dist/ScoutAI-v3.8.2-mac-intel.zip -R ti-mak/scoutai --clobber\n`
    return { value: { exitCode: 0, stdout, stderr: '' } } as never
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const text = async () => {
    const ui = await $.ui.mount(BAND as never)
    const found = (await ui.find({ type: 'Text' }))?.text ?? ''
    await ui.unmount()
    return found
  }
  await clock.advance(1500)
  expect(await text()).toBe('')
  sent = 0
  await clock.advance(1500)
  for (const n of [10_300_000, 20_600_000]) { sent = n; await clock.advance(1500) }
  expect(await text()).toMatch(/^Uploading ScoutAI-v3\.8\.2-mac-intel\.zip \(file 2 of 2\) to ti-mak\/scoutai 40% · 20\.0 MB of 50\.0 MB · 6\.7 MB\/s · under a minute left$/)
  sent = 51_500_000
  await clock.advance(1500)
  expect(await text()).toMatch(/99%.*finishing/)
  sent = null
  await clock.advance(1500)
  expect(await text()).toMatch(/^Uploaded ScoutAI/)
  await clock.advance(30000)
  expect(await text()).toBe('')
})
