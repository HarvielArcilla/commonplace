// commonSheets: formulas that fill the cells beside them, series, pasting,
// repeated rows, splitting text, and find and replace.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { initSheets, insertRows, sheetList, setCell, readSheet, styleRange } from '@commonplace/sheets/model'
import { fillRange, copyOf, pasteCopy, removeRepeats, splitColumn, separatorIn, partsOf, findCells, replaceCells, seriesOf } from '@commonplace/sheets/ranges'
import { functionsLike, whereIn } from '@commonplace/sheets/function-help'
import { FUNCTION_NAMES } from '@commonplace/sheets/formula'
import { typeCell } from '@commonplace/sheets/typed'
import { deleteName, namesOf, problemWith, setName } from '@commonplace/sheets/names'
import { openXlsx, exportXlsx, saveXlsx } from '@commonplace/sheets/xlsx'
import { openOds, exportOds, saveOds } from '@commonplace/sheets/ods'

const at = (ref) => [Number(ref.slice(1)) - 1, ref.charCodeAt(0) - 65]
const rect = (a, b = a) => { const [[r0, c0], [r1, c1]] = [at(a), at(b)]; return { r0, c0, r1, c1 } }
const book = (cells) => {
  const d = new Y.Doc()
  initSheets(d, { rows: 20, cols: 10 })
  const id = sheetList(d)[0].id
  const put = (all) => { for (const [ref, v] of Object.entries(all)) typeCell(d, id, ...at(ref), v) }
  put(cells)
  const cell = (ref) => readSheet(d, id).get(...at(ref))
  const texts = (a, b = a) => { const p = rect(a, b); const s = readSheet(d, id); const out = []; for (let r = p.r0; r <= p.r1; r++) for (let c = p.c0; c <= p.c1; c++) out.push(s.get(r, c)?.text ?? ''); return out.join(' ') }
  return { d, id, put, cell, texts }
}

test('a formula whose answer is a list fills the cells below and beside it', () => {
  const b = book({ A1: 'Ana', A2: 'Bo', A3: 'Cy', A4: 'Di', B1: '5', B2: '2', B3: '9', B4: '7', D1: '=FILTER(A1:B4,B1:B4>4)', G1: '=SUM(E1:E9)', H1: '=SORT(E1:E3)' })
  assert.equal(b.texts('D1', 'E4'), 'Ana 5 Cy 9 Di 7  ')
  assert.equal(b.texts('G1'), '21') // what it filled counts
  assert.equal(b.texts('H1', 'H3'), '5 7 9') // one from another
  assert.equal(b.cell('E2').from, 'D1')
  b.put({ B2: '8' })
  assert.equal(b.texts('D1', 'E4'), 'Ana 5 Bo 8 Cy 9 Di 7')
  // Something in the way, and out of it again.
  b.put({ E3: 'mine' })
  assert.equal(b.texts('D1', 'E3'), '#SPILL!     mine')
  b.put({ E3: '' })
  assert.equal(b.texts('D3', 'E3'), 'Cy 9')
  // Reading itself is a circle, and an old kind of formula is as it was.
  b.put({ I2: '=UNIQUE(I1:I5)', J2: '=B1:B4*2' })
  assert.equal(b.texts('I2'), '#CYCLE!')
  assert.equal(b.texts('J1', 'J3'), ' 16 ')
})

test('names within a formula, and doing something for each', () => {
  const b = book({
    A1: '1', A2: '2', A3: '3', B1: 'x', B2: 'y',
    C1: '=LET(n,SUM(A1:A3),half,n/2,half+n)', D1: '=MAP(A1:A3,LAMBDA(v,v*v))', E1: '=REDUCE(10,A1:A3,LAMBDA(a,b,a+b))', F1: '=SCAN(0,A1:A3,LAMBDA(a,b,a+b))',
    G1: '=LET(f,LAMBDA(x,x+1),f(f(5)))', H1: '=BYROW(A1:A3,LAMBDA(r,SUM(r)*10))', C5: '=HSTACK(A1:A2,B1:B2)', C8: '=TOROW(A1:B2)', C10: '=WRAPROWS(SEQUENCE(4),3,"-")', C13: '=CHOOSECOLS(A1:B2,-1)', C16: '=LAMBDA(x,x)', C17: '=TAKE(A1:B3,2,1)', E17: '=FILTER(A1:A3,A1:A3>9)'
  })
  assert.deepEqual(['C1', 'E1', 'G1', 'C16', 'E17'].map((r) => b.texts(r)), ['9', '16', '7', '#CALC!', '#CALC!'])
  assert.deepEqual([b.texts('D1', 'D3'), b.texts('F1', 'F3'), b.texts('H1', 'H3')], ['1 4 9', '1 3 6', '10 20 30'])
  assert.equal(b.texts('C5', 'D6'), '1 x 2 y')
  assert.equal(b.texts('C8', 'F8'), '1 x 2 y')
  assert.equal(b.texts('C10', 'E11'), '1 2 3 4 - -')
  assert.equal(b.texts('C13', 'C14'), 'x y')
  assert.equal(b.texts('C17', 'C18'), '1 2')
})

