// Using always-on relays (see relay-protocol.js). For every file that lists
// a relay, this computer keeps the file's current box on that relay up to
// date and reads what others left there, so two people never need to be
// online at the same time.
//
// Every blob is sealed with the file's key and signed by its writer:
//   sealed( u32 headLength | { k: 'u' | 'm', by, sig, inv? } | data )
//   k 'u': a Yjs update     k 'm': the membership log (JSON)
//   k 'k': people's lists of computers (JSON { userId: statements }, see
//          devices.js), so what the log's signers' computers signed checks out
// Readers check the signature and that the writer may edit (from the
// membership log, or the invite they joined with), exactly as for edits
// that arrive from a peer.
//
// Catching up: on connecting, read everything after the last blob seen,
// then send whatever the relay doesn't have yet, judged from the state
// vectors of what's there. While connected, every change goes up live and
// the relay passes it on to everyone else connected.
//
// When a file's key changes, its box does too. The last thing left in the old
// one is the membership log (in place of all that was there), so someone who
// was away finds the new key in it, and the space is freed. A relay that a
// file stops using is asked to forget it.
//
// Uploaded files: each relay also keeps the chunks of the files that list
// it (see relay-protocol.js), so a file downloads even when nobody who has
// it is online. Every relay connection is a chunk source for the engine's
// chunk exchange, so chunks from a relay pass the same checks (asked for,
// hash matches, within this computer's limits) as chunks from a peer.

import { $t } from '@commonplace/words'
import { EventEmitter } from 'node:events'
import crypto from 'node:crypto'
import * as Y from 'yjs'
import { seal, open, fileStoreKeys } from './crypto.js'
import { canEdit } from './members.js'
import { usesOutbox } from './gate.js'
import { isChatDoc } from './chat.js'
import { directory } from './devices.js'
import { verifySignature } from './identity.js'
import { messageReader, encodeMsg, boxKeys, putProof, compactProof, dropProof, chunkProof, sha256hex, MAX_NAMES } from './relay-protocol.js'
import { isHex64 } from './ids.js'
import { fileSecret } from './spaces.js'

const PUTS_IN_FLIGHT = 4 // chunks being sent to one relay at once
const NO_FILE = ''
const SURE_NAMES = 32 // pieces it's asked to read at a time
const ANSWER_MS = 30e3 // how long an always-on computer may take to answer

const AWAY = $t('That computer isn’t reachable right now. Check that it’s on and online.')
const blobProof = (docId, box, data) => `commonplace/relay/v1/blob|${docId}|${box}|${sha256hex(data)}`

export class RelayClient extends EventEmitter {
  // connect(keyBuffer) / disconnect(keyBuffer) ask the transport to keep a
  // connection to a relay open (the transport hands it back via addConnection).
  // compactAfter: blobs in a box before someone rewrites it as one.
  constructor (engine, { connect, disconnect, compactAfter = 200 }) {
    super()
    this.engine = engine
    this.compactAfter = compactAfter
    this.connect = connect
    this.disconnect = disconnect
    this.docRelays = new Map() // docId -> Set(relayKey)
    this.uses = new Map() // relayKey -> how many files use it
    this.links = new Map() // relayKey -> { send, boxes: Map(box -> state) }
    this.boxCache = new Map() // epoch secret (hex) -> boxKeys
    this.stores = new Map() // docId -> the file's chunk store keys
    this.looking = new Map() // box -> docId: files that may turn up on any relay (lookFor)
    this.chunksOf = () => [] // set by the Drive: the chunk hashes a file lists
    this._seedTimers = new Map()
    engine.on('update', (docId, update, origin) => {
      if (origin !== this && origin !== 'disk') this._pushUpdate(docId, update)
      if (origin !== 'disk') this._scheduleSeed(docId)
    })
    engine.chunks.on('chunk', (docId) => this._scheduleSeed(docId))
    engine.on('members', (docId) => this._pushMembers(docId))
    engine.on('outbox', (docId) => this._pushOwn(docId))
    engine.on('topics', (docId) => this._refreshDoc(docId))
  }

  isRelay (keyHex) {
    return this.uses.has(keyHex)
  }

