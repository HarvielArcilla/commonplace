// A .zip of any size unpacked to a folder, a file at a time, straight from
// disk to disk: a Google Takeout can be gigabytes. Names can't climb out of
// the folder, and it stops at what the zip said it holds.

import { $t } from '@commonplace/words'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { pipeline } from 'node:stream/promises'
import { Transform } from 'node:stream'

const bad = () => new Error($t('This zip file couldn’t be read. It may be damaged or incomplete.'))

// What's in it: [{ name, size, packed, at, method, locked }], folders left out.
export function zipIndex (file, { most = 100000 } = {}) {
  const fd = fs.openSync(file, 'r')
  try {
    const size = fs.fstatSync(fd).size
    const read = (at, n) => { const b = Buffer.alloc(n); if (at < 0 || fs.readSync(fd, b, 0, n, at) !== n) throw bad(); return b }
    const tail = Math.min(size, 65557)
    const end = read(size - tail, tail)
    const e = end.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]))
    if (e < 0) throw bad()
    let [count, length, start] = [end.readUInt16LE(e + 10), end.readUInt32LE(e + 12), end.readUInt32LE(e + 16)]
    // (Over 4 GB, or 65,535 files: the bigger numbers are kept before it.)
    if (e >= 20 && end.readUInt32LE(e - 20) === 0x07064b50 && (count === 0xffff || start === 0xffffffff || length === 0xffffffff)) {
      const z = read(Number(end.readBigUInt64LE(e - 12)), 56)
      ;[count, length, start] = [Number(z.readBigUInt64LE(32)), Number(z.readBigUInt64LE(40)), Number(z.readBigUInt64LE(48))]
    }
    if (count > most || length > 512 * 1024 * 1024) throw new Error($t('This zip file contains too much data to import at once.'))
    const dir = read(start, length)
    const out = []
    for (let p = 0; p + 46 <= dir.length && dir.readUInt32LE(p) === 0x02014b50;) {
      const [flags, method, n, x, c] = [dir.readUInt16LE(p + 8), dir.readUInt16LE(p + 10), dir.readUInt16LE(p + 28), dir.readUInt16LE(p + 30), dir.readUInt16LE(p + 32)]
      let [packed, whole, at] = [dir.readUInt32LE(p + 20), dir.readUInt32LE(p + 24), dir.readUInt32LE(p + 42)]
      const name = dir.toString('utf8', p + 46, p + 46 + n)
      for (let q = p + 46 + n; q + 4 <= p + 46 + n + x;) {
        const [id, len] = [dir.readUInt16LE(q), dir.readUInt16LE(q + 2)]
        if (id === 1) {
          let o = q + 4
          const big = () => { const v = Number(dir.readBigUInt64LE(o)); o += 8; return v }
          if (whole === 0xffffffff) whole = big()
          if (packed === 0xffffffff) packed = big()
          if (at === 0xffffffff) at = big()
        }
        q += 4 + len
      }
      const tidy = name.replace(/\\/g, '/').split('/').filter((s) => s && s !== '.' && s !== '..').join('/')
      if (tidy && !name.endsWith('/') && !/(^|\/)(__MACOSX|\.DS_Store)(\/|$)/.test(tidy)) out.push({ name: tidy, size: whole, packed, at, method, locked: Boolean(flags & 1) })
      p += 46 + n + x + c
    }
    return out
  } finally { fs.closeSync(fd) }
}

// (Names as this computer allows: Windows refuses some characters, and most
// systems a name over 255 bytes.)
function nameHere (s) {
  const ext = path.extname(s).slice(0, 12)
  let base = s.slice(0, s.length - path.extname(s).length).replace(/[<>:"|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '')
  while (Buffer.byteLength(base) > 200) base = base.slice(0, -4)
  return (base || '_') + ext.replace(/[<>:"|?*]/g, '_')
}

// Unpacks what `wanted(name)` says into `dir`. Returns [{ file, name }].
export async function unzipTo (file, dir, { wanted = () => true, index = zipIndex(file), progress = () => {} } = {}) {
  const out = []
  const list = index.filter((e) => wanted(e.name))
  if (list.some((e) => e.locked)) throw new Error($t('This zip file is password-protected. Unzip it first, then import the folder.'))
  const made = new Set()
  for (const [i, e] of list.entries()) {
    progress(i, list.length)
    if (e.method !== 0 && e.method !== 8) continue
    const to = path.join(dir, ...e.name.split('/').map(nameHere))
    const folder = path.dirname(to)
    if (!made.has(folder)) { fs.mkdirSync(folder, { recursive: true }); made.add(folder) }
    if (!e.packed) fs.writeFileSync(to, '')
    else {
      const head = Buffer.alloc(30)
      const fd = fs.openSync(file, 'r')
      try { fs.readSync(fd, head, 0, 30, e.at) } finally { fs.closeSync(fd) }
      if (head.readUInt32LE(0) !== 0x04034b50) throw bad()
      const start = e.at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28)
      let n = 0
      const count = new Transform({ transform (b, _enc, next) { n += b.length; next(n > e.size ? bad() : null, b) } })
      await pipeline(fs.createReadStream(file, { start, end: start + e.packed - 1 }), ...(e.method === 8 ? [zlib.createInflateRaw()] : []), count, fs.createWriteStream(to))
      if (n !== e.size) throw bad()
    }
    out.push({ file: to, name: e.name })
  }
  return out
}
