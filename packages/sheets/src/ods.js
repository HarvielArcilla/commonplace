// .ods (OpenDocument spreadsheet) import and export for commonSheets (runs
// in the background process): values, formulas (translated between
// OpenFormula's [.A1] references and ours), bold, italic, underline,
// colors, alignment, column widths and number kinds.

import { openOdf, writeOdf, kids, kid, attr, byTag, odfText, lengthToPx, escapeXml, NS } from '@commonplace/core/odf'
import { addSheet, sheetList, readSheet, setCell, styleRange, setWidth, context, DEFAULT_WIDTH } from './model.js'
import { isError, quoteSheet } from './formula.js'
import { clearSheets } from './convert.js'

const MAX_ROWS = 100000
const MAX_COLS = 1024
const DAY = 86400000
const EPOCH = Date.UTC(1899, 11, 30) // spreadsheets count days from here

// ---- formulas ------------------------------------------------------------------------

// Parts of a formula outside "strings", changed by fn.
const outsideStrings = (text, fn) => text.split(/("(?:[^"]|"")*")/).map((part, i) => (i % 2 ? part : fn(part))).join('')

// "of:=SUM([.A1:.B2];[$Other.C3])" -> "=SUM(A1:B2,Other!C3)"
export function fromOpenFormula (formula) {
  const f = String(formula).replace(/^(of|oooc|msoxl):/, '')
  return outsideStrings(f.startsWith('=') ? f : `=${f}`, (part) => part
    .replace(/\[([^\]]+)\]/g, (_, ref) => {
      let sheetOf = null
      return ref.split(':').map((end) => {
        const m = /^\$?(?:'((?:[^']|'')+)'|([^.']*))\.(\$?[A-Za-z]{1,3}\$?\d+|\$?[A-Za-z]{1,3}|\$?\d+)$/.exec(end.trim())
        if (!m) return end
        const name = m[1] != null ? m[1].replace(/''/g, "'") : m[2]
        const cell = m[3]
        if (!name || name === sheetOf) return cell
        sheetOf = name
        return `${quoteSheet(name)}!${cell}`
      }).join(':')
    })
    .replace(/;/g, ','))
}

