/**
 * test/brittle/media/hypermd-media-parse.js
 *
 * HyperMD's media nodes, tested from HyperBBS because HyperMD has no real test
 * suite of its own. Covers specs/001-hypersite-media/contracts/hypermd-media-nodes.md.
 *
 * Run: npx brittle-node test/brittle/media/hypermd-media-parse.js
 */

import test from 'brittle'
import { parse, NodeTypes } from 'hypermd'

/** Every node in a tree, depth-first. */
function allNodes (nodes, out = []) {
  for (const n of nodes) {
    out.push(n)
    if (n.children && n.children.length) allNodes(n.children, out)
  }
  return out
}

/** Concatenated text of a node's descendants. */
function textOf (node) {
  return allNodes(node.children ?? [])
    .filter(n => n.type === 'Text')
    .map(n => n.props.value)
    .join('')
}

test('media: node type constants are exported', t => {
  t.is(NodeTypes.AUDIO_NODE, 'AudioNode')
  t.is(NodeTypes.VIDEO_NODE, 'VideoNode')
  t.is(NodeTypes.IMAGE_NODE, 'ImageNode')
})

test('media: ::audio ::video ::image ::img produce media nodes with their props', t => {
  const doc = parse([
    '::audio[Theme song]{src=swarmfs://9f2ca1b3 type=audio/mpeg}',
    '',
    '::video[Trailer]{src=clips/trailer.mp4}',
    '',
    '::image[Logo]{src=logo.png}',
    '',
    '::img[Small logo]{src=logo-small.png}'
  ].join('\n'))

  const media = doc.nodes
  t.is(media.length, 4, 'four top-level media nodes')

  const [audio, video, image, img] = media
  t.is(audio.type, 'AudioNode')
  t.is(audio.props.src, 'swarmfs://9f2ca1b3', 'address kept exactly')
  t.is(audio.props.label, 'Theme song', 'caption from [...]')
  t.is(audio.props.type, 'audio/mpeg', 'declared type kept')
  t.is(audio.props.origin, 'directive')
  t.is(audio.props.error, null)

  t.is(video.type, 'VideoNode')
  t.is(video.props.src, 'clips/trailer.mp4')

  t.is(image.type, 'ImageNode')
  t.is(image.props.src, 'logo.png')

  t.is(img.type, 'ImageNode', '::img is the same as ::image')
  t.is(img.props.label, 'Small logo')
})

test('media: src is never turned into a number', t => {
  const doc = parse('::audio[Numbered]{src=12345}')
  const [audio] = doc.nodes
  t.is(audio.props.src, '12345')
  t.is(typeof audio.props.src, 'string')
})

test('media: a media directive without src still appears, flagged', t => {
  const doc = parse('::audio[No address here]')
  const [audio] = doc.nodes
  t.ok(audio, 'the node is not dropped')
  t.is(audio.type, 'AudioNode')
  t.is(audio.props.src, null)
  t.is(audio.props.error, 'missing-src')
  t.is(audio.props.label, 'No address here')
})

test('media: a markdown image is lifted out of its paragraph', t => {
  const doc = parse('Before text ![A photo](photos/sea.jpg "Taken in 2024") after text')

  t.is(doc.nodes.length, 3, 'paragraph, image, paragraph')
  const [before, image, after] = doc.nodes

  t.is(before.type, 'Paragraph')
  t.is(textOf(before), 'Before text ')

  t.is(image.type, 'ImageNode')
  t.is(image.props.src, 'photos/sea.jpg')
  t.is(image.props.label, 'A photo', 'alt becomes the caption')
  t.is(image.props.title, 'Taken in 2024')
  t.is(image.props.origin, 'markdown-image')

  t.is(after.type, 'Paragraph')
  t.is(textOf(after), ' after text')
})

test('media: an image alone in a paragraph leaves no empty paragraphs behind', t => {
  const doc = parse('![Only this](only.png)')
  t.is(doc.nodes.length, 1)
  t.is(doc.nodes[0].type, 'ImageNode')
})

test('media: an image nested inside a link stays inline, but is not dropped', t => {
  const doc = parse('[![Badge](badge.png)](https://example.com)')
  const found = allNodes(doc.nodes).filter(n => n.type === 'ImageNode')
  t.is(found.length, 1, 'the nested image survives')

  const link = allNodes(doc.nodes).find(n => n.type === 'Link')
  t.ok(link, 'the link survives')
  t.ok(allNodes(link.children).some(n => n.type === 'ImageNode'), 'the image is still inside the link')
})

test('media: a plain link to a media file stays a link', t => {
  const doc = parse('Listen to [the song](song.mp3) here.')
  const nodes = allNodes(doc.nodes)
  t.ok(nodes.some(n => n.type === 'Link' && n.props.url === 'song.mp3'), 'link kept')
  t.absent(nodes.some(n => ['AudioNode', 'VideoNode', 'ImageNode'].includes(n.type)), 'linking never embeds')
})
