// Tables that link to records in other files: those files, read beside this
// one and again when they change. changed(): there's something new to draw.

import * as Y from 'yjs'
import { filesBeside, library } from '@commonplace/tables/values'
import { cp, state } from './state.js'

const fileOf = (id) => state.files.find((f) => f.docId === id && f.kind === 'table' && !f.trashedAt && !f.waitingForPeer && f.mayTake !== false)
// The files a table can link to.
export const tableFiles = (but) => state.files.filter((f) => f.docId !== but && fileOf(f.docId)).sort((a, b) => (b.lastChangeAt || 0) - (a.lastChangeAt || 0))

// The files with links to this one in them.
export const linkingHere = async (docId) => { try { return (await cp.backlinks(docId)).map((x) => x.docId).filter(fileOf) } catch { return [] } }

export class TableFiles {
  constructor (docId, ydoc, changed = () => {}) {
    Object.assign(this, { docId, ydoc, changed })
    this.docs = new Map() // id -> { at, ydoc } (ydoc null: it couldn't be read)
    this.lib = library((id) => (id === docId ? ydoc : this.docs.get(id)?.ydoc || null))
    this.onFiles = () => this.look()
    window.addEventListener('commonplace:files', this.onFiles)
  }

  // Read once, and not kept up.
  settle () { window.removeEventListener('commonplace:files', this.onFiles) }

  destroy () { window.removeEventListener('commonplace:files', this.onFiles); this.gone = true; for (const d of this.docs.values()) d.ydoc?.destroy() }

  // This file's reader, with the others beside it as they're known now.
  reader () { this.lib.drop(); return this.lib.of(this.docId) }

  // Reads what it links to, and what those link to, if it's new or changed.
  async look (more = []) {
    if (this.looking) { this.again = true; return this.looking }
    this.looking = this._look(more).finally(() => { this.looking = null; if (this.again && !this.gone) { this.again = false; this.look() } })
    return this.looking
  }

  async _look (more) {
    let fresh = false
    const seen = new Set([this.docId])
    const want = [...filesBeside(this.ydoc), ...more]
    while (want.length && seen.size < 30) {
      const id = want.pop()
      if (seen.has(id)) continue
      seen.add(id)
      const f = fileOf(id)
      const known = this.docs.get(id)
      if (!f) { if (known) { this.docs.delete(id); fresh = true } continue }
      const at = f.lastChangeAt || 0
      if (known?.at !== at) {
        let ydoc = null
        try { ydoc = new Y.Doc(); Y.applyUpdate(ydoc, await cp.docState(id)) } catch { ydoc = null }
        if (this.gone) return
        this.docs.set(id, { at, ydoc })
        known?.ydoc?.destroy()
        fresh = true
      }
      const doc = this.docs.get(id).ydoc
      if (doc) want.push(...filesBeside(doc))
    }
    if (fresh) this.changed()
  }
}
