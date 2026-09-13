/**
 * test/brittle/media/sandbox-boundary.js
 *
 * Page scripts must not observe or alter media (FR-021, constitution
 * Principle III). A remote page learning what a viewer plays or downloads —
 * or rewriting what a media element shows — is exactly the leak this guards.
 *
 * Runs a real sandboxed page script through the real BrowserShell. SILENT: if a
 * player loads, its volume is set to 0 before anything is pressed. Downloads,
 * if triggered, go to a temporary folder.
 *
 * Needs --experimental-ffi (OpenTUI). See the Notes in specs/001-hypersite-media/tasks.md.
 */

import { rendererTest as test } from './helpers-renderer.js'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTestRenderer } from '@opentui/core/testing'
import { BrowserShell } from '../../../src/shell.js'
import { createAudioEngine } from '../../../src/media/audio-engine.js'

const sleep = (ms) => new Promise(r => setTimeout(r, ms))

function toneWav (seconds) {
  const rate = 44100
  const n = Math.round(seconds * rate)
  const buf = new ArrayBuffer(44 + n * 2)
  const v = new DataView(buf)
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)) }
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE')
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  str(36, 'data'); v.setUint32(40, n * 2, true)
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.sin(2 * Math.PI * 440 * i / rate) * 8000), true)
  return new Uint8Array(buf)
}

const PAGE = [
  '::audio[Song]{id=song src=long.wav}',
  '',
  ':::script',
  "const el = hypersite.getElementById('song')",
  "el.on('press', () => { hypersite.navigate('pressed://leaked') })",
  "el.setText('HACKED')",
  "console.log('script-ready')",
  ':::',
  ''
].join('\n')

test('sandbox-boundary: a page script cannot see presses on media or rewrite it', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'hyperbbs-media-sandbox-'))
  t.teardown(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'long.wav'), toneWav(5))
  writeFileSync(join(dir, 'page.hmd'), PAGE)

  const previousDownloads = process.env.HYPERBBS_DOWNLOADS
  process.env.HYPERBBS_DOWNLOADS = dir
  t.teardown(() => {
    if (previousDownloads === undefined) delete process.env.HYPERBBS_DOWNLOADS
    else process.env.HYPERBBS_DOWNLOADS = previousDownloads
  })

  const setup = await createTestRenderer({ width: 100, height: 30 })
  t.teardown(() => setup.renderer.destroy())
  const engine = createAudioEngine()
  t.teardown(() => engine.dispose())
  const shell = new BrowserShell(setup.renderer, { media: { engine } })
  t.teardown(() => shell.destroy())

  // Record navigation attempts and console output instead of acting on them.
  const navigations = []
  shell.navigate = async (address) => { navigations.push(address) }
  const consoleLines = []
  const appendConsole = shell._appendConsole.bind(shell)
  shell._appendConsole = (level, text) => { consoleLines.push(String(text)); appendConsole(level, text) }

  await shell.loadFile(join(dir, 'page.hmd'))

  for (let i = 0; i < 100 && !consoleLines.some(l => l.includes('script-ready')); i++) await sleep(50)
  t.ok(consoleLines.some(l => l.includes('script-ready')), 'the page script ran')

  // Let the widget finish loading, and make sure nothing could be audible.
  let widget = null
  for (let i = 0; i < 60; i++) {
    widget = shell._reconciler?.mediaWidgets?.[0]
    if (widget?.mediaParts?.player || widget?.mediaParts?.ready) break
    await sleep(50)
  }
  t.ok(widget, 'the media widget is mounted')
  widget?.mediaParts?.player?.setVolume(0)

  // Press it every way a viewer can: keyboard and mouse.
  widget.focus()
  setup.mockInput.pressKey(' ')
  setup.mockInput.pressEnter()
  await setup.mockMouse.click(widget.x + 2, widget.y + 1)
  widget?.mediaParts?.player?.pause?.()

  await sleep(500)
  await setup.renderOnce()

  t.absent(navigations.includes('pressed://leaked'), 'the script never learned the media was pressed')
  t.absent(setup.captureCharFrame().includes('HACKED'), 'the script could not rewrite the media element')
  t.ok(setup.captureCharFrame().includes('Song'), 'the media element still shows its caption')
})
