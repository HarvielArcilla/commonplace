// The sync engine: keeps every document in a Yjs CRDT, persists every change
// locally, and exchanges encrypted updates with whichever peers are reachable.
//
// It has no idea how peers are found. Transports (swarm.js, lan.js,
// relay-client.js) hand it connected byte streams via addConnection().
//
// Consistency comes from the CRDT, not from an owner: any two copies that have
// seen the same updates are identical, whatever order the updates arrived in.
// Authority over *who* may take part comes from the owner-signed membership
// log (members.js): every peer checks each connection's signed identity
// against it, accepts edits only from editors, and sends nothing new to
// people who were removed.
//
// This file is the core of it: documents, connections, hellos and content.
// Membership, my computers, and the outbox for answers and comments are
// parts in engine/.

import { $t } from '@commonplace/words'
import { EventEmitter } from 'node:events'
import path from 'node:path'
import * as Y from 'yjs'
import * as awarenessProtocol from 'y-protocols/awareness'
import { deriveDocKeys, epochKeys, seal, open } from './crypto.js'
import { MSG, encodeFrame, frameReader, encodeHello, decodeHello, helloProof, compatible } from './protocol.js'
import { verifySignature } from './identity.js'
import { Membership, canEdit, canComment } from './members.js'
import { RESPONSES } from './respond.js'
import { mayApply, usesOutbox } from './gate.js'
import { isChatDoc } from './chat.js'
import { directory, signatureDevice } from './devices.js'
import { ChunkExchange, BlobStore } from './chunks.js'
import { stateVectorMap, hasOpsBeyond, sameState } from './conflicts.js'
import { mixParts } from './parts.js'
import { Access } from './engine/access.js'
import { Computers } from './engine/computers.js'
import { Outbox } from './engine/outbox.js'
import { SpaceFiles, FileAuthority } from './engine/spaces.js'
import { Drives, FileKeys } from './engine/drives.js'
import { Signed } from './engine/signed.js'
import { Finding } from './engine/finding.js'
import { Spaces } from './spaces.js'
import { META } from './container.js'
import { isHex64 } from './ids.js'

const EARLY = { files: 64, each: 8, bytes: 4096 } // asks for pieces of files not known here yet, kept for each connection
const MAX_SIGNAL = 64 * 1024 // a call message (an offer with its network addresses fits easily)
const EMPTY_UPDATE_BYTES = 2
const MAX_PRESENCE = 1024 * 1024 // cursors, selections and who's here

// Someone's presence as it's shown to others: a name is words, and a color
// is a color (it goes into styles).
function presence (state) {
  if (!state || typeof state !== 'object') return null
  const { user, ...rest } = state
  return user && typeof user === 'object' ? { ...rest, user: sanitizeUser(user) } : rest
}

class Connection {
  constructor (engine, stream, { remoteId, localId }) {
    this.engine = engine
    this.stream = stream
    this.remoteId = remoteId || null // the peer's Noise public key (hex)
    this.localId = localId || null // ours on this connection
    this.closed = false
    this.ackTimers = new Map()
    this.early = new Map() // docId -> [[epoch, payload]] (keepEarly)
    this.reader = frameReader((type, docId, epoch, payload) => engine._onFrame(this, type, docId, epoch, payload))
    stream.on('data', (chunk) => {
      try {
        this.reader.push(chunk)
      } catch {
        this.destroy() // malformed stream; drop the peer
      }
    })
    stream.on('error', () => {})
    stream.on('close', () => this._onClose())
  }

  send (type, docId, epoch, payload) {
    if (this.closed) return
    this.stream.write(encodeFrame(type, docId, epoch, payload))
  }

  destroy () {
    this.stream.destroy()
  }

  // They asked for pieces of a file that I don't know of, or don't exchange
  // with them, yet: answered once I do. (Dropped, they'd wait for nothing.)
  keepEarly (docId, epoch, payload) {
    const some = this.early.get(docId) || []
    if (payload.length > EARLY.bytes || some.length >= EARLY.each || (!some.length && this.early.size >= EARLY.files)) return
    this.early.set(docId, [...some, [epoch, Buffer.from(payload)]])
  }

  takeEarly (docId) {
    const some = this.early.get(docId) || []
    this.early.delete(docId)
    return some
  }

  _onClose () {
    if (this.closed) return
    this.closed = true
    for (const t of this.ackTimers.values()) clearTimeout(t)
    this.engine._onConnectionClosed(this)
  }
}

// A document: a space (with its own log and keys), or a file in a space
// (space set: no log or secret of its own; its keys come from the space's).
class DocHandle {
  constructor (engine, secret, { space = null, fileId = null } = {}) {
    this.engine = engine
    this.space = space
    if (space) {
      this.secret = null
      this.docId = fileId
      this.epochs = new FileKeys(engine, space, fileId)
    } else {
      this.secret = Buffer.from(secret)
      this.docId = deriveDocKeys(this.secret).docId
      this.epochs = new Map([[0, { secret: this.secret, ...epochKeys(this.secret) }]])
    }
    this._ydoc = null // the contents, once something needs them (engine/drives.js)
    this._awareness = null
    this.members = space ? new FileAuthority(engine, space, fileId) : new Membership(this.docId)
    this.invite = null // the signed invite I joined with, if any
    this.requests = new Map() // userId -> people asking the owner to let them in
    this.declined = new Set() // userIds whose request the owner turned down
    this.active = true // false = not syncing right now (per-file setting)
    // Connection -> { user, role, pending, gated, epochs: Set, contentEpoch, awarenessIds, sv }
    this._links = new Map()
    this.state = { clientIds: [], acked: {}, lastSyncedAt: null, lastSyncedWith: null }
    this._statusTimer = null
  }

