/**
 * src/media/audio-engine.js
 *
 * TERMINAL-SPECIFIC: uses OpenTUI's audio engine (needs --experimental-ffi).
 *
 * Two engines, created lazily (specs/001-hypersite-media/research.md R3):
 *   - a DECODER that runs its mixer without speakers, used to test whether
 *     bytes are playable and, later, to decode them for pause/seek/length;
 *   - a PLAYBACK engine on the speakers.
 * They were verified to run side by side without interfering.
 */

import { Audio } from '@opentui/core'

export const SAMPLE_RATE = 48000
export const CHANNELS = 2

/**
 * @param {object} [options]
 * @param {(options: object) => Audio} [options.createAudio] - injectable for
 *   tests; defaults to Audio.create
 */
export function createAudioEngine({ createAudio = (options) => Audio.create(options) } = {}) {
  let decoder = null
  let playback = null
  let playbackUnavailable = false

  // OpenTUI's Audio is an EventEmitter. An 'error' event with no listener
  // would throw, so every engine gets a listener the moment it exists. Engine
  // errors are reported through return values instead (e.g. loadSound -> null).
  const quiet = (audio) => {
    if (audio && typeof audio.on === 'function') audio.on('error', () => {})
    return audio
  }

  function getDecoder() {
    if (!decoder) {
      decoder = quiet(createAudio({ autoStart: false, sampleRate: SAMPLE_RATE, playbackChannels: CHANNELS }))
      decoder.startMixer()
    }
    return decoder
  }

  /** The speaker engine, or null when there is no usable audio output. */
  function getPlayback() {
    if (playback || playbackUnavailable) return playback
    try {
      playback = quiet(createAudio({ autoStart: true }))
      if (!playback.isStarted()) {
        playback.dispose()
        playback = null
        playbackUnavailable = true
      }
    } catch {
      playback = null
      playbackUnavailable = true
    }
    return playback
  }

  /**
   * Can these bytes be played here? Decided by the engine accepting them —
   * never by a declared type or file name. Never throws.
   *
   * @param {Uint8Array} bytes
   * @returns {Promise<{ playable: boolean, noOutput: boolean }>}
   */
  async function probe(bytes) {
    const noOutput = getPlayback() === null

    if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
      return { playable: false, noOutput }
    }

    try {
      const engine = getDecoder()
      const sound = engine.loadSound(bytes)
      if (sound === null || sound === undefined) return { playable: false, noOutput }
      engine.unloadSound(sound)
      return { playable: true, noOutput }
    } catch {
      return { playable: false, noOutput }
    }
  }

  function dispose() {
    try { decoder?.dispose() } catch {}
    try { playback?.dispose() } catch {}
    decoder = null
    playback = null
  }

  return { probe, dispose }
}
