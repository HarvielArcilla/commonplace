// Always-on computers (packages/server): the ones I've been paired with, and
// which files each keeps, so nobody has to be online at the same time.
//
// A computer keeps a file one of two ways ("how"):
//
//   sealed   as a relay: encrypted copies it can't read (core/relay-client.js)
//   full     as a member of the file's space, with an identity of its own: it
//            can read it, and lets people in while whoever owns it is away
//
// That's written in the file itself (KEPT), so everyone who has it uses the
// same ones; a shared folder's keep everything in it. Moving from one way to
// the other never leaves a gap: the way it was goes on ("still") until the
// computer says that all of it has arrived the new way (_tendAlwaysOn).
//
// An organization's keep what's in all its folders, and hold messages between
// its people, sealed whichever way it is (messages.js). My own Drive is never
// theirs to keep.
//
// The ones I look after are in my index (mine), with what they gave me when
// we were paired. They also keep that index, sealed, so my own computers
// needn't be on together either. When this computer is one itself, the Drive
// talks to it in memory rather than over the network.

import { $t } from '@commonplace/words'
import { duplexPair } from 'node:stream'
import crypto from 'node:crypto'
import { canEdit, deriveDocKeys, isDocId, isHex64, joinMeeting, newerVersion } from '@commonplace/core'
import { readOrg } from '../orgs.js'

export const KEPT = 'kept' // in a file: relay key -> { how, still, name, by, at, server, peer, org }
export const MINE = 'alwaysOn' // in my index: relay key -> { name, token, reads, server, forNew, addedAt }
const MAX_KEPT = 8 // a file's, at most
const TEND_MS = 4000 // how often to ask how far along a move is
const HAS_MS = 15e3 // how long a server may take to say what it has
const HAS_AT_ONCE = 300 // files
const HOWS = ['sealed', 'full']

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '')

// Who keeps a file, checked: [{ key, how, still, name, by, at, server, peer,
// org }]. (org: whose it is, where a conversation is held by an organization's.)
export function readKept (ydoc) {
  const out = []
  for (const [key, v] of ydoc.getMap(KEPT)) {
    if (out.length >= MAX_KEPT) break
    if (!isHex64(key) || !HOWS.includes(v?.how)) continue
    const server = isHex64(String(v.server)) ? v.server : null
    if (v.how === 'full' && !server) continue
    out.push({ key, how: v.how, still: HOWS.includes(v.still) && v.still !== v.how ? v.still : null, name: str(v.name, 40) || $t('Always-on computer'), by: isHex64(String(v.by)) ? v.by : null, at: Number(v.at) || 0, server, peer: isHex64(String(v.peer)) ? v.peer : null, org: isDocId(v.org) ? v.org : null })
  }
  return out
}

const is = (k, how) => k.how === how || k.still === how

export class AlwaysOnComputers {
  _watchAlwaysOn () {
    this._said = new Map() // relay key -> what it last said of itself (status)
    this._met = new Map() // file -> the full keepers it can be got from directly
    this._meets = new Map() // each of those -> how many files
    this.mineMap.observe(() => { this._applyRelays(this.indexId); this._changed() })
    this.relays?.on('connected', (key) => { if (this.mineMap.has(key)) this._tendSoonAlwaysOn(key, 300) })
    this.relays?.on('closed', () => this._changed())
    this._tendTimers = new Map()
    this._orgKeeps = new Map() // organization -> what it said keeps what
    this._asking = new Map() // question -> resolve
    this.engine.on('signal', (space, from, data) => { if (data?.has || data?.hasAll) this._heardHas(space, from, data) })
    this.engine.on('update', (docId) => { if (this.files.get(docId)?.type === 'org') queueMicrotask(() => this._orgKept(docId)) })
  }

  _stopAlwaysOn () { for (const t of this._tendTimers.values()) clearTimeout(t); this._tendTimers.clear() }

  // ---- the ones I look after ----------------------------------------------------