  get ydoc () {
    if (!this._ydoc) this.engine._load(this)
    this.usedAt = Date.now()
    return this._ydoc
  }

  get awareness () { return this.ydoc && this._awareness }
  get links () { return this.space ? this.engine.fileLinks(this) : this._links }
  get meta () { return this.ydoc.getMap(META) }

  // The current epoch: the membership log's, or for a document without
  // one (the Drive index) the newest key held (see setPrivateKey).
  get logEpoch () {
    return this.members.exists ? this.members.epoch : Math.max(...this.epochs.keys())
  }

  // The newest epoch I hold a key for (that the membership log has reached).
  get myEpoch () {
    let best = 0
    for (const e of this.epochs.keys()) if (e <= this.logEpoch && e > best) best = e
    return best
  }

  // Content flows only on the current epoch, and only if I still have access.
  get contentEpoch () {
    const access = this.myAccess
    if (!access || access.gated) return null
    return this.myEpoch === this.logEpoch ? this.myEpoch : null
  }

  get myAccess () {
    return this.engine._accessOf(this, this.engine.identity.userId, this.invite)
  }

  // (People with a file in a space meet on the space's.)
  get topics () {
    return this.space ? [] : this.engine._topicsOf(this)
  }

  keyFor (epoch) {
    return this.epochs.get(epoch)?.encKey || null
  }
}

export class SyncEngine extends EventEmitter {
  // device: { id, name } for this computer, so my other computers can tell
  // which of them they're talking to.
  // blobs: where uploaded files' chunks are kept (a BlobStore), if any.
  // appVersion: this app's version, told to peers so people can see who
  // needs to update.
  constructor ({ identity, store, device = null, blobs = null, appVersion = null }) {
    super()
    this.identity = identity
    this.appVersion = appVersion
    this.store = store
    this.device = device
    this.docs = new Map()
    this.connections = new Set()
    this._late = new Set() // files whose state is yet to be written down
    this._initDrives()
    // Set by the Drive from this computer's policy: people to ignore, and
    // how many answers to a form to take from one person.
    // Someone's list of computers changed (see devices.js).
    this._onDirectory = (userId) => this._directoryChanged(userId)
    directory.on('change', this._onDirectory)
    this.isBlocked = () => false
    this.answerLimit = () => Infinity
    // Set by the Drive: a file's path in its space (for rules by path).
    this.pathOf = () => null
    // Access and keys across nested spaces, from the logs of the spaces I have.
    this.spaces = new Spaces({ log: (id) => { const d = this.docs.get(id); return d && !d.space ? d.members : null } })
    this._endsTimer = setInterval(() => { try { this.checkEnds() } catch {} }, 15e3)
    this._endsTimer.unref?.()
    this.chunks = new ChunkExchange({
      blobs: blobs || new BlobStore(path.join(store.dir, '..', 'blobs')),
      types: MSG,
      send: (conn, type, docId, plain) => {
        const doc = this.docs.get(docId)
        if (conn.chunkSend) return conn.chunkSend(type, docId, plain) // a relay
        if (doc?.contentEpoch != null) conn.send(type, docId, doc.contentEpoch, seal(doc.keyFor(doc.contentEpoch), plain))
      },
      links: (docId) => {
        const doc = this.docs.get(docId)
        if (!doc) return []
        const peers = [...doc.links].filter(([, l]) => l.contentEpoch === doc.contentEpoch && l.contentEpoch != null).map(([c]) => c)
        return [...peers, ...(this.chunkSources?.(docId) || [])]
      },
      // Set by the Drive: whether a chunk belongs to a file.
      allow: (docId, hash) => this.allowChunk?.(docId, hash) || false
    })
  }

  // Opens (or creates) a document from its root secret, loads it from disk and
  // starts syncing it with every connected peer that also has it.
  openDoc (secret, { invite = null, active = true } = {}) {
    const { docId } = deriveDocKeys(Buffer.from(secret))
    if (this.docs.has(docId)) return this.docs.get(docId)
    return this._open(new DocHandle(this, secret), { invite, active })
  }

  // Opens a file in a space (the space should be open too: the file's keys
  // and who may have it come from it).
  openSpaceFile (spaceId, fileId, { active = true } = {}) {
    if (this.docs.has(fileId)) return this.docs.get(fileId)
    return this._open(new DocHandle(this, null, { space: spaceId, fileId }), { active })
  }

