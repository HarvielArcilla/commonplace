// commonSheets: formulas, ids that survive concurrent edits, conflicts, xlsx/csv.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { sheetsApp } from '@commonplace/sheets'
import { initSheets, sheetList, setCell, readSheet, insertRows, deleteRows, addSheet, renameSheet, styleRange, cellAt } from '@commonplace/sheets/model'
import { toStored, toDisplay, shiftFormula, literal } from '@commonplace/sheets/formula'
import { openXlsx, exportXlsx } from '@commonplace/sheets/xlsx'
import { exportCsv, importCsv, parseCsv } from '@commonplace/sheets/convert'
import { findConflicts, docFrom } from '@commonplace/core'

const book = (cells) => {
  const d = new Y.Doc()
  initSheets(d, { rows: 20, cols: 8 })
  const id = sheetList(d)[0].id
  for (const [ref, v] of Object.entries(cells)) {
    const c = ref.charCodeAt(0) - 65
    const r = Number(ref.slice(1)) - 1
    setCell(d, id, r, c, v)
  }
  return { d, id, text: (ref) => readSheet(d, id).get(Number(ref.slice(1)) - 1, ref.charCodeAt(0) - 65)?.text ?? '' }
}
const sync = (a, b) => {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)))
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)))
}

test('formulas: arithmetic, functions, ranges, errors and cycles', () => {
  const { text } = book({
    A1: '10', A2: '20', A3: '30.5', A4: '=SUM(A1:A3)', A5: '=AVERAGE(A1:A3)*2',
    B1: '=A1/0', B2: '=IF(A1>5,"big","small")', B3: '=B4', B4: '=B3', B5: '="Total: "&A4',
    C1: '=ROUND(A3/3, 2)', C2: '=COUNTIF(A1:A3,">15")', C3: '=VLOOKUP(20,A1:B3,1,FALSE)', C4: '=NOPE(1)',
    C5: '=IFERROR(A1/0,"n/a")', D1: '12%', D2: '=D1*100', D3: "'=not a formula", D4: '=-A1^2', D5: '=MAX(A1:A3)-MIN(A1:A3)'
  })
  assert.equal(text('A4'), '60.5')
  assert.equal(text('A5'), '40.3333333333')
  assert.equal(text('B1'), '#DIV/0!')
  assert.equal(text('B2'), 'big')
  assert.equal(text('B3'), '#CYCLE!')
  assert.equal(text('B5'), 'Total: 60.5')
  assert.equal(text('C1'), '10.17')
  assert.equal(text('C2'), '2')
  assert.equal(text('C3'), '20')
  assert.equal(text('C4'), '#NAME?')
  assert.equal(text('C5'), 'n/a')
  assert.equal(text('D2'), '12')
  assert.equal(text('D3'), '=not a formula')
  assert.equal(text('D4'), '100') // (-10^2, as in Excel)
  assert.equal(text('D5'), '20.5')
  assert.equal(literal('1,234.5'), 1234.5)
})

test('formulas keep pointing at the same cells when rows are inserted elsewhere at the same time', () => {
  const a = book({ A1: '1', A2: '2', A3: '=A1+A2' })
  const b = new Y.Doc()
  sync(a.d, b)
  // Alice inserts two rows at the top; Bob, at the same time, edits A2.
  insertRows(a.d, a.id, 0, 2)
  setCell(b, a.id, 1, 0, '5')
  sync(a.d, b)
  const sheet = readSheet(a.d, a.id)
  assert.equal(sheet.get(4, 0).input, '=A3+A4', 'the formula moved down with its cells')
  assert.equal(sheet.get(4, 0).text, '6', 'and sees Bob’s edit')
  assert.deepEqual(readSheet(b, a.id).get(4, 0).text, '6')

  // Deleting a row a formula uses shows #REF!.
  deleteRows(a.d, a.id, 2, 1)
  assert.equal(readSheet(a.d, a.id).get(3, 0).input, '=#REF!+A3')
  assert.equal(readSheet(a.d, a.id).get(3, 0).text, '#REF!')
})

