// .csv import and export for commonSheets, and clearing a file to fill it.
// (Excel workbooks are read and written in xlsx/.)

import { diffArrays } from 'diff'
import {
  addSheet, sheetList, readSheet, setCell, context, insertRows, insertCols, deleteRows, SHEETS, SHEET_DATA, CHARTS, NAMES, TABLES
} from './model.js'
import { RULES } from './rules.js'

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

export function parseCsv (text) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  const src = String(text).replace(/^\uFEFF/, '')
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i++ } else if (ch === '"') quoted = false
      else field += ch
    } else if (ch === '"' && field === '') quoted = true
    else if (ch === ',' || ch === '\t') { row.push(field); field = '' } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(field); rows.push(row); row = []; field = ''
    } else field += ch
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row) }
  return rows
}

export function importCsv (ydoc, text, { name = 'Sheet 1' } = {}) {
  const rows = parseCsv(text)
  const width = Math.max(0, ...rows.map((r) => r.length))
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
  for (const name of [SHEET_DATA, RULES, CHARTS, NAMES, TABLES]) {
    const map = ydoc.getMap(name)
    for (const k of [...map.keys()]) map.delete(k)
  }
}

// The first sheet's CSV, edited outside commonplace (in an Open folder: by
// hand, a script or an AI), brought back in. Only cells whose text changed
// are set, as if typed (so "=SUM(B2:B9)" is a formula); a cell nobody
// changed keeps its formula and style. Rows added or removed in the file
// are added or removed in the sheet, so the rows below keep their cells.
export function applyCsv (ydoc, text, sheetId = sheetList(ydoc)[0]?.id) {
  if (!sheetId) return false
  const before = parseCsv(exportCsv(ydoc, sheetId))
  const after = parseCsv(String(text))
  const line = (row) => row.join('\u0001')
  const parts = diffArrays(before.map(line), after.map(line))
  let changed = false
  ydoc.transact(() => {
    let r = 0 // row in the sheet as it's being changed
    let bi = 0
    let ai = 0
    const setRow = (oldRow, newRow) => {
      const width = Math.max(oldRow.length, newRow.length)
      ensure(ydoc, sheetId, r + 1, width)
      for (let c = 0; c < width; c++) {
        if ((oldRow[c] ?? '') === (newRow[c] ?? '')) continue
        setCell(ydoc, sheetId, r, c, newRow[c] ?? '')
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
      if (removed > paired) { deleteRows(ydoc, sheetId, r, removed - paired); bi += removed - paired; changed = true }
      if (added > paired) {
        insertRows(ydoc, sheetId, r, added - paired)
        for (let k = paired; k < added; k++) { setRow([], after[ai]); r++; ai++ }
        changed = true
      }
    }
  }, 'local')
  return changed
}

// Enough rows and columns for a cell at (rows - 1, cols - 1).
function ensure (ydoc, sheetId, rows, cols) {
  const s = sheetList(ydoc).find((x) => x.id === sheetId)
  if (!s) return
  if (s.rows.length < rows) insertRows(ydoc, sheetId, s.rows.length, rows - s.rows.length)
  if (s.cols.length < cols) insertCols(ydoc, sheetId, s.cols.length, cols - s.cols.length)
}
