/**
 * test/brittle/media/open-browser.js
 *
 * openInBrowser(url, { spawn, platform }) hands a web address to the viewer's
 * own web browser (FR-022). HyperBBS itself never contacts the web server.
 *
 * NEVER opens a real browser: every case injects a fake spawn.
 */

import test from 'brittle'
import { EventEmitter } from 'node:events'
import { openInBrowser } from '../../../src/media/open-browser.js'

/** A fake child_process.spawn that records calls and starts (or fails) on the next tick. */
function fakeSpawn ({ fail = null, throws = null } = {}) {
  const calls = []
  const spawn = (command, args, options) => {
    calls.push({ command, args, options })
    if (throws) throw throws
    const child = new EventEmitter()
    child.unrefCalled = false
    child.unref = () => { child.unrefCalled = true }
    calls.at(-1).child = child
    setImmediate(() => {
      if (fail) child.emit('error', fail)
      else child.emit('spawn')
    })
    return child
  }
  spawn.calls = calls
  return spawn
}

test('open-browser: refuses anything that is not http: or https:', async t => {
  const spawn = fakeSpawn()
  for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'hyper://ab12cd34', 'swarmfs://9f2c', 'not a url', '', null]) {
    const result = await openInBrowser(url, { spawn, platform: 'linux' })
    t.is(result.ok, false, `refused ${JSON.stringify(url)}`)
  }
  t.is(spawn.calls.length, 0, 'nothing was launched')
})

test('open-browser: Windows uses rundll32 url.dll,FileProtocolHandler', async t => {
  const spawn = fakeSpawn()
  const url = 'https://example.com/episodes/42.mp3'
  const result = await openInBrowser(url, { spawn, platform: 'win32' })

  t.alike(result, { ok: true })
  t.is(spawn.calls.length, 1, 'launched once')
  t.is(spawn.calls[0].command, 'rundll32')
  t.alike(spawn.calls[0].args, ['url.dll,FileProtocolHandler', url])
})

test('open-browser: macOS uses open, everything else xdg-open', async t => {
  const url = 'http://example.com/'

  const mac = fakeSpawn()
  await openInBrowser(url, { spawn: mac, platform: 'darwin' })
  t.is(mac.calls[0].command, 'open')
  t.alike(mac.calls[0].args, [url])

  const linux = fakeSpawn()
  await openInBrowser(url, { spawn: linux, platform: 'linux' })
  t.is(linux.calls[0].command, 'xdg-open')
  t.alike(linux.calls[0].args, [url])
})

test('open-browser: never through a shell, detached, output ignored', async t => {
  for (const platform of ['win32', 'darwin', 'linux']) {
    const spawn = fakeSpawn()
    await openInBrowser('https://example.com/', { spawn, platform })
    const { options, child } = spawn.calls[0]
    t.is(options?.shell, false, `${platform}: shell is false`)
    t.is(options?.detached, true, `${platform}: detached`)
    t.is(options?.stdio, 'ignore', `${platform}: output ignored`)
    t.ok(child.unrefCalled, `${platform}: HyperBBS doesn't wait for the browser`)
  }
})

test('open-browser: an address with & arrives as one unchanged argument', async t => {
  const url = 'https://example.com/a.mp3?x=1&y=2&calc.exe'
  for (const platform of ['win32', 'darwin', 'linux']) {
    const spawn = fakeSpawn()
    await openInBrowser(url, { spawn, platform })
    t.is(spawn.calls[0].args.at(-1), url, `${platform}: exact address as the last argument`)
    t.is(spawn.calls[0].args.filter(a => a.includes('example.com')).length, 1, `${platform}: not split`)
  }
})

test('open-browser: a missing launcher or spawn error reports no-browser', async t => {
  const missing = Object.assign(new Error('spawn xdg-open ENOENT'), { code: 'ENOENT' })

  t.alike(
    await openInBrowser('https://example.com/', { spawn: fakeSpawn({ fail: missing }), platform: 'linux' }),
    { ok: false, reason: 'no-browser' },
    'launcher not found'
  )
  t.alike(
    await openInBrowser('https://example.com/', { spawn: fakeSpawn({ throws: new Error('boom') }), platform: 'win32' }),
    { ok: false, reason: 'no-browser' },
    'spawn threw'
  )
})
