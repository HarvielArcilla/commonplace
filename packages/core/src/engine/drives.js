// Keeping whole drives in step without going file by file. Mixed into
// SyncEngine.
//
// Two computers meet once per space (a shared folder, My Drive): one hello,
// one proof of who they are. Files in it have no hello of their own; what a
// peer may do with one follows from the space's link (fileLinks). Then:
//
//   SUM    256 short hashes, one per bucket of files (by the first byte of
//          their id), each over the state of every file in it. Equal: done,
//          however many files there are.
//   LIST   for the buckets that differ, each file's state hash. Sent by the
//          computer with the higher key; the other one starts what follows.
//   STATE  for each file that differs: what I have of it (a state vector).
//          The answer is what's missing, and theirs.
//
// So the work follows what changed, not how much there is. Files are asked
// about a few at a time, those open in a window first.
//
// Contents aren't kept in memory either: a file in a space is read from disk
// when something needs it and let go of when nothing has for a while. What a
// closed file's state hash is stays in its card (card.json), with whatever
// the Drive wants to show of it without opening it.

import crypto from 'node:crypto'
import * as Y from 'yjs'
import * as awarenessProtocol from 'y-protocols/awareness'
import { MSG } from '../protocol.js'
import { seal, epochKeys } from '../crypto.js'
import { canEdit } from '../members.js'
import { fileSecret } from '../spaces.js'

const HASH = 8 // bytes of a state hash
const ASKS_AT_ONCE = 32
const IDLE_MS = 60e3
const KEEP_LOADED = 400 // files kept in memory while they're idle, at most

const hash = (...parts) => { const h = crypto.createHash('sha256'); for (const p of parts) h.update(p); return h.digest().subarray(0, HASH) }

// A file's keys, one per epoch its space has, made when they're needed.
export class FileKeys {
  constructor (engine, spaceId, fileId) {
    this.spaceKeys = () => engine.docs.get(spaceId)?.epochs || new Map()
    this.fileId = fileId
    this.made = new Map() // epoch -> { from, keys }
  }

  has (epoch) { return this.spaceKeys().has(epoch) }
  keys () { return this.spaceKeys().keys() }
  get (epoch) {
    const from = this.spaceKeys().get(epoch)?.secret
    if (!from) return undefined
    const had = this.made.get(epoch)
    // (An epoch's key can change: two changes at once, sorted out.)
    if (had?.from === from) return had.keys
    const secret = fileSecret(from, this.fileId)
    const keys = { secret, ...epochKeys(secret) }
    this.made.set(epoch, { from, keys })
    return keys
  }
}

export class Drives {
  _initDrives () {
    this.inSpace = new Map() // space -> Set(file)
    this.loaded = new Set() // files in memory
    this._asks = new Set() // files to ask the others about
    this.isOpen = () => false // set by the Drive: a file's open in a window
    this.mayUnload = () => true // set by the Drive: nothing needs it kept
    this._idleTimer = setInterval(() => this.unloadIdle(), IDLE_MS / 2)
    this._idleTimer.unref?.()
  }

  _setSpace (doc, spaceId) {
    this.inSpace.get(doc.space)?.delete(doc.docId)
    doc.space = spaceId
    if (!spaceId) return
    if (!this.inSpace.has(spaceId)) this.inSpace.set(spaceId, new Set())
    this.inSpace.get(spaceId).add(doc.docId)
  }

  filesIn (spaceId) {
    return [...(this.inSpace.get(spaceId) || [])].map((id) => this.docs.get(id)).filter(Boolean)
  }

  // ---- contents in memory ---------------------------------------------------------

  _load (doc) {
    const { docId } = doc
    const ydoc = new Y.Doc({ gc: true })
    const awareness = new awarenessProtocol.Awareness(ydoc)
    awareness.setLocalState(null) // the engine itself is not a cursor
    Object.assign(doc, { _ydoc: ydoc, _awareness: awareness, usedAt: Date.now() })
    if (doc.space) this.loaded.add(doc)
    this.store.load(docId, ydoc)
    ydoc.on('update', (update, origin) => {
      // (Changed through a copy that was let go of: it goes into the one
      // that's here now.)
      if (doc._ydoc !== ydoc) { if (this.docs.get(docId) === doc) Y.applyUpdate(doc.ydoc, update, origin); return }
      this._onUpdate(doc, update, origin)
    })
    awareness.on('update', (change, origin) => { if (doc._awareness === awareness) this._onAwareness(doc, change, origin) })
    if (this.docs.get(docId) === doc) this.emit('loaded', docId)
  }

  // Lets go of a file's contents. Its card says what it was.
  unload (docId) {
    const doc = this.docs.get(docId)
    if (!doc?._ydoc || !doc.space) return false
    this.writeCard(doc)
    this.loaded.delete(doc)
    const { _ydoc: ydoc, _awareness: awareness } = doc
    doc._ydoc = doc._awareness = null
    awareness.destroy()
    this.emit('unloaded', docId, ydoc)
    return true
  }

