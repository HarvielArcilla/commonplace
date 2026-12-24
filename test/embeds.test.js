// Things from one file shown in another: taken from a spreadsheet, put in a
// document or on a slide, told apart when they change, and brought up to date.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { cleanFrom, markOf, steady } from '@commonplace/core/embed'
import { initSheets, sheetList, setCell, styleRange, insertRows, deleteRows } from '@commonplace/sheets/model'
import { addChart, updateChart, deleteChart } from '@commonplace/sheets/charts'
import { cellsPart, headed, parseRange, rangeName, stateOf, take, takeable } from '@commonplace/sheets/embed'
import { initSlides, slideIds, readSlide, addSlide, chartOf, deleteElement, gridOf, updateElement } from '@commonplace/slides/model'
import { addEmbed, detachEmbed, embedsIn, replaceEmbed } from '@commonplace/slides/embeds'
import { setAbout, readGrid } from '@commonplace/slides/grid'
import { exportPptx, openPptx } from '@commonplace/slides/pptx'
import { tableOf } from '@commonplace/docs/embeds'
import { schemaOf } from '../packages/docs/src/schema.js'

const FILE = 'a'.repeat(32)
const from = (part, more = {}) => ({ file: FILE, name: 'Budget', part, what: 'x', sig: 's', at: 5, by: 'Maya', ...more })

function budget () {
  const y = new Y.Doc()
  initSheets(y)
  const [{ id }] = sheetList(y)
  ;[['', 'Planned', 'Spent'], ['Paper', '120', '=B2*2'], ['Ink', '40', '55']].forEach((row, r) => row.forEach((v, c) => { if (v) setCell(y, id, r, c, v) }))
  styleRange(y, id, { r0: 0, c0: 0, r1: 0, c1: 2 }, { b: true })
  styleRange(y, id, { r0: 1, c0: 1, r1: 2, c1: 2 }, { nf: 'currency', dp: 0 })
  const chart = addChart(y, id, { r0: 0, c0: 0, r1: 2, c1: 2 }, { title: 'Costs' })
  return { y, id, chart }
}

test('where something is from: only what says so properly', () => {
  assert.equal(cleanFrom('nonsense'), null)
  assert.equal(cleanFrom({ file: 'x', part: { type: 'chart' } }), null)
  assert.equal(cleanFrom({ file: FILE }), null)
  assert.deepEqual(cleanFrom(JSON.stringify({ ...from({ type: 'chart', id: 'c' }), extra: 1 })), from({ type: 'chart', id: 'c' }))
  assert.equal(steady({ b: 1, a: [{ d: 1, c: 2 }] }), steady({ a: [{ c: 2, d: 1 }], b: 1 }))
  assert.notEqual(markOf([1]), markOf([2]))
})

test('a chart, as it is now: its numbers, words and formats', () => {
  const { y, id, chart } = budget()
  const part = { type: 'chart', id: chart }
  const it = take(y, part)
  assert.deepEqual([it.type, it.title, it.labels], ['column', 'Costs', ['Paper', 'Ink']])
  assert.deepEqual(it.series, [{ name: 'Planned', values: [120, 40], fmt: '"$"#,##0' }, { name: 'Spent', values: [240, 55], fmt: '"$"#,##0' }])
  const now = () => markOf(stateOf(y, part))
  const mark = now()
  setCell(y, id, 1, 1, '130')
  assert.notEqual(now(), mark, 'a number changed')
  setCell(y, id, 1, 1, '120')
  setCell(y, id, 8, 8, 'elsewhere')
  insertRows(y, id, 0, 1)
  updateChart(y, chart, { w: 700 })
  assert.equal(now(), mark, 'something else did')
  updateChart(y, chart, { type: 'line' })
  assert.notEqual(now(), mark)
  deleteChart(y, chart)
  assert.equal(take(y, part), null)
})

test('cells: a range that follows them, with how they look', () => {
  const { y, id } = budget()
  const { sheets, charts } = takeable(y)
  assert.deepEqual([charts[0].what, sheets[0].range], ['Chart “Costs”', { r0: 0, c0: 0, r1: 2, c1: 2 }])
  const sheet = sheetList(y)[0]
  assert.deepEqual(parseRange('c3:a1', sheet), { r0: 0, r1: 2, c0: 0, c1: 2 })
  assert.equal(parseRange('A0', sheet), null)
  assert.equal(parseRange('ZZZ1', sheet), null)
  assert.equal(rangeName({ r0: 1, c0: 1, r1: 1, c1: 1 }), 'B2')
  const { part, what } = cellsPart(y, id, { r0: 0, c0: 0, r1: 2, c1: 2 })
  assert.equal(what, 'Sheet 1, A1:C3')
  assert.deepEqual(take(y, part).rows[1], [{ text: 'Paper' }, { text: '$120', al: 'right' }, { text: '$240', al: 'right' }])
  assert.ok(headed(take(y, part).rows))
  insertRows(y, id, 0, 2)
  assert.equal(take(y, part).rows[1][0].text, 'Paper', 'rows put in above it')
  deleteRows(y, id, 2)
  assert.equal(take(y, part), null, 'its first row is gone')
  // The whole of two columns stops at the last thing in them.
  assert.equal(take(y, { type: 'cells', sheet: id, range: { rows: null, cols: part.range.cols } }).rows.length, 4)
})

