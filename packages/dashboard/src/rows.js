// Where a tile's rows come from: cells of a spreadsheet, a table's records as
// a view shows them, a project's tasks, a data file. Each is read as the same
// thing, { cols: [{ id, name, kind, style }], rows: [[value]] } (query.js).
// No DOM code.
//
//   a part: { type: 'cells', sheet, range }   (sheets/embed.js), or
//           { type: 'sheet', sheet }          all that's on it
//           { type: 'records', table, view }
//           { type: 'tasks' }
//           { type: 'data', n }               a data file's nth table

import { $t } from '@commonplace/words'
import { readSheet, sheetList, TABLES } from '@commonplace/sheets/model'
import { resolveRange } from '@commonplace/sheets/rules'
import { usedRange } from '@commonplace/sheets/embed'
import { colName } from '@commonplace/sheets/formula'
import { fromSerial, reader, text } from '@commonplace/tables/values'
import { look } from '@commonplace/tables/views'
import { readViews as tableViews } from '@commonplace/tables/model'
import { allCards, readLists } from '@commonplace/tasks/model'
import { isFinished, isWork, readSprints, PRIORITIES } from '@commonplace/tasks/issues'
import { readFields, readTypes, fieldKey } from '@commonplace/tasks/fields'
import { labelsOf } from '@commonplace/tasks/parts'

export const MOST_ROWS = 200000

// What to choose from in a file: [{ part, what }].
export const PARTS = {
  sheet: (ydoc) => [
    ...[...ydoc.getMap(TABLES)].filter(([, t]) => sheetList(ydoc).some((s) => s.id === t?.sheet)).map(([name, t]) => ({ part: { type: 'cells', sheet: t.sheet, range: t.range }, what: name })),
    ...sheetList(ydoc).map((s) => ({ part: { type: 'sheet', sheet: s.id }, what: s.name }))
  ],
  table: (ydoc) => { const r = reader(ydoc); return r.tables.flatMap((t) => tableViews(ydoc, t.id).map((v) => ({ part: { type: 'records', table: t.id, view: v.id }, what: r.tables.length > 1 ? `${t.name}: ${v.name}` : v.name }))) },
  project: () => [{ part: { type: 'tasks' }, what: $t('Tasks') }]
}

// ---- a spreadsheet -----------------------------------------------------------------------

