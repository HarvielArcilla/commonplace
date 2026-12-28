// The streets under a map: vector tiles from OpenFreeMap (OpenStreetMap's
// data), which is free, needs no account and runs on donations. So it's asked
// for as little as can be:
//
//   - Where a file is, is kept on this computer the first time the file is
//     opened (renderer/map-plan.js says which tiles), and again only after
//     half a year. Opening it another time asks for nothing.
//   - Anywhere else someone looks is fetched as they get there, and held in
//     memory only, up to a limit. Nothing of it is written down.
//
// Tiles are kept packed, under this computer's storage key, by names that
// don't tell which they are: together they'd say where someone goes.

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { gunzipSync, gzipSync } from 'node:zlib'
import { open, readSaved, seal, writeSaved } from '@commonplace/core'

const SERVER = 'https://tiles.openfreemap.org'
const AGENT = (version) => `commonplace/${version} (+https://github.com/HarvielArcilla/commonplace)`
const DAY = 24 * 3600e3
export const LIMITS = {
  zoom: 14, // tiles go no deeper; closer in, the same ones are drawn larger
  atOnce: 4, // their rule for apps
  each: 4 * 1024 ** 2, // bytes, unpacked: anything larger isn't a tile
  file: 40, // tiles kept for one file, at most
  fileBytes: 6 * 1024 ** 2,
  kept: 100 * 1024 ** 2, // for all files; the longest unused go first
  held: 24 * 1024 ** 2, // in memory
  fresh: 180 * DAY,
  where: 7 * DAY, // how long the address of the newest map is good
  rest: 30e3 // after nobody answered
}

export const isTile = (t) => Array.isArray(t) && t.length === 3 && t.every(Number.isInteger) && t[0] >= 0 && t[0] <= LIMITS.zoom && t[1] >= 0 && t[2] >= 0 && t[1] < 2 ** t[0] && t[2] < 2 ** t[0]

export class MapTiles {
  // key: this computer's storage key (or null). allowed(): whether streets are on.
  constructor ({ dir, key = null, version = '0', allowed = () => true, server = SERVER, get = fetch }) {
    Object.assign(this, { dir, key: key ? Buffer.from(key) : null, allowed, server, get, agent: AGENT(version) })
    this.held = new Map() // name -> packed bytes, the last used last
    this.heldBytes = 0
    this.asking = new Map() // name -> promise
    this.line = [] // waiting for a turn
    this.busy = 0
    this.quietUntil = 0
  }

  // One tile, unpacked, or null. ask: from the service, if it isn't here.
  async tile (t, { ask = false } = {}) {
    if (!isTile(t)) return null
    const name = this._name(t)
    const packed = this._heldNow(name) || this._keptNow(name)?.bytes || (ask ? await this._ask(t, name) : null)
    if (!packed) return null
    this._hold(name, packed)
    return packed.length ? gunzipSync(packed, { maxOutputLength: LIMITS.each }) : Buffer.alloc(0)
  }

  // Keeps a file's own tiles, the ones it needs most first. Resolves with how
  // many had to be asked for.
  async keep (tiles) {
    const wanted = tiles.filter(isTile).slice(0, LIMITS.file)
    let asked = 0
    let bytes = 0
    const one = async () => {
      while (wanted.length && bytes < LIMITS.fileBytes) {
        const t = wanted.shift()
        const name = this._name(t)
        const kept = this._keptNow(name)
        if (kept && Date.now() - kept.at < LIMITS.fresh) { bytes += kept.bytes.length; continue }
        let packed = kept ? null : this._heldNow(name)
        if (!packed) { asked++; packed = await this._ask(t, name) }
        if (packed) { bytes += packed.length; this._write(name, packed) }
      }
    }
    await Promise.all(Array.from({ length: LIMITS.atOnce }, one))
    if (asked) this._tidy()
    return asked
  }

  clear () {
    this.held.clear()
    this.heldBytes = 0
    fs.rmSync(this.dir, { recursive: true, force: true })
  }

  // ---- here ------------------------------------------------------------------------

  _name (t) { return crypto.createHmac('sha256', this.key || 'tiles').update(t.join('/')).digest('hex').slice(0, 32) }
  _file (name) { return path.join(this.dir, name) }

  _heldNow (name) { return this.held.get(name) || null }

  _hold (name, packed) {
    if (this.held.has(name)) { this.held.delete(name); this.heldBytes -= packed.length }
    this.held.set(name, packed)
    this.heldBytes += packed.length
    for (const [old, b] of this.held) { if (this.heldBytes <= LIMITS.held) break; this.held.delete(old); this.heldBytes -= b.length }
  }