test('cross-sheet references, renaming, and copying formulas', () => {
  const { d, id } = book({ A1: '7' })
  const other = addSheet(d, { name: 'Totals', rows: 10, cols: 5 })
  const ctx = { sheetId: other, sheets: sheetList(d) }
  setCell(d, other, 0, 0, '=\'Sheet 1\'!A1*3', ctx)
  assert.equal(readSheet(d, other).get(0, 0).text, '21')
  renameSheet(d, id, 'Inputs')
  assert.equal(readSheet(d, other).get(0, 0).input, '=Inputs!A1*3', 'the reference follows the rename')
  assert.equal(shiftFormula('=A1+$B$2+C$3', 2, 1), '=B3+$B$2+D$3')
  const stored = toStored('=SUM(A1:B2)', { sheetId: id, sheets: sheetList(d) })
  assert.match(stored, /^=SUM\(\{[a-z0-9]+:[a-z0-9]+\}:\{[a-z0-9]+:[a-z0-9]+\}\)$/)
  assert.equal(toDisplay(stored, { sheetId: id, sheets: sheetList(d) }), '=SUM(A1:B2)')
})

test('the same cell edited on both sides while apart is a conflict the owner decides', () => {
  const { d, id } = book({ A1: 'base', B1: 'untouched' })
  const base = Y.encodeStateAsUpdate(d)
  const mine = docFrom(base)
  const theirs = docFrom(base)
  setCell(mine, id, 0, 0, 'mine')
  setCell(theirs, id, 0, 0, 'theirs')
  setCell(theirs, id, 0, 1, 'edited only there')
  const found = findConflicts({ base: docFrom(base), mine, theirs, units: sheetsApp.units })
  assert.equal(found.length, 1)
  assert.equal(found[0].mine.text, 'mine')
  const rec = { kind: 'cell', unit: found[0].key, versions: [found[0].mine, found[0].theirs].map((u) => ({ exists: true, text: u.text, snapshot: sheetsApp.snapshotUnit(u) })) }
  sheetsApp.resolve(mine, rec, 'v1')
  assert.equal(cellAt(mine, id, 0, 0).v, 'theirs')
})

test('xlsx and csv round trips keep values, formulas, styles and sheets', async () => {
  const { d, id } = book({ A1: 'Item', B1: 'Cost', A2: 'Paint', B2: '12.5', A3: 'Brushes', B3: '7.25', A4: 'Total', B4: '=SUM(B2:B3)' })
  styleRange(d, id, { r0: 0, c0: 0, r1: 0, c1: 1 }, { b: true, bg: '#fff3a3' })
  styleRange(d, id, { r0: 1, c0: 1, r1: 3, c1: 1 }, { nf: 'currency' })
  addSheet(d, { name: 'Notes', rows: 5, cols: 3 })
  const bytes = await exportXlsx(d)
  const back = new Y.Doc()
  await openXlsx(back, bytes)
  const sheets = sheetList(back)
  assert.deepEqual(sheets.map((s) => s.name), ['Sheet 1', 'Notes'])
  const s = readSheet(back, sheets[0].id)
  assert.equal(s.get(3, 1).input, '=SUM(B2:B3)')
  assert.equal(s.get(3, 1).value, 19.75)
  assert.match(s.get(3, 1).text, /19\.75/)
  assert.equal(s.get(0, 0).style.b, true)
  assert.equal(s.get(0, 0).style.bg, '#fff3a3')
  assert.equal(s.get(1, 1).style.nf, 'currency')

  const csv = exportCsv(d)
  assert.equal(csv.split('\r\n')[3], 'Total,$19.75')
  assert.deepEqual(parseCsv('a,"b ""q"", c",d\r\n1,2,3\n'), [['a', 'b "q", c', 'd'], ['1', '2', '3']])
  const fromCsv = new Y.Doc()
  importCsv(fromCsv, 'Name,Score\nAda,=1+1\nGrace,98\n')
  const t = readSheet(fromCsv, sheetList(fromCsv)[0].id)
  assert.equal(t.get(1, 1).text, '=1+1', 'formulas in a CSV stay text')
  assert.equal(t.get(2, 1).value, 98)
})

// ---- data tools -----------------------------------------------------------------

test('sorting moves rows with their formulas and keeps references outside right', async () => {
  const { sortRange } = await import('@commonplace/sheets/model')
  const { d, id, text } = book({ A1: 'Name', B1: 'Score', A2: 'Cy', B2: '7', A3: 'Al', B3: '12', A4: 'Bo', B4: '3', C2: '=B2*2', C3: '=B3*2', C4: '=B4*2', B6: '=SUM(B2:B4)' })
  assert.equal(sortRange(d, id, { r0: 1, c0: 0, r1: 3, c1: 2 }, 1, { descending: true }), true)
  assert.deepEqual(['A2', 'A3', 'A4'].map(text), ['Al', 'Cy', 'Bo'])
  assert.deepEqual(['C2', 'C3', 'C4'].map(text), ['24', '14', '6'])
  assert.equal(readSheet(d, id).get(1, 2).input, '=B2*2')
  assert.equal(text('B6'), '22')
  sortRange(d, id, { r0: 1, c0: 0, r1: 3, c1: 2 }, 0)
  assert.deepEqual(['A2', 'A3', 'A4'].map(text), ['Al', 'Bo', 'Cy'])
})