  alwaysOn () {
    return [...this.mineMap].filter(([key, m]) => isHex64(key) && m).map(([key, m]) => {
      const said = this._said.get(key)
      return {
        key,
        name: m.name,
        reads: Boolean(m.reads),
        forNew: m.forNew !== false,
        online: Boolean(this.relays?.isConnected(key)),
        self: this.localRelay?.key === key,
        older: Boolean(said?.version && newerVersion(this.engine.appVersion, said.version)), // than this copy
        said: said ? { version: said.version, startedAt: said.startedAt, usedBytes: said.usedBytes, quotaBytes: said.quotaBytes, freeBytes: said.freeBytes, full: said.full, people: said.people, at: said.at, problem: said.problem || null } : null,
        keeps: this._keptSpaces().filter((s) => s.kept.some((k) => k.key === key)).length
      }
    }).sort((a, b) => a.name.localeCompare(b.name))
  }

  // Sets one up by the code it shows. confirm({ name, reads }, words) asks
  // whether both screens show the same words; nothing is sent before a yes.
  async pairAlwaysOn (code, { confirm, swarm, lan = true, signal, expiresIn = 60e3 }) {
    const link = await joinMeeting({
      code,
      swarm,
      lan,
      signal,
      expiresIn,
      mine: { kind: 'person', name: this.identity.name, userId: this.identity.userId },
      onMeet: async (them, words) => {
        if (them.kind !== 'always-on') throw new Error('not one')
        return confirm({ name: str(them.name, 40), reads: Boolean(them.reads) }, words)
      }
    })
    const given = await Promise.race([new Promise((resolve) => link.onMessage((m) => { if (m.t === 'yours') resolve(m) })), link.closed.then(() => null)])
    if (!given) throw new Error($t('The other computer disconnected before setup finished. Try again.'))
    const key = this.addAlwaysOn(given)
    link.send({ t: 'got' })
    await link.close()
    return key
  }

  // What an always-on computer gave me, kept.
  addAlwaysOn ({ key, token, name, reads, server }) {
    if (!isHex64(String(key)) || typeof token !== 'string') throw new Error($t('That computer didn’t provide its address.'))
    this.mineMap.set(key, { ...this.mineMap.get(key), name: str(name, 40) || $t('Always-on computer'), token: token.slice(0, 100), reads: Boolean(reads), server: readServer(server), forNew: true, addedAt: Date.now() })
    return key
  }

  // Whether what I make from now on is kept on it (sealed).
  setForNew (key, on) {
    const m = this.mineMap.get(key)
    if (m) this.mineMap.set(key, { ...m, forNew: Boolean(on) })
  }

  // Has it keep, sealed, everything I own now that it doesn't. Returns how
  // many files and folders that was.
  keepEverything (key) {
    let n = 0
    for (const e of [...this.files.values()]) {
      if (e.trashedAt || e.ended || !e.type || ['share', 'chat', 'org'].includes(e.type) || this.shared.isFolder(e.space) || this.engine.access(e.docId)?.owner !== this.identity.userId) continue
      if (this._listed(e.docId).some((k) => k.key === key)) continue
      this.setKept(e.docId, key, 'sealed')
      n++
    }
    return n
  }

  async askAlwaysOn (key, op, args) {
    const m = this.mineMap.get(key)
    if (!m || !this.relays) throw new Error($t('This computer isn’t in your list.'))
    const said = await this.relays.ask(key, m.token, op, args)
    if (op === 'status' || op === 'set') this._hearAlwaysOn(key, said)
    return said
  }

  _hearAlwaysOn (key, said) {
    this._said.set(key, { ...said, at: Date.now() })
    const m = this.mineMap.get(key)
    const next = { ...m, name: str(said.name, 40) || m.name, reads: Boolean(said.reads), server: readServer(said.server) || m.server || null }
    if (JSON.stringify(next) !== JSON.stringify(m)) this.mineMap.set(key, next)
    this._changed()
  }

  // Stops looking after it, and stops it keeping anything of mine.
  async removeAlwaysOn (key) {
    const listed = [...this.files.keys()].filter((id) => this._listed(id).some((k) => k.key === key))
    this.uploads.room.mustBeHere(listed)
    for (const id of listed) try { this.setKept(id, key, null) } catch {}
    await this.askAlwaysOn(key, 'forget').catch(() => {}) // (it may be long gone)
    this.mineMap.delete(key)
    this._said.delete(key)
  }

  // ---- what each keeps ------------------------------------------------------------

