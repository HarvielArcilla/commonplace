// What happened that's for me: someone @-mentioned me, replied in a thread
// I'm part of, commented on a file I own, a shared folder brought me a file,
// a request arrived or moved on, or a change of mine lost to a newer one
// made at the same time. Kept on
// this computer only (activity.json), newest first, at most MAX_ITEMS. Old
// comments that arrive when a file first syncs aren't news.

import { $t } from '@commonplace/words'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { readThreads, COMMENTS } from '@commonplace/core/threads'
import { PEOPLE } from '@commonplace/core'

const MAX_ITEMS = 300
const GRACE_MS = 60e3
const TOGETHER_MS = 1000 // files that arrive this close together are one piece of news
const ONE_BY_ONE = 3 // unless there are only a few

export class Activity extends EventEmitter {
  constructor (drive) {
    super()
    this.drive = drive
    this.file = path.join(drive.dataDir, 'activity.json')
    let saved = {}
    try { saved = JSON.parse(drive.store.readBeside(this.file).toString('utf8')) } catch {}
    this.items = Array.isArray(saved.items) ? saved.items.slice(0, MAX_ITEMS) : []
    this.known = new Map() // docId -> Set(message id) already seen
    this.watching = new Map() // docId -> stop()
    this.timers = new Map()
    this.arrived = new Map() // folderId + who -> { folderId, by, docIds }
  }

  get me () { return this.drive.identity.userId }

  watch (docId) {
    if (this.watching.has(docId)) return
    const doc = this.drive.engine.getDoc(docId)
    if (!doc) return
    this.known.set(docId, new Set(this._messages(doc.ydoc).map(({ m }) => m.id)))
    const map = doc.ydoc.getMap(COMMENTS)
    const onChange = () => {
      if (this.timers.has(docId)) return
      this.timers.set(docId, setTimeout(() => { this.timers.delete(docId); this._scan(docId) }, 250))
    }
    map.observeDeep(onChange)
    this.watching.set(docId, () => map.unobserveDeep(onChange))
  }

  // Its contents left memory (they're read again when they're back).
  rest (docId) {
    this.watching.delete(docId)
    clearTimeout(this.timers.get(docId))
    this.timers.delete(docId)
    this.known.delete(docId)
  }

  unwatch (docId) {
    this.watching.get(docId)?.()
    this.watching.delete(docId)
    clearTimeout(this.timers.get(docId))
    this.timers.delete(docId)
    this.known.delete(docId)
    const before = this.items.length
    this.items = this.items.filter((i) => i.docId !== docId)
    if (this.items.length !== before) this._save()
  }

  _messages (ydoc) {
    const out = []
    for (const t of readThreads(ydoc)) for (const m of t.messages) if (typeof m.id === 'string') out.push({ t, m })
    return out
  }

  _scan (docId) {
    const doc = this.drive.engine.getDoc(docId)
    const entry = this.drive.files.get(docId)
    const known = this.known.get(docId)
    if (!doc || !entry || !known) return
    const people = doc.ydoc.getMap(PEOPLE)
    const owner = this.drive.engine.access(docId)?.owner || entry.owner?.userId
    const fresh = []
    for (const { t, m } of this._messages(doc.ydoc)) {
      if (known.has(m.id)) continue
      known.add(m.id)
      // (What an AI tool of mine wrote is news to me, or somebody through a
      // browser link of mine.)
      const [ai, guest] = ['ai', 'guest'].map((k) => (m.userId === this.me && typeof m[k] === 'string' ? m[k] : null))
      if ((m.userId === this.me && !ai && !guest) || !(m.at > (entry.addedAt || 0) - GRACE_MS)) continue
      const mine = t.userId === this.me || t.messages.some((x) => x.userId === this.me && x.at <= m.at && x.id !== m.id)
      const kind = guest ? 'comment' : ai ? 'reply' : (m.mentions || []).includes(this.me) ? 'mention' : mine ? 'reply' : owner === this.me ? 'comment' : null
      if (!kind) continue
      fresh.push({
        id: `${docId}:${m.id}`,
        kind,
        docId,
        threadId: t.id,
        by: m.userId,
        byName: String(guest || ai || people.get(m.userId)?.name || entry.names?.[m.userId] || $t('Someone')).slice(0, 40),
        text: String(m.text || '').slice(0, 280),
        at: Math.min(Number(m.at) || Date.now(), Date.now()),
        read: false
      })
    }
    if (fresh.length) this._add(fresh)
  }

  // A shared folder brought me a file. Many at once are one item about the
  // folder ({ count }).
  shared (docId, folderId, by) {
    const key = `${folderId}:${by.userId}`
    if (!this.arrived.has(key)) this.arrived.set(key, { folderId, by, docIds: [] })
    this.arrived.get(key).docIds.push(docId)
    this.arrivedTimer ??= setTimeout(() => this._tellArrived(), TOGETHER_MS)
  }

  // Two of us changed the same thing without knowing of each other's change,
  // and the newer one, not mine, is what counts.
  overruled (docId, { by, byName, at, about }) {
    this._add([{ id: `${docId}:overruled:${about}:${at}`, kind: 'overruled', docId, by, byName, about, at: Math.min(at, Date.now()), read: false }])
  }

  // News worked out from what files say (requests): each told once.
  once (news) {
    const told = new Set(this.items.map((i) => i.id))
    const fresh = news.filter((n) => !told.has(n.id)).map((n) => ({ ...n, at: Math.min(n.at, Date.now()), read: false }))
    if (fresh.length) this._add(fresh)
  }

  _tellArrived () {
    this.arrivedTimer = null
    const at = Date.now()
    const news = []
    for (const [key, { folderId, by, docIds }] of this.arrived) {
      const item = { kind: 'shared', folderId, by: by.userId, byName: by.name || null, at, read: false }
      if (docIds.length > ONE_BY_ONE) news.push({ ...item, id: `${key}:${at}`, docId: folderId, count: docIds.length })
      else for (const docId of docIds) news.push({ ...item, id: `${docId}:shared`, docId })
    }
    this.arrived.clear()
    this._add(news)
  }

  _add (fresh) {
    const ids = new Set(fresh.map((i) => i.id))
    this.items = [...fresh, ...this.items.filter((i) => !ids.has(i.id))].sort((a, b) => b.at - a.at).slice(0, MAX_ITEMS)
    this._save()
    this.emit('new', fresh)
    this.drive._changed()
  }

  list () {
    return this.items
      .filter((i) => i.docId === null || this.drive.files.has(i.docId))
      .map((i) => ({ ...i, title: this.drive.files.get(i.docId)?.title || $t('Untitled'), folderName: i.folderId ? this.drive.files.get(i.folderId)?.title || null : null }))
  }

  unread () { return this.list().filter((i) => !i.read).length }

  markRead (ids = null) {
    const set = ids ? new Set(ids) : null
    let changed = false
    for (const i of this.items) if (!i.read && (!set || set.has(i.id))) { i.read = true; changed = true }
    if (changed) { this._save(); this.drive._changed() }
  }

  _save () {
    try { this.drive.store.writeBeside(this.file, JSON.stringify({ items: this.items })) } catch {}
  }

  destroy () {
    if (this.arrivedTimer) { clearTimeout(this.arrivedTimer); this._tellArrived() }
    for (const stop of this.watching.values()) stop()
    for (const t of this.timers.values()) clearTimeout(t)
    this.watching.clear()
  }
}