  _open (doc, { invite = null, active = true }) {
    const docId = doc.docId
    doc.invite = invite
    doc.active = active
    this.docs.set(docId, doc)
    if (doc.space) this._setSpace(doc, doc.space)
    else this._load(doc)
    doc.state = { ...doc.state, ...(this.store.readState(docId) || {}) }
    if (doc.space) this._deriveFileKeys(doc)
    else {
      const savedKeys = this.store.readJSON(docId, 'keys') || {}
      for (const [epoch, b64] of Object.entries(savedKeys)) this._addEpoch(doc, Number(epoch), Buffer.from(b64, 'base64'), { save: false })
      const savedLog = this.store.readJSON(docId, 'members')
      if (savedLog && !doc.members.merge(savedLog)) doc.pendingMembers = savedLog
      for (const userId of this.store.readJSON(docId, 'declined') || []) doc.declined.add(userId)
      this._collectGrants(doc)
      this._spaceChanged(doc) // files of it opened before it
    }

    // A peer already connected may remember this file from before I closed
    // it (a copy deleted and opened again): ask them to start over.
    if (doc.active) this._greetAll(doc, { again: true })
    return doc
  }

  // Meets everyone connected about this document: a hello, or for a file in
  // a space, a question to those who have met there. (Whoever comes later
  // compares the whole space; _startSpace.)
  _greetAll (doc, opts) {
    if (doc.space) { if (this._metIn(doc.space)) this._ask(doc) } else for (const conn of this.connections) this._sendHellos(doc, conn, opts)
  }

  _onUpdate (doc, update, origin) {
    const { docId } = doc
    const fromPeer = origin instanceof Connection
    if (origin !== 'disk') {
      this.store.append(docId, update)
      doc._digest = null
      doc._changed = true
      doc.state.unbased = true
      if (!fromPeer) doc.state.unsent = true
      // (On the disk before anything else, unless it says so already.)
      if (!doc._onDisk?.unbased || (doc.state.unsent && !doc._onDisk.unsent)) this._writeState(doc)
    }
    // My edits, and what others sent me: as they are to those who can edit,
    // signed to the rest. (A reader passes on what's signed; signed.js.)
    if (canEdit(doc.myAccess?.role)) { this._broadcast(doc, MSG.UPDATE, update, origin, (link) => canEdit(link.role)); this._signSoon(doc, update) }
    this.emit('update', docId, update, origin)
    this._scheduleStatus(doc)
  }

  // What this computer knows of who has what. That there's something nobody
  // else has yet is written at once; that somebody now has it can wait, and
  // is written once for all that came meanwhile. If the power goes in
  // between, the file is thought less far along than it is, never further
  // (proofs/Later.lean).
  _writeState (doc) {
    this._late.delete(doc)
    doc._onDisk = { unsent: Boolean(doc.state.unsent), unbased: Boolean(doc.state.unbased) }
    this.store.writeState(doc.docId, doc.state)
  }

  _writeStateLater (doc) {
    this._late.add(doc)
    this._lateTimer ||= setTimeout(() => {
      this._lateTimer = null
      // (One whose base is about to be saved is written with that.)
      for (const d of this._late) if (this.docs.get(d.docId) !== d) this._late.delete(d); else if (!d._baseTimer) this._writeState(d)
    }, 1000)
  }

  _onAwareness (doc, { added, updated, removed }, origin) {
    const changed = added.concat(updated, removed)
    if (origin instanceof Connection) {
      const link = doc.links.get(origin)
      if (link) {
        for (const id of added.concat(updated)) link.awarenessIds.add(id)
        for (const id of removed) link.awarenessIds.delete(id)
      }
    }
    const msg = awarenessProtocol.encodeAwarenessUpdate(doc._awareness, changed)
    this._broadcast(doc, MSG.AWARENESS, msg, origin)
    this.emit('awareness', doc.docId, msg, origin)
    this._scheduleStatus(doc)
  }

  // The last state I had in common with another computer (for conflicts).
  _baseOf (doc) {
    if (doc.base === undefined) doc.base = this.store.readBinary?.(doc.docId, 'base') || null
    return doc.base
  }

  getDoc (docId) {
    return this.docs.get(docId) || null
  }

  closeDoc (docId, { deleteLocalData = false } = {}) {
    const doc = this.docs.get(docId)
    if (!doc) return
    this.docs.delete(docId)
    clearTimeout(doc._baseTimer)
    if (this._late.has(doc) && !deleteLocalData) this._writeState(doc)
    this._late.delete(doc)
    if (doc._ydoc && doc.space && !deleteLocalData) this.writeCard(doc)
    this.loaded.delete(doc)
    this._setSpace(doc, null)
    if (doc._ydoc) {
      doc._awareness.destroy()
      doc._ydoc.destroy()
    }
    if (deleteLocalData) this.store.remove(docId)
  }

  // Whether to take this update from someone with this role (see gate.js).
  accepts (doc, role, userId, update) {
    return mayApply(doc.ydoc, { role, userId, update, answerAllowed: () => this.answerAllowed(doc, userId) })
  }

  // Whether to take another answer from this person (this computer's limit).
  answerAllowed (doc, userId) {
    const limit = this.answerLimit()
    if (!Number.isFinite(limit)) return true
    let n = 0
    for (const key of doc.ydoc.getMap(RESPONSES).keys()) if (key.startsWith(`${userId}.`) && ++n >= limit) return false
    return true
  }