  // What I make starts out kept, sealed, on the ones for that.
  _keepNew (ydoc) {
    ydoc.transact(() => { for (const [key, m] of this.mineMap) if (m.forNew !== false) ydoc.getMap(KEPT).set(key, this._entry(key, 'sealed')) }, 'local')
  }

  _entry (key, how, still = null) {
    const m = this.mineMap.get(key)
    return { how, ...(still ? { still } : {}), name: m.name, by: this.identity.userId, at: Date.now(), ...(m.server && (how === 'full' || still === 'full') ? { server: m.server.userId, peer: m.server.peer } : {}) }
  }

  // Where it says who keeps a file: the shared folder it's in (the nearest
  // that says anything), or the file itself.
  _keptOn (docId) { return this.shared.isFolder(docId) ? docId : [docId, ...this._spacesOf(docId)].find((id) => this._listed(id).length) || docId }

  // Who keeps it, for showing: with how it stands with each. (sending: an
  // upload's contents aren't all there yet.)
  keptBy (docId) {
    const id = this._keptOn(docId)
    const status = this.relays?.status(id) || []
    const people = this.engine.status(this.shared.accessId(id))?.peers || []
    return this._keptFor(id).map((k) => {
      const relay = status.find((r) => r.key === k.key)
      const there = Boolean(k.how === 'full' ? people.some((p) => p.userId === k.server) : relay?.online)
      return { key: k.key, name: this.mineMap.get(k.key)?.name || k.name, how: k.how, still: k.still, server: k.server, mine: this.mineMap.has(k.key), online: there, full: Boolean(relay?.full), sending: k.how === 'sealed' && there && this.relays.sending(docId, k.key), lastSyncedAt: relay?.lastSyncedAt || null, from: k.on === docId ? null : k.on, org: k.on !== docId && this.files.get(k.on)?.type === 'org' ? this.files.get(k.on).title : null }
    })
  }

  // Shared folders, files shared on their own and organizations: whatever
  // has people, with who keeps it. { docId (where it says so), space, kept }
  _keptSpaces () {
    const out = [...this.ofType('folder'), ...this.ofType('org')].filter((e) => !e.ended).map((e) => ({ docId: e.docId, space: e.docId }))
    for (const s of this.ofType('share')) { const [docId] = this.shared.items(s.docId).keys(); if (docId && this.files.has(docId)) out.push({ docId, space: s.docId }) }
    return out.map((s) => ({ ...s, kept: this._listed(s.docId) })).filter((s) => s.kept.length)
  }

  // Has one of my always-on computers keep a file or folder: 'sealed',
  // 'full', or null to stop.
  setKept (docId, key, how) {
    const doc = this.engine.getDoc(docId)
    const m = this.mineMap.get(key)
    const was = this._listed(docId).find((k) => k.key === key)
    if (!doc || (how && !m)) throw new Error($t('This computer isn’t in your list.'))
    if (!canEdit(this.engine.access(docId)?.role)) throw new Error($t('Only people who can edit can change where this is kept.'))
    if ((was?.how || null) === how) return
    if (!how) this.uploads.room.mustBeHere([docId])
    if (how === 'full') this._letIn(docId, key)
    // (Straight away for one it never had; otherwise the way it was goes on
    // until the new way has everything. An organization's folders may have
    // been sealed there already.)
    const already = !was && how === 'full' && this.files.get(docId).type === 'org' && this._inside(docId).some((e) => this._listed(e.docId).some((k) => k.key === key))
    const still = how && was ? was.how : already ? 'sealed' : null
    if (!how && was && is(was, 'full')) this._takeOut(docId, was)
    if (!how && was && is(was, 'sealed')) this._forgetKept(docId, key)
    doc.ydoc.transact(() => { const map = doc.ydoc.getMap(KEPT); how ? map.set(key, this._entry(key, how, still)) : map.delete(key) }, 'local')
    if (m) this._tendSoonAlwaysOn(key, 200)
    this._changed()
  }

