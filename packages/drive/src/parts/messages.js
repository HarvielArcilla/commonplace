// Messages: conversations with one person or a few, beside the chats of
// shared folders (chat.js), all in one list.
//
// A conversation is a small space of its own (type 'talk') holding a chat
// (core/chat.js): whoever began it owns it, everyone else is a viewer, and in
// a chat viewers write too. So it syncs, waits and is kept by always-on
// computers like any file, and only the people in it can read it.
//
// With one person, nothing has to be sent to begin. Its secret is worked out
// from the two people's encryption keys and who begins it, which only those
// two can do. So the other's computer knows which conversations could turn
// up from anyone they share something with, and takes it when it does: from
// the person, or from an always-on computer both use (relay-client.js
// lookFor). Someone they share nothing with, or blocked, can't reach them.
// If both begin one, or only the other one can wait on an always-on
// computer, there are two, and they're read as one.
//
// People are added to a group by its owner, who sends each of them its
// secret in their conversation with them. Anyone else comes in by a link.

import crypto from 'node:crypto'
import { $t, listed } from '@commonplace/words'
import { canManage, deriveDocKeys } from '@commonplace/core'
import { chatReaction, initChat, isChatDoc, readChat, readChatNotes, readReactions, chatPicture, chatPlace } from '@commonplace/core/chat'
import { KEPT } from './always-on.js'

const TALKS = 'talks' // in my index: conversation -> { seen, hidden }, and my choices
const RECEIPTS = '!receipts'
const PHOTOS = '!photos' // the folder photos sent from outside my Drive are in
const MOST_GOT = 8 // people in a conversation where each says what arrived
const NOTE_IDS = 100 // in one entry
const TEND_MS = 800
const LOOK_AGAIN_MS = 1500
const MOST_STRANGE = 500
const PERSON = 'p:' // a conversation with one person: this and their ID

export const talkApp = {
  type: 'talk',
  kind: 'talk',
  name: $t('Conversation'),
  description: $t('Messages between a few people.'),
  hidden: true, // shown in Messages, not as a file
  schemaVersion: 1,
  initContent (ydoc) { initChat(ydoc) },
  preview () { return '' },
  thumbnail () { return null },
  history: { roots: [] }
}

const tail = (id) => id.split('.')[1]

// The secret of the conversation `from` begins with `to`.
const pairSecret = (shared, from, to) => Buffer.from(crypto.hkdfSync('sha256', shared, Buffer.alloc(0), `commonplace/v1/talk|${from}|${to}`, 32))

export class Messages {
  _watchMessages () {
    this._talksUnknown = new Set() // files others have that I don't know of
    this._talksExpected = new Map() // docId -> { userId, secret }: conversations that may turn up
    this._talksTold = new Map() // docId -> how many messages of others have been told about
    this._talksTending = new Map()
    this.engine.on('unknown', (docId) => this._maybeTalk(docId))
    this.engine.on('members', (docId) => { this._expectSoon(); if (this.files.get(docId)?.type === 'org') this._talksHeldSoon() })
  }

  // (What's here already has been told about.)
  _talkOpened (docId) {
    this._talksTold.set(docId, this._othersIn(docId))
    this._tendTalkSoon(docId)
  }

  _stopMessages () { clearTimeout(this._expectTimer); clearTimeout(this._heldTimer); for (const t of this._talksTending.values()) clearTimeout(t) }

  // ---- who -------------------------------------------------------------------------

  // Everyone I share something with: Map(userId -> { userId, name, encs }).
  _contacts () {
    const out = new Map()
    const servers = new Set()
    for (const e of this.files.values()) {
      if (e.space || e.ended) continue
      const doc = this.engine.getDoc(e.docId)
      if (!doc?.members.exists) continue
      for (const k of this._listed(e.docId)) if (k.server) servers.add(k.server)
      for (const m of doc.members.detailed()) {
        if (m.userId === this.identity.userId || !m.enc) continue
        const had = out.get(m.userId)
        if (had) had.encs.add(m.enc); else out.set(m.userId, { userId: m.userId, in: e.docId, encs: new Set([m.enc]) })
      }
    }
    for (const id of servers) out.delete(id)
    return out
  }

