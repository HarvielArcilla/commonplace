// commonSheets data model, on top of the file's Y.Doc. No DOM code: the
// background process uses it for previews, conflicts and import/export.
//
//   ydoc.getArray('sheets')     sheet ids, in tab order
//   ydoc.getMap('sheetData')    sheetId -> Y.Map {
//                                 name:   string
//                                 rows:   Y.Array of row ids
//                                 cols:   Y.Array of column ids
//                                 cells:  Y.Map  'rowId:colId' -> { v, s? }
//                                 widths: Y.Map  colId -> pixels
//                                 freeze: { rows, cols } (optional)
//                                 hidden: { rowId: 1 (by a filter) | 2 }, rows
//                                         a workbook came with hidden (optional)
//                               }
//   ydoc.getMap('sheetRules')   conditional formats and validation (rules.js)
//   ydoc.getMap('sheetCharts')  charts placed on a sheet (charts.js)
//   ydoc.getMap('sheetMerges')  cells merged into one, and
//   ydoc.getMap('sheetPictures') pictures placed on a sheet (merges.js)
//   ydoc.getMap('sheetNames')   a workbook's own names for places and
//                               values: NAME -> a formula, as stored
//   ydoc.getMap('sheetTables')  a workbook's tables: NAME -> { sheet,
//                               range, headed, totals }
//
// A cell's v is what was typed (formulas in storage form, see formula.js);
// s is its style: { b, i, u, al, nf, dp, fg, bg, fmt }, where fmt is an
// Excel number format kept to the letter. last is what a formula came to
// in the program that saved the file, if it can't be worked out here. Rows and columns are
// addressed by id, so inserting a row on one computer while someone edits
// a cell further down on another lands both edits in the right place.

import { $t, locale } from '@commonplace/words'
import { mapAt, listIn } from '@commonplace/core/maps'
import { newId } from '@commonplace/core/ids'
import * as Y from 'yjs'
import { idsIn, placeAt, takeOut } from '@commonplace/core/order'
import { format as formatNumber } from 'numfmt'
import { evaluator, FormulaError, toStored, toDisplay, literal, isError, formatGeneral, dateFromSerial, colName, shiftFormula, a1, maySpill } from './formula.js'
import { RULES, resolveRange, inRange, matches, allowed, mix } from './rules.js'
import { MERGES, PICTURES, mergesOn, overlap, shrinkMerges } from './merges.js'

export const SHEETS = 'sheets'
export const SHEET_DATA = 'sheetData'
export const CHARTS = 'sheetCharts'
export const NAMES = 'sheetNames'
export const TABLES = 'sheetTables'
export const DEFAULT_ROWS = 100
export const DEFAULT_COLS = 26
export const DEFAULT_WIDTH = 100

const ids = (n) => Array.from({ length: n }, newId)

export function initSheets (ydoc, { rows = DEFAULT_ROWS, cols = DEFAULT_COLS, name = $t('Sheet 1') } = {}) {
  ydoc.transact(() => { addSheet(ydoc, { name, rows, cols }) })
}

export function addSheet (ydoc, { name, rows = DEFAULT_ROWS, cols = DEFAULT_COLS, at } = {}) {
  const id = newId()
  const sheet = new Y.Map()
  ydoc.transact(() => {
    ydoc.getMap(SHEET_DATA).set(id, sheet)
    sheet.set('name', name || nextSheetName(ydoc))
    const r = new Y.Array()
    const c = new Y.Array()
    sheet.set('rows', r)
    sheet.set('cols', c)
    sheet.set('cells', new Y.Map())
    sheet.set('widths', new Y.Map())
    r.push(ids(rows))
    c.push(ids(cols))
    const order = ydoc.getArray(SHEETS)
    order.insert(at == null ? order.length : Math.min(at, order.length), [id])
  })
  return id
}

function nextSheetName (ydoc) {
  const names = new Set(sheetList(ydoc).map((s) => s.name))
  for (let i = names.size + 1; ; i++) { const name = $t('Sheet {i}', { i }); if (!names.has(name)) return name }
}

