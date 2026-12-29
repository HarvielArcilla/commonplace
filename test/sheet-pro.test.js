// commonSheets: charts of two kinds at once and scatter charts, locked
// cells, and sheets on paper.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import * as Y from 'yjs'
import { initSheets, readSheet, setCell, setFreeze, setWidth, sheetList } from '@commonplace/sheets/model'
import { addChart, chartData, chartsOn, chartSvg, colorAt, PALETTE, updateChart } from '@commonplace/sheets/charts'
import { lineThrough } from '@commonplace/sheets/chart-draw'
import * as hands from '@commonplace/sheets/hands'
import { isLocked, lockCells, lockOn, locksOn, openCells, unlock } from '@commonplace/sheets/locks'
import { changeSetup, layOut, readSetup, sayLine } from '@commonplace/sheets/print'
import { exportXlsx, openXlsx, saveXlsx } from '@commonplace/sheets/xlsx'
import { take } from '@commonplace/sheets/embed'
import { applyCsv } from '@commonplace/sheets/convert'

const book = (rows) => { const d = new Y.Doc(); initSheets(d); const [s] = sheetList(d); rows.forEach((r, i) => r.forEach((v, j) => { if (v !== '') setCell(d, s.id, i, j, String(v)) })); return [d, s] }
const sel = (r0, c0, r1 = r0, c1 = c0) => ({ r0, c0, r1, c1 })
const reopened = async (d) => { const out = new Y.Doc(); await openXlsx(out, await exportXlsx(d)); return out }

test('a chart of columns with a line on an axis of its own, in and out of Excel', async () => {
  const [d, s] = book([['Month', 'Sales', 'Cost', 'Margin'], ['Jan', 10, 6, 0.4], ['Feb', 14, 7, 0.5]])
  const id = addChart(d, s.id, sel(0, 0, 2, 3), { title: 'Year' })
  updateChart(d, id, { lines: [s.cols[3]], second: [s.cols[3]] })
  const [chart] = chartsOn(d, s.id)
  const data = chartData(d, chart)
  assert.deepEqual(data.series.map((x) => [x.name, Boolean(x.line), Boolean(x.second)]), [['Sales', false, false], ['Cost', false, false], ['Margin', true, true]])
  assert.match(chartSvg(data, chart), /<path[^>]+fill="none"/)
  const back = await reopened(d)
  const [t] = sheetList(back)
  const [again] = chartsOn(back, t.id)
  assert.deepEqual([again.type, again.title, again.lines, again.second], ['column', 'Year', [t.cols[3]], [t.cols[3]]])
  assert.deepEqual(take(d, { type: 'chart', id }).series.map((x) => Boolean(x.second)), [false, false, true])
})

test('a scatter chart: the first numbers are how far along', async () => {
  const [d, s] = book([['Name', 'Height', 'Weight', 'Reach'], ['Ana', 160, 55, 158], ['Ben', 180, 80, 185], ['Cy', 170, 66, '']])
  const id = addChart(d, s.id, sel(0, 0, 3, 3), { type: 'scatter' })
  updateChart(d, id, { trend: true })
  const data = chartData(d, chartsOn(d, s.id)[0])
  assert.deepEqual([data.x, data.xName, data.series.map((x) => x.name)], [[160, 180, 170], 'Height', ['Weight', 'Reach']])
  const svg = chartSvg(data, { type: 'scatter', trend: true })
  assert.equal(svg.match(/<circle/g).length, 5)
  assert.equal(svg.match(/stroke-dasharray/g).length, 2)
  // (From somebody else, it still draws.)
  for (const x of [undefined, 'no', [NaN, {}, 1e400]]) assert.match(chartSvg({ labels: ['a', 'b', 'c'], series: data.series, x }, { type: 'scatter' }), /^<svg/)
  // Excel's needs its numbers side by side, as ours are without the names.
  const [e, t] = book([['x', 'y'], [1, 2], [2, 4.1], [3, 5.9]])
  updateChart(e, addChart(e, t.id, sel(0, 0, 3, 1), { type: 'scatter' }), { trend: true })
  const back = await reopened(e)
  const [again] = chartsOn(back, sheetList(back)[0].id)
  assert.deepEqual([again.type, again.trend, chartData(back, again).x], ['scatter', true, [1, 2, 3]])
})

test('the line through some points', () => {
  assert.deepEqual(lineThrough([[0, 1], [1, 3], [2, 5]]), { slope: 2, from: 1, fits: 1 })
  assert.equal(lineThrough([[1, 1], [1, 5]]), null)
})

