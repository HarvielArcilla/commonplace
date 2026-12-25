// commonTables: tables of records whose columns know what they hold. A file
// has one or more tables; a record in one can link to records in another, or
// in another file's. (Those are kept as { id, name }: the name is what it was
// called when it was linked, for people who haven't that file.)
//
//   ydoc.getMap('tables'): id -> Y.Map {
//     name, order,
//     fields:  Y.Map id -> Y.Map { name, type, order, ...its settings },
//     records: Y.Map id -> Y.Map { [fieldId]: value, '~order', '~at', '~by', '~edited', '~editor' },
//     views:   Y.Map id -> Y.Map { name, type, order, ...its settings } }
//
// Everything has an id that never changes, so two people can rename a column,
// add records and change different cells of one record at the same time.
// What's worked out (formulas, lookups, the other side of a link) isn't
// stored: values.js works it out. No DOM code.

import { $t, locale } from '@commonplace/words'
import { mapAt, mapsIn } from '@commonplace/core/maps'
import { newId } from '@commonplace/core/ids'
import { onceIn } from '@commonplace/core/once'
import * as Y from 'yjs'
import { isDay } from '@commonplace/tasks/days'
import { placeFrom, placeText } from './places.js'

export { newId }
export const TABLES = 'tables'
export const MAX_RECORDS = 50000

// The kinds of column: what they're called, and whether they're typed in.
export const TYPES = {
  text: { name: $t('Text') },
  note: { name: $t('Long text') },
  number: { name: $t('Number') },
  check: { name: $t('Checkbox') },
  choice: { name: $t('Single select') },
  choices: { name: $t('Multi-select') },
  date: { name: $t('Date') },
  person: { name: $t('Person') },
  place: { name: $t('Place') },
  link: { name: $t('Link to records') },
  file: { name: $t('File') },
  url: { name: $t('Web address') },
  email: { name: $t('Email') },
  phone: { name: $t('Phone') },
  rating: { name: $t('Rating') },
  formula: { name: $t('Formula'), made: true },
  lookup: { name: $t('Lookup'), made: true },
  rollup: { name: $t('Rollup'), made: true },
  back: { name: $t('Backlink') },
  created: { name: $t('Date created'), made: true },
  edited: { name: $t('Last modified'), made: true },
  by: { name: $t('Created by'), made: true }
}
export const COLORS = ['sand', 'green', 'blue', 'plum', 'rust', 'ochre', 'teal', 'slate']
export const VIEW_TYPES = { grid: $t('Grid'), board: $t('Board'), calendar: $t('Calendar'), gallery: $t('Gallery'), map: $t('Map') }


const byOrder = (a, b) => (a.order || 0) - (b.order || 0) || (a.id < b.id ? -1 : 1)
const listOf = (map) => (map ? mapsIn(map).map(([id, m]) => { const x = m.toJSON(); return { ...x, id, name: typeof x.name === 'string' ? x.name : '' } }).sort(byOrder) : [])
const lastOrder = (map) => { let n = 0; for (const m of map.values()) n = Math.max(n, m.get('order') ?? m.get('~order') ?? 0); return n + 1 }
// A place after `afterId` (null: first) among things in order.
function placeAfter (list, afterId, at = 'order') {
  const i = afterId == null ? -1 : list.findIndex((x) => x.id === afterId)
  const [a, b] = [list[i], list[i + 1]]
  if (!a) return b ? (b[at] || 0) - 1 : 1
  return b ? ((a[at] || 0) + (b[at] || 0)) / 2 : (a[at] || 0) + 1
}

const tablesMap = (ydoc) => ydoc.getMap(TABLES)
export const tableMap = (ydoc, id) => mapAt(tablesMap(ydoc), id)
const fieldsMap = (ydoc, id) => tableMap(ydoc, id)?.get('fields')
export const recordsMap = (ydoc, id) => tableMap(ydoc, id)?.get('records')
const viewsMap = (ydoc, id) => tableMap(ydoc, id)?.get('views')

