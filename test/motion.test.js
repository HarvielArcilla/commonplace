// Designs that move (design/motion.js), and values over time (core/moments).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { addShape, readShape } from '@commonplace/whiteboard/model'
import { copyShapes, readyShapes, removeShapes } from '@commonplace/design/model'
import { COMES, GOES, KEEPS_ON, MOTION, back, comeIn, goOut, keepOn, movingAt, readMotion, setLasts, setMove, shiftMoves, through } from '@commonplace/design/motion'
import { drawnBox, frameSvg, piecesSvg } from '@commonplace/design/render'
import { packFrame, openFrame } from '@commonplace/design/still'
import { makeBook, mastersIn, pagesIn } from '@commonplace/design/book'
import { addColor } from '@commonplace/design/colors'
import { makeComponent, addInstance, settle, placed } from '@commonplace/design/model'
import { addOver, keepDrawing, readDrawing, readOvers, removeOver, SECOND } from '@commonplace/video/model'
import { EASES, eased, valueAt } from '@commonplace/core/moments'

const measure = (t, size) => t.length * size * 0.5
function design () {
  const y = new Y.Doc()
  const f = addShape(y, { type: 'frame', x: 100, y: 50, w: 800, h: 600, color: '#ffffff', lasts: 2000 })
  const a = addShape(y, { type: 'rect', x: 200, y: 150, w: 100, h: 40, color: '#336699', parent: f })
  const b = addShape(y, { type: 'text', x: 300, y: 300, w: 300, h: 60, text: 'Hello there', color: '#112233', size: 24, parent: f })
  return { y, f, a, b }
}
const at = (y, f, t) => new Map(movingAt(readyShapes(y, undefined, measure), readMotion(y), f, t).map((s) => [s.id, s]))
const round = (m) => m.map((n) => Math.round(n * 100) / 100)

test('every way of getting there begins and ends where it should', () => {
  for (const [e] of EASES) {
    assert.ok(Math.abs(eased(e, 0)) < 1e-9, e)
    if (e !== 'hold') assert.ok(Math.abs(eased(e, 1) - 1) < 0.002, e)
    const keys = [{ at: 0, value: 10, ease: e }, { at: 100, value: 20, ease: e }]
    assert.equal(valueAt(keys, -5), 10); assert.equal(valueAt(keys, 100), 20); assert.equal(valueAt(keys, 500), 20)
  }
  assert.equal(valueAt([{ at: 0, value: '#000000', ease: 'even' }, { at: 10, value: '#ff8040', ease: 'even' }], 5), '#804020')
})

test('moves are on top of where a shape is, and go along with it', () => {
  const { y, f, a } = design()
  setMove(y, a, 'x', 0, -100, 'even'); setMove(y, a, 'x', 1000, 0)
  setMove(y, a, 'show', 0, 0, 'even'); setMove(y, a, 'show', 1000, 1)
  assert.deepEqual(round(at(y, f, 500).get(a).moved.m), [1, 0, 0, 1, -50, 0])
  assert.equal(at(y, f, 500).get(a).moved.show, 0.5)
  assert.equal(at(y, f, 1500).get(a).moved, undefined, 'standing where it is, it’s just itself')
  setMove(y, a, 'turn', 0, 90); setMove(y, a, 'scale', 0, 2)
  const { m } = at(y, f, 0).get(a).moved
  const c = { x: 250, y: 170 }
  assert.deepEqual(round([m[0] * c.x + m[2] * c.y + m[4], m[1] * c.x + m[3] * c.y + m[5]]), [150, 170], 'turned and scaled about its middle')
  const p = { x: 210, y: 160 }
  const q = { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] }
  assert.deepEqual([Math.round(back(m, q).x), Math.round(back(m, q).y)], [210, 160])
  assert.deepEqual(through([1, 0, 0, 1, 5, 0], [2, 0, 0, 2, 1, 1]), [2, 0, 0, 2, 6, 1])
})

