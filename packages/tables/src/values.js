// What a table's cells come to: links with the names of what they point at,
// the other side of links, lookups, rollups and formulas, none of which are
// stored. `reader(ydoc)` is a view of the file as it is now; what it works
// out is kept until something changes.
//
// A formula is a spreadsheet's, about one record: {Price} * {How many}. It's
// stored with the columns' ids in place of their names, so renaming one
// breaks nothing, and worked out by commonSheets' own engine with the record
// as a sheet of one row.
//
// A link can be to a table in another file (`file` on the column). library()
// reads several files together, so what's looked up there is as it is there
// now. To somebody who hasn't that file, a link still says the name it had.

import { $t, locale } from '@commonplace/words'
import { evaluator, isError, serialDate, dateFromSerial, parses } from '@commonplace/sheets/formula'
import { placeName, placeText } from './places.js'
import { readTables, readFields, readRecords, asText, numbered } from './model.js'

export const HOW = { count: $t('Count'), filled: $t('Count filled'), sum: $t('Sum'), average: $t('Average'), min: $t('Lowest'), max: $t('Highest'), list: $t('All'), done: $t('Percent checked') }

// ---- formulas ---------------------------------------------------------------------

const REF = /\{([^{}]+)\}/g

// "{Price} * 2" -> "={r:abc} * 2" to store. Names no column has are left, and
// show as an error.
export function storeFormula (text, fields) {
  const byName = new Map(fields.map((f) => [f.name.toLowerCase(), f.id]))
  return `=${String(text || '').trim().replace(/^=/, '').replace(/"(?:[^"]|"")*"|\{([^{}]+)\}/g, (all, name) => (name == null ? all : byName.has(name.trim().toLowerCase()) ? `{r:${byName.get(name.trim().toLowerCase())}}` : '#REF!'))}`
}
export const showFormula = (stored, fields) => String(stored || '').replace(/^=/, '').replace(REF, (all, ref) => { const f = ref.startsWith('r:') && fields.find((x) => x.id === ref.slice(2)); return f ? `{${f.name}}` : '#REF!' })
export const formulaReads = (stored) => stored !== '=' && parses(stored)

// A day (and time) as a spreadsheet counts them, and back.
const toSerial = (day) => { const d = new Date(day.length > 10 ? day : `${day}T00:00`); return Number.isNaN(d.getTime()) ? null : serialDate(d) }
const two = (n) => String(n).padStart(2, '0')
export function fromSerial (n, time = false) {
  const d = dateFromSerial(n)
  if (Number.isNaN(d.getTime())) return ''
  const day = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
  return time || Math.abs(n % 1) > 1e-6 ? `${day}T${two(d.getHours())}:${two(d.getMinutes())}` : day
}

// ---- reading ----------------------------------------------------------------------

// The other files a file's links go to.
export const filesBeside = (ydoc) => [...new Set(readTables(ydoc).flatMap((t) => readFields(ydoc, t.id)).filter((f) => ['link', 'back'].includes(f.type) && typeof f.file === 'string').map((f) => f.file))]

// Files read together: docOf(id) -> its ydoc, or null for one that isn't here.
// drop(id): it has changed, so what was worked out from it is out of date.
export function library (docOf) {
  const readers = new Map()
  const lib = {
    of (id) {
      if (!readers.has(id)) { const ydoc = docOf(id); readers.set(id, ydoc ? reader(ydoc, { lib, id }) : null) }
      return readers.get(id)
    },
    // (Any of them may have looked in it.)
    drop () { readers.clear() }
  }
  return lib
}

