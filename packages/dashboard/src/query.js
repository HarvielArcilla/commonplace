// What a tile asks of some rows, and the answer. No DOM code, no dates of its
// own (now is given), nothing kept.
//
//   rows: { cols: [{ id, name, kind, style }], rows: [[value]] } (rows.js)
//     kind: 'number' | 'date' ('2027-04-16' or with 'T09:30') | 'yes' | 'text'
//     a value: a number, string, true or false, null, or a list of strings
//
//   ask: {
//     by:     a column, one bar or line of the table for each thing in it
//     step:   for dates: 'day' | 'week' | 'month' | 'quarter' | 'year'
//     split:  a column, one series for each
//     values: [{ col, how }]   what's worked out; none: how many rows
//     where:  [{ col, op, value }]   only these rows (OPS; and from a filter,
//             'in' a list, or 'between' two days)
//     sort:   'most' | 'least' | '' (by name, or in time)
//     most:   that many bars; the rest together as "Everything else"
//     cols:   for a plain table: which columns
//   }
//
// It goes through the rows once, adding each to its group. Groups gathered
// from two halves of the rows and put together are those gathered from all
// of them (proofs/Counts.lean), so a long table is gathered a piece at a time,
// between frames.

import { $t } from '@commonplace/words'

export const HOW = { count: $t('Count'), sum: $t('Total'), average: $t('Average'), min: $t('Minimum'), max: $t('Maximum'), different: $t('Unique count') }
export const STEPS = { day: $t('Day'), week: $t('Week'), month: $t('Month'), quarter: $t('Quarter'), year: $t('Year') }
export const OPS = {
  text: { is: 'is', isnt: 'isn’t', has: 'contains', hasnt: $t('doesn’t contain'), empty: $t('is empty'), full: $t('isn’t empty') },
  number: { is: 'is', isnt: 'isn’t', more: $t('is more than'), less: $t('is less than'), empty: $t('is empty'), full: $t('isn’t empty') },
  date: { last: $t('is in the last (days)'), next: $t('is in the next (days)'), this: $t('is in this'), before: $t('is before'), after: $t('is after'), empty: $t('is empty'), full: $t('isn’t empty') },
  yes: { is: $t('is checked'), isnt: $t('isn’t checked') }
}
export const opsFor = (col) => OPS[col?.kind] || OPS.text
export const wantsValue = (col, op) => col?.kind !== 'yes' && !['empty', 'full'].includes(op)

// A first question for a new tile, from what there is to ask about.
export function suggest (kind, cols) {
  if (kind === 'table') return {}
  const likely = ({ name }) => (/total|amount|revenue|sales/i.test(name) ? 2 : /value|spent|cost|paid|hours|quantity|estimate/i.test(name) ? 1 : /price|rate|year|number|\bid\b|%/i.test(name) ? -1 : 0)
  const number = cols.filter((c) => c.kind === 'number').sort((a, b) => likely(b) - likely(a))[0]
  const values = number ? [{ col: number.id, how: 'sum' }] : [{ how: 'count' }]
  const day = cols.find((c) => c.kind === 'date')
  if (kind === 'number') return { values }
  const by = day || cols.find((c) => c.kind === 'text') || cols[0]
  return by ? { values, by: by.id, ...(day ? { step: 'month' } : {}) } : { values }
}

export const MOST_GROUPS = 500
export const MOST_SERIES = 6
export const REST = '\u0000rest'
const NOTHING = '\u0000none'

// ---- days --------------------------------------------------------------------------------

const two = (n) => String(n).padStart(2, '0')
const keyOf = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
const dayOf = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d || 1, 12) }
const DATE = /^\d{4}-\d{2}-\d{2}/

