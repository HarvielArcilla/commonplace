// This computer's storage limit: keeping under it, and never at the cost of
// a file (proofs/Room.lean). My home server has none (parts/home.js).
//
// Uploaded files (pictures, films, PDFs) are what takes the room. When it
// nears the limit, the contents of those not opened for longest are moved
// off by themselves, but only where my home server, one of my always-on
// computers, or one of the organization the file belongs to, says, just
// then, that it has all of it as it is now (parts/whether.js). The file stays in the Drive and
// comes back when it's opened. Documents always stay: they're small, and
// edits to them can be anywhere.
//
// Without any of those nothing goes by itself. What doesn't fit
// waits, and the person is asked.
//
// Whether something is kept on this computer whatever happens (pins), and
// what's been moved off, are this computer's own, in storage.json.

import { $t, bytes as formatBytes, listed } from '@commonplace/words'
import { CHUNK_SIZE } from '@commonplace/core'

const NEAR = 0.8 // of the limit: said once
const START = 0.9 // room is made
const DOWN_TO = 0.8 // as far as this
const DOCS_MS = 5 * 60e3 // how often documents' sizes are added up
const STALLED_MS = 60e3 // nothing arrived for this long
const TIDY_MS = 60e3
export const LEAST = 1024 ** 3

const awayError = (message, more) => Object.assign(new Error(message), more)

export class Room {
  // clearTemp(): clears what can be made again (previews, proxies); resolves
  // to how many bytes that was. The app gives it.
  constructor (files, { clearTemp = async () => 0 } = {}) {
    this.files = files
    this.drive = files.drive
    this.clearTemp = clearTemp
    this.state = files.state
    this.state.moved ||= {} // docId -> { at, to: always-on computer's key, or my home server's id }
    this.state.pins ||= {} // docId or folder id -> true
    this.refused = 0 // what last didn't fit, until there's room for it
    this.said = new Map() // docId -> the server and version it last said it has (look)
    this.timer = setInterval(() => this.tidy().catch((err) => this.drive.emit('error', err)), TIDY_MS)
    this.timer.unref?.()
  }

  destroy () { clearInterval(this.timer); this.stopped = true }

  get limit () { return this.drive.isHome ? Infinity : this.files.policy.get('limitBytes') || Infinity }

  used () {
    if (!(Date.now() - this._docsAt < DOCS_MS)) {
      this._docsAt = Date.now()
      this._docs = [...this.drive.files.keys()].reduce((n, id) => n + this.drive.store.sizeOf(id), 0)
    }
    return this._docs + this.files.blobs.totalBytes() + this.drive.openFolders.managedBytes()
  }

  fits (bytes) { return this.limit === Infinity || this.used() + bytes <= this.limit }

  // 'full': something is waiting for room. 'near': getting there.
  get level () { return this.limit === Infinity ? 'none' : this.refused ? 'full' : this.used() > this.limit * NEAR ? 'near' : 'ok' }

  // The Drive says so when that changes ('room').
  _tell () {
    const level = this.level
    if (level === this._told) return
    this._told = level
    this.drive.emit('room', level)
  }

  // ---- kept here whatever happens --------------------------------------------------

  isPinned (docId) {
    if (this.state.pins[docId]) return true
    const { shared, folders, files } = this.drive
    const seen = new Set()
    for (let id = shared.placeOf(docId) || files.get(docId)?.folderId; id && !seen.has(id); id = shared.isFolder(id) ? shared.placeOf(id) : folders.get(id)?.parentId) {
      if (this.state.pins[id]) return true
      seen.add(id)
    }
    return false
  }

  // Resolves once what had been moved off is on its way back.
  setPinned (id, on) {
    if (on) this.state.pins[id] = true; else delete this.state.pins[id]
    this.files._save()
    if (on) {
      const back = Object.keys(this.state.moved).filter((docId) => this.isPinned(docId))
      const bytes = this._missing(back)
      if (!this.fits(bytes)) { delete this.state.pins[id]; this.files._save(); throw this._noRoom(bytes) }
      for (const docId of back) this.files.approve(docId)
    }
    this.drive._changed()
  }

