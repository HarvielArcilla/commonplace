// Uploads that keep their own format (a Word file, a workbook, a deck…),
// shown in the app for that kind of file: read into a document that's only
// for looking at, held in memory and never stored, synced or saved. Working
// on one together makes a document of ours from it (files:convert).

import { META } from '@commonplace/core/container'
import { fileKind } from '@commonplace/drive'
import { decodeFile } from '@commonplace/formats/text-file'
import * as Y from 'yjs'
import { MAX_PACK_BYTES, packFor } from './local-packs.js'
import { viewerFor } from './file-stream.js'
import { viewerKind } from './viewers.js'

const TEXT = { md: 'markdown', markdown: 'markdown', csv: 'sheet', tsv: 'sheet' }
const MAX_TEXT = 8 * 1024 * 1024
const KEPT = 4 // read already, the last few looked at

// Text inside, but shown as what it is (a map, a 3D model, a calendar, mail)
// rather than as its text: such a file is kept as it came.
const WHOLE = new Set(['eml', 'mbox', 'emlx', 'tsv'])
export function shownWhole (name) {
  const { ext } = fileKind(name)
  return Boolean(viewerKind(ext) || viewerFor(ext) || packFor(ext) || WHOLE.has(ext))
}

export class StoredDocs {
  constructor ({ drive, apps }) {
    Object.assign(this, { drive, apps })
    this.read = new Map() // what (docId and version) -> promise of { state, left }
    this.damaged = new Set() // whats that couldn't be read
  }

  _what (docId, st) { return `${docId}|${st.at}|${st.size}` }

  // The kind of document an upload shows as, or null when it's shown some
  // other way (or can't be).
  kindOf (docId) {
    const st = this.drive.describe(docId)?.upload
    if (!st?.ready || this.damaged.has(this._what(docId, st))) return null
    const { ext } = fileKind(st.name)
    if (TEXT[ext]) return st.size <= MAX_TEXT ? TEXT[ext] : null
    // (Jupyter's has a way of being shown already: viewers.js.)
    return ext !== 'ipynb' && st.size <= MAX_PACK_BYTES ? packFor(ext)?.kind || null : null
  }

  // { kind, state, left (what's in it that isn't shown) }; or null.
  async open (docId) {
    const kind = this.kindOf(docId)
    if (!kind) return null
    const st = this.drive.describe(docId).upload
    const what = this._what(docId, st)
    if (!this.read.has(what)) {
      this.read.set(what, this._read(docId, st, kind))
      if (this.read.size > KEPT) this.read.delete(this.read.keys().next().value)
    }
    try { return { kind, ...await this.read.get(what) } } catch (err) {
      this.read.delete(what)
      this.damaged.add(what)
      console.error('[commonplace]', err)
      return null
    }
  }

  async _read (docId, st, kind) {
    const { ext } = fileKind(st.name)
    const bytes = this.drive.uploads.read(docId, MAX_PACK_BYTES)
    const ydoc = new Y.Doc()
    try {
      ydoc.getMap(META).set('title', st.name)
      if (!TEXT[ext]) return await packFor(ext).open(bytes, Y.encodeStateAsUpdate(ydoc))
      const { disk, initContent } = this.apps.get(kind)
      const { text } = decodeFile(bytes)
      ydoc.transact(() => {
        initContent?.(ydoc)
        if (disk.take) disk.take(ydoc, text, ext === 'tsv' ? '\t' : disk.delimiterOf?.(text)); else disk.write(ydoc, text)
      })
      return { state: Y.encodeStateAsUpdate(ydoc), left: null }
    } finally { ydoc.destroy() }
  }
}
