// Browser links an always-on computer shows while the computers of whoever
// made them are off (weblink/src/host.js).
//
// It's left the page already sealed with the link's own key, so it can't
// read what it shows, change it, or read what's sent back; a relay is
// enough. What it does have: that there's a link and until when, how large
// its page is, when it's opened and from which address, and the key that
// says it may answer for the link. A password it only has hashed, and
// without it the page stays shut to whoever has everything else here.
//
// On disk, links/<whose>/: <id>.json (what the link is), <id>.page (its
// pieces, each after its length) and <id>.notes (what's been sent back and
// not yet collected, a line each).

import fs from 'node:fs'
import path from 'node:path'
import { MOST_BACK, MOST_INTRODUCERS, PIECE, isIntroducer } from '@commonplace/weblink'
import { LinkHost, refusal } from '@commonplace/weblink/host'
import { readSaved, writeSaved } from '@commonplace/core/whole'

const ID = /^[A-Za-z0-9_-]{8,40}$/
const MOST_LINKS = 200 // one person's
const MOST_PAGE = 520 * 1024 * 1024
const MOST_HEAD = 4 * 1024 * 1024 // letters (a form's questions are in it)
const MOST_NOTES = 2000 // waiting, for one link
const MOST_NOTE_BYTES = 20 * 1024 * 1024
const AT_ONCE = 4 * 1024 * 1024 // letters of notes in one answer
const TO_LEAVE = 3600e3 // how long a page may take to arrive
const UNCOLLECTED = 30 * 864e5 // notes, after their link has ended
const text = (x, most) => { if (typeof x !== 'string' || !x || x.length > most) throw new Error('This browser link can’t be kept.'); return x }

export class KeptLinks {
  // relay: whose room on the disk it shares (relay.js). shows(): whether
  // this computer may be reached by browsers now.
  constructor ({ dir, relay, log = () => {}, shows = () => true, makeHost = (o) => new LinkHost(o), can = typeof WebSocket === 'function' }) {
    Object.assign(this, { dir, relay, log, shows, can })
    this.links = new Map() // `<whose>/<id>` -> what its .json says, with whose, id, bytes, notes (how many), noteBytes
    this.coming = new Map() // the same -> { fd, at, size, rest, until }
    if (!can) return
    for (const whose of dirs(dir)) for (const name of fs.readdirSync(path.join(dir, whose))) if (name.endsWith('.json')) this._read(whose, name.slice(0, -5))
    this.host = makeHost({
      away: true,
      links: () => (this.shows() ? [...this.links].filter(([, l]) => l.stamp && this._on(l)).map(([key, l]) => ({ ...l, id: key, ask: false })) : []),
      stampOf: (l) => l.stamp,
      page: async ({ id, head, stamp }) => ({ head, stamp, pieces: () => pieces(this._file(this.links.get(id), 'page')) }),
      back: async (l, sealed, { id }) => { this._take(this.links.get(l.id), id, sealed); return { held: true } },
      used: (key) => { const l = this.links.get(key); l.opens++; l.last = Date.now(); this._write(l) }
    })
    this.host.on('trouble', (err) => { if (!['off', 'over', 'closed'].includes(err.message)) this.log(`browser link: ${err.message}`) })
    this.tick = setInterval(() => this._tidy(), 3600e3)
    this.tick.unref?.()
    this._tidy()
    this.host.reconcile()
  }

  stop () { clearInterval(this.tick); for (const key of [...this.coming.keys()]) this._stopComing(key); this.host?.close() }

  // Whose: the id of someone who looks after this computer. Each only ever
  // hears of their own.
  answer (whose, op, args) {
    if (!this.can) throw new Error('Browser links need Node.js 22 or later on this computer.')
    if (op === 'link-list') return { links: [...this.links.values()].filter((l) => l.whose === whose).map((l) => ({ id: l.id, stamp: l.stamp, what: l.what, asOf: l.asOf, notes: l.notes, opens: l.opens, last: l.last })) }
    if (!ID.test(String(args.id))) throw new Error('This browser link can’t be kept.')
    const key = `${whose}/${args.id}`
    if (op === 'link-put') return this._put(whose, String(args.id), args)
    if (op === 'link-part') return this._part(key, args)
    const l = this.links.get(key)
    if (!l) return op === 'link-notes' ? { notes: [] } : {}
    if (op === 'link-notes') return { notes: this._notes(l, AT_ONCE) }
    if (op === 'link-took') return this._took(l, args)
    if (op === 'link-drop') { this._drop(l); this.host.reconcile(); return {} }
    throw new Error('This computer doesn’t support this action. It may need an update.')
  }