  // ---- moving off -------------------------------------------------------------------

  _candidates () {
    const { files } = this.drive
    const last = (e) => e.lastOpenedAt || e.addedAt || 0
    return [...files.values()].filter((e) => e.type === 'file' && !this.state.moved[e.docId] && !this.drive._open.has(e.docId) && this.files.status(e.docId).ready && !this.isPinned(e.docId))
      .sort((a, b) => last(a) - last(b))
  }

  // One I can count on that has all of a file, asked just now; or null.
  async _holder (docId) {
    const v = this.files._current(docId)
    if (!v) return null
    for (const k of this.drive._countedOn(docId)) {
      const all = (await this.drive.hasNow(k, [docId], { sure: true })).has(docId)
      // (Changed meanwhile: what was asked about isn't what's here.)
      if (all && this.files._current(docId)?.id === v.id) return k.key
    }
    return null
  }

  // Moves one off if it's safe to. Resolves to the bytes that freed.
  async moveOff (docId) {
    if (this.drive._open.has(docId)) return 0
    const to = await this._holder(docId)
    if (!to || this.drive._open.has(docId) || !this.drive.openFolders.letGo(docId)) return 0
    const before = this.files.blobs.totalBytes()
    // (Written down first: if the app is closed halfway, it's known that the
    // rest was moved and isn't damaged.)
    this.state.moved[docId] = { at: Date.now(), to }
    this.files.removeCopy(docId)
    this.drive._sayHome()
    return before - this.files.blobs.totalBytes()
  }

  // Makes room when it's getting short, or for `bytes` more. Resolves to
  // whether they fit now.
  async tidy (bytes = 0) {
    if (this.limit === Infinity) { this._comeBack(); return true }
    if (this._tidying) await this._tidying.catch(() => {})
    const run = this._tidying = this._tidy(bytes)
    try { return await run } finally { if (this._tidying === run) this._tidying = null }
  }

  // (What was turned away is forgotten once it would fit.)
  async _tidy (bytes) {
    this._comeBack()
    const over = () => this.used() + bytes > this.limit * START || this.used() + bytes > this.limit
    if (over()) {
      this.files.gc()
      if (over()) await this.clearTemp().catch(() => 0)
      const target = Math.min(this.limit * DOWN_TO, this.limit - bytes)
      if (over()) {
        for (const e of this._candidates()) {
          if (this.stopped || this.used() + bytes <= target) break
          await this.moveOff(e.docId)
        }
      }
    }
    const fits = this.fits(bytes)
    if (this.refused && this.fits(this.refused)) this.refused = 0
    if (this._waiting && !this.refused) { this._waiting = false; this.files.decideAll() }
    this._tell()
    this.drive._changed()
    return fits
  }

  _noRoom (bytes) {
    this.refused = Math.max(this.refused, bytes)
    this._tell()
    this.drive._changed()
    return awayError($t('This needs {bytes}, and your storage limit is {limit}. Remove some files from this computer or raise the limit in Settings → Storage.', { bytes: formatBytes(bytes), limit: formatBytes(this.limit) }), { code: 'NO_ROOM', bytes })
  }

  // Before something is added here: makes room, or throws.
  async makeRoom (bytes) { if (!(await this.tidy(bytes))) throw this._noRoom(bytes) }

  // Whether a file that would arrive has to wait: it, and all that's on its
  // way already, must fit.
  mustWait (docId) {
    if (this.limit === Infinity) return false
    const bytes = this._missing([docId])
    let coming = 0
    for (const [id, want] of this.files.engine.chunks.wanted) if (id !== docId) coming += want.size * CHUNK_SIZE
    if (this.fits(bytes + coming)) return false
    this._waiting = true
    this.refused = Math.max(this.refused, bytes)
    this._tell()
    return true
  }

  // Whether something of mine this big had better stay on the home server
  // until it's opened, on a computer with a limit.
  wouldCrowd (docId, bytes) { return this.limit !== Infinity && !this.isPinned(docId) && (bytes > this.files.policy.get('autoBytes') || this.used() + bytes > this.limit * DOWN_TO) }

