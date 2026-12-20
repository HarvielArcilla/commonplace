// .xlsx and .csv import and export for commonSheets (runs in the background
// process). Formulas travel as formulas, with their last computed result,
// so the file opens with numbers in Excel, Numbers and Google Sheets.

import ExcelJS from 'exceljs'
import { diffArrays } from 'diff'
import {
  addSheet, sheetList, readSheet, setCell, styleRange, setWidth, setFreeze, context, insertRows, insertCols, deleteRows, SHEETS, SHEET_DATA, CHARTS, DEFAULT_WIDTH
} from './model.js'
import { isError, a1, parseA1 } from './formula.js'
import { RULES, addRule, storeRange } from './rules.js'

const NUMBER_FORMATS = { number: '#,##0.00', percent: '0%', currency: '$#,##0.00', date: 'yyyy-mm-dd', text: '@' }
const argb = (hex) => `FF${hex.replace('#', '').toUpperCase()}`
const hex = (argbValue) => (typeof argbValue === 'string' && argbValue.length >= 6 ? `#${argbValue.slice(-6).toLowerCase()}` : null)

export async function exportXlsx (ydoc) {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'commonSheets'
  const used = new Set()
  for (const s of sheetList(ydoc)) {
    let name = s.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet'
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${name.slice(0, 28)} ${i}`
    used.add(name.toLowerCase())
    const ws = wb.addWorksheet(name)
    const sheet = readSheet(ydoc, s.id)
    sheet.widths.forEach((px, c) => { if (px !== DEFAULT_WIDTH) ws.getColumn(c + 1).width = Math.round(px / 7) })
    for (const [r, c] of sheet.filled()) {
      const cell = sheet.get(r, c)
      if (!cell) continue
      const x = ws.getCell(r + 1, c + 1)
      if (typeof cell.input === 'string' && cell.input.startsWith('=')) {
        x.value = { formula: cell.input.slice(1), result: isError(cell.value) ? { error: cell.value.code } : cell.value ?? undefined }
      } else if (cell.value != null) {
        x.value = cell.value
      }
      const st = cell.style
      if (!st) continue
      if (st.b || st.i || st.u || st.fg) x.font = { bold: st.b || undefined, italic: st.i || undefined, underline: st.u || undefined, color: st.fg ? { argb: argb(st.fg) } : undefined }
      if (st.al) x.alignment = { horizontal: st.al }
      if (st.bg) x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(st.bg) } }
      if (st.nf && NUMBER_FORMATS[st.nf]) x.numFmt = st.dp != null && st.nf === 'number' ? `#,##0${st.dp ? '.' + '0'.repeat(st.dp) : ''}` : NUMBER_FORMATS[st.nf]
    }
    exportSheetExtras(ws, sheet)
  }
  return Buffer.from(await wb.xlsx.writeBuffer())
}

// Frozen rows and columns, dropdowns, checkboxes and conditional formats.
// (Charts stay in commonSheets: the .xlsx writer can't draw them.)
function exportSheetExtras (ws, sheet) {
  if (sheet.freeze.rows || sheet.freeze.cols) ws.views = [{ state: 'frozen', xSplit: sheet.freeze.cols, ySplit: sheet.freeze.rows }]
  const ref = (at) => `${a1(at.r0, at.c0)}:${a1(at.r1, at.c1)}`
  for (const { rule, at } of sheet.checks) {
    const v = rule.check === 'list'
      ? { type: 'list', allowBlank: true, formulae: [`"${(rule.options || []).map((o) => o.replace(/[",]/g, ' ')).join(',')}"`] }
      : rule.check === 'checkbox'
        ? { type: 'list', allowBlank: true, formulae: ['"TRUE,FALSE"'] }
        : { type: 'decimal', allowBlank: true, operator: 'between', formulae: [Number(rule.min ?? -1e15), Number(rule.max ?? 1e15)] }
    ws.dataValidations.add(ref(at), { ...v, showErrorMessage: false })
  }
  for (const { rule, at } of sheet.formats) {
    const style = {}
    if (rule.style?.bg) style.fill = { type: 'pattern', pattern: 'solid', bgColor: { argb: argb(rule.style.bg) } }
    if (rule.style?.fg || rule.style?.b) style.font = { color: rule.style.fg ? { argb: argb(rule.style.fg) } : undefined, bold: rule.style.b || undefined }
    const cell = (operator, formulae) => ({ type: 'cellIs', operator, formulae, style })
    const x = {
      gt: () => cell('greaterThan', [Number(rule.a)]),
      lt: () => cell('lessThan', [Number(rule.a)]),
      eq: () => cell('equal', [Number.isFinite(Number(rule.a)) ? Number(rule.a) : `"${rule.a}"`]),
      between: () => cell('between', [Number(rule.a), Number(rule.b)]),
      contains: () => ({ type: 'containsText', operator: 'containsText', text: String(rule.a), style }),
      notEmpty: () => ({ type: 'expression', formulae: [`LEN(TRIM(${a1(at.r0, at.c0)}))>0`], style }),
      scale: () => ({ type: 'colorScale', cfvo: [{ type: 'min' }, { type: 'max' }], color: [{ argb: argb(rule.from || '#ffffff') }, { argb: argb(rule.to || '#5b8ad6') }] })
    }[rule.when]
    if (x) ws.addConditionalFormatting({ ref: ref(at), rules: [{ priority: 1, ...x() }] })
  }
}