  forget (whose) { for (const l of [...this.links.values()]) if (l.whose === whose) this._drop(l); this.host?.reconcile() }

  // ---- what's left here --------------------------------------------------------------

  // A link, and the page it shows: { need: true } when the page itself has
  // still to come, in parts. The one before goes on until it has.
  _put (whose, id, { link, page }) {
    const key = `${whose}/${id}`
    const was = this.links.get(key)
    if (!was && [...this.links.values()].filter((l) => l.whose === whose).length >= MOST_LINKS) throw new Error('There are too many browser links here.')
    const introducers = (Array.isArray(link?.introducers) ? link.introducers : []).slice(0, MOST_INTRODUCERS).filter(isIntroducer)
    if (!introducers.length || !link.key || typeof link.key !== 'object') throw new Error('This browser link can’t be kept.')
    const next = {
      room: text(link.room, 100),
      hello: text(link.hello, 100),
      answer: text(link.answer, 100),
      key: link.key,
      proof: link.proof ? text(link.proof, 100) : null,
      introducers,
      until: Number(link.until) || null,
      takes: Boolean(link.takes),
      what: text(page.what, 100),
      asOf: Number(page.asOf) || 0
    }
    if (JSON.stringify(next).length > 8192) throw new Error('This browser link can’t be kept.')
    this._stopComing(key)
    if (was?.stamp === text(page.stamp, 100)) { Object.assign(was, next); this._write(was); this.host.reconcile().then(() => this.host.look()); return { need: false } }
    const size = Number(page.size)
    if (!Number.isSafeInteger(size) || size < 1 || size > MOST_PAGE) throw new Error('This page is too large to keep.')
    this.relay.makeRoom(size)
    fs.mkdirSync(path.join(this.dir, whose), { recursive: true, mode: 0o700 })
    const file = path.join(this.dir, key + '.part')
    this.coming.set(key, { fd: fs.openSync(file, 'w', 0o600), at: 0, size, until: Date.now() + TO_LEAVE, link: { ...next, head: text(page.head, MOST_HEAD), stamp: page.stamp, stampAt: Date.now() } })
    return { need: true }
  }

  _part (key, { at, data, stamp }) {
    const c = this.coming.get(key)
    if (!c || c.link.stamp !== stamp || c.at !== at) throw new Error('Start again.')
    const bytes = Buffer.from(String(data), 'base64')
    if (!bytes.length || c.at + bytes.length > c.size) { this._stopComing(key); throw new Error('Start again.') }
    fs.writeSync(c.fd, bytes, 0, bytes.length, c.at)
    c.at += bytes.length
    if (c.at < c.size) return { at: c.at }
    fs.closeSync(c.fd)
    this.coming.delete(key)
    const [whose, id] = key.split('/')
    const file = path.join(this.dir, key)
    // (Checked before it's shown, so a bad one can't stop anybody halfway.)
    try { for (const p of pieces(file + '.part')) if (!p.length) throw new Error('empty') } catch { fs.rmSync(file + '.part', { force: true }); throw new Error('Start again.') }
    fs.renameSync(file + '.part', file + '.page')
    const l = this.links.get(key) || { whose, id, opens: 0, last: null, notes: 0, noteBytes: 0, bytes: 0 }
    Object.assign(l, c.link)
    this._sized(l, c.size)
    this.links.set(key, l)
    this._write(l)
    this.host.reconcile().then(() => this.host.look())
    return { at: c.at, done: true }
  }

  _stopComing (key) {
    const c = this.coming.get(key)
    if (!c) return
    this.coming.delete(key)
    fs.closeSync(c.fd)
    fs.rmSync(path.join(this.dir, key + '.part'), { force: true })
  }

  // ---- what's sent back ----------------------------------------------------------------