export const readTables = (ydoc) => mapsIn(tablesMap(ydoc)).map(([id, t]) => ({ id, name: t.get('name') || $t('Table'), order: t.get('order') || 0 })).sort(byOrder)
export const readFields = (ydoc, tableId) => listOf(fieldsMap(ydoc, tableId))
export const readViews = (ydoc, tableId) => listOf(viewsMap(ydoc, tableId))
export const readRecord = (ydoc, tableId, id) => { const r = mapAt(recordsMap(ydoc, tableId), id); return r ? { id, ...r.toJSON() } : null }
export function readRecords (ydoc, tableId) {
  const map = recordsMap(ydoc, tableId)
  return map ? [...map.entries()].map(([id, r]) => ({ id, ...r.toJSON() })).sort((a, b) => (a['~order'] || 0) - (b['~order'] || 0) || (a.id < b.id ? -1 : 1)) : []
}

const change = (ydoc, fn) => ydoc.transact(fn, 'local')
const fill = (map, obj) => { for (const [k, v] of Object.entries(obj)) if (v !== undefined) map.set(k, v); return map }

// ---- tables ---------------------------------------------------------------------

// fields: [{ name, type, ... }], the first being what records go by.
export function addTable (ydoc, { name = $t('Table'), fields = null, records = 0, views = null } = {}) {
  const id = newId()
  change(ydoc, () => {
    const t = new Y.Map()
    tablesMap(ydoc).set(id, t)
    fill(t, { name: String(name).slice(0, 80), order: lastOrder(tablesMap(ydoc)) })
    for (const k of ['fields', 'records', 'views']) t.set(k, new Y.Map())
    for (const f of fields || [{ name: $t('Name'), type: 'text' }, { name: $t('Notes'), type: 'note' }, { name: $t('Status'), type: 'choice', options: optionsFrom([$t('To do'), $t('Doing'), $t('Done')]) }]) addField(ydoc, id, f)
    for (const v of views || [{ name: $t('All records'), type: 'grid' }]) addView(ydoc, id, v)
    for (let i = 0; i < records; i++) addRecord(ydoc, id)
  })
  return id
}

export const renameTable = (ydoc, id, name) => change(ydoc, () => { if (String(name).trim()) tableMap(ydoc, id)?.set('name', String(name).trim().slice(0, 80)) })

// Its links in other tables go with it.
export function deleteTable (ydoc, id) {
  change(ydoc, () => {
    if (tablesMap(ydoc).size < 2) throw new Error($t('A file must have at least one table.'))
    for (const t of readTables(ydoc)) if (t.id !== id) for (const f of readFields(ydoc, t.id)) if (f.table === id) deleteField(ydoc, t.id, f.id)
    tablesMap(ydoc).delete(id)
  })
}

export const optionsFrom = (names) => names.map((name, i) => ({ id: newId(), name: String(name).slice(0, 80), color: COLORS[i % COLORS.length] }))

// ---- fields ---------------------------------------------------------------------

export const mainField = (ydoc, tableId) => readFields(ydoc, tableId)[0] || null

export function addField (ydoc, tableId, { name, type = 'text', after, back = null, ...settings } = {}) {
  const map = fieldsMap(ydoc, tableId)
  if (!map) return null
  if (!TYPES[type]) throw new Error($t('There’s no column type named “{type}”.', { type }))
  const id = settings.id || newId()
  delete settings.id
  change(ydoc, () => {
    map.set(id, fill(new Y.Map(), { name: freeName(ydoc, tableId, name || TYPES[type].name), type, ...settings, order: after === undefined ? lastOrder(map) : placeAfter(readFields(ydoc, tableId), after) }))
    // A link can show on the other side too.
    if (type === 'link' && back && !settings.file) addField(ydoc, settings.table, { name: back, type: 'back', table: tableId, field: id })
  })
  return id
}

function freeName (ydoc, tableId, name, but = null) {
  const taken = new Set(readFields(ydoc, tableId).filter((f) => f.id !== but).map((f) => f.name.toLowerCase()))
  const base = String(name).replace(/[{}]/g, '').trim().slice(0, 80) || $t('Column')
  let n = base
  for (let i = 2; taken.has(n.toLowerCase()); i++) n = `${base} ${i}`
  return n
}