test('what’s in a frame inside goes along with it', () => {
  const { y, f } = design()
  const inner = addShape(y, { type: 'frame', x: 300, y: 200, w: 200, h: 200, color: '#eeeeee', parent: f })
  const dot = addShape(y, { type: 'ellipse', x: 320, y: 220, w: 20, h: 20, parent: inner })
  setMove(y, inner, 'x', 0, 40); setMove(y, dot, 'y', 0, 7); setMove(y, inner, 'show', 0, 0.5); setMove(y, dot, 'show', 0, 0.5)
  const d = at(y, f, 0).get(dot).moved
  assert.deepEqual([round(d.m).slice(4), d.show], [[40, 7], 0.25])
})

test('ready-made moves: away at the start or the end, home in between', () => {
  for (const [how] of COMES) {
    const { y, f, a, b } = design()
    comeIn(y, f, [a, b], how)
    const s = at(y, f, 2000)
    for (const id of [a, b]) assert.ok(!s.get(id).moved && (s.get(id).drawn ?? 1) === 1 && (s.get(id).written ?? 11) === 11, `${how}: home by the end`)
    const [x] = [at(y, f, 0).get(how === 'write' ? b : a)]
    assert.ok(x.moved || x.drawn === 0 || x.written === 0, `${how}: not there yet at the start`)
  }
  for (const [how] of GOES) {
    const { y, f, a, b } = design()
    goOut(y, f, [a, b], how)
    assert.ok([...at(y, f, 0).values()].every((s) => !s.moved && !(s.drawn < 1)), `${how}: home at the start`)
    const s = at(y, f, 2000).get(how === 'write' ? b : a)
    assert.ok(s.moved || s.drawn === 0 || s.written === 0, `${how}: gone by the end`)
  }
  for (const [how] of KEEPS_ON) {
    const { y, f, a } = design()
    keepOn(y, f, [a], how)
    const [first, last] = [at(y, f, 0).get(a), at(y, f, 2000).get(a)].map((s) => round(s.moved?.m || [1, 0, 0, 1, 0, 0]))
    assert.deepEqual(first.map(Math.abs), last.map(Math.abs), `${how}: ends as it began`)
  }
})

test('moments merge, move, stretch, and go along with copies', () => {
  const { y, f, a } = design()
  setMove(y, a, 'x', 500, 30)
  const z = new Y.Doc()
  Y.applyUpdate(z, Y.encodeStateAsUpdate(y))
  setMove(y, a, 'x', 500, 40); setMove(z, a, 'y', 500, 9); setMove(z, a, 'x', 900, 1)
  Y.applyUpdate(y, Y.encodeStateAsUpdate(z)); Y.applyUpdate(z, Y.encodeStateAsUpdate(y))
  assert.deepEqual([...readMotion(y)], [...readMotion(z)])
  assert.deepEqual(readMotion(y).get(a).x.map((k) => k.at), [500, 900])
  shiftMoves(y, a, 500, 700)
  assert.deepEqual([readMotion(y).get(a).x[0].at, readMotion(y).get(a).y[0].at], [700, 700])
  setLasts(y, f, 4000, [a])
  assert.deepEqual(readMotion(y).get(a).x.map((k) => k.at), [1400, 1800])
  assert.equal(readShape(y, f).lasts, 4000)
  const copies = copyShapes(y, [f])
  assert.equal(readMotion(y).size, 2)
  removeShapes(y, copies)
  assert.equal(readMotion(y).size, 1)
  assert.equal([...y.getMap(MOTION).keys()].every((k) => k.startsWith(a)), true)
})

