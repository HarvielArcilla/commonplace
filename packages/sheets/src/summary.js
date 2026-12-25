// Pivot tables ("summaries"): rows of a table gathered by up to three of
// its columns, spread across by another, with sums, counts and the like.
//
// The result is an ordinary sheet of formulas (=SUMIFS and friends) that
// point at the source, so its numbers stay right as the source changes, on
// any computer and in any other spreadsheet app. Which groups there are is
// written once; writing it again takes them from the definition kept on
// the sheet:
//
//   sheetData[id].summary = {
//     source, range, header,
//     rows:   [{ col, by }]    one row for each (by: 'month', 'year' or null)
//     across: { col, by } | null   and a column for each
//     values: [{ col, fn }]    what's worked out
//     only:   { col, text } | null  just the rows where a column says this
//   }
//
// Columns are kept by id, so moving them around changes nothing.

import { $t } from '@commonplace/words'
import { addSheet, insertRows, insertCols, sheetList, sheetMap, readSheet, setCell, styleRange, setWidth, setFreeze, context } from './model.js'
import { storeRange, resolveRange } from './rules.js'
import { a1, colName, quoteSheet, dateFromSerial, serialDate } from './formula.js'

export const SUMMARY_FUNCTIONS = { sum: $t('Sum'), count: $t('Count'), average: $t('Average'), min: $t('Minimum'), max: $t('Maximum'), share: $t('Share of total') }
export const MOST_ROWS = 3
export const MOST_VALUES = 4
const MAX_GROUPS = 2000
const MAX_ACROSS = 60

// sel: the source rectangle (indices). def: as above, with columns as
// indices. Makes a sheet for it; returns the sheet's id.
export function summarize (ydoc, sourceId, sel, def) {
  const source = sheetList(ydoc).find((s) => s.id === sourceId)
  if (!source) return null
  let id
  ydoc.transact(() => {
    id = addSheet(ydoc, { name: uniqueName(ydoc, $t('Summary of {name}', { name: source.name }).slice(0, 60)), rows: 20, cols: 6 })
    sheetMap(ydoc, id).set('summary', { source: sourceId, range: storeRange(source, sel), ...withIds(source, def) })
    writeSummary(ydoc, id)
  })
  return id
}

const withIds = (source, { rows, across = null, values, only = null, header = true }) => {
  const place = (x) => x && { ...x, col: source.cols[x.col] }
  return { header, rows: rows.map(place), across: place(across), values: values.map(place), only: place(only) }
}

// The same summary, asked another way.
export function changeSummary (ydoc, id, def) {
  const was = summaryOf(ydoc, id)
  const source = was && sheetList(ydoc).find((s) => s.id === was.source)
  if (!source) return false
  let done
  ydoc.transact(() => {
    sheetMap(ydoc, id).set('summary', { source: was.source, range: was.range, ...withIds(source, def) })
    done = writeSummary(ydoc, id)
  })
  return done
}

const uniqueName = (ydoc, name) => {
  const taken = new Set(sheetList(ydoc).map((s) => s.name.toLowerCase()))
  for (let i = 1; ; i++) { const n = i === 1 ? name : `${name} ${i}`; if (!taken.has(n.toLowerCase())) return n }
}

export const summaryOf = (ydoc, sheetId) => { const def = sheetMap(ydoc, sheetId)?.get('summary'); return def?.rows ? def : null }

// Its source and the definition with columns as indices, or null when
// something it needs is gone.
export function readSummary (ydoc, id) {
  const def = summaryOf(ydoc, id)
  const src = def && readSheet(ydoc, def.source)
  const at = src && resolveRange(src, def.range)
  if (!at) return null
  const place = (x) => x && { ...x, col: src.cols.indexOf(x.col) }
  const out = { header: def.header, rows: def.rows.map(place), across: place(def.across), values: def.values.map(place), only: place(def.only) }
  if ([...out.rows, out.across, ...out.values, out.only].some((x) => x && x.col < 0)) return null
  return { src, at, def: out }
}

// Where a date's month or year begins.
function startOf (serial, by) {
  const d = dateFromSerial(serial)
  return serialDate(new Date(d.getFullYear(), by === 'year' ? 0 : d.getMonth(), 1))
}

const order = (a, b) => (typeof a.value === 'number' && typeof b.value === 'number' ? a.value - b.value : typeof a.value === 'number' ? -1 : typeof b.value === 'number' ? 1 : a.text.localeCompare(b.text, undefined, { numeric: true, sensitivity: 'base' }))