  // Which relays a file uses (from the file itself, or the invite).
  setRelays (docId, keys) {
    const next = new Set(keys.filter((k) => isHex64(k)))
    const before = this.docRelays.get(docId) || new Set()
    if (next.size) this.docRelays.set(docId, next)
    else this.docRelays.delete(docId)
    for (const k of next) {
      if (before.has(k)) continue
      this.uses.set(k, (this.uses.get(k) || 0) + 1)
      if (this.uses.get(k) === 1) this.connect(Buffer.from(k, 'hex'))
    }
    for (const k of before) {
      if (next.has(k)) continue
      const link = this.links.get(k)
      const state = link?.of.get(docId)
      if (state) { link.of.delete(docId); link.boxes.delete(state.keys.box) }
      this.uses.set(k, this.uses.get(k) - 1)
      if (this.uses.get(k)) continue
      this.uses.delete(k)
      this.disconnect(Buffer.from(k, 'hex'))
      link?.socket.destroy()
    }
    this._refreshDoc(docId)
  }

  // Relays to be in touch with for no file in particular: to hear of files
  // others leave there (lookFor).
  stayWith (keys) { this.setRelays(NO_FILE, keys) }

  relaysOf (docId) {
    return [...(this.docRelays.get(docId) || [])]
  }

  // { key, online, lastSyncedAt } for each relay a file uses.
  status (docId) {
    return this.relaysOf(docId).map((key) => {
      const link = this.links.get(key)
      const saved = this._saved(docId)[key]
      return { key, online: Boolean(link?.of.get(docId)?.caughtUp), full: Boolean(link?.full), lastSyncedAt: saved?.at || null }
    })
  }

  addConnection (socket, keyHex) {
    const old = this.links.get(keyHex)
    if (old) old.socket.destroy()
    const link = { socket, send: (head, payload) => socket.write(encodeMsg(head, payload)), boxes: new Map(), of: new Map(), pending: new Map(), calls: new Map(), puts: [], putting: 0, known: new Set(), given: new Map(), full: false }
    link.chunkConn = { relay: keyHex, chunkSend: (type, docId, plain) => this._ask(link, docId, type, plain) }
    this.links.set(keyHex, link)
    const reader = messageReader((head, payload) => this._onMessage(keyHex, link, head, payload))
    socket.on('data', (chunk) => { try { reader.push(chunk) } catch { socket.destroy() } })
    socket.on('error', () => {})
    socket.on('close', () => {
      if (this.links.get(keyHex) === link) this.links.delete(keyHex)
      this.engine.chunks.dropConnection(link.chunkConn)
      for (const call of link.calls.values()) if (call.fail) call.fail(new Error(AWAY))
      for (const s of link.boxes.values()) this._status(s.docId)
      this.emit('closed', keyHex)
    })
    for (const [docId, keys] of this.docRelays) if (keys.has(keyHex)) this._refreshDoc(docId)
    for (const box of this.looking.keys()) link.send({ t: 'get', box, after: 0 })
    this.emit('connected', keyHex)
  }

  // Files I don't have and would like to know of if a relay does, now or
  // later: Map(docId -> its first key's secret). Emits 'found' (docId, relay).
  lookFor (files) {
    const before = this.looking
    this.looking = new Map([...files].map(([docId, secret]) => [boxKeys(secret).box, docId]))
    for (const link of this.links.values()) for (const box of this.looking.keys()) if (!before.has(box)) link.send({ t: 'get', box, after: 0 })
  }

  // The relay that has a place in a file (chat.js chatPlace), if I know of one.
  holds (docId, { client, clock }) {
    const saved = this._saved(docId)
    return this.relaysOf(docId).find((k) => saved[k]?.sv && (Y.decodeStateVector(Buffer.from(saved[k].sv, 'base64')).get(client) || 0) > clock) || null
  }

  isConnected (keyHex) { return this.links.has(keyHex) }

  // Asks something of an always-on computer I look after (packages/server):
  // token is what it gave me when we were paired.
  ask (keyHex, token, op, args = {}) {
    const link = this.links.get(keyHex)
    if (!link) return Promise.reject(new Error(AWAY))
    return new Promise((resolve, reject) => {
      const id = crypto.randomBytes(6).toString('hex')
      const end = (fn) => (x) => { clearTimeout(timer); link.calls.delete(id); fn(x) }
      const timer = setTimeout(() => link.calls.get(id)?.fail(new Error($t('That computer didn’t respond. Try again in a moment.'))), ANSWER_MS)
      timer.unref?.()
      link.calls.set(id, { kind: 'ask', done: end(resolve), fail: end(reject) })
      link.send({ t: 'ask', token, op, args, id })
    })
  }

