// commonNotebook data model, on top of the file's Y.Doc. No DOM code.
//
//   ydoc.getMap('cells')   id -> Y.Map {
//     type:    'code' | 'markdown' | 'raw' | 'front' (what a .Rmd or .qmd
//              says of itself first, which stays first)
//     text:    Y.Text
//     z:       where it is among the others
//     outputs: what it gave back when it was last run, as Jupyter keeps
//              them (outputs.js says what each is)
//     count:   which run that was, or null
//     lang:    a cell's own language, if it isn't the notebook's (.Rmd, .qmd)
//     head:    what its first line says of it there ("r plot, echo=FALSE")
//     pictures: pictures pasted into its words: { name: data URL }
//   }
//   ydoc.getMap('notebook') { lang, kernel }: its language, and the name of
//                             what ran it
//
// Each cell is its own map, so people writing in different cells never
// collide. Code runs on the computer of whoever runs it; what it gives back
// is part of the notebook, for everyone.

import { $t } from '@commonplace/words'
import { mapAt, mapsIn } from '@commonplace/core/maps'
import { newId } from '@commonplace/core/ids'
import * as Y from 'yjs'

export const CELLS = 'cells'
export const NOTEBOOK = 'notebook'

export const cellsMap = (ydoc) => ydoc.getMap(CELLS)
export const cellIds = (ydoc) => mapsIn(cellsMap(ydoc)).map(([id, c]) => [c.get('z') || 0, id]).sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1)).map((x) => x[1])
export function readCell (ydoc, id) { const c = mapAt(cellsMap(ydoc), id); return c ? { id, type: c.get('type'), text: String(c.get('text') ?? ''), outputs: Array.isArray(c.get('outputs')) ? c.get('outputs') : [], count: c.get('count') ?? null, lang: c.get('lang') || null, head: c.get('head') || null, pictures: c.get('pictures') || null } : null }
export const allCells = (ydoc) => cellIds(ydoc).map((id) => readCell(ydoc, id))
export const cellText = (ydoc, id) => cellsMap(ydoc).get(id)?.get('text') || null
// What runs a language: Octave runs what's written for MATLAB.
export const runsAs = (lang) => (lang === 'matlab' ? 'octave' : lang)
export const language = (ydoc) => ydoc.getMap(NOTEBOOK).get('lang') || 'python'

export function initNotebook (ydoc) {
  ydoc.transact(() => { ydoc.getMap(NOTEBOOK).set('lang', 'python'); addCell(ydoc) })
}

const isFront = (ydoc, id) => cellsMap(ydoc).get(id)?.get('type') === 'front'

// A place between two others.
function between (ydoc, after) {
  const ids = cellIds(ydoc)
  if (after === null && isFront(ydoc, ids[0])) after = ids[0]
  const i = after ? ids.indexOf(after) : after === null ? -1 : ids.length - 1
  const z = (k) => cellsMap(ydoc).get(ids[k])?.get('z')
  const [a, b] = [i >= 0 ? z(i) : null, i + 1 < ids.length ? z(i + 1) : null]
  return a == null ? (b == null ? 1 : b - 1) : b == null ? a + 1 : (a + b) / 2
}

// Adds a cell after another (null: at the top; left out: at the end).
export function addCell (ydoc, { type = 'code', text = '', after = undefined, ...more } = {}) {
  const id = newId()
  ydoc.transact(() => {
    const z = between(ydoc, after)
    const c = new Y.Map()
    cellsMap(ydoc).set(id, c)
    for (const [k, v] of Object.entries({ type, text: new Y.Text(text), z, outputs: [], count: null, ...more })) c.set(k, v)
  })
  return id
}

export const deleteCell = (ydoc, id) => cellsMap(ydoc).delete(id)

// One up or down.
export function moveCell (ydoc, id, by) {
  const ids = cellIds(ydoc)
  const i = ids.indexOf(id)
  const to = i + by
  if (i < 0 || to < 0 || to >= ids.length || isFront(ydoc, id) || isFront(ydoc, ids[to])) return false
  const rest = ids.filter((x) => x !== id)
  cellsMap(ydoc).get(id).set('z', between(ydoc, by < 0 ? rest[to - 1] ?? null : rest[to - 1]))
  return true
}

export function setType (ydoc, id, type) {
  const c = cellsMap(ydoc).get(id)
  if (!c || c.get('type') === type || isFront(ydoc, id)) return
  ydoc.transact(() => { c.set('type', type); if (type !== 'code') { c.set('outputs', []); c.set('count', null) } })
}

// Cuts a cell in two at a place in its text; the new one's id.
export function splitCell (ydoc, id, at) {
  const c = cellsMap(ydoc).get(id)
  if (!c) return null
  let made = null
  ydoc.transact(() => {
    const t = c.get('text')
    const rest = t.toString().slice(at)
    t.delete(at, t.length - at)
    if (t.toString().endsWith('\n')) t.delete(t.length - 1, 1)
    made = addCell(ydoc, { type: c.get('type'), text: rest.replace(/^\n/, ''), after: id, ...(c.get('lang') ? { lang: c.get('lang') } : {}) })
  })
  return made
}

// With names in order, as Jupyter writes them, so running a cell again to the
// same end changes nothing.
export const ordered = (v) => (Array.isArray(v) ? v.map(ordered) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, ordered(v[k])])) : v)

export function setOutputs (ydoc, id, outputs, count = undefined) {
  const c = cellsMap(ydoc).get(id)
  if (c) ydoc.transact(() => { c.set('outputs', ordered(outputs)); if (count !== undefined) c.set('count', count) }, 'run')
}
export const clearOutputs = (ydoc) => ydoc.transact(() => { for (const c of cellsMap(ydoc).values()) if (c.get('type') === 'code') { if (c.get('outputs')?.length) c.set('outputs', []); if (c.get('count') != null) c.set('count', null) } }, 'run')

export function preview (ydoc) {
  const cells = allCells(ydoc)
  const words = cells.filter((c) => c.type === 'markdown').map((c) => c.text.replace(/[#*_`>[\]]/g, '').trim()).filter(Boolean).join(' ')
  return words.slice(0, 200) || cells.find((c) => c.text.trim())?.text.trim().slice(0, 200) || $t('Empty notebook')
}