// Rewrites a summary sheet from its definition. Returns false when its
// source or columns are gone.
export function writeSummary (ydoc, id) {
  const read = readSummary(ydoc, id)
  if (!read) return false
  const { src, at, def } = read
  const first = at.r0 + (def.header ? 1 : 0)
  let last = at.r0
  for (const [r, c] of src.filled()) if (c >= at.c0 && c <= at.c1 && r > last) last = r

  // ---- which groups there are ----
  const keyOf = (r, { col, by }) => {
    const cell = src.get(r, col)
    if (!cell || cell.text === '') return null
    if (by && typeof cell.value === 'number') { const value = startOf(cell.value, by); return { id: `d${value}`, value, text: String(value), date: true } }
    // (A date written out as words, as in a .csv: 2026-01-05.)
    const iso = by && /^(\d{4})-(\d{2})-\d{2}/.exec(cell.text)
    if (iso) { const text = by === 'year' ? iso[1] : `${iso[1]}-${iso[2]}`; return { id: `i${text}`, value: text, text, iso: true } }
    return { id: cell.text.toLowerCase(), value: cell.value, text: cell.text }
  }
  const groups = new Map()
  const spread = new Map()
  for (let r = first; r <= Math.min(at.r1, last); r++) {
    if (def.only && src.get(r, def.only.col)?.text.toLowerCase() !== def.only.text.toLowerCase()) continue
    const keys = def.rows.map((x) => keyOf(r, x))
    const over = def.across && keyOf(r, def.across)
    if (keys.some((k) => !k) || (def.across && !over)) continue
    const key = keys.map((k) => k.id).join('\u0000')
    if (!groups.has(key) && groups.size < MAX_GROUPS) groups.set(key, keys)
    if (over && !spread.has(over.id) && spread.size < MAX_ACROSS) spread.set(over.id, over)
  }
  const rows = [...groups.values()].sort((a, b) => { for (let i = 0; i < a.length; i++) { const d = order(a[i], b[i]); if (d) return d } return 0 })
  const across = [...spread.values()].sort(order)

  // ---- the formulas ----
  const ref = (c) => `${quoteSheet(src.name)}!$${colName(c)}$${first + 1}:$${colName(c)}$${at.r1 + 1}`
  const quoted = (text) => `"${text.replace(/"/g, '""')}"`
  // One part's condition, pointing at the cell that holds the group's name.
  const where = ({ col, by }, key, cell) => {
    if (key.date) return [`${ref(col)},">="&${cell}`, $t('{ref},"<"&EDATE({cell},{value})', { ref: ref(col), cell, value: by === 'year' ? 12 : 1 })]
    if (key.iso) return [`${ref(col)},${cell}&"-*"`]
    // (Text a condition would read as more than itself is written out.)
    if (typeof key.value === 'string' && /^[<>=]|[*?~]/.test(key.value)) return [`${ref(col)},${quoted(`=${key.value.replace(/[*?~]/g, '~$&')}`)}`]
    return [`${ref(col)},${cell}`]
  }
  const only = def.only ? [`${ref(def.only.col)},${quoted(`=${def.only.text.replace(/[*?~]/g, '~$&')}`)}`] : []
  // (Rows left out because a group is blank count nowhere, totals included.)
  const told = [...def.rows, ...(def.across ? [def.across] : [])].map((x) => `${ref(x.col)},"<>"`)
  const work = ({ col, fn }, conditions) => {
    const V = ref(col)
    const all = [...conditions, ...only, ...told].join(',')
    if (fn === 'count') return `=COUNTIFS(${all})`
    if (fn === 'share') return `=IFERROR(SUMIFS(${V},${all})/SUMIFS(${V},${[...only, ...told].join(',')}),0)`
    if (fn === 'sum') return `=SUMIFS(${V},${all})`
    if (fn === 'average') return `=IFERROR(AVERAGEIFS(${V},${all}),"")`
    return `=IF(COUNTIFS(${all})=0,"",${fn === 'min' ? 'MINIFS' : 'MAXIFS'}(${V},${all}))`
  }

  // ---- onto the sheet ----
  const heading = (c) => (def.header ? src.get(at.r0, c)?.text : '') || $t('Column {colName}', { colName: colName(c) })
  const nameOf = ({ col, fn }) => (fn === 'count' ? $t('Count') : fn === 'share' ? $t('Share of {heading}', { heading: heading(col) }) : $t('{how} of {heading}', { how: SUMMARY_FUNCTIONS[fn], heading: heading(col) }))
  const K = def.rows.length
  const N = def.values.length
  const spans = across.length ? [...across, null] : [null] // (null: all of them)
  const heads = across.length && N > 1 ? 2 : 1
  // Each group of the first column gets its own total when there are more.
  const lines = []
  rows.forEach((keys, i) => {
    lines.push({ keys })
    const next = rows[i + 1]
    if (K > 1 && next?.[0].id !== keys[0].id) lines.push({ keys: [keys[0]], total: true })
  })
  lines.push({ keys: [], total: true, grand: true })
  const width = K + spans.length * N
  const styleOf = (col) => { for (let r = first; r <= Math.min(at.r1, first + 50); r++) { const s = src.get(r, col)?.style; if (s?.nf || s?.fmt) return s } return null }

  ydoc.transact(() => {
    const m = sheetMap(ydoc, id)
    m.get('cells').clear()
    const moreRows = lines.length + heads + 2 - m.get('rows').length
    if (moreRows > 0) insertRows(ydoc, id, m.get('rows').length, moreRows)
    const moreCols = width + 1 - m.get('cols').length
    if (moreCols > 0) insertCols(ydoc, id, m.get('cols').length, moreCols)
    const ctx = context(ydoc, id)
    const put = (r, c, input) => setCell(ydoc, id, r, c, input, ctx)
    const putKey = (r, c, key) => put(r, c, typeof key.value === 'number' ? String(key.value) : /^['=]/.test(key.text) ? `'${key.text}` : key.text)
    const dress = (r0, c0, r1, c1, style) => styleRange(ydoc, id, { r0, c0, r1, c1 }, style)

    def.rows.forEach((x, i) => put(heads - 1, i, heading(x.col)))
    spans.forEach((key, i) => def.values.forEach((value, j) => {
      const c = K + i * N + j
      if (!across.length) { put(0, c, nameOf(value)); return }
      if (key) putKey(0, c, key); else put(0, c, $t('Total'))
      if (N > 1) put(1, c, nameOf(value))
    }))
    lines.forEach((line, i) => {
      const r = heads + i
      line.keys.forEach((key, k) => { if (!line.total) putKey(r, k, key) })
      if (line.total) put(r, 0, line.grand ? $t('Total') : $t('{hasDate, select, true {Subtotal} other {{text}}} total', { text: !(line.keys[0].date) ? line.keys[0].text : '', hasDate: Boolean(line.keys[0].date) }))
      // (A subtotal's name isn't its group's: it points at the row above.)
      const from = line.total && !line.grand ? r - 1 : r
      const down = line.keys.flatMap((key, k) => where(def.rows[k], key, `$${colName(k)}${from + 1}`))
      spans.forEach((key, s) => def.values.forEach((value, j) => {
        const c = K + s * N + j
        const over = key ? where(def.across, key, `${colName(c)}$1`) : []
        put(r, c, work(value, [...down, ...over]))
      }))
    })

    const end = heads + lines.length - 1
    dress(0, 0, heads - 1, width - 1, { b: true, bg: '#eef2fa' })
    lines.forEach((line, i) => { if (line.total) dress(heads + i, 0, heads + i, width - 1, { b: true, ...(line.grand ? {} : { bg: '#f6f7fb' }) }) })
    const named = (x) => (x.by === 'year' ? { fmt: 'yyyy' } : x.by === 'month' ? { fmt: 'mmm yyyy' } : null)
    def.rows.forEach((x, k) => { const s = named(x) || pickFormat(styleOf(x.col)); if (s) dress(heads, k, end, k, { ...s, al: 'left' }) })
    if (across.length) { const s = named(def.across) || pickFormat(styleOf(def.across.col)); dress(0, K, 0, width - 1, { ...s, al: 'right' }) }
    if (heads === 2 || !across.length) dress(heads - 1, K, heads - 1, width - 1, { al: 'right' })
    spans.forEach((_, i) => def.values.forEach(({ col, fn }, j) => {
      const s = fn === 'share' ? { nf: 'percent', dp: 1 } : fn === 'count' ? null : pickFormat(styleOf(col))
      if (s) dress(heads, K + i * N + j, end, K + i * N + j, s)
    }))
    for (let c = 0; c < width; c++) setWidth(ydoc, id, c, c < K ? 150 : across.length ? 110 : 150)
    setFreeze(ydoc, id, { rows: heads, cols: across.length ? K : 0 })
  })
  return true
}

const pickFormat = (s) => (s?.nf || s?.fmt ? Object.fromEntries(['nf', 'dp', 'cur', 'fmt', 'd4'].filter((k) => s[k] !== undefined).map((k) => [k, s[k]])) : null)

// Words for the bar above a summary sheet.
export function describeSummary (ydoc, id) {
  const read = readSummary(ydoc, id)
  if (!read) return $t('The source cells no longer exist.')
  const { src, at, def } = read
  const name = (x) => (def.header && src.get(at.r0, x.col)?.text) || $t('column {name}', { name: colName(x.col) })
  return $t('By {name}{hasAcross, select, true {, across {name2}} other {}}{hasOnly, select, true {, only where {name3} is {text}} other {}}, from {name4} {a1}:{a12}', { name: def.rows.map(name).join(', '), name2: def.across ? name(def.across) : '', hasAcross: Boolean(def.across), name3: def.only ? name(def.only) : '', text: def.only ? def.only.text : '', hasOnly: Boolean(def.only), name4: src.name, a1: a1(at.r0, at.c0), a12: a1(at.r1, at.c1) })
}
