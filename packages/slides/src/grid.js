// The rows and columns behind a table or a chart on a slide. No DOM code.
//
//   element.get('grid')   Y.Map {
//     rows, cols:  Y.Array of ids, in order
//     about:       Y.Map id -> { size } (a table's: how tall or wide, beside
//                  the others), { color, line, second } (a chart's series),
//                  { color } (a pie's slice)
//     cells:       Y.Map 'row:col' -> a table's cell: Y.Map { text:
//                  Y.XmlFragment, size, color, bold, align, valign, fill,
//                  edges, to: [row, col] (merged as far as there) }, or what
//                  a chart's says: text or a number
//   }
//
// A chart's first row names its series, and its first column its points.
// Every line has an id of its own, so people adding rows and typing in
// different cells at once never collide.

import { $t } from '@commonplace/words'
import { newId } from '@commonplace/core/ids'
import * as Y from 'yjs'
import { newText } from './text.js'

export const keyOf = (r, c) => `${r}:${c}`
const unique = (list) => [...new Set(list.toArray())]

export const empty = () => newText([{ bullet: null, level: 0, tokens: [] }])

// A new one, from { rows: [{ id, ...about }], cols, cells: { key: cell } },
// a table's cells as { paras, ...how it looks }.
export function makeGrid ({ rows, cols, cells = {} }) {
  const m = new Y.Map()
  const about = new Y.Map()
  const list = new Y.Map()
  for (const [kind, lines] of [['rows', rows], ['cols', cols]]) {
    const a = new Y.Array()
    a.insert(0, lines.map(({ id = newId(), ...more }) => { if (Object.keys(more).length) about.set(id, more); return id }))
    m.set(kind, a)
  }
  for (const [k, v] of Object.entries(cells)) if (v != null) list.set(k, typeof v === 'object' ? makeCell(v) : v)
  m.set('about', about)
  m.set('cells', list)
  return m
}

function makeCell ({ paras, text, node: _node, ...props }) {
  const c = new Y.Map()
  for (const [k, v] of Object.entries(props)) if (v != null) c.set(k, v)
  c.set('text', text || (paras ? newText(paras) : empty()))
  return c
}

// As plain values: { rows, cols, about(id), cell(row, col) }.
export function readGrid (m) {
  if (!m) return null
  const [about, cells] = [m.get('about'), m.get('cells')]
  return {
    map: m,
    rows: unique(m.get('rows')),
    cols: unique(m.get('cols')),
    about: (id) => about.get(id) || {},
    cell (r, c) {
      const v = cells.get(keyOf(r, c))
      return v instanceof Y.Map ? Object.fromEntries(v.entries()) : v ?? null
    }
  }
}

// All of it as JSON, to compare or keep.
export const gridJson = (m, wordsOf) => {
  const g = readGrid(m)
  if (!g) return null
  const line = (id) => ({ id, ...g.about(id) })
  const cells = {}
  for (const r of g.rows) for (const c of g.cols) { const v = g.cell(r, c); if (v != null) cells[keyOf(r, c)] = typeof v === 'object' ? { ...v, text: wordsOf(v.text) } : v }
  return { rows: g.rows.map(line), cols: g.cols.map(line), cells }
}

// ---- changing it --------------------------------------------------------------------------

export function setAbout (m, id, patch) {
  const next = { ...(m.get('about').get(id) || {}), ...patch }
  for (const k of Object.keys(next)) if (next[k] == null || next[k] === false) delete next[k]
  if (Object.keys(next).length) m.get('about').set(id, next); else m.get('about').delete(id)
}

export function setValue (m, r, c, v) {
  const cells = m.get('cells')
  const k = keyOf(r, c)
  if ((cells.get(k) ?? null) === (v ?? null)) return
  if (v == null || v === '') cells.delete(k); else cells.set(k, v)
}