  // Who I can write to: [{ userId, name }], by name.
  peopleToMessage () {
    return [...this._contacts().values()].filter((c) => !this.policy.isBlocked(c.userId))
      .map((c) => ({ userId: c.userId, name: this._nameIn(c.in, c.userId) }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  }

  // ---- conversations that turn up ----------------------------------------------------

  _expectSoon (ms = 1000) {
    this._expectTimer ??= setTimeout(() => { this._expectTimer = null; this._expect() }, ms)
    this._expectTimer.unref?.()
  }

  _expect () {
    const me = this.identity.userId
    const contacts = this._contacts()
    const sig = [...contacts.values()].map((c) => `${c.userId}:${[...c.encs].sort()}`).sort().join() + this.identity.encPublic
    if (sig !== this._expectedAt) {
      this._talksExpected = new Map([...contacts.values()].flatMap((c) => [...c.encs].flatMap((enc) => this.identity.sharedWith(enc)).map((shared) => {
        const secret = pairSecret(shared, c.userId, me)
        return [deriveDocKeys(secret).docId, { userId: c.userId, secret }]
      })))
    }
    this._expectedAt = sig
    const strange = [...this._talksUnknown]
    this._talksUnknown.clear()
    for (const id of strange) if (this._talksExpected.has(id)) this._maybeTalk(id)
    this.relays?.lookFor(new Map([...this._talksExpected].filter(([id, c]) => !this.files.has(id) && !this.policy.isBlocked(c.userId)).map(([id, c]) => [id, c.secret])))
  }

  // Someone's computer, or a relay, has a file I don't. If it's one that a
  // person I know could have begun with me, it's taken.
  _maybeTalk (docId, relay = null) {
    if (this.files.has(docId)) return
    const c = this._talksExpected.get(docId)
    if (!c) {
      // (From someone I've only just met, perhaps: seen when I look again.)
      if (this._talksUnknown.size < MOST_STRANGE) this._talksUnknown.add(docId)
      this._expectSoon(LOOK_AGAIN_MS)
      return
    }
    if (this.policy.isBlocked(c.userId)) return
    this._addTalk(c.secret, { with: c.userId, heldBy: relay ? [relay] : [] })
  }

  _addTalk (secret, more = {}) {
    const { docId } = deriveDocKeys(secret)
    if (this.files.has(docId)) return docId
    this.dismissed.delete(docId)
    this.files.set(docId, { docId, secret: secret.toString('base64'), invite: null, type: 'talk', title: null, owner: null, folderId: null, addedAt: Date.now(), ...more })
    this._attach(this.files.get(docId))
    this._changed()
    return docId
  }

  // ---- held by an organization's always-on computers ------------------------------------

  // Those of the organizations all these people and I are in: relay key ->
  // { name, org }. They hold messages between them sealed, whether they're
  // relays or servers there: nobody gives them the conversation's key, and
  // the organization's admins can't read it.
  _orgsHolding (userIds) {
    const out = new Map()
    for (const { docId } of this._orgEntries()) {
      const members = this.engine.membership(docId)
      if (!this.engine.access(docId)?.role || !userIds.length || !userIds.every((u) => members?.member(u))) continue
      for (const k of this._listed(docId)) out.set(k.key, { name: k.name, org: docId })
    }
    return out
  }

  // Whoever owns a conversation keeps the list of them right.
  _tendHeld (docId) {
    const { ydoc } = this.engine.getDoc(docId)
    const map = ydoc.getMap(KEPT)
    const want = this._orgsHolding(this._talkPeople(docId).map((m) => m.userId))
    const gone = this._listed(docId).filter((k) => k.org && !want.has(k.key))
    const fresh = [...want].filter(([key]) => !map.has(key))
    if (!gone.length && !fresh.length) return
    for (const k of gone) this.relays?.forget(docId, k.key)
    ydoc.transact(() => {
      for (const k of gone) map.delete(k.key)
      for (const [key, { name, org }] of fresh) map.set(key, { how: 'sealed', name, by: this.identity.userId, at: Date.now(), org })
    }, 'local')
  }

  // Everyone in an organization stays in touch with its computers, to hear
  // of conversations that begin there; and mine are held where they should be.
  _talksHeldSoon () {
    this._heldTimer ??= setTimeout(() => {
      this._heldTimer = null
      this.relays?.stayWith([...new Set(this._orgEntries().filter((e) => !e.guest && this._shouldSync(e) && this.engine.access(e.docId)?.role).flatMap((e) => this._listed(e.docId).map((k) => k.key)))])
      for (const e of this.ofType('talk')) if (!e.ended) this._tendTalkSoon(e.docId)
    }, 200)
    this._heldTimer.unref?.()
  }

  // ---- which file ------------------------------------------------------------------------

  _talkDoc (docId) {
    const doc = this.files.get(docId)?.type === 'talk' ? this.engine.getDoc(docId) : null
    return doc && isChatDoc(doc.ydoc) ? doc : null
  }

  // The files of a conversation: one for a group, up to two with one person.
  _talkFiles (id) {
    if (String(id).startsWith(PERSON)) return this.ofType('talk').filter((e) => e.with === id.slice(PERSON.length)).map((e) => e.docId)
    return this.files.get(id)?.type === 'talk' ? [id] : []
  }

  // Where to write to one person: a file an always-on computer keeps, if one
  // does or could; else any there is; else a new one.
  _pairFile (userId) {
    const files = this._talkFiles(PERSON + userId).filter((id) => this._talkDoc(id) && this.engine.access(id)?.role)
    // (Stopped halfway through beginning it: they're let in now.)
    for (const id of files) {
      const enc = this.engine.access(id).owns && !this.engine.membersDetailed(id).some((m) => m.userId === userId) && this._encOf(userId)
      if (enc) this.engine.addMember(id, { userId, role: 'viewer', enc })
    }
    const kept = files.find((id) => this._relaysFor(id).length)
    if (kept) return kept
    const mine = files.find((id) => this.engine.access(id).owns)
    const could = [...this.mineMap.values()].some((m) => m.forNew !== false) || this._orgsHolding([userId]).size > 0
    if (mine || (files.length && !could)) return mine || files[0]
    const contact = this._contacts().get(userId)
    const [enc] = [this._encOf(userId), ...(contact?.encs || [])].filter(Boolean)
    if (!enc) { if (files.length) return files[0]; throw new Error($t('You can message people you share a file, folder or organization with. Invite anyone else with a link.')) }
    const me = this.identity.userId
    const secret = pairSecret(this.identity.sharedWith(enc)[0], me, userId)
    const { docId } = deriveDocKeys(secret)
    if (this.files.has(docId)) return docId
    this._newSpace('talk', '', { secret, more: { with: userId, names: { [userId]: this._nameIn(contact?.in || docId, userId) } } })
    this.engine.addMember(docId, { userId, role: 'viewer', enc })
    return docId
  }

  // ---- reading ----------------------------------------------------------------------------

  _talkPeople (docId) {
    return this.engine.membersDetailed(docId).filter((m) => m.userId !== this.identity.userId && !this._listed(docId).some((k) => k.server === m.userId))
  }

  _nameOf (userId, files) {
    for (const id of files) { const n = this.files.get(id)?.names?.[userId] || this.engine.getDoc(id)?.ydoc.getMap('people').get(userId)?.name; if (n) return n }
    const c = this._contacts().get(userId)
    return this._nameIn(c?.in || files[0], userId)
  }

  // Messages of others there, deleted ones too: how much there is to read.
  _othersIn (docId) {
    const doc = this.engine.getDoc(docId)
    if (!doc || !isChatDoc(doc.ydoc)) return 0
    const me = this.identity.userId
    let n = 0
    for (const [id, v] of doc.ydoc.getMap('chat').entries()) if (typeof v?.text === 'string' && !v.replaces && !id.startsWith(me) && !this.policy.isBlocked(id.split('.')[0])) n++
    return n
  }

  _myTalk (id) { const v = this.index.getMap(TALKS).get(id); return v && typeof v === 'object' ? v : {} }
  _setMyTalk (id, patch) { this.index.getMap(TALKS).set(id, { ...this._myTalk(id), ...patch }); this._changed() }

  _chatFiles (id) { return this.shared.isFolder(id) ? this._chatsOf(id).map((d) => d.docId) : this._talkFiles(id) }
  _othersOf (id) { return this._chatFiles(id).reduce((n, f) => n + this._othersIn(f), 0) }

  // Whether people see when I've read their messages. (Off until chosen.)
  get readReceipts () { return this.index.getMap(TALKS).get(RECEIPTS) === true }
  setReadReceipts (on) { this.index.getMap(TALKS).set(RECEIPTS, Boolean(on)) }

  // Every conversation, the latest first: [{ id, kind: 'person' | 'group' |
  // 'folder', title, people: [{ userId, name }], last, unread, online }].
  talks () {
    const ids = new Map()
    for (const e of this.ofType('talk')) if (!e.ended) ids.set(e.with ? PERSON + e.with : e.docId, e.with ? 'person' : 'group')
    for (const f of this.ofType('folder')) if (this._chatsOf(f.docId).length) ids.set(f.docId, 'folder')
    return [...ids].map(([id, kind]) => this._describeTalk(id, kind)).filter((t) => t && !(this._myTalk(t.id).hidden >= t.others))
      .sort((a, b) => (b.last?.at || b.at) - (a.last?.at || a.at))
  }

  _describeTalk (id, kind) {
    const files = this._chatFiles(id)
    if (kind === 'person' && this.policy.isBlocked(id.slice(PERSON.length))) return null
    const messages = this._messagesIn(files)
    const last = messages.at(-1)
    const people = kind === 'person' ? [{ userId: id.slice(PERSON.length), name: this._nameOf(id.slice(PERSON.length), files) }]
      : (kind === 'folder' ? this.engine.membersDetailed(id).filter((m) => m.userId !== this.identity.userId) : this._talkPeople(id)).map((m) => ({ userId: m.userId, name: this._nameIn(id, m.userId) }))
    const others = this._othersOf(id)
    const online = new Set((kind === 'folder' ? [id] : files).flatMap((f) => this.engine.status(f)?.peers.map((p) => p.userId) || []))
    return {
      id,
      kind,
      title: kind === 'person' ? people[0].name : this.engine.getDoc(id)?.ydoc.getMap('meta').get('title') || (kind === 'folder' || !this._talkDoc(id) ? this.files.get(id)?.title : '') || (people.length ? listed(people.map((p) => p.name)) : $t('New group')),
      people: people.map((p) => ({ ...p, online: online.has(p.userId) })),
      last: last ? { text: last.text || (last.file?.picture ? $t('Photo') : last.file?.title) || '', name: last.name, mine: last.mine, at: last.at } : null,
      at: Math.max(0, ...files.map((f) => this.files.get(f)?.addedAt || 0)),
      others,
      unread: Math.max(0, others - (this._myTalk(id).seen || 0)),
      owns: kind === 'group' && canManage(this.engine.access(id)?.role)
    }
  }

  // Messages as they're shown: with what each answers, and the reactions to it.
  _dressed (messages, files, nameOf) {
    const me = this.identity.userId
    const reactions = readReactions(files.map((f) => this.engine.getDoc(f)?.ydoc).filter((d) => d && isChatDoc(d)))
    const byId = new Map(messages.map((m) => [m.id, m]))
    return messages.map((m) => {
      const marks = (reactions.get(m.id) || []).map(({ mark, by }) => ({ mark, by: by.filter((u) => u === me || !this.policy.isBlocked(u)) })).filter((r) => r.by.length)
      const to = m.to && byId.get(m.to)
      return { ...m, ...(m.to ? { to: to ? { id: to.id, name: to.mine ? null : to.name, text: to.text.slice(0, 200) || to.file?.title || '' } : { id: m.to, gone: true } } : {}), ...(marks.length ? { marks: marks.map((r) => ({ mark: r.mark, n: r.by.length, mine: r.by.includes(me), names: r.by.slice(0, 20).map((u) => (u === me ? $t('You') : nameOf(u))) })) } : {}) }
    })
  }

  _messagesIn (files) {
    const me = this.identity.userId
    return files.flatMap((f) => { const doc = this.engine.getDoc(f); return doc && isChatDoc(doc.ydoc) ? readChat(doc.ydoc).map((m) => ({ ...m, chatId: f, mine: m.userId === me })) : [] })
      .filter((m) => m.mine || !this.policy.isBlocked(m.userId))
      .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))
  }

