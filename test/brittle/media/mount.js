/**
 * test/brittle/media/mount.js
 *
 * Every media node must appear on screen. Today the reconciler silently skips
 * node types it has no mapping for, so media would vanish.
 *
 * Needs --experimental-ffi (OpenTUI). See the Notes in specs/001-hypersite-media/tasks.md.
 */

import { rendererTest as test } from './helpers-renderer.js'
import { createTestRenderer } from '@opentui/core/testing'
import { parse } from 'hypermd'
import { Reconciler } from '../../../src/reconciler.js'

const PAGE = [
  '::audio[Theme song]{src=swarmfs://9f2ca1b3}',
  '',
  '::video[Trailer]{src=clips/trailer.mp4}',
  '',
  '::image[Logo]{src=logo.png}',
  '',
  'Before ![A photo](photos/sea.jpg) after'
].join('\n')

async function mountPage (t) {
  const setup = await createTestRenderer({ width: 80, height: 30 })
  t.teardown(() => setup.renderer.destroy())
  const reconciler = new Reconciler(setup.renderer)
  return { ...setup, reconciler }
}

test('mount: every media node shows its caption', async t => {
  const { renderer, renderOnce, captureCharFrame, reconciler } = await mountPage(t)

  reconciler.mountDocument(parse(PAGE).nodes, renderer.root)
  await renderOnce()
  const frame = captureCharFrame()

  for (const caption of ['Theme song', 'Trailer', 'Logo', 'A photo']) {
    t.ok(frame.includes(caption), `"${caption}" is visible`)
  }
})

test('mount: dispose() reaches every media widget', async t => {
  const { renderer, reconciler } = await mountPage(t)

  reconciler.mountDocument(parse(PAGE).nodes, renderer.root)

  t.is(typeof reconciler.dispose, 'function', 'the reconciler can dispose')
  t.ok(Array.isArray(reconciler.mediaWidgets), 'media widgets are tracked')
  t.is(reconciler.mediaWidgets.length, 4, 'all four media widgets are tracked')

  let disposed = 0
  for (const widget of reconciler.mediaWidgets) {
    const original = widget.disposeMedia
    widget.disposeMedia = function () {
      disposed++
      if (original) original.call(this)
    }
  }
  reconciler.dispose()
  t.is(disposed, 4, 'dispose() reached every media widget')
})

test('mount: media widgets never send events to page scripts', async t => {
  const { renderer, reconciler } = await mountPage(t)

  const emitted = []
  const originalEmit = reconciler.emit.bind(reconciler)
  reconciler.emit = (name, ...rest) => {
    emitted.push(name)
    return originalEmit(name, ...rest)
  }

  reconciler.mountDocument(parse(PAGE).nodes, renderer.root)
  t.alike(emitted, [], 'mounting media emitted nothing')
})