  // Makes the server a member: of a folder it can let people in, when I may
  // give that; of an organization, an admin.
  _letIn (docId, key) {
    const m = this.mineMap.get(key)
    if (!m.server) throw new Error($t('{name} can only be a relay. You can allow it to be a server in its settings.', { name: m.name }))
    const space = this.shared.accessId(docId)
    const org = this.files.get(docId).type === 'org'
    if (this.files.get(space).space) throw new Error($t('Share this first. Until then, a relay is enough, because only your own computers have it.'))
    const { manage, owns } = this.engine.access(space)
    if (!manage || (org && !owns)) throw new Error($t('Only the owner and people who can share can add a server.'))
    const role = org ? 'coowner' : owns ? 'manager' : 'viewer'
    if (!this.engine.membership(space).member(m.server.userId)) this.engine.addMember(space, { userId: m.server.userId, role, enc: m.server.enc })
  }

  // The server's out: everyone else moves to a new key, and it deletes its copy.
  _takeOut (docId, was) {
    const space = this.shared.accessId(docId)
    const log = this.engine.membership(space)
    if (log?.member(was.server) && log.mayManage(this.identity.userId)) this.engine.removeMember(space, was.server, { after: 'hide' })
  }

  // A file going into a shared folder is kept as the folder is from now on.
  _keptAsFolder (docId) {
    if (!this._listed(docId).length || !canEdit(this.engine.access(docId)?.role)) return
    this._forgetKeptHere(docId)
    const { ydoc } = this.engine.getDoc(docId)
    ydoc.transact(() => ydoc.getMap(KEPT).clear(), 'local')
  }

  _forgetKeptHere (docId) { for (const k of this._listed(docId)) if (is(k, 'sealed')) this.relays?.forget(docId, k.key) }

  // The sealed copies go, a folder's with everything in it.
  // (Not what it keeps for another reason too.)
  _forgetKept (docId, key) {
    const space = this.shared.accessId(docId)
    for (const id of new Set([docId, space, ...this._inside(space).map((e) => e.docId)])) {
      if (!this._saysWho(id).some((on) => on !== docId && this._listed(on).some((k) => k.key === key && is(k, 'sealed')))) this.relays?.forget(id, key)
    }
  }

  // Everything in a shared folder (or the small space of a file shared
  // alone), folders in it and what's in them too. An organization's: all its
  // folders, with everything in them.
  _inside (id) {
    const org = this.files.get(id)?.type === 'org' && this.engine.getDoc(id)
    const said = org && readOrg(org.ydoc)
    const tops = new Set(org ? [...said.folders.keys(), ...said.queues.keys(), ...[...this.files.values()].filter((e) => e.org === id).map((e) => e.docId)] : [id])
    const within = (docId) => { const seen = new Set(); for (let up = docId; up && !seen.has(up); up = this.shared.spaceOf(up)) { if (tops.has(up)) return true; seen.add(up) } return false }
    return [...this.files.values()].filter((e) => e.docId !== id && within(e.docId))
  }

  // ---- keeping them in step -------------------------------------------------------

  _tendSoonAlwaysOn (key, ms = TEND_MS) {
    clearTimeout(this._tendTimers.get(key))
    const t = setTimeout(() => { this._tendTimers.delete(key); this._tendAlwaysOn(key).catch((err) => { if (this.relays?.isConnected(key)) { this._said.set(key, { ...this._said.get(key), problem: err.message, at: Date.now() }); this._changed() } }) }, ms)
    t.unref?.()
    this._tendTimers.set(key, t)
  }

  // Asks one of mine how it's doing, tells it what it should have, and
  // finishes moves that are done. Any of my computers can do this, again and
  // again: only what's out of step changes anything.
  async _tendAlwaysOn (key) {
    if (this.stopped || !this.mineMap.has(key) || !this.relays?.isConnected(key)) return
    const { keeps } = await this.askAlwaysOn(key, 'status')
    let more = false
    for (const { docId, space, kept } of this._keptSpaces()) {
      const k = kept.find((x) => x.key === key)
      const there = keeps.find((x) => x.id === space)
      if (k && is(k, 'full') && !there && this.engine.membership(space)?.member(k.server)) {
        await this.askAlwaysOn(key, 'keep', { secret: this.files.get(space).secret, title: this.files.get(docId).title })
        more = true
      }
      if (!k?.still) continue
      const done = k.how === 'full' ? there?.in && !there.waiting && there.files >= this._inside(space).filter((e) => e.type && !['folder', 'chat'].includes(e.type)).length : there ? there.sealed : true
      if (!done || !canEdit(this.engine.access(docId)?.role)) { more = true; continue }
      const { ydoc } = this.engine.getDoc(docId)
      if (k.how === 'full') this._forgetKept(docId, key)
      ydoc.transact(() => ydoc.getMap(KEPT).set(key, this._entry(key, k.how)), 'local')
      if (k.how === 'sealed') this._takeOut(docId, k)
    }
    // What it keeps that nobody asks it to any more (it was off at the time).
    for (const { id } of keeps) {
      if (!this.files.has(id) || !this.engine.access(id)?.manage) continue
      if (!this._keptSpaces().some((s) => s.space === id && s.kept.some((k) => k.key === key && is(k, 'full')))) await this.askAlwaysOn(key, 'drop', { id })
    }
    if (more) this._tendSoonAlwaysOn(key)
  }