  // Stops or restarts exchanging content with someone just blocked or
  // unblocked (isBlocked already says which), on every file.
  recheckUser (userId) {
    for (const doc of this.docs.values()) {
      if (doc.space) continue
      for (const [conn, link] of doc.links) {
        if (link.user?.userId !== userId) continue
        if (this._mayExchange(doc, link)) {
          this._startContent(doc, conn, link)
          this._sendHello(doc, conn, doc.contentEpoch, { again: true }) // what they sent while ignored
        } else { this._stopContent(doc, conn, link); this._linksChanged(doc) }
      }
    }
  }

  // Turns syncing for one document on or off without closing it.
  setActive (docId, active) {
    const doc = this.docs.get(docId)
    if (!doc || doc.active === active) return
    doc.active = active
    if (active) {
      doc._linksAt = null
      this._greetAll(doc)
    } else if (doc.space) {
      for (const [conn, link] of doc._links) { this._sendIn(doc, conn, MSG.LEAVE, Buffer.alloc(0)); this._stopContent(doc, conn, link) }
    } else {
      // Tell peers, so they stop counting me as connected to this file.
      for (const [conn, link] of doc.links) {
        for (const epoch of link.epochs) if (doc.keyFor(epoch)) conn.send(MSG.LEAVE, doc.docId, epoch, seal(doc.keyFor(epoch), Buffer.alloc(0)))
        this._dropLink(doc, conn, link)
      }
      doc.links.clear()
    }
    this._scheduleStatus(doc)
  }

  // Records that a local editor (identified by its Yjs clientID) writes to
  // this doc, so we can tell the user which of their edits no peer has yet.
  registerLocalClient (docId, clientId) {
    const doc = this.docs.get(docId)
    if (!doc || doc.state.clientIds.includes(clientId)) return
    doc.state.clientIds.push(clientId)
    this._writeState(doc)
  }

  applyLocalUpdate (docId, update, origin = 'local') {
    const doc = this.docs.get(docId)
    if (!doc) return
    // As a commenter, only changes to the comments go in, and they go to
    // everyone who can edit (like a respondent's answers).
    if (canComment(doc.myAccess?.role)) {
      if (!this.accepts(doc, doc.myAccess.role, this.identity.userId, update)) return
      Y.applyUpdate(doc.ydoc, update, origin)
      this._sendOwn(doc, update, { merge: true })
      return
    }
    Y.applyUpdate(doc.ydoc, update, origin)
  }

  // Calls: a small message to everyone in this file who's here now (to:
  // null), or to one of their computers (to: { userId, deviceId }), sealed
  // like everything else. Only people with access get it; it isn't kept.
  signal (docId, data, to = null) {
    const doc = this.docs.get(docId)
    if (!doc || doc.contentEpoch == null || !doc.myAccess?.role) return 0
    const body = Buffer.from(JSON.stringify({ to: to ? { u: to.userId, d: to.deviceId } : null, data }))
    if (body.length > MAX_SIGNAL) throw new Error($t('That call message is too large.'))
    const sealed = seal(doc.keyFor(doc.contentEpoch), body)
    let sent = 0
    for (const [conn, link] of doc.links) {
      if (link.contentEpoch !== doc.contentEpoch || !link.role || !link.user) continue
      if (to && (link.user.userId !== to.userId || (to.deviceId && link.device?.id !== to.deviceId))) continue
      conn.send(MSG.SIGNAL, doc.docId, doc.contentEpoch, sealed)
      sent++
    }
    return sent
  }

  // Bytes to my own other computers that are in this file now, or one of
  // them: how many it went to. They get 'mine'.
  toMine (docId, bytes, deviceId = null) {
    const doc = this.docs.get(docId)
    if (!doc || doc.contentEpoch == null || !doc.myAccess?.role) return 0
    const to = [...doc.links].filter(([, l]) => l.contentEpoch === doc.contentEpoch && l.role && l.user?.userId === this.identity.userId && (!deviceId || l.device?.id === deviceId))
    if (!to.length) return 0
    const sealed = seal(doc.keyFor(doc.contentEpoch), bytes)
    for (const [conn] of to) conn.send(MSG.MINE, doc.docId, doc.contentEpoch, sealed)
    return to.length
  }

  applyLocalAwareness (docId, update, origin = 'local') {
    const doc = this.docs.get(docId)
    if (doc) awarenessProtocol.applyAwarenessUpdate(doc.awareness, update, origin)
  }

  topicsFor (docId) {
    return this.docs.get(docId)?.topics || []
  }

  // ---- status -------------------------------------------------------------------