// Sheets in tab order, each with its current row and column ids.
export function sheetList (ydoc) {
  const data = ydoc.getMap(SHEET_DATA)
  const out = []
  for (const id of idsIn(ydoc.getArray(SHEETS))) {
    const m = mapAt(data, id)
    if (!m || !mapAt(m, 'cells')) continue
    out.push({ id, name: String(m.get('name') || $t('Sheet')), rows: listIn(m, 'rows'), cols: listIn(m, 'cols') })
  }
  return out
}

export const sheetMap = (ydoc, id) => ydoc.getMap(SHEET_DATA).get(id) || null

export function renameSheet (ydoc, id, name) {
  const clean = String(name || '').trim().slice(0, 80)
  if (clean) sheetMap(ydoc, id)?.set('name', clean)
}

export function deleteSheet (ydoc, id) {
  if (sheetList(ydoc).length <= 1) return false
  ydoc.transact(() => {
    takeOut(ydoc.getArray(SHEETS), id)
    ydoc.getMap(SHEET_DATA).delete(id)
    for (const name of [RULES, CHARTS, MERGES, PICTURES]) {
      const map = ydoc.getMap(name)
      for (const [key, x] of [...map]) if (x?.sheet === id) map.delete(key)
    }
  })
  return true
}

export function moveSheet (ydoc, id, to) {
  const from = sheetList(ydoc).findIndex((s) => s.id === id)
  if (from >= 0 && from !== to) placeAt(ydoc.getArray(SHEETS), id, to)
}

// ---- cells ----------------------------------------------------------------------

export const cellKey = (rowId, colId) => `${rowId}:${colId}`

export function context (ydoc, sheetId) {
  return { sheetId, sheets: sheetList(ydoc) }
}

// The stored cell at a position, or null.
export function cellAt (ydoc, sheetId, r, c) {
  const m = sheetMap(ydoc, sheetId)
  if (!m) return null
  const row = m.get('rows').get(r)
  const col = m.get('cols').get(c)
  return row && col ? m.get('cells').get(cellKey(row, col)) || null : null
}

// Sets what a cell holds from what someone typed (A1 formulas allowed).
// Empty input with no style removes the cell.
export function setCell (ydoc, sheetId, r, c, input, ctx = context(ydoc, sheetId)) {
  const m = sheetMap(ydoc, sheetId)
  const row = m?.get('rows').get(r)
  const col = m?.get('cols').get(c)
  if (!row || !col) return
  const key = cellKey(row, col)
  const cur = m.get('cells').get(key)
  const v = toStored(String(input ?? ''), ctx)
  if (!v && !cur?.s) m.get('cells').delete(key)
  else m.get('cells').set(key, cur?.s ? { v, s: cur.s } : { v })
}

// Applies a style change to every cell in a rectangle.
export function styleRange (ydoc, sheetId, { r0, c0, r1, c1 }, patch) {
  const m = sheetMap(ydoc, sheetId)
  if (!m) return
  const rows = m.get('rows').toArray()
  const cols = m.get('cols').toArray()
  const cells = m.get('cells')
  ydoc.transact(() => {
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (!rows[r] || !cols[c]) continue
        const key = cellKey(rows[r], cols[c])
        const cur = cells.get(key) || { v: '' }
        const s = { ...(cur.s || {}), ...patch }
        // (A new number format takes the place of an exact one.)
        if (('nf' in patch || 'dp' in patch) && !('fmt' in patch)) { delete s.fmt; delete s.d4 }
        for (const k of Object.keys(s)) if (s[k] == null || s[k] === false) delete s[k]
        if (!cur.v && !Object.keys(s).length) cells.delete(key)
        else {
          const { s: _old, ...rest } = cur
          cells.set(key, Object.keys(s).length ? { ...rest, s } : rest)
        }
      }
    }
  })
}

export function clearRange (ydoc, sheetId, { r0, c0, r1, c1 }) {
  const m = sheetMap(ydoc, sheetId)
  if (!m) return
  const rows = m.get('rows').toArray()
  const cols = m.get('cols').toArray()
  const cells = m.get('cells')
  ydoc.transact(() => {
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const key = rows[r] && cols[c] && cellKey(rows[r], cols[c])
        const cur = key && cells.get(key)
        if (!cur) continue
        if (cur.s) cells.set(key, { v: '', s: cur.s })
        else cells.delete(key)
      }
    }
  })
}