export function updateField (ydoc, tableId, id, patch) {
  const f = fieldsMap(ydoc, tableId)?.get(id)
  if (!f) return
  change(ydoc, () => {
    if (patch.type && patch.type !== f.get('type')) convertField(ydoc, tableId, id, patch.type, patch)
    const begins = patch.each && !f.get('each')
    for (const [k, v] of Object.entries(patch)) {
      if (k === 'type') continue
      if (k === 'name') f.set('name', freeName(ydoc, tableId, v, id))
      else if (v === null || v === undefined) f.delete(k)
      else f.set(k, v)
    }
    // A column that starts to number them numbers those already there.
    if (begins && f.get('type') === 'number') {
      let n = nextNumbers(ydoc, tableId, recordsMap(ydoc, tableId))[id]
      for (const r of readRecords(ydoc, tableId)) if (typeof r[id] !== 'number') recordsMap(ydoc, tableId).get(r.id).set(id, n++)
    }
  })
}

export const moveField = (ydoc, tableId, id, afterId) => change(ydoc, () => {
  const all = readFields(ydoc, tableId)
  if (all[0]?.id === id || afterId === id) return // (what records go by stays first)
  fieldsMap(ydoc, tableId).get(id)?.set('order', placeAfter(all.filter((f) => f.id !== id), afterId ?? all[0].id))
})

export function deleteField (ydoc, tableId, id) {
  change(ydoc, () => {
    if (mainField(ydoc, tableId)?.id === id) throw new Error($t('The first column identifies each record, so it can’t be deleted.'))
    fieldsMap(ydoc, tableId)?.delete(id)
    for (const r of recordsMap(ydoc, tableId)?.values() || []) if (r.has(id)) r.delete(id)
    // (The other side of a link, and what looked through it.)
    for (const t of readTables(ydoc)) for (const f of readFields(ydoc, t.id)) if (f.type === 'back' && f.table === tableId && f.field === id) fieldsMap(ydoc, t.id).delete(f.id)
  })
}

// A column that becomes another kind keeps what makes sense as that kind.
function convertField (ydoc, tableId, id, type, patch) {
  const f = fieldsMap(ydoc, tableId).get(id)
  const was = { id, ...f.toJSON() }
  const to = { ...was, ...patch, type }
  if (type === 'choice' || type === 'choices') {
    const names = new Map((to.options || []).map((o) => [o.name.toLowerCase(), o]))
    if (!['choice', 'choices'].includes(was.type)) {
      for (const r of readRecords(ydoc, tableId)) {
        const v = asText(was, r[id])
        for (const n of type === 'choices' ? v.split(/\s*,\s*/) : [v]) if (n && names.size < 100 && !names.has(n.toLowerCase())) names.set(n.toLowerCase(), { ...optionsFrom([n])[0], color: COLORS[names.size % COLORS.length] })
      }
    }
    to.options = patch.options = [...names.values()]
  }
  // Words that become links: to the records of those names, made if need be.
  const names = type === 'link' && !to.file ? namesOf(ydoc, to.table) : null
  const found = (n) => { const key = n.toLowerCase(); if (names && !names.has(key)) names.set(key, addNamed(ydoc, to.table, n)); return names?.get(key) || null }
  f.set('type', type)
  for (const r of recordsMap(ydoc, tableId).values()) {
    if (!r.has(id)) continue
    const v = TYPES[type].made || type === 'back' ? null : fromText(to, asText(was, r.get(id)), found)
    if (v == null) r.delete(id)
    else r.set(id, v)
  }
}

// What the records of a table are called -> their ids; and one more by name
// (null when the name is worked out, so can't be given).
export const namesOf = (ydoc, tableId) => { const f = mainField(ydoc, tableId); return new Map(f ? readRecords(ydoc, tableId).map((r) => [asText(f, r[f.id]).toLowerCase(), r.id]) : []) }
export function addNamed (ydoc, tableId, name, by = null) {
  const f = mainField(ydoc, tableId)
  const v = f && fromText(f, name)
  return v == null ? null : addRecord(ydoc, tableId, { [f.id]: v }, { by })
}

