/**
 * test/brittle/media/no-web-requests.js
 *
 * HyperBBS never contacts a web server (SC-009, constitution Principle I).
 * Web addresses are only shown, and handed to the viewer's own browser when —
 * and only when — the viewer presses Open.
 *
 * Driven through the real BrowserShell. Every network entry point is blocked
 * and recorded (guardNetwork), and the browser launcher is a fake, so nothing
 * leaves this machine and no browser opens.
 *
 * Needs --experimental-ffi (OpenTUI). See the Notes in specs/001-hypersite-media/tasks.md.
 */

import { rendererTest as test } from './helpers-renderer.js'
import { guardNetwork } from './helpers-network.js'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTestRenderer } from '@opentui/core/testing'
import { BrowserShell } from '../../../src/shell.js'

const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const WEB_AUDIO = 'https://example.com/episodes/42.mp3'

const PAGE = [
  '# Links everywhere',
  '',
  `::audio[Podcast episode]{src=${WEB_AUDIO}}`,
  '',
  '::image[Remote photo]{src=http://example.com/photo.png}',
  '',
  'Read [the site](https://example.com/about) for more.',
  ''
].join('\n')

function fakeLauncher () {
  const calls = []
  const launch = async (url) => { calls.push(url); return { ok: true } }
  launch.calls = calls
  return launch
}

async function startShell (t) {
  const network = guardNetwork(t)
  const launch = fakeLauncher()

  const setup = await createTestRenderer({ width: 120, height: 40 })
  t.teardown(() => setup.renderer.destroy())
  const shell = new BrowserShell(setup.renderer, { media: { openInBrowser: launch } })
  t.teardown(() => shell.destroy())

  const consoleLines = []
  const appendConsole = shell._appendConsole.bind(shell)
  shell._appendConsole = (level, text) => { consoleLines.push(`${level}: ${text}`); appendConsole(level, text) }

  return { setup, shell, network, launch, consoleLines }
}

async function frameShowing (setup, texts, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs
  let frame = ''
  while (Date.now() < deadline) {
    await setup.renderOnce()
    frame = setup.captureCharFrame()
    if (texts.every(text => frame.includes(text))) break
    await sleep(25)
  }
  return frame
}

function positionOf (frame, text) {
  const rows = frame.split('\n')
  for (let y = 0; y < rows.length; y++) {
    const x = rows[y].indexOf(text)
    if (x !== -1) return { x, y }
  }
  return null
}

test('no-web-requests: a page full of web addresses makes no requests and opens nothing', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'hyperbbs-media-web-'))
  t.teardown(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'page.hmd'), PAGE)

  const { setup, shell, network, launch } = await startShell(t)
  await shell.loadFile(join(dir, 'page.hmd'))
  const frame = await frameShowing(setup, [WEB_AUDIO, '[ Open in web browser ]'])

  t.ok(frame.includes(WEB_AUDIO), 'the web address is shown')
  t.ok(frame.includes('http://example.com/photo.png'), 'the web image address is shown')
  await sleep(300)
  t.alike(network, [], 'zero network calls')
  t.is(launch.calls.length, 0, 'no browser opened without a press')
})

test('no-web-requests: pressing Open launches the browser once and still makes no request', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'hyperbbs-media-web-'))
  t.teardown(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'page.hmd'), PAGE)

  const { setup, shell, network, launch } = await startShell(t)
  await shell.loadFile(join(dir, 'page.hmd'))
  const frame = await frameShowing(setup, ['[ Open in web browser ]'])

  const at = positionOf(frame, '[ Open in web browser ]')
  t.ok(at, 'the Open button is on screen')
  await setup.mockMouse.click(at.x + 2, at.y)
  await sleep(100)
  await setup.renderOnce()

  t.alike(launch.calls, [WEB_AUDIO], 'the browser was asked to open exactly that address, once')
  t.alike(network, [], 'zero network calls')
})

test('no-web-requests: typing a web address shows the web box instead of a file error', async t => {
  const { setup, shell, network, launch, consoleLines } = await startShell(t)

  await shell.navigate('https://example.com/a.mp3')
  const frame = await frameShowing(setup, ['https://example.com/a.mp3', '[ Open in web browser ]'])

  t.ok(frame.includes('[ Open in web browser ]'), 'the web box is shown in the page area')
  t.absent(consoleLines.some(line => line.startsWith('error:')), 'no file error was logged')
  t.alike(network, [], 'zero network calls')
  t.is(launch.calls.length, 0, 'nothing opened without a press')
})

test('no-web-requests: typing swarmfs:// or an unsupported address shows its box', async t => {
  const { setup, shell, network, consoleLines } = await startShell(t)

  await shell.navigate('swarmfs://9f2ca1b3')
  let frame = await frameShowing(setup, ['Not available yet'])
  t.ok(frame.includes('swarmfs://9f2ca1b3') && frame.includes('Not available yet'), 'swarmfs: not available yet')

  await shell.navigate('ftp://files.example/a.mp3')
  frame = await frameShowing(setup, ['Unsupported address type: ftp'])
  t.ok(frame.includes('Unsupported address type: ftp'), 'ftp: unsupported, named')

  t.absent(consoleLines.some(line => line.startsWith('error:')), 'no file error was logged')
  t.alike(network, [], 'zero network calls')
})
