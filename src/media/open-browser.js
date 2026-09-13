/**
 * src/media/open-browser.js
 *
 * Hand a web address to the viewer's own web browser (FR-022). HyperBBS never
 * contacts web servers itself; this only starts the system's URL opener.
 *
 * PORTABLE: no OpenTUI import (constitution Principle V).
 *
 * Safety:
 *   - Only http: and https: addresses are accepted — never javascript:, file:
 *     or anything else a page author might slip in.
 *   - Never through a shell. The address is passed as a single argument, so
 *     characters like & can't start another command.
 */

import { spawn as nodeSpawn } from 'node:child_process'

/** The system's URL opener for each platform. */
function launcherFor(platform, url) {
  if (platform === 'win32') return { command: 'rundll32', args: ['url.dll,FileProtocolHandler', url] }
  if (platform === 'darwin') return { command: 'open', args: [url] }
  return { command: 'xdg-open', args: [url] }
}

function isWebAddress(url) {
  if (typeof url !== 'string') return false
  try {
    const { protocol } = new URL(url)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * @param {string} url
 * @param {object} [options]
 * @param {typeof nodeSpawn} [options.spawn] - injectable for tests
 * @param {string} [options.platform]
 * @returns {Promise<{ ok: true } | { ok: false, reason: 'not-web' | 'no-browser' }>}
 */
export function openInBrowser(url, { spawn = nodeSpawn, platform = process.platform } = {}) {
  if (!isWebAddress(url)) return Promise.resolve({ ok: false, reason: 'not-web' })

  const { command, args } = launcherFor(platform, url)

  return new Promise((resolve) => {
    let child
    try {
      child = spawn(command, args, { shell: false, detached: true, stdio: 'ignore', windowsHide: true })
    } catch {
      resolve({ ok: false, reason: 'no-browser' })
      return
    }

    let settled = false
    const settle = (result) => {
      if (settled) return
      settled = true
      resolve(result)
    }

    // A missing launcher is reported asynchronously as an 'error' event.
    child.once('error', () => settle({ ok: false, reason: 'no-browser' }))
    child.once('spawn', () => {
      child.unref?.()
      settle({ ok: true })
    })
  })
}
