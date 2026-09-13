/**
 * custom-renderables/media-box.js
 *
 * TERMINAL-SPECIFIC. Mounts HyperMD's media nodes (AudioNode, VideoNode,
 * ImageNode) so they are always visible — the reconciler would otherwise skip
 * node types it has no mapping for, and media would silently vanish.
 *
 * This is the foundation version: every media element shows its caption and
 * its address. The full set of states (download box, not available yet,
 * unsupported address, web address, missing address) and the audio player are
 * added by later tasks — see specs/001-hypersite-media/contracts/media-ui.md.
 *
 * SCRIPT BOUNDARY (FR-021): media widgets never call reconciler.emit(). Page
 * scripts must not learn what a viewer plays, pauses or downloads.
 */

import { BoxRenderable, TextRenderable, createTextAttributes } from '@opentui/core'
import { NodeTypes } from 'hypermd'
import { classifyAddress } from '../media/address.js'

const KIND_NAMES = {
  [NodeTypes.AUDIO_NODE]: 'Audio',
  [NodeTypes.VIDEO_NODE]: 'Video',
  [NodeTypes.IMAGE_NODE]: 'Image',
}

/**
 * @param {import('@opentui/core').RenderContext} ctx
 * @param {object} node - an AudioNode, VideoNode or ImageNode
 * @returns {BoxRenderable} the mounted media widget, with a disposeMedia() method
 */
export function mountMedia(ctx, node) {
  const { props } = node
  const caption = props.label || KIND_NAMES[node.type] || 'Media'
  const address = classifyAddress(props.src)

  const box = new BoxRenderable(ctx, {
    id: node.id ?? undefined,
    border: true,
    borderStyle: 'rounded',
    flexDirection: 'column',
    width: props.width ?? '100%',
    height: 4,
  })

  box.add(new TextRenderable(ctx, {
    content: caption,
    attributes: createTextAttributes({ bold: true }),
  }))

  box.add(new TextRenderable(ctx, {
    content: address.class === 'missing' ? '(no address)' : address.display,
  }))

  // Nothing is held yet. Players and downloads replace this with real cleanup.
  box.disposeMedia = () => {}

  return box
}
