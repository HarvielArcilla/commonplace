// A spreadsheet's CSV edited outside commonplace (an Open folder) and
// brought back in (packages/sheets/src/convert.js, applyCsv): only the
// cells that changed change.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { sheetsApp } from '@commonplace/sheets'
import { sheetList, setCell, cellAt, styleRange, readSheet } from '@commonplace/sheets/model'

function budget () {
  const d = new Y.Doc()
  sheetsApp.initContent(d)
  const id = sheetList(d)[0].id
  const rows = [['Item', 'Cost'], ['Seeds', '40'], ['Soil', '60'], ['Total', '=SUM(B2:B3)']]
  rows.forEach((row, r) => row.forEach((v, c) => setCell(d, id, r, c, v)))
  styleRange(d, id, { r0: 0, c0: 0, r1: 0, c1: 1 }, { bold: true })
  return { d, id }
}
const csv = (d) => sheetsApp.disk.read(d)

test('changed cells change; formulas and styles elsewhere stay', () => {
  const { d, id } = budget()
  assert.equal(csv(d), 'Item,Cost\r\nSeeds,40\r\nSoil,60\r\nTotal,100\r\n')
  assert.equal(sheetsApp.disk.write(d, csv(d)), false, 'nothing changed: nothing touched')
  sheetsApp.disk.write(d, 'Item,Cost\nSeeds,45\nSoil,60\nTotal,100\n')
  assert.equal(csv(d), 'Item,Cost\r\nSeeds,45\r\nSoil,60\r\nTotal,105\r\n', 'the total is still a formula')
  assert.ok(cellAt(d, id, 0, 0).s?.bold, 'the header keeps its style')
})

test('rows added and removed; the rows below keep their cells', () => {
  const { d, id } = budget()
  sheetsApp.disk.write(d, 'Item,Cost\nSeeds,40\nTools,25\nSoil,60\nTotal,100\n')
  // (The formula's range grew with the inserted row, like inserting one in
  // commonplace.)
  assert.equal(csv(d), 'Item,Cost\r\nSeeds,40\r\nTools,25\r\nSoil,60\r\nTotal,125\r\n')
  sheetsApp.disk.write(d, 'Item,Cost\nTools,25\nSoil,60\nTotal,125\n')
  assert.match(cellAt(d, id, 3, 1).v, /^=SUM\(/, 'still a formula')
  assert.match(csv(d), /^Item,Cost\r\nTools,25\r\nSoil,60\r\nTotal,/)
  // A new column, typed as a formula.
  sheetsApp.disk.write(d, 'Item,Cost,Double\nTools,25,=B2*2\nSoil,60\nTotal,85\n')
  assert.equal(readSheet(d, id).get(1, 2).text, '50')
})
