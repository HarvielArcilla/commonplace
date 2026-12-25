// .csv import and export for commonSheets, and clearing a file to fill it.
// (Excel workbooks are read and written in xlsx/.)

import { $t, locale } from '@commonplace/words'
import { diffArrays } from 'diff'
import {
  addSheet, sheetList, readSheet, setCell, styleRange, setWidth, context, insertRows, insertCols, deleteRows, SHEETS, SHEET_DATA, CHARTS, NAMES, TABLES
} from './model.js'
import { RULES } from './rules.js'
import { MERGES, PICTURES } from './merges.js'

// ---- CSV ---------------------------------------------------------------------------

export function exportCsv (ydoc, sheetId = sheetList(ydoc)[0]?.id) {
  const sheet = readSheet(ydoc, sheetId)
  if (!sheet) return ''
  let maxR = -1
  let maxC = -1
  for (const [r, c] of sheet.filled()) { if (sheet.get(r, c)?.text !== '') { maxR = Math.max(maxR, r); maxC = Math.max(maxC, c) } }
  const lines = []
  for (let r = 0; r <= maxR; r++) {
    const row = []
    for (let c = 0; c <= maxC; c++) {
      const text = sheet.get(r, c)?.text ?? ''
      row.push(/[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text)
    }
    lines.push(row.join(','))
  }
  return lines.join('\r\n') + (lines.length ? '\r\n' : '')
}

// What a file puts between its values: a comma, a tab or a semicolon,
// whichever is in its lines most evenly.
export function delimiterOf (text) {
  const lines = String(text).replace(/"(?:[^"]|"")*"/g, '').split(/\r\n?|\n/).filter(Boolean).slice(0, 30)
  const score = (d) => { const n = lines.map((l) => l.split(d).length - 1); const least = Math.min(...n); return lines.length && least > 0 ? least + (n.every((x) => x === least) ? 1000 : 0) : 0 }
  return [',', '\t', ';'].map((d) => [d, score(d)]).sort((a, b) => b[1] - a[1]).find(([, n]) => n > 0)?.[0] || ','
}

// rows of values; or, with `raw`, of { value, raw } (as written).
export function parseCsv (text, { delimiter = ',', raw = false } = {}) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  let from = 0
  const src = String(text).replace(/^\uFEFF/, '')
  const end = (i) => { row.push(raw ? { value: field, raw: src.slice(from, i) } : field); field = ''; from = i + 1 }
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i++ } else if (ch === '"') quoted = false
      else field += ch
    } else if (ch === '"' && field === '') quoted = true
    else if (ch === delimiter) end(i)
    else if (ch === '\n' || ch === '\r') {
      end(i)
      if (ch === '\r' && src[i + 1] === '\n') { i++; from++ }
      rows.push(row)
      row = []
    } else field += ch
  }
  if (from < src.length || row.length) { end(src.length); rows.push(row) }
  return rows
}

// The most filled cells a spreadsheet can come with, from any kind of file.
// (That many take about 2 GB of memory.)
export const MAX_CELLS = 600000

export function importCsv (ydoc, text, { name = $t('Sheet 1') } = {}) {
  const rows = parseCsv(text, { delimiter: delimiterOf(text) })
  let width = 0
  let filled = 0
  for (const r of rows) { if (r.length > width) width = r.length; for (const v of r) if (v !== '') filled++ }
  if (filled > MAX_CELLS) throw new Error($t('This table has {filled} filled cells, which is over the spreadsheet limit of {MAXCELLS}. Use a database or a notebook instead.', { filled: filled.toLocaleString(locale()), MAXCELLS: MAX_CELLS.toLocaleString(locale()) }))
  ydoc.transact(() => {
    clearSheets(ydoc)
    const id = addSheet(ydoc, { name, rows: Math.max(100, rows.length + 20), cols: Math.max(26, width + 4) })
    const ctx = context(ydoc, id)
    // Values only: text that starts with "=" in a CSV is data, not a formula.
    rows.forEach((row, r) => row.forEach((v, c) => { if (v !== '') setCell(ydoc, id, r, c, v.startsWith('=') ? `'${v}` : v, ctx) }))
  })
  return { warnings: 0 }
}

export function clearSheets (ydoc) {
  const order = ydoc.getArray(SHEETS)
  if (order.length) order.delete(0, order.length)
  for (const name of [SHEET_DATA, RULES, CHARTS, NAMES, TABLES, MERGES, PICTURES]) {
    const map = ydoc.getMap(name)
    for (const k of [...map.keys()]) map.delete(k)
  }
}

// Writes sheets read from a file into the spreadsheet, in place of what's
// there: [{ name, cells: [{ r, c, input, style }], widths: [px] }].
export function fillSheets (ydoc, sheets) {
  ydoc.transact(() => {
    clearSheets(ydoc)
    const made = sheets.map((s) => {
      const rows = s.cells.reduce((m, x) => Math.max(m, x.r + 20), 100)
      const cols = s.cells.reduce((m, x) => Math.max(m, x.c + 4), 26)
      return { s, id: addSheet(ydoc, { name: s.name, rows, cols }) }
    })
    if (!made.length) addSheet(ydoc, { name: $t('Sheet 1') })
    // Cells second, so formulas can point at any sheet.
    for (const { s, id } of made) {
      const ctx = context(ydoc, id)
      s.widths.forEach((px, c) => { if (px) setWidth(ydoc, id, c, Math.round(px)) })
      for (const x of s.cells) {
        if (x.input !== '') setCell(ydoc, id, x.r, x.c, x.input, ctx)
        if (x.style) styleRange(ydoc, id, { r0: x.r, c0: x.c, r1: x.r, c1: x.c }, x.style)
      }
    }
  })
}