const DATES = /[dy]/i
const isDate = (style) => style?.nf === 'date' || (typeof style?.fmt === 'string' && DATES.test(style.fmt.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')) && !/^general$/i.test(style.fmt))
const TYPED_DAY = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?)?$/

function ofSheet (ydoc, part) {
  const sheet = readSheet(ydoc, part.sheet)
  const used = sheet && usedRange(sheet)
  const at = !used ? null : part.type === 'sheet' ? used : resolveRange(sheet, part.range)
  if (!sheet || (part.type !== 'sheet' && !at)) return null
  if (!at) return { cols: [], rows: [] }
  const r1 = Math.min(at.r1, used.r1)
  const cells = new Map() // row -> [cell], (only those with something in them)
  for (const [r, c] of sheet.filled()) {
    if (r < at.r0 || r > r1 || c < at.c0 || c > at.c1) continue
    const x = sheet.get(r, c)
    if (x?.value == null || x.value === '') continue
    if (!cells.has(r)) cells.set(r, [])
    cells.get(r)[c - at.c0] = x
  }
  const wide = at.c1 - at.c0 + 1
  const lines = [...cells].sort((a, b) => a[0] - b[0]).map(([, l]) => l)
  // (A first row of words over something else is their names.)
  const first = lines[0] || []
  const named = lines.length > 1 && first.some(Boolean) && Array.from({ length: wide }, (_, c) => first[c]).every((x) => !x || typeof x.value === 'string')
  const body = (named ? lines.slice(1) : lines).slice(0, MOST_ROWS)
  // (A last row that adds up the others isn't one of them.)
  if (body.length > 1 && /^(grand )?totals?:?$/i.test(body.at(-1).find(Boolean)?.text.trim())) body.pop()
  const cols = Array.from({ length: wide }, (_, c) => {
    const some = body.map((l) => l[c]).filter(Boolean)
    const all = (is) => some.length > 0 && some.every(is)
    const dated = all((x) => (typeof x.value === 'number' && isDate(x.style)) || (typeof x.value === 'string' && TYPED_DAY.test(x.value)))
    const kind = dated ? 'date' : all((x) => typeof x.value === 'boolean') ? 'yes' : some.length && some.filter((x) => typeof x.value === 'number').length > some.length / 2 ? 'number' : 'text'
    const style = kind === 'number' ? some.find((x) => typeof x.value === 'number')?.style : null
    return { id: sheet.cols[at.c0 + c], name: (named && first[c]?.text) || $t('Column {colName}', { colName: colName(at.c0 + c) }), kind, style: style ? pick(style) : null }
  })
  const read = (x, { kind }) => {
    if (!x || x.value?.code) return null
    if (kind === 'date') return typeof x.value === 'number' ? fromSerial(x.value) : x.value.replace(' ', 'T').slice(0, 16)
    return kind === 'number' || kind === 'yes' ? (typeof x.value === 'string' ? null : x.value) : typeof x.value === 'string' ? x.value : x.text
  }
  return tidy({ cols, rows: body.map((l) => cols.map((c, i) => read(l[i], c))) })
}
const pick = (s) => { const out = Object.fromEntries(['nf', 'dp', 'cur', 'fmt'].filter((k) => s[k] != null).map((k) => [k, s[k]])); return Object.keys(out).length ? out : null }
// (Columns with neither a name of their own nor anything in them.)
function tidy (t) {
  const keep = t.cols.map((c, i) => !/^Column [A-Z]+$/.test(c.name) || t.rows.some((r) => r[i] != null))
  return keep.every(Boolean) ? t : { cols: t.cols.filter((_, i) => keep[i]), rows: t.rows.map((r) => r.filter((_, i) => keep[i])) }
}

// ---- records -----------------------------------------------------------------------------

const styleOfField = (f) => (f.format === 'percent' ? { nf: 'percent', dp: f.decimals ?? 0 } : f.format === 'money' ? { nf: 'currency', cur: f.currency || 'USD', dp: f.decimals ?? 2 } : f.decimals != null ? { dp: f.decimals } : null)

function ofRecords (ydoc, part, r = reader(ydoc)) {
  const t = r.table(part.table)
  const view = t && (tableViews(ydoc, t.id).find((v) => v.id === part.view) || null)
  if (!t || (part.view && !view)) return null
  // (Every column, those the view hides too: it's which records that counts.)
  const { rows } = look(r, t.id, { ...(view || {}), hidden: [], group: null })
  const plain = (f, v) => {
    if (v == null || v === '' || v.error) return null
    if (typeof v === 'number' || typeof v === 'boolean') return v
    if (Array.isArray(v)) return v.map((x) => (x.field ? text(x.field, x.value, { plain: true }) : x.name)).filter(Boolean)
    return typeof v === 'string' ? v : text(f, v)
  }
  const got = rows.slice(0, MOST_ROWS).map((rec) => t.fields.map((f) => plain(f, r.value(t.id, rec, f))))
  const kindOf = (f, i) => {
    if (['number', 'rating'].includes(f.type)) return 'number'
    if (['date', 'created', 'edited'].includes(f.type)) return 'date'
    if (f.type === 'check') return 'yes'
    if (!['formula', 'rollup'].includes(f.type)) return 'text'
    const some = got.map((row) => row[i]).filter((v) => v != null)
    const all = (is) => some.length > 0 && some.every(is)
    return all((v) => typeof v === 'number') ? 'number' : all((v) => typeof v === 'boolean') ? 'yes' : all((v) => typeof v === 'string' && TYPED_DAY.test(v)) ? 'date' : 'text'
  }
  const cols = t.fields.map((f, i) => ({ id: f.id, name: f.name, kind: kindOf(f, i), style: f.type === 'rollup' && f.how === 'done' ? { nf: 'percent', dp: 0 } : styleOfField(f) }))
  return { cols, rows: got.map((row) => row.map((v, i) => (cols[i].kind === 'text' && typeof v === 'number' ? String(v) : v))) }
}

// ---- tasks --------------------------------------------------------------------------------

// ydoc: a project's, with its tasks beside it (tasks/where.js). names: people's.
function ofTasks (ydoc, names) {
  const lists = new Map(readLists(ydoc).map((l) => [l.id, l.name]))
  const first = [...lists.values()][0] || ''
  const types = new Map(readTypes(ydoc).map((t) => [t.id, t.name]))
  const sprints = new Map(readSprints(ydoc).map((s) => [s.id, s.name]))
  const all = allCards(ydoc)
  const title = new Map(all.map((c) => [c.id, c.title || $t('Untitled')]))
  const own = readFields(ydoc)
  const day = (ms) => { if (!ms) return null; const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  const word = (s) => (s ? s[0].toUpperCase() + s.slice(1) : null)
  const COLS = [
    ['title', $t('Task'), 'text', (c) => c.title || $t('Untitled')],
    ['list', $t('Progress'), 'text', (c) => lists.get(c.list) || first],
    ['done', $t('Done'), 'yes', (c) => isFinished(ydoc, c)],
    ['person', $t('Assignee'), 'text', (c) => names.get(c.assignee) || null],
    ['type', $t('Type'), 'text', (c) => types.get(c.type) || word(c.type || 'task')],
    ['priority', $t('Priority'), 'text', (c) => (PRIORITIES.includes(c.priority) ? word(c.priority) : null)],
    ['epic', $t('Epic'), 'text', (c) => title.get(c.epic) || null],
    ['sprint', $t('Sprint'), 'text', (c) => sprints.get(c.sprint) || null],
    ['labels', $t('Labels'), 'text', labelsOf],
    ['estimate', $t('Estimate'), 'number', (c) => (typeof c.estimate === 'number' ? c.estimate : null)],
    ['due', $t('Due'), 'date', (c) => c.due || null],
    ['start', $t('Starts'), 'date', (c) => c.start || null],
    ['created', $t('Created'), 'date', (c) => day(c.created)],
    ['finished', $t('Completed'), 'date', (c) => day(c.finishedAt)],
    ...own.map((f) => [fieldKey(f.id), f.name, { number: 'number', date: 'date', check: 'yes' }[f.type] || 'text', (c) => c[fieldKey(f.id)] ?? null])
  ]
  return { cols: COLS.map(([id, name, kind]) => ({ id, name, kind, style: null })), rows: all.filter(isWork).slice(0, MOST_ROWS).map((c) => COLS.map(([, , , read]) => read(c))) }
}

// ---- a data file ----------------------------------------------------------------------------

const NUMBER = /^[-+]?(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?([eE][-+]?\d+)?$/
const toNumber = (v) => (/\d/.test(v) && NUMBER.test(v) ? Number(v.replace(/,/g, '')) : null)
const YES = new Set(['true', 'false', 'yes', 'no'])

// Rows of words, the columns' names first, each column read for what it is.
export function ofWords ([names, ...lines]) {
  const cols = names.map((name, i) => {
    let kind = null
    for (const l of lines) {
      const v = l[i]
      if (v == null || v === '') continue
      const is = toNumber(v) != null ? 'number' : TYPED_DAY.test(v) ? 'date' : YES.has(v.toLowerCase()) ? 'yes' : 'text'
      if (kind && kind !== is) { kind = 'text'; break }
      kind = is
      if (is === 'text') break
    }
    return { id: `c${i}`, name: name || $t('Column {colName}', { colName: colName(i) }), kind: kind || 'text', style: null }
  })
  const read = [...cols].map(({ kind }) => (v) => (v == null || v === '' ? null : kind === 'number' ? toNumber(v) : kind === 'date' ? v.replace(' ', 'T').slice(0, 16) : kind === 'yes' ? /^(true|yes)$/i.test(v) : v))
  return { cols, rows: lines.slice(0, MOST_ROWS).map((l) => read.map((f, i) => f(l[i]))) }
}

// A part's rows, or null when it's gone. names: Map(userId -> name).
export function rowsOf (ydoc, part, { names = new Map(), records } = {}) {
  if (part?.type === 'cells' || part?.type === 'sheet') return ofSheet(ydoc, part)
  if (part?.type === 'records') return ofRecords(ydoc, part, records)
  return part?.type === 'tasks' ? ofTasks(ydoc, names) : null
}