test('what a formula fills travels in .xlsx and .ods, and isn’t in its own way after', async () => {
  for (const [save, open] of [[exportXlsx, openXlsx], [exportOds, openOds]]) {
    const b = book({ A1: '3', A2: '1', A3: '2', C1: '=SORT(A1:A3)', E1: '=LET(x,A1,x*2)' })
    const bytes = await save(b.d)
    const back = new Y.Doc()
    await open(back, bytes)
    const s = () => readSheet(back, sheetList(back)[0].id)
    assert.deepEqual([0, 1, 2].map((r) => s().get(r, 2)?.text), ['1', '2', '3'], save.name)
    assert.equal(s().get(1, 2).from, 'C1')
    assert.equal(s().get(0, 4).text, '6')
    setCell(back, sheetList(back)[0].id, 1, 0, '9')
    assert.deepEqual([0, 1, 2].map((r) => s().get(r, 2)?.text), ['2', '3', '9'])
  }
})

test('filling goes on as a series where there is one', () => {
  const next = (cells, k, how = {}) => { const b = book(Object.fromEntries(cells.map((v, i) => [`A${i + 1}`, v]))); fillRange(b.d, b.id, rect('A1', `A${cells.length}`), rect('A1', `A${cells.length + k}`), how); return b.texts(`A${cells.length + 1}`, `A${cells.length + k}`) }
  assert.equal(next(['1', '2'], 3), '3 4 5')
  assert.equal(next(['0.1', '0.2'], 2), '0.3 0.4')
  assert.equal(next(['5'], 2), '5 5')
  assert.equal(next(['1', '2'], 3, { repeat: true }), '1 2 1')
  assert.equal(next(['Monday'], 2), 'Tuesday Wednesday')
  assert.equal(next(['nov'], 3), 'dec jan feb')
  assert.equal(next(['Q3'], 3), 'Q4 Q1 Q2')
  assert.equal(next(['Item 09'], 2), 'Item 10 Item 11')
  assert.equal(next(['Mon', 'Wed'], 2), 'Fri Sun')
  assert.equal(next(['red', 'blue'], 3), 'red blue red')
  assert.equal(next(['2026-01-30'], 3), '2026-01-31 2026-02-01 2026-02-02')
  assert.equal(next(['2026-01-31', '2026-02-28'], 2), '2026-03-31 2026-04-30')
  assert.equal(next(['2026-01-15', '2026-02-15'], 2), '2026-03-15 2026-04-15')
  // Up and to the left, and formulas with their place.
  const b = book({ C3: '3', D3: '4', A5: '1', B5: '=A5+1' })
  fillRange(b.d, b.id, rect('C3', 'D3'), rect('A3', 'D3'))
  assert.equal(b.texts('A3', 'D3'), '1 2 3 4')
  fillRange(b.d, b.id, rect('B5'), rect('B5', 'E5'))
  assert.equal(b.texts('A5', 'E5'), '1 2 3 4 5')
  assert.equal(b.cell('E5').input, '=D5+1')
  assert.equal(seriesOf([]), null)
})

test('pasting: all of it, only answers, only looks, turned, and over a larger area', () => {
  const b = book({ A1: '2', B1: '=A1*3', A2: '5', B2: '=A2*3' })
  styleRange(b.d, b.id, rect('B1'), { b: true })
  const copy = copyOf(readSheet(b.d, b.id), rect('A1', 'B2'))
  pasteCopy(b.d, b.id, rect('D1'), copy)
  assert.equal(b.cell('E2').input, '=D2*3')
  assert.equal(b.cell('E1').style.b, true)
  pasteCopy(b.d, b.id, rect('D4'), copy, { what: 'values' })
  assert.deepEqual([b.cell('E4').input, b.cell('E4').style], ['6', null])
  pasteCopy(b.d, b.id, rect('D7'), copy, { turned: true })
  assert.equal(b.texts('D7', 'E8'), '2 5 6 15')
  pasteCopy(b.d, b.id, rect('G1'), copy, { what: 'look' })
  assert.deepEqual([b.cell('H1').text, b.cell('H1').style], ['', { b: true }])
  const one = copyOf(readSheet(b.d, b.id), rect('A1'))
  pasteCopy(b.d, b.id, rect('A10', 'B12'), one)
  assert.equal(b.texts('A10', 'B12'), '2 2 2 2 2 2')
  // (Past the end of the sheet there's room made for it.)
  const to = pasteCopy(b.d, b.id, rect('J20'), copy)
  assert.deepEqual([to.r1, to.c1, readSheet(b.d, b.id).rows.length, readSheet(b.d, b.id).cols.length], [20, 10, 21, 11])
})

