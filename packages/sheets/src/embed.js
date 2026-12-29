// Charts and cells taken out of a spreadsheet, to show in another file
// (@commonplace/core/embed): plain values, looks and all. No DOM code.
//
//   a part: { type: 'chart', id } or { type: 'cells', sheet, range } (the
//   range kept by row and column ids, as in rules.js, so it follows its cells)

import { $t } from '@commonplace/words'
import { CHARTS, TABLES, colName, readSheet, sheetList } from './model.js'
import { CHART_TYPES, chartData } from './charts.js'
import { resolveRange, storeRange } from './rules.js'
import { formatCode } from './xlsx/styles.js'

export const MOST_ROWS = 200
export const MOST_COLS = 30

export const rangeName = ({ r0, c0, r1, c1 }) => `${colName(c0)}${r0 + 1}${r0 === r1 && c0 === c1 ? '' : `:${colName(c1)}${r1 + 1}`}`

// "B2:D9" (or "B2") on a sheet, or null.
export function parseRange (text, sheet) {
  const m = /^\s*([a-z]{1,3})(\d+)\s*(?::\s*([a-z]{1,3})(\d+))?\s*$/i.exec(text || '')
  if (!m) return null
  const col = (s) => [...s.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1
  const [r, c] = [[Number(m[2]) - 1, Number(m[4] || m[2]) - 1], [col(m[1]), col(m[3] || m[1])]].map((x) => x.sort((a, b) => a - b))
  return r[0] < 0 || r[1] >= sheet.rows.length || c[1] >= sheet.cols.length ? null : { r0: r[0], r1: r[1], c0: c[0], c1: c[1] }
}

// From the first cell with something in it to the last.
export function usedRange (sheet) {
  let out = null
  for (const [r, c] of sheet.filled()) out = out ? { r0: Math.min(out.r0, r), c0: Math.min(out.c0, c), r1: Math.max(out.r1, r), c1: Math.max(out.c1, c) } : { r0: r, c0: c, r1: r, c1: c }
  return out
}

// Everything there is to take: { charts: [{ part, what }], sheets: [{ id,
// name, range: the used one, or null }], tables: [{ part, what }] }.
export function takeable (ydoc) {
  const sheets = sheetList(ydoc)
  const nameOf = (id) => sheets.find((s) => s.id === id)?.name
  const charts = [...ydoc.getMap(CHARTS)].filter(([, c]) => nameOf(c?.sheet)).sort(([, a], [, b]) => (a.created || 0) - (b.created || 0))
    .map(([id, c]) => ({ part: { type: 'chart', id }, what: c.title ? $t('Chart “{title}”', { title: c.title }) : $t('{chart} on {sheet}', { chart: CHART_TYPES[c.type] || $t('Chart'), sheet: nameOf(c.sheet) }) }))
  const tables = [...ydoc.getMap(TABLES)].filter(([, t]) => nameOf(t?.sheet)).map(([name, t]) => ({ part: { type: 'cells', sheet: t.sheet, range: t.range }, what: $t('Table {name}', { name }) }))
  return { charts, tables, sheets: sheets.map((s) => ({ id: s.id, name: s.name, range: usedRange(readSheet(ydoc, s.id)) })) }
}

export function cellsPart (ydoc, sheetId, range) {
  const sheet = sheetList(ydoc).find((s) => s.id === sheetId)
  return { part: { type: 'cells', sheet: sheetId, range: storeRange(sheet, range) }, what: `${sheet.name}, ${rangeName(range)}` }
}

// A part as it is now, or null if it's gone:
//   { form: 'chart', type, stack, title, w, h, labels, series: [{ name, values, fmt, line, second }], x, xName, trend }
//   { form: 'table', widths, rows: [[{ text, b, i, u, al, fg, bg }]] }
export function take (ydoc, part) {
  if (part.type === 'chart') {
    const chart = ydoc.getMap(CHARTS).get(part.id)
    const data = chart && chartData(ydoc, chart)
    if (!data) return null
    const sheet = readSheet(ydoc, chart.sheet)
    const at = resolveRange(sheet, chart.range)
    const fmtOf = (c) => { for (let r = at.r1; r >= at.r0; r--) { const x = sheet.get(r, c); if (typeof x?.value === 'number') { const f = formatCode(x.style || {}); return f === 'General' ? null : f } } return null }
    return { form: 'chart', type: chart.type, stack: chart.stack || '', title: chart.title || '', w: chart.w, h: chart.h, labels: data.labels, series: data.series.map((s) => ({ name: s.name, values: s.values, fmt: fmtOf(s.col), ...(s.line ? { line: true } : {}), ...(s.second ? { second: true } : {}) })), ...(data.x ? { x: data.x, xName: data.xName } : {}), ...(chart.trend ? { trend: true } : {}) }
  }
  const sheet = readSheet(ydoc, part.sheet)
  const at = sheet && resolveRange(sheet, part.range)
  if (!at) return null
  const used = usedRange(sheet)
  // (A whole column stops where there's nothing more in it.)
  const [r1, c1] = [part.range.rows ? at.r1 : Math.min(at.r1, used?.r1 ?? at.r0), part.range.cols ? at.c1 : Math.min(at.c1, used?.c1 ?? at.c0)]
  const cols = Array.from({ length: Math.min(MOST_COLS, c1 - at.c0 + 1) }, (_, i) => at.c0 + i)
  const rows = []
  for (let r = at.r0; r <= r1 && rows.length < MOST_ROWS; r++) {
    if (sheet.hidden.has(r)) continue
    rows.push(cols.map((c) => {
      const x = sheet.get(r, c)
      const look = x?.look || x?.style || {}
      const al = look.al || (typeof x?.value === 'number' ? 'right' : null)
      return { text: x?.text || '', ...Object.fromEntries(['b', 'i', 'u', 'fg', 'bg'].filter((k) => look[k]).map((k) => [k, look[k]])), ...(al ? { al } : {}) }
    }))
  }
  return { form: 'table', widths: cols.map((c) => sheet.widths[c]), rows, more: r1 - at.r0 + 1 > MOST_ROWS || c1 - at.c0 + 1 > MOST_COLS }
}

// What tells one version of a part from another: its values and looks, not
// how they're written, which differs from one country's computer to the next.
export function stateOf (ydoc, part) {
  const chart = part.type === 'chart' ? ydoc.getMap(CHARTS).get(part.id) : null
  if (part.type === 'chart' && !chart) return null
  const sheet = readSheet(ydoc, chart ? chart.sheet : part.sheet)
  const range = chart ? chart.range : part.range
  const at = sheet && resolveRange(sheet, range)
  if (!at) return null
  const cells = []
  for (const [r, c] of sheet.filled()) {
    if (r < at.r0 || r > at.r1 || c < at.c0 || c > at.c1 || (!chart && sheet.hidden.has(r))) continue
    const x = sheet.get(r, c)
    const { nf, dp, cur, fmt, ...look } = x.look || x.style || {}
    cells.push([r - at.r0, c - at.c0, x.value?.code || x.value, [nf, dp, cur, fmt], ...(chart ? [] : [look])])
  }
  cells.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  return chart ? [chart.type, chart.stack || '', chart.title || '', ...(chart.lines || chart.second || chart.trend ? [chart.lines || [], chart.second || [], Boolean(chart.trend)] : []), cells] : [at.r1 - at.r0, at.c1 - at.c0, cells]
}

// Whether a table's first row is its heading: words over other things. (Its
// corner is often empty.)
export const headed = (rows) => rows.length > 1 && rows[0].every((x, i) => (x.text || i === 0) && x.al !== 'right') && (rows[0].some((x) => x.b || x.bg) || rows.slice(1).some((r) => r.some((x) => x.al === 'right')))