  // (at: when it came, in its first 8 bytes. The file's own time is when it
  // was last of use.)
  _keptNow (name) {
    try {
      const raw = fs.readFileSync(this._file(name))
      const plain = this.key ? open(this.key, raw) : raw
      if (!plain) return null
      const now = new Date()
      fs.utimes(this._file(name), now, now, () => {})
      return { at: Number(plain.readBigUInt64BE(0)), bytes: plain.subarray(8) }
    } catch { return null }
  }

  _write (name, packed) {
    const at = Buffer.alloc(8)
    at.writeBigUInt64BE(BigInt(Date.now()))
    const plain = Buffer.concat([at, packed])
    try {
      fs.mkdirSync(this.dir, { recursive: true })
      fs.writeFileSync(`${this._file(name)}.tmp`, this.key ? seal(this.key, plain) : plain)
      fs.renameSync(`${this._file(name)}.tmp`, this._file(name))
    } catch {} // (A full disk: there'll be no streets next time without asking.)
  }

  _tidy () {
    let all = []
    try { all = fs.readdirSync(this.dir).filter((n) => /^[0-9a-f]{32}$/.test(n)).map((n) => { const s = fs.statSync(this._file(n)); return { n, size: s.size, used: s.mtimeMs } }) } catch {}
    let bytes = all.reduce((n, f) => n + f.size, 0)
    for (const f of all.sort((a, b) => a.used - b.used)) { if (bytes <= LIMITS.kept) break; fs.rmSync(this._file(f.n), { force: true }); bytes -= f.size }
  }

  // ---- from the service --------------------------------------------------------------

  // Packed bytes (none for a place with nothing on it), or null when it
  // can't be had now. Asked once, however many want it.
  _ask (t, name) {
    if (!this.allowed() || Date.now() < this.quietUntil) return Promise.resolve(null)
    if (!this.asking.has(name)) this.asking.set(name, this._turn(() => this._fetch(t)).catch(() => { this.quietUntil = Date.now() + LIMITS.rest; return null }).finally(() => this.asking.delete(name)))
    return this.asking.get(name)
  }

  async _turn (fn) {
    if (this.busy >= LIMITS.atOnce) await new Promise((resolve) => this.line.push(resolve))
    else this.busy++
    try {
      if (!this.allowed() || Date.now() < this.quietUntil) return null
      return await fn()
    } finally { const next = this.line.shift(); if (next) next(); else this.busy-- }
  }

  async _fetch (t) {
    let where = await this._where()
    let r = await this._get(this._url(where.url, t))
    // (Each week's map has an address of its own, and old ones go.)
    if (r.status === 404) {
      const now = await this._where(true)
      if (now.url !== where.url) { where = now; r = await this._get(this._url(where.url, t)) }
    }
    if (r.status === 404 || r.status === 204) return Buffer.alloc(0)
    if (!r.ok) throw new Error(`${r.status}`)
    const bytes = await this._body(r)
    return bytes.length ? gzipSync(bytes) : bytes
  }

  _url (template, [z, x, y]) { return template.replace('{z}', z).replace('{x}', x).replace('{y}', y) }
  _get (url) { return this.get(url, { headers: { 'User-Agent': this.agent }, redirect: 'error', signal: AbortSignal.timeout(20e3) }) }

  async _body (r) {
    const parts = []
    let size = 0
    for await (const p of r.body || []) { if ((size += p.length) > LIMITS.each) throw new Error('too large'); parts.push(p) }
    return Buffer.concat(parts)
  }

  // Where the newest map is: { url, at }.
  async _where (again = false) {
    const file = path.join(this.dir, 'where.json')
    this.where ||= readSaved(file, null)
    const fits = (w) => typeof w?.url === 'string' && w.url.startsWith(`${this.server}/`) && ['{z}', '{x}', '{y}'].every((k) => w.url.includes(k))
    if (fits(this.where) && Date.now() - this.where.at < (again ? 60e3 : LIMITS.where)) return this.where
    this.finding ||= (async () => {
      const r = await this._get(`${this.server}/planet`)
      if (!r.ok) throw new Error(`${r.status}`)
      const w = { url: JSON.parse((await this._body(r)).toString('utf8')).tiles?.[0], at: Date.now() }
      if (!fits(w)) throw new Error('no map')
      this.where = w
      try { fs.mkdirSync(this.dir, { recursive: true }); writeSaved(file, w) } catch {}
      return w
    })().finally(() => { this.finding = null })
    return this.finding
  }
}
