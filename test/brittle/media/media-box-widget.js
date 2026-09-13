/**
 * test/brittle/media/media-box-widget.js
 *
 * The boxes for media that isn't played in place (specs/001-hypersite-media/
 * contracts/media-ui.md §2): download, not available yet, unsupported, missing
 * address, and web address. Nothing on a page may vanish (SC-006) or break the
 * page (SC-007).
 *
 * SILENT: audio here is only probed by the silent decoder, never played.
 * No network: web addresses are only shown.
 *
 * Needs --experimental-ffi (OpenTUI). See the Notes in specs/001-hypersite-media/tasks.md.
 */

import { rendererTest as test } from './helpers-renderer.js'
import { createTestRenderer } from '@opentui/core/testing'
import { TextRenderable } from '@opentui/core'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parse } from 'hypermd'
import { Reconciler } from '../../../src/reconciler.js'
import { createMediaLoader } from '../../../src/loader.js'
import { createAudioEngine } from '../../../src/media/audio-engine.js'

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'fixtures', 'media')
// Media addresses on these pages resolve relative to this (never-read) page file.
const PAGE_PATH = join(FIXTURES, 'page.hmd')

const sleep = (ms) => new Promise(r => setTimeout(r, ms))

/** Mount a page with the real engine and loader, and optional fake launcher and saver. */
async function mountPage (t, lines, { width = 110, height = 60, openInBrowser, saveDownload } = {}) {
  const setup = await createTestRenderer({ width, height })
  t.teardown(() => setup.renderer.destroy())
  const engine = createAudioEngine()
  t.teardown(() => engine.dispose())
  const reconciler = new Reconciler(setup.renderer, {
    media: { engine, load: createMediaLoader(PAGE_PATH), openInBrowser, saveDownload }
  })
  t.teardown(() => reconciler.dispose())

  t.execution(
    () => reconciler.mountDocument(parse(lines.join('\n')).nodes, setup.renderer.root),
    'mounting the page throws nothing'
  )
  await setup.renderOnce()
  return { ...setup, reconciler }
}

const count = (frame, text) => frame.split(text).length - 1

/**
 * Wait until the frame shows each text at least as many times as asked
 * (audio probing is async, so elements finish at different moments).
 *
 * @param {string[] | Record<string, number>} wanted - texts, or text -> count
 */
async function waitForFrame (ui, wanted, timeoutMs = 4000) {
  const counts = Array.isArray(wanted) ? Object.fromEntries(wanted.map(text => [text, 1])) : wanted
  const deadline = Date.now() + timeoutMs
  let frame = ''
  while (Date.now() < deadline) {
    await ui.renderOnce()
    frame = ui.captureCharFrame()
    if (Object.entries(counts).every(([text, n]) => count(frame, text) >= n)) break
    await sleep(25)
  }
  return frame
}

/** The span containing `text`, or null. */
function spanWith (ui, text) {
  for (const line of ui.captureSpans().lines) {
    for (const span of line.spans) if (span.text.includes(text)) return span
  }
  return null
}

/** Red-ish text, as used for errors (e.g. the console's #f87171). */
function looksLikeError (fg) {
  return fg.r >= 0.8 && fg.g <= 0.55 && fg.b <= 0.55
}

test('boxes: video and image show caption, type and [ Download ]', async t => {
  const ui = await mountPage(t, [
    '::video[Trailer]{src=clips/trailer.mp4}',
    '',
    '::image[Logo]{src=logo.png}',
    '',
    '::video[Clip]{src=clips/clip.bin type=video/webm}'
  ])
  const frame = await waitForFrame(ui, ['Trailer', 'Logo', 'Clip'])

  for (const caption of ['Trailer', 'Logo', 'Clip']) t.ok(frame.includes(caption), `"${caption}" caption`)
  t.ok(frame.includes('video/mp4'), 'type from the file name (video)')
  t.ok(frame.includes('image/png'), 'type from the file name (image)')
  t.ok(frame.includes('video/webm'), 'declared type wins')
  t.is(frame.split('[ Download ]').length - 1, 3, 'each box offers a download')
})