  // ---- whether one has it ---------------------------------------------------------

  // Who keeps a file that I can count on when my own copy goes: mine, and an
  // organization's. (Anyone who can edit a folder can say theirs keeps it.)
  _countedOn (docId) {
    return this._saysWho(docId).flatMap((on) => this._listed(on).filter((k) => {
      const mine = this.mineMap.get(k.key)
      return this.files.get(on)?.type === 'org' || (mine && (!is(k, 'full') || k.server === mine.server?.userId))
    }))
  }

  // Of these uploaded files, which one of them has all of, as they are on
  // this computer, asked just now: a relay by its pieces' names, a server as
  // anyone in the folder would ask another.
  async hasNow (k, docIds) {
    if (k.how !== 'full' || k.still) {
      const out = new Set()
      for (const id of docIds) if (await this.relays?.checkAll(id, k.key).catch(() => false)) out.add(id)
      return out
    }
    const spaces = new Map()
    for (const id of docIds) {
      const v = this.uploads._current(id)
      if (!v || this.engine.status(id)?.pending) continue
      const space = this.files.get(id).space || id
      if (!spaces.has(space)) spaces.set(space, [])
      spaces.get(space).push([id, v.id])
    }
    const said = await Promise.all([...spaces].flatMap(([space, all]) => {
      const some = []
      for (let i = 0; i < all.length; i += HAS_AT_ONCE) some.push(this._askHas(space, k.server, all.slice(i, i + HAS_AT_ONCE)))
      return some
    }))
    return new Set(said.flat())
  }

  _askHas (space, server, files) {
    return new Promise((resolve) => {
      const n = crypto.randomBytes(8).toString('hex')
      const end = (ids) => { clearTimeout(timer); this._asking.delete(n); resolve(ids) }
      const timer = setTimeout(() => end([]), HAS_MS)
      timer.unref?.()
      this._asking.set(n, { server, end: (ids) => end(files.map(([id]) => id).filter((id) => ids.includes(id))) })
      if (!this.engine.signal(space, { has: files, n }, { userId: server })) end([])
    })
  }

  // (from is who the line was proved to be to: core/sync.js.)
  _heardHas (space, from, { has, hasAll, n }) {
    if (hasAll) { const asked = this._asking.get(n); if (asked?.server === from.userId && Array.isArray(hasAll)) asked.end(hasAll); return }
    if (!Array.isArray(has) || !this._keptFor(space).some((k) => k.server === this.identity.userId)) return
    const mine = has.slice(0, HAS_AT_ONCE).filter((x) => Array.isArray(x)).filter(([id, version]) => {
      const e = this.files.get(id)
      return e?.type === 'file' && (e.space || id) === space && this.uploads._current(id)?.id === version && this.uploads.status(id).ready
    })
    this.engine.signal(space, { hasAll: mine.map(([id]) => id), n: String(n).slice(0, 32) }, { userId: from.userId, deviceId: from.deviceId })
  }

  // ---- the network's side -----------------------------------------------------------

  // Tells the relay client which relays a file (or my index) uses, and the
  // network which full keepers to stay in touch with.
  _applyRelays (docId) {
    if (!this.relays) return
    if (docId === this.indexId) { this.relays.setRelays(docId, [...this.mineMap.keys()]); return }
    const entry = this.files.get(docId)
    if (!entry || !this.engine.getDoc(docId)) return
    const on = !entry.guest && this._shouldSync(entry) // (guests sync only with the owner)
    const kept = on ? this._keptFor(docId) : []
    this._noteHeld(docId, entry)
    this.relays.setRelays(docId, [...kept.filter((k) => is(k, 'sealed')).map((k) => k.key), ...(on ? this._fromInvites(docId) : [])])
    this._meet(docId, kept.filter((k) => is(k, 'full') && k.peer).map((k) => k.peer))
  }