export function insertRows (ydoc, sheetId, at, n = 1) { sheetMap(ydoc, sheetId)?.get('rows').insert(at, ids(n)) }
export function insertCols (ydoc, sheetId, at, n = 1) { sheetMap(ydoc, sheetId)?.get('cols').insert(at, ids(n)) }

// Deleting rows or columns removes their cells too. A range that ends in
// one of them ends in what's left; a formula that pointed at one shows #REF!.
export function deleteRows (ydoc, sheetId, at, n = 1) { deleteLine(ydoc, sheetId, 'rows', at, n) }
export function deleteCols (ydoc, sheetId, at, n = 1) { deleteLine(ydoc, sheetId, 'cols', at, n) }

function deleteLine (ydoc, sheetId, kind, at, n) {
  const m = sheetMap(ydoc, sheetId)
  if (!m) return
  const line = m.get(kind)
  const gone = new Set(line.toArray().slice(at, at + n))
  const was = line.toArray()
  ydoc.transact(() => {
    shrinkRanges(ydoc, sheetId, kind, was, gone)
    shrinkMerges(ydoc, sheetList(ydoc).find((s) => s.id === sheetId), kind, at, n)
    line.delete(at, Math.min(n, line.length - at))
    const cells = m.get('cells')
    for (const key of [...cells.keys()]) {
      const [row, col] = key.split(':')
      if (gone.has(kind === 'rows' ? row : col)) cells.delete(key)
    }
    if (kind === 'cols') for (const id of gone) m.get('widths').delete(id)
  })
}

const RANGE = /\{(?:([a-z0-9]+)!)?(\$?)([a-z0-9]+|\*):(\$?)([a-z0-9]+|\*)\}:\{(?:([a-z0-9]+)!)?(\$?)([a-z0-9]+|\*):(\$?)([a-z0-9]+|\*)\}/g
function shrinkRanges (ydoc, sheetId, kind, line, gone) {
  const at = new Map(line.map((id, i) => [id, i]))
  const next = (id, step) => { let i = at.get(id); while (i >= 0 && i < line.length && gone.has(line[i])) i += step; return line[i] }
  for (const s of sheetList(ydoc)) {
    const cells = sheetMap(ydoc, s.id).get('cells')
    for (const [key, cell] of [...cells]) {
      if (typeof cell.v !== 'string' || !cell.v.startsWith('=') || !cell.v.includes('}:{')) continue
      const v = cell.v.replace(RANGE, (all, sheet, a1, r1, a2, c1, sheet2, b1, r2, b2, c2) => {
        if ((sheet || s.id) !== sheetId) return all
        const [x, y] = kind === 'rows' ? [r1, r2] : [c1, c2]
        if (!gone.has(x) && !gone.has(y)) return all
        const forward = at.get(x) <= at.get(y)
        const [p, q] = [next(x, forward ? 1 : -1), next(y, forward ? -1 : 1)]
        if (!p || !q || (forward ? at.get(p) > at.get(q) : at.get(p) < at.get(q))) return all
        const end = (sh, ra, r, ca, c) => `{${sh ? `${sh}!` : ''}${ra}${r}:${ca}${c}}`
        return kind === 'rows' ? `${end(sheet, a1, p, a2, c1)}:${end(sheet2, b1, q, b2, c2)}` : `${end(sheet, a1, r1, a2, p)}:${end(sheet2, b1, r2, b2, q)}`
      })
      if (v !== cell.v) cells.set(key, { ...cell, v })
    }
  }
}

export function setWidth (ydoc, sheetId, c, px) {
  const m = sheetMap(ydoc, sheetId)
  const col = m?.get('cols').get(c)
  if (col) m.get('widths').set(col, Math.max(32, Math.min(800, Math.round(px))))
}

// Rows and columns that stay in view while the rest scrolls. Counted from
// the top and the left, so the setting means the same thing on every copy.
export function setFreeze (ydoc, sheetId, { rows, cols }) {
  const m = sheetMap(ydoc, sheetId)
  if (!m) return
  const cur = m.get('freeze') || {}
  const next = { rows: Math.max(0, Math.min(10, rows ?? cur.rows ?? 0)), cols: Math.max(0, Math.min(5, cols ?? cur.cols ?? 0)) }
  if (!next.rows && !next.cols) m.delete('freeze')
  else m.set('freeze', next)
}

