/**
 * src/media/downloads.js
 *
 * Save a media file for the viewer (FR-019, FR-020).
 *
 * PORTABLE: only node:fs, node:os and node:path — no OpenTUI import
 * (constitution Principle V).
 *
 * Never overwrites. Each candidate name is opened with exclusive create
 * ('wx'), so a file that appears between choosing a name and writing it is
 * still left untouched: the save simply moves on to "name (1).ext".
 */

import { closeSync, mkdirSync, openSync, writeSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'

const TYPE_EXTENSIONS = {
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/flac': '.flac',
  'video/mp4': '.mp4',
  'image/png': '.png',
  'image/jpeg': '.jpg',
}

const MAX_ATTEMPTS = 10000

/** HYPERBBS_DOWNLOADS if set, otherwise the user's Downloads folder. */
export function downloadsDirectory() {
  return process.env.HYPERBBS_DOWNLOADS || join(homedir(), 'Downloads')
}

/**
 * Remove anything that could leave the folder or is invalid in a file name:
 * path separators, Windows-reserved characters, control characters, and
 * leading dots (so "..", ".." and hidden names can't come from a page).
 */
function safeName(text) {
  return String(text ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .replace(/^[.\s]+/, '')
    .replace(/[.\s]+$/, '')
}

/** The file name to try first. */
function chooseName({ name, type, caption }) {
  if (typeof name === 'string' && name) {
    // Only the last segment of whatever the page wrote, on either separator.
    const fromName = safeName(basename(name.replace(/\\/g, '/')))
    if (fromName) return fromName
  }
  const extension = TYPE_EXTENSIONS[String(type ?? '').toLowerCase()] ?? ''
  return `${safeName(caption) || 'download'}${extension}`
}

/** "tone.wav" -> "tone (n).wav"; "Theme song" -> "Theme song (n)". */
function numbered(fileName, n) {
  if (n === 0) return fileName
  const dot = fileName.lastIndexOf('.')
  if (dot <= 0) return `${fileName} (${n})`
  return `${fileName.slice(0, dot)} (${n})${fileName.slice(dot)}`
}

/**
 * @param {Uint8Array} bytes
 * @param {{ name?: string|null, type?: string|null, caption?: string|null }} [details]
 * @returns {Promise<string>} the path the file was saved to
 */
export async function saveDownload(bytes, details = {}) {
  const directory = downloadsDirectory()
  mkdirSync(directory, { recursive: true })
  const fileName = chooseName(details)

  for (let n = 0; n < MAX_ATTEMPTS; n++) {
    const path = join(directory, numbered(fileName, n))
    let fd
    try {
      fd = openSync(path, 'wx')
    } catch (error) {
      if (error?.code === 'EEXIST') continue
      throw error
    }
    try {
      let written = 0
      while (written < bytes.byteLength) {
        written += writeSync(fd, bytes, written, bytes.byteLength - written)
      }
    } finally {
      closeSync(fd)
    }
    return path
  }
  throw new Error(`no free file name for "${fileName}" in ${directory}`)
}
