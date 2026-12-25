// Dashboards: what a tile asks of some rows, where rows come from, and where
// tiles go.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { answer, gatherRows, joinRows, list, run, runSlowly, stepOf, stepOn, suggest, trend } from '@commonplace/dashboard/query'
import { ofWords, rowsOf, PARTS } from '@commonplace/dashboard/rows'
import { roomFor, settle, stacked, COLUMNS } from '@commonplace/dashboard/grid'
import { addTile, copyTile, deleteTile, keepShown, readShown, readTiles, updateTile, words } from '@commonplace/dashboard/model'
import { initSheets, setCell, sheetList, styleRange } from '@commonplace/sheets/model'
import { addTable, readFields, addRecord } from '@commonplace/tables/model'
import { initTasks, addCard, readLists, updateCard } from '@commonplace/tasks/model'

const SALES = ofWords([
  ['Day', 'Shop', 'Sold', 'Paid', 'Online'],
  ['2026-10-03', 'Quay', '3', '30.50', 'no'],
  ['2026-10-19', 'quay', '1', '10', 'yes'],
  ['2026-12-01', 'Market', '5', '1,055', 'no'],
  ['2026-12-24', '', '2', '20', 'yes'],
  ['2026-12-25', 'Market', '', '7', 'no']
])
const now = new Date(2026, 11, 25, 12)
const [DAY, SHOP, SOLD, PAID, ONLINE] = SALES.cols.map((c) => c.id)

test('a data file’s columns are read for what they are', () => {
  assert.deepEqual(SALES.cols.map((c) => [c.name, c.kind]), [['Day', 'date'], ['Shop', 'text'], ['Sold', 'number'], ['Paid', 'number'], ['Online', 'yes']])
  assert.equal(SALES.rows[2][3], 1055)
  assert.equal(SALES.rows[4][2], null)
  assert.equal(ofWords([['Code'], ['007'], ['x']]).cols[0].kind, 'text')
})

test('grouped by a column, by month, split, and only some rows', () => {
  const byShop = run(SALES, { by: SHOP, values: [{ col: SOLD, how: 'sum' }] })
  assert.deepEqual(byShop.labels, ['Market', 'Quay', 'No shop'], 'one shop however it’s written, and no name last')
  assert.deepEqual(byShop.series[0].values, [5, 4, 2])
  assert.deepEqual(byShop.total, [11])

  const byMonth = run(SALES, { by: DAY, step: 'month', values: [{ col: PAID, how: 'sum' }] })
  assert.deepEqual(byMonth.keys, ['2026-10-01', '2026-11-01', '2026-12-01'], 'months nothing happened in too')
  assert.deepEqual(byMonth.series[0].values, [40.5, null, 1082])

  const split = run(SALES, { by: DAY, step: 'year', split: ONLINE, values: [{ how: 'count' }] })
  assert.deepEqual(split.series.map((s) => [s.name, s.values]), [['No', [3]], ['Yes', [2]]])

  const several = run(SALES, { by: SHOP, sort: 'most', values: [{ col: SOLD, how: 'count' }, { col: PAID, how: 'average' }, { col: PAID, how: 'max' }, { col: SHOP, how: 'different' }] })
  assert.deepEqual(several.series.map((s) => s.values[several.labels.indexOf('Market')]), [1, 531, 1055, 1])

  const some = run(SALES, { by: SHOP, where: [{ col: PAID, op: 'more', value: '15' }, { col: SHOP, op: 'full' }] })
  assert.deepEqual([some.labels, some.series[0].values], [['Market', 'Quay'], [1, 1]])
  assert.deepEqual(run(SALES, { by: SHOP }, { filters: [{ name: ' shop', op: 'in', value: ['Market'] }, { name: 'Nothing here', op: 'is', value: 'x' }] }).labels, ['Market'], 'a filter counts where there’s a column called that')
  assert.equal(run(SALES, { where: [{ col: DAY, op: 'last', value: 2 }] }, { now }).total[0], 2)
  assert.equal(run(SALES, { where: [{ col: DAY, op: 'this', value: 'month' }] }, { now }).total[0], 3)
  assert.equal(run(SALES, { where: [{ col: DAY, op: 'between', value: ['2026-10-10', ''] }] }, { now }).total[0], 4)
  assert.equal(run(SALES, { where: [{ col: SHOP, op: 'has', value: '' }] }).total[0], 5, 'one not finished lets all through')
})

test('more than fits goes together', () => {
  const rows = ofWords([['What', 'N'], ...Array.from({ length: 30 }, (_, i) => [`t${i}`, String(i)])])
  const [what, n] = rows.cols.map((c) => c.id)
  const top = run(rows, { by: what, sort: 'most', most: 4, values: [{ col: n, how: 'sum' }] })
  assert.deepEqual(top.labels, ['t29', 't28', 't27', 'Everything else'])
  assert.deepEqual(top.series[0].values, [29, 28, 27, (29 * 30) / 2 - 84])
  const many = run(rows, { by: n, split: what })
  assert.equal(many.series.length, 6)
  assert.equal(many.series.at(-1).name, 'Everything else')
})

