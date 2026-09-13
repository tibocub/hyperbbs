/**
 * test/brittle/media/hyperlinks.js
 *
 * Research R5: plain links in page text should reach the screen as terminal
 * hyperlinks, so terminals that support them let the viewer open the link
 * directly — with HyperBBS taking no part and making no request.
 *
 * OpenTUI stores a link id inside each drawn cell's attribute bits (above the
 * low 8 style bits). captureSpans() masks attributes to those low 8 bits, so it
 * can't show links — this test reads the raw cell attributes from the render
 * buffer instead, and resolves the id back to its address.
 *
 * Whether a particular terminal then shows the link as clickable depends on
 * that terminal's hyperlink support, which OpenTUI detects natively and a
 * headless test can't observe.
 *
 * Needs --experimental-ffi (OpenTUI). See the Notes in specs/001-hypersite-media/tasks.md.
 */

import { rendererTest as test } from './helpers-renderer.js'
import { createTestRenderer } from '@opentui/core/testing'
import { getLinkId, resolveRenderLib } from '@opentui/core'
import { parse } from 'hypermd'
import { Reconciler } from '../../../src/reconciler.js'

/** The raw attribute bits of the cell where `text` starts on screen. */
function rawAttributesAt (setup, text, offset = 0) {
  const rows = setup.captureCharFrame().split('\n')
  const buffer = setup.renderer.currentRenderBuffer
  for (let y = 0; y < rows.length; y++) {
    const x = rows[y].indexOf(text)
    if (x !== -1) return buffer.buffers.attributes[y * buffer.width + x + offset]
  }
  return null
}

test('hyperlinks: a plain link in text is drawn carrying its address', async t => {
  const setup = await createTestRenderer({ width: 80, height: 10 })
  t.teardown(() => setup.renderer.destroy())
  const reconciler = new Reconciler(setup.renderer)
  t.teardown(() => reconciler.dispose())

  reconciler.mountDocument(parse('Read [the site](https://example.com/about) for more.\n').nodes, setup.renderer.root)
  await setup.renderOnce()

  const lib = resolveRenderLib()
  const first = rawAttributesAt(setup, 'the site')
  const last = rawAttributesAt(setup, 'the site', 'the site'.length - 1)
  t.ok(first !== null, 'the link text is on screen')

  t.not(getLinkId(first), 0, 'the first cell of the link text carries a link')
  t.is(lib.linkGetUrl(getLinkId(first)), 'https://example.com/about', 'it resolves to the exact address')
  t.is(getLinkId(last), getLinkId(first), 'the whole link text carries the same link')

  t.is(getLinkId(rawAttributesAt(setup, 'Read')), 0, 'text before the link carries no link')
  t.is(getLinkId(rawAttributesAt(setup, 'for more')), 0, 'text after the link carries no link')
})
