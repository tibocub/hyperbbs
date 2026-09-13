/**
 * custom-renderables/media-box.js
 *
 * TERMINAL-SPECIFIC. Mounts HyperMD's media nodes (AudioNode, VideoNode,
 * ImageNode) so they are always visible — the reconciler would otherwise skip
 * node types it has no mapping for, and media would silently vanish.
 *
 * Playable local audio goes to the audio player. Everything else gets one of
 * the boxes in specs/001-hypersite-media/contracts/media-ui.md §2:
 *
 *   download        local video, images (and audio when no engine is available)
 *   not available   swarmfs:// and other P2P addresses — calm, not an error
 *   web             http(s):// — full address and [ Open in web browser ]
 *   unsupported     any other scheme, named
 *   missing         no address at all
 *
 * SCRIPT BOUNDARY (FR-021): media widgets never call reconciler.emit(). Page
 * scripts must not learn what a viewer plays, pauses, opens or downloads.
 */

import { BoxRenderable, TextRenderable } from '@opentui/core'
import { NodeTypes } from 'hypermd'
import { classifyAddress } from '../media/address.js'
import { mountAudioPlayer } from './audio-player.js'

const KIND_NAMES = {
  [NodeTypes.AUDIO_NODE]: 'Audio',
  [NodeTypes.VIDEO_NODE]: 'Video',
  [NodeTypes.IMAGE_NODE]: 'Image',
}

const KIND_TYPES = {
  [NodeTypes.AUDIO_NODE]: 'audio',
  [NodeTypes.VIDEO_NODE]: 'video',
  [NodeTypes.IMAGE_NODE]: 'image',
}

// Only for showing a file type. Never decides playability (FR-012).
const EXTENSION_TYPES = {
  mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/opus',
  m4a: 'audio/mp4', aac: 'audio/aac',
  mp4: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', mov: 'video/quicktime', avi: 'video/x-msvideo',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
}

const CALM = '#94a3b8'
const NOTICE = '#fbbf24'
const BUTTON = '#e5e7eb'

/** The declared type, else one guessed from the file name, else the kind. */
function displayType(node) {
  if (typeof node.props.type === 'string' && node.props.type) return node.props.type
  const src = typeof node.props.src === 'string' ? node.props.src : ''
  const name = src.split(/[?#]/)[0]
  const extension = /\.([a-zA-Z0-9]+)$/.exec(name)?.[1]?.toLowerCase()
  return EXTENSION_TYPES[extension] ?? KIND_TYPES[node.type] ?? 'file'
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

/** The file name at the end of an address, without query or fragment. */
function fileNameOf(src) {
  return String(src ?? '').split(/[?#]/)[0].split(/[\\/]/).filter(Boolean).pop() ?? null
}

/**
 * Save a local media file through the app's saver (src/media/downloads.js in
 * the shell). Resolves to the saved path; rejects when it can't be saved.
 */
async function saveLocal(media, node, caption) {
  const loaded = await media.load(node.props.src)
  if (!loaded.ok) throw new Error(loaded.reason)
  return media.saveDownload(loaded.bytes, {
    name: fileNameOf(node.props.src),
    type: node.props.type ?? null,
    caption,
  })
}

/** A one-line row: text on the left, an optional button on the right. */
function row(ctx, { text, fg, button }) {
  const line = new BoxRenderable(ctx, { flexDirection: 'row', width: '100%', height: 1, gap: 2 })
  line.add(new TextRenderable(ctx, {
    content: text, fg, flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, wrapMode: 'none',
  }))
  let buttonText = null
  if (button) {
    buttonText = new TextRenderable(ctx, { content: button, fg: BUTTON, flexShrink: 0 })
    line.add(buttonText)
  }
  return { line, buttonText }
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
  const caption = props.label || KIND_NAMES[node.type] || 'Media'
  // Only content HyperBBS can actually read is offered for saving.
  const onDownload = media?.saveDownload && media?.load && address.class === 'local'
    ? () => saveLocal(media, node, caption)
    : undefined

  if (node.type === NodeTypes.AUDIO_NODE && media?.engine && media?.load && address.class === 'local') {
    return mountAudioPlayer(ctx, node, {
      loadPlayer: () => loadAudio(media, props.src),
      onDownload,
    })
  }

  const box = new BoxRenderable(ctx, {
    id: node.id ?? undefined,
    border: true,
    borderStyle: 'rounded',
    title: address.class === 'missing' ? undefined : caption,
    flexDirection: 'column',
    width: props.width ?? '100%',
    height: 3,
    focusable: true,
  })

  let primaryAction = null
  let disposed = false

  // One line under the box's content for results: saved, couldn't save, not available.
  const message = new TextRenderable(ctx, { content: '', fg: NOTICE, visible: false })
  const showMessage = (text) => {
    if (disposed) return
    message.content = text
    if (!message.visible) {
      message.visible = true
      box.height += 1
    }
  }

  switch (address.class) {
    case 'missing': {
      box.add(row(ctx, { text: `${caption} — this media element has no address`, fg: CALM }).line)
      break
    }
    case 'swarmfs':
    case 'p2p-later': {
      box.add(row(ctx, { text: `${address.display}   Not available yet`, fg: CALM }).line)
      primaryAction = () => showMessage('This file isn\'t available yet, so it can\'t be saved.')
      break
    }
    case 'unsupported': {
      box.add(row(ctx, { text: `${address.display}   Unsupported address type: ${address.scheme}`, fg: NOTICE }).line)
      break
    }
    case 'web': {
      box.height = 4
      box.add(row(ctx, { text: address.display }).line)
      const { line, buttonText } = row(ctx, { text: '', button: '[ Open in web browser ]' })
      box.add(line)
      const failure = new TextRenderable(ctx, { content: '', fg: NOTICE, visible: false })
      box.add(failure)

      // Nothing is opened until the viewer presses. The launcher comes from the
      // app (src/media/open-browser.js in the shell), so tests never open a browser.
      const launch = media?.openInBrowser
      if (launch) {
        let opening = false
        primaryAction = async () => {
          if (opening) return
          opening = true
          try {
            const result = await launch(address.address)
            if (!result?.ok && !disposed) {
              failure.content = 'Couldn\'t open a web browser — copy the address above.'
              failure.visible = true
              box.height = 5
            }
          } catch {
            if (!disposed) {
              failure.content = 'Couldn\'t open a web browser — copy the address above.'
              failure.visible = true
              box.height = 5
            }
          } finally {
            opening = false
          }
        }
        buttonText.onMouseDown = () => primaryAction()
      }
      break
    }
    default: {
      const { line, buttonText } = row(ctx, { text: displayType(node), button: '[ Download ]' })
      box.add(line)
      if (onDownload) {
        let saving = false
        primaryAction = async () => {
          if (saving) return
          saving = true
          try {
            showMessage(`Saved to ${await onDownload()}`)
          } catch {
            showMessage('Couldn\'t save this file')
          } finally {
            saving = false
          }
        }
        buttonText.onMouseDown = () => primaryAction()
      }
    }
  }

  box.add(message)

  box.onKeyDown = (key) => {
    if (key?.name === 'return' || key?.name === 'space' || key?.sequence === ' ') primaryAction?.()
  }

  // Nothing is held yet. Downloads replace this with real cleanup.
  box.disposeMedia = () => { disposed = true }

  return box
}