// The start of the step a day is in, as its first day. Weeks start on Monday.
export function stepOf (value, step) {
  if (typeof value !== 'string' || !DATE.test(value)) return null
  const day = value.slice(0, 10)
  if (step === 'day') return day
  if (step === 'week') { const d = dayOf(day); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return keyOf(d) }
  if (step === 'quarter') return `${day.slice(0, 4)}-${two(Math.floor((Number(day.slice(5, 7)) - 1) / 3) * 3 + 1)}-01`
  return step === 'year' ? `${day.slice(0, 4)}-01-01` : `${day.slice(0, 7)}-01`
}
export function stepOn (start, step, n = 1) {
  const d = dayOf(start)
  if (step === 'day' || step === 'week') d.setDate(d.getDate() + n * (step === 'week' ? 7 : 1))
  else d.setMonth(d.getMonth() + n * { month: 1, quarter: 3, year: 12 }[step])
  return keyOf(d)
}
export function stepName (start, step, language = undefined) {
  const d = dayOf(start)
  const said = (o) => d.toLocaleDateString(language, o)
  if (step === 'year') return start.slice(0, 4)
  if (step === 'quarter') return `Q${Math.floor(d.getMonth() / 3) + 1} ${start.slice(0, 4)}`
  if (step === 'month') return said({ month: 'short', year: 'numeric' })
  return said({ month: 'short', day: 'numeric' })
}

// ---- which rows ----------------------------------------------------------------------------

const low = (v) => String(v).toLowerCase()
const blank = (v) => v == null || v === '' || (Array.isArray(v) && !v.length)

// A test for one condition, made once for all the rows.
function testOf (col, { op, value }, now) {
  if (op === 'empty') return blank
  if (op === 'full') return (v) => !blank(v)
  if (col.kind === 'yes' && op === 'in') return (v) => value.map(String).includes(String(v === true))
  if (col.kind === 'yes') return op === 'isnt' ? (v) => !v : (v) => v === true
  if (op === 'in') { const some = new Set((value || []).map(low)); return (v) => (Array.isArray(v) && v.length ? v.some((x) => some.has(low(x))) : some.has(blank(v) ? '' : low(v))) }
  if (value == null || value === '') return () => true // (not finished yet)
  if (col.kind === 'date') {
    const today = keyOf(now)
    const far = (n) => { const d = new Date(now); d.setDate(d.getDate() + n); return keyOf(d) }
    const n = Math.max(0, Math.min(36500, Number(value) || 0))
    const day = (v) => (typeof v === 'string' ? v.slice(0, 10) : '')
    if (op === 'last') { const from = far(-n); return (v) => day(v) > from && day(v) <= today }
    if (op === 'next') { const to = far(n); return (v) => day(v) >= today && day(v) < to }
    if (op === 'this') { const at = stepOf(today, value); return (v) => stepOf(day(v), value) === at }
    if (op === 'before') return (v) => day(v) !== '' && day(v) < value
    if (op === 'after') return (v) => day(v) > value
    if (op === 'between') return (v) => day(v) !== '' && (!value[0] || day(v) >= value[0]) && (!value[1] || day(v) <= value[1])
    return () => true
  }
  if (op === 'more' || op === 'less' || col.kind === 'number') {
    const n = Number(value)
    if (op === 'more') return (v) => typeof v === 'number' && v > n
    if (op === 'less') return (v) => typeof v === 'number' && v < n
    return op === 'isnt' ? (v) => v !== n : (v) => v === n
  }
  const want = low(value)
  const some = (v, is) => (Array.isArray(v) ? v.some(is) : !blank(v) && is(v))
  if (op === 'has') return (v) => some(v, (x) => low(x).includes(want))
  if (op === 'hasnt') return (v) => !some(v, (x) => low(x).includes(want))
  return op === 'isnt' ? (v) => !some(v, (x) => low(x) === want) : (v) => some(v, (x) => low(x) === want)
}

// Conditions by column id, and filters by a column's name (which count only
// where there's a column called that).
export function rowTest (cols, where = [], filters = [], now = new Date()) {
  const at = (find) => cols.findIndex(find)
  const tests = [
    ...where.map((w) => [at((c) => c.id === w?.col), w]),
    ...filters.map((f) => [at((c) => low(c.name).trim() === low(f.name).trim()), f])
  ].filter(([i]) => i >= 0).map(([i, w]) => [i, testOf(cols[i], w, now)])
  return (row) => tests.every(([i, test]) => test(row[i]))
}

// ---- gathering --------------------------------------------------------------------------------