test('conditional formats, color scales and allowed values', async () => {
  const { addRule, storeRange } = await import('@commonplace/sheets/rules')
  const { d, id } = book({ A1: '5', A2: '50', A3: '500', B1: 'Yes', B2: 'Maybe', C1: 'TRUE', C2: 'x', D1: '15' })
  const s0 = sheetList(d)[0]
  addRule(d, { sheet: id, kind: 'format', range: storeRange(s0, { r0: 0, c0: 0, r1: 2, c1: 0 }), when: 'gt', a: '10', style: { bg: '#f8d7e3' } })
  addRule(d, { sheet: id, kind: 'format', range: storeRange(s0, { r0: 0, c0: 0, r1: 2, c1: 0 }), when: 'scale', from: '#ffffff', to: '#000000' })
  addRule(d, { sheet: id, kind: 'check', range: storeRange(s0, { r0: 0, c0: 1, r1: 19, c1: 1 }), check: 'list', options: ['Yes', 'No', 'yes'] })
  addRule(d, { sheet: id, kind: 'check', range: storeRange(s0, { r0: 0, c0: 2, r1: 19, c1: 2 }), check: 'checkbox' })
  addRule(d, { sheet: id, kind: 'check', range: storeRange(s0, { r0: 0, c0: 3, r1: 19, c1: 3 }), check: 'number', min: '1', max: '10' })
  const s = readSheet(d, id)
  assert.equal(s.get(0, 0).look.bg, '#ffffff') // the scale, added later, wins
  assert.equal(s.get(2, 0).look.bg, '#000000')
  assert.equal(s.get(0, 0).style, null) // the cell's own style is untouched
  assert.equal(s.get(0, 1).invalid, false)
  assert.equal(s.get(1, 1).invalid, true)
  assert.deepEqual(s.get(0, 1).check.options, ['Yes', 'No'])
  assert.equal(s.get(0, 2).invalid, false)
  assert.equal(s.get(1, 2).invalid, true)
  assert.equal(s.get(0, 3).invalid, true)
  assert.equal(s.checkAt(5, 1).rule.check, 'list')
  // A range follows its cells when rows are inserted above it.
  insertRows(d, id, 0, 2)
  assert.equal(readSheet(d, id).get(4, 0).look.bg, '#000000')
})

test('rules and charts added at the same time on two computers both survive', async () => {
  const { addRule, storeRange, rulesFor } = await import('@commonplace/sheets/rules')
  const { addChart, chartsOn } = await import('@commonplace/sheets/charts')
  const { d: a, id } = book({ A1: '1' })
  const b = new Y.Doc()
  sync(a, b)
  const s = sheetList(a)[0]
  addRule(a, { sheet: id, kind: 'format', range: storeRange(s, { r0: 0, c0: 0, r1: 0, c1: 0 }), when: 'notEmpty', style: { b: true } })
  addRule(b, { sheet: id, kind: 'check', range: storeRange(s, { r0: 0, c0: 1, r1: 0, c1: 1 }), check: 'checkbox' })
  addChart(a, id, { r0: 0, c0: 0, r1: 0, c1: 0 })
  addChart(b, id, { r0: 0, c0: 0, r1: 0, c1: 0 })
  sync(a, b)
  assert.equal(rulesFor(a, id).length, 2)
  assert.equal(chartsOn(b, id).length, 2)
})

test('freezing, the IFS functions and sheet names on both ends of a range', async () => {
  const { setFreeze, freezeOf } = await import('@commonplace/sheets/model')
  const { d, id, text } = book({ A1: 'a', A2: 'b', A3: 'a', B1: '2', B2: '3', B3: '4', C1: '=SUMIFS(B1:B3,A1:A3,"a")', C2: '=COUNTIFS(A1:A3,"a",B1:B3,">3")', C3: '=MAXIFS(B1:B3,A1:A3,"a")', C4: '=MINIFS(B1:B3,A1:A3,"a")' })
  assert.deepEqual(['C1', 'C2', 'C3', 'C4'].map(text), ['6', '1', '4', '2'])
  setFreeze(d, id, { rows: 1 })
  setFreeze(d, id, { cols: 2 })
  assert.deepEqual(freezeOf(d, id), { rows: 1, cols: 2 })
  const other = addSheet(d, { name: 'Other sheet' })
  setCell(d, other, 0, 0, "=SUM('Sheet 1'!B1:B3)")
  assert.equal(readSheet(d, other).get(0, 0).text, '9')
  assert.equal(readSheet(d, other).get(0, 0).input, "=SUM('Sheet 1'!B1:B3)")
})