// How a number that counts records is written: INV-0012.
export const numbered = ({ each }, n) => `${each.prefix || ''}${String(n).padStart(Math.min(12, each.digits || 0), '0')}`

// ---- what a cell holds -------------------------------------------------------------

// A stored value as words, for copying, CSV and changing a column's kind.
// (Links, people and files are ids: nameOf says who they are.)
export function asText (field, v, nameOf = () => null) {
  if (v == null || v === '') return ''
  switch (field.type) {
    case 'check': return v ? 'yes' : ''
    case 'choice': return field.options?.find((o) => o.id === v)?.name || ''
    case 'choices': return v.map((id) => field.options?.find((o) => o.id === id)?.name).filter(Boolean).join(', ')
    case 'person': return v.map?.((p) => p.name).join(', ') || ''
    case 'file': return v.map?.((x) => x.name).join(', ') || ''
    case 'place': return placeText(v)
    case 'link': return v.map?.((x) => (typeof x === 'object' ? x?.name : nameOf(x))).filter(Boolean).join(', ') || ''
    case 'number': return field.each ? numbered(field, v) : String(v)
    default: return String(v)
  }
}

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
const two = (n) => String(n).padStart(2, '0')
// "2027-04-16", "16 April 2027", "April 16, 2027 9:00 AM", "4/16/2027" as a
// day, with the time when there is one.
export function dayFrom (text) {
  const s = String(text || '').trim()
  const t = /(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(am|pm)?/i.exec(s)
  const time = t ? `T${two((Number(t[1]) % (t[3] ? 12 : 24)) + (/pm/i.test(t[3] || '') ? 12 : 0))}:${t[2]}` : ''
  let m, d
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s)) || (m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})/.exec(s))) d = [m[1], m[2], m[3]]
  else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s))) d = Number(m[1]) > 12 ? [m[3], m[2], m[1]] : [m[3], m[1], m[2]]
  else if ((m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(s))) d = [m[3], m[2], m[1]]
  else if ((m = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/i.exec(s))) d = [m[3], MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, m[2]]
  else if ((m = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?,?\s+(\d{4})/i.exec(s))) d = [m[3], MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, m[1]]
  const day = d && `${d[0]}-${two(Number(d[1]))}-${two(Number(d[2]))}`
  return day && isDay(day) ? day + time : null
}

// Words typed or pasted into a cell, as what its column holds; null for
// nothing (or for what doesn't fit). idOf finds a record, person or file by name.
export function fromText (field, text, idOf = () => null) {
  const s = String(text ?? '').trim()
  if (!s) return null
  const several = () => s.split(/\s*,\s*/).filter(Boolean)
  switch (field.type) {
    case 'number': case 'rating': {
      if (field.each) return Number(/(\d+)\D*$/.exec(s)?.[1] ?? NaN) || null
      const clean = s.replace(/[\s,]|^[^\d.()+-]+|[^\d.)%]+$/g, '')
      const minus = /^\(.*\)$/.test(clean)
      const n = Number(clean.replace(/[()%]/g, ''))
      if (!/\d/.test(clean) || !Number.isFinite(n)) return null
      const v = (minus ? -n : n) / (s.endsWith('%') ? 100 : 1)
      return field.type === 'rating' ? Math.max(0, Math.min(field.max || 5, Math.round(v))) || null : v
    }
    case 'check': return /^(yes|y|true|x|1|checked|done|✓|✔|☑)$/i.test(s) || null
    case 'choice': return field.options?.find((o) => o.name.toLowerCase() === s.toLowerCase())?.id || null
    case 'choices': { const ids = several().map((n) => field.options?.find((o) => o.name.toLowerCase() === n.toLowerCase())?.id).filter(Boolean); return ids.length ? [...new Set(ids)] : null }
    case 'date': { const d = dayFrom(s); return d && !field.time ? d.slice(0, 10) : d }
    case 'place': return placeFrom(s)
    case 'person': case 'file': { const all = several().map((n) => idOf(n) || (field.type === 'person' ? { id: null, name: n } : null)).filter(Boolean); return all.length ? all : null }
    case 'link': { const ids = [...new Map(several().map(idOf).filter(Boolean).map((x) => [x.id ?? x, x])).values()]; return ids.length ? (field.one ? ids.slice(0, 1) : ids) : null }
    default: return TYPES[field.type]?.made ? null : String(text).slice(0, field.type === 'note' ? 100000 : 2000)
  }
}

