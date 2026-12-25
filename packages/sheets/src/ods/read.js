// An OpenDocument spreadsheet read as sheets of cells, each knowing the
// piece of the file it came from (save.js puts back what didn't change as
// it was). Rows and cells that repeat are one tag there, with a count.

import { $t, locale } from '@commonplace/words'
import { Odf, OdfStyles, attr, kid, kids, findAll, readText, toPx } from '@commonplace/formats/odf'
import { literal, maySpill } from '../formula.js'
import { MAX_CELLS } from '../convert.js'
import { fromOpenFormula } from './formulas.js'
import { codeOf, lookOfCode } from './formats.js'

// (As many as LibreOffice has. What only has a color is read no further than
// PAINTED rows and columns: whole ones are often colored.)
export const MAX_ROWS = 1048576
export const MAX_COLS = 16384
const PAINTED = { rows: 20000, cols: 1024, run: 1000 }
const DAY = 86400000
export const EPOCH = Date.UTC(1899, 11, 30) // spreadsheets count days from here

export const count = (n, what) => Math.max(1, Number(attr(n, `table:number-${what}-repeated`)) || 1)
const says = (c) => Boolean(attr(c, 'office:value-type') || attr(c, 'table:formula') || kid(c, 'text:p'))
const isCell = (n) => n.name === 'table:table-cell' || n.name === 'table:covered-table-cell'

export class Ods {
  static async open (bytes) {
    const o = new Ods()
    o.odf = await Odf.open(bytes, 'ods')
    o.styles = new OdfStyles(o.odf)
    o.looks = new Map()
    const book = kid(o.odf.body, 'office:spreadsheet')
    if (!book) throw new Error($t('This isn’t a spreadsheet commonplace can read.'))
    o.book = book
    o.left = new Set()
    let total = 0
    o.sheets = kids(book, 'table:table').map((node, i) => {
      const cols = []
      const rows = []
      let c = 0
      let r = 0
      const walk = (n) => {
        for (const k of kids(n)) {
          if (k.name === 'table:table-column') { const size = count(k, 'columns'); cols.push({ node: k, at: c, count: size }); c += size } else if (k.name === 'table:table-row') { const size = count(k, 'rows'); rows.push({ node: k, at: r, count: size }); r += size } else if (/^table:table-(rows|header-rows|row-group|columns|header-columns|column-group)$/.test(k.name)) walk(k)
          else if (k.name === 'table:shapes') { if (findAll(k, 'draw:object').length) o.left.add('charts'); if (findAll(k, 'draw:image').length > findAll(k, 'draw:object').length) o.left.add('pictures') }
        }
      }
      walk(node)
      const s = { merges: [], pictures: [], node, name: attr(node, 'table:name') || $t('Sheet {i}', { i: i + 1 }), cols, rows, height: r, width: c, cells: [], hidden: [], spilled: [] }
      for (const row of rows) {
        if (row.at >= MAX_ROWS) break
        const cells = cellRuns(row.node)
        const some = cells.some((x) => says(x.node) || (row.count < 1000 && x.count < 200 && filled(o, x, s)))
        if (/^(collapse|filter)$/.test(attr(row.node, 'table:visibility') || '')) for (let k = 0; k < Math.min(row.count, 5000); k++) s.hidden.push([row.at + k, attr(row.node, 'table:visibility') === 'filter' ? 1 : 2])
        for (const x of cells) {
          if (x.at >= MAX_COLS || row.count > 1 || x.count > 1) continue
          const span = (what) => Math.max(1, Number(attr(x.node, `table:number-${what}-spanned`)) || 1)
          const [h, w] = [span('rows'), span('columns')]
          if (h > 1 || w > 1) s.merges.push({ r0: row.at, c0: x.at, r1: Math.min(MAX_ROWS, row.at + h) - 1, c1: Math.min(MAX_COLS, x.at + w) - 1 })
          kids(x.node).filter((k) => k.name.startsWith('draw:')).forEach((k, nth) => {
            const href = k.name === 'draw:frame' && !kid(k, 'draw:object') && attr(kid(k, 'draw:image'), 'xlink:href')
            const [pw, ph] = [toPx(attr(k, 'svg:width')), toPx(attr(k, 'svg:height'))]
            if (href && pw && ph) s.pictures.push({ r: row.at, c: x.at, nth, href, w: Math.round(pw), h: Math.round(ph), alt: textIn(kid(k, 'svg:desc')) || textIn(kid(k, 'svg:title')) })
            else o.left.add(findAll(x.node, 'draw:object').length ? 'charts' : 'pictures')
          })
        }
        if (!some) continue
        for (const x of cells) {
          if (x.at >= MAX_COLS) break
          if (kid(x.node, 'office:annotation')) o.left.add('comments')
          const read = o.cell(x, s)
          if (!read) continue
          const span = (what) => Number(attr(x.node, `table:number-matrix-${what}-spanned`)) || 1
          if (span('rows') * span('columns') > 1 && maySpill(read.input)) s.spilled.push({ r0: row.at, c0: x.at, r1: row.at + span('rows') - 1, c1: x.at + span('columns') - 1 })
          // (Filled by a formula elsewhere, which fills it again.)
          else if (s.spilled.some((p) => row.at >= p.r0 && row.at <= p.r1 && x.at >= p.c0 && x.at <= p.c1)) { if (!read.style) continue; read.input = '' }
          const only = read.input === '' // a color, and nothing in it
          const rowsHere = Math.min(row.count, only ? PAINTED.run : Infinity, (only ? PAINTED.rows : MAX_ROWS) - row.at)
          const colsHere = Math.min(x.count, (only ? PAINTED.cols : MAX_COLS) - x.at)
          for (let k = 0; k < rowsHere; k++) {
            for (let j = 0; j < colsHere; j++) {
              if (++total > MAX_CELLS) throw new Error($t('This file has more than {MAXCELLS} filled cells, which is over the spreadsheet limit.', { MAXCELLS: MAX_CELLS.toLocaleString(locale()) }))
              s.cells.push({ r: row.at + k, c: x.at + j, ...read })
            }
          }
        }
      }
      return s
    })
    if (kid(book, 'table:data-pilot-tables')) o.left.add($t('pivot tables'))
    return o
  }

