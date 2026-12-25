// Tables to and from CSV, and what's pasted into a grid. A column's kind is
// worked out from what's in it.

import { $t } from '@commonplace/words'
import { parseCsv, delimiterOf } from '@commonplace/sheets/convert'
import { addTable, addField, addRecord, readFields, readTables, optionsFrom, fromText, dayFrom, deleteTable } from './model.js'
import { isPlaced, placeFrom } from './places.js'
import { reader, text } from './values.js'
import { look } from './views.js'

const quote = (s) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

// A table (or just what a view shows) as CSV. r: its reader, when there are
// other files beside it.
export function tableCsv (ydoc, tableId = readTables(ydoc)[0]?.id, view = null, r = reader(ydoc)) {
  const { fields, rows } = look(r, tableId, view || {})
  return [fields.map((f) => quote(f.name)), ...rows.map((rec) => fields.map((f) => quote(text(f, r.value(tableId, rec, f), { plain: true }))))].map((x) => x.join(',')).join('\r\n') + '\r\n'
}

// The kind of column that fits every value there is.
export function guessField (name, values) {
  const all = values.map((v) => String(v ?? '').trim()).filter(Boolean)
  if (!all.length) return { name, type: 'text' }
  const every = (re) => all.every((v) => re.test(v))
  if (every(/^(yes|no|true|false|checked|unchecked)$/i)) return { name, type: 'check' }
  if (every(/^[-+(]?[$€£¥]?\s?-?\d[\d,]*(\.\d+)?\)?$/) && !all.some((v) => /^0\d+$/.test(v))) {
    const sign = /[$€£¥]/.exec(all.find((v) => /[$€£¥]/.test(v)) || '')?.[0]
    return { name, type: 'number', ...(sign ? { format: 'money', currency: { $: 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY' }[sign] } : {}) }
  }
  if (every(/^-?\d+(\.\d+)?%$/)) return { name, type: 'number', format: 'percent' }
  if (all.every((v) => v.length < 40 && dayFrom(v))) return { name, type: 'date', ...(all.some((v) => dayFrom(v).length > 10) ? { time: true } : {}) }
  if (every(/^https?:\/\/\S+$/i)) return { name, type: 'url' }
  if (every(/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/)) return { name, type: 'email' }
  if (all.every((v) => isPlaced(placeFrom(v)))) return { name, type: 'place' }
  if (all.some((v) => v.length > 120 || v.includes('\n'))) return { name, type: 'note' }
  // A few answers used again and again are a list.
  const different = new Set(all)
  if (all.length >= 4 && different.size <= Math.min(12, all.length / 2) && [...different].every((v) => v.length <= 40)) return { name, type: 'choice', options: optionsFrom([...different]) }
  const parts = new Set(all.flatMap((v) => v.split(/\s*,\s*/)))
  if (every(/^[^,]{1,30}(, [^,]{1,30})*$/) && all.some((v) => v.includes(', ')) && parts.size <= Math.min(20, all.length)) return { name, type: 'choices', options: optionsFrom([...parts]) }
  return { name, type: 'text' }
}

// CSV as a new table; the first row is the columns' names. Returns
// { tableId, records: [id], fields }. `fieldFor(name, values)` can say what a
// column is instead, `valueFor(field, text, row)` what's in a cell.
export function addCsv (ydoc, csv, { name = $t('Table 1'), fieldFor = guessField, valueFor = null } = {}) {
  const [head = [], ...rows] = parseCsv(csv, { delimiter: delimiterOf(csv) }).filter((row) => row.some((v) => v !== ''))
  if (!head.length) throw new Error($t('This file contains no bodies.'))
  const made = { tableId: null, records: [], fields: [] }
  ydoc.transact(() => {
    const defs = head.map((h, c) => { const n = String(h).trim() || $t('Column {c}', { c: c + 1 }); const f = fieldFor(n, rows.map((r) => r[c])); return c === 0 && !['text', 'number', 'email', 'url'].includes(f.type) ? { name: n, type: 'text' } : f })
    made.tableId = addTable(ydoc, { name, fields: [], views: [{ name: $t('All records'), type: 'grid' }] })
    for (const d of defs) addField(ydoc, made.tableId, d)
    made.fields = readFields(ydoc, made.tableId)
    for (const row of rows) {
      const values = {}
      made.fields.forEach((f, c) => { const v = valueFor ? valueFor(f, row[c] ?? '', row) : fromText(f, row[c]); if (v != null) values[f.id] = v })
      made.records.push(addRecord(ydoc, made.tableId, values))
    }
  }, 'local')
  return made
}

// A CSV as the whole file.
export function importTableCsv (ydoc, csv, options) {
  const before = readTables(ydoc)
  const made = addCsv(ydoc, csv, options)
  for (const t of before) deleteTable(ydoc, t.id)
  return made
}