// What's known of some values: enough for any of HOW, and to join with
// another's.
export const none = () => ({ n: 0, count: 0, sum: 0, min: null, max: null, different: null })
export function take (a, v, different) {
  a.n++
  if (blank(v) || v === false) return
  a.count++
  if (typeof v === 'number') a.sum += v
  if (typeof v === 'number' || typeof v === 'string') {
    if (a.min === null || v < a.min) a.min = v
    if (a.max === null || v > a.max) a.max = v
  }
  if (different) for (const x of Array.isArray(v) ? v : [v]) (a.different ||= new Set()).add(typeof x === 'string' ? low(x) : x)
}
export function join (a, b) {
  a.n += b.n
  a.count += b.count
  a.sum += b.sum
  if (b.min !== null && (a.min === null || b.min < a.min)) a.min = b.min
  if (b.max !== null && (a.max === null || b.max > a.max)) a.max = b.max
  if (b.different) for (const x of b.different) (a.different ||= new Set()).add(x)
  return a
}
export function comesTo (a, how, rowsOnly) {
  if (!a || (how !== 'count' && how !== 'different' && !a.count)) return null
  if (how === 'count') return rowsOnly ? a.n : a.count
  if (how === 'average') return a.sum / a.count
  return how === 'different' ? a.different?.size || 0 : a[how]
}

// Each value under its own name, whatever case it's written in.
const nameOf = (v) => (v === true ? $t('Yes') : v === false ? $t('No') : String(v))
function placer (cols, id, step) {
  const i = cols.findIndex((c) => c.id === id)
  if (i < 0) return null
  const { kind } = cols[i]
  return (row) => {
    const v = row[i]
    if (kind === 'date') { const at = stepOf(v, step); return at ? [[at, at]] : [[NOTHING, '']] }
    if (kind === 'yes') return [[v === true ? 'yes' : 'no', v === true]]
    if (blank(v)) return [[NOTHING, '']]
    return Array.isArray(v) ? v.map((x) => [low(x), x]) : [[typeof v === 'number' ? v : low(v), v]]
  }
}

const valuesOf = (ask) => (ask.values?.length ? ask.values : [{ how: 'count' }]).slice(0, 4)

// Groups of rows[from..to), added to those gathered so far.
export function gatherRows (table, ask, { from = 0, to = table.rows.length, into = null, test = () => true } = {}) {
  const { cols, rows } = table
  const step = STEPS[ask.step] ? ask.step : 'month'
  const by = placer(cols, ask.by, step)
  const split = by && placer(cols, ask.split, step)
  const values = valuesOf(ask).map((v) => ({ i: cols.findIndex((c) => c.id === v.col), different: v.how === 'different' }))
  const g = into || { groups: new Map(), series: new Map(), total: values.map(none) }
  for (let r = from; r < to; r++) {
    const row = rows[r]
    if (!test(row)) continue
    values.forEach(({ i, different }, k) => take(g.total[k], i < 0 ? null : row[i], different))
    if (!by) continue
    for (const [key, name] of by(row)) {
      let group = g.groups.get(key)
      if (!group) { if (g.groups.size >= 20000) continue; g.groups.set(key, group = { name, cells: new Map() }) }
      for (const [s, sName] of split ? split(row) : [['', '']]) {
        if (split && !g.series.has(s)) g.series.set(s, sName)
        let cell = group.cells.get(s)
        if (!cell) group.cells.set(s, cell = values.map(none))
        values.forEach(({ i, different }, k) => take(cell[k], i < 0 ? null : row[i], different))
      }
    }
  }
  return g
}

// Two halves put together.
export function joinRows (a, b) {
  b.total.forEach((t, k) => join(a.total[k], t))
  for (const [s, name] of b.series) if (!a.series.has(s)) a.series.set(s, name)
  for (const [key, group] of b.groups) {
    const mine = a.groups.get(key)
    if (!mine) { a.groups.set(key, group); continue }
    for (const [s, cell] of group.cells) {
      const own = mine.cells.get(s)
      if (own) cell.forEach((c, k) => join(own[k], c)); else mine.cells.set(s, cell)
    }
  }
  return a
}

