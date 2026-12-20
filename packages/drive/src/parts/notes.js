// Private highlights and notes on files (PDFs now, books later): kept in a
// hidden file in My Drive, so they follow me to each of my computers and
// nobody else sees them. (Shared ones are comment threads on the file
// itself: core/threads.js.)
//
// The notes file: ydoc.getMap('notes'): fileId -> Y.Map(noteId -> {
//   anchor: { kind, page, start, end } (or a book's place), color, quote,
//   text, at, editedAt? })

import crypto from 'node:crypto'
import * as Y from 'yjs'

export const NOTES = 'notes'
const MAX_TEXT = 4000
const COLORS = new Set(['yellow', 'green', 'blue', 'pink'])

export const notesApp = {
  type: 'notes',
  kind: 'notes',
  name: 'My notes',
  description: 'Your private highlights and notes on files.',
  hidden: true,
  schemaVersion: 1,
  exports: [],
  initContent (ydoc) { ydoc.getMap('notesInfo').set('v', 1) },
  preview () { return '' },
  thumbnail () { return null },
  history: { roots: [] }
}

const cleanAnchor = (a) => {
  if (!a || typeof a !== 'object') throw new Error('Where is this note?')
  const out = {}
  for (const [k, v] of Object.entries(a).slice(0, 8)) if (typeof v === 'string' || typeof v === 'number') out[k] = typeof v === 'string' ? v.slice(0, 400) : v
  if (typeof out.kind !== 'string') throw new Error('Where is this note?')
  return out
}

export class Notes {
  // My notes file: the first one in My Drive (made when first needed).
  async _notesDoc (make = true) {
    const mine = [...this.files.values()].filter((e) => e.type === 'notes' && e.space === this.indexId && !e.trashedAt).sort((a, b) => (a.docId < b.docId ? -1 : 1))
    for (const e of mine) {
      const doc = this.engine.getDoc(e.docId)
      if (doc) return doc
    }
    if (!make) return null
    const docId = await this.create('notes', 'My notes')
    return this.engine.getDoc(docId)
  }

  // My notes on a file: [{ id, anchor, color, quote, text, at, editedAt? }].
  async myNotes (fileId) {
    const doc = await this._notesDoc(false)
    const map = doc?.ydoc.getMap(NOTES).get(fileId)
    if (!(map instanceof Y.Map)) return []
    return [...map.entries()].map(([id, n]) => ({ id, ...n })).sort((a, b) => a.at - b.at)
  }

  async addMyNote (fileId, { anchor, color = 'yellow', quote = '', text = '' }) {
    if (!this.files.has(fileId)) throw new Error('That file isn’t in your Drive.')
    const doc = await this._notesDoc()
    const id = crypto.randomBytes(8).toString('hex')
    const note = { anchor: cleanAnchor(anchor), color: COLORS.has(color) ? color : 'yellow', quote: String(quote).slice(0, 1000), text: String(text).slice(0, MAX_TEXT), at: Date.now() }
    doc.ydoc.transact(() => {
      const all = doc.ydoc.getMap(NOTES)
      let map = all.get(fileId)
      if (!(map instanceof Y.Map)) all.set(fileId, (map = new Y.Map()))
      map.set(id, note)
    }, 'local')
    this.emit('notes', fileId)
    return id
  }

  async updateMyNote (fileId, id, { text, color } = {}) {
    const doc = await this._notesDoc(false)
    const map = doc?.ydoc.getMap(NOTES).get(fileId)
    const old = map?.get(id)
    if (!old) throw new Error('That note isn’t here.')
    const next = { ...old, editedAt: Date.now() }
    if (text !== undefined) next.text = String(text).slice(0, MAX_TEXT)
    if (color !== undefined && COLORS.has(color)) next.color = color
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

  _notesChanged (docId) {
    const entry = this.files.get(docId)
    if (entry?.type !== 'notes') return
    for (const fileId of this.engine.getDoc(docId)?.ydoc.getMap(NOTES).keys() || []) this.emit('notes', fileId)
  }
}