// ---- records ----------------------------------------------------------------------

// The next of each column that numbers its records (INV-0012): one more than
// the highest there is.
function nextNumbers (ydoc, tableId, map) {
  const out = {}
  for (const [id, f] of fieldsMap(ydoc, tableId)) if (f.get('type') === 'number' && f.get('each')) out[id] = f.get('each').from || 1
  for (const id of Object.keys(out)) for (const r of map.values()) { const n = r.get(id); if (typeof n === 'number' && n >= out[id]) out[id] = Math.floor(n) + 1 }
  return out
}
// How many there are, the place at the end and the next numbers.
const endOf = (tr, ydoc, tableId, map) => onceIn(tr, `end of ${tableId}`, () => ({ size: map.size, order: lastOrder(map), numbers: nextNumbers(ydoc, tableId, map) }))
// The next number for a record in one of those columns.
export const nextNumber = (ydoc, tableId, fieldId) => nextNumbers(ydoc, tableId, recordsMap(ydoc, tableId))[fieldId] ?? null
// Two people adding one at once, apart, give both the same number: those
// that aren't the only one with theirs.
export function doubled (ydoc, tableId, fieldId) {
  const by = new Map()
  for (const [id, r] of recordsMap(ydoc, tableId) || []) { const n = r.get(fieldId); if (typeof n === 'number') by.set(n, [...(by.get(n) || []), id]) }
  return new Set([...by.values()].filter((all) => all.length > 1).flat())
}

export function addRecord (ydoc, tableId, values = {}, { after, by = null, id = newId() } = {}) {
  const map = recordsMap(ydoc, tableId)
  if (!map) return null
  change(ydoc, (tr) => {
    const end = endOf(tr, ydoc, tableId, map)
    if (end.size >= MAX_RECORDS) throw new Error($t('A table can have up to {MAXRECORDS} records.', { MAXRECORDS: MAX_RECORDS.toLocaleString(locale()) }))
    const now = Date.now()
    const order = after === undefined ? end.order : placeAfter(readRecords(ydoc, tableId), after, '~order')
    const own = {}
    for (const [f, n] of Object.entries(end.numbers)) { own[f] = values[f] ?? n; end.numbers[f] = Math.max(n, Math.floor(own[f]) + 1 || n) }
    map.set(id, fill(new Y.Map(), { ...values, ...own, '~order': order, '~at': now, ...(by ? { '~by': by } : {}) }))
    end.size++
    end.order = Math.max(end.order, Math.floor(order) + 1)
  })
  return id
}

export function setCell (ydoc, tableId, recordId, fieldId, value, by = null) {
  const r = recordsMap(ydoc, tableId)?.get(recordId)
  const f = fieldsMap(ydoc, tableId)?.get(fieldId)
  if (!r || !f) return
  change(ydoc, () => {
    const type = f.get('type')
    if (type === 'back') return setBack(ydoc, f.toJSON(), recordId, value || [], by)
    if (TYPES[type].made) return
    const empty = value == null || value === '' || value === false || (Array.isArray(value) && !value.length)
    if (JSON.stringify(empty ? null : value) === JSON.stringify(r.get(fieldId) ?? null)) return
    if (empty) r.delete(fieldId)
    else r.set(fieldId, value)
    r.set('~edited', Date.now())
    if (by) r.set('~editor', by)
  })
}

