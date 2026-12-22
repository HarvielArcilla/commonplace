// What's in a .zip, .tar or .tar.gz, and one file out of it, without
// unpacking the rest. Nothing is written to disk here, and every read is
// capped by what actually comes out, not by the size the archive claims.

import zlib from 'node:zlib'
import JSZip from 'jszip'

export const MAX_ENTRIES = 20000
const MAX_TAR = 1024 * 1024 * 1024

async function openZip (bytes) {
  try { return await JSZip.loadAsync(bytes) } catch (err) {
    throw new Error(/encrypted/i.test(err.message) ? 'This zip has a password, so it can’t be read here. Open it in another app.' : 'This zip couldn’t be read. It may be damaged.')
  }
}

// Paths as they are, less anything that climbs or starts at the root.
const tidy = (p) => String(p).replace(/\\/g, '/').split('/').filter((x) => x && x !== '.' && x !== '..').join('/')
const junk = (p) => /(^|\/)(__MACOSX|\.DS_Store)(\/|$)/.test(p)

function untar (bytes) {
  let b = bytes
  if (b[0] === 0x1f && b[1] === 0x8b) {
    try { b = zlib.gunzipSync(b, { maxOutputLength: MAX_TAR }) } catch (err) { throw new Error(err.code === 'ERR_BUFFER_TOO_LARGE' ? 'This archive is too big to look inside here.' : 'This archive couldn’t be read. It may be damaged.') }
  }
  const str = (o, n) => b.toString('utf8', o, o + n).replace(/\0[\s\S]*$/, '')
  const out = []
  let long = null
  for (let p = 0; p + 512 <= b.length && b[p] !== 0 && out.length < MAX_ENTRIES;) {
    const size = parseInt(str(p + 124, 12).trim(), 8) || 0
    const type = String.fromCharCode(b[p + 156] || 48)
    const at = p + 512
    if (type === 'L') long = str(at, size) // (GNU: the next one's long name)
    else if (type === 'x') long = /\d+ path=([^\n]*)\n/.exec(b.toString('utf8', at, at + size))?.[1] || long
    else if (type !== 'g') {
      const prefix = str(p + 257, 5) === 'ustar' ? str(p + 345, 155) : ''
      out.push({ path: tidy(long || (prefix ? `${prefix}/${str(p, 100)}` : str(p, 100))), dir: type === '5', file: type === '0' || type === '7', size, at, mtime: (parseInt(str(p + 136, 12).trim(), 8) || 0) * 1000 })
      long = null
    }
    p = at + Math.ceil(size / 512) * 512
  }
  if (!out.length) return null
  return { b, entries: out }
}

// The one file inside a plain .gz ("notes.txt.gz" -> "notes.txt").
const gzName = (name) => String(name).replace(/^.*[/\\]/, '').replace(/\.gz$/i, '') || 'file'
const isTar = (b) => b.length > 512 && b.toString('latin1', 257, 262) === 'ustar'

// -> [{ path, size, mtime }] (files only; folders are in the paths)
export async function listArchive (bytes, ext, name = '') {
  if (ext === 'zip') {
    const zip = await openZip(bytes)
    return Object.values(zip.files).filter((f) => !f.dir && !junk(f.name)).slice(0, MAX_ENTRIES)
      .map((f) => ({ path: tidy(f.name), size: f._data?.uncompressedSize ?? null, mtime: f.date?.getTime() || null }))
  }
  if (ext === 'gz') {
    const { b } = untarOrGz(bytes)
    if (!isTar(b)) return [{ path: gzName(name), size: b.length, mtime: null }]
  }
  const tar = untar(bytes)
  if (!tar) throw new Error('This archive couldn’t be read. It may be damaged.')
  return tar.entries.filter((e) => e.file && !junk(e.path)).map(({ path, size, mtime }) => ({ path, size, mtime: mtime || null }))
}

function untarOrGz (bytes) {
  try { return { b: zlib.gunzipSync(bytes, { maxOutputLength: MAX_TAR }) } } catch { throw new Error('This archive couldn’t be read. It may be damaged, or too big to look inside here.') }
}

// One file's bytes, up to `max`.
export async function readEntry (bytes, ext, path, max) {
  const tooBig = () => new Error('This file is too big to take out here. Unpack the archive in another app.')
  if (ext === 'zip') {
    const zip = await openZip(bytes)
    const f = Object.values(zip.files).find((x) => !x.dir && tidy(x.name) === path)
    if (!f) throw new Error('That file isn’t in the archive.')
    return new Promise((resolve, reject) => {
      const chunks = []
      let size = 0
      const s = f.nodeStream('nodebuffer')
      s.on('data', (c) => { size += c.length; if (size > max) { s.pause(); reject(tooBig()) } else chunks.push(c) })
      s.on('end', () => resolve(Buffer.concat(chunks)))
      s.on('error', () => reject(new Error('That file couldn’t be read. The archive may be damaged.')))
    })
  }
  if (ext === 'gz') {
    const { b } = untarOrGz(bytes)
    if (!isTar(b)) { if (b.length > max) throw tooBig(); return b }
  }
  const tar = untar(bytes)
  const e = tar?.entries.find((x) => x.file && x.path === path)
  if (!e) throw new Error('That file isn’t in the archive.')
  if (e.size > max) throw tooBig()
  return Buffer.from(tar.b.subarray(e.at, e.at + e.size))
}
