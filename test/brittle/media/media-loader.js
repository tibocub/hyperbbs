/**
 * test/brittle/media/media-loader.js
 *
 * createMediaLoader() — see specs/001-hypersite-media/data-model.md §3.
 *
 * Run: npx brittle-node test/brittle/media/media-loader.js
 */

import test from 'brittle'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createMediaLoader } from '../../../src/loader.js'

const here = dirname(fileURLToPath(import.meta.url))
const fixtures = resolve(here, '../../fixtures/media')
// The page file itself doesn't need to exist - only its folder matters.
const pagePath = resolve(fixtures, 'page.hmd')

test('media-loader: a relative local address loads its bytes', async t => {
  const load = createMediaLoader(pagePath)
  const result = await load('tone.wav')

  t.is(result.ok, true)
  t.ok(result.bytes instanceof Uint8Array, 'bytes are a Uint8Array')
  t.alike(Buffer.from(result.bytes), readFileSync(resolve(fixtures, 'tone.wav')), 'byte-identical')
  t.is(result.name, 'tone.wav')
})

test('media-loader: an absolute local address loads its bytes', async t => {
  const load = createMediaLoader(pagePath)
  const result = await load(resolve(fixtures, 'tone.mp3'))
  t.is(result.ok, true)
  t.is(result.name, 'tone.mp3')
})

test('media-loader: a local file that does not exist is reported, not thrown', async t => {
  const load = createMediaLoader(pagePath)
  const result = await load('does-not-exist.wav')
  t.is(result.ok, false)
  t.is(result.reason, 'not-found')
})

test('media-loader: non-local addresses return their reason without loading anything', async t => {
  const load = createMediaLoader(pagePath)
  const expectations = [
    ['https://example.com/a.mp3', 'web'],
    ['swarmfs://9f2ca1b3', 'swarmfs'],
    ['hyper://abc', 'p2p-later'],
    ['ftp://files.example/a.mp3', 'unsupported'],
    ['', 'missing']
  ]
  for (const [address, reason] of expectations) {
    const result = await load(address)
    t.is(result.ok, false, `${address || '(empty)'} not loaded`)
    t.is(result.reason, reason, `${address || '(empty)'} -> ${reason}`)
  }
})

test('media-loader: never throws, even on nonsense input', async t => {
  const load = createMediaLoader(pagePath)
  await t.execution(async () => { await load(undefined) })
  await t.execution(async () => { await load(null) })
})