  // One conversation: what _describeTalk says, its messages, and how mine
  // stand: { state: 'read' | 'delivered' | 'held' | 'waiting', who, by } for
  // each. 'delivered' to someone only when they've said so themselves.
  readTalk (id) {
    const kind = String(id).startsWith(PERSON) ? 'person' : this.shared.isFolder(id) ? 'folder' : 'group'
    const files = this._chatFiles(id)
    if (kind === 'group' && !files.length) return null
    const talk = this._describeTalk(id, kind)
    if (!talk) return null
    const messages = this._messagesIn(files)
    const small = kind !== 'folder' && talk.people.length > 0 && talk.people.length < MOST_GOT
    const said = small ? this._saidIn(files) : null
    return {
      ...talk,
      messages: this._dressed(messages, files, (u) => this._nameIn(files.find((f) => this.engine.membersDetailed(f).some((x) => x.userId === u)) || files[0], u)).map((m) => ({ ...m, ...(m.file?.picture ? { file: { ...m.file, picture: { w: m.file.picture.w, h: m.file.picture.h } } } : {}), ...(m.mine && said ? this._standing(m, talk.people, said) : {}) })),
      left: files.flatMap((f) => { const doc = this.engine.getDoc(f); return doc ? readChatNotes(doc.ydoc).filter((n) => n.left).map((n) => ({ name: this._nameIn(f, n.userId), at: n.at })) : [] }),
      canWrite: kind === 'person' ? true : kind === 'folder' ? Boolean(this.engine.access(id)?.role) : Boolean(this.engine.access(id)?.role && this._talkDoc(id)),
      arriving: kind === 'group' && !this._talkDoc(id)
    }
  }

