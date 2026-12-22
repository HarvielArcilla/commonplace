// Tables and charts on slides: changed by two people at once, and saved in
// place in PowerPoint and OpenDocument files.

import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import * as Y from 'yjs'
import { initSlides, slideIds, readSlide, addTable, addChart, duplicateSlide, updateElement, slideMap, gridText, chartOf } from '@commonplace/slides/model'
import { readGrid, setCell, setValue, setAbout, insertLine, deleteLine, addLine, mergeCells, spansOf, keyOf } from '@commonplace/slides/grid'
import { openPptx, savePptx, exportPptx } from '@commonplace/slides/pptx'
import { openOdp, saveOdp, exportOdp } from '@commonplace/slides/odp'
import { openXlsx } from '@commonplace/sheets/xlsx'
import { sheetList, readSheet } from '@commonplace/sheets/model'
import { chartSvg } from '@commonplace/sheets/chart-draw'
import slidesApp from '@commonplace/slides'

const clone = (d) => { const n = new Y.Doc(); Y.applyUpdate(n, Y.encodeStateAsUpdate(d)); return n }
const say = (cell, text) => { const p = cell.get('text').get(0); p.delete(0, p.length); p.insert(0, [new Y.XmlText(text)]) }
const find = (d, type, slide = 0) => readSlide(d, slideIds(d)[slide]).elements.find((e) => e.type === type)
const write = (e, lines) => { const g = readGrid(e.grid); lines.forEach((l, i) => l.forEach((t, j) => say(setCell(e.grid, g.rows[i], g.cols[j], {}), t))) }

function deck () {
  const d = new Y.Doc()
  initSlides(d)
  const [s] = slideIds(d)
  addTable(d, s, { rows: 3, cols: 2 })
  write(find(d, 'table'), [['Plot', 'Beds'], ['North', '4'], ['South', '6']])
  addChart(d, s, { kind: 'column', title: 'Yield' })
  return d
}

test('a table and a chart changed by two people at once keep both changes', () => {
  const a = deck()
  const b = clone(a)
  const g = readGrid(find(a, 'table').grid)
  addLine(slideMap(a, slideIds(a)[0]).get('elements').get(find(a, 'table').id), 'rows', 1)
  say(setCell(find(b, 'table').grid, g.rows[2], g.cols[1], {}), '7')
  const c = find(b, 'chart').grid
  setValue(c, readGrid(c).rows[1], readGrid(c).cols[1], 40)
  deleteLine(find(a, 'chart').grid, 'cols', readGrid(c).cols[2])
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b))
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
  assert.equal(gridText(find(a, 'table')), 'Plot\tBeds\n\nNorth\t4\nSouth\t7')
  assert.equal(gridText(find(b, 'table')), gridText(find(a, 'table')))
  assert.deepEqual(chartOf(find(b, 'chart')).series.map((s) => s.values), [[40, 3, 6, 5]])
})

test('merged cells stay together as rows come and go', () => {
  const d = deck()
  const { grid } = find(d, 'table')
  const [r0, r1, r2] = readGrid(grid).rows
  const [c0, c1] = readGrid(grid).cols
  mergeCells(grid, [r1, c0], [r2, c1])
  assert.deepEqual([...spansOf(readGrid(grid)).from.values()], [{ rows: 2, cols: 2 }])
  insertLine(grid, 'rows', 2)
  assert.deepEqual([...spansOf(readGrid(grid)).from.values()], [{ rows: 3, cols: 2 }])
  deleteLine(grid, 'rows', r1)
  assert.deepEqual([...spansOf(readGrid(grid)).from.values()], [{ rows: 2, cols: 2 }])
  deleteLine(grid, 'rows', r2)
  deleteLine(grid, 'cols', c0)
  assert.equal(spansOf(readGrid(grid)).from.size, 0)
  assert.equal(readGrid(grid).rows[0], r0)
})