  // Kept, sealed, for whoever's link it is.
  _take (l, id, sealed) {
    if (!l.takes) throw refusal('closed')
    text(sealed, MOST_BACK)
    if (l.notes >= MOST_NOTES || l.noteBytes + sealed.length > MOST_NOTE_BYTES) throw refusal('slow')
    try { this.relay.makeRoom(sealed.length + 200) } catch { throw refusal('slow') }
    if (this._notes(l).some((n) => n.id === id)) return
    const line = JSON.stringify({ id, sealed, at: Date.now() }) + '\n'
    fs.appendFileSync(this._file(l, 'notes'), line, { mode: 0o600 })
    l.notes++
    l.noteBytes += line.length
    this.relay.usedBytes += line.length
  }

  _notes (l, most = Infinity) {
    let all
    try { all = fs.readFileSync(this._file(l, 'notes'), 'utf8') } catch { return [] }
    const out = []
    let n = 0
    // (A line only half written, when the power went, is left out.)
    for (const line of all.split('\n')) if (line && (n += line.length) <= most + (out.length ? 0 : Infinity)) try { out.push(JSON.parse(line)) } catch {}
    return out
  }

  // They have these now, and know of so many openings.
  _took (l, { ids = [], opens = 0 }) {
    const took = new Set(Array.isArray(ids) ? ids : [])
    if (took.size) {
      const left = this._notes(l).filter((n) => !took.has(n.id))
      const bytes = left.map((n) => JSON.stringify(n) + '\n').join('')
      const file = this._file(l, 'notes')
      if (left.length) { fs.writeFileSync(file + '.tmp', bytes, { mode: 0o600 }); fs.renameSync(file + '.tmp', file) } else fs.rmSync(file, { force: true })
      this.relay.usedBytes += bytes.length - l.noteBytes
      Object.assign(l, { notes: left.length, noteBytes: bytes.length })
    }
    l.opens = Math.max(0, l.opens - Math.max(0, Number(opens) || 0))
    this._write(l)
    this._tidy()
    return {}
  }

  // ---- the disk ----------------------------------------------------------------------------

  _on (l) { return !l.until || l.until > Date.now() }
  _file (l, ext) { return path.join(this.dir, l.whose, `${l.id}.${ext}`) }

  _write ({ whose, id, bytes, notes, noteBytes, ...kept }) { writeSaved(path.join(this.dir, whose, `${id}.json`), kept, { mode: 0o600 }) }

  _read (whose, id) {
    const kept = readSaved(path.join(this.dir, whose, `${id}.json`), null)
    if (!kept) return
    const l = { ...kept, whose, id, bytes: 0, notes: 0, noteBytes: 0 }
    const notes = this._notes(l)
    try { this._sized(l, fs.statSync(this._file(l, 'page')).size) } catch { l.stamp = null }
    try { l.noteBytes = fs.statSync(this._file(l, 'notes')).size } catch {}
    l.notes = notes.length
    this.relay.usedBytes += l.noteBytes
    this.links.set(`${whose}/${id}`, l)
  }

  _sized (l, bytes) { this.relay.usedBytes += bytes - l.bytes; l.bytes = bytes }

  _drop (l) {
    const key = `${l.whose}/${l.id}`
    this._stopComing(key)
    this.links.delete(key)
    this._sized(l, 0)
    this.relay.usedBytes -= l.noteBytes
    for (const ext of ['json', 'page', 'notes']) fs.rmSync(this._file(l, ext), { force: true })
    try { fs.rmdirSync(path.join(this.dir, l.whose)) } catch {}
  }

  // A link that has ended goes, once what was sent through it was collected.
  _tidy () {
    for (const [key, c] of this.coming) if (c.until < Date.now()) this._stopComing(key)
    for (const l of [...this.links.values()]) if (!this._on(l) && (!l.notes || l.until < Date.now() - UNCOLLECTED)) this._drop(l)
  }
}

const dirs = (dir) => { try { return fs.readdirSync(dir) } catch { return [] } }

// A page's pieces, one after another.
function * pieces (file) {
  const fd = fs.openSync(file, 'r')
  try {
    const size = fs.fstatSync(fd).size
    const head = Buffer.alloc(4)
    for (let at = 0; at < size;) {
      if (fs.readSync(fd, head, 0, 4, at) !== 4) throw new Error('cut short')
      const n = head.readUInt32BE()
      if (n > PIECE + 256) throw new Error('not a piece')
      const b = Buffer.alloc(n)
      if (fs.readSync(fd, b, 0, n, at + 4) !== n) throw new Error('cut short')
      yield b
      at += 4 + n
    }
  } finally { fs.closeSync(fd) }
}