test('summaries are formulas that keep up, and update their groups', async () => {
  const { summarize, writeSummary } = await import('@commonplace/sheets/summary')
  const { d, id } = book({ A1: 'Team', B1: 'Hours', A2: 'Red', B2: '4', A3: 'Blue', B3: '6', A4: 'Red', B4: '5' })
  const sid = summarize(d, id, { r0: 0, c0: 0, r1: 9, c1: 1 }, { rows: [{ col: 0 }], values: [{ col: 1, fn: 'sum' }] })
  const rows = () => { const s = readSheet(d, sid); return [0, 1, 2, 3].map((r) => [s.get(r, 0)?.text, s.get(r, 1)?.text]) }
  assert.deepEqual(rows(), [['Team', 'Sum of Hours'], ['Blue', '6'], ['Red', '9'], ['Total', '15']])
  setCell(d, id, 1, 1, '10')
  assert.deepEqual(rows()[2], ['Red', '15'])
  setCell(d, id, 4, 0, 'Green')
  setCell(d, id, 4, 1, '1')
  assert.equal(writeSummary(d, sid), true)
  assert.deepEqual(rows(), [['Team', 'Sum of Hours'], ['Blue', '6'], ['Green', '1'], ['Red', '15']])
})

test('pivot tables: groups in groups, across, dates, shares and a filter', async () => {
  const { deleteCols } = await import('@commonplace/sheets/model')
  const { typeCell } = await import('@commonplace/sheets/typed')
  const { summarize, changeSummary, writeSummary, describeSummary } = await import('@commonplace/sheets/summary')
  const cells = { A1: 'Region', B1: 'Shop', C1: 'Date', D1: 'Sales', E1: 'Kind' }
  const rows = [
    ['North', 'Ayr', '2026-01-05', 10, 'Tea'], ['North', 'Ayr', '2026-02-07', 20, 'Tea'], ['North', '*Bute', '2026-02-09', 5, 'Jam'],
    ['South', 'Deal', '2026-01-20', 40, 'Tea'], ['South', 'Deal', '2027-01-02', 25, 'Jam'], ['South', '', '2026-01-20', 1000, 'Jam']
  ]
  rows.forEach((r, i) => r.forEach((x, c) => { if (x !== '') cells[`${'ABCDE'[c]}${i + 2}`] = String(x) }))
  const { d, id } = book(cells)
  rows.forEach((r, i) => typeCell(d, id, i + 1, 2, r[2]))
  const sel = { r0: 0, c0: 0, r1: 6, c1: 4 }
  const grid = (sid, h, w) => { const s = readSheet(d, sid); return Array.from({ length: h }, (_, r) => Array.from({ length: w }, (_, c) => s.get(r, c)?.text ?? '')) }

  const nested = summarize(d, id, sel, { rows: [{ col: 0 }, { col: 1 }], values: [{ col: 3, fn: 'sum' }, { col: 3, fn: 'share' }, { col: 3, fn: 'count' }] })
  assert.deepEqual(grid(nested, 7, 5), [
    ['Region', 'Shop', 'Sum of Sales', 'Share of Sales', 'Count'],
    ['North', '*Bute', '5', '5.0%', '1'],
    ['North', 'Ayr', '30', '30.0%', '2'],
    ['North total', '', '35', '35.0%', '3'],
    ['South', 'Deal', '65', '65.0%', '2'],
    ['South total', '', '65', '65.0%', '2'],
    ['Total', '', '100', '100.0%', '5']
  ])
  setCell(d, id, 1, 3, '110')
  assert.equal(grid(nested, 7, 5)[6][2], '200', 'it keeps up')
  setCell(d, id, 1, 3, '10')

  // Months down, regions across, two values.
  assert.ok(changeSummary(d, nested, { rows: [{ col: 2, by: 'month' }], across: { col: 0 }, values: [{ col: 3, fn: 'sum' }, { col: 3, fn: 'max' }] }))
  assert.deepEqual(grid(nested, 6, 7), [
    ['', 'North', 'North', 'South', 'South', 'Total', 'Total'],
    ['Date', 'Sum of Sales', 'Maximum of Sales', 'Sum of Sales', 'Maximum of Sales', 'Sum of Sales', 'Maximum of Sales'],
    ['Jan 2026', '10', '10', '1040', '1000', '1050', '1000'],
    ['Feb 2026', '25', '20', '0', '', '25', '20'],
    ['Jan 2027', '0', '', '25', '25', '25', '25'],
    ['Total', '35', '20', '1065', '1000', '1100', '1000']
  ])
  assert.ok(changeSummary(d, nested, { rows: [{ col: 2, by: 'year' }], values: [{ col: 3, fn: 'average' }], only: { col: 4, text: 'tea' } }))
  assert.deepEqual(grid(nested, 3, 2), [['Date', 'Average of Sales'], ['2026', '23.3333333333'], ['Total', '23.3333333333']])
  assert.ok(Math.abs(readSheet(d, nested).get(1, 1).value - 70 / 3) < 1e-9)
  assert.match(describeSummary(d, nested), /^By Date, only where Kind is tea, from Sheet 1 A1:E7$/)
  // Dates as words, as in a .csv.
  setCell(d, id, 1, 2, '2026-01-05')
  changeSummary(d, nested, { rows: [{ col: 2, by: 'month' }], values: [{ col: 3, fn: 'sum' }], only: { col: 0, text: 'North' } })
  assert.deepEqual(grid(nested, 4, 2).slice(1), [['Feb 2026', '25'], ['2026-01', '10'], ['Total', '35']])
  deleteCols(d, id, 3)
  assert.equal(writeSummary(d, nested), false)
})