  // Whether a relay has everything of a file that this computer does.
  hasAll (docId, keyHex) {
    const link = this.links.get(keyHex)
    const doc = this.engine.getDoc(docId)
    const state = link?.of.get(docId)
    if (!doc || !state?.caughtUp || link.full || state.missed || state.epoch !== doc.contentEpoch) return false
    for (const p of link.pending.values()) if (p.box === state.keys.box) return false // (not yet said to have arrived)
    const store = this._store(doc)
    return !store || [...new Set(this.chunksOf(docId))].every((h) => link.known.has(this._chunkName(store, h)))
  }

  // The same, asked of it now and not remembered, and read from its disk to
  // be sure of it: before the copy here goes.
  async checkAll (docId, keyHex) {
    if (!this.hasAll(docId, keyHex)) return false
    const link = this.links.get(keyHex)
    const store = this._store(this.engine.getDoc(docId))
    const pieces = [...new Set(this.chunksOf(docId))].map((h) => [this._chunkName(store, h), h])
    for (let i = 0; i < pieces.length; i += SURE_NAMES) {
      const some = pieces.slice(i, i + SURE_NAMES)
      const have = await new Promise((resolve) => {
        const id = crypto.randomBytes(6).toString('hex')
        const end = (x) => { clearTimeout(timer); link.calls.delete(id); resolve(x) }
        const timer = setTimeout(() => end([]), ANSWER_MS)
        timer.unref?.()
        link.calls.set(id, { kind: 'check', done: end, fail: () => end([]) })
        link.send({ t: 'chas', box: store.box, names: some.map(([name]) => name), id, sure: true })
      })
      const bad = some.filter(([name]) => !have.includes(name))
      if (!bad.length) continue
      // (Gone or damaged there: it's given them again.)
      link.given.delete(docId)
      for (const [name, hash] of bad) { link.known.delete(name); if (!link.puts.some((p) => p.name === name)) link.puts.push({ docId, hash, name }) }
      this._pumpPuts(link)
      return false
    }
    return this.hasAll(docId, keyHex)
  }

  // Whether an uploaded file's contents here are still on their way to a
  // relay that has the rest: until they've arrived, nobody can count on it
  // (proofs/Delivery.lean, `honest`).
  sending (docId, keyHex) {
    const link = this.links.get(keyHex)
    const chunks = this.chunksOf(docId)
    const doc = chunks.length && link && !link.full ? this.engine.getDoc(docId) : null
    const store = doc && this._store(doc)
    if (!store) return false
    const given = link.given.get(docId)
    if (given?.chunks === chunks && given.store === store) return false
    const { blobs } = this.engine.chunks
    if (chunks.some((h) => !link.known.has(this._chunkName(store, h)) && blobs.has(h))) return true
    link.given.set(docId, { chunks, store })
    return false
  }

  // Asks a relay to forget a file: its box, and its uploaded contents.
  forget (docId, keyHex) {
    const link = this.links.get(keyHex)
    const doc = this.engine.getDoc(docId)
    if (!link || !doc || !this._mayWrite(doc)) return
    const box = this._box(doc)
    if (box) link.send({ t: 'drop', box: box.box, sig: box.sign(dropProof(box.box)) })
    const store = this._store(doc)
    if (store) link.send({ t: 'cdrop', box: store.box, sig: store.sign(dropProof(store.box)) })
    link.known.clear()
  }

  // ---- per file ------------------------------------------------------------------

  _box (doc) {
    const epoch = doc.contentEpoch
    if (epoch == null) return null
    const secret = doc.epochs.get(epoch)?.secret
    if (!secret) return null
    const id = secret.toString('hex')
    if (!this.boxCache.has(id)) this.boxCache.set(id, { epoch, ...boxKeys(secret) })
    return this.boxCache.get(id)
  }