export const freezeOf = (ydoc, sheetId) => ({ rows: 0, cols: 0, ...(sheetMap(ydoc, sheetId)?.get('freeze') || {}) })

// Sorts the rows of a rectangle by one of its columns, as every spreadsheet
// does: contents and styles move, the row ids stay. Formulas move with
// their row, so =B2*C2 sorted to row 5 becomes =B5*C5. Numbers come before
// text, and empty cells go last either way. Returns whether anything moved,
// or null if there are merged cells in the way.
export function sortRange (ydoc, sheetId, { r0, c0, r1, c1 }, byCol, { descending = false } = {}) {
  const m = sheetMap(ydoc, sheetId)
  const sheet = readSheet(ydoc, sheetId)
  if (!m || !sheet || r1 <= r0) return false
  // (Rows can't change places under a cell that's in several of them.)
  if (sheet.merges.some((x) => overlap(x, { r0, c0, r1, c1 }))) return null
  const key = (r) => sheet.get(r, byCol)?.value ?? null
  const rank = (v) => (v == null || v === '' ? 2 : typeof v === 'number' ? 0 : 1)
  const order = []
  for (let r = r0; r <= r1; r++) order.push(r)
  order.sort((a, b) => {
    const x = key(a)
    const y = key(b)
    if (rank(x) !== rank(y)) return rank(x) - rank(y)
    if (rank(x) === 2) return a - b
    const d = rank(x) === 0 ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' })
    return (descending ? -d : d) || a - b
  })
  if (order.every((r, i) => r === r0 + i)) return false
  arrangeRows(ydoc, sheetId, { r0, c0, r1, c1 }, order)
  return true
}

// Puts other rows of a rectangle in the place of each: order says which, from
// the top. Styles go along, formulas move with their row, and what there's no
// row for ends up empty.
export function arrangeRows (ydoc, sheetId, { r0, c0, r1, c1 }, order) {
  const ctx = context(ydoc, sheetId)
  const sheet = ctx.sheets.find((s) => s.id === sheetId)
  const cells = sheetMap(ydoc, sheetId).get('cells')
  const before = order.map((r) => Array.from({ length: c1 - c0 + 1 }, (_, i) => cells.get(cellKey(sheet.rows[r], sheet.cols[c0 + i])) || null))
  ydoc.transact(() => {
    for (let to = r0; to <= r1; to++) {
      const from = order[to - r0]
      if (from === to) continue
      for (let c = c0; c <= c1; c++) {
        const cell = before[to - r0]?.[c - c0]
        const k = cellKey(sheet.rows[to], sheet.cols[c])
        if (!cell) { cells.delete(k); continue }
        const v = typeof cell.v === 'string' && cell.v.startsWith('=') ? toStored(shiftFormula(toDisplay(cell.v, ctx), to - from, 0), ctx) : cell.v
        cells.set(k, cell.s ? { v, s: cell.s } : { v })
      }
    }
  })
}

// ---- reading -----------------------------------------------------------------------

// Works out any cell of a file: evaluate(sheetId, r, c).
export function evaluatorFor (ydoc, ctx = context(ydoc, null)) {
  const maps = new Map(ctx.sheets.map((s) => [s.id, { s, cells: sheetMap(ydoc, s.id).get('cells') }]))
  const at = (sid, r, c) => {
    const x = maps.get(sid)
    const row = x?.s.rows[r]
    const col = x?.s.cols[c]
    return row && col ? x.cells.get(cellKey(row, col)) : undefined
  }
  const tables = new Map()
  for (const [name, t] of ydoc.getMap(TABLES)) {
    if (!t?.range) continue
    const s = ctx.sheets.find((x) => x.id === t.sheet)
    const p = s && resolveRange(s, t.range)
    if (p) tables.set(name, { sheetId: s.id, ...p, headed: t.headed, totals: t.totals })
  }
  return evaluator({
    ctx,
    names: ydoc.getMap(NAMES),
    tables,
    getCell: (sid, r, c) => at(sid, r, c)?.v ?? null,
    getHidden: (sid, r) => { const x = maps.get(sid); return (x.hidden ??= sheetMap(ydoc, sid).get('hidden') || {})[x.s.rows[r]] || 0 },
    getSpillers: (sid) => {
      const { s, cells } = maps.get(sid)
      const found = [...cells].filter(([, x]) => typeof x.v === 'string' && x.v[0] === '=' && maySpill(x.v)).map(([key]) => key.split(':'))
      if (!found.length) return []
      const ix = [new Map(s.rows.map((id, i) => [id, i])), new Map(s.cols.map((id, i) => [id, i]))]
      return found.map(([row, col]) => [ix[0].get(row), ix[1].get(col)]).filter(([r, c]) => r >= 0 && c >= 0).sort((a, b) => a[0] - b[0] || a[1] - b[1])
    },
    getLast: (sid, r, c) => { const v = at(sid, r, c)?.last; return v && typeof v === 'object' ? new FormulaError(v.error) : v }
  })
}