  // It was never here: it's at the home server.
  noteAway (docId) {
    const [home] = this.drive.homes()
    if (this.state.moved[docId] || !home) return
    this.state.moved[docId] = { at: Date.now(), to: home.id }
    this.files._save()
  }

  // The computer that has it: { name, online }.
  keeperOf (docId) {
    const to = this.state.moved[docId]?.to
    const homes = this.drive.homes()
    if (homes.length) return homes.find((h) => h.id === to) || homes[0]
    const mine = this.drive.mineMap.get(to)
    return mine ? { name: mine.name, online: Boolean(this.drive.relays?.isConnected(to)) } : null
  }

  // ---- coming back ------------------------------------------------------------------

  // What was moved to one that doesn't keep it any more comes back, from
  // whoever has it. (With another home server in its place, it can stay.)
  _comeBack () {
    for (const [docId, { to }] of Object.entries(this.state.moved)) {
      if (this.drive.files.has(docId) && !this.drive.homes().length && this.drive._keptFor(docId).every((k) => k.key !== to) && this.fits(this._missing([docId]))) this.files.approve(docId)
    }
  }

  _missing (ids) {
    let n = 0
    for (const id of ids) { const v = this.files._current(id); if (v) for (const h of v.chunks) if (!this.files.blobs.has(h)) n += CHUNK_SIZE }
    return n
  }

  back (docId) { if (this.state.moved[docId]) { delete this.state.moved[docId]; this.files._save() } }

  // Of these files and folders, the ones whose contents only an always-on
  // computer has: they have to be here before they're given new keys, or
  // stop being kept there.
  away (ids) {
    const { shared, files } = this.drive
    const all = new Set(ids)
    for (const id of ids) {
      const shares = shared.isFolder(id) || files.get(id)?.type === 'org'
      for (const e of shares ? this.drive._inside(id) : files.values()) if (e.type === 'file' && (shares || e.folderId === id)) all.add(e.docId)
    }
    return [...all].filter((id) => files.get(id)?.type === 'file' && this.files._current(id) && !this.files.status(id).ready && this.drive._keptFor(id).length)
  }

  mustBeHere (ids) {
    const away = this.away(ids)
    if (away.length) throw awayError($t('{n, plural, one {# file has} other {# files have}} to be downloaded to this computer first.', { n: away.length }), { code: 'AWAY', ids: away })
  }

  // Downloads them again, all or not at all. progress(n, of).
  async bringBack (ids, { progress = () => {} } = {}) {
    await this.makeRoom(this._missing(ids))
    for (const id of ids) this.files.approve(id)
    let left = ids.length
    let bytes = Infinity
    let at = Date.now()
    while (left) {
      await new Promise((resolve) => setTimeout(resolve, 200))
      left = ids.filter((id) => this.drive.files.has(id) && !this.files.status(id).ready).length
      progress(ids.length - left, ids.length)
      const now = this._missing(ids)
      if (now < bytes) { bytes = now; at = Date.now() } else if (Date.now() - at > STALLED_MS) throw new Error($t('The files couldn’t be downloaded. Check that the always-on computer is turned on and connected.'))
    }
  }

  // ---- what's shown ------------------------------------------------------------------

  // The least the limit can be now: what has to stay, and a little over.
  lowest () {
    const stays = this.used() - this._candidates().reduce((n, e) => n + (this._heldNow(e.docId) ? this._bytes(e.docId) : 0), 0)
    return Math.max(LEAST, Math.ceil((stays / START) / (100 * 1024 ** 2)) * 100 * 1024 ** 2)
  }

  _bytes (docId) { return this.files._current(docId)?.size || 0 }
  _mark (docId, k) { return `${k.key} ${this.files._current(docId)?.id}` }
  _heldNow (docId) { return this.drive._countedOn(docId).find((k) => (k.how === 'home' || (k.how === 'full' && !k.still) ? this.said.get(docId) === this._mark(docId, k) : this.drive.relays?.hasAll(docId, k.key))) || null }

