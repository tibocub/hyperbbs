/**
 * test/brittle/media/audio-engine.js
 *
 * src/media/audio-engine.js. SILENT: decoding runs through a mixer with no
 * speakers, and every playback case sets volume 0 before playing. Playback
 * cases pass with a comment when this machine has no audio output.
 *
 * No top-level await: awaiting before tests are registered lets brittle finish
 * its count early and report 0/0 with exit 0, even when tests then throw.
 *
 * Needs --experimental-ffi (OpenTUI). See the Notes in specs/001-hypersite-media/tasks.md.
 */

import test from 'brittle'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Audio } from '@opentui/core'
import { createAudioEngine } from '../../../src/media/audio-engine.js'

const here = dirname(fileURLToPath(import.meta.url))
const fixture = (name) => new Uint8Array(readFileSync(resolve(here, '../../fixtures/media', name)))
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const near = (actual, expected, tolerance) => Math.abs(actual - expected) <= tolerance + 1e-9

/** A mono 44.1 kHz 16-bit WAV tone of any length, built in memory. */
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
/** True when this machine has no usable audio output. Checked once, lazily. */
async function noAudioDevice () {
  if (noDeviceCache === undefined) {
    const engine = createAudioEngine()
    noDeviceCache = (await engine.probe(fixture('tone.wav'))).noOutput
    engine.dispose()
  }
  return noDeviceCache
}

/** Returns true (and records why) when a playback case must be skipped. */
async function skipWithoutDevice (t) {
  if (!(await noAudioDevice())) return false
  t.comment('skipped: no audio output on this machine')
  t.pass('no audio device')
  return true
}

// ── Can these bytes be played? (T020) ─────────────────────────────────────────

test('audio-engine: WAV, MP3 and FLAC are playable', async t => {
  const engine = createAudioEngine()
  t.teardown(() => engine.dispose())

  for (const name of ['tone.wav', 'tone.mp3', 'tone.flac']) {
    const result = await engine.probe(fixture(name))
    t.is(result.playable, true, `${name} is playable`)
  }
})

test('audio-engine: OGG and non-audio bytes are not playable', async t => {
  const engine = createAudioEngine()
  t.teardown(() => engine.dispose())

  for (const name of ['tone.ogg', 'not-audio.mp3']) {
    const result = await engine.probe(fixture(name))
    t.is(result.playable, false, `${name} is not playable`)
  }
})

test('audio-engine: probing never throws', async t => {
  const engine = createAudioEngine()
  t.teardown(() => engine.dispose())

  await t.execution(async () => { await engine.probe(new Uint8Array(0)) })
  await t.execution(async () => { await engine.probe(null) })
})

test('audio-engine: no audio output is reported when the playback engine cannot start', async t => {
  const engine = createAudioEngine({
    createAudio: (options) => {
      if (options && options.autoStart) throw new Error('no audio device')
      return Audio.create(options)
    }
  })
  t.teardown(() => engine.dispose())

  const result = await engine.probe(fixture('tone.wav'))
  t.is(result.playable, true, 'the file itself is still playable')
  t.is(result.noOutput, true, 'but there is nowhere to play it')
})

// ── Loading and decoding (T031) ───────────────────────────────────────────────

test('audio-engine: loading gives the exact length and compact decoded sound', async t => {
  const engine = createAudioEngine()
  t.teardown(() => engine.dispose())

  for (const name of ['tone.wav', 'tone.mp3', 'tone.flac']) {
    const player = await engine.load(fixture(name))
    t.ok(player, `${name} loaded`)
    t.ok(near(player.lengthSeconds, 0.5, 0.1), `${name} length ${player.lengthSeconds} is within 0.1 s of 0.5 s`)
    t.is(player.reduced, false, `${name} is not in reduced mode`)
    t.ok(player.pcm instanceof Int16Array, `${name} decoded sound is stored as 16-bit samples`)
    t.is(player.state, 'ready', `${name} is ready`)
  }
})

test('audio-engine: a silent passage does not cut the length short', async t => {
  const engine = createAudioEngine()
  t.teardown(() => engine.dispose())

  const player = await engine.load(fixture('silent-middle.wav'))
  t.ok(near(player.lengthSeconds, 2.0, 0.1),
    `length ${player.lengthSeconds} is about 2.0 s - a silence check would have stopped at 0.5 s`)
})

test('audio-engine: content that cannot be played does not load', async t => {
  const engine = createAudioEngine()
  t.teardown(() => engine.dispose())

  t.is(await engine.load(fixture('tone.ogg')), null, 'OGG gives no player')
  t.is(await engine.load(fixture('not-audio.mp3')), null, 'non-audio bytes give no player')
})

test('audio-engine: decoding lets other work run in between', async t => {
  const engine = createAudioEngine()
  t.teardown(() => engine.dispose())

  let otherWorkRan = false
  setImmediate(() => { otherWorkRan = true })
  await engine.load(fixture('silent-middle.wav'))
  t.ok(otherWorkRan, 'decoding yielded, so the interface would stay responsive')
})