test('a date typed is a date, and is shown and edited as typed', async () => {
  const { typeCell, toType, dateOf } = await import('@commonplace/sheets/typed')
  const { d, id } = book({})
  for (const text of ['2026-01-05', '1/5/2026', '01/05/2026', '5 Jan 2026', 'January 5, 2026']) {
    typeCell(d, id, 0, 0, text)
    styleRange(d, id, { r0: 0, c0: 0, r1: 0, c1: 0 }, {})
    const cell = readSheet(d, id).get(0, 0)
    assert.deepEqual([cell.value, toType(cell)], [46027, text === '2026-01-05' ? text : toType(cell)], text)
    assert.equal(dateOf(toType(cell)).n, 46027)
  }
  typeCell(d, id, 0, 1, 'May 3, 2026')
  assert.equal(toType(readSheet(d, id).get(0, 1)), 'May 3, 2026')
  assert.equal(dateOf('5/1/2026', { dayFirst: true }).n, 46027)
  for (const text of ['1/5', 'MAR2', '2026-02-30', '13/13/2026', 'Marsh 3, 2026', '2026']) assert.equal(dateOf(text), null, text)
})

test('goal seek finds the number, or says why not', async () => {
  const { seek } = await import('@commonplace/sheets/goal')
  const { d, id } = book({ A1: '200000', A2: '0.05', A3: '360', A4: '=PMT(A2/12,A3,-A1)', B1: '3', B2: '=B1^2+1', B3: '=ROUND(B1,0)', B4: '=A1*2' })
  const at = (r, c) => ({ sheet: id, r, c })
  const loan = seek(d, at(3, 0), at(0, 0), 1500)
  setCell(d, id, 0, 0, String(loan.value))
  assert.ok(Math.abs(readSheet(d, id).get(3, 0).value - 1500) < 1e-6)
  assert.ok(Math.abs(seek(d, at(1, 1), at(0, 1), 26).value - 5) < 1e-6)
  assert.throws(() => seek(d, at(1, 1), at(0, 1), 0), /No input value reaches this target\./)
  assert.throws(() => seek(d, at(3, 1), at(0, 1), 5), /doesn’t affect/)
  assert.throws(() => seek(d, at(2, 1), at(0, 1), 5.5), /The result skips the target without reaching/)
})