  // What each person says has arrived and been read: 'got <userId>' -> Set.
  _saidIn (files) {
    const said = new Map()
    const add = (what, userId, ids) => { const k = `${what} ${userId}`; if (!said.has(k)) said.set(k, new Set()); for (const x of ids || []) said.get(k).add(x) }
    for (const f of files) for (const n of readChatNotes(this.engine.getDoc(f).ydoc)) { add('got', n.userId, n.got); add('got', n.userId, n.read); add('read', n.userId, n.read) }
    return said
  }

  _standing (m, people, said) {
    const has = (what) => people.filter((p) => said.get(`${what} ${p.userId}`)?.has(tail(m.id)))
    const [got, read] = [has('got'), has('read')]
    if (read.length === people.length) return { state: 'read' }
    if (got.length === people.length) return { state: 'delivered' }
    const place = chatPlace(this.engine.getDoc(m.chatId).ydoc, m.id)
    const relay = place && this.relays?.holds(m.chatId, place)
    const waitsFor = people.filter((p) => !got.includes(p)).map((p) => p.name)
    if (relay) return { state: 'held', by: this._keptFor(m.chatId).find((k) => k.key === relay)?.name || $t('An always-on computer'), who: listed(waitsFor) }
    return { state: 'waiting', who: listed(waitsFor) }
  }

