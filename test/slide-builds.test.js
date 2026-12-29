// Placing boxes, copying them, and the animations they arrive with: here,
// and in PowerPoint and OpenDocument files.

import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import * as Y from 'yjs'
import { initSlides, slideIds, readSlide, addText, addShape, addSlide, updateElement, deleteElement, copyElements, pasteElements, plainText, slideMap, deleteMaster, makeMaster, masterOf, masters, setMaster, slidesOn } from '@commonplace/slides/model'
import { alongWay, setAct, stepsOf, turnsOf, setEnter, moveEnter, readEnter } from '@commonplace/slides/builds'
import { lineUp, spaceOut, snapTo } from '@commonplace/slides/arrange'
import { openPptx, savePptx, exportPptx } from '@commonplace/slides/pptx'
import { openOdp, saveOdp, exportOdp } from '@commonplace/slides/odp'

const clone = (d) => { const n = new Y.Doc(); Y.applyUpdate(n, Y.encodeStateAsUpdate(d)); return n }
const box = (id, x, y, w = 100, h = 50) => ({ id, x, y, w, h })
const say = (d, s, id, lines) => { const t = slideMap(d, s).get('elements').get(id).get('text'); t.delete(0, t.length); t.insert(0, lines.map((l) => { const p = new Y.XmlElement('paragraph'); p.insert(0, [new Y.XmlText(l)]); return p })) }

test('lining up, spacing out and holding on', () => {
  const list = [box('a', 10, 10), box('b', 300, 80, 50), box('c', 200, 300)]
  assert.deepEqual([...lineUp(list, 'right')], [['a', { x: 250 }], ['b', { x: 300 }], ['c', { x: 250 }]])
  assert.deepEqual([...lineUp([box('a', 10, 10)], 'center')], [['a', { x: 430 }]], 'one alone goes by the slide')
  const out = spaceOut([box('a', 0, 0), box('b', 110, 0), box('c', 500, 0)], 'x')
  assert.deepEqual([...out].map(([id, p]) => [id, p.x]), [['a', 0], ['b', 250], ['c', 500]])
  assert.equal(spaceOut(list.slice(0, 2), 'x').size, 0)
  const s = snapTo(box('m', 303, 200), [box('b', 300, 80)], 6)
  assert.deepEqual([s.dx, s.dy], [-3, 0])
  assert.deepEqual(s.lines, [{ axis: 'x', at: 300, from: 80, to: 250 }])
  assert.equal(snapTo(box('m', 430 + 4, 111), [], 6).dx, -4, 'the middle of the slide')
  const between = snapTo(box('m', 203, 0), [box('l', 0, 7), box('r', 400, 7)], 5)
  assert.equal(between.dx, -3, 'the same gap on both sides')
  assert.equal(between.lines.filter((l) => l.axis === 'y').length >= 2, true)
  assert.deepEqual(snapTo(box('m', 303, 200), [box('b', 300, 80)], 0).lines, [])
})

test('boxes copied to another presentation', () => {
  const [a, b] = [new Y.Doc(), new Y.Doc()]
  initSlides(a); initSlides(b)
  const [s] = slideIds(a)
  const t = addText(a, s, { text: 'Hello' })
  say(a, s, t, ['Hello', 'there'])
  const held = copyElements(a, s, [t])
  deleteElement(a, s, t)
  const to = slideIds(b)[0]
  const [one] = pasteElements(b, to, held)
  const [two] = pasteElements(b, to, held, { dx: 16, dy: 16 })
  const at = (id) => readSlide(b, to).elements.find((e) => e.id === id)
  assert.equal(plainText(at(one).text), 'Hello\nthere')
  assert.equal(at(two).x - at(one).x, 16)
  assert.ok(at(two).z > at(one).z)
})

function animated () {
  const d = new Y.Doc()
  initSlides(d)
  const s = addSlide(d, { layout: 'blank' })
  const a = addText(d, s, {})
  say(d, s, a, ['One', 'Two', 'Three'])
  const b = addShape(d, s, {})
  const c = addShape(d, s, { shape: 'ellipse', x: 600 })
  return { d, s, a, b, c }
}