// ---- the answer ---------------------------------------------------------------------------------

const natural = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : typeof a === 'number' ? -1 : typeof b === 'number' ? 1 : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' }))

// { keys, labels, series: [{ key, name, values, style }], total: [number], by, step }
// A chart draws it, and a table is it read across.
export function answer (table, ask, g) {
  const { cols } = table
  const values = valuesOf(ask)
  const col = (id) => cols.find((c) => c.id === id)
  const by = col(ask.by)
  const step = by?.kind === 'date' ? (STEPS[ask.step] ? ask.step : 'month') : null
  const rowsOnly = (v) => !col(v.col)
  const styleOf = (v) => (['count', 'different'].includes(v.how) ? null : col(v.col)?.style || null)
  const valueName = (v) => (rowsOnly(v) ? $t('Count') : v.how === 'count' ? `${col(v.col).name}: count` : v.how === 'sum' ? col(v.col).name : `${HOW[v.how]} ${low(col(v.col).name)}`)
  const total = values.map((v, k) => comesTo(g.total[k], v.how, rowsOnly(v)))
  const out = { keys: [], labels: [], series: [], total, totals: values.map((v) => ({ name: valueName(v), style: styleOf(v), date: col(v.col)?.kind === 'date' && ['min', 'max'].includes(v.how) })), by: by?.name || '', step }
  if (!by) return out

  // Which series, the largest first when there are more than can be told apart.
  let series
  if (ask.split && col(ask.split)) {
    const size = new Map()
    for (const { cells } of g.groups.values()) for (const [s, cell] of cells) size.set(s, (size.get(s) || 0) + Math.abs(comesTo(cell[0], values[0].how, rowsOnly(values[0])) || 0))
    const all = [...g.series].map(([key, name]) => ({ key, name: naming(name, col(ask.split), ask.step), size: size.get(key) || 0 })).sort((a, b) => b.size - a.size || natural(a.key, b.key))
    const kept = all.slice(0, all.length > MOST_SERIES ? MOST_SERIES - 1 : MOST_SERIES).sort((a, b) => natural(a.name, b.name))
    const rest = all.slice(kept.length).map((s) => s.key)
    series = kept.map((s) => ({ keys: [s.key], key: s.key, name: s.name, k: 0 }))
    if (rest.length) series.push({ keys: rest, key: REST, name: $t('Other'), k: 0 })
  } else series = values.map((v, k) => ({ keys: [''], key: '', name: valueName(v), k }))
  const read = (cells, s) => {
    const some = s.keys.map((key) => cells.get(key)?.[s.k]).filter(Boolean)
    return comesTo(some.length > 1 ? some.reduce(join, none()) : some[0], values[s.k].how, rowsOnly(values[s.k]))
  }

  // Which groups, and in what order.
  let groups = [...g.groups].map(([key, { name, cells }]) => ({ key, name, cells }))
  const whole = (x) => series.reduce((n, s) => n + (Number(read(x.cells, s)) || 0), 0)
  const last = (a, b) => (a.key === NOTHING) - (b.key === NOTHING)
  if (ask.sort === 'most' || ask.sort === 'least') { for (const x of groups) x.size = whole(x); groups.sort((a, b) => (ask.sort === 'most' ? b.size - a.size : a.size - b.size) || natural(a.key, b.key)) } else groups.sort((a, b) => last(a, b) || natural(a.key, b.key))
  // (Steps nothing happened in are shown too, so time runs evenly.)
  if (step && !ask.sort) groups = spread(groups, step)
  const most = Math.max(1, Math.min(MOST_GROUPS, Math.round(Number(ask.most)) || MOST_GROUPS))
  if (groups.length > most) {
    if (step && !ask.sort) groups = groups.slice(-most) // (the latest)
    else {
      const rest = groups.slice(most - 1)
      const cells = new Map()
      for (const x of rest) for (const [s, cell] of x.cells) { const own = cells.get(s); cells.set(s, own ? own.map((c, k) => join(c, cell[k])) : cell.map((c) => join(none(), c))) }
      groups = [...groups.slice(0, most - 1), { key: REST, name: $t('Other'), cells, rest: true }]
    }
  }
  out.keys = groups.map((x) => (x.rest ? REST : x.key === NOTHING ? '' : by.kind === 'yes' ? x.name : String(x.name)))
  out.labels = groups.map((x) => (x.rest ? x.name : x.key === NOTHING ? $t('No {name}', { name: low(by.name) }) : step ? stepName(x.key, step) : naming(x.name, by)))
  out.series = series.map((s) => ({ key: s.key, name: s.name, values: groups.map((x) => read(x.cells, s)), style: styleOf(values[s.k]) }))
  return out
}
const naming = (v, col, step) => (v === '' ? $t('No {name}', { name: low(col.name) }) : col.kind === 'date' ? stepName(v, STEPS[step] ? step : 'month') : nameOf(v))

