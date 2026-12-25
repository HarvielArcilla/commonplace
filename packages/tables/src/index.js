// commonTables app descriptor: what commonDrive needs to create, preview,
// search, compare and restore tables. The views live in the desktop app.

import { $t } from '@commonplace/words'
import { chosenVersions } from '@commonplace/core/container'
import { TABLES, initTables, readTables, readFields, readRecords, recordsMap, readRecord, tableMap } from './model.js'
import { reader, text } from './values.js'
import { look } from './views.js'
import { PAGES, BLOCKS } from './pages.js'
import { tableTemplates } from './templates.js'

function preview (ydoc) {
  const r = reader(ydoc)
  const t = r.tables[0]
  return t ? r.records(t.id).slice(0, 12).map((rec) => r.name(t.id, rec)).join('\n') : ''
}

// A line for each record: what searching looks through.
function words (ydoc) {
  const r = reader(ydoc)
  return r.tables.flatMap((t) => r.records(t.id).map((rec) => t.fields.filter((f) => !['check', 'created', 'edited'].includes(f.type)).map((f) => text(f, r.value(t.id, rec, f))).filter(Boolean).join('  '))).join('\n')
}

function * linksTo (ydoc) {
  for (const t of readTables(ydoc)) {
    const fields = readFields(ydoc, t.id)
    for (const f of fields) if (['link', 'back'].includes(f.type) && f.file) yield f.file
    const files = fields.filter((f) => f.type === 'file')
    if (files.length) for (const rec of recordsMap(ydoc, t.id).values()) for (const f of files) for (const x of rec.get(f.id) || []) if (x?.id) yield x.id
  }
}

function thumbnail (ydoc) {
  const r = reader(ydoc)
  const t = r.tables[0]
  if (!t) return null
  const { fields, rows } = look(r, t.id, {})
  const some = fields.slice(0, 4)
  return { count: rows.length, head: some.map((f) => f.name.slice(0, 24)), rows: rows.slice(0, 7).map((rec) => some.map((f) => { const v = r.value(t.id, rec, f); return { t: text(f, v).slice(0, 28), ...(f.type === 'choice' && v ? { c: v.color } : {}) } })) }
}

// What can change, a cell at a time.
function units (ydoc) {
  const out = new Map()
  const r = reader(ydoc)
  for (const t of r.tables) {
    for (const rec of readRecords(ydoc, t.id)) {
      for (const f of t.fields) {
        if (rec[f.id] === undefined) continue
        out.set(`${t.id}|${rec.id}|${f.id}`, { kind: 'cell', sig: JSON.stringify(rec[f.id]), text: text(f, r.value(t.id, rec, f)) || '(empty)', value: rec[f.id], prev: null, where: `${r.name(t.id, rec)}, ${f.name}` })
      }
    }
  }
  return out
}

function resolve (ydoc, rec, choice) {
  if (choice === 'current') return
  const [tableId, id, fieldId] = rec.unit.split('|')
  const r = recordsMap(ydoc, tableId)?.get(id)
  const present = chosenVersions(rec, choice)
  if (!r) return
  if (!present.length) { r.delete(fieldId); return }
  const values = present.map((v) => JSON.parse(v.snapshot))
  const [a, b] = values
  r.set(fieldId, values.length === 1 ? a : Array.isArray(a) && Array.isArray(b) ? [...a, ...b.filter((x) => !a.some((y) => JSON.stringify(x) === JSON.stringify(y)))] : ['text', 'note'].includes(tableMap(ydoc, tableId).get('fields').get(fieldId)?.get('type')) ? `${a} / ${b}` : b)
}

export const tablesApp = {
  type: 'table',
  kind: 'table',
  name: $t('Table'),
  description: $t('Records with typed columns that can link to each other, shown as a grid, board, calendar or cards. Imports and exports .csv files.'),
  schemaVersion: 1,
  exports: ['csv', 'pdf'],
  initContent (ydoc) { initTables(ydoc) },
  preview,
  words,
  linksTo,
  thumbnail,
  units,
  resolve,
  snapshotUnit: (u) => (u ? JSON.stringify(u.value) : null),
  placeOf: (_ydoc, _key, u) => u?.where || '',
  templates: tableTemplates,
  history: { roots: [TABLES, PAGES, BLOCKS].map((name) => ({ name, type: 'map' })) }
}

export { readRecord }
export default tablesApp
