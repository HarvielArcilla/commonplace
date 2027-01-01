// Uploaded files travel as chunks named by their SHA-256, outside the
// document's edit history (so a 50 MB video doesn't sit in every update log
// or relay box). The file's document lists its chunks; this moves them.
//
//   WANT     sealed(json { h: [hash, ...] })   "send me these"
//   CHUNK    sealed(32-byte hash | data)       one chunk
//   NOCHUNK  sealed(json { h: [hash, ...] })   "I don't have these"
//
// Protection for the person receiving:
//   - a chunk is only accepted from the connection it was asked of, only
//     while the request is open, and only if its hash matches, so nobody can
//     push data onto your disk that you didn't ask for;
//   - nothing is asked for unless the app decided to (see drive/files.js:
//     size limits, approval, free space).
// And for the person sending: chunks are only served to members of the file
// they belong to (allow(docId, hash)), so one file's connection can't be
// used to find out what other files you have.

import { $t } from '@commonplace/words'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { isHex64 } from './ids.js'
import { seal, open } from './crypto.js'
import { KeptFiles } from './kept-files.js'

const CHUNK_MAGIC = Buffer.from('CPE1')

export const CHUNK_SIZE = 256 * 1024
const MAX_ASK = 32 // hashes per WANT
const IN_FLIGHT = 8 // per connection per file
const TIMEOUT_MS = 30e3
const LACKS_MS = [3e3, 10 * 60e3] // someone without a chunk is asked again: at first after, and at most

export const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex')

// Chunks on disk, named by the hash of what's in them. With a key they're
// encrypted there (Sealed): the name is still the plain chunk's hash, so
// computers can ask each other for it. A file that's on the disk anyway can
// be kept whole instead, sharing its space (kept-files.js).
export class BlobStore {
  constructor (dir, { key = null } = {}) {
    this.dir = dir
    this.key = key ? Buffer.from(key) : null
    fs.mkdirSync(dir, { recursive: true })
    this._sizes = null // which are here and how big each is, once it's asked
    this._total = 0
    this.kept = new KeptFiles(path.join(dir, 'files'), CHUNK_SIZE)
  }

  _path (hash) {
    if (!isHex64(hash)) throw new Error('bad chunk name')
    return path.join(this.dir, hash.slice(0, 2), hash)
  }

  // (Known without asking the disk: a film is thousands of chunks, and this
  // is asked of all of them.)
  has (hash) { return this._here().has(hash) || this.kept.has(hash) }

  _here () {
    if (!this._sizes) { this._sizes = new Map(); this._total = 0; for (const h of this._pieces()) { const n = this._sizeOf(h); this._sizes.set(h, n); this._total += n } }
    return this._sizes
  }

  _gone (hash) { this._total -= this._sizes?.get(hash) || 0; this._sizes?.delete(hash) }

  // Keeps a version's pieces as the file it is, if that's what `file` says.
  async keepFile (file, version, options) {
    // (Its pieces may have been let go of while it was looked through.)
    const still = () => version.chunks.every((h) => this.has(h))
    if (!await this.kept.keep(file, version, { ...options, still })) return false
    for (const h of version.chunks) if (this._here().has(h)) this._removePiece(h)
    return true
  }

  read (hash) {
    if (!this._here().has(hash) && this.kept.has(hash)) {
      const data = this.kept.read(hash)
      if (data) return data
    }
    let bytes
    try { bytes = fs.readFileSync(this._path(hash)) } catch (err) { if (err.code === 'ENOENT') this._gone(hash); throw err }
    if (!bytes.subarray(0, 4).equals(CHUNK_MAGIC)) return bytes // from before there was a key
    const plain = this.key && open(this.key, bytes.subarray(4))
    if (!plain) throw new Error($t('A chunk couldn’t be decrypted with this computer’s storage key.'))
    return plain
  }

  // The piece if it's here and undamaged, or null.
  whole (hash) {
    if (!this.has(hash)) return null
    let data = null
    try { data = this.read(hash) } catch {}
    return data && sha256(data) === hash ? data : null
  }