  status (docId) {
    const doc = this.docs.get(docId)
    if (!doc) return null
    let pending = 0
    if (doc.state.unsent && doc.state.clientIds.length && canEdit(doc.myAccess?.role)) {
      const local = Y.decodeStateVector(Y.encodeStateVector(doc.ydoc))
      for (const id of doc.state.clientIds) pending += Math.max(0, (local.get(id) || 0) - (doc.state.acked[id] || 0))
    }
    const peers = new Map()
    const devices = new Map() // my own other computers
    for (const [conn, link] of doc.links) {
      if (link.contentEpoch == null) continue
      if (link.user.userId === this.identity.userId) devices.set(link.device?.id || conn.remoteId, { id: link.device?.id || null, name: link.device?.name || $t('Another computer') })
      else peers.set(link.user.userId, { ...link.user, role: link.role, pending: link.pending, app: link.app })
    }
    // People we can't sync with until one of us updates commonplace.
    const outdated = new Map()
    for (const link of doc.links.values()) {
      if (link.user && link.incompatible && link.user.userId !== this.identity.userId) outdated.set(link.user.userId, { userId: link.user.userId, name: link.user.name, app: link.app, side: link.incompatible })
    }
    // People with the document open right now (their editor publishes presence).
    const here = new Map()
    for (const [clientId, s] of doc._awareness?.getStates() || []) {
      if (clientId === doc._ydoc.clientID || !s?.user?.userId || s.user.userId === this.identity.userId) continue
      here.set(s.user.userId, { userId: s.user.userId, name: s.user.name, color: s.user.color })
    }
    // (A file in a space that matched as a whole is as fresh as that.)
    const space = doc.space && !doc.state.unsent ? this.docs.get(doc.space)?.state : null
    const whole = (space?.matchedAt || 0) > (doc.state.lastSyncedAt || 0)
    return {
      docId,
      active: doc.active,
      peers: [...peers.values()],
      devices: [...devices.values()],
      here: [...here.values()],
      outdated: [...outdated.values()],
      needsNewer: doc.members.needsNewer,
      lastSyncedAt: whole ? space.matchedAt : doc.state.lastSyncedAt,
      lastSyncedWith: whole ? space.matchedWith : doc.state.lastSyncedWith,
      lastSyncedDevice: doc.state.lastSyncedDevice || null,
      pending,
      requests: this.requests(docId).length
    }
  }

  // Called by a transport for every new connected peer.
  addConnection (stream, { remoteId = null, localId = null } = {}) {
    const conn = new Connection(this, stream, { remoteId, localId })
    this.connections.add(conn)
    for (const doc of this.docs.values()) if (doc.active && !doc.space) this._sendHellos(doc, conn)
    return conn
  }

  destroy () {
    directory.off('change', this._onDirectory)
    clearInterval(this._endsTimer)
    this.chunks.destroy()
    this._stopDrives()
    for (const conn of this.connections) conn.destroy()
    for (const docId of [...this.docs.keys()]) this.closeDoc(docId)
    clearTimeout(this._lateTimer)
  }

  // ---- internals ------------------------------------------------------------------

  _addEpoch (doc, epoch, secret, { save = true } = {}) {
    if (doc.epochs.has(epoch)) return false
    doc.epochs.set(epoch, { secret, ...epochKeys(secret) })
    if (save) {
      const out = {}
      for (const [e, k] of doc.epochs) if (e > 0) out[e] = k.secret.toString('base64')
      this.store.writeJSON(doc.docId, 'keys', out)
    }
    return true
  }

  _sendHellos (doc, conn, opts) {
    if (!doc.active || doc.space) return
    for (const epoch of doc.epochs.keys()) this._sendHello(doc, conn, epoch, opts)
  }

  // again: ask the peer to send what I'm missing, even though we're already
  // exchanging (after I ignored them for a while, say).
  _sendHello (doc, conn, epoch, { again = false } = {}) {
    const info = {
      ...(again ? { again: true } : {}),
      userId: this.identity.userId,
      name: this.identity.name,
      color: this.identity.color,
      enc: this.identity.encPublic,
      sig: this.identity.sign(helloProof(doc.docId, epoch, conn.localId, this.identity.encPublic)).toString('base64'),
      // My list of computers, once it matters (protection is on), and a
      // fingerprint of it so peers who know more can send it.
      ul: this.identity.isProtected ? directory.statements(this.identity.userId) : undefined,
      uld: directory.digest(this.identity.userId) || undefined,
      invite: doc.invite,
      head: doc.members.head,
      device: this.device,
      app: this.appVersion || undefined,
      digest: this.digest(doc).toString('base64')
    }
    conn.send(MSG.HELLO, doc.docId, epoch, seal(doc.keyFor(epoch), encodeHello(info, this._stateVector(doc))))
  }

  _broadcast (doc, type, payload, except, to = () => true) {
    const epoch = doc.contentEpoch
    if (epoch == null) return
    const sealed = seal(doc.keyFor(epoch), payload)
    for (const [conn, link] of doc.links) {
      if (conn !== except && link.contentEpoch === epoch && to(link)) conn.send(type, doc.docId, epoch, sealed)
    }
  }

