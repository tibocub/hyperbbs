/**
 * test/brittle/media/address.js
 *
 * classifyAddress() — see specs/001-hypersite-media/data-model.md §2.
 *
 * Run: npx brittle-node test/brittle/media/address.js
 */

import test from 'brittle'
import { classifyAddress } from '../../../src/media/address.js'

const cases = [
  // [input, class, scheme]
  ['song.mp3', 'local', null],
  ['./a/b.flac', 'local', null],
  ['../up/c.wav', 'local', null],
  ['/abs/path/d.mp3', 'local', null],
  ['C:\\music\\a.mp3', 'local', null],
  ['C:/music/a.mp3', 'local', null],
  ['https://example.com/a.mp3', 'web', 'https'],
  ['http://example.com/a.mp3', 'web', 'http'],
  ['HTTPS://EXAMPLE.com/B.mp3', 'web', 'https'],
  ['swarmfs://9f2ca1b3', 'swarmfs', 'swarmfs'],
  ['hyper://abc123', 'p2p-later', 'hyper'],
  ['hypergraph://video/a3f9c2/7', 'p2p-later', 'hypergraph'],
  ['hyperdrive://key/path.mp3', 'p2p-later', 'hyperdrive'],
  ['hyperblobs://key/1', 'p2p-later', 'hyperblobs'],
  ['ftp://files.example/a.mp3', 'unsupported', 'ftp'],
  ['mailto:someone@example.com', 'unsupported', 'mailto'],
  ['javascript:alert(1)', 'unsupported', 'javascript']
]

test('address: every kind of address is classified', t => {
  for (const [input, expectedClass, expectedScheme] of cases) {
    const result = classifyAddress(input)
    t.is(result.class, expectedClass, `${input} -> ${expectedClass}`)
    t.is(result.scheme, expectedScheme, `${input} scheme -> ${expectedScheme}`)
    t.is(result.address, input, `${input} address kept exactly`)
    t.is(result.display, input, `${input} display is the full address`)
  }
})

test('address: a Windows drive letter is not read as a scheme', t => {
  const result = classifyAddress('C:\\music\\a.mp3')
  t.is(result.class, 'local')
  t.not(result.scheme, 'c')
})

test('address: empty or absent addresses are missing', t => {
  for (const input of [null, undefined, '', '   ']) {
    t.is(classifyAddress(input).class, 'missing', `${JSON.stringify(input)} -> missing`)
  }
})