  // Starts (or moves to) the file's current box on each connected relay.
  _refreshDoc (docId) {
    const doc = this.engine.getDoc(docId)
    if (!doc) return
    const box = this._box(doc)
    for (const key of this.relaysOf(docId)) {
      const link = this.links.get(key)
      if (!link) continue
      const old = link.of.get(docId)
      if (old && old.keys.box !== box?.box) { this._leaveBox(link, doc, old, box); link.boxes.delete(old.keys.box); link.of.delete(docId) }
      if (!box || link.boxes.has(box.box)) continue
      const saved = this._saved(docId)[key]
      const resume = saved?.box === box.box
      const state = {
        docId,
        keys: box,
        epoch: box.epoch,
        after: resume ? saved.after : 0,
        sv: resume && saved.sv ? Y.decodeStateVector(Buffer.from(saved.sv, 'base64')) : new Map(),
        lastHash: resume ? saved.lastHash : null,
        answers: resume ? saved.answers : undefined,
        caughtUp: false
      }
      link.boxes.set(box.box, state)
      link.of.set(docId, state)
      link.send({ t: 'get', box: box.box, after: state.after })
    }
  }

  // The key changed: what's left in the old box is how to get the new one.
  _leaveBox (link, doc, state, now) {
    if (!now || !state.caughtUp || !state.after || !doc.members.exists || !this._mayWrite(doc)) return
    const nothing = this._seal(doc, state, 'k', Buffer.from('{}'))
    link.send({ t: 'compact', box: state.keys.box, upTo: state.after, sig: state.keys.sign(compactProof(state.keys.box, state.after, nothing)) }, nothing)
    if (doc.space) return // (its space's box says it)
    // (After what was there, so whoever had read it all sees something new.)
    const users = this._users([this.engine.identity.userId, ...doc.members.signers()])
    if (users) this._put(link, doc, state, 'k', users)
    this._put(link, doc, state, 'm', Buffer.from(JSON.stringify(doc.members.entries)))
  }

  _onMessage (key, link, head, payload) {
    const call = head.id && link.calls.get(head.id)
    if (call?.kind === 'ask') return head.t === 'said' && !head.error ? call.done(head.ok) : call.fail(new Error(head.error || $t('That computer couldn’t complete the request.')))
    if (call) return this._onChunkReply(link, head, payload)
    if (head.t === 'error' && link.pending.has(head.id)) {
      // (Not kept: it's sent again when we next connect.)
      const at = link.boxes.get(link.pending.get(head.id).box)
      if (at) at.missed = true
      link.pending.delete(head.id)
      if (head.reason === 'full' && !link.full) { link.full = true; for (const s of link.boxes.values()) this._status(s.docId) }
      return
    }
    if (this.looking.has(head.box) && (head.t === 'blob' || (head.t === 'end' && head.last))) {
      const docId = this.looking.get(head.box)
      this.looking.delete(head.box)
      this.emit('found', docId, key)
    }
    const state = link.boxes.get(head.box)
    const doc = state && this.engine.getDoc(state.docId)
    if (!doc) { link.pending.delete(head.id); return } // (a box we've left)
    if (head.t === 'blob') {
      this._receive(doc, state, payload)
      if (head.seq > state.after) state.after = head.seq
      if (state.caughtUp) this._save(key, state) // while catching up, saved once at the end
    } else if (head.t === 'end') {
      if (head.last < state.after) {
        // It has less than it told me before: it was cleared, or put back
        // from an older copy. Start over, so it gets everything again.
        Object.assign(state, { after: 0, sv: new Map(), lastHash: null, answers: undefined })
        link.known.clear()
        if (head.last) { link.send({ t: 'get', box: head.box, after: 0 }); return }
      }
      state.caughtUp = true
      this._catchUp(key, link, doc, state, head)
      this._save(key, state)
      this.engine.chunks.pump(doc.docId) // the relay may have chunks this computer is waiting for
      this.seedChunks(doc.docId)
    } else if (head.t === 'ok') {
      const sent = link.pending.get(head.id)
      link.pending.delete(head.id)
      link.full = false
      // (What others left before mine has come already, in order.)
      if (state.caughtUp && head.seq > state.after) state.after = head.seq
      if (sent?.sv) { mergeSV(state.sv, sent.sv); state.lastHash = sent.hash || state.lastHash }
      if (sent?.update) addSpan(state.sv, sent.update)
      if (sent?.answer) state.answers = [...(state.answers || []), sent.answer]
      this._save(key, state)
    }
  }