test('chart data reads headings and labels, and draws as SVG', async () => {
  const { addChart, chartsOn, chartData, chartSvg } = await import('@commonplace/sheets/charts')
  const { d, id } = book({ A1: 'Month', B1: 'Sales', C1: 'Costs', A2: 'Jan', B2: '10', C2: '4', A3: 'Feb', B3: '12', C3: '5' })
  addChart(d, id, { r0: 0, c0: 0, r1: 2, c1: 2 }, { title: 'Q1 <draft>' })
  const data = chartData(d, chartsOn(d, id)[0])
  assert.deepEqual(data.labels, ['Jan', 'Feb'])
  assert.deepEqual(data.series.map((s) => [s.name, s.values]), [['Sales', [10, 12]], ['Costs', [4, 5]]])
  for (const type of ['column', 'bar', 'line', 'pie']) {
    const svg = chartSvg(data, { type, title: 'Q1 <draft>' })
    assert.match(svg, /^<svg/)
    assert.ok(svg.includes('Q1 &lt;draft&gt;'))
  }
  assert.match(chartSvg({ labels: [], series: [] }), /Select cells/)
})

test('frozen panes, dropdowns, checkboxes and formats travel through .xlsx', async () => {
  const { setFreeze } = await import('@commonplace/sheets/model')
  const { addRule, storeRange, rulesFor } = await import('@commonplace/sheets/rules')
  const { d, id } = book({ A1: 'Done', B1: 'Who' })
  const s = sheetList(d)[0]
  setFreeze(d, id, { rows: 1 })
  addRule(d, { sheet: id, kind: 'check', range: storeRange(s, { r0: 1, c0: 0, r1: 9, c1: 0 }), check: 'checkbox' })
  addRule(d, { sheet: id, kind: 'check', range: storeRange(s, { r0: 1, c0: 1, r1: 9, c1: 1 }), check: 'list', options: ['Ana', 'Ben'] })
  addRule(d, { sheet: id, kind: 'format', range: storeRange(s, { r0: 1, c0: 2, r1: 9, c1: 2 }), when: 'gt', a: '3', style: { bg: '#d4efd9' } })
  const back = new Y.Doc()
  await openXlsx(back, await exportXlsx(d))
  const t = sheetList(back)[0]
  assert.deepEqual(readSheet(back, t.id).freeze, { rows: 1, cols: 0 })
  assert.deepEqual(rulesFor(back, t.id).map((r) => r.check || r.when).sort(), ['checkbox', 'gt', 'list'])
  assert.deepEqual(readSheet(back, t.id).checkAt(5, 1).rule.options, ['Ana', 'Ben'])
})

test('formulas: tables, whole columns, lists and what a filter hides', async () => {
  const { TABLES, evaluatorFor } = await import('@commonplace/sheets/model')
  const { storeRange } = await import('@commonplace/sheets/rules')
  const { d, id } = book({ A1: 'Item', B1: 'Cost', A2: 'Seeds', B2: '2', A3: 'Soil', B3: '5', A4: 'Pots', B4: '9', D1: '=SUM(Costs[Cost])', D2: '=SUBTOTAL(9,B:B)', D3: '=SUMPRODUCT((B2:B4>3)*B2:B4)', D4: '=SUM(LARGE(B2:B4,{1,2}))', D5: '=SUM(A2,B2)', D6: '=XLOOKUP("soil",A:A,B:B)', D7: '=SUM(B2:INDEX(B:B,3))', D8: '=D2+SUBTOTAL(9,B2:B4,D2)' })
  const s = sheetList(d)[0]
  d.getMap(TABLES).set('COSTS', { sheet: id, range: storeRange(s, { r0: 0, c0: 0, r1: 3, c1: 1 }), headed: true, totals: false })
  const at = (r) => { const v = evaluatorFor(d)(id, r, 3); return v?.code ?? v }
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(at), [16, 16, 14, 14, 2, 5, 7, 32])
  d.getMap('sheetData').get(id).set('hidden', { [s.rows[2]]: 1 })
  assert.equal(at(1), 11)
})

