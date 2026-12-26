// What a Drive adds up to: the days I changed things, what takes up the
// space and how near the limits it is, and what got finished. All of it is
// worked out on this computer, from what it has, for me alone.
//
// The days are in my Drive's index (so on each of my computers):
//   index.getMap('days')  "<YYYY-MM-DD>|<computer>" -> { n, files: { docId: n } }
//                         "before" -> { day: [docIds] }, for the time before
//                         this was counted: files made, versions in history
// n counts changes: a stretch of work on one file, until it rests 5 minutes.

import { fileKind } from '../files.js'

const REST_MS = 5 * 60e3
const MOST_FILES = 100 // remembered per day and computer
const HIDDEN = new Set(['share', 'chat', 'talk', 'notes', 'org', 'folder'])
const WEEKS = 12

// A day as people mean it: by this computer's clock and time zone.
export const dayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

export class Summary {
  // I changed a file (called for every keystroke).
  countEdit (docId, now = Date.now()) {
    this._lastEdits ??= new Map()
    const rested = now - (this._lastEdits.get(docId) || 0) > REST_MS
    this._lastEdits.set(docId, now)
    if (!rested || HIDDEN.has(this.files.get(docId)?.type)) return
    const days = this.index.getMap('days')
    const key = `${dayOf(now)}|${this.device.id}`
    const was = days.get(key) || { n: 0, files: {} }
    const files = { ...was.files }
    if (files[docId] || Object.keys(files).length < MOST_FILES) files[docId] = (files[docId] || 0) + 1
    days.set(key, { n: was.n + 1, files })
  }

  // Before days were counted: when I made each file, and the versions in
  // its history that have changes of mine. Looked up once.
  async _daysBefore () {
    const days = this.index.getMap('days')
    if (days.has('before')) return
    const me = this.identity.userId
    const found = {}
    const add = (ms, docId) => { const ids = (found[dayOf(ms)] ??= []); if (!ids.includes(docId) && ids.length < MOST_FILES) ids.push(docId) }
    let n = 0
    for (const e of [...this.files.values()]) {
      if (HIDDEN.has(e.type) || !e.type) continue
      if (e.owner?.userId === me && e.addedAt) add(e.addedAt, e.docId)
      for (const v of this.history.list(e.docId)) if (v.by?.includes(me)) add(v.at, e.docId)
      if (++n % 200 === 0) await new Promise((resolve) => setImmediate(resolve))
    }
    if (!days.has('before')) days.set('before', found)
  }

  // [{ day, n, files: [{ id, n }] }] for the last year, oldest first.
  _days (now) {
    const from = dayOf(now - 371 * 864e5)
    const out = new Map()
    const map = this.index.getMap('days')
    for (const [key, v] of map) {
      if (key === 'before') continue
      const day = key.split('|')[0]
      if (day < from) continue
      const d = out.get(day) || { day, n: 0, files: new Map() }
      d.n += v.n
      for (const [id, k] of Object.entries(v.files || {})) d.files.set(id, (d.files.get(id) || 0) + k)
      out.set(day, d)
    }
    for (const [day, ids] of Object.entries(map.get('before') || {})) {
      if (day >= from && !out.has(day)) out.set(day, { day, n: ids.length, files: new Map(ids.map((id) => [id, 1])) })
    }
    return [...out.values()].map((d) => ({ ...d, files: [...d.files].map(([id, n]) => ({ id, n })).sort((a, b) => b.n - a.n) })).sort((a, b) => (a.day < b.day ? -1 : 1))
  }

  async summary (now = Date.now()) {
    await this._daysBefore()
    const use = this.uploads.usage()
    const p = this.policy
    // What the space goes to, by kind of file.
    const kinds = new Map()
    let trash = 0
    for (const f of use.files) {
      const entry = this.files.get(f.docId)
      if (entry?.trashedAt) trash += f.bytes
      if (HIDDEN.has(f.type) || !f.type) continue
      const app = this.appsByType.get(f.type)
      const holds = f.type === 'file' ? fileKind(f.title).kind : null
      const key = holds ? `file:${holds}` : app?.kind || f.type
      const k = kinds.get(key) || { kind: app?.kind || 'file', holds, name: app?.name || f.type, bytes: 0, files: 0 }
      k.bytes += f.bytes
      k.files++
      kinds.set(key, k)
    }
    const boards = this._boards()
    const finished = [...boards, { work: this._workIn(null) }].flatMap((b) => b.work.finished.map((t) => ({ at: t.at, mine: t.assignee === this.identity.userId })))
    // (Weeks as the last 7 days, the 7 before those, and so on.)
    const weeks = Array.from({ length: WEEKS }, (_, i) => {
      const to = now - (WEEKS - 1 - i) * 7 * 864e5
      const inIt = finished.filter((t) => t.at <= to && t.at > to - 7 * 864e5)
      return { to, all: inIt.length, mine: inIt.filter((t) => t.mine).length }
    })
    return {
      days: this._days(now),
      space: {
        used: use.docs + use.uploads,
        free: use.free,
        keepFree: p.get('keepFreeBytes'),
        others: { used: this._othersBytes() + use.files.filter((f) => !f.mine).reduce((n, f) => n + f.contentBytes, 0), limit: p.get('othersDocsBytes') },
        today: { used: p.spentToday(), limit: p.get('dailyBytes') },
        trash,
        identical: this.uploads.identical().slice(0, 50),
        kinds: [...kinds.values()].filter((k) => k.bytes).sort((a, b) => b.bytes - a.bytes),
        largest: use.files.filter((f) => !HIDDEN.has(f.type) && f.bytes).slice(0, 5).map((f) => ({ docId: f.docId, title: f.title, bytes: f.bytes }))
      },
      files: use.files.filter((f) => f.type && !HIDDEN.has(f.type) && !this.files.get(f.docId)?.trashedAt).length,
      tasks: { weeks, open: boards.reduce((n, b) => n + b.work.total - b.work.done, 0) },
      projects: this.ofType('project').filter((e) => !e.trashedAt).map((e) => {
        const { status, due, doneAt, tasks } = this.project(e.docId) || {}
        return { docId: e.docId, title: e.title, status, due, doneAt, total: tasks?.total || 0, done: tasks?.done || 0 }
      }).filter((x) => x.status)
    }
  }
}
