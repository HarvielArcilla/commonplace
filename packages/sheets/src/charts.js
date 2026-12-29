// Charts placed on a sheet, drawn from a range of its cells.
//
//   ydoc.getMap('sheetCharts')  chartId -> {
//     sheet, range,           the cells it draws (stored as in rules.js)
//     type, stack,            one of CHART_TYPES; 'stack', 'full' or nothing
//     title,
//     lines, second,          ids of the columns drawn as lines over the rest,
//                             and of those measured on the right
//     trend,                  whether a scatter has a line through its points
//     at: { row, col },       the cell its top-left corner sits on (ids)
//     w, h                    size in pixels
//   }
//
// chart-draw.js draws them.

import { $t } from '@commonplace/words'
import { newId } from '@commonplace/core/ids'
import { CHARTS, readSheet, sheetList, formatValue } from './model.js'
import { resolveRange, storeRange, stamp } from './rules.js'

export { CHARTS }
export { CHART_TYPES, STACKS, chartSvg, colorAt, PALETTE } from './chart-draw.js'

const MAX_SERIES = 16
const MAX_POINTS = 500


// ---- editing ------------------------------------------------------------------

// place: the cell for its top-left corner ({ r, c }); by default just right of the cells.
export function addChart (ydoc, sheetId, sel, { type = 'column', title = '', place = { r: sel.r0 + 1, c: sel.c1 + 2 } } = {}) {
  const sheet = sheetList(ydoc).find((s) => s.id === sheetId)
  if (!sheet) return null
  const id = newId()
  const row = sheet.rows[Math.min(place.r, sheet.rows.length - 1)]
  const col = sheet.cols[Math.min(place.c, sheet.cols.length - 1)]
  ydoc.getMap(CHARTS).set(id, { sheet: sheetId, range: storeRange(sheet, sel), type, title: String(title).slice(0, 120), at: { row, col }, w: 440, h: 280, created: stamp() })
  return id
}

export function updateChart (ydoc, id, patch) {
  const map = ydoc.getMap(CHARTS)
  const cur = map.get(id)
  if (!cur) return
  const next = { ...cur, ...patch }
  next.w = Math.max(200, Math.min(1600, Math.round(next.w)))
  next.h = Math.max(140, Math.min(1000, Math.round(next.h)))
  for (const k of ['stack', 'trend']) if (!next[k]) delete next[k]
  for (const k of ['lines', 'second']) if (!next[k]?.length) delete next[k]
  next.title = String(next.title || '').slice(0, 120)
  map.set(id, next)
}

export const deleteChart = (ydoc, id) => ydoc.getMap(CHARTS).delete(id)

export function chartsOn (ydoc, sheetId) {
  const out = []
  for (const [id, chart] of ydoc.getMap(CHARTS)) if (chart?.sheet === sheetId) out.push({ id, ...chart })
  return out.sort((a, b) => (a.created || 0) - (b.created || 0))
}

// ---- data -------------------------------------------------------------------------

// What a chart shows: { labels: [text], series: [{ name, values: [number|null], col }] }.
// A first row with text in it names the series; a first column of text
// labels the points. Each other column is one series. A scatter's first
// column of numbers says how far along its points are: { x, xName }.
export function chartData (ydoc, chart) {
  const sheet = readSheet(ydoc, chart.sheet)
  const at = sheet && resolveRange(sheet, chart.range)
  if (!at) return null
  const r1 = Math.min(at.r1, lastFilledRow(sheet, at))
  const grid = []
  for (let r = at.r0; r <= r1 && grid.length <= MAX_POINTS; r++) {
    const row = []
    for (let c = at.c0; c <= at.c1; c++) row.push(sheet.get(r, c))
    grid.push(row)
  }
  if (!grid.length) return { labels: [], series: [] }
  const isNum = (x) => typeof x?.value === 'number'
  const body = grid.slice(1)
  const header = grid[0].some((x) => x && !isNum(x)) && body.some((row) => row.some(isNum))
  const rows = header ? body : grid
  const labelCol = grid[0].length > 1 && rows.every((row) => !isNum(row[0]))
  // (Names beside a scatter's points are for people reading the table.)
  const along = chart.type === 'scatter' ? grid[0].findIndex((_x, j) => rows.some((row) => isNum(row[j]))) : -1
  const first = along >= 0 && along < grid[0].length - 1 ? along + 1 : labelCol ? 1 : 0
  const measured = (list, j) => (Array.isArray(list) && list.includes(sheet.cols[at.c0 + j]))
  const series = []
  for (let j = first; j < grid[0].length && series.length < MAX_SERIES; j++) {
    series.push({
      col: at.c0 + j,
      ...(measured(chart.lines, j) ? { line: true } : {}),
      ...(measured(chart.second, j) ? { second: true } : {}),
      name: header ? grid[0][j]?.text || $t('Series {seriesCount}', { seriesCount: series.length + 1 }) : $t('Series {seriesCount}', { seriesCount: series.length + 1 }),
      values: rows.map((row) => (isNum(row[j]) ? row[j].value : null)),
      format: (n) => formatValue(n, rows.find((row) => isNum(row[j]))?.[j]?.style)
    })
  }
  return { labels: rows.map((row, i) => (labelCol ? row[0]?.text || '' : String(i + 1))), series, ...(first === along + 1 && along >= 0 ? { x: rows.map((row) => (isNum(row[along]) ? row[along].value : null)), xName: header ? grid[0][along]?.text || '' : '', xCol: at.c0 + along } : {}) }
}

// A whole-column range stops at the last row with something in it.
function lastFilledRow (sheet, at) {
  let last = at.r0
  for (const [r, c] of sheet.filled()) if (c >= at.c0 && c <= at.c1 && r > last) last = r
  return last
}
