/**
 * src/media/address.js
 *
 * Classify a media address before anything is shown or loaded.
 *
 * PORTABLE: no OpenTUI import, no I/O, no network — a future web interface
 * can reuse this unchanged (constitution Principle V).
 *
 * Classes (specs/001-hypersite-media/data-model.md §2):
 *   missing     — no address at all
 *   local       — a relative path, an absolute path, or a Windows drive path
 *   web         — http: / https: — never fetched by HyperBBS, only offered to the browser
 *   swarmfs     — swarmfs: — shown as "not available yet"
 *   p2p-later   — hyper:, hypergraph:, hyperdrive:, hyperblobs: — valid P2P
 *                 addresses whose media can't be retrieved yet
 *   unsupported — any other scheme
 */

const WEB = new Set(['http', 'https'])
const P2P_LATER = new Set(['hyper', 'hypergraph', 'hyperdrive', 'hyperblobs'])

// A Windows drive path like C:\music\a.mp3 or C:/music/a.mp3. Must be checked
// BEFORE looking for a scheme, or "C:" would read as the scheme "c".
const WINDOWS_DRIVE = /^[a-zA-Z]:[\\/]/

// RFC 3986 scheme: a letter, then letters, digits, "+", "-" or ".", then ":".
const SCHEME = /^([a-zA-Z][a-zA-Z0-9+.-]*):/

/**
 * @param {unknown} src - the address exactly as the page wrote it
 * @returns {{ class: string, scheme: string|null, address: string|null, display: string }}
 */
export function classifyAddress(src) {
  if (typeof src !== 'string' || src.trim() === '') {
    return { class: 'missing', scheme: null, address: null, display: '' }
  }

  const result = (cls, scheme) => ({ class: cls, scheme, address: src, display: src })

  if (WINDOWS_DRIVE.test(src)) return result('local', null)

  const match = SCHEME.exec(src)
  if (!match) return result('local', null)

  const scheme = match[1].toLowerCase()
  if (WEB.has(scheme)) return result('web', scheme)
  if (scheme === 'swarmfs') return result('swarmfs', scheme)
  if (P2P_LATER.has(scheme)) return result('p2p-later', scheme)
  return result('unsupported', scheme)
}
