/**
 * test/brittle/media/audio-engine.js
 *
 * src/media/audio-engine.js. Silent: decoding uses a mixer with no speakers,
 * and any real playback is at volume 0.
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