// lib, id: the files it's read with, and which one it is among them.
export function reader (ydoc, { lib = null, id: self = null } = {}) {
  const tables = readTables(ydoc).map((t) => ({ ...t, fields: readFields(ydoc, t.id) }))
  const byId = new Map(tables.map((t) => [t.id, t]))
  const fieldOf = new Map(tables.map((t) => [t.id, new Map(t.fields.map((f) => [f.id, f]))]))
  const rows = new Map() // table -> { list, by }
  const memo = new Map()
  const busy = new Set()
  const backs = new Map()

  const recordsOf = (tableId) => {
    let r = rows.get(tableId)
    if (!r) { const list = readRecords(ydoc, tableId); rows.set(tableId, r = { list, by: new Map(list.map((x) => [x.id, x])) }) }
    return r
  }
  const record = (tableId, id) => recordsOf(tableId).by.get(id) || null
  // (Two tables can each be named by a link to the other: the name stops
  // where it would begin again.)
  const naming = new Set()
  const nameOf = (tableId, id) => {
    const r = record(tableId, id)
    const f = byId.get(tableId)?.fields[0]
    if (!r || !f) return null
    if (naming.has(id)) return '…'
    naming.add(id)
    try { return text(f, value(tableId, r, f)) || $t('Untitled') } finally { naming.delete(id) }
  }

  // Who links here through a column: record -> [ids].
  const linkedFrom = (tableId, fieldId) => {
    const key = `${tableId}|${fieldId}`
    if (!backs.has(key)) {
      const m = new Map()
      if (fieldOf.get(tableId)?.get(fieldId)) for (const r of recordsOf(tableId).list) for (const x of Array.isArray(r[fieldId]) ? r[fieldId] : []) { const id = x?.id ?? x; if (!m.has(id)) m.set(id, []); m.get(id).push(r.id) }
      backs.set(key, m)
    }
    return backs.get(key)
  }

  // What a cell comes to:
  //   text, note, url, email, phone  a string     number, rating  a number
  //   check  true or null     choice  an option    choices  options
  //   date, created, edited  '2027-04-16' or with 'T09:30'
  //   place  { name, lat, lon }, or { name } when it isn't on the map
  //   person, by, file  [{ id, name }]     link, back  [{ id, name, table }],
  //   and `file` for one in another file (away: that file isn't here; gone:
  //   the record isn't in it any more)
  //   lookup  [{ field, value }]   rollup, formula  a number, string, true/false or { error }
  function value (tableId, r, f) {
    const v = r[f.id]
    switch (f.type) {
      case 'choice': return f.options?.find((o) => o.id === v) || null
      case 'choices': return (v || []).map((id) => f.options?.find((o) => o.id === id)).filter(Boolean)
      case 'person': case 'file': return Array.isArray(v) ? v : []
      case 'created': return fromSerial(serialDate(new Date(r['~at'] || 0)), true)
      case 'edited': return fromSerial(serialDate(new Date(r['~edited'] || r['~at'] || 0)), true)
      case 'by': return r['~by'] ? [r['~by']] : []
      case 'link': return f.file ? outside(f, Array.isArray(v) ? v : []) : named(f.table, v || [])
      case 'back': return f.file ? pointing(f, r.id) : named(f.table, linkedFrom(f.table, f.field).get(r.id) || [])
      case 'lookup': case 'rollup': case 'formula': {
        const key = `${r.id}|${f.id}`
        if (memo.has(key)) return memo.get(key)
        if (busy.has(key)) return { error: $t('This is a circular reference.') }
        busy.add(key)
        try { const x = f.type === 'formula' ? formula(tableId, r, f) : f.type === 'rollup' ? rollup(tableId, r, f) : through(tableId, r, f); memo.set(key, x); return x } finally { busy.delete(key) }
      }
      default: return v ?? null
    }
  }
  const named = (tableId, ids) => (byId.has(tableId) ? ids.filter((id) => record(tableId, id)).map((id) => ({ id, table: tableId, name: nameOf(tableId, id) })) : [])

  // Records in another file, by the names they have there now.
  const outside = (f, list) => {
    const at = there(f)
    return list.filter((x) => x?.id).map((x) => {
      const name = at ? at.r.nameOf(f.table, x.id) : null
      return { id: x.id, table: f.table, file: f.file, name: name ?? String(x.name || $t('Untitled')), ...(at ? name == null ? { gone: true } : {} : { away: true }) }
    })
  }
  // And those there that link to one of ours.
  const pointing = (f, id) => {
    const at = there(f)
    const link = at?.r.field(f.table, f.field)
    if (link?.type !== 'link' || link.file !== self) return []
    return (at.r.linkedFrom(f.table, f.field).get(id) || []).map((x) => ({ id: x, table: f.table, file: f.file, name: at.r.nameOf(f.table, x) }))
  }
  // Where a link's records are: { r: that file's reader, table }, or null.
  function there (f) {
    const r = f.file ? lib?.of(f.file) : own
    const table = r?.table(f.table)
    return table ? { r, table } : null
  }

  // The values of a column of the records linked to.
  function through (tableId, r, f) {
    const link = fieldOf.get(tableId)?.get(f.link)
    const at = link && there(link)
    const of = at?.r.field(link.table, f.of)
    if (!of) return []
    return value(tableId, r, link).map(({ id }) => at.r.record(link.table, id)).filter(Boolean).map((x) => ({ field: of, value: at.r.value(link.table, x, of) })).filter((x) => !isEmpty(x.value))
  }

  function rollup (tableId, r, f) {
    const link = fieldOf.get(tableId)?.get(f.link)
    if (!link) return { error: $t('The link column used here was deleted.') }
    if (f.how === 'count') return value(tableId, r, link).length
    const all = through(tableId, r, f)
    if (f.how === 'filled') return all.length
    if (f.how === 'list') return [...new Set(all.map((x) => text(x.field, x.value)))].join(', ')
    if (f.how === 'done') { const n = value(tableId, r, link).length; return n ? all.filter((x) => x.value).length / n : null }
    const dates = all.length && all.every((x) => typeof x.value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(x.value))
    const nums = all.map((x) => (dates ? toSerial(x.value) : numberOf(x.value))).filter((n) => n != null)
    if (!nums.length) return f.how === 'sum' ? 0 : null
    const n = total(nums, f.how)
    return dates && ['min', 'max'].includes(f.how) ? fromSerial(n) : n
  }

  function formula (tableId, r, f) {
    const t = byId.get(tableId)
    const cols = t.fields.map((x) => x.id)
    const run = evaluator({
      ctx: { sheetId: 't', sheets: [{ id: 't', name: 't', rows: ['r', 'f'], cols }] },
      getCell: (_s, row, c) => {
        if (row === 1) return f.code || ''
        const x = t.fields[c]
        const v = value(tableId, r, x)
        if (v?.error) return '#VALUE!'
        if (v == null || v === '') return null
        if (typeof v === 'number') return String(v)
        if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
        if (typeof v === 'string' && ['date', 'created', 'edited', 'rollup', 'formula'].includes(x.type) && /^\d{4}-\d{2}-\d{2}(T|$)/.test(v)) return String(toSerial(v))
        return `'${text(x, v)}`
      }
    })
    const v = run('t', 1, 0)
    if (isError(v)) return { error: SAYS[v.code] || v.code }
    return typeof v === 'number' && f.format === 'date' ? fromSerial(v) : v ?? null
  }

  const own = { tables, there, linkedFrom, table: (id) => byId.get(id) || null, field: (t, id) => fieldOf.get(t)?.get(id) || null, records: (id) => recordsOf(id).list, record, value, nameOf, name: (t, r) => nameOf(t, r.id) }
  return own
}