// "=SUM(A1:B2,Other!C3)" -> "of:=SUM([.A1:.B2];[$Other.C3])"
export function toOpenFormula (input) {
  const ref = /(?<![A-Za-z0-9_.!'$])(?:('(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_]*)!)?(\$?[A-Za-z]{1,3}\$?\d+)(?::(\$?[A-Za-z]{1,3}\$?\d+))?(?![A-Za-z0-9_(])/g
  return 'of:' + outsideStrings(String(input), (part) => part
    .replace(ref, (_, sheet, a, b) => {
      const name = sheet ? `$${sheet.startsWith("'") ? sheet : `'${sheet}'`}` : ''
      return `[${name}.${a}${b ? `:.${b}` : ''}]`
    })
    .replace(/,/g, ';'))
}

// ---- import ----------------------------------------------------------------------------

// Fills an empty spreadsheet from an .ods file.
export async function importOds (ydoc, bytes) {
  const pkg = await openOdf(bytes, 'ods')
  const content = await pkg.xml('content.xml')
  const styles = readStyles(content)
  const tables = byTag(content, 'table:table')
  let warnings = 0
  const sheets = []
  for (const t of tables) {
    const cells = []
    const widths = []
    let col = 0
    for (const c of byTag(t, 'table:table-column')) {
      const n = Math.min(Number(attr(c, 'table:number-columns-repeated')) || 1, MAX_COLS)
      const w = styles.cols.get(attr(c, 'table:style-name'))
      for (let i = 0; i < n && col < MAX_COLS; i++) widths[col++] = w
    }
    let r = 0
    for (const row of rowsOf(t)) {
      const repeat = Number(attr(row, 'table:number-rows-repeated')) || 1
      const filled = kids(row).some((c) => hasContent(c))
      if (!filled) { r += repeat; if (r > MAX_ROWS) break; continue } // (often a million empty rows)
      for (let k = 0; k < Math.min(repeat, 1000) && r < MAX_ROWS; k++, r++) {
        let c = 0
        for (const cell of kids(row)) {
          if (cell.nodeName !== 'table:table-cell' && cell.nodeName !== 'table:covered-table-cell') continue
          const span = Number(attr(cell, 'table:number-columns-repeated')) || 1
          if (hasContent(cell)) {
            for (let j = 0; j < Math.min(span, MAX_COLS) && c + j < MAX_COLS; j++) {
              const read = readCell(cell, styles)
              if (read.lossy) warnings++
              cells.push({ r, c: c + j, ...read })
            }
          }
          c += span
          if (c >= MAX_COLS) break
        }
      }
      if (r >= MAX_ROWS) { warnings++; break }
    }
    sheets.push({ name: attr(t, 'table:name') || `Sheet ${sheets.length + 1}`, cells, widths })
  }
  fillSheets(ydoc, sheets)
  return { warnings }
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
    if (!made.length) addSheet(ydoc, { name: 'Sheet 1' })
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

function * rowsOf (table) {
  for (const n of kids(table)) {
    if (n.nodeName === 'table:table-row') yield n
    else if (['table:table-rows', 'table:table-header-rows', 'table:table-row-group'].includes(n.nodeName)) yield * rowsOf(n)
  }
}

const hasContent = (cell) => Boolean(attr(cell, 'office:value-type') || attr(cell, 'table:formula') || kid(cell, 'text:p'))

function readCell (cell, styles) {
  const type = attr(cell, 'office:value-type')
  const formula = attr(cell, 'table:formula')
  const style = styles.cells.get(attr(cell, 'table:style-name')) || null
  let input = ''
  let nf = null
  if (formula) input = fromOpenFormula(formula)
  else if (type === 'float' || type === 'currency' || type === 'percentage') input = attr(cell, 'office:value') ?? ''
  else if (type === 'date') {
    const d = Date.parse(attr(cell, 'office:date-value') + (/T|Z/.test(attr(cell, 'office:date-value') || '') ? '' : 'T00:00:00Z'))
    input = Number.isFinite(d) ? String(Math.round((d - EPOCH) / DAY * 1e6) / 1e6) : odfText(kid(cell, 'text:p'))
    nf = 'date'
  } else if (type === 'boolean') input = attr(cell, 'office:boolean-value') === 'true' ? 'TRUE' : 'FALSE'
  else if (type === 'time') input = odfText(kid(cell, 'text:p'))
  else {
    input = kids(cell, 'text:p').map(odfText).join('\n')
    if (input.startsWith('=')) input = `'${input}` // text, not a formula
  }
  if (type === 'percentage') nf = 'percent'
  if (type === 'currency') nf = 'currency'
  const s = { ...(style || {}), ...(nf ? { nf } : {}) }
  return { input: String(input), style: Object.keys(s).length ? s : null, lossy: false }
}

// Automatic styles: what a cell's or column's style name means.
function readStyles (doc) {
  const cells = new Map()
  const cols = new Map()
  for (const st of byTag(doc, 'style:style')) {
    const name = attr(st, 'style:name')
    if (attr(st, 'style:family') === 'table-column') {
      const w = lengthToPx(attr(kid(st, 'style:table-column-properties'), 'style:column-width'))
      if (w) cols.set(name, w)
      continue
    }
    if (attr(st, 'style:family') !== 'table-cell') continue
    const text = kid(st, 'style:text-properties')
    const cell = kid(st, 'style:table-cell-properties')
    const para = kid(st, 'style:paragraph-properties')
    const out = {}
    if (attr(text, 'fo:font-weight') === 'bold') out.b = true
    if (attr(text, 'fo:font-style') === 'italic') out.i = true
    if (attr(text, 'style:text-underline-style') && attr(text, 'style:text-underline-style') !== 'none') out.u = true
    const fg = attr(text, 'fo:color')
    if (/^#[0-9a-f]{6}$/i.test(fg || '') && fg.toLowerCase() !== '#000000') out.fg = fg.toLowerCase()
    const bg = attr(cell, 'fo:background-color')
    if (/^#[0-9a-f]{6}$/i.test(bg || '') && bg.toLowerCase() !== '#ffffff') out.bg = bg.toLowerCase()
    const al = { start: 'left', left: 'left', center: 'center', end: 'right', right: 'right' }[attr(para, 'fo:text-align')]
    if (al) out.al = al
    if (Object.keys(out).length) cells.set(name, out)
  }
  return { cells, cols }
}

// ---- export ------------------------------------------------------------------------------

export async function exportOds (ydoc, { title = '' } = {}) {
  const styles = new Map() // JSON of a cell style -> its name
  const styleName = (st) => {
    if (!st) return null
    const key = JSON.stringify({ b: st.b, i: st.i, u: st.u, fg: st.fg, bg: st.bg, al: st.al })
    if (key === '{}') return null
    if (!styles.has(key)) styles.set(key, `ce${styles.size + 1}`)
    return styles.get(key)
  }
  const colStyles = new Map()
  const tables = []
  for (const s of sheetList(ydoc)) {
    const sheet = readSheet(ydoc, s.id)
    let maxR = -1
    let maxC = -1
    for (const [r, c] of sheet.filled()) { maxR = Math.max(maxR, r); maxC = Math.max(maxC, c) }
    const cols = []
    for (let c = 0; c <= Math.max(maxC, 0); c++) {
      const px = sheet.widths[c] || DEFAULT_WIDTH
      if (!colStyles.has(px)) colStyles.set(px, `co${colStyles.size + 1}`)
      cols.push(`<table:table-column table:style-name="${colStyles.get(px)}"/>`)
    }
    const rows = []
    for (let r = 0; r <= maxR; r++) {
      const out = []
      for (let c = 0; c <= maxC; c++) out.push(cellXml(sheet.get(r, c), styleName))
      rows.push(`<table:table-row>${out.join('')}</table:table-row>`)
    }
    if (!rows.length) rows.push('<table:table-row><table:table-cell/></table:table-row>')
    tables.push(`<table:table table:name="${escapeXml(s.name)}">${cols.join('')}${rows.join('')}</table:table>`)
  }
  const auto = [
    ...[...colStyles].map(([px, name]) => `<style:style style:name="${name}" style:family="table-column"><style:table-column-properties style:column-width="${(px / 96).toFixed(3)}in"/></style:style>`),
    ...[...styles].map(([key, name]) => {
      const st = JSON.parse(key)
      const text = [st.b && 'fo:font-weight="bold"', st.i && 'fo:font-style="italic"', st.u && 'style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"', st.fg && `fo:color="${st.fg}"`].filter(Boolean).join(' ')
      return `<style:style style:name="${name}" style:family="table-cell">${st.bg ? `<style:table-cell-properties fo:background-color="${st.bg}"/>` : ''}${st.al ? `<style:paragraph-properties fo:text-align="${{ left: 'start', center: 'center', right: 'end' }[st.al]}"/>` : ''}${text ? `<style:text-properties ${text}/>` : ''}</style:style>`
    })
  ].join('')
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS} office:version="1.3"><office:automatic-styles>${auto}</office:automatic-styles><office:body><office:spreadsheet>${tables.join('')}</office:spreadsheet></office:body></office:document-content>`
  return writeOdf('ods', { content, title })
}

function cellXml (cell, styleName) {
  if (!cell || (cell.input == null && cell.value == null)) return '<table:table-cell/>'
  const sn = styleName(cell.style)
  const st = sn ? ` table:style-name="${sn}"` : ''
  const v = cell.value
  const formula = typeof cell.input === 'string' && cell.input.startsWith('=') ? ` table:formula="${escapeXml(toOpenFormula(cell.input))}"` : ''
  const shown = `<text:p>${escapeXml(cell.text ?? (v == null || isError(v) ? '' : String(v)))}</text:p>`
  if (typeof v === 'number') {
    const kind = cell.style?.nf === 'percent' ? 'percentage' : cell.style?.nf === 'currency' ? 'currency' : 'float'
    if (cell.style?.nf === 'date') {
      const iso = new Date(EPOCH + v * DAY).toISOString().replace(/\.000Z$/, '').replace(/T00:00:00$/, '')
      return `<table:table-cell${st}${formula} office:value-type="date" office:date-value="${iso}">${shown}</table:table-cell>`
    }
    return `<table:table-cell${st}${formula} office:value-type="${kind}"${kind === 'currency' ? ' office:currency="USD"' : ''} office:value="${v}">${shown}</table:table-cell>`
  }
  if (typeof v === 'boolean') return `<table:table-cell${st}${formula} office:value-type="boolean" office:boolean-value="${v}">${shown}</table:table-cell>`
  return `<table:table-cell${st}${formula} office:value-type="string">${shown}</table:table-cell>`
}