test('boxes: audio the engine refuses says Can\'t be played here, with [ Download ]', async t => {
  const ui = await mountPage(t, [
    '::audio[Ogg song]{src=tone.ogg}',
    '',
    '::audio[Fake song]{src=not-audio.mp3}'
  ])
  const frame = await waitForFrame(ui, { 'Can\'t be played here': 2 })

  t.ok(frame.includes('Ogg song') && frame.includes('Fake song'), 'both captions')
  t.is(frame.split('Can\'t be played here').length - 1, 2, 'both explain why')
  t.is(frame.split('[ Download ]').length - 1, 2, 'both offer a download')
})

test('boxes: swarmfs:// and hyper:// say Not available yet, calmly', async t => {
  const ui = await mountPage(t, [
    '::audio[Theme song]{src=swarmfs://9f2ca1b3}',
    '',
    '::video[Talk]{src=hyper://ab12cd34/talk.mp4}'
  ])
  const frame = await waitForFrame(ui, { 'Not available yet': 2 })

  t.ok(frame.includes('Theme song') && frame.includes('Talk'), 'both captions')
  t.ok(frame.includes('swarmfs://9f2ca1b3'), 'the swarmfs address')
  t.ok(frame.includes('hyper://ab12cd34/talk.mp4'), 'the hyper address')
  t.is(frame.split('Not available yet').length - 1, 2, 'both say Not available yet')

  const span = spanWith(ui, 'Not available yet')
  t.ok(span && typeof span.fg?.r === 'number', 'the notice has a colour to inspect')
  if (span) t.absent(looksLikeError(span.fg), 'not styled as an error')
})

test('boxes: an unsupported scheme is named', async t => {
  const ui = await mountPage(t, ['::audio[Old file]{src=ftp://files.example/a.mp3}'])
  const frame = await waitForFrame(ui, ['Unsupported address type: ftp'])

  t.ok(frame.includes('Old file'), 'caption')
  t.ok(frame.includes('ftp://files.example/a.mp3'), 'the address')
  t.ok(frame.includes('Unsupported address type: ftp'), 'names the scheme')
})

test('boxes: a missing address is explained', async t => {
  const ui = await mountPage(t, ['::audio[Theme song]'])
  const frame = await waitForFrame(ui, ['this media element has no address'])

  t.ok(frame.includes('Theme song — this media element has no address'), 'caption and explanation')
})

test('boxes: a web address shows the full address and [ Open in web browser ]', async t => {
  const ui = await mountPage(t, ['::audio[Podcast episode]{src=https://example.com/episodes/42.mp3}'])
  const frame = await waitForFrame(ui, ['[ Open in web browser ]'])

  t.ok(frame.includes('Podcast episode'), 'caption')
  t.ok(frame.includes('https://example.com/episodes/42.mp3'), 'the full address, whatever the caption says')
  t.ok(frame.includes('[ Open in web browser ]'), 'the button')
  t.absent(frame.includes('[ Download ]'), 'no download for web addresses')
})

/** Screen position of the first character of `text`, or null. */
function positionOf (frame, text) {
  const rows = frame.split('\n')
  for (let y = 0; y < rows.length; y++) {
    const x = rows[y].indexOf(text)
    if (x !== -1) return { x, y }
  }
  return null
}

/** A fake launcher that records every address it is given. */
function fakeLauncher (result = { ok: true }) {
  const calls = []
  const launch = async (url) => { calls.push(url); return result }
  launch.calls = calls
  return launch
}

const WEB_PAGE = ['::audio[Podcast episode]{src=https://example.com/episodes/42.mp3}']
const WEB_ADDRESS = 'https://example.com/episodes/42.mp3'