function spread (groups, step) {
  const dated = groups.filter((x) => x.key !== NOTHING)
  if (dated.length < 2) return groups
  const by = new Map(dated.map((x) => [x.key, x]))
  const out = []
  const end = dated.at(-1).key
  for (let at = dated[0].key; at <= end && out.length < 2000; at = stepOn(at, step)) out.push(by.get(at) || { key: at, name: at, cells: new Map() })
  // (Too long ago to fill in between: just those there are.)
  return out.at(-1)?.key === end ? [...out, ...groups.filter((x) => x.key === NOTHING)] : groups
}

// All in one go.
export function run (table, ask, { filters = [], now = new Date() } = {}) {
  return answer(table, ask, gatherRows(table, ask, { test: rowTest(table.cols, ask.where, filters, now) }))
}

// The same, a piece at a time: rest() is waited for between pieces.
export async function runSlowly (table, ask, { filters = [], now = new Date(), rest, piece = 20000 }) {
  const test = rowTest(table.cols, ask.where, filters, now)
  let into = null
  for (let from = 0; from < Math.max(1, table.rows.length); from += piece) {
    into = gatherRows(table, ask, { from, to: Math.min(table.rows.length, from + piece), into, test })
    if (from + piece < table.rows.length) await rest()
  }
  return answer(table, ask, into)
}

// A plain list of rows: { cols: [{ name, kind, style }], rows, more }.
export function list (table, ask, { filters = [], now = new Date(), most = 200 } = {}) {
  const test = rowTest(table.cols, ask.where, filters, now)
  const some = (ask.cols?.length ? ask.cols.map((id) => table.cols.findIndex((c) => c.id === id)) : table.cols.map((_, i) => i)).filter((i) => i >= 0).slice(0, 20)
  let rows = table.rows.filter(test)
  const by = table.cols.findIndex((c) => c.id === ask.sortBy)
  if (by >= 0) rows = [...rows].sort((a, b) => (blank(a[by]) - blank(b[by])) || natural(a[by], b[by]) * (ask.sort === 'most' ? -1 : 1))
  return { cols: some.map((i) => ({ name: table.cols[i].name, kind: table.cols[i].kind, style: table.cols[i].style || null })), rows: rows.slice(0, most).map((r) => some.map((i) => (Array.isArray(r[i]) ? r[i].join(', ') : r[i]))), more: Math.max(0, rows.length - most) }
}

// A number against the one before: this month so far and all of last month,
// say. ask.against: { col, step }. { now, before, line: [each step's, up to now] }
export function trend (table, ask, { filters = [], now = new Date(), steps = 12 } = {}) {
  const { col, step } = ask.against || {}
  if (!STEPS[step] || table.cols.find((c) => c.id === col)?.kind !== 'date') return null
  const got = run(table, { ...ask, by: col, step, split: null, sort: '', most: null }, { filters, now })
  const at = new Map(got.keys.map((k, i) => [k, got.series[0]?.values[i] ?? null]))
  const here = stepOf(keyOf(now), step)
  const line = Array.from({ length: steps }, (_, i) => at.get(stepOn(here, step, i - steps + 1)) ?? (['count', 'sum', 'different'].includes(valuesOf(ask)[0].how) ? 0 : null))
  return { now: line.at(-1), before: line.at(-2), line, step }
}
