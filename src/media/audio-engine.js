/**
 * src/media/audio-engine.js
 *
 * TERMINAL-SPECIFIC: uses OpenTUI's audio engine (needs --experimental-ffi).
 *
 * OpenTUI's engine can play, stop, loop and set volume, but has no pause, seek,
 * position or length. This module builds all four from what it does provide
 * (specs/001-hypersite-media/research.md R3):
 *
 *   - A DECODER engine runs its mixer without speakers, turning a file into raw
 *     sound far faster than real time. That gives the exact length, and keeps
 *     the decoded sound as 16-bit samples.
 *   - A PLAYBACK engine plays through the speakers. Pausing, resuming and
 *     seeking play a WAV clip rebuilt from the decoded sound at the wanted
 *     point. Position = where the clip started + frames mixed since.
 *
 * The two engines were verified to run side by side without interfering.
 * Files longer than the decode cap use REDUCED MODE: the original bytes play
 * directly, with play/stop, elapsed time and volume — but no length or seeking.
 */

import { Audio } from '@opentui/core'

export const SAMPLE_RATE = 48000
export const CHANNELS = 2

/** Decode 0.1 s at a time: bounds the length error to the 0.1 s allowed by SC-004. */
const STEP_FRAMES = 4800
/** Yield to other work after this many decode steps (1 s of sound). */
const STEPS_PER_YIELD = 10
/**
 * Default decode cap (research R6): 5 minutes, about 58 MB of 16-bit stereo sound.
 * Measured peak while loading and seeking a near-cap file: about 340 MB of process
 * memory. A 10-minute cap measured about 660 MB, so it was lowered.
 */
export const DEFAULT_DECODE_CAP_SECONDS = 300

const yieldToOtherWork = () => new Promise(resolve => setImmediate(resolve))

/** Float samples (-1..1) to 16-bit integers. */
function toInt16(floats) {
  const out = new Int16Array(floats.length)
  for (let i = 0; i < floats.length; i++) {
    const s = floats[i] < -1 ? -1 : floats[i] > 1 ? 1 : floats[i]
    out[i] = s < 0 ? s * 32768 : s * 32767
  }
  return out
}

/** Wrap 16-bit interleaved samples in a WAV header so the engine can load them. */
function wavFromPcm(pcm) {
  const dataBytes = pcm.length * 2
  const out = new Uint8Array(44 + dataBytes)
  const v = new DataView(out.buffer)
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)) }
  str(0, 'RIFF'); v.setUint32(4, 36 + dataBytes, true); str(8, 'WAVE')
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, CHANNELS, true)
  v.setUint32(24, SAMPLE_RATE, true); v.setUint32(28, SAMPLE_RATE * CHANNELS * 2, true)
  v.setUint16(32, CHANNELS * 2, true); v.setUint16(34, 16, true)
  str(36, 'data'); v.setUint32(40, dataBytes, true)
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, pcm[i], true)
  return out
}

/**
 * @param {object} [options]
 * @param {(options: object) => Audio} [options.createAudio] - injectable for tests
 * @param {number} [options.decodeCapSeconds] - longer files use reduced mode
 */