  // ---- writing ---------------------------------------------------------------------------------

  // Sends a message, or changes one of mine (replaces: its id; an empty text
  // deletes it for everyone). to: the one it answers. file: { docId, role }: something of mine to
  // give the people in it. Returns the message's id.
  async sendMessage (id, text, { replaces = null, to = null, file = null } = {}) {
    if (this.shared.isFolder(id)) return this.sendChat(id, text, { replaces, to })
    const files = this._talkFiles(id)
    const at = replaces ? files.find((f) => this._talkDoc(f)?.ydoc.getMap('chat').has(replaces)) : String(id).startsWith(PERSON) ? this._pairFile(id.slice(PERSON.length)) : files[0]
    if (!at) throw new Error(replaces ? $t('This message doesn’t exist.') : $t('This conversation doesn’t exist.'))
    this._sayGot(at) // (so that an answer never comes before word that what it answers arrived)
    const sent = this.engine.sendChat(at, { text, name: this.identity.name, replaces, to, file: file ? this._fileFor(file) : null })
    this.emit('chat', id)
    return sent
  }

  // Reacts to a message, or takes the reaction back.
  react (id, messageId, mark) {
    const files = this._chatFiles(id)
    const m = this._messagesIn(files).find((x) => x.id === messageId)
    if (!m) throw new Error($t('This message doesn’t exist.'))
    // (Between two people each writes in their own file.)
    const at = String(id).startsWith(PERSON) ? this._pairFile(id.slice(PERSON.length)) : m.chatId
    const had = (readReactions(files.map((f) => this.engine.getDoc(f)?.ydoc).filter(Boolean)).get(messageId) || []).some((r) => r.mark === mark && r.by.includes(this.identity.userId))
    this.engine.addToChat(at, chatReaction(messageId, mark, had))
    this.emit('chat', id)
  }

