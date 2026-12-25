// commonSlides: lines and shapes, borders, turning, groups, slide numbers
// and hidden slides, here and in PowerPoint and OpenDocument files.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { initSlides, addSlide, addShape, addLine, addText, slideIds, readSlide, updateElement, numberSlides, numbered, hideSlide, shownSlides, groupElements, ungroupElements, withGroups, copyElements, pasteElements } from '@commonplace/slides/model'
import { SHAPES, LINES, PATHS } from '@commonplace/slides/shapes'
import { exportPptx, openPptx, savePptx } from '@commonplace/slides/pptx'
import { exportOdp, openOdp, saveOdp } from '@commonplace/slides/odp'

const deck = () => { const d = new Y.Doc(); initSlides(d); return d }
const copy = (d) => { const n = new Y.Doc(); Y.applyUpdate(n, Y.encodeStateAsUpdate(d)); return n }
const opened = async (open, bytes) => { const d = new Y.Doc(); await open(d, bytes); return d }
const on = (d, i = 0) => readSlide(d, slideIds(d)[i])
const KINDS = [['pptx', exportPptx, openPptx, savePptx], ['odp', exportOdp, openOdp, saveOdp]]

test('every shape there is to add has an outline or is drawn without one', () => {
  for (const s of [...SHAPES, ...LINES]) assert.ok(PATHS[s.shape] || ['rect', 'round', 'ellipse'].includes(s.shape), s.shape)
})

test('groups: picked together, copied as a group of their own', () => {
  const d = deck()
  const [id] = slideIds(d)
  const [a, b, c] = [1, 2, 3].map(() => addShape(d, id))
  groupElements(d, id, [a, b])
  assert.deepEqual(new Set(withGroups(on(d).elements, [a])), new Set([a, b]))
  assert.deepEqual(withGroups(on(d).elements, [c]), [c])
  const made = pasteElements(d, id, copyElements(d, id, [a, b]))
  const groups = new Set(on(d).elements.filter((e) => e.group).map((e) => e.group))
  assert.equal(groups.size, 2)
  ungroupElements(d, id, made)
  assert.deepEqual(withGroups(on(d).elements, [made[0]]), [made[0]])
})

test('slide numbers: on every slide but the title, on new ones too, and off again', () => {
  const d = deck()
  const two = addSlide(d, {})
  numberSlides(d, true)
  assert.equal(numbered(d), true)
  assert.deepEqual([0, 1].map((i) => on(d, i).elements.filter((e) => e.field === 'number').length), [0, 1])
  addSlide(d, { after: two })
  assert.equal(on(d, 2).elements.filter((e) => e.field === 'number').length, 1)
  numberSlides(d, false)
  assert.equal(numbered(d), false)
})

test('a hidden slide isn’t one of those shown', () => {
  const d = deck()
  const two = addSlide(d, {})
  hideSlide(d, two, true)
  assert.deepEqual(shownSlides(d), [slideIds(d)[0]])
  hideSlide(d, two, false)
  assert.equal(shownSlides(d).length, 2)
})

for (const [kind, make, open, save] of KINDS) {
  test(`.${kind}: lines, shapes, numbers and hidden slides go in and out`, async () => {
    const d = deck()
    const two = addSlide(d, { layout: 'blank' })
    addLine(d, two, { ends: 'end' })
    addShape(d, two, { shape: 'star5', stroke: '#9b2c2c' })
    const turned = addShape(d, two, { shape: 'rect', stroke: '#284b8c' })
    updateElement(d, two, turned, { rot: 30, strokeW: 4 })
    numberSlides(d, true)
    hideSlide(d, two, true)
    const bytes = await make(d)
    const base = await opened(open, bytes)
    const s = on(base, 1)
    assert.equal(s.hidden, true)
    assert.equal(on(base, 0).hidden, false)
    const [line, star, box, number] = s.elements
    assert.deepEqual([line.shape === 'line' || line.shape === 'drawn', line.ends, line.h <= 1], [true, 'end', true])
    assert.equal(star.shape, 'star5')
    assert.deepEqual([box.rot, Math.round(box.strokeW), box.stroke], [30, 4, '#284b8c'])
    assert.equal(number.field, 'number')
    assert.equal(await save(bytes, base, copy(base)), bytes)

    // And changed in place.
    const now = copy(base)
    updateElement(now, s.id, line.id, { ends: 'both', flip: 'v', h: 80, strokeW: 5 })
    updateElement(now, s.id, box.id, { rot: 90, stroke: '#2f6b4f' })
    hideSlide(now, s.id, false)
    const again = on(await opened(open, await save(bytes, base, now)), 1)
    assert.equal(again.hidden, false)
    const [l, , b] = again.elements
    assert.deepEqual([l.ends, l.flip, l.h, Math.round(l.strokeW)], ['both', 'v', 80, 5])
    assert.deepEqual([b.rot, b.stroke, b.x, b.y, b.w], [90, '#2f6b4f', box.x, box.y, box.w])
    const third = copy(await opened(open, bytes))
    updateElement(third, s.id, box.id, { rot: null })
    assert.equal(on(await opened(open, await save(bytes, base, third)), 1).elements[2].rot ?? 0, 0)
  })
}

test('text added beside a line keeps its place in the stack', () => {
  const d = deck()
  const [id] = slideIds(d)
  const line = addLine(d, id)
  const text = addText(d, id, {})
  assert.deepEqual(on(d).elements.slice(-2).map((e) => e.id), [line, text])
})
