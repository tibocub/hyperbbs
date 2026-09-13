/**
 * test/brittle/media/audio-player-widget.js
 *
 * The text-drawn audio player (specs/001-hypersite-media/contracts/media-ui.md §1),
 * rendered headlessly with a fake player, so every state and control is
 * deterministic and nothing makes a sound.
 *
 * Needs --experimental-ffi (OpenTUI). See the Notes in specs/001-hypersite-media/tasks.md.
 */

import { rendererTest as test } from './helpers-renderer.js'
import { createTestRenderer } from '@opentui/core/testing'
import { TextRenderable } from '@opentui/core'
import { mountAudioPlayer } from '../../../src/custom-renderables/audio-player.js'

/** A fake player with the same surface as src/media/audio-engine.js players. */
function fakePlayer (overrides = {}) {
  const calls = { play: 0, pause: 0, seek: [], setVolume: [] }
  return {
    state: 'ready',
    reduced: false,
    lengthSeconds: 30,
    volume: 1,
    pcm: new Int16Array(4),
    _position: 0,
    calls,
    position () { return this._position },
    play () { calls.play++; this.state = 'playing' },
    pause () { calls.pause++; this.state = 'paused' },
    seek (seconds) { calls.seek.push(seconds); this._position = seconds },
    setVolume (v) {
      const clamped = Math.max(0, Math.min(1, v))
      calls.setVolume.push(clamped)
      this.volume = clamped
    },
    dispose () { this.disposed = true; this.pcm = null },
    ...overrides
  }
}

async function settle (setup) {
  for (let i = 0; i < 4; i++) {
    await new Promise(r => setImmediate(r))
    await setup.renderOnce()
  }
}

/** Mount a player whose loading we control. */
async function mountPlayer (t, { onDownload } = {}) {
  const setup = await createTestRenderer({ width: 72, height: 18 })
  t.teardown(() => setup.renderer.destroy())

  let finishLoading
  const loading = new Promise(resolve => { finishLoading = resolve })
  const node = {
    type: 'AudioNode',
    id: null,
    props: { label: 'Theme song', src: 'song.mp3', type: null },
    children: []
  }
  const box = mountAudioPlayer(setup.renderer, node, { loadPlayer: () => loading, onDownload })
  setup.renderer.root.add(box)

  return {
    ...setup,
    box,
    async load (result) {
      finishLoading(result)
      await settle(setup)
    }
  }
}

/** The frame row holding the time readout. */
function controlRow (frame) {
  return frame.split('\n').find(line => /\d:\d\d/.test(line)) ?? ''
}

// Regression: marking a renderable live before it is attached starts OpenTUI's
// frame loop in the middle of attaching it, and that frame lays the widget out
// with a NaN size (native "Argument 3 must be a uint32" on every mount).
test('player: attaching the player never lays it out with an invalid size', async t => {
  let invalid = 0
  const originalResize = TextRenderable.prototype.onResize
  TextRenderable.prototype.onResize = function (width, height) {
    if (!Number.isInteger(width) || !Number.isInteger(height)) invalid++
    return originalResize.call(this, width, height)
  }
  t.teardown(() => { TextRenderable.prototype.onResize = originalResize })

  const ui = await mountPlayer(t)
  await ui.load({ player: fakePlayer() })
  await new Promise(resolve => setTimeout(resolve, 200))
  await settle(ui)

  t.is(invalid, 0, 'no text was ever laid out with a NaN or fractional size')
  t.ok(ui.captureCharFrame().includes('0:00 / 0:30'), 'the player still draws itself')
})

test('player: shows Loading… with inactive controls until the file is ready', async t => {
  const ui = await mountPlayer(t)
  await settle(ui)

  t.ok(ui.captureCharFrame().includes('Loading…'), 'Loading… shown')
  t.ok(ui.captureCharFrame().includes('Theme song'), 'caption shown')

  ui.box.focus()
  ui.mockInput.pressKey(' ')
  await settle(ui)
  t.ok(ui.captureCharFrame().includes('Loading…'), 'pressing play while loading does nothing')
})

test('player: ready shows >, the O at the start, and the total length — and nothing plays', async t => {
  const ui = await mountPlayer(t)
  const player = fakePlayer()
  await ui.load({ player })

  const row = controlRow(ui.captureCharFrame())
  t.ok(row.includes('>'), 'play symbol')
  t.ok(row.includes('O'), 'position marker')
  t.ok(row.includes('0:00 / 0:30'), 'elapsed and total time')
  t.is(player.calls.play, 0, 'nothing played before the viewer acted')
})

test('player: Space plays and pauses, and the O and time move', async t => {
  const ui = await mountPlayer(t)
  const player = fakePlayer()
  await ui.load({ player })
  ui.box.focus()

  const markerBefore = controlRow(ui.captureCharFrame()).indexOf('O')

  ui.mockInput.pressKey(' ')
  await settle(ui)
  t.is(player.calls.play, 1, 'Space started playback')
  t.ok(controlRow(ui.captureCharFrame()).includes('||'), 'pause symbol while playing')

  player._position = 15
  await settle(ui)
  const row = controlRow(ui.captureCharFrame())
  t.ok(row.includes('0:15 / 0:30'), 'time redrawn from the player position')
  t.ok(row.indexOf('O') > markerBefore, 'the O moved right')
  t.is(ui.box.live, true, 'redraws every frame while mounted')

  ui.mockInput.pressKey(' ')
  await settle(ui)
  t.is(player.calls.pause, 1, 'Space paused')
  t.ok(controlRow(ui.captureCharFrame()).includes('>'), 'play symbol again')
})