test('boxes: clicking [ Open in web browser ] launches the exact address once', async t => {
  const launch = fakeLauncher()
  const ui = await mountPage(t, WEB_PAGE, { openInBrowser: launch })
  const frame = await waitForFrame(ui, ['[ Open in web browser ]'])
  t.is(launch.calls.length, 0, 'nothing is opened before the viewer presses')

  const at = positionOf(frame, '[ Open in web browser ]')
  t.ok(at, 'the button is on screen')
  await ui.mockMouse.click(at.x + 2, at.y)
  await waitForFrame(ui, ['[ Open in web browser ]'])

  t.alike(launch.calls, [WEB_ADDRESS], 'launched exactly once, with the full address')
})

test('boxes: Enter on a focused web box launches the address once', async t => {
  const launch = fakeLauncher()
  const ui = await mountPage(t, WEB_PAGE, { openInBrowser: launch })
  await waitForFrame(ui, ['[ Open in web browser ]'])

  const box = ui.reconciler.mediaWidgets[0]
  box.focus()
  ui.mockInput.pressEnter()
  await waitForFrame(ui, ['[ Open in web browser ]'])

  t.alike(launch.calls, [WEB_ADDRESS], 'launched exactly once, with the full address')
})

test('boxes: when no browser can be opened, the address stays visible to copy', async t => {
  const launch = fakeLauncher({ ok: false, reason: 'no-browser' })
  const ui = await mountPage(t, WEB_PAGE, { openInBrowser: launch })
  const before = await waitForFrame(ui, ['[ Open in web browser ]'])

  const at = positionOf(before, '[ Open in web browser ]')
  await ui.mockMouse.click(at.x + 2, at.y)
  const frame = await waitForFrame(ui, ['Couldn\'t open a web browser'])

  t.ok(frame.includes('Couldn\'t open a web browser — copy the address above.'), 'explains what to do')
  t.ok(frame.includes(WEB_ADDRESS), 'the address is still shown')
})

/** A fake saver that records what it was given and returns a made-up path. */
function fakeSaver ({ fails = false } = {}) {
  const calls = []
  const save = async (bytes, details) => {
    calls.push({ bytes, details })
    if (fails) throw new Error('disk full')
    return `/saved/${details.name ?? 'download'}`
  }
  save.calls = calls
  return save
}

const LOCAL_PAGE = ['::image[Notes]{src=README.md}']

test('boxes: pressing [ Download ] saves the exact file and says where', async t => {
  const save = fakeSaver()
  const ui = await mountPage(t, LOCAL_PAGE, { saveDownload: save })
  const before = await waitForFrame(ui, ['[ Download ]'])
  t.is(save.calls.length, 0, 'nothing is saved before the viewer presses')

  const at = positionOf(before, '[ Download ]')
  await ui.mockMouse.click(at.x + 2, at.y)
  const frame = await waitForFrame(ui, ['Saved to'])

  t.is(save.calls.length, 1, 'saved exactly once')
  const expected = new Uint8Array(readFileSync(join(FIXTURES, 'README.md')))
  t.alike(new Uint8Array(save.calls[0]?.bytes ?? []), expected, 'the exact bytes of the file')
  t.is(save.calls[0]?.details.name, 'README.md', 'named after the address\'s file name')
  t.is(save.calls[0]?.details.caption, 'Notes', 'with the caption')
  t.ok(frame.includes('Saved to /saved/README.md'), 'says where it was saved')
})

test('boxes: Enter on a focused download box saves it too', async t => {
  const save = fakeSaver()
  const ui = await mountPage(t, LOCAL_PAGE, { saveDownload: save })
  await waitForFrame(ui, ['[ Download ]'])

  ui.reconciler.mediaWidgets[0].focus()
  ui.mockInput.pressEnter()
  const frame = await waitForFrame(ui, ['Saved to'])

  t.is(save.calls.length, 1, 'saved exactly once')
  t.ok(frame.includes('Saved to /saved/README.md'), 'says where it was saved')
})