  // While many files arrive. (Not for each: all that are here are looked
  // through, and most have only just come.)
  _unloadSome () {
    if (this.loaded.size <= KEEP_LOADED * 2 || Date.now() - (this._unloadedAt || 0) < 250) return
    this._unloadedAt = Date.now()
    this.unloadIdle()
  }

  // Those not used for a while, and more, the longest unused first, down to
  // what's kept.
  unloadIdle () {
    const idle = [...this.loaded].filter((d) => this._idle(d)).sort((a, b) => a.usedAt - b.usedAt)
    const old = Date.now() - IDLE_MS
    let extra = this.loaded.size - KEEP_LOADED
    for (const doc of idle) if (doc.usedAt < old || extra > 0) { this.unload(doc.docId); extra-- }
  }

  _idle (doc) {
    return !doc._baseTimer && !this.isOpen(doc.docId) && doc._awareness.getStates().size === 0 && this.mayUnload(doc.docId)
  }

  // A hash of everything in a file: what was written and what was deleted.
  // (Another one while there's something in it I couldn't pass on, so that
  // an editor sends me it signed; signed.js.)
  digest (doc) {
    if (doc._digest) return doc._digest
    const card = doc._ydoc ? null : this.card(doc)
    if (card?.digest && card.editor === canEdit(doc.myAccess?.role)) return (doc._digest = Buffer.from(card.digest, 'base64'))
    return (doc._digest = hash(Y.encodeSnapshot(Y.snapshot(doc.ydoc)), ...(this._unproven(doc) ? ['unproven'] : [])))
  }

  // What's known of a closed file ({ digest, editor: whether I could edit it then, stamp, ...what the Drive put
  // there }), or null if its contents on disk have changed since.
  card (doc) {
    if (doc._card === undefined) {
      const card = this.store.readJSON(doc.docId, 'card')
      doc._card = card && card.stamp === this.store.stampOf(doc.docId) ? card : null
    }
    return doc._card
  }

  writeCard (doc) {
    if (doc._card && !doc._changed) return
    doc._card = { ...this.describeCard?.(doc.docId), digest: this.digest(doc).toString('base64'), editor: canEdit(doc.myAccess?.role), stamp: this.store.stampOf(doc.docId) }
    doc._changed = false
    this.store.writeJSON(doc.docId, 'card', doc._card)
  }

  // ---- links to the people who have a file ---------------------------------------------

  // A peer's link to a file comes from their link to its space.
  fileLinks (doc) {
    const space = this.docs.get(doc.space)
    if (!space || (doc._linksAt === space.linksAt && doc._linksOf === space)) return doc._links
    doc._linksAt = space.linksAt
    doc._linksOf = space
    for (const conn of [...doc._links.keys()]) if (!space._links.has(conn)) { this._stopContent(doc, conn, doc._links.get(conn)); doc._links.delete(conn) }
    for (const [conn, from] of space._links) {
      if (!from.user) continue
      const link = doc._links.get(conn) || { awarenessIds: new Set(), contentEpoch: null, sv: null, away: false }
      for (const k of ['user', 'signedBy', 'app', 'incompatible', 'device', 'enc', 'invite', 'epochs']) link[k] = from[k]
      doc._links.set(conn, link)
      this._checkAccess(doc, link)
      if (doc.active && !link.away && from.contentEpoch != null && this._mayExchange(doc, link)) {
        link.contentEpoch = doc.contentEpoch
        if (link.missed) { link.missed = false; this._ask(doc, conn) }
      } else this._stopContent(doc, conn, link)
    }
    return doc._links
  }

  // Whether anyone is exchanging a space with me now.
  _metIn (spaceId) {
    for (const link of this.docs.get(spaceId)?._links.values() || []) if (link.contentEpoch != null) return true
    return false
  }

  _linksChanged (space) { space.linksAt = (space.linksAt || 0) + 1 }

  // ---- comparing ---------------------------------------------------------------------------

  _sums (space) {
    const buckets = Array.from({ length: 256 }, () => [])
    for (const doc of this.filesIn(space.docId)) if (doc.active) buckets[parseInt(doc.docId.slice(0, 2), 16)].push(doc)
    const out = Buffer.alloc(256 * HASH)
    buckets.forEach((docs, i) => {
      if (docs.length) hash(...docs.sort((a, b) => (a.docId < b.docId ? -1 : 1)).flatMap((d) => [d.docId, this.digest(d)])).copy(out, i * HASH)
    })
    return { out, buckets }
  }

  _sendIn (doc, conn, type, body) {
    const epoch = doc.contentEpoch
    if (epoch != null) conn.send(type, doc.docId, epoch, seal(doc.keyFor(epoch), body))
  }

  // A peer and I start exchanging a space: what else goes with it.
  _startSpace (space, conn) {
    this._linksChanged(space)
    for (const doc of this.filesIn(space.docId)) {
      if (!doc.active) { this._sendIn(doc, conn, MSG.LEAVE, Buffer.alloc(0)); continue }
      if (this.chunks.pending(doc.docId)) this.chunks.pump(doc.docId)
      if (doc._awareness?.getStates().size) this._sendPresence(doc, conn)
      if (this.isOpen(doc.docId)) this._sendState(doc, conn, true)
    }
    if (this.inSpace.get(space.docId)?.size) this._sendIn(space, conn, MSG.SUM, this._sums(space).out)
  }