test('an Excel workbook is changed in place, and keeps what isn’t known here', async () => {
  const { saveXlsx } = await import('@commonplace/sheets/xlsx')
  const { insertRows, deleteCols, renameSheet } = await import('@commonplace/sheets/model')
  const JSZip = (await import('jszip')).default
  const { d } = book({ A1: 'Item', B1: 'Cost', C1: 'Note', A2: 'Seeds', B2: '2', A3: 'Soil', B3: '5', B4: '=SUM(B2:B3)' })
  const zip = await JSZip.loadAsync(await exportXlsx(d))
  // Things commonSheets has no idea about, among them a macro and a look of its own.
  zip.file('xl/vbaProject.bin', Buffer.from([1, 2, 3]))
  const path = 'xl/worksheets/' + Object.keys(zip.files).find((n) => /worksheets\/sheet\d/.test(n)).split('/').pop()
  zip.file(path, (await zip.file(path).async('string')).replace('</sheetData>', '</sheetData><mergeCells count="1"><mergeCell ref="A3:B3"/></mergeCells><pageMargins left="1" right="1" top="1" bottom="1" header="0" footer="0"/>').replace('<c r="B3">', '<c r="B3" mystery="yes">'))
  const bytes = await zip.generateAsync({ type: 'nodebuffer' })
  const base = new Y.Doc()
  await openXlsx(base, bytes)
  const now = new Y.Doc()
  Y.applyUpdate(now, Y.encodeStateAsUpdate(base))
  const id = sheetList(now)[0].id
  insertRows(now, id, 1, 2)
  setCell(now, id, 1, 0, 'Hose')
  setCell(now, id, 1, 1, '=CONCAT("4","0")')
  deleteCols(now, id, 2, 1)
  renameSheet(now, id, 'Plan')
  const out = await JSZip.loadAsync(await saveXlsx(bytes, base, now))
  const xml = await out.file(path).async('string')
  assert.match(xml, /<c r="B5" mystery="yes"><v>5<\/v><\/c>/)
  assert.match(xml, /<mergeCell ref="A5:B5"\/>/)
  assert.match(xml, /<f>SUM\(B4:B5\)<\/f><v>7<\/v>/)
  assert.match(xml, /<f>_xlfn\.CONCAT\(&quot;4&quot;,&quot;0&quot;\)<\/f>/)
  assert.ok(xml.includes('<pageMargins left="1"'))
  assert.deepEqual([...await out.file('xl/vbaProject.bin').async('uint8array')], [1, 2, 3])
  const back = new Y.Doc()
  await openXlsx(back, await out.generateAsync({ type: 'nodebuffer' }))
  assert.equal(sheetList(back)[0].name, 'Plan')
  assert.equal(readSheet(back, sheetList(back)[0].id).get(5, 1).text, '7')
})

test('long sheets: every row comes through Excel and OpenDocument, or it says why not', { timeout: 240000 }, async () => {
  const { importCsv, exportCsv, MAX_CELLS } = await import('@commonplace/sheets/convert')
  const { exportXlsx, openXlsx } = await import('@commonplace/sheets/xlsx')
  const { exportOds, openOds } = await import('@commonplace/sheets/ods')
  const n = 130000 // (past where rows used to be left out without a word)
  const csv = Array.from({ length: n }, (_, i) => `row ${i},${i * 3}`).join('\r\n') + '\r\n'
  const ydoc = new Y.Doc()
  importCsv(ydoc, csv)
  for (const [out, open] of [[exportXlsx, openXlsx], [exportOds, openOds]]) {
    const back = new Y.Doc()
    await open(back, await out(ydoc))
    const said = exportCsv(back)
    assert.equal(said.length, csv.length)
    assert.ok(said === csv)
  }
  assert.throws(() => importCsv(new Y.Doc(), 'a,b\n'.repeat(MAX_CELLS / 2 + 1)), /filled cells, which is over the spreadsheet/)
})

const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAFCAYAAAB8ZH1oAAAAEklEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC'

test('merged cells: made, grown by a row in the middle, shrunk, and one of two that overlap', async () => {
  const { mergeCells, mergesOn, unmergeCells, grown, MERGES } = await import('@commonplace/sheets/merges')
  const { insertRows, deleteRows, deleteCols, sortRange } = await import('@commonplace/sheets/model')
  const { d, id } = book({ A1: 'Totals', A3: '3', A4: '1' })
  const s = () => sheetList(d).find((x) => x.id === id)
  const at = () => mergesOn(d, s()).map(({ r0, c0, r1, c1 }) => [r0, c0, r1, c1])
  mergeCells(d, s(), { r0: 0, c0: 0, r1: 1, c1: 2 })
  insertRows(d, id, 1, 1)
  assert.deepEqual(at(), [[0, 0, 2, 2]])
  deleteRows(d, id, 0, 2) // (its first cell among them)
  assert.deepEqual(at(), [[0, 0, 0, 2]])
  deleteCols(d, id, 1, 2)
  assert.deepEqual(at(), [])
  mergeCells(d, s(), { r0: 5, c0: 0, r1: 6, c1: 1 })
  assert.deepEqual(grown({ r0: 6, c0: 1, r1: 8, c1: 1 }, mergesOn(d, s())), { r0: 5, c0: 0, r1: 8, c1: 1 })
  assert.equal(sortRange(d, id, { r0: 1, c0: 0, r1: 5, c1: 0 }, 0), null)
  // Two people at once.
  const other = new Y.Doc()
  Y.applyUpdate(other, Y.encodeStateAsUpdate(d))
  mergeCells(d, s(), { r0: 9, c0: 0, r1: 10, c1: 1 })
  mergeCells(other, sheetList(other)[0], { r0: 10, c0: 1, r1: 12, c1: 3 })
  Y.applyUpdate(other, Y.encodeStateAsUpdate(d)); Y.applyUpdate(d, Y.encodeStateAsUpdate(other))
  assert.equal(at().length, 2)
  assert.deepEqual(mergesOn(other, sheetList(other)[0]), mergesOn(d, s()))
  assert.equal(unmergeCells(d, s(), { r0: 0, c0: 0, r1: 99, c1: 9 }), 2)
  d.getMap(MERGES).set('bad', { sheet: id, range: { rows: null } })
  assert.deepEqual(at(), [])
})