test('on a slide: a chart is a chart, a table a table, and each can be brought up to date', async () => {
  const { y, id, chart } = budget()
  const deck = new Y.Doc()
  initSlides(deck)
  const [slide] = slideIds(deck)
  const a = addEmbed(deck, slide, take(y, { type: 'chart', id: chart }), from({ type: 'chart', id: chart }))
  const cells = cellsPart(y, id, { r0: 0, c0: 0, r1: 2, c1: 2 }).part
  const b = addEmbed(deck, slide, take(y, cells), from(cells), { heading: true })
  const c = addEmbed(deck, slide, { form: 'picture', src: 'data:image/png;base64,AAAA', w: 400, h: 200, alt: 'A slide' }, from({ type: 'slide', id: 'z' }))
  const box = (x) => readSlide(deck, slide).elements.find((e) => e.id === x)
  assert.deepEqual([box(a).type, box(a).title, box(b).type, box(c).type, box(c).from.name], ['chart', 'Costs', 'table', 'image', 'Budget'])
  assert.deepEqual(chartOf(box(a)).series.map((s) => [s.name, s.values]), [['Planned', [120, 40]], ['Spent', [240, 55]]])
  assert.equal(Object.values(gridOf(box(b)).cells)[4].text, '$120')
  assert.equal(embedsIn(deck).length, 3)
  // On a slide with room for text and nothing in it, it goes there.
  const next = addSlide(deck, { layout: 'content' })
  const d = addEmbed(deck, next, take(y, { type: 'chart', id: chart }), from({ type: 'chart', id: chart }))
  assert.deepEqual(readSlide(deck, next).elements.map((e) => [e.role || e.type, e.x, e.w]), [['title', 60, 840], ['chart', 60, 840]])
  deleteElement(deck, next, d)

  // Moved and recolored here, then brought up to date.
  updateElement(deck, slide, a, { x: 10, w: 500 })
  const g = readGrid(box(a).grid)
  setAbout(g.map, g.cols[1], { color: '#ff0000' })
  setCell(y, id, 1, 1, '300')
  replaceEmbed(deck, slide, a, take(y, { type: 'chart', id: chart }), from({ type: 'chart', id: chart }, { sig: 'new' }))
  assert.deepEqual([box(a).x, box(a).w, box(a).from.sig, chartOf(box(a)).series[0]], [10, 500, 'new', { name: 'Planned', color: '#ff0000', line: undefined, second: undefined, values: [300, 40] }])
  replaceEmbed(deck, slide, c, { form: 'picture', src: 'data:image/png;base64,BBBB', w: 400, h: 400 }, from({ type: 'slide', id: 'z' }))
  assert.equal(box(c).h, box(c).w)
  detachEmbed(deck, slide, c)
  assert.equal(replaceEmbed(deck, slide, c, { form: 'picture', src: 'x', w: 1, h: 1 }, from({ type: 'slide', id: 'z' })), false)
  assert.equal(embedsIn(deck).length, 2)

  // In PowerPoint they're its own chart and table.
  const back = new Y.Doc()
  await openPptx(back, new Uint8Array(await exportPptx(deck, { title: 'Deck' })))
  assert.deepEqual(readSlide(back, slideIds(back)[0]).elements.map((e) => e.type).filter((t) => t !== 'text').sort(), ['chart', 'image', 'table'])
})

test('in a document: kept on a picture or a table, and not lost on the way', () => {
  const { y, id } = budget()
  const { part } = cellsPart(y, id, { r0: 0, c0: 0, r1: 2, c1: 2 })
  const table = { ...tableOf(take(y, part), { heading: true }), attrs: { from: from(part) } }
  const doc = schemaOf().nodeFromJSON({ type: 'doc', content: [table, { type: 'image', attrs: { src: 'data:image/png;base64,AAAA', width: 10, height: 10, from: from({ type: 'chart', id: 'c' }) } }] })
  doc.check()
  assert.equal(doc.child(0).attrs.from.name, 'Budget')
  assert.equal(doc.child(0).child(1).textContent, 'Paper$120$240')
  assert.equal(doc.child(0).firstChild.firstChild.type.name, 'tableHeader')
  assert.deepEqual(doc.toJSON().content[1].attrs.from, from({ type: 'chart', id: 'c' }))
})