  // Which relays hold it goes in my index too, so that a computer of mine
  // that has the index and not yet the file knows where to get it.
  _noteHeld (docId, entry) {
    if (!this._arrived(docId)) return
    const held = this._listed(docId).filter((k) => is(k, 'sealed')).map((k) => k.key).sort()
    if (JSON.stringify(held) !== JSON.stringify(entry.heldBy || [])) this._patch(docId, { heldBy: held })
  }

  _meet (docId, peers) {
    const before = this._met.get(docId) || []
    if (!before.length && !peers.length) return
    if (peers.length) this._met.set(docId, peers)
    else this._met.delete(docId)
    const me = this.transport.key
    const count = (p, by) => { const n = (this._meets.get(p) || 0) + by; n ? this._meets.set(p, n) : this._meets.delete(p); return n }
    for (const p of peers) if (count(p, 1) === 1 && p !== me) this.transport.joinPeer(Buffer.from(p, 'hex'))
    for (const p of before) if (count(p, -1) === 0 && p !== me) this.transport.leavePeer(Buffer.from(p, 'hex'))
  }

  // Whether a computer is one I meet even when I only connect through
  // always-on ones.
  _isAlwaysOn (peer) { return this.relays.isRelay(peer) || this._meets.has(peer) }

  _listed (docId) {
    const doc = this.engine.getDoc(docId)
    return doc ? doc._ydoc ? readKept(doc.ydoc) : this.glance(docId).kept : []
  }

  // Where who keeps something may be said: in it, in the folders it's in, in
  // the organization those belong to, and, for the small space of a file
  // shared alone, in the file.
  _saysWho (docId) {
    const inIt = this.shared.isShare(docId) ? [...this.files.values()].filter((e) => e.space === docId).map((e) => e.docId) : []
    const spaces = this._spacesOf(docId)
    const org = spaces.length || this.shared.isFolder(docId) ? this.orgOf(docId) : null
    return [docId, ...spaces, ...(org ? [org] : []), ...inIt]
  }

  // Everyone who keeps it, each once, with where that's said first (on).
  // (Sealed for one reason and in full for another: both.)
  _keptFor (docId) {
    const all = new Map()
    for (const on of this._saysWho(docId)) {
      for (const k of this._listed(on)) {
        const had = all.get(k.key)
        if (!had) all.set(k.key, { ...k, on })
        else if (had.how !== k.how && !had.still) all.set(k.key, { ...(had.how === 'full' ? had : { ...k, on: had.on }), still: 'sealed' })
      }
    }
    return [...all.values()]
  }

  // What an organization's keeps, its folders needn't say too: whoever
  // looks after both takes it off them.
  _saidByOrg (orgId) {
    for (const e of this._inside(orgId)) {
      if (!this.shared.isFolder(e.docId) || !canEdit(this.engine.access(e.docId)?.role)) continue
      const twice = this._listed(e.docId).filter((k) => this.mineMap.has(k.key) && !is(k, 'full') && this._listed(orgId).some((o) => o.key === k.key && (is(o, 'sealed') || !this.uploads.room.away([e.docId]).length)))
      const { ydoc } = this.engine.getDoc(e.docId)
      for (const k of twice) if (!this._listed(orgId).some((o) => o.key === k.key && is(o, 'sealed'))) this._forgetKept(e.docId, k.key)
      if (twice.length) ydoc.transact(() => { for (const k of twice) ydoc.getMap(KEPT).delete(k.key) }, 'local')
    }
  }

