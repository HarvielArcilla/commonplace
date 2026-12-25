// What's in a .zip or .tar (plain, .gz, .bz2 or .xz), and one file out of it, without
// unpacking the rest. Nothing is written to disk here, and every read is
// capped by what actually comes out, not by the size the archive claims.

import { $t } from '@commonplace/words'
import zlib from 'node:zlib'
import JSZip from 'jszip'
import Bunzip from 'seek-bzip'
import xz from 'xz-decompress'

export const MAX_ENTRIES = 20000
const MAX_TAR = 1024 * 1024 * 1024

async function openZip (bytes) {
  try { return await JSZip.loadAsync(bytes) } catch (err) {
    throw new Error(/encrypted/i.test(err.message) ? $t('This zip file is password-protected, so it can’t be read here. Open it in another app.') : $t('This zip file couldn’t be read. It may be damaged.'))
  }
}

// Paths as they are, less anything that climbs or starts at the root.
const tidy = (p) => String(p).replace(/\\/g, '/').split('/').filter((x) => x && x !== '.' && x !== '..').join('/')
const junk = (p) => /(^|\/)(__MACOSX|\.DS_Store)(\/|$)/.test(p)

// What's inside a compressed file (.gz, .bz2, .xz), or the bytes as they are.
async function unpacked (bytes) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const big = () => new Error($t('This archive is too large to browse here.'))
  const bad = () => new Error($t('This archive couldn’t be read. It may be damaged.'))
  if (b[0] === 0x1f && b[1] === 0x8b) {
    try { return zlib.gunzipSync(b, { maxOutputLength: MAX_TAR }) } catch (err) { throw err.code === 'ERR_BUFFER_TOO_LARGE' ? big() : bad() }
  }
  const chunks = []
  let size = 0
  const take = (c) => { size += c.length; if (size > MAX_TAR) throw big(); chunks.push(Buffer.from(c)) }
  if (b.toString('latin1', 0, 3) === 'BZh') {
    // (It comes a byte at a time.)
    let block = Buffer.alloc(1 << 20)
    let n = 0
    try { Bunzip.decode(b, { writeByte (x) { block[n++] = x; if (n === block.length) { take(block); n = 0 } } }) } catch (err) { throw size > MAX_TAR ? err : bad() }
    block = block.subarray(0, n)
    take(block)
    return Buffer.concat(chunks)
  }
  if (b[0] === 0xfd && b.toString('latin1', 1, 5) === '7zXZ') {
    try { for await (const c of new xz.XzReadableStream(new Blob([b]).stream())) take(c) } catch (err) { throw size > MAX_TAR ? err : bad() }
    return Buffer.concat(chunks)
  }
  return b
}

function untar (b) {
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

// The one file inside a plain .gz, .bz2 or .xz ("notes.txt.gz" -> "notes.txt").
const innerName = (name) => String(name).replace(/^.*[/\\]/, '').replace(/\.(gz|bz2|xz)$/i, '') || 'file'
const isTar = (b) => b.length > 512 && b.toString('latin1', 257, 262) === 'ustar'

// An archive opened once: { files: [{ path, size, mtime }] (folders are in
// the paths), read(path, max) }, a file's bytes up to `max`.
export async function openArchive (bytes, ext, name = '') {
  const tooBig = () => new Error($t('This file is too large to extract here. Unpack the archive in another app.'))
  const missing = () => new Error($t('This file isn’t in the archive.'))
  if (ext === 'zip') {
    const zip = await openZip(bytes)
    const inside = Object.values(zip.files).filter((f) => !f.dir && !junk(f.name)).slice(0, MAX_ENTRIES)
    const read = (path, max) => new Promise((resolve, reject) => {
      const f = inside.find((x) => tidy(x.name) === path)
      if (!f) throw missing()
      const chunks = []
      let size = 0
      const s = f.nodeStream('nodebuffer')
      s.on('data', (c) => { size += c.length; if (size > max) { s.pause(); reject(tooBig()) } else chunks.push(c) })
      s.on('end', () => resolve(Buffer.concat(chunks)))
      s.on('error', () => reject(new Error($t('This file couldn’t be read. The archive may be damaged.'))))
    })
    return { files: inside.map((f) => ({ path: tidy(f.name), size: f._data?.uncompressedSize ?? null, mtime: f.date?.getTime() || null })), read }
  }
  const b = await unpacked(bytes)
  if (ext !== 'tar' && !isTar(b)) {
    return { files: [{ path: innerName(name), size: b.length, mtime: null }], read: async (_path, max) => { if (b.length > max) throw tooBig(); return b } }
  }
  const tar = untar(b)
  if (!tar) throw new Error($t('This archive couldn’t be read. It may be damaged.'))
  const inside = tar.entries.filter((e) => e.file && !junk(e.path))
  return {
    files: inside.map(({ path, size, mtime }) => ({ path, size, mtime: mtime || null })),
    async read (path, max) {
      const e = inside.find((x) => x.path === path)
      if (!e) throw missing()
      if (e.size > max) throw tooBig()
      return Buffer.from(tar.b.subarray(e.at, e.at + e.size))
    }
  }
}
export const listArchive = async (bytes, ext, name) => (await openArchive(bytes, ext, name)).files
export const readEntry = async (bytes, ext, path, max) => (await openArchive(bytes, ext)).read(path, max)