  // Applies one blob from the relay, if it's genuine and its writer may edit.
  _receive (doc, state, sealed) {
    const plain = open(doc.keyFor(state.epoch), sealed)
    if (!plain || plain.length < 4) return
    let head
    try { head = JSON.parse(plain.subarray(4, 4 + plain.readUInt32BE(0)).toString('utf8')) } catch { return }
    const data = plain.subarray(4 + plain.readUInt32BE(0))
    // Lists of computers check themselves (every statement is signed), and
    // may be what the writer's signature needs.
    if (head.k === 'k') {
      let users
      try { users = JSON.parse(data.toString('utf8')) } catch { return }
      for (const [userId, statements] of Object.entries(users || {}).slice(0, 64)) directory.merge(userId, statements)
      return
    }
    if (typeof head.by !== 'string' || !verifySignature(head.by, blobProof(doc.docId, state.keys.box, data), Buffer.from(String(head.sig || ''), 'base64'))) return
    if (head.k === 'm') {
      let entries
      try { entries = JSON.parse(data.toString('utf8')) } catch { return }
      this.engine.mergeMembers(doc.docId, entries)
      return
    }
    if (head.k !== 'u' || this.engine.isBlocked(head.by)) return
    const inv = head.inv && typeof head.inv === 'object' ? head.inv : null
    let role = doc.members.exists ? doc.members.roleOf(head.by, inv)?.role : 'editor'
    // A file in a space: the link they joined with is to the space.
    if (!role && doc.space && inv) role = this.engine.getDoc(doc.space)?.members.roleOf(head.by, inv)?.role
    role = role || null
    if (!this.engine.accepts(doc, role, head.by, data)) return
    try { Y.applyUpdate(doc.ydoc, data, this) } catch { return }
    addSpan(state.sv, data)
  }

  // After reading everything: send what the relay is missing, and rewrite
  // the box as one blob when it has grown long.
  _catchUp (key, link, doc, state, head) {
    const role = doc.myAccess?.role
    if (usesOutbox(role) || (role && !canEdit(role) && isChatDoc(doc.ydoc))) { this._putOwn(link, doc, state); return }
    if (!this._mayWrite(doc)) return
    const users = this._users([this.engine.identity.userId, ...(doc.members.exists ? doc.members.signers() : [])])
    if (users) this._put(link, doc, state, 'k', users)
    if (doc.members.exists) this._put(link, doc, state, 'm', Buffer.from(JSON.stringify(doc.members.entries)))
    if (head.count > this.compactAfter) {
      const full = this._seal(doc, state, 'u', Y.encodeStateAsUpdate(doc.ydoc))
      link.send({ t: 'compact', box: state.keys.box, upTo: head.last, sig: state.keys.sign(compactProof(state.keys.box, head.last, full)) }, full)
      state.sv = Y.decodeStateVector(Y.encodeStateVector(doc.ydoc))
      this._save(key, state)
      return
    }
    const diff = Y.encodeStateAsUpdate(doc.ydoc, Y.encodeStateVector(state.sv))
    const hash = sha256hex(diff)
    if (hash === state.lastHash || isEmptyUpdate(diff)) return
    this._put(link, doc, state, 'u', diff, { sv: Y.decodeStateVector(Y.encodeStateVector(doc.ydoc)), hash })
  }

  _pushUpdate (docId, update) {
    const doc = this.engine.getDoc(docId)
    if (!doc || !this._mayWrite(doc)) return
    for (const key of this.relaysOf(docId)) {
      const link = this.links.get(key)
      const state = link?.of.get(docId)
      if (!state?.caughtUp) continue
      this._put(link, doc, state, 'u', Buffer.from(update), { update })
    }
  }

  // As a respondent or commenter (or in a chat, as anyone who can't edit):
  // leave my answers, comments or messages in the box,
  // once each.
  _putOwn (link, doc, state) {
    // (Counted as there once the relay says so.)
    const sent = new Set([...(state.answers || []), ...[...link.pending.values()].filter((p) => p.box === state.keys.box).map((p) => p.answer)])
    for (const update of this.engine.outbox(doc.docId)) {
      const hash = sha256hex(update)
      if (sent.has(hash)) continue
      this._put(link, doc, state, 'u', update, { update, answer: hash })
    }
  }

  _pushOwn (docId) {
    const doc = this.engine.getDoc(docId)
    if (!doc) return
    for (const key of this.relaysOf(docId)) {
      const link = this.links.get(key)
      const state = link?.of.get(docId)
      if (state?.caughtUp) this._putOwn(link, doc, state)
    }
  }