test('more series than there are colors: the same again, paler', () => {
  const rows = [['', ...Array.from({ length: 18 }, (_, i) => `S${i}`)], ['a', ...Array(18).fill(1)]]
  const [d, s] = book(rows)
  addChart(d, s.id, sel(0, 0, 1, 18))
  assert.equal(chartData(d, chartsOn(d, s.id)[0]).series.length, 16)
  const all = Array.from({ length: 16 }, (_, i) => colorAt(PALETTE.light, i))
  assert.equal(new Set(all).size, 16)
})

test('locked cells aren’t changed by people, in any way', () => {
  const [d, s] = book([['a', 'b', 'c'], [1, 2, 3], [4, 5, 6]])
  const lock = lockCells(d, s, sel(1, 1))
  const stopped = (fn) => assert.throws(fn, { name: 'Locked' })
  stopped(() => hands.setCell(d, s.id, 1, 1, '9'))
  stopped(() => hands.typeCell(d, s.id, 1, 1, '9'))
  stopped(() => hands.clearRange(d, s.id, sel(0, 0, 2, 2)))
  stopped(() => hands.styleRange(d, s.id, sel(1, 0, 1, 2), { b: true }))
  stopped(() => hands.deleteRows(d, s.id, 1))
  stopped(() => hands.deleteCols(d, s.id, 0, 3))
  stopped(() => hands.sortRange(d, s.id, sel(1, 0, 2, 2), 0))
  stopped(() => hands.fillRange(d, s.id, sel(1, 0), sel(1, 0, 1, 2)))
  stopped(() => hands.pasteCopy(d, s.id, sel(0, 0), { r0: 0, c0: 0, rows: [[{}, {}], [{}, {}]] }))
  stopped(() => hands.replaceCells(d, s.id, [[0, 0], [1, 1]], 'a', 'z'))
  stopped(() => hands.mergeCells(d, readSheet(d, s.id), sel(1, 1, 2, 1)))
  assert.equal(readSheet(d, s.id).get(0, 0).text, 'a', 'nothing was half done')
  hands.setCell(d, s.id, 1, 0, '7')
  hands.insertRows(d, s.id, 1)
  assert.equal(isLocked(locksOn(d, sheetList(d)[0]), 2, 1), true, 'it goes with its cell')
  // What another program did to the file comes in all the same.
  applyCsv(d, 'a,b\n1,99')
  unlock(d, lock)
  hands.setCell(d, s.id, 2, 1, '9')
})

test('a whole sheet but for some cells', () => {
  const [d, s] = book([['Price', 'Count'], [2, 3]])
  const id = lockCells(d, s, sel(1, 1), { whole: true })
  hands.setCell(d, s.id, 1, 1, '4')
  assert.throws(() => hands.setCell(d, s.id, 1, 0, '4'), /A2/)
  assert.throws(() => hands.insertRows(d, s.id, 1), { name: 'Locked' })
  openCells(d, s, id, sel(1, 0))
  hands.clearRange(d, s.id, sel(1, 0, 1, 1)) // (two open ones side by side)
  assert.throws(() => hands.clearRange(d, s.id, sel(0, 0, 1, 1)), { name: 'Locked' })
  hands.insertRows(d, s.id, s.rows.length, 5) // (more at the end)
  const locks = [{ at: sel(0, 0, 9, 9), open: [sel(0, 0, 4, 9), sel(5, 0, 9, 4), sel(5, 5, 9, 9)] }]
  assert.equal(lockOn(locks, sel(0, 0, 9, 9)), null)
})

