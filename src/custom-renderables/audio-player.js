/**
 * custom-renderables/audio-player.js
 *
 * TERMINAL-SPECIFIC. The text-drawn audio player — the project owner's design
 * (specs/001-hypersite-media/contracts/media-ui.md §1):
 *
 *   ╭ Theme song ─────────────────────────────────────────╮
 *   │ >   ---------O-----------------------   0:48 / 3:12  ▮ │
 *   ╰─────────────────────────────────────────────────────╯
 *
 *   >  / ||   play / pause          Space or Enter, or click
 *   - - O - - progress, O = now    ← / → seek 5 s, or click a point
 *   ▮         volume               ↓ / ↑ 10%, or click to open the vertical bar
 *
 * It draws itself every frame while mounted (live + renderBefore, the same
 * pattern as the marquee), so there is no timer to leak.
 *
 * SCRIPT BOUNDARY (FR-021): this widget never calls reconciler.emit(). Page
 * scripts must not learn what a viewer plays, pauses, seeks or downloads.
 */

import { BoxRenderable, TextRenderable } from '@opentui/core'

const SEEK_STEP_SECONDS = 5
const VOLUME_STEP = 0.1
const VOLUME_LEVELS = 5

/** 0:00 style time. */
function formatTime(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const roundVolume = (v) => Math.round(Math.max(0, Math.min(1, v)) * 10) / 10

/**
 * @param {import('@opentui/core').RenderContext} ctx
 * @param {object} node - an AudioNode
 * @param {object} options
 * @param {() => Promise<{ player?: object, noOutput?: boolean, unplayable?: boolean, failed?: string }>} options.loadPlayer
 * @param {() => void} [options.onDownload]
 * @returns {BoxRenderable} with mediaParts and disposeMedia()
 */
export function mountAudioPlayer(ctx, node, { loadPlayer, onDownload } = {}) {
  const caption = node.props.label || 'Audio'

  const box = new BoxRenderable(ctx, {
    id: node.id ?? undefined,
    border: true,
    borderStyle: 'rounded',
    title: caption,
    flexDirection: 'column',
    width: node.props.width ?? '100%',
    height: 4,
    focusable: true,
  })

  const row = new BoxRenderable(ctx, { flexDirection: 'row', width: '100%', height: 1, gap: 2 })
  // The bar takes whatever space is left (flexBasis 0), so the dashes it draws
  // to fill its own width can never push the time or volume out of the row.
  const playText = new TextRenderable(ctx, { content: '', flexShrink: 0 })
  const bar = new TextRenderable(ctx, { content: '', flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, height: 1, wrapMode: 'none' })
  const timeText = new TextRenderable(ctx, { content: '', flexShrink: 0 })
  const volumeText = new TextRenderable(ctx, { content: '', flexShrink: 0 })
  row.add(playText)
  row.add(bar)
  row.add(timeText)
  row.add(volumeText)

  const status = new TextRenderable(ctx, { content: 'Loading…' })
  const dropdown = new TextRenderable(ctx, { content: '', visible: false })

  box.add(row)
  box.add(status)
  box.add(dropdown)

  let player = null
  let result = null
  let disposed = false
  let volumeOpen = false

  const canSeek = () => player && !player.reduced && player.lengthSeconds

  function drawVolumeDropdown() {
    if (!player) return
    const filled = Math.round(player.volume * VOLUME_LEVELS)
    const lines = [`${Math.round(player.volume * 100)}%`]
    for (let level = VOLUME_LEVELS; level >= 1; level--) lines.push(level <= filled ? '█' : '▒')
    dropdown.content = lines.join('\n')
  }

  function setVolumeOpen(open) {
    volumeOpen = open
    dropdown.visible = open
    box.height = open ? 4 + VOLUME_LEVELS + 1 : 4
    if (open) drawVolumeDropdown()
  }

  function redraw() {
    if (!player) return
    const state = player.state
    const position = player.position()
    const length = player.lengthSeconds

    playText.content = state === 'playing' ? '||' : '>'

    const width = Math.max(5, bar.width || 30)
    if (canSeek()) {
      const at = Math.max(0, Math.min(width - 1, Math.round((position / length) * (width - 1))))
      bar.content = '-'.repeat(at) + 'O' + '-'.repeat(width - 1 - at)
    } else {
      bar.content = '-'.repeat(width)
    }

    timeText.content = canSeek() ? `${formatTime(position)} / ${formatTime(length)}` : formatTime(position)
    volumeText.content = '▮'
    if (volumeOpen) drawVolumeDropdown()
  }

  function togglePlay() {
    if (!player) return
    if (player.state === 'playing') player.pause()
    else player.play()
    redraw()
  }

  function seekBy(delta) {
    if (!canSeek()) return
    const target = Math.max(0, Math.min(player.lengthSeconds, player.position() + delta))
    player.seek(target)
    redraw()
  }

  function changeVolume(delta) {
    if (!player) return
    player.setVolume(roundVolume(player.volume + delta))
    redraw()
  }

  // Go live one microtask later, once the caller has attached the box.
  // A renderable that is already live when attached makes OpenTUI start its
  // frame loop mid-attach, and that frame lays the widget out with a NaN size.
  queueMicrotask(() => { if (!disposed) box.live = true })
  box.renderBefore = function () { redraw() }

  box.onKeyDown = (key) => {
    const name = key?.name
    if (!player) {
      if ((name === 'return' || name === 'space' || key?.sequence === ' ') && (result?.noOutput || result?.unplayable)) download()
      return
    }
    if (name === 'space' || name === 'return' || key?.sequence === ' ') togglePlay()
    else if (name === 'right') seekBy(SEEK_STEP_SECONDS)
    else if (name === 'left') seekBy(-SEEK_STEP_SECONDS)
    else if (name === 'up') changeVolume(VOLUME_STEP)
    else if (name === 'down') changeVolume(-VOLUME_STEP)
  }

  playText.onMouseDown = () => togglePlay()

  bar.onMouseDown = (event) => {
    if (!canSeek()) return
    const span = Math.max(1, bar.width - 1)
    const fraction = Math.max(0, Math.min(1, (event.x - bar.x) / span))
    player.seek(fraction * player.lengthSeconds)
    redraw()
  }

  volumeText.onMouseDown = () => {
    if (!player) return
    setVolumeOpen(!volumeOpen)
    redraw()
  }

  status.onMouseDown = () => {
    if (result && (result.noOutput || result.unplayable)) download()
  }

  let saving = false
  /** Save the file through the app's saver and say where it went. */
  async function download() {
    if (!onDownload || saving || disposed) return
    saving = true
    try {
      const path = await onDownload()
      if (!disposed && path) status.content = `Saved to ${path}`
    } catch {
      if (!disposed) status.content = 'Couldn\'t save this file'
    } finally {
      saving = false
    }
  }

  function apply(loaded) {
    if (disposed) {
      loaded?.player?.dispose?.()
      return
    }
    result = loaded ?? { failed: 'nothing loaded' }

    if (result.player) {
      player = result.player
      status.content = player.reduced ? 'long file — seeking unavailable' : ''
      redraw()
    } else if (result.noOutput) {
      status.content = 'No audio output available   [ Download ]'
    } else if (result.unplayable) {
      status.content = "Can't be played here   [ Download ]"
    } else {
      status.content = `Couldn't load this audio${result.failed ? `: ${result.failed}` : ''}`
    }
  }

  Promise.resolve()
    .then(() => loadPlayer?.())
    .then(apply, (error) => apply({ failed: error?.message ?? 'load failed' }))

  box.mediaParts = {
    bar,
    volume: volumeText,
    play: playText,
    status,
    get player() { return player },
    get ready() { return result !== null },
  }

  box.disposeMedia = () => {
    disposed = true
    box.live = false
    try { player?.dispose?.() } catch {}
    player = null
  }

  return box
}