// How a table's cell looks. Its text is edited in place.
export function setCell (m, r, c, patch) {
  const cells = m.get('cells')
  let cell = cells.get(keyOf(r, c))
  if (!(cell instanceof Y.Map)) { cell = makeCell({}); cells.set(keyOf(r, c), cell) }
  for (const [k, v] of Object.entries(patch)) if (v == null) cell.delete(k); else cell.set(k, v)
  return cell
}

// A new row or column (kind: 'rows' or 'cols') at a place, looking like the
// one before it. Returns its id.
export function insertLine (m, kind, at, { table = true } = {}) {
  const list = m.get(kind)
  const ids = unique(list)
  const like = ids[Math.max(0, at - 1)]
  const id = newId()
  m.doc.transact(() => {
    list.insert(at >= ids.length ? list.length : list.toArray().indexOf(ids[at]), [id])
    if (!table) return
    const g = readGrid(m)
    if (g.about(like).size) setAbout(m, id, { size: g.about(like).size })
    const spans = spansOf(g)
    for (const o of kind === 'rows' ? g.cols : g.rows) {
      const [r, c] = kind === 'rows' ? [id, o] : [o, id]
      if (spans.covered.has(keyOf(r, c))) continue
      const from = (kind === 'rows' ? g.cell(like, c) : g.cell(r, like)) || {}
      const { text, to, ...look } = from
      m.get('cells').set(keyOf(r, c), makeCell(look))
    }
  })
  return id
}

export function deleteLine (m, kind, id) {
  const list = m.get(kind)
  const g = readGrid(m)
  const ids = g[kind]
  if (ids.length <= 1) return false
  const i = ids.indexOf(id)
  if (i < 0) return false
  m.doc.transact(() => {
    const cells = m.get('cells')
    const n = kind === 'rows' ? 0 : 1
    // Merged cells that end in it end before it; one that starts in it
    // starts after it.
    for (const [k, cell] of [...cells.entries()]) {
      if (!(cell instanceof Y.Map) || !cell.get('to')) continue
      const at = k.split(':')
      const to = [...cell.get('to')]
      if (at[n] === id && to[n] !== id) { at[n] = ids[i + 1]; const copy = cell.clone(); cells.set(at.join(':'), copy); if (at.join(':') === to.join(':')) copy.delete('to') } else if (at[n] !== id && to[n] === id) { to[n] = ids[i - 1]; if (at.join(':') === to.join(':')) cell.delete('to'); else cell.set('to', to) }
    }
    for (const k of [...cells.keys()]) if (k.split(':')[n] === id) cells.delete(k)
    m.get('about').delete(id)
    for (let j = list.length - 1; j >= 0; j--) if (list.get(j) === id) list.delete(j, 1)
  })
  return true
}

// ---- merged cells ---------------------------------------------------------------------------

// { from: Map key -> { rows, cols } (how far it reaches), covered: Map key
// -> the key of the one over it }.
export function spansOf (g) {
  const from = new Map()
  const covered = new Map()
  g.rows.forEach((r, i) => g.cols.forEach((c, j) => {
    const k = keyOf(r, c)
    const to = covered.has(k) ? null : g.cell(r, c)?.to
    if (!to) return
    const rows = Math.max(1, g.rows.indexOf(to[0]) - i + 1)
    const cols = Math.max(1, g.cols.indexOf(to[1]) - j + 1)
    if (rows * cols === 1) return
    from.set(k, { rows, cols })
    for (let a = i; a < i + rows; a++) for (let b = j; b < j + cols; b++) if (a !== i || b !== j) covered.set(keyOf(g.rows[a], g.cols[b]), k)
  }))
  return { from, covered }
}