test('drawn at a moment: moved, faded, partly written and partly drawn', () => {
  const { y, f, a, b } = design()
  const l = addShape(y, { type: 'line', x: 200, y: 500, w: 300, h: 0, color: '#000000', parent: f })
  setMove(y, a, 'x', 0, 25); setMove(y, a, 'show', 0, 0.4); setMove(y, b, 'words', 0, 0.5); setMove(y, l, 'draw', 0, 0.25); setMove(y, a, 'color', 0, '#ff0000')
  const svg = frameSvg([...at(y, f, 0).values()], f, { measure })
  assert.match(svg, /matrix\(1 0 0 1 25 0\)" opacity="0.4"/)
  assert.match(svg, />Hello </); assert.ok(!svg.includes('there'))
  assert.match(svg, /pathLength="1" stroke-dasharray="0.25 1"/)
  assert.match(svg, /#ff0000/)
  const s = readyShapes(y, undefined, measure)
  const box = drawnBox(s.find((x) => x.id === b), measure)
  assert.ok(box.x < 300 && box.w > 300)
  assert.match(piecesSvg(s, [s.find((x) => x.id === b)], box, { measure, width: 10, height: 5 }), /width="10" height="5".*Hello there/)
})

test('nothing written into it can break it', () => {
  const { y, f, a } = design()
  const m = y.getMap(MOTION)
  for (const [k, v] of [[`${a}.x.zero`, [1]], [`${a}.x.5`, 'x'], [`${a}.x.6`, [NaN]], [`${a}.constructor.5`, [1]], [`${a}.color.5`, ['url(http://x)']], [`${a}.scale.5`, [1e9, 'rocket']], ['x', 1], [`gone.x.1`, [4]], [`${f}.x.1`, [4]]]) m.set(k, v)
  assert.deepEqual(Object.keys(readMotion(y).get(a)), ['scale'])
  assert.equal(readMotion(y).get(a).scale[0].value, 20)
  assert.ok(!/NaN|url\(http/.test(frameSvg([...at(y, f, 7).values()], f, { measure })))
})

test('a frame by itself, to put in another file: just what it shows, and how it moves', () => {
  const { y, f, a, b } = design()
  const green = addColor(y, '#2f6b55', 'Ours')
  y.getMap('shapes').get(a).set('color', `use:${green}`)
  setMove(y, a, 'x', 0, -50); setMove(y, a, 'x', 500, 0)
  addShape(y, { type: 'rect', x: 5000, y: 0, w: 10, h: 10, text: 'a secret beside it' })
  const c = makeComponent(y, [addShape(y, { type: 'rect', x: 3000, y: 0, w: 40, h: 40, color: '#123456' })])
  const copy = addInstance(y, c, { x: 400, y: 400 })
  const p = packFrame(y, f, measure)
  assert.deepEqual([p.w, p.h, p.lasts], [800, 600, 2000])
  const open = openFrame(p.bytes)
  const all = readyShapes(open.ydoc, undefined, measure)
  assert.equal(all.find((s) => s.id === a).color, '#2f6b55')
  assert.equal(all.find((s) => s.id === b).text, 'Hello there')
  assert.ok(all.find((s) => s.id === copy))
  assert.ok(!JSON.stringify(all).includes('secret'))
  const svg = (doc, list) => frameSvg(movingAt(list, readMotion(doc), f, 250), f, { measure })
  assert.equal(svg(open.ydoc, all), svg(y, readyShapes(y, undefined, measure)), 'drawn alike to the letter')
  assert.equal(openFrame(new Uint8Array([9, 9, 9])), null)

  // A page takes what's on its master along.
  const z = new Y.Doc()
  makeBook(z, { w: 300, h: 400 })
  settle(z)
  addShape(z, { type: 'text', x: mastersIn(placed(z))[0].x + 20, y: 20, w: 200, h: 20, text: 'Page {page}', parent: mastersIn(placed(z))[0].id })
  const page = packFrame(z, pagesIn(placed(z))[0].id, measure)
  assert.ok(readyShapes(openFrame(page.bytes).ydoc, undefined, measure).some((s) => s.text === 'Page 1'))

  // In a video: kept while something shows it.
  const v = new Y.Doc()
  const source = keepDrawing(v, { file: 'd', frame: f, name: 'Post', at: 5, ...p })
  const [o1, o2] = [0, 1].map((n) => addOver(v, { kind: 'design', source, start: n * SECOND, in: 0, out: SECOND }))
  assert.equal(readOvers(v)[0].kind, 'design')
  assert.equal(readDrawing(v, source).lasts, 2000)
  removeOver(v, o1)
  assert.ok(readDrawing(v, source))
  removeOver(v, o2)
  assert.equal(readDrawing(v, source), null)
})