  _onFrame (conn, type, docId, epoch, payload) {
    const doc = this.docs.get(docId)
    if (!doc && type === MSG.HELLO) this.emit('unknown', docId) // (someone has begun a conversation with me, perhaps)
    if (!doc && type === MSG.WANT) conn.keepEarly(docId, epoch, payload)
    if (!doc || !doc.active) return // a doc we don't have, or aren't syncing now
    const key = doc.keyFor(epoch)
    if (!key) return
    const plain = open(key, payload)
    if (!plain) return // wrong key or tampered; ignore

    if (type === MSG.HELLO) return doc.space ? undefined : this._onHello(doc, conn, epoch, plain)
    if (type === MSG.STATE) return doc.space && epoch === doc.contentEpoch ? this._onState(doc, conn, plain) : undefined
    if (type === MSG.LEAVE) {
      if (doc.space) return this._onAway(doc, conn)
      const left = doc.links.get(conn)
      if (left) { this._dropLink(doc, conn, left); doc.links.delete(conn); this._linksChanged(doc); this._scheduleStatus(doc) }
      return
    }
    if (type === MSG.MEMBERS) {
      let entries
      try { entries = JSON.parse(plain.toString('utf8')) } catch { return }
      this.mergeMembers(docId, entries)
      return
    }
    if (type === MSG.USERS) {
      let users
      try { users = JSON.parse(plain.toString('utf8')) } catch { return }
      for (const [userId, statements] of Object.entries(users || {}).slice(0, 64)) directory.merge(userId, statements)
      return
    }

    const link = doc.links.get(conn)
    if (!link || link.contentEpoch !== epoch) {
      if (type === MSG.WANT) conn.keepEarly(docId, epoch, payload)
      if (link && doc.space) link.missed = true // (asked for once we're exchanging it; fileLinks)
      return
    }
    if (type === MSG.SUM) return this._onSum(doc, conn, plain)
    if (type === MSG.LIST) return this._onList(doc, conn, plain)
    if (type === MSG.SIGNED) return this._onSigned(doc, conn, link, plain)
    if (type === MSG.WHOLE) return this._onWhole(doc, conn)
    if (type === MSG.MINE) {
      if (link.role && link.user?.userId === this.identity.userId && link.device?.id) this.emit('mine', docId, link.device.id, plain)
      return
    }
    if (type === MSG.SIGNAL) {
      if (!link.role || !link.user || !doc.myAccess?.role || plain.length > MAX_SIGNAL) return
      let msg
      try { msg = JSON.parse(plain.toString('utf8')) } catch { return }
      const to = msg?.to
      if (to && (to.u !== this.identity.userId || (to.d && to.d !== this.device?.id))) return
      this.emit('signal', docId, { userId: link.user.userId, name: link.user.name, color: link.user.color, deviceId: link.device?.id || null }, msg?.data ?? null)
      return
    }
    switch (type) {
      case MSG.UPDATE: {
        if (!canEdit(link.role)) {
          if (this.accepts(doc, link.role, link.user.userId, plain)) { try { Y.applyUpdate(doc.ydoc, plain, conn) } catch {} }
          return
        }
        const check = link.mergeCheck
        link.mergeCheck = null
        try { Y.applyUpdate(doc.ydoc, plain, conn) } catch { return }
        if (!check && link.lastSV && sameState(link.lastSV, Y.decodeStateVector(Y.encodeStateVector(doc.ydoc)))) this._saveBase(doc)
        if (check) this._diverged(doc, check, link.user, [plain])
        this._scheduleAck(conn, doc)
        break
      }
      case MSG.ACK:
        this._markAcked(doc, plain, link.user, link)
        break
      case MSG.AWARENESS:
        if (plain.length > MAX_PRESENCE) return
        try { awarenessProtocol.applyAwarenessUpdate(doc.awareness, awarenessProtocol.modifyAwarenessUpdate(plain, presence), conn) } catch {}
        break
      case MSG.WANT:
      case MSG.CHUNK:
      case MSG.NOCHUNK:
        this.chunks.onMessage(doc.docId, conn, type, plain)
        break
    }
  }