// Everything needed to show one sheet: values computed, text formatted.
// Returns { name, rows, cols, widths: [px], get(r, c) -> { input, value, text, style } }.
export function readSheet (ydoc, sheetId) {
  const ctx = context(ydoc, sheetId)
  const sheet = ctx.sheets.find((s) => s.id === sheetId)
  if (!sheet) return null
  const evaluate = evaluatorFor(ydoc, ctx)
  const m = sheetMap(ydoc, sheetId)
  const widths = m.get('widths')
  const cells = m.get('cells')
  const rules = [...ydoc.getMap(RULES)].filter(([, x]) => x?.sheet === sheetId)
    .sort(([a, x], [b, y]) => (x.created || 0) - (y.created || 0) || (a < b ? -1 : 1))
    .map(([id, rule]) => ({ id, rule, at: resolveRange(sheet, rule.range) }))
    .filter((x) => x.at)
  const formats = rules.filter((x) => x.rule.kind === 'format')
  const checks = rules.filter((x) => x.rule.kind === 'check')
  // A color scale runs from the smallest to the largest number in its range.
  const extent = new Map()
  const scaleOf = (x) => {
    if (!extent.has(x.id)) {
      let lo = Infinity
      let hi = -Infinity
      for (let r = x.at.r0; r <= x.at.r1; r++) {
        for (let c = x.at.c0; c <= x.at.c1; c++) {
          if (!cells.has(cellKey(sheet.rows[r], sheet.cols[c]))) continue
          const v = evaluate(sheetId, r, c)
          if (typeof v === 'number') { lo = Math.min(lo, v); hi = Math.max(hi, v) }
        }
      }
      extent.set(x.id, [lo, hi])
    }
    return extent.get(x.id)
  }
  const lookOf = (r, c, value, style) => {
    let look = style
    for (const x of formats) {
      if (!inRange(x.at, r, c)) continue
      if (x.rule.when === 'scale') {
        if (typeof value !== 'number') continue
        const [lo, hi] = scaleOf(x)
        look = { ...look, bg: mix(x.rule.from || '#ffffff', x.rule.to || '#5b8ad6', hi > lo ? (value - lo) / (hi - lo) : 1) }
      } else if (matches(x.rule, value)) {
        look = { ...look, ...x.rule.style }
      }
    }
    return look
  }
  const checkAt = (r, c) => {
    let found = null
    for (const x of checks) if (inRange(x.at, r, c)) found = x
    return found
  }
  const spilled = new Map(evaluate.spilled(sheetId).map(([r, c, r0, c0]) => [`${r}|${c}`, [r, c, r0, c0]]))
  const freeze = freezeOf(ydoc, sheetId)
  const merges = mergesOn(ydoc, sheet)
  return {
    id: sheetId,
    merges,
    mergeAt: (r, c) => merges.find((x) => inRange(x, r, c)) || null,
    name: sheet.name,
    rows: sheet.rows,
    cols: sheet.cols,
    widths: sheet.cols.map((id) => widths.get(id) || DEFAULT_WIDTH),
    hidden: new Set(m.get('hidden') ? sheet.rows.flatMap((id, i) => (m.get('hidden')[id] ? [i] : [])) : []),
    freeze: { rows: Math.min(freeze.rows, sheet.rows.length - 1), cols: Math.min(freeze.cols, sheet.cols.length - 1) },
    formats,
    checks,
    checkAt,
    get (r, c) {
      const stored = cells.get(cellKey(sheet.rows[r], sheet.cols[c]))
      const from = spilled.size ? spilled.get(`${r}|${c}`) : null
      if (!stored && !from) return null
      const value = evaluate(sheetId, r, c)
      const style = stored?.s || null
      const check = checks.length ? checkAt(r, c) : null
      return {
        input: toDisplay(stored?.v, ctx),
        // (Filled by the formula in another cell.)
        from: from ? a1(from[2], from[3]) : null,
        value,
        text: formatValue(value, style),
        style,
        look: formats.length ? lookOf(r, c, value, style) : style,
        check: check?.rule || null,
        // (Worked out elsewhere: right as of the last save there.)
        borrowed: evaluate.borrowed(sheetId, r, c),
        invalid: check ? !allowed(check.rule, value) : false
      }
    },
    // Every cell that has something in it.
    * filled () {
      const rowIx = new Map(sheet.rows.map((id, i) => [id, i]))
      const colIx = new Map(sheet.cols.map((id, i) => [id, i]))
      for (const key of cells.keys()) {
        const [row, col] = key.split(':')
        if (rowIx.has(row) && colIx.has(col)) yield [rowIx.get(row), colIx.get(col)]
      }
      for (const [r, c] of spilled.values()) if (!cells.has(cellKey(sheet.rows[r], sheet.cols[c]))) yield [r, c]
    }
  }
}