  // Asks the home server and servers what they have, for what's shown and for
  // how low the limit can be. (A relay's is known as it arrives there.)
  async look () {
    const by = new Map()
    for (const e of this._candidates()) for (const k of this.drive._countedOn(e.docId)) if (k.how === 'home' || (k.how === 'full' && !k.still)) by.set(k.key, { k, ids: [...(by.get(k.key)?.ids || []), e.docId] })
    const said = new Map()
    for (const { k, ids } of by.values()) for (const id of await this.drive.hasNow(k, ids)) said.set(id, this._mark(id, k))
    this.said = said
  }

  // Those I can count on, for showing.
  _keepers () {
    const out = new Map([...this.drive.homes().map((h) => ({ key: h.id, ...h })), ...this.drive.alwaysOn()].map((c) => [c.key, { key: c.key, name: c.name, online: c.online }]))
    for (const o of this.drive.ofType('org')) if (!o.ended) for (const k of this.drive.keptBy(o.docId)) if (!out.has(k.key)) out.set(k.key, { key: k.key, name: k.name, online: k.online })
    return [...out.values()]
  }

  setLimit (bytes) {
    const limit = Math.max(0, Math.round(Number(bytes) || 0))
    if (limit) {
      const lowest = this.lowest()
      if (limit < lowest) throw new Error($t('The lowest limit you can set right now is {lowest}. The rest has to stay on this computer.', { lowest: formatBytes(lowest) }))
    }
    this.refused = 0
    this.files.policy.set({ limitBytes: limit })
    this.tidy().catch((err) => this.drive.emit('error', err))
    return this.status()
  }

  status () {
    const on = this.limit !== Infinity
    const used = this.used()
    const moved = Object.keys(this.state.moved).filter((id) => this.drive.files.has(id))
    return {
      limit: on ? this.limit : null,
      used,
      lowest: this.lowest(),
      level: this.level,
      waiting: this.refused || 0,
      alwaysOn: this._keepers(),
      moved: { files: moved.length, bytes: moved.reduce((n, id) => n + this._bytes(id), 0) },
      pins: Object.keys(this.state.pins)
    }
  }

  // Files to remove by hand, the largest first, and what that would mean:
  //   'held'  an always-on computer has it: it opens from there
  //   'other' somebody else uploaded it: it opens when someone who has it is online
  //   'only'  this may be the only copy: removing it deletes it
  //   'unsent' it has changes nobody else has yet: not now
  choices () {
    const me = this.drive.identity.userId
    return this._candidates().map((e) => {
      const held = this._heldNow(e.docId)
      const v = this.files._current(e.docId)
      const d = this.drive.describe(e.docId)
      const others = (d.members || []).filter((m) => m.userId !== me && !m.pending)
      const how = held ? 'held' : others.length && d.sync.pending ? 'unsent' : v.by !== me && others.length ? 'other' : 'only'
      return { docId: e.docId, title: d.title, bytes: v.size, how, at: held?.name || null, by: v.by === me ? null : v.byName || null, with: listed(others.slice(0, 3).map((m) => m.name)), lastOpenedAt: e.lastOpenedAt || null }
    }).sort((a, b) => b.bytes - a.bytes)
  }

  // Removes ones chosen: held elsewhere, moved off; somebody else's, the
  // copy here goes; the only copy, the file is deleted. Resolves to the
  // bytes freed.
  async remove (docIds) {
    const before = this.used()
    await this.look()
    const now = new Map(this.choices().map((c) => [c.docId, c]))
    for (const id of docIds) {
      const c = now.get(id)
      if (!c || c.how === 'unsent') continue
      if (c.how === 'held') await this.moveOff(id)
      else if (c.how === 'other') { if (this.drive.openFolders.letGo(id)) this.files.removeCopy(id) } else { this.files.removeCopy(id); await this.drive.remove(id) }
    }
    this._docsAt = 0
    await this.tidy()
    return Math.max(0, before - this.used())
  }
}