  _onHello (doc, conn, epoch, plain) {
    let hello
    try { hello = decodeHello(plain) } catch { return }
    const info = hello.info || {}
    // The peer proves who they are by signing this document, epoch and the
    // Noise key of this very connection.
    if (typeof info.userId !== 'string' || !isHex64(info.userId)) return
    if (Array.isArray(info.ul)) directory.merge(info.userId, info.ul)
    const sig = Buffer.from(String(info.sig || ''), 'base64')
    if (!conn.remoteId || !verifySignature(info.userId, helloProof(doc.docId, epoch, conn.remoteId, info.enc), sig, { fresh: true })) return
    // They know less about their own computers (or someone's) than I do.
    if (info.uld !== directory.digest(info.userId) && directory.statements(info.userId).length) this._sendUsers(doc, conn, epoch, [info.userId])

    let link = doc.links.get(conn)
    const isNew = !link
    // A peer can gain an epoch's key after we greeted them (a late joiner
    // handed the new key), so answer the first hello on each epoch.
    const newEpoch = !link?.epochs.has(epoch)
    if (!link) {
      link = { user: null, role: null, pending: false, gated: false, epochs: new Set(), contentEpoch: null, awarenessIds: new Set(), invite: null, sv: null }
      doc.links.set(conn, link)
    }
    link.user = sanitizeUser(info)
    link.signedBy = signatureDevice(sig) // their computer's key, once they're protected
    // Which version they run, and whether we can talk at all.
    link.app = typeof info.app === 'string' ? info.app.slice(0, 20) : null
    link.incompatible = compatible(info)
    link.device = info.device && typeof info.device === 'object'
      ? { id: String(info.device.id || '').slice(0, 32), name: String(info.device.name || $t('Another computer')).slice(0, 60) }
      : null
    link.enc = typeof info.enc === 'string' && isHex64(info.enc) ? info.enc : null
    link.invite = info.invite && typeof info.invite === 'object' ? info.invite : null
    link.epochs.add(epoch)
    this._linksChanged(doc)
    link.lastSV = stateVectorMap(hello.stateVector)
    link.digest = typeof info.digest === 'string' ? Buffer.from(info.digest, 'base64') : null
    // A version we can't talk to: answer, so each side can say who should
    // update, and share nothing else.
    if (link.incompatible) {
      if (isNew) this._sendHellos(doc, conn)
      this._scheduleStatus(doc)
      return
    }

    // Share the membership log if theirs is behind or different (with the
    // lists of computers that vouch for its signatures).
    const theirs = info.head || {}
    if (!doc.space && doc.members.exists && (theirs.hash !== doc.members.head.hash)) {
      this._sendUsers(doc, conn, epoch, doc.members.signers())
      conn.send(MSG.MEMBERS, doc.docId, epoch, seal(doc.keyFor(epoch), Buffer.from(JSON.stringify(doc.members.entries))))
    }
    if (isNew) this._sendHellos(doc, conn) // they may have joined after we connected
    else if (newEpoch || info.again === true) this._sendHello(doc, conn, epoch) // (never with again: no loops)

    const access = this._checkAccess(doc, link)
    if (!doc.space && doc.members.mayManage(this.identity.userId) && access && link.user.userId !== this.identity.userId) this._ownerGreets(doc, link, access)

    // Content flows only on the current epoch, between people with access.
    link.sv = hello.stateVector
    if (info.again === true && epoch === doc.contentEpoch) link.contentEpoch = null // send it all again
    if (epoch === doc.contentEpoch && this._mayExchange(doc, link)) this._startContent(doc, conn, link)
    if (!link.role && !doc.space && doc.members.removal(link.user.userId)) this._partWith(conn)
    this._scheduleStatus(doc)
  }

  // Updates what a peer may do from the membership log and their invite.
  _checkAccess (doc, link) {
    const access = this._accessOf(doc, link.user.userId, link.invite)
    link.role = access?.role || null
    link.pending = Boolean(access?.pending)
    link.gated = Boolean(access?.gated)
    return access
  }

  _mayExchange (doc, link) {
    return Boolean(link.role) && !link.incompatible && !doc.members.needsNewer && !this.isBlocked(link.user?.userId) && !link.gated && doc.contentEpoch != null && link.epochs.has(doc.contentEpoch)
  }

  // Starts exchanging content with a peer on the current epoch: send what
  // they're missing (from the state vector in their hello) and who's here.
  _startContent (doc, conn, link) {
    const contentEpoch = doc.contentEpoch
    if (link.contentEpoch === contentEpoch || !link.sv) return
    doc.iEdited ??= canEdit(doc.myAccess?.role)
    link.contentEpoch = contentEpoch
    link.asked = false
    this._met(doc, link)
    this._sendMissing(doc, conn, link)
    this._startSpace(doc, conn)
  }

  // Sends a peer what they're missing of a document (by link.sv).
  _sendMissing (doc, conn, link) {
    const contentEpoch = doc.contentEpoch
    this._prepareMergeCheck(doc, link, link.sv)
    if (!link.digest?.equals(this.digest(doc))) {
      if (canEdit(doc.myAccess?.role)) {
        const diff = Y.encodeStateAsUpdate(doc.ydoc, link.sv)
        if (diff.length > EMPTY_UPDATE_BYTES) canEdit(link.role) ? conn.send(MSG.UPDATE, doc.docId, contentEpoch, seal(doc.keyFor(contentEpoch), diff)) : this._sendRecords(doc, [conn], [this._record(doc, diff)])
      } else this._passOn(doc, conn, link)
    }
    if (canEdit(link.role)) this._markAcked(doc, link.sv, link.user, link)
    // As a respondent or commenter, hand my answers or comments to everyone
    // who can edit: they keep them and pass them on. (Already there: nothing
    // changes.)
    // (In a chat they're signed, and went with the rest.)
    if (canEdit(link.role) && usesOutbox(doc.myAccess?.role) && !isChatDoc(doc.ydoc)) {
      for (const update of this.outbox(doc.docId)) conn.send(MSG.UPDATE, doc.docId, contentEpoch, seal(doc.keyFor(contentEpoch), update))
    }
    this.chunks.pump(doc.docId) // someone new who may have chunks I'm waiting for
    for (const [epoch, payload] of conn.takeEarly(doc.docId)) this._onFrame(conn, MSG.WANT, doc.docId, epoch, payload)
    if (doc._awareness.getStates().size) this._sendPresence(doc, conn)
  }

  _sendPresence (doc, conn) {
    this._sendIn(doc, conn, MSG.AWARENESS, awarenessProtocol.encodeAwarenessUpdate(doc._awareness, [...doc._awareness.getStates().keys()]))
  }