test('player: left and right arrows seek 5 seconds', async t => {
  const ui = await mountPlayer(t)
  const player = fakePlayer({ _position: 10 })
  await ui.load({ player })
  ui.box.focus()

  ui.mockInput.pressArrow('right')
  await settle(ui)
  t.is(player.calls.seek.at(-1), 15, 'right seeks forward 5 s')

  ui.mockInput.pressArrow('left')
  await settle(ui)
  t.is(player.calls.seek.at(-1), 10, 'left seeks back 5 s')

  player._position = 2
  ui.mockInput.pressArrow('left')
  await settle(ui)
  t.is(player.calls.seek.at(-1), 0, 'never seeks before the start')
})

test('player: up and down arrows change the volume by 10%', async t => {
  const ui = await mountPlayer(t)
  const player = fakePlayer({ volume: 0.5 })
  await ui.load({ player })
  ui.box.focus()

  ui.mockInput.pressArrow('up')
  await settle(ui)
  t.ok(Math.abs(player.calls.setVolume.at(-1) - 0.6) < 1e-9, 'up raises by 10%')

  ui.mockInput.pressArrow('down')
  ui.mockInput.pressArrow('down')
  await settle(ui)
  t.ok(Math.abs(player.calls.setVolume.at(-1) - 0.4) < 1e-9, 'down lowers by 10%')
})

test('player: clicking the bar seeks to that point', async t => {
  const ui = await mountPlayer(t)
  const player = fakePlayer()
  await ui.load({ player })

  const { bar } = ui.box.mediaParts
  t.ok(bar && bar.width > 4, 'the bar is exposed and has a width')

  await ui.mockMouse.click(bar.x + Math.floor(bar.width / 2), bar.y)
  await settle(ui)

  const target = player.calls.seek.at(-1)
  t.ok(typeof target === 'number', 'clicking the bar seeks')
  t.ok(Math.abs(target - 15) <= 30 / bar.width + 1, `the middle of the bar seeks near the middle (${target})`)
})

test('player: clicking the volume symbol opens the vertical volume bar', async t => {
  const ui = await mountPlayer(t)
  const player = fakePlayer({ volume: 0.9 })
  await ui.load({ player })

  const { volume } = ui.box.mediaParts
  t.ok(volume, 'the volume control is exposed')
  t.absent(ui.captureCharFrame().includes('90%'), 'closed at first')

  await ui.mockMouse.click(volume.x, volume.y)
  await settle(ui)
  t.ok(ui.captureCharFrame().includes('90%'), 'open, showing the current level')
})

test('player: at the end it shows > back at the start', async t => {
  const ui = await mountPlayer(t)
  const player = fakePlayer()
  await ui.load({ player })

  player.state = 'ended'
  player._position = 0
  await settle(ui)
  const row = controlRow(ui.captureCharFrame())
  t.ok(row.includes('>'), 'play symbol')
  t.ok(row.includes('0:00 / 0:30'), 'back at the start')
})

test('player: a long file says seeking is unavailable and shows no total length', async t => {
  const ui = await mountPlayer(t)
  const player = fakePlayer({ reduced: true, lengthSeconds: null, pcm: null })
  await ui.load({ player })

  const frame = ui.captureCharFrame()
  t.ok(frame.includes('long file — seeking unavailable'), 'explains the reduced mode')
  t.absent(controlRow(frame).includes(' / '), 'no total length')

  ui.box.focus()
  ui.mockInput.pressArrow('right')
  await settle(ui)
  t.is(player.calls.seek.length, 0, 'arrows do not seek')
})

test('player: no audio output shows a message and a Download button', async t => {
  let downloads = 0
  const ui = await mountPlayer(t, { onDownload: () => { downloads++ } })
  await ui.load({ noOutput: true })

  const frame = ui.captureCharFrame()
  t.ok(frame.includes('No audio output available'), 'explains why')
  t.ok(frame.includes('[ Download ]'), 'offers a download')
})

test('player: Download on audio that can\'t play here saves it and says where', async t => {
  let downloads = 0
  const ui = await mountPlayer(t, { onDownload: async () => { downloads++; return '/saved/song.mp3' } })
  await ui.load({ unplayable: true })
  t.is(downloads, 0, 'nothing is saved before the viewer presses')

  const { status } = ui.box.mediaParts
  await ui.mockMouse.click(status.x + 2, status.y)
  await settle(ui)

  t.is(downloads, 1, 'saved exactly once')
  t.ok(ui.captureCharFrame().includes('Saved to /saved/song.mp3'), 'says where it was saved')
})

test('player: Enter on a focused player with no audio output saves the file', async t => {
  let downloads = 0
  const ui = await mountPlayer(t, { onDownload: async () => { downloads++; return '/saved/song.mp3' } })
  await ui.load({ noOutput: true })

  ui.box.focus()
  ui.mockInput.pressEnter()
  await settle(ui)

  t.is(downloads, 1, 'saved exactly once')
  t.ok(ui.captureCharFrame().includes('Saved to /saved/song.mp3'), 'says where it was saved')
})

test('player: disposeMedia() releases the player', async t => {
  const ui = await mountPlayer(t)
  const player = fakePlayer()
  await ui.load({ player })

  ui.box.disposeMedia()
  t.is(player.disposed, true, 'the player was disposed')
})