// The first sheet's CSV, edited outside commonplace (in an Open folder: by
// hand, a script or an AI), brought back in. Only cells whose text changed
// are set, as if typed (so "=SUM(B2:B9)" is a formula); a cell nobody
// changed keeps its formula and style. Rows added or removed in the file
// are added or removed in the sheet, so the rows below keep their cells.
// (asText: what starts with "=" is only words, in someone's own file.)
export function applyCsv (ydoc, text, sheetId = sheetList(ydoc)[0]?.id, { delimiter = ',', asText = false } = {}) {
  if (!sheetId) return false
  const before = parseCsv(exportCsv(ydoc, sheetId))
  const after = parseCsv(String(text), { delimiter })
  const line = (row) => row.join('\u0001')
  const parts = linesChanged(before.map(line), after.map(line))
  let changed = false
  ydoc.transact(() => {
    let widest = 0
    for (const row of after) if (row.length > widest) widest = row.length
    ensure(ydoc, sheetId, before.length, widest)
    // (The rows and columns as they are, read again only when rows come or
    // go: reading them for every cell takes minutes in a long sheet.)
    let ctx = context(ydoc, sheetId)
    let r = 0 // row in the sheet as it's being changed
    let bi = 0
    let ai = 0
    const setRow = (oldRow, newRow) => {
      const width = Math.max(oldRow.length, newRow.length)
      for (let c = 0; c < width; c++) {
        if ((oldRow[c] ?? '') === (newRow[c] ?? '')) continue
        const v = newRow[c] ?? ''
        setCell(ydoc, sheetId, r, c, asText && v.startsWith('=') ? `'${v}` : v, ctx)
        changed = true
      }
    }
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i]
      if (!p.added && !p.removed) { r += p.count; bi += p.count; ai += p.count; continue }
      // Removed rows followed by added ones: changed rows, cell by cell (as
      // many as pair up); the rest are removed or added.
      const removed = p.removed ? p.count : 0
      const next = p.removed && parts[i + 1]?.added ? parts[++i] : (p.added ? p : null)
      const added = next ? next.count : 0
      const paired = Math.min(removed, added)
      for (let k = 0; k < paired; k++) { setRow(before[bi], after[ai]); r++; bi++; ai++ }
      if (removed > paired) { deleteRows(ydoc, sheetId, r, removed - paired); ctx = context(ydoc, sheetId); bi += removed - paired; changed = true }
      if (added > paired) {
        insertRows(ydoc, sheetId, r, added - paired)
        ctx = context(ydoc, sheetId)
        for (let k = paired; k < added; k++) { setRow([], after[ai]); r++; ai++ }
        changed = true
      }
    }
  }, 'local')
  return changed
}

// Which lines went and came. A long file with nearly everything moved (sorted
// another way, say) would take minutes to match up: after a second it counts
// as all gone and all new, which comes to the same words.
function linesChanged (a, b) {
  return diffArrays(a, b, { timeout: 1000 }) || [{ removed: true, count: a.length }, { added: true, count: b.length }]
}

// Enough rows and columns for a cell at (rows - 1, cols - 1).
function ensure (ydoc, sheetId, rows, cols) {
  const s = sheetList(ydoc).find((x) => x.id === sheetId)
  if (!s) return
  if (s.rows.length < rows) insertRows(ydoc, sheetId, s.rows.length, rows - s.rows.length)
  if (s.cols.length < cols) insertCols(ydoc, sheetId, s.cols.length, cols - s.cols.length)
}

// Someone's own .csv or .tsv, saved back with only the values that changed
// changed: "007" stays 007 and "1.50" stays 1.50, with the quotes and the
// separators it had. raw: the file's text; base and now: the sheet as CSV
// when it was read, and as it is.
export function mendCsv (raw, base, now, delimiter = ',') {
  if (base === now) return raw
  const own = parseCsv(raw, { delimiter, raw: true })
  const was = parseCsv(base)
  const next = parseCsv(now)
  const quoted = own.length > 0 && own.flat().filter((f) => f.value).every((f) => f.raw.startsWith('"'))
  const write = (v) => (quoted || v.includes(delimiter) || /["\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  const key = (r) => r.join('\u0001')
  const width = (r) => { let n = r.length; while (n && r[n - 1] === '') n--; return n }
  const rowOf = (mine, old, r) => Array.from({ length: Math.max(width(r), Math.min(mine.length, r.length) || 0, mine.length && width(r) <= mine.length && !old.slice(r.length).some(Boolean) ? mine.length : 0) }, (_, c) => ((r[c] ?? '') === (old[c] ?? '') && mine[c] ? mine[c].raw : write(r[c] ?? ''))).join(delimiter)
  const out = []
  let i = 0
  let j = 0
  const parts = linesChanged(was.map(key), next.map(key))
  let usual = 0
  for (const r of own) if (r.length > usual) usual = r.length
  for (let q = 0; q < parts.length; q++) {
    const p = parts[q]
    if (!p.added && !p.removed) { for (let k = 0; k < p.count; k++, i++, j++) out.push((own[i] || []).map((f) => f.raw).join(delimiter)); continue }
    const gone = p.removed ? p.count : 0
    const come = p.added ? p.count : parts[q + 1]?.added ? parts[++q].count : 0
    for (let k = 0; k < come; k++) out.push(k < gone ? rowOf(own[i + k] || [], was[i + k], next[j + k]) : Array.from({ length: Math.max(usual, width(next[j + k])) }, (_, c) => write(next[j + k][c] ?? '')).join(delimiter))
    i += gone
    j += come
  }
  // (Empty lines at the end of the file.)
  for (; i < own.length; i++) out.push(own[i].map((f) => f.raw).join(delimiter))
  return out.join('\n') + (/\n$/.test(raw) || !raw ? '\n' : '')
}