export function createAudioEngine({
  createAudio = (options) => Audio.create(options),
  decodeCapSeconds = DEFAULT_DECODE_CAP_SECONDS,
} = {}) {
  let decoder = null
  let playback = null
  let playbackUnavailable = false
  let current = null          // the one player allowed to be playing
  let groupCounter = 0
  // Once disposed, nothing may create or touch a native engine again: a load
  // still decoding would use a freed decoder, and a new engine would never be
  // disposed (the process then crashes on exit).
  let disposed = false

  // Audio is an EventEmitter; an 'error' event with no listener would throw.
  // Failures are reported through return values instead (loadSound -> null...).
  const quiet = (audio) => {
    if (audio && typeof audio.on === 'function') audio.on('error', () => {})
    return audio
  }

  function getDecoder() {
    if (disposed) return null
    if (!decoder) {
      decoder = quiet(createAudio({ autoStart: false, sampleRate: SAMPLE_RATE, playbackChannels: CHANNELS }))
      decoder.startMixer()
    }
    return decoder
  }

  /** The speaker engine, or null when there is no usable audio output. */
  function getPlayback() {
    if (disposed) return null
    if (playback || playbackUnavailable) return playback
    try {
      playback = quiet(createAudio({ autoStart: true, sampleRate: SAMPLE_RATE, playbackChannels: CHANNELS }))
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

  const framesMixed = () => {
    const stats = playback?.getStats?.()
    return stats ? stats.framesMixed : 0n
  }

  /** Stopping a sound that already ended fails with engine code -4. That's normal. */
  const stopQuietly = (engine, voice) => {
    if (engine && voice !== null && voice !== undefined) {
      try { engine.stopVoice(voice) } catch {}
    }
  }
  const unloadQuietly = (engine, sound) => {
    if (engine && sound !== null && sound !== undefined) {
      try { engine.unloadSound(sound) } catch {}
    }
  }

  /**
   * Can these bytes be played here? Decided by the engine accepting them —
   * never by a declared type or file name. Never throws.
   *
   * @param {Uint8Array} bytes
   * @returns {Promise<{ playable: boolean, noOutput: boolean }>}
   */
  async function probe(bytes) {
    if (disposed) return { playable: false, noOutput: true }
    const noOutput = getPlayback() === null
    if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) return { playable: false, noOutput }
    try {
      const engine = getDecoder()
      const sound = engine.loadSound(bytes)
      if (sound === null || sound === undefined) return { playable: false, noOutput }
      unloadQuietly(engine, sound)
      return { playable: true, noOutput }
    } catch {
      return { playable: false, noOutput }
    }
  }

  /**
   * Decode a file and return a player, or null when the bytes can't be played.
   * Nothing plays until the player's play() is called.
   *
   * @param {Uint8Array} bytes
   */
  async function load(bytes) {
    if (disposed) return null
    if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) return null

    let engine
    let sound
    let voice
    try {
      engine = getDecoder()
      sound = engine.loadSound(bytes)
      if (sound === null || sound === undefined) return null
      voice = engine.play(sound, { volume: 1 })
      if (voice === null || voice === undefined) {
        unloadQuietly(engine, sound)
        return null
      }
    } catch {
      return null
    }

    const capFrames = Math.floor(decodeCapSeconds * SAMPLE_RATE)
    const chunks = []
    let frames = 0
    let reduced = false
    let lastChunkSamples = 0

    try {
      for (let step = 1; ; step++) {
        const floats = engine.mixFrames(STEP_FRAMES, CHANNELS)
        if (!floats) break
        frames += floats.length / CHANNELS
        if (frames > capFrames) { reduced = true; break }
        chunks.push(toInt16(floats))
        lastChunkSamples = floats.length
        // The engine's own "sound finished" signal — never silence, which would
        // cut a song short at its first quiet passage.
        if (engine.getStats().voicesActive === 0) break
        if (step % STEPS_PER_YIELD === 0) {
          await yieldToOtherWork()
          if (disposed) return null
        }
      }
    } finally {
      // After dispose the decoder is already freed along with its sounds.
      if (!disposed) {
        stopQuietly(engine, voice)
        unloadQuietly(engine, sound)
      }
    }

    if (reduced) {
      chunks.length = 0
      return createPlayer({ bytes, pcm: null, lengthFrames: null, reduced: true })
    }

    let total = 0
    for (const c of chunks) total += c.length
    const all = new Int16Array(total)
    let offset = 0
    for (const c of chunks) { all.set(c, offset); offset += c.length }

    // The last step ran past the end of the sound and was padded with silence.
    // Trim trailing silence within that last step only, so a real silent
    // ending elsewhere is never removed.
    let end = all.length
    const floor = Math.max(0, all.length - lastChunkSamples)
    while (end > floor && all[end - 1] === 0) end--
    end -= end % CHANNELS

    const pcm = all.slice(0, end)
    return createPlayer({ bytes: null, pcm, lengthFrames: pcm.length / CHANNELS, reduced: false })
  }

  function createPlayer({ bytes, pcm, lengthFrames, reduced }) {
    let state = 'ready'
    let startOffsetFrames = 0
    let mixedAtStart = 0n
    let voice = null
    let sound = null
    let group = null
    let volume = 1

    function currentFrames() {
      if (state !== 'playing') return startOffsetFrames
      return startOffsetFrames + Number(framesMixed() - mixedAtStart)
    }

    function releaseSound() {
      stopQuietly(playback, voice)
      unloadQuietly(playback, sound)
      voice = null
      sound = null
    }

    function markEnded() {
      releaseSound()
      state = 'ended'
      startOffsetFrames = 0
      if (current === player) current = null
    }

    /** Notice the end of playback without anyone having to poll position(). */
    function refresh() {
      if (state !== 'playing') return
      if (lengthFrames !== null) {
        if (currentFrames() >= lengthFrames) markEnded()
      } else if (playback && playback.getStats().voicesActive === 0) {
        markEnded()
      }
    }

    function applyVolume() {
      if (!playback) return
      if (group === null) {
        try { group = playback.group(`hyperbbs-player-${++groupCounter}`) } catch { group = null }
      }
      if (group !== null && group !== undefined) {
        try { playback.setGroupVolume(group, volume) } catch {}
      }
    }

    const player = {
      reduced,
      lengthSeconds: lengthFrames === null ? null : lengthFrames / SAMPLE_RATE,
      get pcm() { return pcm },
      get state() { refresh(); return state },
      get volume() { return volume },

      /** Current position in seconds. */
      position() {
        refresh()
        if (state === 'ended') return 0
        return currentFrames() / SAMPLE_RATE
      },

      play() {
        refresh()
        if (state === 'playing' || state === 'disposed') return
        const engine = getPlayback()
        if (!engine) return
        if (current && current !== player) current.pause()
        if (state === 'ended') startOffsetFrames = 0

        applyVolume()
        const clip = reduced ? bytes : wavFromPcm(pcm.subarray(startOffsetFrames * CHANNELS))
        releaseSound()
        sound = engine.loadSound(clip)
        if (sound === null || sound === undefined) return
        const options = group !== null && group !== undefined ? { volume: 1, groupId: group } : { volume }
        voice = engine.play(sound, options)
        if (voice === null || voice === undefined) { releaseSound(); return }

        mixedAtStart = framesMixed()
        state = 'playing'
        current = player
      },

      pause() {
        refresh()
        if (state !== 'playing') return
        // Reduced mode can't resume mid-file, so pausing means starting over.
        startOffsetFrames = reduced ? 0 : Math.min(currentFrames(), lengthFrames)
        releaseSound()
        state = 'paused'
        if (current === player) current = null
      },

      seek(seconds) {
        if (reduced || state === 'disposed' || lengthFrames === null) return
        refresh()
        const target = Math.max(0, Math.min(lengthFrames, Math.round(Number(seconds) * SAMPLE_RATE)))
        const wasPlaying = state === 'playing'
        if (wasPlaying) {
          releaseSound()
          state = 'paused'
          if (current === player) current = null
        } else if (state === 'ended') {
          state = 'paused'
        }
        startOffsetFrames = target
        if (wasPlaying) player.play()
      },

      setVolume(v) {
        const n = Number(v)
        volume = Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : volume
        if (state === 'playing') applyVolume()
      },

      dispose() {
        releaseSound()
        pcm = null
        bytes = null
        state = 'disposed'
        if (current === player) current = null
      },
    }

    return player
  }

  /** How many sounds the speaker engine is playing right now. */
  function activeVoices() {
    if (!playback) return 0
    try { return playback.getStats().voicesActive } catch { return 0 }
  }

  function dispose() {
    if (disposed) return
    if (current) {
      try { current.dispose() } catch {}
      current = null
    }
    disposed = true
    try { decoder?.dispose() } catch {}
    try { playback?.dispose() } catch {}
    decoder = null
    playback = null
  }

  return { probe, load, activeVoices, dispose }
}
