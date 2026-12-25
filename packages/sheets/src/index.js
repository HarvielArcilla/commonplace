// commonSheets app descriptor: what commonDrive needs to create, preview,
// merge and restore spreadsheets. The grid UI lives in the desktop app.

import { $t } from '@commonplace/words'
import { exportCsv, applyCsv, mendCsv, delimiterOf } from './convert.js'
import { colName, initSheets, preview, words, previewGrid, sheetList, sheetMap, context, SHEETS, SHEET_DATA, CHARTS, NAMES, TABLES } from './model.js'
import { RULES } from './rules.js'
import { MERGES, PICTURES } from './merges.js'
import { sheetTemplates } from './templates.js'
import { toDisplay } from './formula.js'
import { chosenVersions } from '@commonplace/core/container'

// Conflict units: every cell that has something in it.
function units (ydoc) {
  const out = new Map()
  for (const s of sheetList(ydoc)) {
    const ctx = context(ydoc, s.id)
    for (const [key, cell] of sheetMap(ydoc, s.id).get('cells')) {
      out.set(`${s.id}|${key}`, { kind: 'cell', sheetId: s.id, key, sig: JSON.stringify(cell), text: toDisplay(cell.v, ctx) || '(empty)', cell, prev: null })
    }
  }
  return out
}

// Where a unit is, in words: "B3", with its sheet when there are more.
function placeOf (ydoc, key) {
  const [id, cell] = key.split('|')
  const all = sheetList(ydoc)
  const s = all.find((x) => x.id === id)
  const [row, col] = cell.split(':')
  const [r, c] = [s?.rows.indexOf(row) ?? -1, s?.cols.indexOf(col) ?? -1]
  return r < 0 || c < 0 ? '' : `${all.length > 1 ? `${s.name} ` : ''}${colName(c)}${r + 1}`
}

const snapshotUnit = (u) => (u?.cell ? JSON.stringify(u.cell) : null)

// The owner's decision on a conflict: 'v0' | 'v1' (one version), 'both'
// (the texts side by side in the cell) or 'current'.
function resolve (ydoc, rec, choice) {
  if (choice === 'current') return
  const present = chosenVersions(rec, choice)
  const [sheetId, key] = rec.unit.split('|')
  const cells = sheetMap(ydoc, sheetId)?.get('cells')
  if (!cells) return
  if (!present.length) { cells.delete(key); return }
  if (present.length === 1) { cells.set(key, JSON.parse(present[0].snapshot)); return }
  cells.set(key, { v: present.map((v) => v.text).join(' / ') })
}

export const sheetsApp = {
  type: 'sheet',
  kind: 'sheet',
  name: $t('Spreadsheet'),
  description: $t('Rows, columns, formulas, charts and pivot tables. Imports and exports .xlsx and .csv files.'),
  schemaVersion: 1,
  exports: ['xlsx', 'ods', 'csv'],
  // In an Open folder: the first sheet as CSV. Edited there, the cells
  // that changed come back in (applyCsv).
  disk: { ext: 'csv', editable: true, read: (ydoc) => exportCsv(ydoc), write: (ydoc, text) => applyCsv(ydoc, text), take: (ydoc, text, delimiter) => applyCsv(ydoc, text, undefined, { delimiter, asText: true }), mend: mendCsv, delimiterOf },
  initContent (ydoc) { initSheets(ydoc) },
  preview,
  words,
  thumbnail: (ydoc) => ({ grid: previewGrid(ydoc) }),
  units,
  resolve,
  snapshotUnit,
  placeOf,
  templates: sheetTemplates,
  history: { roots: [{ name: SHEETS, type: 'array' }, { name: SHEET_DATA, type: 'map' }, { name: RULES, type: 'map' }, { name: CHARTS, type: 'map' }, { name: NAMES, type: 'map' }, { name: TABLES, type: 'map' }, { name: MERGES, type: 'map' }, { name: PICTURES, type: 'map' }] }
}

export default sheetsApp
