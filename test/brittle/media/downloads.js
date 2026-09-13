/**
 * test/brittle/media/downloads.js
 *
 * saveDownload(bytes, { name, type, caption }) saves a media file for the
 * viewer (FR-019, FR-020): byte-identical, reports where, and never
 * overwrites an existing file — not even one created at the last moment.
 *
 * Every case saves into a temporary folder through HYPERBBS_DOWNLOADS.
 */

import test from 'brittle'
import fs, { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { saveDownload, downloadsDirectory } from '../../../src/media/downloads.js'

/** A temporary downloads folder for one test. */
function useDownloadsFolder (t) {
  const dir = mkdtempSync(join(tmpdir(), 'hyperbbs-downloads-'))
  const previous = process.env.HYPERBBS_DOWNLOADS
  process.env.HYPERBBS_DOWNLOADS = dir
  t.teardown(() => {
    if (previous === undefined) delete process.env.HYPERBBS_DOWNLOADS
    else process.env.HYPERBBS_DOWNLOADS = previous
    rmSync(dir, { recursive: true, force: true })
  })
  return dir
}

const bytesOf = (text) => new Uint8Array(Buffer.from(text))

test('downloads: saves a byte-identical file and returns its path', async t => {
  const dir = useDownloadsFolder(t)
  const bytes = new Uint8Array([0, 1, 2, 250, 255, 13, 10, 0])

  const path = await saveDownload(bytes, { name: 'tone.wav', type: 'audio/wav', caption: 'Tone' })

  t.is(dirname(path), dir, 'saved in the downloads folder')
  t.is(basename(path), 'tone.wav', 'named after the address\'s file name')
  t.alike(new Uint8Array(readFileSync(path)), bytes, 'byte-identical')
})

test('downloads: saving again adds (1), (2) and leaves earlier files untouched', async t => {
  const dir = useDownloadsFolder(t)

  const first = await saveDownload(bytesOf('first'), { name: 'tone.wav' })
  const second = await saveDownload(bytesOf('second'), { name: 'tone.wav' })
  const third = await saveDownload(bytesOf('third'), { name: 'tone.wav' })

  t.is(basename(first), 'tone.wav')
  t.is(basename(second), 'tone (1).wav')
  t.is(basename(third), 'tone (2).wav')
  t.is(readFileSync(join(dir, 'tone.wav'), 'utf8'), 'first', 'the first file is untouched')
  t.is(readFileSync(join(dir, 'tone (1).wav'), 'utf8'), 'second', 'the second file is untouched')
})

test('downloads: a file that appears between checks is never overwritten', async t => {
  const dir = useDownloadsFolder(t)
  writeFileSync(join(dir, 'race.mp3'), 'already here')

  // Make every "does it exist?" check lie, as if the file were created right
  // after checking. Only an exclusive-create write can still avoid overwriting.
  const originals = { existsSync: fs.existsSync, statSync: fs.statSync, accessSync: fs.accessSync }
  const notFound = () => { throw Object.assign(new Error('ENOENT (test)'), { code: 'ENOENT' }) }
  fs.existsSync = () => false
  fs.statSync = notFound
  fs.accessSync = notFound
  syncBuiltinESMExports()
  let path
  try {
    path = await saveDownload(bytesOf('new'), { name: 'race.mp3' })
  } finally {
    Object.assign(fs, originals)
    syncBuiltinESMExports()
  }

  t.is(readFileSync(join(dir, 'race.mp3'), 'utf8'), 'already here', 'the existing file is untouched')
  t.is(basename(path), 'race (1).mp3', 'the new file got the next free name')
  t.is(readFileSync(path, 'utf8'), 'new')
})

test('downloads: without a file name, the caption plus an extension from the type', async t => {
  useDownloadsFolder(t)
  const cases = [
    ['audio/mpeg', 'Theme song.mp3'],
    ['audio/wav', 'Theme song.wav'],
    ['audio/flac', 'Theme song.flac'],
    ['video/mp4', 'Theme song.mp4'],
    ['image/png', 'Theme song.png'],
    ['image/jpeg', 'Theme song.jpg'],
    ['application/x-unknown', 'Theme song'],
    [null, 'Theme song']
  ]
  for (const [type, expected] of cases) {
    const path = await saveDownload(bytesOf(String(type)), { name: null, type, caption: 'Theme song' })
    t.is(basename(path), expected, `${type} -> ${expected}`)
    rmSync(path)
  }
})

test('downloads: unsafe characters never leave the downloads folder', async t => {
  const dir = useDownloadsFolder(t)

  const fromCaption = await saveDownload(bytesOf('x'), { name: null, type: 'audio/mpeg', caption: '../../a/b\\c:d*?"<>|e' })
  t.is(dirname(fromCaption), dir, 'caption-derived name stays in the folder')
  t.absent(/[\\/:*?"<>|]/.test(basename(fromCaption)), `no separators or unsafe characters (${basename(fromCaption)})`)
  t.ok(basename(fromCaption).endsWith('.mp3'), 'still gets its extension')

  const fromName = await saveDownload(bytesOf('y'), { name: '../escape.wav' })
  t.is(dirname(fromName), dir, 'a name with ../ stays in the folder')

  t.absent(readdirSync(dirname(dir)).includes('escape.wav'), 'nothing was written next to the folder')
})

test('downloads: no name and no caption still saves under a plain name', async t => {
  const dir = useDownloadsFolder(t)
  const path = await saveDownload(bytesOf('z'), { name: null, type: 'video/mp4', caption: '' })
  t.is(dirname(path), dir)
  t.is(basename(path), 'download.mp4')
})

test('downloads: the default folder is the user\'s Downloads directory', t => {
  const previous = process.env.HYPERBBS_DOWNLOADS
  delete process.env.HYPERBBS_DOWNLOADS
  t.teardown(() => { if (previous !== undefined) process.env.HYPERBBS_DOWNLOADS = previous })

  t.is(downloadsDirectory(), join(homedir(), 'Downloads'))
})
