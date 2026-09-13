/**
 * test/brittle/media/inline-image.js
 *
 * An image nested inside inline text (for example, inside a link) stays
 * inline — HyperMD only lifts images that sit directly in a paragraph. It must
 * still never vanish: HyperBBS renders it as the text "[image: caption]"
 * (data-model.md §1, "Where images end up").
 *
 * Needs --experimental-ffi (OpenTUI). See the Notes in specs/001-hypersite-media/tasks.md.
 */

import test from 'brittle'
import { parse, NodeTypes } from 'hypermd'
import { flattenInline } from '../../../src/inline-text.js'

const text = (chunks) => chunks.map(c => c.text).join('')

test('inline-image: an image inside a link reads [image: caption]', t => {
  const link = {
    type: NodeTypes.LINK,
    props: { url: 'https://example.com' },
    children: [
      { type: NodeTypes.IMAGE_NODE, id: null, props: { src: 'logo.png', label: 'Logo', title: null, type: null, origin: 'markdown-image', error: null }, children: [] }
    ]
  }
  const chunks = flattenInline([{ type: NodeTypes.TEXT, props: { value: 'See ' }, children: [] }, link])

  t.is(text(chunks), 'See [image: Logo]', 'the image is shown as text')
  t.is(chunks.at(-1).link?.url, 'https://example.com', 'and still carries the link')
})

test('inline-image: an image with no caption still shows', t => {
  const chunks = flattenInline([
    { type: NodeTypes.IMAGE_NODE, id: null, props: { src: 'logo.png', label: null }, children: [] }
  ])
  t.is(text(chunks), '[image]', 'a placeholder, never nothing')
})

test('inline-image: a real linked markdown image never vanishes', t => {
  const { nodes } = parse('Visit [![Logo](logo.png)](https://example.com) today\n')
  const paragraph = nodes.find(n => n.type === NodeTypes.PARAGRAPH)
  t.ok(paragraph, 'the paragraph is kept')
  if (!paragraph) return

  const rendered = text(flattenInline(paragraph.children))
  t.ok(rendered.includes('[image: Logo]'), `the image shows as text (got ${JSON.stringify(rendered)})`)
  t.ok(rendered.includes('Visit') && rendered.includes('today'), 'the surrounding text is kept')
})