for (const [name, open, save, make, slideXml] of [
  ['PowerPoint', openPptx, savePptx, exportPptx, /^ppt\/slides\/slide\d+\.xml$/],
  ['OpenDocument', openOdp, saveOdp, exportOdp, /^content\.xml$/]
]) {
  test(`${name}: tables and charts come back the same, and are saved in place`, async () => {
    const bytes = await make(deck())
    const base = new Y.Doc()
    await open(base, bytes)
    assert.equal(gridText(find(base, 'table')), 'Plot\tBeds\nNorth\t4\nSouth\t6')
    const chart = chartOf(find(base, 'chart'))
    assert.deepEqual(chart.labels, ['First', 'Second', 'Third', 'Fourth'])
    assert.deepEqual(chart.series.map((s) => [s.name, s.values]), [['Series 1', [4, 3, 6, 5]], ['Series 2', [2, 5, 4, 7]]])
    assert.equal(await save(bytes, base, clone(base)), bytes)

    const now = clone(base)
    const [s] = slideIds(now)
    const t = find(now, 'table')
    const g = readGrid(t.grid)
    say(setCell(t.grid, g.rows[1], g.cols[0], {}), 'North & east')
    const col = insertLine(t.grid, 'cols', 2)
    say(setCell(t.grid, g.rows[0], col, {}), 'Yield')
    const c = find(now, 'chart')
    const k = readGrid(c.grid)
    setValue(c.grid, k.rows[1], k.cols[1], 12)
    const row = insertLine(c.grid, 'rows', 5, { table: false })
    setValue(c.grid, row, k.cols[0], '=Fifth')
    setValue(c.grid, row, k.cols[1], 9)
    deleteLine(c.grid, 'cols', k.cols[2])
    setAbout(c.grid, k.cols[1], { color: '#ff0000' })
    updateElement(now, s, c.id, { kind: 'line', title: 'By month' })
    const out = await save(bytes, base, now)
    const back = new Y.Doc()
    await open(back, out)
    assert.equal(gridText(find(back, 'table')), 'Plot\tBeds\tYield\nNorth & east\t4\nSouth\t6')
    const e = find(back, 'chart')
    assert.deepEqual([e.kind, e.title, chartOf(e).labels, chartOf(e).series.map((x) => [x.name, x.color, x.values])], ['line', 'By month', ['First', 'Second', 'Third', 'Fourth', '=Fifth'], [['Series 1', '#ff0000', [12, 3, 6, 5, 9]]]])
    // The title's box wasn't touched.
    const [was, is] = await Promise.all([bytes, out].map(async (b) => (await JSZip.loadAsync(b)).file(slideXml)[0].async('string')))
    const title = /<(p:sp|draw:frame)\b[\s\S]*?<\/\1>/.exec(was)[0]
    assert.ok(is.includes(title))
  })

  test(`${name}: a copy of a slide has a chart of its own`, async () => {
    const bytes = await make(deck())
    const base = new Y.Doc()
    await open(base, bytes)
    const now = clone(base)
    duplicateSlide(now, slideIds(now)[0])
    const { grid } = find(now, 'chart', 0)
    setValue(grid, readGrid(grid).rows[1], readGrid(grid).cols[1], 99)
    const back = new Y.Doc()
    await open(back, await save(bytes, base, now))
    assert.deepEqual([0, 1].map((i) => chartOf(find(back, 'chart', i)).series[0].values[0]), [99, 4])
  })
}

test('a chart’s workbook in a .pptx says what the chart says', async () => {
  const bytes = await exportPptx(deck())
  const base = new Y.Doc()
  await openPptx(base, bytes)
  const now = clone(base)
  const { grid } = find(now, 'chart')
  const g = readGrid(grid)
  deleteLine(grid, 'rows', g.rows[2])
  setValue(grid, g.rows[4], g.cols[2], -1.5)
  const zip = await JSZip.loadAsync(await savePptx(bytes, base, now))
  const book = new Y.Doc()
  await openXlsx(book, await zip.file(/embeddings\/.*\.xlsx$/)[0].async('nodebuffer'))
  const sheet = readSheet(book, sheetList(book)[0].id)
  assert.deepEqual([0, 1, 2, 3].map((r) => [0, 1, 2].map((c) => sheet.get(r, c)?.value ?? null)), [[null, 'Series 1', 'Series 2'], ['First', 4, 2], ['Third', 6, 4], ['Fourth', 5, -1.5]])
  assert.match(await zip.file(/charts\/chart\d+\.xml$/)[0].async('string'), /<c:f>Sheet1!\$C\$2:\$C\$4<\/c:f>/)
})

test('a table both changed while apart can be put back from either version', () => {
  const d = deck()
  const before = [...slidesApp.units(d)].find(([, u]) => u.text.startsWith('Plot'))
  assert.ok(before[1].cells.cells[keyOf(before[1].cells.rows[1].id, before[1].cells.cols[0].id)].text === 'North')
  const snapshot = slidesApp.snapshotUnit(before[1])
  const { grid } = find(d, 'table')
  deleteLine(grid, 'rows', readGrid(grid).rows[1])
  slidesApp.resolve(d, { unit: before[0], versions: [{ exists: true, snapshot }] }, 'v0')
  assert.equal(gridText(find(d, 'table')), 'Plot\tBeds\nNorth\t4\nSouth\t6')
})

test('charts draw stacks, lines over columns and rings', () => {
  const data = { labels: ['a', 'b'], series: [{ name: 'x', values: [1, 2] }, { name: 'y', values: [30, 40], line: true, second: true }] }
  assert.match(chartSvg(data, { type: 'column' }), /<path[^>]+stroke-width="2"/)
  assert.match(chartSvg({ ...data, series: data.series.map(({ name, values }) => ({ name, values })) }, { type: 'bar', stack: 'full' }), />100%</)
  for (const type of ['area', 'ring', 'pie', 'line']) assert.doesNotMatch(chartSvg(data, { type, title: '<b>' }), /NaN|<b>/)
})