test('rows that repeat are taken out, and the rest close up', () => {
  const b = book({ A1: 'Name', B1: 'City', A2: 'Ana', B2: 'Rome', A3: 'ana ', B3: 'rome', A4: 'Bo', B4: 'Oslo', C4: '=A4', A6: 'Ana', B6: 'Pisa' })
  assert.equal(removeRepeats(b.d, b.id, rect('A1', 'C6'), { headed: true }), 1)
  assert.equal(b.texts('A2', 'C5'), 'Ana Rome  Bo Oslo Bo    Ana Pisa ')
  assert.equal(b.cell('C3').input, '=A3')
  assert.equal(removeRepeats(b.d, b.id, rect('A1', 'C6'), { headed: true, cols: [0] }), 1)
})

test('a column split into several', () => {
  const b = book({ A1: 'Ana, Rome', A2: 'Bo, "Oslo, NO"', A3: '', A4: 'Cy', B2: 'x' })
  assert.equal(separatorIn(['Ana, Rome', 'Bo, Oslo', 'Cy']), ',')
  assert.deepEqual(partsOf('a  b', ' '), ['a', 'b'])
  assert.deepEqual(splitColumn(b.d, b.id, rect('A1', 'A4'), ',', { only: true }), { cols: 2, over: 1 })
  splitColumn(b.d, b.id, rect('A1', 'A4'), ',')
  assert.equal(b.texts('A1', 'B4'), 'Ana Rome Bo Oslo, NO   Cy ')
})

test('find and replace', () => {
  const b = book({ A1: 'Rome', B1: 'rome 2', A2: '=SUM(C1:C2)', C1: '1', C2: '2', A3: 'a.b' })
  const s = () => readSheet(b.d, b.id)
  assert.deepEqual(findCells(s(), 'rome'), [[0, 0], [0, 1]])
  assert.deepEqual(findCells(s(), 'rome', { matchCase: true }), [[0, 1]])
  assert.deepEqual(findCells(s(), 'rome', { whole: true }), [[0, 0]])
  assert.deepEqual(findCells(s(), 'SUM', { formulas: true }), [[1, 0]])
  assert.deepEqual(findCells(s(), '.'), [[2, 0]])
  assert.equal(replaceCells(b.d, b.id, findCells(s(), 'rome'), 'rome', 'Pisa'), 2)
  assert.equal(b.texts('A1', 'B1'), 'Pisa Pisa 2')
  replaceCells(b.d, b.id, findCells(s(), 'C2', { formulas: true }), 'C2', 'C1')
  assert.equal(b.cell('A2').input, '=SUM(C1:C1)')
})

test('names for places, in formulas and in files', async () => {
  const b = book({ A1: '1', A2: '2', B1: '=SUM(COSTS)*2' })
  assert.equal(b.texts('B1'), '#NAME?')
  assert.equal(setName(b.d, 'Costs', b.id, rect('A1', 'A2')), true)
  assert.equal(b.texts('B1'), '6')
  assert.match(problemWith('a b'), /letter/)
  assert.match(problemWith('B12'), /refers to a cell/)
  insertRows(b.d, b.id, 1, 1)
  assert.deepEqual(namesOf(b.d).map(({ name, says, r1 }) => [name, says, r1]), [['COSTS', "'Sheet 1'!$A$1:$A$3", 2]])
  for (const [save, open, saveIn] of [[exportXlsx, openXlsx, saveXlsx], [exportOds, openOds, saveOds]]) {
    const bytes = await save(b.d)
    const read = async (x) => { const d = new Y.Doc(); await open(d, x); return d }
    const back = await read(bytes)
    assert.deepEqual(namesOf(back).map((n) => [n.name, n.r0, n.r1]), [['COSTS', 0, 2]], save.name)
    // Changed in place: one gone, another given.
    const now = new Y.Doc()
    Y.applyUpdate(now, Y.encodeStateAsUpdate(back))
    deleteName(now, 'COSTS')
    setName(now, 'Rate', sheetList(now)[0].id, rect('A1'))
    assert.deepEqual(namesOf(await read(await saveIn(bytes, back, now))).map((n) => n.name), ['RATE'])
  }
})

test('help while a formula is typed', () => {
  assert.deepEqual(whereIn('=SU'), { typing: 'SU', inside: null, arg: 0 })
  assert.deepEqual(whereIn('=SUM(A1,'), { typing: '', inside: 'SUM', arg: 1 })
  assert.deepEqual(whereIn('=IF(A1="a,b",MA'), { typing: 'MA', inside: 'IF', arg: 1 })
  assert.deepEqual(whereIn('=IF(SUM(A1:A2),'), { typing: '', inside: 'IF', arg: 1 })
  assert.equal(whereIn('=SUM(A1)'), null)
  assert.equal(whereIn('SUM('), null)
  assert.deepEqual(functionsLike('su').slice(0, 3).map((x) => x.name), ['SUM', 'SUMIF', 'SUMIFS'])
  // Everything there's help for is a function there is.
  for (const { name } of ['A', 'C', 'S', 'T', 'M', 'R'].flatMap((x) => functionsLike(x, 99))) assert.ok(FUNCTION_NAMES.includes(name), name)
  assert.ok(functionsLike('SUM')[0].takes.startsWith('value1'))
})