  _pushMembers (docId) {
    const doc = this.engine.getDoc(docId)
    if (!doc?.members.exists) return
    this._refreshDoc(docId) // the key may have changed
    for (const key of this.relaysOf(docId)) {
      const link = this.links.get(key)
      const state = link?.of.get(docId)
      if (!state?.caughtUp || !this._mayWrite(doc)) continue
      const users = this._users([this.engine.identity.userId, ...doc.members.signers()])
      if (users) this._put(link, doc, state, 'k', users)
      this._put(link, doc, state, 'm', Buffer.from(JSON.stringify(doc.members.entries)))
    }
  }

  // People's lists of computers, for a 'k' blob (null if none matter yet).
  _users (userIds) {
    const users = {}
    for (const u of new Set(userIds)) { const s = directory.statements(u); if (s.length) users[u] = s }
    return Object.keys(users).length ? Buffer.from(JSON.stringify(users)) : null
  }

  _mayWrite (doc) {
    return doc.contentEpoch != null && (!doc.members.exists || canEdit(doc.myAccess?.role))
  }

  _seal (doc, state, kind, data) {
    const head = Buffer.from(JSON.stringify({
      k: kind,
      by: this.engine.identity.userId,
      sig: this.engine.identity.sign(blobProof(doc.docId, state.keys.box, data)).toString('base64'),
      inv: doc.members.member(this.engine.identity.userId) ? undefined : (doc.space ? this.engine.getDoc(doc.space)?.invite : doc.invite) || undefined
    }))
    const len = Buffer.alloc(4)
    len.writeUInt32BE(head.length)
    return seal(doc.keyFor(state.epoch), Buffer.concat([len, head, data]))
  }

  _put (link, doc, state, kind, data, extra = {}) {
    const blob = this._seal(doc, state, kind, data)
    const id = crypto.randomBytes(6).toString('hex')
    link.pending.set(id, { ...extra, box: state.keys.box })
    link.send({ t: 'put', box: state.keys.box, sig: state.keys.sign(putProof(state.keys.box, blob)), id }, blob)
  }

  // ---- uploaded files' chunks -----------------------------------------------------

  _store (doc) {
    // A file in a space: from its space's root secret, which everyone in the
    // space holds (as a file's own is in every link to it).
    const root = doc.secret || (doc.space && this.engine.getDoc(doc.space)?.secret && fileSecret(this.engine.getDoc(doc.space).secret, doc.docId))
    if (!root) return null
    const id = `${doc.docId}:${doc.space || ''}`
    if (!this.stores.has(id)) {
      const k = fileStoreKeys(root)
      this.stores.set(id, { ...boxKeys(k.storeSecret), encKey: k.encKey, nameKey: k.nameKey })
    }
    return this.stores.get(id)
  }

  _chunkName (store, hash) {
    return crypto.createHmac('sha256', store.nameKey).update(hash).digest('hex')
  }

  // Relays that can hand out a file's chunks right now (for the engine).
  chunkSources (docId) {
    return this.relaysOf(docId).map((k) => this.links.get(k)).filter(Boolean).map((l) => l.chunkConn)
  }

  // The chunk exchange asking a relay for chunks, as it would a peer.
  _ask (link, docId, type, plain) {
    const doc = this.engine.getDoc(docId)
    if (!doc || type !== this.engine.chunks.T.WANT) return
    let hashes
    try { hashes = JSON.parse(plain.toString('utf8')).h } catch { return }
    const store = this._store(doc)
    if (!store) return
    for (const hash of Array.isArray(hashes) ? hashes : []) {
      const id = crypto.randomBytes(6).toString('hex')
      link.calls.set(id, { kind: 'get', docId, hash })
      link.send({ t: 'cget', box: store.box, name: this._chunkName(store, hash), id })
    }
  }