  // A link to a file for the people in a conversation. (Only they see it:
  // it's in there and nowhere else.)
  _fileFor ({ docId, role = 'viewer' }) {
    const f = this.files.get(docId)
    if (!f || !this.engine.access(f.space && f.space !== this.indexId ? f.space : docId)) throw new Error($t('This file doesn’t exist.'))
    const picture = f.type === 'file' && chatPicture(this.uploads._current(docId)?.thumb)
    return { invite: this.invite(docId, role, { note: $t('Sent in a message') }), title: f.title, type: f.type, ...(picture ? { picture } : {}) }
  }

  // A photo in a conversation, as it looks there (a data URL). Asked for as
  // each comes into view: the messages themselves come without.
  talkPicture (id, messageId) { return this._messagesIn(this._chatFiles(id)).find((m) => m.id === messageId)?.file?.picture?.src || null }

  // Sends a photo that's on this computer and not in my Drive. It goes in a
  // folder for those.
  async sendPhoto (id, filePath, text = '', to = null) {
    let folderId = this.index.getMap(TALKS).get(PHOTOS)
    if (!this.folders.has(folderId)) this.index.getMap(TALKS).set(PHOTOS, folderId = this.createFolder($t('Sent photos')))
    const docId = await this.upload(filePath, { folderId })
    return this.sendMessage(id, text, { to, file: { docId, role: 'viewer' } })
  }

  // Takes a file someone sent into my Drive. Returns its id.
  async openSentFile (id, messageId) {
    const m = this._messagesIn(this._chatFiles(id)).find((x) => x.id === messageId)
    if (!m?.file) throw new Error($t('This message doesn’t exist.'))
    return this.join(m.file.invite)
  }

  markTalkRead (id) {
    const others = this._othersOf(id)
    if ((this._myTalk(id).seen || 0) < others) this._setMyTalk(id, { seen: others })
    if (this.readReceipts && !this.shared.isFolder(id)) for (const f of this._talkFiles(id)) this._noteTalk(f, 'read')
  }

  // Out of the list until there's something new in it.
  hideTalk (id) { this._setMyTalk(id, { hidden: this._othersOf(id), seen: this._othersOf(id) }) }

  // ---- groups ------------------------------------------------------------------------------------

  createGroup (title, userIds = []) {
    const docId = this._newSpace('talk', String(title || '').trim().slice(0, 80))
    this.addToGroup(docId, userIds)
    return docId
  }

  addToGroup (id, userIds) {
    const contacts = this._contacts()
    const secret = this.files.get(id)?.secret
    if (!secret || !canManage(this.engine.access(id)?.role)) throw new Error($t('Only the person who started this group can add people.'))
    for (const userId of new Set(userIds)) {
      const enc = this._encOf(userId) || [...(contacts.get(userId)?.encs || [])][0]
      if (!enc || this.policy.isBlocked(userId)) continue
      if (!this.engine.membersDetailed(id).some((m) => m.userId === userId)) this.engine.addMember(id, { userId, role: 'viewer', enc })
      const pair = this._pairFile(userId)
      this._patch(id, { names: { ...this.files.get(id).names, [userId]: this._nameOf(userId, [pair]) } })
      this.engine.addToChat(pair, { join: { secret, title: this.files.get(id).title || '' }, at: Date.now() })
    }
    this._changed()
  }