test('audio-engine: a file longer than the decode cap uses reduced mode', async t => {
  const engine = createAudioEngine({ decodeCapSeconds: 1 })
  t.teardown(() => engine.dispose())

  const player = await engine.load(fixture('silent-middle.wav'))
  t.ok(player, 'still playable')
  t.is(player.reduced, true, 'reduced mode')
  t.is(player.lengthSeconds, null, 'no total length')
  t.is(player.pcm, null, 'no decoded sound kept in memory')
})

test('audio-engine: nothing plays just because a file loaded', async t => {
  const engine = createAudioEngine()
  t.teardown(() => engine.dispose())

  const player = await engine.load(fixture('tone.wav'))
  t.is(player.state, 'ready')
  t.is(engine.activeVoices(), 0, 'no sound is playing')
})

test('audio-engine: volume is kept between 0 and 1', async t => {
  const engine = createAudioEngine()
  t.teardown(() => engine.dispose())

  const player = await engine.load(fixture('tone.wav'))
  player.setVolume(1.5)
  t.is(player.volume, 1)
  player.setVolume(-1)
  t.is(player.volume, 0)
  player.setVolume(0.4)
  t.ok(near(player.volume, 0.4, 1e-9))
})

// ── Playback (T031) — volume 0, skipped without an audio device ──────────────

test('audio-engine: pause holds the position and resume continues from it', async t => {
  if (await skipWithoutDevice(t)) return
  const engine = createAudioEngine()
  t.teardown(() => engine.dispose())

  const player = await engine.load(toneWav(5))
  player.setVolume(0)
  player.play()
  t.is(player.state, 'playing')
  await sleep(400)

  player.pause()
  t.is(player.state, 'paused')
  const pausedAt = player.position()
  t.ok(pausedAt > 0.2, `position advanced while playing (${pausedAt.toFixed(2)} s)`)
  t.is(engine.activeVoices(), 0, 'no sound while paused')

  await sleep(300)
  t.ok(near(player.position(), pausedAt, 0.05), 'position held while paused')

  player.play()
  t.ok(near(player.position(), pausedAt, 0.25), 'resumed within 0.25 s of the paused point')
  await sleep(200)
  t.ok(player.position() > pausedAt, 'and keeps going from there')
  player.pause()
})

test('audio-engine: seeking lands within 0.25 s of the chosen point', async t => {
  if (await skipWithoutDevice(t)) return
  const engine = createAudioEngine()
  t.teardown(() => engine.dispose())

  const player = await engine.load(toneWav(5))
  player.setVolume(0)
  player.seek(3)
  t.ok(near(player.position(), 3, 0.25), 'seek while stopped')

  player.play()
  await sleep(100)
  const pos = player.position()
  t.ok(pos >= 3 - 0.25 && pos <= 3.6, `playback continues from the seek point (${pos.toFixed(2)} s)`)
  player.pause()
})

test('audio-engine: reaching the end returns to the start', async t => {
  if (await skipWithoutDevice(t)) return
  const engine = createAudioEngine()
  t.teardown(() => engine.dispose())

  const player = await engine.load(fixture('tone.wav'))
  player.setVolume(0)
  player.play()
  await sleep(1000)
  t.is(player.state, 'ended')
  t.is(player.position(), 0, 'back at the start')
})

test('audio-engine: only one sound plays at a time', async t => {
  if (await skipWithoutDevice(t)) return
  const engine = createAudioEngine()
  t.teardown(() => engine.dispose())

  const first = await engine.load(toneWav(5))
  const second = await engine.load(toneWav(5))
  first.setVolume(0)
  second.setVolume(0)

  first.play()
  second.play()
  t.is(first.state, 'paused', 'starting the second paused the first')
  t.is(second.state, 'playing')
  t.is(engine.activeVoices(), 1, 'exactly one sound')
  second.pause()
})

test('audio-engine: disposing a player stops it and releases its sound', async t => {
  if (await skipWithoutDevice(t)) return
  const engine = createAudioEngine()
  t.teardown(() => engine.dispose())

  const player = await engine.load(toneWav(5))
  player.setVolume(0)
  player.play()
  await sleep(100)
  player.dispose()
  t.is(engine.activeVoices(), 0, 'no sound after dispose')
  t.is(player.pcm, null, 'decoded sound released')
})

// ── After dispose (regression) ───────────────────────────────────────────────
// Kept last: before the fix, a load still running when the engine was disposed
// kept using the freed decoder, and later calls quietly created new native
// engines that nothing disposed — the test process then crashed on exit (139).

test('audio-engine: a disposed engine never creates or uses engines again', async t => {
  let created = 0
  const engine = createAudioEngine({
    createAudio: (options) => { created++; return Audio.create(options) }
  })

  // A load that is still decoding when the page goes away.
  const pending = engine.load(toneWav(3))
  await new Promise(resolve => setImmediate(resolve))
  engine.dispose()
  const createdAtDispose = created

  t.is(await pending, null, 'a load interrupted by dispose gives no player')
  t.alike(await engine.probe(fixture('tone.wav')), { playable: false, noOutput: true }, 'probing after dispose plays nothing')
  t.is(await engine.load(fixture('tone.wav')), null, 'loading after dispose gives no player')
  t.is(created, createdAtDispose, 'no engine was created after dispose')
  t.execution(() => engine.dispose(), 'disposing twice is harmless')
})