  // Whether it is, read from the disk now. One that isn't doesn't count as
  // here any more, so it's fetched again over what's there.
  check (hash) {
    if (this.whole(hash)) return true
    this._gone(hash)
    this.kept.remove(hash)
    return false
  }

  _sizeOf (hash) { try { return fs.statSync(this._path(hash)).size } catch { return 0 } }
  size (hash) { return this._here().get(hash) || (this.kept.has(hash) ? this.kept.sizeOf(hash) : 0) }
  age (hash) { if (!this._here().has(hash) && this.kept.has(hash)) return this.kept.age(hash); try { return Date.now() - fs.statSync(this._path(hash)).mtimeMs } catch { return Infinity } }

  // Writes a chunk only if it is what its name says.
  write (hash, data) {
    if (sha256(data) !== hash) return false
    const file = this._path(hash)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    const bytes = this.key ? Buffer.concat([CHUNK_MAGIC, seal(this.key, Buffer.from(data))]) : data
    fs.writeFileSync(tmp, bytes)
    fs.renameSync(tmp, file)
    if (this._sizes) { this._gone(hash); this._sizes.set(hash, bytes.length); this._total += bytes.length }
    return true
  }

  remove (hash) { this.kept.remove(hash); this._removePiece(hash) }

  _removePiece (hash) {
    try { fs.rmSync(this._path(hash), { force: true }); this._gone(hash) } catch {}
  }

  all () { return [...new Set([...this._pieces(), ...this.kept.all()])] }

  _pieces () {
    const out = []
    for (const sub of fs.existsSync(this.dir) ? fs.readdirSync(this.dir) : []) {
      if (!/^[0-9a-f]{2}$/.test(sub)) continue
      for (const name of fs.readdirSync(path.join(this.dir, sub))) if (isHex64(name)) out.push(name)
    }
    return out
  }

  totalBytes () {
    this._here()
    return this._total + this.kept.bytes()
  }
}

// Those of `first` that are in `set`, then the whole set.
function * inOrder (first, set) {
  for (const x of first) if (set.has(x)) yield x
  yield * set
}

export class ChunkExchange extends EventEmitter {
  // send(conn, type, docId, plain): sends a sealed message on the file's
  // current epoch. links(docId): connections exchanging content for it.
  // allow(docId, hash): whether a chunk belongs to that file.
  constructor ({ blobs, send, links, allow = () => false, types }) {
    super()
    this.blobs = blobs
    this.send = send
    this.links = links
    this.allow = allow
    this.T = types
    this.wanted = new Map() // docId -> Set(hash)
    this.soonest = new Map() // docId -> () => the hashes needed first, when it's being read meanwhile
    this.inflight = new Map() // `${docId}:${hash}` -> { conn, at }
    this.lacks = new WeakMap() // conn -> Map(hash it said it doesn't have -> { until, wait })
    this.timer = setInterval(() => this._expire(), 5000)
    this.timer.unref?.()
  }

  // Asks peers for these chunks of a file, as they become available.
  want (docId, hashes) {
    const set = this.wanted.get(docId) || new Set()
    for (const h of hashes) if (isHex64(h) && !this.blobs.has(h)) set.add(h)
    if (set.size) this.wanted.set(docId, set)
    this.pump(docId)
  }

  cancel (docId) {
    this.wanted.delete(docId)
    for (const key of [...this.inflight.keys()]) if (key.startsWith(`${docId}:`)) this.inflight.delete(key)
  }

  pending (docId) { return this.wanted.get(docId)?.size || 0 }

