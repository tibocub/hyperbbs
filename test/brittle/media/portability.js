/**
 * test/brittle/media/portability.js
 *
 * Constitution Principle V: portable files must never import OpenTUI, so a
 * future web interface can reuse them.
 *
 * Run: npx brittle-node test/brittle/media/portability.js
 */

import test from 'brittle'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const hyperbbs = resolve(here, '../../..')
const hypermdSrc = resolve(hyperbbs, '../HyperMD/src')

const OPENTUI_IMPORT = /from\s+['"]@opentui\/core|import\(\s*['"]@opentui\/core|require\(\s*['"]@opentui\/core/

const portableFiles = [
  ...readdirSync(hypermdSrc).filter(f => f.endsWith('.js')).map(f => join(hypermdSrc, f)),
  resolve(hyperbbs, 'src/loader.js'),
  resolve(hyperbbs, 'src/media/address.js'),
  resolve(hyperbbs, 'src/media/downloads.js'),
  resolve(hyperbbs, 'src/media/open-browser.js')
]

test('portability: portable files exist and never import OpenTUI', t => {
  for (const file of portableFiles) {
    t.ok(existsSync(file), `${file} exists`)
    if (!existsSync(file)) continue
    t.absent(OPENTUI_IMPORT.test(readFileSync(file, 'utf8')), `${file} has no @opentui/core import`)
  }
})