test('boxes: a failed save says so and saves nothing else', async t => {
  const save = fakeSaver({ fails: true })
  const ui = await mountPage(t, LOCAL_PAGE, { saveDownload: save })
  const before = await waitForFrame(ui, ['[ Download ]'])

  const at = positionOf(before, '[ Download ]')
  await ui.mockMouse.click(at.x + 2, at.y)
  const frame = await waitForFrame(ui, ['Couldn\'t save this file'])

  t.ok(frame.includes('Couldn\'t save this file'), 'explains the save failed')
  t.absent(frame.includes('Saved to'), 'never claims it was saved')
})

test('boxes: swarmfs:// and hyper:// content explain they can\'t be saved yet', async t => {
  const save = fakeSaver()
  const ui = await mountPage(t, [
    '::audio[Theme song]{src=swarmfs://9f2ca1b3}',
    '',
    '::video[Talk]{src=hyper://ab12cd34/talk.mp4}'
  ], { saveDownload: save })
  await waitForFrame(ui, { 'Not available yet': 2 })

  for (const widget of ui.reconciler.mediaWidgets) {
    widget.focus()
    ui.mockInput.pressEnter()
  }
  const frame = await waitForFrame(ui, { 'isn\'t available yet, so it can\'t be saved': 2 })

  t.is(count(frame, 'isn\'t available yet, so it can\'t be saved'), 2, 'both explain')
  t.is(save.calls.length, 0, 'nothing was saved')
  t.absent(frame.includes('[ Download ]'), 'no Download button on content that isn\'t available')
})

test('boxes: an element that fails to load leaves its neighbours intact', async t => {
  const ui = await mountPage(t, [
    'Text before',
    '',
    '::audio[Broken song]{src=does-not-exist.wav}',
    '',
    '::image[Neighbour]{src=logo.png}',
    '',
    'Text after'
  ])
  const frame = await waitForFrame(ui, ['Couldn\'t load'])

  t.ok(frame.includes('Broken song'), 'the broken element is still visible')
  t.ok(frame.includes('Couldn\'t load'), 'it says it could not load')
  t.ok(frame.includes('Text before') && frame.includes('Text after'), 'surrounding text intact')
  t.ok(frame.includes('Neighbour') && frame.includes('image/png'), 'neighbouring media intact')
})

test('boxes: a page with every case shows every caption and throws nothing', async t => {
  let invalidSizes = 0
  const originalResize = TextRenderable.prototype.onResize
  TextRenderable.prototype.onResize = function (width, height) {
    if (!Number.isInteger(width) || !Number.isInteger(height)) invalidSizes++
    return originalResize.call(this, width, height)
  }
  t.teardown(() => { TextRenderable.prototype.onResize = originalResize })

  const captions = ['Trailer', 'Logo', 'Ogg song', 'Theme song', 'Talk', 'Old file', 'Missing one', 'Podcast episode', 'Broken song', 'Playable tone']
  const ui = await mountPage(t, [
    '::video[Trailer]{src=clips/trailer.mp4}',
    '::image[Logo]{src=logo.png}',
    '::audio[Ogg song]{src=tone.ogg}',
    '::audio[Theme song]{src=swarmfs://9f2ca1b3}',
    '::video[Talk]{src=hyper://ab12cd34/talk.mp4}',
    '::audio[Old file]{src=ftp://files.example/a.mp3}',
    '::audio[Missing one]',
    '::audio[Podcast episode]{src=https://example.com/episodes/42.mp3}',
    '::audio[Broken song]{src=does-not-exist.wav}',
    '::audio[Playable tone]{src=tone.wav}'
  ].join('\n\n').split('\n'), { height: 80 })
  const frame = await waitForFrame(ui, ['Can\'t be played here', 'Couldn\'t load'])

  for (const caption of captions) t.ok(frame.includes(caption), `"${caption}" is visible (SC-006)`)
  t.is(ui.reconciler.mediaWidgets.length, captions.length, 'every media element has a widget')
  t.is(invalidSizes, 0, 'nothing was laid out with an invalid size (SC-007)')
})