  _onChunkReply (link, head, payload) {
    const call = link.calls.get(head.id)
    link.calls.delete(head.id)
    const T = this.engine.chunks.T
    if (head.t === 'error' && head.reason === 'full') link.full = true
    if (call.kind === 'get') {
      const doc = this.engine.getDoc(call.docId)
      const store = doc && this._store(doc)
      const plain = head.t === 'chunk' && store ? open(store.encKey, payload) : null
      if (plain) this.engine.chunks.onMessage(call.docId, link.chunkConn, T.CHUNK, Buffer.concat([Buffer.from(call.hash, 'hex'), plain]))
      else this.engine.chunks.onMessage(call.docId, link.chunkConn, T.NOCHUNK, Buffer.from(JSON.stringify({ h: [call.hash] })))
    } else if (call.kind === 'check') call.done(head.t === 'have' && Array.isArray(head.names) ? head.names : [])
    else if (call.kind === 'has') {
      if (head.t !== 'have') return
      const have = new Set(head.names)
      for (const [name, hash] of call.names) {
        if (have.has(name)) link.known.add(name)
        else link.puts.push({ docId: call.docId, hash, name })
      }
      this._pumpPuts(link)
      this._status(call.docId)
    } else if (call.kind === 'put') {
      link.putting--
      if (head.t === 'ok') link.known.add(call.name)
      if (!link.puts.some((p) => p.docId === call.docId)) this._status(call.docId) // (the last ones)
      this._pumpPuts(link)
    }
  }

  _scheduleSeed (docId) {
    if (!this.docRelays.has(docId) || this._seedTimers.has(docId)) return
    const t = setTimeout(() => { this._seedTimers.delete(docId); this.seedChunks(docId) }, 1500)
    t.unref?.()
    this._seedTimers.set(docId, t)
  }

  // Leaves on each of the file's relays the chunks this computer has that
  // the relay doesn't, so the file can download while this computer is off.
  seedChunks (docId) {
    const doc = this.engine.getDoc(docId)
    if (!doc) return
    const blobs = this.engine.chunks.blobs
    const hashes = [...new Set(this.chunksOf(docId))].filter((h) => blobs.has(h))
    if (!hashes.length) return
    const store = this._store(doc)
    if (!store) return
    for (const key of this.relaysOf(docId)) {
      const link = this.links.get(key)
      if (!link || link.full) continue
      const unknown = hashes.map((h) => [this._chunkName(store, h), h]).filter(([name]) => !link.known.has(name) && !link.puts.some((p) => p.name === name))
      for (let i = 0; i < unknown.length; i += MAX_NAMES) {
        const names = unknown.slice(i, i + MAX_NAMES)
        const id = crypto.randomBytes(6).toString('hex')
        link.calls.set(id, { kind: 'has', docId, names })
        link.send({ t: 'chas', box: store.box, names: names.map(([n]) => n), id })
      }
    }
  }

  _pumpPuts (link) {
    while (link.putting < PUTS_IN_FLIGHT && link.puts.length && !link.full) {
      const { docId, hash, name } = link.puts.shift()
      const doc = this.engine.getDoc(docId)
      const blobs = this.engine.chunks.blobs
      const piece = doc && !link.known.has(name) ? blobs.whole(hash) : null
      const store = piece && this._store(doc)
      if (!store) continue
      const sealed = seal(store.encKey, piece)
      const id = crypto.randomBytes(6).toString('hex')
      link.calls.set(id, { kind: 'put', name, docId })
      link.putting++
      link.send({ t: 'cput', box: store.box, name, sig: store.sign(chunkProof(store.box, name, sealed)), id }, sealed)
    }
    if (link.full) link.puts.length = 0
  }

  // ---- bookkeeping ------------------------------------------------------------

  _saved (docId) {
    return this.engine.store.readJSON(docId, 'relays') || {}
  }

  _save (key, state) {
    const all = this._saved(state.docId)
    all[key] = { box: state.keys.box, after: state.after, sv: Buffer.from(Y.encodeStateVector(state.sv)).toString('base64'), lastHash: state.lastHash, answers: state.answers, at: Date.now() }
    this.engine.store.writeJSON(state.docId, 'relays', all)
    this._status(state.docId)
  }

  _status (docId) {
    this.emit('status', docId)
  }
}

// Adds what an update spans to what a relay is known to have: nothing where
// something before it is missing.
function addSpan (sv, update) {
  let span
  try { span = Y.parseUpdateMeta(update) } catch { return }
  for (const [client, end] of span.to) if ((sv.get(client) || 0) >= (span.from.get(client) || 0)) sv.set(client, Math.max(sv.get(client) || 0, end))
}

function mergeSV (into, from) {
  if (!from) return
  for (const [client, clock] of from) if (clock > (into.get(client) || 0)) into.set(client, clock)
}

// An update with no new content and an empty delete set.
function isEmptyUpdate (update) {
  try {
    const { structs, ds } = Y.decodeUpdate(update)
    return structs.length === 0 && ds.clients.size === 0
  } catch {
    return true
  }
}