const SAYS = { '#REF!': $t('A column used here was deleted, or its name is incorrect.'), '#NAME?': $t('This formula contains an unknown function.'), '#DIV/0!': $t('This divides by zero.'), '#VALUE!': $t('One of the values has the wrong type.') }

export const isEmpty = (v) => v == null || v === '' || v === false || (Array.isArray(v) && !v.length)
export const numberOf = (v) => (typeof v === 'number' ? v : v === true ? 1 : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null)

export function total (nums, how) {
  if (!nums.length) return null
  if (how === 'sum') return nums.reduce((a, b) => a + b, 0)
  if (how === 'average') return nums.reduce((a, b) => a + b, 0) / nums.length
  return nums.reduce((a, b) => (how === 'min' ? Math.min(a, b) : Math.max(a, b)))
}

// ---- as words -----------------------------------------------------------------------

// (Whatever its style says: one that can't be, a hundred decimals say, is left out.)
export function showNumber (n, f = {}) { try { return styled(n, f) } catch { return n.toLocaleString(locale()) } }

function styled (n, f) {
  const digits = f.decimals ?? null
  const o = digits == null ? { maximumFractionDigits: 6 } : { minimumFractionDigits: digits, maximumFractionDigits: digits }
  if (f.format === 'percent') return n.toLocaleString(locale(), { ...(digits == null ? { maximumFractionDigits: 1 } : o), style: 'percent' })
  if (f.format === 'money') return n.toLocaleString(locale(), { ...(digits == null ? {} : o), style: 'currency', currency: f.currency || 'USD', ...(digits == null && Number.isInteger(n) ? { minimumFractionDigits: 0 } : {}) })
  return n.toLocaleString(locale(), o)
}

export function showDay (v) {
  const d = new Date(v.length > 10 ? v : `${v}T12:00`)
  if (Number.isNaN(d.getTime())) return ''
  const day = d.toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' })
  return v.length > 10 ? `${day}, ${d.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })}` : day
}

// A value from `value()` in words, as it's shown. plain: as it's written in
// a CSV (2027-04-16, 1234.5).
export function text (f, v, { plain = false } = {}) {
  if (v == null || v === '' || v === false) return ''
  if (v.error) return plain ? '' : $t('Error')
  if (v === true) return 'yes'
  if (typeof v === 'number' && f.each) return numbered(f, v)
  if (typeof v === 'number') return plain ? String(v) : f.type === 'rollup' && ['count', 'filled'].includes(f.how) ? v.toLocaleString(locale()) : showNumber(v, f.type === 'rollup' && f.how === 'done' ? { format: 'percent' } : f)
  if (Array.isArray(v)) return v.map((x) => (x.field ? text(x.field, x.value, { plain }) : x.name)).filter(Boolean).join(', ')
  if (typeof v === 'object') return f.type === 'place' ? (plain ? placeText(v) : placeName(v)) : v.name || ''
  if (!plain && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(v) && ['date', 'created', 'edited', 'rollup', 'formula'].includes(f.type)) return showDay(v)
  return String(v)
}

export { asText }