  _onSum (space, conn, theirs) {
    if (theirs.length !== 256 * HASH) return
    const { out, buckets } = this._sums(space)
    const differ = []
    const link = space._links.get(conn)
    buckets.forEach((docs, i) => {
      if (!theirs.subarray(i * HASH, (i + 1) * HASH).equals(out.subarray(i * HASH, (i + 1) * HASH))) { differ.push(i); return }
      for (const doc of docs) this._same(doc, link)
    })
    if (canEdit(link.role)) Object.assign(space.state, { matchedAt: Date.now(), matchedWith: link.user.userId === this.identity.userId ? null : link.user.name })
    if (!differ.length) return
    // The computer with the lower key asks; it needs the other's list.
    if (this._asksFirst(conn)) { if (!link.asked) { link.asked = true; this._sendIn(space, conn, MSG.SUM, out) } return }
    const list = differ.flatMap((i) => buckets[i].flatMap((d) => [Buffer.from(d.docId, 'hex'), this.digest(d)]))
    this._sendIn(space, conn, MSG.LIST, Buffer.concat(list))
  }

  _asksFirst (conn) { return String(conn.localId) < String(conn.remoteId) }

  _onList (space, conn, list) {
    for (let at = 0; at + 16 + HASH <= list.length; at += 16 + HASH) {
      const doc = this.docs.get(list.subarray(at, at + 16).toString('hex'))
      if (!doc || doc.space !== space.docId || !doc.active) continue
      if (list.subarray(at + 16, at + 16 + HASH).equals(this.digest(doc))) this._same(doc, space._links.get(conn))
      else this._ask(doc, conn)
    }
  }

  // They have exactly what I have of this file.
  _same (doc, link) {
    if (!link || !(doc.state.unsent || doc.state.unbased)) return
    const mine = this.fileLinks(doc)
    const l = [...mine.values()].find((x) => x.user === link.user)
    if (l && canEdit(l.role)) this._markAcked(doc, Y.encodeStateVector(doc.ydoc), l.user, l)
    else if (doc.state.unbased) this._saveBase(doc)
  }

  // ---- one file ------------------------------------------------------------------------------

  // Asks about a file, when its turn comes: one connection, or everyone.
  _ask (doc, conn = null) {
    doc.askOf = conn && doc.askOf !== null && !(this._asks.has(doc) && doc.askOf === null) ? new Set([...(this._asks.has(doc) ? doc.askOf || [] : []), conn]) : null
    this._asks.add(doc)
    if (!this._asking) this._asking = setImmediate(() => this._askSome())
  }

  _askSome () {
    this._asking = null
    const next = [...this._asks]
    const first = next.filter((d) => this.isOpen(d.docId))
    for (const doc of [...first, ...next.filter((d) => !first.includes(d)).slice(0, ASKS_AT_ONCE)]) {
      this._asks.delete(doc)
      const only = doc.askOf
      doc.askOf = undefined
      if (this.docs.get(doc.docId) !== doc || !doc.active || !doc.space) continue
      for (const [conn] of this.fileLinks(doc)) if (!only || only.has(conn)) this._sendState(doc, conn, true)
    }
    this._unloadSome()
    if (this._asks.size) this._asking = setImmediate(() => this._askSome())
  }

  // ask: send me yours too. One that can't be sent or answered yet is made
  // up for as soon as it can (missed; fileLinks).
  _sendState (doc, conn, ask) {
    const link = this.fileLinks(doc).get(conn)
    if (!link) return
    // (They stopped syncing it for a while; by now they may be back.)
    if (link.contentEpoch == null && !(link.away && this._mayExchange(doc, link))) { link.missed = true; return }
    this._sendIn(doc, conn, MSG.STATE, Buffer.concat([Buffer.from([ask ? 1 : 0]), this._stateVector(doc)]))
  }

  _onState (doc, conn, plain) {
    if (plain.length < 2) return
    const link = this.fileLinks(doc).get(conn)
    if (!link) return
    if (link.away) { link.away = false; doc._linksAt = null; this.fileLinks(doc) }
    if (link.contentEpoch == null) { link.missed = true; return } // (asked again once they may)
    const sv = plain.subarray(1)
    link.sv = sv
    link.lastSV = Y.decodeStateVector(sv)
    if (plain[0]) this._sendState(doc, conn, false)
    this._sendMissing(doc, conn, link)
    this._unloadSome()
  }

  _onAway (doc, conn) {
    const link = this.fileLinks(doc).get(conn)
    if (!link) return
    link.away = true
    this._stopContent(doc, conn, link)
    this._scheduleStatus(doc)
  }

  _stopDrives () {
    clearInterval(this._idleTimer)
    clearImmediate(this._asking)
    for (const doc of this.loaded) { try { this.writeCard(doc) } catch {} }
  }
}