test('steps of time', () => {
  assert.equal(stepOf('2026-12-27T10:00', 'week'), '2026-12-21', 'weeks start on Monday')
  assert.equal(stepOf('2026-12-27', 'quarter'), '2026-10-01')
  assert.equal(stepOn('2026-12-01', 'month'), '2027-01-01')
  assert.equal(stepOn('2026-01-01', 'year', -1), '2025-01-01')
  assert.equal(stepOf('soon', 'month'), null)
  const t = trend(SALES, { values: [{ col: PAID, how: 'sum' }], against: { col: DAY, step: 'month' } }, { now, steps: 3 })
  assert.deepEqual(t, { now: 1082, before: 0, line: [40.5, 0, 1082], step: 'month' })
  assert.equal(trend(SALES, { against: { col: SHOP, step: 'month' } }, { now }), null)
})

test('gathered in pieces, it’s what it is gathered whole', async () => {
  let seed = 7
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
  const words = [['A', 'B', 'C', 'D'], ...Array.from({ length: 3000 }, () => [['x', 'y', 'Z', 'z', ''][rnd(5)], `2026-${String(1 + rnd(12)).padStart(2, '0')}-10`, rnd(6) ? String(rnd(1000) - 300) : '', ['yes', 'no'][rnd(2)]])]
  const table = ofWords(words)
  const [a, b, c, d] = table.cols.map((x) => x.id)
  for (const ask of [
    { by: a, values: [{ col: c, how: 'sum' }, { col: c, how: 'min' }, { col: c, how: 'average' }] },
    { by: b, step: 'quarter', split: a, values: [{ col: c, how: 'different' }] },
    { by: d, sort: 'most', values: [{ col: c, how: 'max' }], where: [{ col: a, op: 'isnt', value: 'x' }] }
  ]) {
    const whole = run(table, ask)
    for (const cut of [0, 1, 1234, 3000]) {
      const test = () => true
      const some = { ...ask, where: [] }
      const halves = answer(table, some, joinRows(gatherRows(table, some, { to: cut, test }), gatherRows(table, some, { from: cut, test })))
      assert.deepEqual(halves, run(table, some))
    }
    assert.deepEqual(await runSlowly(table, ask, { rest: async () => {}, piece: 700 }), whole)
  }
})

test('a plain list, sorted, and no longer than it’s asked for', () => {
  const l = list(SALES, { cols: [SHOP, PAID], sortBy: PAID, sort: 'most' }, { most: 2 })
  assert.deepEqual(l.cols.map((c) => c.name), ['Shop', 'Paid'])
  assert.deepEqual(l.rows, [['Market', 1055], ['Quay', 30.5]])
  assert.equal(l.more, 3)
})

test('rows of a spreadsheet, a table and a project', () => {
  const y = new Y.Doc()
  initSheets(y)
  const [{ id }] = sheetList(y)
  ;[['When', 'What', 'Cost'], ['46389', 'Rope', '12.5'], ['46421', 'Tar', '=C2*2'], ['', 'Total', '=SUM(C2:C3)']].forEach((r, i) => r.forEach((v, c) => { if (v) setCell(y, id, i, c, v) }))
  styleRange(y, id, { r0: 1, c0: 2, r1: 3, c1: 2 }, { nf: 'currency', dp: 2 })
  styleRange(y, id, { r0: 1, c0: 0, r1: 2, c1: 0 }, { fmt: 'mmm d, yyyy' })
  const s = rowsOf(y, PARTS.sheet(y)[0].part)
  assert.deepEqual(s.cols.map((c) => [c.name, c.kind]), [['When', 'date'], ['What', 'text'], ['Cost', 'number']])
  assert.equal(s.cols[2].style.nf, 'currency')
  assert.deepEqual(s.rows, [['2027-01-02', 'Rope', 12.5], ['2027-02-03', 'Tar', 25]], 'and not the total under them')
  assert.equal(rowsOf(y, { type: 'sheet', sheet: 'gone' }), null)

  const t = new Y.Doc()
  const table = addTable(t, { name: 'Boats', fields: [{ name: 'Name', type: 'text' }, { name: 'Length', type: 'number' }, { name: 'Out', type: 'check' }] })
  const f = readFields(t, table)
  addRecord(t, table, { [f[0].id]: 'Kestrel', [f[1].id]: 9, [f[2].id]: true })
  addRecord(t, table, { [f[0].id]: 'Wren', [f[1].id]: 6 })
  const r = rowsOf(t, { type: 'records', table })
  assert.deepEqual(r.cols.slice(0, 3).map((c) => c.kind), ['text', 'number', 'yes'])
  assert.deepEqual(r.rows.map((x) => x.slice(0, 2)), [['Kestrel', 9], ['Wren', 6]])

  const p = new Y.Doc()
  initTasks(p)
  const card = addCard(p, readLists(p)[0].id, 'Mend the net')
  updateCard(p, card, { assignee: 'u1', due: '2027-01-02', labels: ['nets', 'winter'] })
  const w = rowsOf(p, { type: 'tasks' }, { names: new Map([['u1', 'June']]) })
  assert.equal(run(w, { by: 'person' }).labels[0], 'June')
  assert.deepEqual(run(w, { by: 'labels' }).labels, ['nets', 'winter'], 'under each of its labels')
})

