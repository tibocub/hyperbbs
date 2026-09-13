/**
 * test/brittle/media/helpers-network.js
 *
 * guardNetwork(t): make every common network entry point record its use and
 * throw, for the duration of one test. Used to prove SC-009 — HyperBBS itself
 * never contacts a web server.
 *
 * Built-in module exports are patched on the shared module object, then
 * syncBuiltinESMExports() pushes the change to named ESM imports too
 * (`import { request } from 'node:http'`), so both import styles are covered.
 */

import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { syncBuiltinESMExports } from 'node:module'

/**
 * @param {import('brittle').Test} t
 * @returns {Array<{ name: string, args: unknown[] }>} every blocked attempt
 */
export function guardNetwork (t) {
  const calls = []

  const targets = [
    [http, 'request', 'http.request'],
    [http, 'get', 'http.get'],
    [https, 'request', 'https.request'],
    [https, 'get', 'https.get'],
    [net, 'connect', 'net.connect'],
    [net, 'createConnection', 'net.createConnection'],
    [globalThis, 'fetch', 'fetch']
  ]

  const originals = targets.map(([obj, key]) => obj[key])

  for (const [obj, key, name] of targets) {
    obj[key] = (...args) => {
      calls.push({ name, args })
      throw new Error(`network access blocked in test: ${name}`)
    }
  }
  syncBuiltinESMExports()

  t.teardown(() => {
    targets.forEach(([obj, key], i) => { obj[key] = originals[i] })
    syncBuiltinESMExports()
  })

  return calls
}
