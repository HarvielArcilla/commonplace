// The rows behind a dashboard's tiles (@commonplace/dashboard/rows), read
// from their files: each file once however many tiles read it, and again only
// when it has changed.

import * as Y from 'yjs'
import { PARTS, ofWords, rowsOf } from '@commonplace/dashboard/rows'
import { keepCards } from '@commonplace/tasks/where'
import { state, cp } from './state.js'
import { TableFiles } from './table-files.js'

const isData = (f) => f.kind === 'file' && f.thumb?.kind === 'data'
export const canChart = (f) => !f.trashedAt && !f.waitingForPeer && f.supported !== false && f.mayTake !== false && (Object.hasOwn(PARTS, f.kind) || isData(f))
const fileOf = (id) => state.files.find((f) => f.docId === id && !f.trashedAt)

async function open (f) {
  const ydoc = new Y.Doc()
  Y.applyUpdate(ydoc, await cp.docState(f.docId))
  if (f.kind === 'project') {
    const cards = new Y.Doc()
    Y.applyUpdate(cards, await cp.work('cards', f.docId))
    keepCards(ydoc, cards)
  }
  return ydoc
}

// What can be charted in a file: [{ part, what }].
export async function partsOf (f) {
  if (isData(f)) return (await cp.tableNames({ docId: f.docId })).map((what, n) => ({ part: { type: 'data', n }, what }))
  const ydoc = await open(f)
  try { return PARTS[f.kind](ydoc) } finally { ydoc.destroy() }
}

export class Sources {
  constructor () { this.files = new Map() } // id -> { at, parts: Map(part -> promise of rows) }

  // Whether a tile's rows may have changed since they were last read.
  stale (from) { const f = fileOf(from?.file); return Boolean(f) && this.files.get(f.docId)?.at !== (f.lastChangeAt || 0) }

  // { rows: { cols, rows } }, or { away: 'gone' (not in its file any more) |
  // 'none' (you haven't its file) | why it couldn't be read }.
  async read (from) {
    const f = from && fileOf(from.file)
    if (!f || !canChart(f)) return { away: 'none' }
    const at = f.lastChangeAt || 0
    let known = this.files.get(f.docId)
    if (known?.at !== at) { known = { at, ydoc: null, parts: new Map() }; this.files.set(f.docId, known) }
    const key = JSON.stringify(from.part)
    if (!known.parts.has(key)) known.parts.set(key, this._rows(f, known, from.part))
    try {
      const rows = await known.parts.get(key)
      return rows ? { rows } : { away: 'gone' }
    } catch (err) {
      if (this.files.get(f.docId) === known) known.parts.delete(key) // (tried again next time)
      return { away: err.message }
    }
  }

  async _rows (f, known, part) {
    if (part?.type === 'data') { const words = await cp.tableRows({ docId: f.docId }, part.n); return words && ofWords(words) }
    known.ydoc ||= open(f)
    const names = new Map((f.members || []).map((m) => [m.userId, m.name]))
    const ydoc = await known.ydoc
    if (f.kind !== 'table') return rowsOf(ydoc, part, { names })
    // (With the files its links go to beside it.)
    known.beside ||= (async () => { const b = new TableFiles(f.docId, ydoc); await b.look(); const r = b.reader(); b.settle(); return r })()
    return rowsOf(ydoc, part, { names, records: await known.beside })
  }

  // Files no tile reads any more are let go of.
  keep (ids) { for (const id of [...this.files.keys()]) if (!ids.has(id)) this.files.delete(id) }
}