test('tiles never overlap, whatever two people do', () => {
  let seed = 3
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
  for (let k = 0; k < 300; k++) {
    const tiles = Array.from({ length: 1 + rnd(12) }, (_, i) => ({ id: `t${i}`, x: rnd(20) - 4, y: rnd(12), w: rnd(14), h: rnd(9) }))
    for (const { places, tall } of [settle(tiles, 't0'), stacked(tiles)]) {
      const all = [...places.values()]
      const taken = new Set()
      for (const p of all) {
        assert.ok(p.x >= 0 && p.x + p.w <= COLUMNS && p.y + p.h <= tall)
        for (let x = p.x; x < p.x + p.w; x++) for (let y = p.y; y < p.y + p.h; y++) { assert.ok(!taken.has(`${x},${y}`)); taken.add(`${x},${y}`) }
      }
    }
  }
})

test('a new tile goes in the first place it fits', () => {
  assert.deepEqual(roomFor([], 4, 4), { x: 0, y: 0 })
  assert.deepEqual(roomFor([{ id: 'a', x: 0, y: 0, w: 6, h: 6 }], 6, 6), { x: 6, y: 0 })
  assert.deepEqual(roomFor([{ id: 'a', x: 0, y: 0, w: 8, h: 6 }], 6, 6), { x: 0, y: 6 })
  assert.deepEqual(roomFor([{ id: 'a', x: 0, y: 0, w: 6, h: 6 }, { id: 'b', x: 6, y: 0, w: 6, h: 3 }], 6, 3), { x: 6, y: 3 })
})

test('a first question for a new tile', () => {
  assert.deepEqual(suggest('chart', SALES.cols), { values: [{ col: PAID, how: 'sum' }], by: DAY, step: 'month' })
  assert.deepEqual(suggest('number', ofWords([['A'], ['x']]).cols), { values: [{ how: 'count' }] })
})

test('two people change different things about one tile, and both count', () => {
  const a = new Y.Doc()
  const id = addTile(a, 'chart', { title: 'Sales' })
  const b = new Y.Doc()
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
  updateTile(a, id, { title: 'Sales by shop' })
  updateTile(b, id, { x: 6, w: 4 })
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b))
  const [t] = readTiles(a)
  assert.deepEqual([t.title, t.x, t.w], ['Sales by shop', 6, 4])
  const copy = copyTile(a, id)
  assert.equal(readTiles(a).length, 2)
  assert.equal(readTiles(a).find((x) => x.id === copy).title, 'Sales by shop')
  const came = run(SALES, { by: SHOP, values: [{ col: PAID, how: 'sum' }] })
  assert.ok(keepShown(a, id, 's1', { answer: came }))
  assert.ok(!keepShown(a, id, 's1', { answer: came }), 'the same: nothing written')
  assert.deepEqual(readShown(a, id).answer.series[0].values, came.series[0].values)
  assert.match(words(a), /Sales by shop\nShop\tPaid\nMarket\t1062/)
  deleteTile(a, id)
  assert.equal(readShown(a, id), null)
  assert.ok(!keepShown(a, id, 's2', { answer: came }), 'not for one that’s gone')
  a.getMap('dash.tiles').set('zz.kind', 'rocket')
  a.getMap('dash.tiles').set('yy.kind', 'chart')
  a.getMap('dash.tiles').set('yy.from', 'nonsense')
  assert.equal(readTiles(a).find((x) => x.id === 'yy').from, null, 'from somebody’s damaged file')
  assert.ok(!readTiles(a).some((x) => x.id === 'zz'))
  for (const bad of [7, { total: 'x' }, { total: [{}], labels: 5, series: [null, { values: 'no' }], step: 'eon' }, { rows: [[{}], null], cols: [{ name: {} }] }]) {
    a.getMap('dash.shown').set('yy', { answer: bad, trend: { step: 'month', line: 'zigzag' } })
    assert.doesNotThrow(() => words(a))
  }
})