  // What an organization's keep, or which folders it has, changed.
  _orgKept (orgId) {
    const doc = this.engine.getDoc(orgId)
    if (!doc || this.stopped || this.files.get(orgId)?.type !== 'org') return
    const { folders, queues } = readOrg(doc.ydoc)
    const kept = readKept(doc.ydoc)
    const now = JSON.stringify([kept, [...folders.keys(), ...queues.keys()].sort()])
    if ((this._orgKeeps.get(orgId) || '[[],[]]') === now) return
    this._orgKeeps.set(orgId, now)
    this._saidByOrg(orgId)
    this._applyRelays(orgId)
    for (const id of [...this.files.keys()]) if (this._spacesOf(id).length || this.shared.isFolder(id)) this._applyRelays(id)
    this._talksHeldSoon()
  }

  // The relays named in the link I came with, or noted in my index, until
  // the file itself has arrived and says.
  _arrived (docId) {
    const doc = this.engine.getDoc(docId)
    // (Asked of every file: one that isn't in memory has arrived.)
    return doc?._ydoc ? Boolean(doc.meta.get('type')) : Boolean(doc && this.store.has(docId) && this.files.get(docId)?.type)
  }

  _fromInvites (docId) {
    return [docId, ...this._spacesOf(docId)].filter((id) => !this._arrived(id)).flatMap((id) => this.files.get(id)?.heldBy || [])
  }

  _relaysFor (docId) { return this._keptFor(docId).filter((k) => is(k, 'sealed')).map((k) => k.key) }

  // The spaces something is in, from the nearest out. (Not my Drive's own.)
  _spacesOf (docId) {
    const out = []
    let up = this.files.get(docId)?.space || this.shared.spaceOf(docId)
    while (up && up !== this.indexId && !out.includes(up)) { out.push(up); up = this.shared.spaceOf(up) }
    return out
  }

  // Who keeps something changed, or where it is did.
  _keptChanged (docId) {
    if (this.files.get(docId)?.type === 'org') { this._orgKept(docId); return }
    const [space] = this._spacesOf(docId)
    if (space && this.shared.isShare(space)) this._applyRelays(space)
    this._applyRelays(docId)
    if (this.shared.isFolder(docId) || this.shared.isShare(docId)) for (const id of [...this.files.keys()]) if (this._spacesOf(id).includes(docId)) this._applyRelays(id)
  }

  // The relay running in this process (a RelayServer), or null to go back
  // to reaching it over the network.
  useLocalRelay (server) {
    const old = this.localRelay
    this.localRelay = server || null
    if (!this.relays) return
    if (old?.key && this.relays.isRelay(old.key) && old.key !== server?.key) {
      this.relays.links.get(old.key)?.socket.destroy()
      this.transport.joinPeer(Buffer.from(old.key, 'hex'))
    }
    if (server?.key && this.relays.isRelay(server.key)) {
      this.transport.leavePeer(Buffer.from(server.key, 'hex'))
      this.relays.links.get(server.key)?.socket.destroy()
      this._connectRelay(Buffer.from(server.key, 'hex'))
    }
  }

  _connectRelay (key) {
    const hex = key.toString('hex')
    if (this.localRelay?.key !== hex) { this.transport.joinPeer(key); return }
    const [mine, theirs] = duplexPair()
    mine.on('close', () => theirs.destroy())
    this.localRelay.accept(theirs)
    this.relays.addConnection(mine, hex)
  }

  _disconnectRelay (key) {
    if (this.localRelay?.key !== key.toString('hex')) this.transport.leavePeer(key)
  }

  // ---- as one myself -----------------------------------------------------------------

  // Takes a space I've been made a member of, by its root secret.
  joinSpace (secret, { title = $t('Shared folder') } = {}) {
    const { docId } = deriveDocKeys(secret)
    this.dismissed.delete(docId)
    if (this.files.get(docId)?.ended) this.files.delete(docId)
    if (!this.files.has(docId)) this.files.set(docId, { docId, secret: secret.toString('base64'), invite: null, type: null, title, owner: null, folderId: null, addedAt: Date.now() })
    this._attached.delete(docId)
    this._attach(this.files.get(docId))
    this._changed()
    return docId
  }

  // Whether a relay has everything here of a file, contents included.
  sealedOn (docId, key) { return Boolean(this.relays?.hasAll(docId, key)) }
}

function readServer (s) {
  return s && isHex64(String(s.userId)) && isHex64(String(s.enc)) ? { userId: s.userId, enc: s.enc, peer: isHex64(String(s.peer)) ? s.peer : null } : null
}