  // The style a cell has: its own, or its row's or column's.
  styleOf (x, s) {
    return attr(x.node, 'table:style-name') || attr(x.node.up, 'table:default-cell-style-name') || attr(s.cols.find((c) => x.at >= c.at && x.at < c.at + c.count)?.node, 'table:default-cell-style-name') || null
  }

  look (name) {
    if (!name) return null
    if (this.looks.has(name)) return this.looks.get(name)
    const st = this.styles
    const v = (group, prop) => st.value('table-cell', name, group, prop)
    const T = 'style:text-properties'
    const out = {}
    if (v(T, 'fo:font-weight') === 'bold' || Number(v(T, 'fo:font-weight')) >= 600) out.b = true
    if (v(T, 'fo:font-style') === 'italic') out.i = true
    if ((v(T, 'style:text-underline-style') || 'none') !== 'none') out.u = true
    const color = (x) => (/^#[0-9a-f]{6}$/i.test(x || '') ? x.toLowerCase() : null)
    const fg = color(v(T, 'fo:color'))
    if (fg && fg !== '#000000') out.fg = fg
    const bg = color(v('style:table-cell-properties', 'fo:background-color'))
    if (bg && bg !== '#ffffff') out.bg = bg
    const al = v('style:table-cell-properties', 'style:text-align-source') === 'value-type' ? null : { start: 'left', left: 'left', center: 'center', end: 'right', right: 'right' }[v('style:paragraph-properties', 'fo:text-align')]
    if (al) out.al = al
    let data = null
    for (const n of st.chain('table-cell', name)) data = attr(n, 'style:data-style-name') || data
    Object.assign(out, lookOfCode(codeOf(st.data.get(data), st.data)))
    const look = Object.keys(out).length ? out : null
    this.looks.set(name, look)
    return look
  }

  // What's in a cell: { input, style, last }, or null for nothing.
  cell (x, s) {
    const node = x.node
    const type = attr(node, 'office:value-type')
    const formula = attr(node, 'table:formula')
    const look = this.look(this.styleOf(x, s))
    if (!says(node)) return look?.bg ? { input: '', style: look } : null
    const text = () => kids(node, 'text:p').map(readText).join('\n')
    let value = null
    let nf = null
    if (type === 'float' || type === 'currency' || type === 'percentage') { value = Number(attr(node, 'office:value')); if (type !== 'float') nf = type === 'currency' ? 'currency' : 'percent' } else if (type === 'date') {
      const d = attr(node, 'office:date-value') || ''
      const t = Date.parse(d + (/T/.test(d) ? 'Z' : 'T00:00:00Z'))
      value = Number.isFinite(t) ? Math.round((t - EPOCH) / DAY * 1e8) / 1e8 : text()
      nf = 'date'
    } else if (type === 'time') {
      const m = /^(-?)PT?(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/.exec(attr(node, 'office:time-value') || '')
      value = m ? (m[1] ? -1 : 1) * (Number(m[2] || 0) / 24 + Number(m[3] || 0) / 1440 + Number(m[4] || 0) / 86400) : text()
      if (m && !look?.fmt) nf = 'time'
    } else if (type === 'boolean') value = attr(node, 'office:boolean-value') === 'true'
    else value = text()
    if (typeof value === 'number' && !Number.isFinite(value)) value = text()
    const style = { ...look, ...(nf && !look?.nf ? (nf === 'time' ? { nf: 'date', fmt: 'hh:mm:ss' } : { nf, ...(nf === 'currency' && attr(node, 'office:currency') && attr(node, 'office:currency') !== 'USD' ? { cur: attr(node, 'office:currency') } : {}) }) : {}) }
    const input = formula ? fromOpenFormula(formula) : typeof value === 'boolean' ? (value ? 'TRUE' : 'FALSE') : typeof value === 'number' ? String(value) : value !== '' && (/^['=]/.test(value) || literal(value) !== value) ? `'${value}` : value
    const error = formula && typeof value === 'string' && /^(#[A-Z/0!?]+|Err:\d+)$/.test(value) ? { error: value } : null
    return { input, style: Object.keys(style).length ? style : null, ...(formula ? { last: error || value } : {}) }
  }

  widthOf (col) { return toPx(this.styles.value('table-column', attr(col.node, 'table:style-name'), 'style:table-column-properties', 'style:column-width')) }
}

// A row's cells: [{ node, at, count }].
export function cellRuns (row) {
  let c = 0
  return kids(row).filter(isCell).map((node) => { const x = { node, at: c, count: count(node, 'columns') }; c += x.count; return x })
}

const textIn = (n) => (n ? readText(n).trim().slice(0, 500) : '')
const filled = (o, x, s) => Boolean(o.look(o.styleOf(x, s))?.bg)
