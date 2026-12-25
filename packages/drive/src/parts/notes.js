// Private highlights, notes and bookmarks on files (PDFs and books): kept in a
// hidden file in My Drive, so they follow me to each of my computers and
// nobody else sees them. (Shared ones are comment threads on the file
// itself: core/threads.js.)
//
// The notes file: ydoc.getMap('notes'): fileId -> Y.Map(noteId -> {
//   anchor: { kind, page, start, end } (or a book's place), color, style?,
//   quote, text, at, editedAt? })
// and ydoc.getMap('places'): fileId -> { cfi, progress, at }: where I am in
// a book, which stays mine.
// and ydoc.getMap('reading'): '<day>|<computer>|<file>' -> { title, seconds,
// pages, words, hours: { hour: seconds } }: time spent reading. Each computer
// only writes its own, and adds to it (reading.js).

import { $t } from '@commonplace/words'
import crypto from 'node:crypto'
import * as Y from 'yjs'
import { dayKey } from '@commonplace/calendar/model'

export const NOTES = 'notes'
export const PLACES = 'places'
export const READING = 'reading'
const MAX_TEXT = 4000
const COLORS = new Set(['yellow', 'green', 'blue', 'pink', 'purple', 'orange', 'red', 'teal', 'gray'])
const STYLES = new Set(['highlight', 'marker', 'underline', 'wavy', 'dotted', 'dashed', 'double', 'strike', 'text', 'glow'])

export const notesApp = {
  type: 'notes',
  kind: 'notes',
  name: $t('My notes'),
  description: $t('Your private highlights and notes on files.'),
  hidden: true,
  schemaVersion: 1,
  exports: [],
  initContent (ydoc) { ydoc.getMap('notesInfo').set('v', 1) },
  preview () { return '' },
  thumbnail () { return null },
  history: { roots: [] }
}

const cleanAnchor = (a) => {
  if (!a || typeof a !== 'object') throw new Error($t('The note has no position.'))
  const out = {}
  for (const [k, v] of Object.entries(a).slice(0, 8)) if (typeof v === 'string' || typeof v === 'number') out[k] = typeof v === 'string' ? v.slice(0, 400) : v
  if (typeof out.kind !== 'string') throw new Error($t('The note has no position.'))
  return out
}

export class Notes {
  // My notes file: the first one in My Drive (made when first needed).
  async _notesDoc (make = true) {
    const mine = this.ofType('notes').filter((e) => e.space === this.indexId && !e.trashedAt).sort((a, b) => (a.docId < b.docId ? -1 : 1))
    for (const e of mine) {
      const doc = this.engine.getDoc(e.docId)
      if (doc) return doc
    }
    if (!make) return null
    const docId = await this.create('notes', $t('My notes'))
    return this.engine.getDoc(docId)
  }

  // My notes on a file: [{ id, anchor, color, quote, text, at, editedAt? }].
  async myNotes (fileId) {
    const doc = await this._notesDoc(false)
    const map = doc?.ydoc.getMap(NOTES).get(fileId)
    if (!(map instanceof Y.Map)) return []
    return [...map.entries()].map(([id, n]) => ({ id, ...n })).sort((a, b) => a.at - b.at)
  }

  async addMyNote (fileId, { anchor, color = 'yellow', style = null, quote = '', text = '' }) {
    if (!this.files.has(fileId)) throw new Error($t('This file isn’t in your Drive.'))
    const doc = await this._notesDoc()
    const id = crypto.randomBytes(8).toString('hex')
    const note = { anchor: cleanAnchor(anchor), color: COLORS.has(color) ? color : 'yellow', quote: String(quote).slice(0, 1000), text: String(text).slice(0, MAX_TEXT), at: Date.now() }
    if (STYLES.has(style)) note.style = style
    doc.ydoc.transact(() => {
      const all = doc.ydoc.getMap(NOTES)
      let map = all.get(fileId)
      if (!(map instanceof Y.Map)) all.set(fileId, (map = new Y.Map()))
      map.set(id, note)
    }, 'local')
    this.emit('notes', fileId)
    return id
  }

