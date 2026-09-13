/**
 * custom-renderables/media-box.js
 *
 * TERMINAL-SPECIFIC. Mounts HyperMD's media nodes (AudioNode, VideoNode,
 * ImageNode) so they are always visible — the reconciler would otherwise skip
 * node types it has no mapping for, and media would silently vanish.
 *
 * Playable local audio goes to the audio player. Everything else currently
 * shows its caption and address; the full set of box states (download, not
 * available yet, unsupported, web, missing) is added by US2 — see
 * specs/001-hypersite-media/contracts/media-ui.md.
 *
 * SCRIPT BOUNDARY (FR-021): media widgets never call reconciler.emit(). Page
 * scripts must not learn what a viewer plays, pauses or downloads.
 */

import { BoxRenderable, TextRenderable, createTextAttributes } from '@opentui/core'
import { NodeTypes } from 'hypermd'
import { classifyAddress } from '../media/address.js'
import { mountAudioPlayer } from './audio-player.js'

const KIND_NAMES = {
  [NodeTypes.AUDIO_NODE]: 'Audio',
  [NodeTypes.VIDEO_NODE]: 'Video',
  [NodeTypes.IMAGE_NODE]: 'Image',
}

/**
 * Load a local audio file and decide what the player should show.
 *
 * @param {{ engine: object, load: (address: string) => Promise<object> }} media
 * @param {string} src
 */
async function loadAudio(media, src) {
  const loaded = await media.load(src)
  if (!loaded.ok) return { failed: loaded.reason }

  const { playable, noOutput } = await media.engine.probe(loaded.bytes)
  if (!playable) return { unplayable: true }
  if (noOutput) return { noOutput: true }

  const player = await media.engine.load(loaded.bytes)
  return player ? { player } : { unplayable: true }
}

/**
 * @param {import('@opentui/core').RenderContext} ctx
 * @param {object} node - an AudioNode, VideoNode or ImageNode
 * @param {{ media?: { engine: object, load: Function, onDownload?: Function } | null }} [reconciler]
 * @returns {BoxRenderable} the mounted media widget, with a disposeMedia() method
 */
export function mountMedia(ctx, node, reconciler) {
  const { props } = node
  const media = reconciler?.media ?? null
  const address = classifyAddress(props.src)

  if (node.type === NodeTypes.AUDIO_NODE && media?.engine && media?.load && address.class === 'local') {
    return mountAudioPlayer(ctx, node, {
      loadPlayer: () => loadAudio(media, props.src),
      onDownload: media.onDownload ? () => media.onDownload(node) : undefined,
    })
  }

  const caption = props.label || KIND_NAMES[node.type] || 'Media'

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