  // A link anyone can join with: how to write to someone I share nothing with.
  inviteToGroup (id) { return this.invite(id, 'viewer', { expiresIn: 7 * 864e5 }) }

  removeFromGroup (id, userId) { this.engine.removeMember(id, userId, { after: 'keep' }); this._changed() }

  async leaveGroup (id) {
    const doc = this._talkDoc(id)
    if (doc && this.engine.access(id)?.role) this.engine.addToChat(id, { left: true, at: Date.now() })
    // (A moment for that to reach someone; it's also with any relay.)
    await new Promise((resolve) => setTimeout(resolve, 500))
    this.dismissed.set(id, { at: Date.now(), folderId: null })
    await this.remove(id, { dismiss: false })
  }

  // ---- after something changed -----------------------------------------------------------------------

  _tendTalkSoon (docId) {
    if (this._talksTending.has(docId)) return
    const t = setTimeout(() => { this._talksTending.delete(docId); try { this._tendTalk(docId) } catch (err) { this.emit('error', err) } }, TEND_MS)
    t.unref?.()
    this._talksTending.set(docId, t)
  }

  _tendTalk (docId) {
    const doc = this._talkDoc(docId)
    if (!doc || !this.engine.access(docId)?.role) return
    const entry = this.files.get(docId)
    const id = entry.with ? PERSON + entry.with : docId
    const manage = canManage(this.engine.access(docId)?.role)
    for (const n of readChatNotes(doc.ydoc)) {
      if (n.userId === this.identity.userId || this.policy.isBlocked(n.userId)) continue
      if (n.join && entry.with) this._joinGroup(n.join)
      if (n.left && manage && this.engine.membersDetailed(docId).some((m) => m.userId === n.userId)) this.engine.removeMember(docId, n.userId, { after: 'keep' })
    }
    if (manage) this._tendHeld(docId)
    this._sayGot(docId)
    const others = this._othersIn(docId)
    const told = this._talksTold.get(docId) || 0
    this._talksTold.set(docId, others)
    if (others > told) {
      const m = this._messagesIn([docId]).filter((x) => !x.mine).at(-1)
      if (m) this.emit('message', { id, title: entry.with ? '' : this._describeTalk(docId, 'group')?.title || '', name: m.name || this._nameOf(m.userId, [docId]), text: m.text || (m.file?.picture ? $t('Photo') : m.file?.title) || '' })
    }
  }

  _sayGot (docId) { const n = this._talkPeople(docId).length; if (n && n < MOST_GOT) this._noteTalk(docId, 'got') }

  _joinGroup ({ secret, title }) {
    const s = Buffer.from(String(secret || ''), 'base64')
    if (s.length !== 32) return
    const { docId } = deriveDocKeys(s)
    if (!this.files.has(docId) && !this.dismissed.has(docId)) this._addTalk(s, { title: String(title || '').slice(0, 80) || null })
  }

  // Says which messages of others are here ('got') or read, those not said
  // of yet. Only ever of what this computer has.
  _noteTalk (docId, what) {
    const doc = this._talkDoc(docId)
    if (!doc || !this.engine.access(docId)?.role) return
    const me = this.identity.userId
    const said = new Set(readChatNotes(doc.ydoc).filter((n) => n.userId === me).flatMap((n) => n[what] || []))
    const ids = readChat(doc.ydoc).filter((m) => m.userId !== me && !this.policy.isBlocked(m.userId)).map((m) => tail(m.id)).filter((x) => !said.has(x))
    for (let i = 0; i < ids.length; i += NOTE_IDS) this.engine.addToChat(docId, { [what]: ids.slice(i, i + NOTE_IDS), at: Date.now() })
  }

  _talkChanged (docId) {
    const entry = this.files.get(docId)
    if (entry?.type !== 'talk') return
    this._tendTalkSoon(docId)
    this.emit('chat', entry.with ? PERSON + entry.with : docId)
  }
}