  async updateMyNote (fileId, id, { text, color, style } = {}) {
    const doc = await this._notesDoc(false)
    const map = doc?.ydoc.getMap(NOTES).get(fileId)
    const old = map?.get(id)
    if (!old) throw new Error($t('This note doesn’t exist.'))
    const next = { ...old, editedAt: Date.now() }
    if (text !== undefined) next.text = String(text).slice(0, MAX_TEXT)
    if (color !== undefined && COLORS.has(color)) next.color = color
    if (style !== undefined && STYLES.has(style)) next.style = style
    doc.ydoc.transact(() => map.set(id, next), 'local')
    this.emit('notes', fileId)
  }

  async removeMyNote (fileId, id) {
    const doc = await this._notesDoc(false)
    const map = doc?.ydoc.getMap(NOTES).get(fileId)
    if (!map?.has(id)) return
    doc.ydoc.transact(() => { map.delete(id); if (!map.size) doc.ydoc.getMap(NOTES).delete(fileId) }, 'local')
    this.emit('notes', fileId)
  }

  // Where I am in a book: { cfi, progress, at } or null.
  async myPlace (fileId) {
    const doc = await this._notesDoc(false)
    return doc?.ydoc.getMap(PLACES).get(fileId) || null
  }

  async setMyPlace (fileId, { cfi, progress = null }) {
    if (!this.files.has(fileId) || typeof cfi !== 'string' || !cfi.startsWith('epubcfi(') || cfi.length > 500) return
    const doc = await this._notesDoc()
    const p = Number(progress)
    doc.ydoc.transact(() => doc.ydoc.getMap(PLACES).set(fileId, { cfi, progress: Number.isFinite(p) ? Math.max(0, Math.min(1, p)) : null, at: Date.now() }), 'local')
  }

  // Some more time spent reading. fileId: a file in the Drive, or null for a
  // book opened from a folder here, which goes by its title.
  async logReading (fileId, { title = '', seconds = 0, pages = 0, words = 0 }, now = new Date()) {
    if (fileId && !this.files.has(fileId)) return
    const some = (n, most) => (Number.isFinite(Number(n)) ? Math.max(0, Math.min(most, Math.round(Number(n)))) : 0)
    const more = { seconds: some(seconds, 3600), pages: some(pages, 5000), words: some(words, 1e6) }
    if (!more.seconds) return
    const name = String(title).replace(/\|/g, ' ').slice(0, 200)
    const doc = await this._notesDoc()
    const key = `${dayKey(now)}|${this.device.id}|${fileId || `here:${name}`}`
    const map = doc.ydoc.getMap(READING)
    const was = map.get(key) || {}
    const hour = now.getHours()
    doc.ydoc.transact(() => map.set(key, {
      title: name,
      ...Object.fromEntries(Object.entries(more).map(([k, n]) => [k, (was[k] || 0) + n])),
      hours: { ...was.hours, [hour]: (was.hours?.[hour] || 0) + more.seconds }
    }), 'local')
  }

  // All of it: [{ day, id, title, seconds, pages, words, hours }].
  async readingLog () {
    const doc = await this._notesDoc(false)
    return [...doc?.ydoc.getMap(READING).entries() || []].flatMap(([key, r]) => {
      const [day, , id] = key.split('|')
      return /^\d{4}-\d\d-\d\d$/.test(day) && id && r && typeof r === 'object' ? [{ ...r, day, id, title: r.title || this.files.get(id)?.title }] : []
    })
  }

  async forgetReading () {
    const doc = await this._notesDoc(false)
    doc?.ydoc.transact(() => doc.ydoc.getMap(READING).clear(), 'local')
  }

  _notesChanged (docId) {
    const entry = this.files.get(docId)
    if (entry?.type !== 'notes') return
    for (const fileId of this.engine.getDoc(docId)?.ydoc.getMap(NOTES).keys() || []) this.emit('notes', fileId)
  }
}