test('animations: turns, together, line by line, earlier and later', () => {
  const { d, s, a, b, c } = animated()
  setEnter(d, s, [a, b, c], { how: 'fade' })
  setEnter(d, s, [a], { lines: true })
  setEnter(d, s, [c], { with: true, how: 'grow' })
  const said = () => stepsOf(readSlide(d, s)).map((step) => step.map((p) => `${{ [a]: 'a', [b]: 'b', [c]: 'c' }[p.id]}${p.line ?? ''}`).join('+'))
  assert.deepEqual(said(), ['a0', 'a1', 'a2', 'b+c'])
  assert.deepEqual([...turnsOf(readSlide(d, s)).values()], [[1], [4], [4]])
  moveEnter(d, s, b, -1)
  assert.deepEqual(said(), ['b', 'a0', 'a1', 'a2+c'])
  setEnter(d, s, [a], { how: null })
  assert.deepEqual(said(), ['b+c'])
})

const FILES = [['PowerPoint', exportPptx, openPptx, savePptx, true], ['OpenDocument', exportOdp, openOdp, saveOdp, false]]
for (const [name, make, open, save, lines] of FILES) {
  test(`animations in ${name} files`, async () => {
    const { d, s, a, b, c } = animated()
    setEnter(d, s, [a, b, c], { how: 'rise' })
    if (lines) setEnter(d, s, [a], { lines: true })
    setEnter(d, s, [c], { with: true, how: 'wipe' })
    const bytes = await make(d)
    const base = new Y.Doc()
    const { left } = await open(base, bytes)
    assert.deepEqual(left, [])
    const id = slideIds(base)[1]
    const said = (doc) => stepsOf(readSlide(doc, id)).map((step) => step.map((p) => `${p.how}${p.line ?? ''}`).join('+'))
    const whole = await JSZip.loadAsync(bytes)
    if (!lines) assert.match(await whole.file('content.xml').async('string'), /xmlns:anim=/)
    const all = lines ? ['rise0', 'rise1', 'rise2', 'rise+wipe'] : ['rise', 'rise+wipe']
    assert.deepEqual(said(base), all)
    assert.equal(await save(bytes, base, clone(base)), bytes, 'untouched: the same bytes')
    // Something else changes: the animations are as they were.
    const now = clone(base)
    const boxes = readSlide(now, id).elements
    updateElement(now, id, boxes[1].id, { x: 5 })
    const again = new Y.Doc()
    await open(again, await save(bytes, base, now))
    assert.deepEqual(said(again), all)
    // One goes, one's changed, and a new box gets one.
    setEnter(now, id, [boxes[0].id], { how: null })
    setEnter(now, id, [boxes[2].id], { how: 'appear', with: false })
    const fresh = addShape(now, id, { x: 1 })
    setEnter(now, id, [fresh], { how: 'grow' })
    const third = new Y.Doc()
    const saved = await save(bytes, base, now)
    await open(third, saved)
    assert.deepEqual(said(third), ['rise', 'appear', 'grow'])
    // And none left.
    const none = clone(third)
    setEnter(none, id, readSlide(none, id).elements.map((e) => e.id), { how: null })
    const last = new Y.Doc()
    const plain = await save(saved, third, none)
    await open(last, plain)
    assert.deepEqual(said(last), [])
    const zip = await JSZip.loadAsync(plain)
    for (const f of Object.keys(zip.files).filter((x) => /slides\/slide\d+\.xml$|^content\.xml$/.test(x))) assert.doesNotMatch(await zip.file(f).async('string'), /spTgt|targetElement/)
    assert.equal(readEnter(readSlide(last, id).elements[0]), null)
  })
}