test('a protected sheet from Excel opens locked, but for what may be changed', async () => {
  const [d, s] = book([['Rate', 5], ['Hours', 3], ['Total', '=B1*B2']])
  const zip = await JSZip.loadAsync(await exportXlsx(d))
  const styles = await zip.file('xl/styles.xml').async('string')
  const n = (styles.match(/<cellXfs[\s\S]*<\/cellXfs>/)[0].match(/<xf /g) || []).length
  zip.file('xl/styles.xml', styles.replace(/<\/cellXfs>/, '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyProtection="1"><protection locked="0"/></xf></cellXfs>').replace(/<cellXfs count="\d+"/, `<cellXfs count="${n + 1}"`))
  const path = Object.keys(zip.files).find((x) => /worksheets\/sheet\d+\.xml$/.test(x))
  const xml = await zip.file(path).async('string')
  zip.file(path, xml.replace(/<c r="B1"( s="\d+")?/, `<c r="B1" s="${n}"`).replace(/<c r="B2"( s="\d+")?/, `<c r="B2" s="${n}"`).replace('</sheetData>', '</sheetData><sheetProtection password="CC1A" sheet="1" objects="1"/>'))
  const bytes = await zip.generateAsync({ type: 'nodebuffer' })
  const base = new Y.Doc()
  await openXlsx(base, bytes)
  const [t] = sheetList(base)
  const [lock] = locksOn(base, t)
  assert.deepEqual([lock.open, lock.rule.owners], [[sel(0, 1, 1, 1)], true])
  const now = new Y.Doc()
  Y.applyUpdate(now, Y.encodeStateAsUpdate(base))
  hands.setCell(now, t.id, 0, 1, '6')
  assert.throws(() => hands.setCell(now, t.id, 2, 1, '6'), { name: 'Locked' })
  const sheetOf = async (b) => (await JSZip.loadAsync(b)).file(path).async('string')
  assert.match(await sheetOf(await saveXlsx(bytes, base, now)), /<sheetProtection password="CC1A"/, 'and stays so')
  unlock(now, lock.id)
  assert.doesNotMatch(await sheetOf(await saveXlsx(bytes, base, now)), /sheetProtection/)
  lockCells(d, s, null, { whole: true })
  const back = await reopened(d)
  assert.equal(locksOn(back, sheetList(back)[0]).length, 1)
})

test('what goes on each page', () => {
  const d = new Y.Doc()
  initSheets(d, { rows: 120, cols: 12 })
  const [s] = sheetList(d)
  const used = sel(0, 0, 99, 11)
  const plan = (patch, hidden) => { changeSetup(d, s.id, patch); return layOut(readSheet(d, s.id), readSetup(d, s.id), { used, hidden }) }
  // All the columns on a page (1200 px on 180 mm), as many rows as fit.
  let p = plan({})
  assert.ok(Math.abs(p.scale - 180 / 25.4 * 96 / 1200) < 1e-9)
  assert.deepEqual(p.pages.flatMap((x) => x.rows), Array.from({ length: 100 }, (_, i) => i))
  assert.ok(p.pages.every((x) => x.cols.length === 12))
  assert.equal(plan({ fit: 'page' }).pages.length, 1)
  p = plan({ fit: 'actual', landscape: true })
  assert.deepEqual([p.w, p.h, p.scale], [297, 210, 1])
  assert.deepEqual([...new Set(p.pages.map((x) => x.cols.join()))], ['0,1,2,3,4,5,6,7,8,9', '10,11'])
  // Frozen ones again on each, and hidden ones on none.
  setFreeze(d, s.id, { rows: 1, cols: 1 })
  p = plan({ fit: 'width', landscape: false }, new Set([3]))
  assert.ok(p.pages.every((x) => x.rows[0] === 0 && x.cols[0] === 0 && !x.rows.includes(3)))
  assert.equal(p.pages.flatMap((x) => x.rows).filter((r) => r > 0).length, 98)
  // Some of it, that doesn't begin at the top.
  p = plan({ area: sel(50, 2, 60, 3) })
  assert.deepEqual([p.pages.length, p.pages[0].rows.length, p.pages[0].cols], [1, 12, [0, 2, 3]])
  // A column wider than the paper goes on one by itself.
  setWidth(d, s.id, 2, 800)
  changeSetup(d, s.id, { area: null, fit: 'actual' })
  assert.ok(layOut(readSheet(d, s.id), readSetup(d, s.id), { used }).pages.length > 2)
  assert.deepEqual(layOut(readSheet(d, s.id), readSetup(d, s.id), { used: null }).pages, [])
})

test('the words at the foot, and the setup in and out of Excel', async () => {
  assert.deepEqual(sayLine('Page {page} of {pages}', { page: 2, pages: 3 }), ['', 'Page 2 of 3', ''])
  assert.deepEqual(sayLine('{file}|{sheet}|{nothing}', { file: 'A', sheet: 'B' }), ['A', 'B', '{nothing}'])
  const [d, s] = book([['a']])
  changeSetup(d, s.id, { size: 'letter', landscape: true, fit: 'width', lines: true, heads: true, margin: 20 })
  const back = await reopened(d)
  const { size, landscape, fit, lines, heads, margin } = readSetup(back, sheetList(back)[0].id)
  assert.deepEqual([size, landscape, fit, lines, heads, margin], ['letter', true, 'width', true, true, 20])
})