// The other side of a link: changed where the link is kept.
function setBack (ydoc, f, recordId, ids, by) {
  if (f.file) return // (it's kept in the other file)
  const one = fieldsMap(ydoc, f.table)?.get(f.field)?.get('one')
  for (const [id, r] of recordsMap(ydoc, f.table) || []) {
    const has = (r.get(f.field) || []).includes(recordId)
    const want = ids.includes(id)
    if (has !== want) setCell(ydoc, f.table, id, f.field, want ? (one ? [recordId] : [...(r.get(f.field) || []), recordId]) : r.get(f.field).filter((x) => x !== recordId), by)
  }
}

export const deleteRecords = (ydoc, tableId, ids) => change(ydoc, () => {
  const gone = new Set(ids)
  for (const id of gone) recordsMap(ydoc, tableId)?.delete(id)
  for (const t of readTables(ydoc)) {
    for (const f of readFields(ydoc, t.id)) {
      if (f.type !== 'link' || f.table !== tableId) continue
      for (const r of recordsMap(ydoc, t.id).values()) { const v = r.get(f.id); if (v?.some((x) => gone.has(x))) r.set(f.id, v.filter((x) => !gone.has(x))) }
    }
  }
})

export const moveRecord = (ydoc, tableId, id, afterId) => change(ydoc, () => {
  if (id !== afterId) recordsMap(ydoc, tableId)?.get(id)?.set('~order', placeAfter(readRecords(ydoc, tableId).filter((r) => r.id !== id), afterId, '~order'))
})

export function duplicateRecord (ydoc, tableId, id, by = null) {
  const { id: _, ...values } = readRecord(ydoc, tableId, id) || {}
  // (A number of its own, where records are numbered.)
  const numbered = new Set(readFields(ydoc, tableId).filter((f) => f.each).map((f) => f.id))
  return addRecord(ydoc, tableId, Object.fromEntries(Object.entries(values).filter(([k]) => k[0] !== '~' && !numbered.has(k))), { after: id, by })
}

// The names kept with links to other files, brought up to what the records
// are called there now. r: this file's reader, with those files beside it.
export function freshenNames (ydoc, r) {
  let n = 0
  ydoc.transact(() => {
    for (const t of readTables(ydoc)) {
      for (const f of readFields(ydoc, t.id)) {
        if (f.type !== 'link' || !f.file || !r.there(f)) continue
        for (const rec of readRecords(ydoc, t.id)) {
          const was = rec[f.id]
          if (!Array.isArray(was)) continue
          const now = r.value(t.id, rec, f).map((x) => ({ id: x.id, name: x.name }))
          if (JSON.stringify(now) !== JSON.stringify(was)) { recordsMap(ydoc, t.id).get(rec.id).set(f.id, now); n++ }
        }
      }
    }
  }, 'names')
  return n
}

// ---- views -----------------------------------------------------------------------

// filters: { any: bool, list: [{ field, op, value }] }, sorts: [{ field,
// down }], group: field, hidden: [field], widths: { field: px }, totals:
// { field: how }, and for a board `group`, a calendar `date`, a map `place`.
export function addView (ydoc, tableId, { name, type = 'grid', ...settings } = {}) {
  const map = viewsMap(ydoc, tableId)
  if (!map) return null
  const id = newId()
  change(ydoc, () => map.set(id, fill(new Y.Map(), { name: String(name || VIEW_TYPES[type]).slice(0, 80), type, ...settings, order: lastOrder(map) })))
  return id
}

export const updateView = (ydoc, tableId, id, patch) => change(ydoc, () => {
  const v = viewsMap(ydoc, tableId)?.get(id)
  for (const [k, x] of Object.entries(v ? patch : {})) { if (x === null || x === undefined) v.delete(k); else v.set(k, x) }
})

export const deleteView = (ydoc, tableId, id) => change(ydoc, () => {
  if (viewsMap(ydoc, tableId).size < 2) throw new Error($t('A table must have at least one view.'))
  viewsMap(ydoc, tableId).delete(id)
})

export function initTables (ydoc) {
  if (!tablesMap(ydoc).size) addTable(ydoc, { name: $t('Table 1'), records: 3 })
}
