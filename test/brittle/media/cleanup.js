/**
 * test/brittle/media/cleanup.js
 *
 * Leaving a page must stop its sound and release decoded audio (FR-014).
 * Today the shell only removes widgets from the screen, which does not stop
 * sound already playing in the audio engine.
 *
 * Driven through the real BrowserShell and a headless renderer. SILENT: the
 * player is set to volume 0 before playing. Passes with a comment when this
 * machine has no audio output.
 *
 * No top-level await: awaiting before tests are registered lets brittle finish
 * its count early and report 0/0 with exit 0, even when tests then throw.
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

let noDeviceCache
async function skipWithoutDevice (t) {
  if (noDeviceCache === undefined) {
    const engine = createAudioEngine()
    noDeviceCache = (await engine.probe(toneWav(0.2))).noOutput
    engine.dispose()
  }
  if (!noDeviceCache) return false
  t.comment('skipped: no audio output on this machine')
  t.pass('no audio device')
  return true
}

/** Two pages in a temporary folder: one with a 5-second song, one without. */
function makePages (t) {
  const dir = mkdtempSync(join(tmpdir(), 'hyperbbs-media-cleanup-'))
  t.teardown(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'long.wav'), toneWav(5))
  writeFileSync(join(dir, 'song.hmd'), '::audio[Song]{src=long.wav}\n')
  writeFileSync(join(dir, 'other.hmd'), '# Another page\n')
  return { song: join(dir, 'song.hmd'), other: join(dir, 'other.hmd') }
}

/** Wait until the page's media widget has a loaded player. */
async function waitForPlayer (shell) {
  for (let i = 0; i < 60; i++) {
    const widget = shell._reconciler?.mediaWidgets?.[0]
    const player = widget?.mediaParts?.player
    if (player) return { widget, player }
    await sleep(50)
  }
  throw new Error('the audio player never finished loading')
}

async function startShell (t) {
  const setup = await createTestRenderer({ width: 100, height: 30 })
  t.teardown(() => setup.renderer.destroy())
  const engine = createAudioEngine()
  t.teardown(() => engine.dispose())
  const shell = new BrowserShell(setup.renderer, { media: { engine } })
  return { setup, engine, shell }
}

test('cleanup: loading another page stops the sound and releases decoded audio', async t => {
  if (await skipWithoutDevice(t)) return
  const pages = makePages(t)
  const { engine, shell } = await startShell(t)
  t.teardown(() => shell.destroy())

  await shell.loadFile(pages.song)
  const { player } = await waitForPlayer(shell)
  player.setVolume(0)
  player.play()
  await sleep(200)
  t.is(engine.activeVoices(), 1, 'the song is playing before the page changes')

  await shell.loadFile(pages.other)
  t.is(engine.activeVoices(), 0, 'no sound after the page changed')
  t.is(player.pcm, null, 'decoded audio released')
})

test('cleanup: closing the browser stops the sound', async t => {
  if (await skipWithoutDevice(t)) return
  const pages = makePages(t)
  const { engine, shell } = await startShell(t)

  await shell.loadFile(pages.song)
  const { player } = await waitForPlayer(shell)
  player.setVolume(0)
  player.play()
  await sleep(200)
  t.is(engine.activeVoices(), 1, 'the song is playing')

  shell.destroy()
  t.is(engine.activeVoices(), 0, 'no sound after destroy()')
  t.is(player.pcm, null, 'decoded audio released')
})