// How a value shows in its cell, given the cell's number format (left out
// if it's one that can't be).
export function formatValue (value, style) { try { return formatted(value, style) } catch { return formatted(value, null) } }

function formatted (value, style) {
  if (value == null) return ''
  if (isError(value)) return value.code
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  if (typeof value === 'string') return value
  if (style?.fmt && typeof value === 'number') {
    // (d4: a workbook whose days count from 1904.)
    try { return formatNumber(style.fmt, value + (style.d4 ? 1462 : 0)).trim() } catch {}
  }
  const nf = style?.nf
  const dp = style?.dp
  const fixed = (n, d) => n.toLocaleString(locale(), { minimumFractionDigits: d, maximumFractionDigits: d })
  switch (nf) {
    case 'number': return fixed(value, dp ?? 2)
    case 'percent': return `${fixed(value * 100, dp ?? 0)}%`
    case 'currency': return value.toLocaleString(locale(), { style: 'currency', currency: style?.cur || 'USD', minimumFractionDigits: dp ?? 2, maximumFractionDigits: dp ?? 2 })
    case 'date': return dateFromSerial(value).toLocaleDateString(locale())
    case 'text': return String(value)
    default: return dp != null ? fixed(value, dp) : formatGeneral(value)
  }
}

// A short text preview for Drive.
export function preview (ydoc) {
  const first = sheetList(ydoc)[0]
  if (!first) return ''
  const s = readSheet(ydoc, first.id)
  const parts = []
  const filled = [...s.filled()].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  for (const [r, c] of filled) {
    const t = s.get(r, c)?.text
    if (t) parts.push(t)
    if (parts.join(' ').length > 200) break
  }
  return parts.join(' · ')
}

// A grid of displayed text (for the Drive thumbnail): top-left corner.
// Every cell's words (not its bare numbers), a line for each row.
export function words (ydoc) {
  const out = []
  for (const { id, name } of sheetList(ydoc)) {
    const s = readSheet(ydoc, id)
    const rows = new Map()
    for (const [r, c] of s.filled()) { const t = s.get(r, c)?.text; if (t) rows.set(r, [...(rows.get(r) || []), [c, t]]) }
    out.push(name, ...[...rows].sort((a, b) => a[0] - b[0]).map(([, cells]) => cells.sort((a, b) => a[0] - b[0]).map(([, t]) => String(t).replace(/\s+/g, ' ')).join('  ')).filter((l) => /\p{L}/u.test(l)))
  }
  return out.join('\n')
}

export function previewGrid (ydoc, rows = 6, cols = 4) {
  const first = sheetList(ydoc)[0]
  if (!first) return []
  const s = readSheet(ydoc, first.id)
  return Array.from({ length: Math.min(rows, s.rows.length) }, (_, r) => Array.from({ length: Math.min(cols, s.cols.length) }, (_, c) => s.get(r, c)?.text || ''))
}

export { literal, colName }
