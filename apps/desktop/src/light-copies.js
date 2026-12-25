// Lighter copies of heavy videos, made by the window so they play smoothly
// while they're edited (what's saved is made from the originals). They stay
// on this computer, and like everything here are encrypted on its disk: a
// random 16 bytes, then AES-256 in counter mode, which can be read from
// anywhere in the middle. The ones not used for longest go when there are
// too many.

import { $t } from '@commonplace/words'
import { createCipheriv, createHmac, hkdfSync, randomBytes, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const IV = 16
const CHUNK = 1024 * 1024
const ID = /^[0-9a-f]{40}$/

// The cipher as it is `at` bytes in. (In counter mode, reading and writing
// are the same thing.)
function cipherAt (key, iv, at) {
  const block = Buffer.from(iv)
  let carry = Math.floor(at / 16)
  for (let i = 15; i >= 0 && carry; i--) { carry += block[i]; block[i] = carry & 255; carry = Math.floor(carry / 256) }
  const c = createCipheriv('aes-256-ctr', key, block)
  if (at % 16) c.update(Buffer.alloc(at % 16))
  return c
}

export class LightCopies {
  // key(): this computer's. free(dir, bytes): throws when there's no room.
  constructor ({ dir, key, most = 10 * 1024 ** 3, free = () => {} }) {
    this.dir = dir
    this.most = most
    this.free = free
    this.key = () => Buffer.from(hkdfSync('sha256', key(), '', 'proxies', 32))
    this.making = new Map() // id -> { copy, fd, iv }
  }

  // Which copy is whose: of an address, with its version in it.
  idOf (src) { return createHmac('sha256', this.key()).update(String(src)).digest('hex').slice(0, 40) }

  _file (id) { if (!ID.test(id)) throw new Error($t('This proxy doesn’t exist.')); return path.join(this.dir, id) }
  _size (id) { try { return fs.statSync(this._file(id)).size - IV } catch { return -1 } }

  find (src) {
    const id = this.idOf(src)
    if (this._size(id) <= 0) return null
    const now = new Date()
    try { fs.utimesSync(this._file(id), now, now) } catch {}
    return id
  }

  // bytes: about how big it'll be.
  begin (src, bytes = 0) {
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    this._makeRoom(bytes)
    this.free(this.dir, bytes)
    const id = randomUUID()
    const iv = randomBytes(IV)
    const fd = fs.openSync(path.join(this.dir, `${id}.part`), 'wx', 0o600)
    fs.writeSync(fd, iv, 0, IV, 0)
    this.making.set(id, { copy: this.idOf(src), fd, iv, key: this.key(), checked: 0 })
    return id
  }

  write (id, at, data) {
    const m = this.making.get(id)
    if (!m || !Number.isSafeInteger(at) || at < 0) throw new Error($t('This proxy is no longer being created.'))
    if ((m.checked += data.length) > 64 * CHUNK) { m.checked = 0; this.free(this.dir, 0) }
    const out = cipherAt(m.key, m.iv, at).update(data)
    let from = 0
    while (from < out.length) from += fs.writeSync(m.fd, out, from, out.length - from, IV + at + from)
  }

  finish (id) {
    const m = this.making.get(id)
    if (!m) throw new Error($t('This proxy is no longer being created.'))
    this.making.delete(id)
    fs.closeSync(m.fd)
    fs.renameSync(path.join(this.dir, `${id}.part`), this._file(m.copy))
    return m.copy
  }

  cancel (id) {
    const m = this.making.get(id)
    if (!m) return
    this.making.delete(id)
    fs.closeSync(m.fd)
    fs.rmSync(path.join(this.dir, `${id}.part`), { force: true })
  }

  // Bytes start..end of one, as uploads.range gives them.
  range (id, start, end) {
    const size = this._size(id)
    if (size <= 0) return null
    const to = Math.min(end, size - 1)
    const file = this._file(id)
    const key = this.key()
    return {
      start,
      end: to,
      size,
      length: Math.max(0, to - start + 1),
      * chunks () {
        const fd = fs.openSync(file, 'r')
        try {
          const iv = Buffer.alloc(IV)
          fs.readSync(fd, iv, 0, IV, 0)
          const c = cipherAt(key, iv, start)
          for (let at = start; at <= to;) {
            const b = Buffer.alloc(Math.min(CHUNK, to - at + 1))
            const n = fs.readSync(fd, b, 0, b.length, IV + at)
            if (!n) return
            yield c.update(b.subarray(0, n))
            at += n
          }
        } finally { fs.closeSync(fd) }
      }
    }
  }

  // Half-made ones from before go, then the oldest until there's room.
  // Clears them all; they're made again when they're needed. Returns the
  // bytes that freed.
  clear () {
    let n = 0
    try { for (const id of fs.readdirSync(this.dir)) if (ID.test(id)) { n += fs.statSync(path.join(this.dir, id)).size; fs.rmSync(path.join(this.dir, id), { force: true }) } } catch {}
    return n
  }

  _makeRoom (bytes) {
    const busy = new Set([...this.making.keys()].map((id) => `${id}.part`))
    const all = []
    for (const name of fs.readdirSync(this.dir)) {
      const file = path.join(this.dir, name)
      if (name.endsWith('.part') && !busy.has(name)) { fs.rmSync(file, { force: true }); continue }
      if (ID.test(name)) { const s = fs.statSync(file); all.push({ file, size: s.size, at: s.mtimeMs }) }
    }
    let total = all.reduce((n, f) => n + f.size, bytes)
    for (const f of all.sort((a, b) => a.at - b.at)) { if (total <= this.most) return; fs.rmSync(f.file, { force: true }); total -= f.size }
  }
}