  // Decides whether the catch-up update this peer is about to send could
  // conflict with my own changes: true only if we both changed the file
  // since the last state we had in common.
  _prepareMergeCheck (doc, link, theirSVBytes) {
    if (!canEdit(doc.myAccess?.role) || !this._baseOf(doc)) return
    const base = stateVectorMap(Y.encodeStateVectorFromUpdate(doc.base))
    const mine = Y.decodeStateVector(Y.encodeStateVector(doc.ydoc))
    const theirs = stateVectorMap(theirSVBytes)
    const iChanged = hasOpsBeyond(mine, base)
    const theyMissMine = [...mine].some(([client, clock]) => clock > (base.get(client) || 0) && (theirs.get(client) || 0) < clock)
    const theyChanged = hasOpsBeyond(theirs, mine)
    if (iChanged && theyMissMine && theyChanged) link.mergeCheck = { base: doc.base, mine: Y.encodeStateAsUpdate(doc.ydoc) }
  }

  // Remembers the current state as the last one shared with a peer.
  _saveBase (doc, { now = false } = {}) {
    const write = () => {
      doc._baseTimer = null
      if (this.docs.get(doc.docId) !== doc) return
      doc.base = Y.encodeStateAsUpdate(doc.ydoc)
      this.store.writeBinary?.(doc.docId, 'base', doc.base)
      doc.state.unbased = false
      this._writeState(doc)
    }
    if (now) { clearTimeout(doc._baseTimer); write(); return }
    if (!doc._baseTimer) doc._baseTimer = setTimeout(write, 2000)
  }

  _stopContent (doc, conn, link) {
    if (link.contentEpoch == null) return
    link.contentEpoch = null
    if (link.awarenessIds.size && doc._awareness) awarenessProtocol.removeAwarenessStates(doc._awareness, [...link.awarenessIds], 'peer-left')
    link.awarenessIds.clear()
  }

  _dropLink (doc, conn, link) {
    this._stopContent(doc, conn, link)
  }

  _scheduleAck (conn, doc) {
    if (conn.ackTimers.has(doc.docId)) return
    conn.ackTimers.set(doc.docId, setTimeout(() => {
      conn.ackTimers.delete(doc.docId)
      const epoch = doc.contentEpoch
      if (this.docs.get(doc.docId) === doc && epoch != null) conn.send(MSG.ACK, doc.docId, epoch, seal(doc.keyFor(epoch), Y.encodeStateVector(doc.ydoc)))
    }, 250))
  }

  _markAcked (doc, stateVectorBytes, user, link) {
    let sv
    try { sv = Y.decodeStateVector(stateVectorBytes) } catch { return }
    if (link) link.lastSV = sv
    if (sameState(sv, Y.decodeStateVector(Y.encodeStateVector(doc.ydoc)))) this._saveBase(doc)
    for (const id of doc.state.clientIds) {
      const theirs = sv.get(id) || 0
      if (theirs > (doc.state.acked[id] || 0)) doc.state.acked[id] = theirs
    }
    if (doc.state.unsent) {
      const local = Y.decodeStateVector(Y.encodeStateVector(doc.ydoc))
      doc.state.unsent = doc.state.clientIds.some((id) => (local.get(id) || 0) > (doc.state.acked[id] || 0))
    }
    doc.state.lastSyncedAt = Date.now()
    doc.state.lastSyncedWith = user?.userId === this.identity.userId ? null : (user?.name || null)
    doc.state.lastSyncedDevice = user?.userId === this.identity.userId ? (link?.device?.name || $t('your other computer')) : null
    this._writeStateLater(doc)
    this._scheduleStatus(doc)
  }

  _onConnectionClosed (conn) {
    this.connections.delete(conn)
    this.chunks.dropConnection(conn)
    for (const doc of this.docs.values()) {
      const link = doc._links.get(conn)
      if (!link) continue
      if (link.lastSV && doc.state.unbased && sameState(link.lastSV, Y.decodeStateVector(Y.encodeStateVector(doc.ydoc)))) this._saveBase(doc, { now: true })
      this._dropLink(doc, conn, link)
      doc._links.delete(conn)
      this._linksChanged(doc)
      this._scheduleStatus(doc)
    }
  }

  _scheduleStatus (doc) {
    if (doc._statusTimer) return
    doc._statusTimer = setTimeout(() => {
      doc._statusTimer = null
      if (this.docs.get(doc.docId) === doc) this.emit('status', this.status(doc.docId))
    }, 150)
  }
}

// Membership, my computers, answers and comments in an outbox, files in
// spaces, comparing whole drives, and changes readers pass on live in engine/, as parts of the same class.
mixParts(SyncEngine, [Access, Computers, Outbox, SpaceFiles, Drives, Signed, Finding])

function sanitizeUser (u) {
  return {
    userId: typeof u?.userId === 'string' ? u.userId.slice(0, 64) : 'unknown',
    name: typeof u?.name === 'string' ? u.name.slice(0, 40) : $t('Someone'),
    color: typeof u?.color === 'string' && /^#[0-9a-f]{6}$/i.test(u.color) ? u.color : '#777777'
  }
}