// Makes a rectangle of cells one; splitting is merging one cell alone.
export function mergeCells (m, [r0, c0], [r1, c1]) {
  m.doc.transact(() => {
    const g = readGrid(m)
    const first = setCell(m, r0, c0, {})
    for (const r of g.rows.slice(g.rows.indexOf(r0), g.rows.indexOf(r1) + 1)) {
      for (const c of g.cols.slice(g.cols.indexOf(c0), g.cols.indexOf(c1) + 1)) {
        if (r === r0 && c === c0) continue
        // (What the others say goes in the one that's left.)
        const cell = m.get('cells').get(keyOf(r, c))
        const words = cell?.get('text')?.toArray().filter((n) => n.length && n.toString().replace(/<[^>]*>/g, '').trim()) || []
        if (words.length) { const into = first.get('text'); if (!into.toString().replace(/<[^>]*>/g, '').trim()) into.delete(0, into.length); into.push(words.map((n) => n.clone())) }
        setCell(m, r, c, { to: null })
        cell?.set('text', empty())
      }
    }
    if (r0 === r1 && c0 === c1) first.delete('to'); else first.set('to', [r1, c1])
  })
}

// ---- how a table looks ----------------------------------------------------------------------

// A look says how each part of a table is dressed: { whole, band1, band2,
// col1, col2, first, last, firstCol, lastCol }, each { fill, color, bold,
// line }; a table's `parts` says which it has: { first, last, firstCol,
// lastCol, rows, cols }. A cell's own colors come before them.
export function cellLook (e, i, j, rows, cols) {
  const { look = {}, parts = {} } = e
  const list = [look.whole]
  const inRows = !(parts.first && i === 0) && !(parts.last && i === rows - 1)
  const inCols = !(parts.firstCol && j === 0) && !(parts.lastCol && j === cols - 1)
  if (parts.cols && inRows && inCols) list.push((j - (parts.firstCol ? 1 : 0)) % 2 ? look.col2 : look.col1)
  if (parts.rows && inRows) list.push((i - (parts.first ? 1 : 0)) % 2 ? look.band2 : look.band1)
  if (parts.lastCol && j === cols - 1) list.push(look.lastCol)
  if (parts.firstCol && j === 0) list.push(look.firstCol)
  if (parts.last && i === rows - 1) list.push(look.last)
  if (parts.first && i === 0) list.push(look.first)
  const out = {}
  for (const p of list) for (const [k, v] of Object.entries(p || {})) if (v != null) out[k] = v
  return out
}

const mix = (hex, k) => `#${[1, 3, 5].map((i) => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * k).toString(16).padStart(2, '0')).join('')}`

// The looks to choose from, in the deck's colors. style: what PowerPoint
// calls the same one.
export const TABLE_LOOKS = {
  heading: { name: $t('Colored header'), style: '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}', look: ({ accent, fg }) => filled(accent, fg) },
  lines: { name: $t('Line'), style: '{5940675A-B579-460E-94D1-54222C63F5DA}', look: ({ fg }) => ({ whole: { line: fg } }) },
  plain: { name: $t('Plain'), style: '{2D5ABB26-0587-4C30-8999-92F81FD0307C}', look: () => ({}) }
}
// (White lines, a heading in the color, and rows in two tints of it.)
export const filled = (accent, fg, bg = '#ffffff') => {
  const strong = { fill: accent, color: bg, bold: true }
  return { whole: { fill: mix(accent, 0.2), color: fg, line: bg }, band1: { fill: mix(accent, 0.4) }, col1: { fill: mix(accent, 0.4) }, first: strong, last: strong, firstCol: strong, lastCol: strong }
}

// A table with one more row or column, or one less: rows make it taller or
// shorter, columns share the width there is.
export function addLine (el, kind, at) {
  const m = el.get('grid')
  const total = () => unique(m.get('rows')).reduce((n, id) => n + (m.get('about').get(id)?.size || 20), 0)
  const before = total()
  let id
  m.doc.transact(() => {
    id = insertLine(m, kind, at)
    if (kind === 'rows') el.set('h', Math.round(el.get('h') * total() / before))
  })
  return id
}

export function removeLine (el, kind, id) {
  const m = el.get('grid')
  const total = () => unique(m.get('rows')).reduce((n, x) => n + (m.get('about').get(x)?.size || 20), 0)
  const before = total()
  m.doc.transact(() => { if (deleteLine(m, kind, id) && kind === 'rows') el.set('h', Math.round(el.get('h') * total() / before)) })
}