  // Spreads what's still wanted over the connected peers.
  pump (docId) {
    const set = this.wanted.get(docId)
    if (!set?.size) return
    const conns = this.links(docId)
    if (!conns.length) return
    const load = new Map(conns.map((c) => [c, 0]))
    for (const [key, f] of this.inflight) if (key.startsWith(`${docId}:`) && load.has(f.conn)) load.set(f.conn, load.get(f.conn) + 1)
    let room = [...load.values()].reduce((n, l) => n + Math.max(0, IN_FLIGHT - l), 0)
    const asks = new Map()
    const now = Date.now()
    for (const hash of inOrder(this.soonest.get(docId)?.() || [], set)) {
      if (!room) break
      if (this.inflight.has(`${docId}:${hash}`)) continue
      const conn = [...load.keys()].filter((c) => load.get(c) < IN_FLIGHT && !(this.lacks.get(c)?.get(hash)?.until > now)).sort((a, b) => load.get(a) - load.get(b))[0]
      if (!conn) continue
      load.set(conn, load.get(conn) + 1)
      room--
      this.inflight.set(`${docId}:${hash}`, { conn, at: Date.now() })
      const list = asks.get(conn) || []
      list.push(hash)
      asks.set(conn, list)
    }
    for (const [conn, list] of asks) {
      for (let i = 0; i < list.length; i += MAX_ASK) this.send(conn, this.T.WANT, docId, Buffer.from(JSON.stringify({ h: list.slice(i, i + MAX_ASK) })))
    }
  }

  onMessage (docId, conn, type, plain) {
    if (type === this.T.WANT) {
      let ask
      try { ask = JSON.parse(plain.toString('utf8')).h } catch { return }
      if (!Array.isArray(ask)) return
      const missing = []
      for (const hash of ask.slice(0, MAX_ASK)) {
        if (typeof hash !== 'string' || !isHex64(hash) || !this.allow(docId, hash)) { missing.push(hash); continue }
        const data = this.blobs.whole(hash)
        if (!data) { missing.push(hash); continue }
        this.send(conn, this.T.CHUNK, docId, Buffer.concat([Buffer.from(hash, 'hex'), data]))
      }
      if (missing.length) this.send(conn, this.T.NOCHUNK, docId, Buffer.from(JSON.stringify({ h: missing.filter((h) => typeof h === 'string') })))
    } else if (type === this.T.CHUNK) {
      if (plain.length < 32) return
      const hash = plain.subarray(0, 32).toString('hex')
      const key = `${docId}:${hash}`
      const asked = this.inflight.get(key)
      if (!asked || asked.conn !== conn) return // not something I asked this peer for
      this.inflight.delete(key)
      if (!this.blobs.write(hash, plain.subarray(32))) { this._lacks(conn, hash, Infinity); this.pump(docId); return }
      this.wanted.get(docId)?.delete(hash)
      if (!this.wanted.get(docId)?.size) this.wanted.delete(docId)
      this.emit('chunk', docId, hash)
      this.pump(docId)
    } else if (type === this.T.NOCHUNK) {
      let list
      try { list = JSON.parse(plain.toString('utf8')).h } catch { return }
      for (const hash of Array.isArray(list) ? list : []) {
        const key = `${docId}:${hash}`
        if (this.inflight.get(key)?.conn === conn) this.inflight.delete(key)
        this._lacks(conn, hash)
      }
      this.pump(docId)
    }
  }

  // (least: whoever sent something else in its place isn't asked again.)
  _lacks (conn, hash, least = 0) {
    const all = this.lacks.get(conn) || new Map()
    const wait = Math.max(least, Math.min(LACKS_MS[1], (all.get(hash)?.wait || LACKS_MS[0] / 2) * 2))
    all.set(hash, { until: Date.now() + wait, wait })
    this.lacks.set(conn, all)
  }

  // A peer that went quiet: ask someone else. And whoever didn't have
  // something may by now (an always-on computer still receiving it, say).
  _expire () {
    const now = Date.now()
    const docs = new Set(this.wanted.keys())
    for (const [key, f] of this.inflight) {
      if (now - f.at < TIMEOUT_MS) continue
      this.inflight.delete(key)
      this._lacks(f.conn, key.split(':')[1])
    }
    for (const docId of docs) this.pump(docId)
  }

  // A connection closed: what it was sending goes to others.
  dropConnection (conn) {
    const docs = new Set()
    for (const [key, f] of this.inflight) if (f.conn === conn) { this.inflight.delete(key); docs.add(key.split(':')[0]) }
    for (const docId of docs) this.pump(docId)
  }

  destroy () { clearInterval(this.timer) }
}