for (const [name, make, open, save, whole] of FILES) {
  test(`emphasis, paths and exits in ${name} files`, async () => {
    const { d, s, a, b, c } = animated()
    setAct(d, s, [a], 'exit', { how: 'shrink' })
    setAct(d, s, [b], 'stress', { how: 'spin' })
    setAct(d, s, [b], 'travel', { how: 'move', x: 240, y: -120, bend: whole ? 60 : 0, with: true })
    setAct(d, s, [c], 'enter', { how: 'fade' })
    setAct(d, s, [c], 'exit', { how: 'vanish' })
    const said = (doc, id) => stepsOf(readSlide(doc, id)).map((step) => step.map((p) => [p.kind, p.how, ...(p.kind === 'travel' ? [p.x, p.y, p.bend] : [])].join(' ')).join(' + '))
    const all = ['exit shrink', `stress spin + travel move 240 -120 ${whole ? 60 : 0}`, 'enter fade', 'exit vanish']
    assert.deepEqual(said(d, s), all)
    const bytes = await make(d)
    const base = new Y.Doc()
    const { left } = await open(base, bytes)
    assert.deepEqual(left, [])
    const id = slideIds(base)[1]
    assert.deepEqual(said(base, id), all)
    assert.equal(await save(bytes, base, clone(base)), bytes)
    const now = clone(base)
    setAct(now, id, [readSlide(now, id).elements[0].id], 'exit', { how: null })
    const again = new Y.Doc()
    await open(again, await save(bytes, base, now))
    assert.deepEqual(said(again, id), all.slice(1))
  })
}

test('where a box is along its way', () => {
  const way = { x: 200, y: 0, bend: 80 }
  assert.deepEqual([alongWay(way, 0), alongWay(way, 1)], [{ x: 0, y: 0 }, { x: 200, y: 0 }])
  assert.equal(alongWay(way, 0.5).x, 100)
  assert.equal(Math.abs(alongWay(way, 0.5).y), 40)
})

test('masters: once for many slides, and in PowerPoint files', async () => {
  const d = new Y.Doc()
  initSlides(d)
  const [one] = slideIds(d)
  const two = addSlide(d)
  const m = makeMaster(d, one)
  assert.deepEqual(slidesOn(d, m), [one, two])
  const logo = addShape(d, m, { x: 800, y: 20, w: 100, h: 40, fill: '#b4532a' })
  slideMap(d, m).set('bg', '#f3e6cf')
  assert.deepEqual([one, two].map((id) => [readSlide(d, id).bg, readSlide(d, id).backdrop[0].id]), [['#f3e6cf', logo], ['#f3e6cf', logo]])
  const three = addSlide(d, { after: two })
  assert.equal(masterOf(d, three), m, 'a new one is like the one before it')
  setMaster(d, [two], null)
  assert.deepEqual([readSlide(d, two).bg, readSlide(d, two).backdrop], ['#f3e6cf', []])

  const bytes = await exportPptx(d)
  const base = new Y.Doc()
  await openPptx(base, bytes)
  const [a, b, c] = slideIds(base)
  assert.deepEqual([a, b, c].map((id) => readSlide(base, id).backdrop.map((e) => [e.x, e.y, e.fill])), [[[800, 20, '#b4532a']], [], [[800, 20, '#b4532a']]])
  const zip = await JSZip.loadAsync(bytes)
  const layouts = Object.keys(zip.files).filter((x) => /^ppt\/slideLayouts\/[^/]+\.xml$/.test(x))
  assert.ok(layouts.length >= 5 && layouts.length <= 6, 'one for each layout it was put behind')

  // Edited in the file it came from: what was behind becomes a master.
  const now = clone(base)
  const own = makeMaster(now, a)
  assert.deepEqual(slidesOn(now, own), [a, c])
  updateElement(now, own, readSlide(now, own).elements[0].id, { fill: '#2f6b4f' })
  const saved = await savePptx(bytes, base, now)
  const again = new Y.Doc()
  await openPptx(again, saved)
  assert.deepEqual([a, b, c].map((id) => readSlide(again, id).backdrop.map((e) => e.fill)), [['#2f6b4f'], [], ['#2f6b4f']])
  // And changed again: in the same layouts, not in new ones.
  const more = clone(now)
  updateElement(more, own, readSlide(more, own).elements[0].id, { fill: '#8a5a83' })
  const twice = await savePptx(saved, now, more)
  const count = async (x) => Object.keys((await JSZip.loadAsync(x)).files).filter((f) => f.startsWith('ppt/slideLayouts/')).length
  assert.equal(await count(twice), await count(saved))
  const last = new Y.Doc()
  await openPptx(last, twice)
  assert.equal(readSlide(last, c).backdrop[0].fill, '#8a5a83')
  deleteMaster(more, own)
  assert.deepEqual([masters(more), readSlide(more, a).backdrop], [[], []])
})