// Frozen panes and dropdown lists from an .xlsx sheet.
function importSheetExtras (ydoc, id, ws) {
  const view = ws.views?.find((x) => x.state === 'frozen')
  if (view) setFreeze(ydoc, id, { rows: view.ySplit || 0, cols: view.xSplit || 0 })
  const groups = new Map()
  for (const [address, v] of Object.entries(ws.dataValidations?.model || {})) {
    if (v?.type !== 'list' || !/^"/.test(v.formulae?.[0] || '')) continue
    const options = v.formulae[0].slice(1, -1).split(',').map((o) => o.trim()).filter(Boolean)
    const key = options.join('\n')
    for (const part of address.replace(/^range:/, '').split(/\s+/)) {
      const [a, b] = part.split(':').map(parseA1)
      if (!a) continue
      const g = groups.get(key) || { options, r0: Infinity, c0: Infinity, r1: -1, c1: -1 }
      g.r0 = Math.min(g.r0, a.r); g.c0 = Math.min(g.c0, a.c)
      g.r1 = Math.max(g.r1, (b || a).r); g.c1 = Math.max(g.c1, (b || a).c)
      groups.set(key, g)
    }
  }
  const sheet = sheetList(ydoc).find((s) => s.id === id)
  for (const g of groups.values()) {
    const sel = { r0: g.r0, c0: g.c0, r1: Math.min(g.r1, sheet.rows.length - 1), c1: Math.min(g.c1, sheet.cols.length - 1) }
    const isBool = g.options.length === 2 && g.options.every((o) => /^(true|false)$/i.test(o))
    addRule(ydoc, { sheet: id, kind: 'check', range: storeRange(sheet, sel), ...(isBool ? { check: 'checkbox' } : { check: 'list', options: g.options }) })
  }
}

// Fills an empty spreadsheet (no sheets yet) from an .xlsx file.
export async function importXlsx (ydoc, bytes) {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(bytes)
  let warnings = 0
  ydoc.transact(() => {
    clearSheets(ydoc)
    const made = []
    wb.eachSheet((ws) => {
      const rows = Math.max(100, ws.actualRowCount + 20, ws.rowCount)
      const cols = Math.max(26, ws.actualColumnCount + 4, ws.columnCount)
      made.push({ ws, id: addSheet(ydoc, { name: ws.name, rows, cols }) })
    })
    if (!made.length) addSheet(ydoc, { name: 'Sheet 1' })
    // Cells second, so formulas can point at any sheet.
    for (const { ws, id } of made) {
      const ctx = context(ydoc, id)
      ws.columns?.forEach((col, i) => { if (col.width) setWidth(ydoc, id, i, col.width * 7) })
      ws.eachRow({ includeEmpty: false }, (row, r) => {
        row.eachCell({ includeEmpty: false }, (cell, c) => {
          const { input, style, lossy } = readXlsxCell(cell)
          if (lossy) warnings++
          if (input !== '') setCell(ydoc, id, r - 1, c - 1, input, ctx)
          if (style) styleRange(ydoc, id, { r0: r - 1, c0: c - 1, r1: r - 1, c1: c - 1 }, style)
        })
      })
      importSheetExtras(ydoc, id, ws)
    }
  })
  return { warnings }
}

function readXlsxCell (cell) {
  const v = cell.value
  let input = ''
  let lossy = false
  if (v && typeof v === 'object' && 'formula' in v) input = `=${v.formula}`
  else if (v && typeof v === 'object' && 'sharedFormula' in v) {
    input = v.result != null ? String(v.result) : ''
    lossy = true
  } else if (v instanceof Date) input = String((v.getTime() / 86400000) + 25569)
  else if (v && typeof v === 'object' && Array.isArray(v.richText)) input = v.richText.map((t) => t.text).join('')
  else if (v && typeof v === 'object' && 'text' in v) input = String(v.text)
  else if (v && typeof v === 'object' && 'error' in v) input = String(v.error)
  else if (typeof v === 'boolean') input = v ? 'TRUE' : 'FALSE'
  else if (v != null) input = String(v)
  const style = {}
  const f = cell.font || {}
  if (f.bold) style.b = true
  if (f.italic) style.i = true
  if (f.underline) style.u = true
  if (hex(f.color?.argb) && hex(f.color.argb) !== '#000000') style.fg = hex(f.color.argb)
  if (['left', 'center', 'right'].includes(cell.alignment?.horizontal)) style.al = cell.alignment.horizontal
  const bg = cell.fill?.type === 'pattern' && cell.fill.pattern === 'solid' ? hex(cell.fill.fgColor?.argb) : null
  if (bg && bg !== '#ffffff') style.bg = bg
  const fmt = String(cell.numFmt || '')
  if (v instanceof Date || /y{2}|d{1,2}[/-]|m{1,2}[/-]d/i.test(fmt)) style.nf = 'date'
  else if (fmt.includes('%')) style.nf = 'percent'
  else if (/[$€£¥]/.test(fmt)) style.nf = 'currency'
  else if (/0\.0/.test(fmt)) { style.nf = 'number'; style.dp = (fmt.split('.')[1] || '').replace(/[^0]/g, '').length }
  return { input, style: Object.keys(style).length ? style : null, lossy }
}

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
  for (const name of [SHEET_DATA, RULES, CHARTS]) {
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