test('merged cells and pictures go to Excel and OpenDocument files and back, and change in place', async () => {
  const { mergeCells, unmergeCells, mergesOn, addPicture, updatePicture, picturesOn, deletePicture } = await import('@commonplace/sheets/merges')
  const { saveXlsx } = await import('@commonplace/sheets/xlsx')
  const { exportOds, openOds, saveOds } = await import('@commonplace/sheets/ods')
  const { insertRows } = await import('@commonplace/sheets/model')
  for (const [write, open, save] of [[exportXlsx, openXlsx, saveXlsx], [exportOds, openOds, saveOds]]) {
    const { d } = book({ A1: 'Totals', A3: '3', B5: '=A3*2' })
    const first = sheetList(d)[0]
    mergeCells(d, first, { r0: 0, c0: 0, r1: 0, c1: 3 })
    mergeCells(d, first, { r0: 4, c0: 4, r1: 7, c1: 5 })
    addPicture(d, first, { r: 9, c: 2, w: 120, h: 60, src: DOT, alt: 'A dot & more' })
    const bytes = await write(d)
    const base = new Y.Doc()
    await open(base, bytes)
    const sheet = (doc) => sheetList(doc)[0]
    const merges = (doc) => mergesOn(doc, sheet(doc)).map(({ r0, c0, r1, c1 }) => [r0, c0, r1, c1].join()).sort()
    const pictures = (doc) => picturesOn(doc, sheet(doc).id).map((p) => [sheet(doc).rows.indexOf(p.at.row), sheet(doc).cols.indexOf(p.at.col), p.w, p.h, p.alt, p.src === DOT].join())
    assert.deepEqual(merges(base), ['0,0,0,3', '4,4,7,5'], write.name)
    assert.deepEqual(pictures(base), ['9,2,120,60,A dot & more,true'], write.name)
    // Nothing changed: the same file.
    const now = new Y.Doc()
    Y.applyUpdate(now, Y.encodeStateAsUpdate(base))
    // A row put in, one taken apart, one more, and the picture moved.
    insertRows(now, sheet(now).id, 5, 2)
    unmergeCells(now, sheet(now), { r0: 0, c0: 0, r1: 0, c1: 0 })
    mergeCells(now, sheet(now), { r0: 1, c0: 0, r1: 1, c1: 1 })
    const [p] = picturesOn(now, sheet(now).id)
    updatePicture(now, p.id, { at: { row: sheet(now).rows[2], col: sheet(now).cols[0] }, w: 200 })
    addPicture(now, sheet(now), { r: 0, c: 6, w: 50, h: 25, src: DOT })
    const again = new Y.Doc()
    const out = await save(bytes, base, now)
    await open(again, out)
    assert.deepEqual(merges(again), ['1,0,1,1', '4,4,9,5'], write.name)
    assert.deepEqual(pictures(again).sort(), ['0,6,50,25,,true', '2,0,200,60,A dot & more,true'], write.name)
    assert.equal(readSheet(again, sheet(again).id).get(4, 1).value, 6)
    // And gone.
    const last = new Y.Doc()
    Y.applyUpdate(last, Y.encodeStateAsUpdate(again))
    for (const x of picturesOn(last, sheet(last).id)) deletePicture(last, x.id)
    unmergeCells(last, sheet(last), { r0: 0, c0: 0, r1: 50, c1: 20 })
    const none = new Y.Doc()
    await open(none, await save(out, again, last))
    assert.deepEqual([merges(none), pictures(none)], [[], []], write.name)
  }
})
