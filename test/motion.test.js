// Designs that move (design/motion.js), and values over time (core/moments).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { addShape, readShape, updateShape } from '@commonplace/whiteboard/model'
import { copyShapes, readyShapes, removeShapes } from '@commonplace/design/model'
import { COMES, GOES, KEEPS_ON, MOTION, alongPath, comeIn, giveMotion, goOut, keepOn, movesOn, movingAt, reachOf, readMotion, reverse, setLasts, setMove, shiftAll, shiftMoves, takeMotion } from '@commonplace/design/motion'
import { between, put, similar, through, undone } from '@commonplace/core/matrix'
import { drawnBox, frameSvg, piecesSvg, shapeSvg } from '@commonplace/design/render'
import { packFrame, openFrame } from '@commonplace/design/still'
import { makeBook, mastersIn, pagesIn } from '@commonplace/design/book'
import { addColor } from '@commonplace/design/colors'
import { makeComponent, addInstance, settle, placed } from '@commonplace/design/model'
import { addOver, keepDrawing, readDrawing, readOvers, removeOver, SECOND } from '@commonplace/video/model'
import { EASES, asCurve, curveOf, eased, valueAt } from '@commonplace/core/moments'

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

test('matrices: there, back, and from three points to three others', () => {
  const m = similar({ x: 5, y: -3, k: 2, turn: Math.PI / 2 }, 10, 10)
  assert.deepEqual(round(put(m, [10, 10])), [15, 7], 'about its own middle')
  assert.deepEqual(round(put(m, [11, 10])), [15, 9])
  assert.deepEqual(round(through(undone(m), m)), [1, 0, 0, 1, 0, 0])
  const three = [[0, 0], [3, 1], [1, 4]]
  assert.deepEqual(round(between(three, three.map((p) => put(m, p)))), round(m))
  assert.equal(undone([0, 0, 0, 0, 1, 1]), null)
})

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
  assert.deepEqual(put(undone(m), [q.x, q.y]).map(Math.round), [210, 160])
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
    const [x] = [at(y, f, 0).get(['write', 'letters'].includes(how) ? b : a)]
    assert.ok(x.moved || x.drawn === 0 || x.written === 0 || x.arrived === 0, `${how}: not there yet at the start`)
  }
  for (const [how] of GOES) {
    const { y, f, a, b } = design()
    goOut(y, f, [a, b], how)
    assert.ok([...at(y, f, 0).values()].every((s) => !s.moved && !(s.drawn < 1)), `${how}: home at the start`)
    const s = at(y, f, 2000).get(['write', 'letters'].includes(how) ? b : a)
    assert.ok(s.moved || s.drawn === 0 || s.written === 0 || s.arrived === 0, `${how}: gone by the end`)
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

const spot = (x, m) => [m[0] * x[0] + m[2] * x[1] + m[4], m[1] * x[0] + m[3] * x[1] + m[5]].map(Math.round)

test('a curve of its own, by its handles', () => {
  const straight = asCurve([0.25, 0.25, 0.75, 0.75])
  for (const p of [0, 0.2, 0.5, 0.9, 1]) assert.ok(Math.abs(eased(straight, p) - p) < 0.001)
  assert.ok(eased('curve:0.3,1.6,0.6,1', 0.5) > 1, 'it can go past where it’s going')
  assert.deepEqual(curveOf('curve:0.3,-0.2,0.6,1'), [0.3, -0.2, 0.6, 1])
  for (const bad of ['curve:2,0,0,1', 'curve:a', 'curve:0,0,1', 'smooth']) assert.equal(curveOf(bad), null)
  const { y, f, a } = design()
  setMove(y, a, 'x', 0, 0, 'curve:0.9,0,1,0.1'); setMove(y, a, 'x', 1000, 100)
  assert.ok(at(y, f, 500).get(a).moved.m[4] < 20)
})

test('through its places in one curve, and through each of them', () => {
  const keys = [0, 100, 0].map((value, i) => ({ at: i * 100, value, ease: 'even' }))
  for (const k of keys) assert.equal(valueAt(keys, k.at, true), k.value)
  assert.ok(valueAt(keys, 60, true) > valueAt(keys, 60), 'rounder than straight')
})

test('what follows another goes where that one goes, and shows by itself', () => {
  const { y, f, a, b } = design()
  updateShape(y, b, { follows: a })
  setMove(y, a, 'turn', 0, 90); setMove(y, a, 'show', 0, 0)
  const m = at(y, f, 0).get(b).moved
  assert.deepEqual(spot([250, 270], m.m), [150, 170], 'round the middle of what it follows')
  assert.equal(m.show, 1)
  setMove(y, b, 'x', 0, 10)
  assert.deepEqual(spot([250, 170], at(y, f, 0).get(b).moved.m), [250, 180], 'and has moves of its own, from there')
  updateShape(y, a, { follows: b }) // (round in a circle)
  assert.equal(at(y, f, 0).size, 3)
  const [copyA] = copyShapes(y, [a, b])
  const ids = [...at(y, f, 0).keys()].filter((id) => ![f, a, b].includes(id))
  assert.ok(ids.includes(readShape(y, copyA).follows), 'copied together, they follow each other')
})

test('along a path, and turned with it', () => {
  const { y, f, a } = design()
  const way = addShape(y, { type: 'line', x: 200, y: 400, w: 0, h: 100, parent: f, color: '#000000' })
  updateShape(y, a, { rides: way, faces: true })
  setMove(y, a, 'ride', 0, 0, 'even'); setMove(y, a, 'ride', 1000, 1)
  assert.deepEqual(spot([250, 170], at(y, f, 0).get(a).moved.m), [200, 400])
  assert.deepEqual(spot([250, 170], at(y, f, 500).get(a).moved.m), [200, 450])
  assert.deepEqual(spot([260, 170], at(y, f, 500).get(a).moved.m), [200, 460], 'pointing the way it goes')
  const round = alongPath({ type: 'ellipse', x: 0, y: 0, w: 100, h: 100 }, 0.5)
  assert.ok(Math.abs(Math.hypot(round.x - 50, round.y - 50) - 50) < 0.5)
  assert.equal(alongPath({ type: 'line', x: 0, y: 0, w: 0, h: 0 }, 0.5), null)
})

test('it’s only there from when it begins to when it ends', () => {
  const { y, f, a } = design()
  updateShape(y, a, { begins: 500, ends: 1000 })
  assert.deepEqual([0, 500, 999, 1000].map((t) => at(y, f, t).get(a).moved?.show ?? 1), [0, 1, 1, 0])
  updateShape(y, a, { begins: null, ends: null })
  assert.equal(at(y, f, 0).get(a).moved, undefined)
})

test('wandering is the same each time, stays near, and ends where it began', () => {
  const { y, f, a, b } = design()
  for (const id of [a, b]) updateShape(y, id, { sway: 20, swayPace: 3 })
  const where = (id, t) => at(y, f, t).get(id).moved?.m.slice(4) || [0, 0]
  const all = Array.from({ length: 41 }, (_, i) => where(a, i * 50))
  assert.deepEqual(all[0].map(Math.round), all[40].map(Math.round))
  assert.ok(all.every(([x, z]) => Math.abs(x) <= 20 && Math.abs(z) <= 20) && new Set(all.map(String)).size > 30)
  assert.deepEqual(where(a, 730), where(a, 730))
  assert.notDeepEqual(where(a, 730), where(b, 730))
})

test('how it looks can change: over what it is, and only while it does', () => {
  const { y, f, a } = design()
  setMove(y, a, 'blur', 0, 0, 'even'); setMove(y, a, 'blur', 1000, 10); setMove(y, a, 'radius', 0, 8)
  const s = at(y, f, 500).get(a)
  assert.deepEqual([s.blur, s.radius, s.color], [5, 8, '#336699'])
  assert.notEqual(s.look, at(y, f, 600).get(a).look)
  assert.equal(at(y, f, 1200).get(a).look, at(y, f, 1500).get(a).look)
})

test('a copy of a component that moves has a time of its own', () => {
  const { y, f, a } = design()
  const c = makeComponent(y, [a])
  const part = [...readyShapes(y, undefined, measure)].find((s) => s.parent === c).id
  updateShape(y, c, { lasts: 1000 })
  setMove(y, part, 'x', 0, 0, 'even'); setMove(y, part, 'x', 1000, 100)
  const one = addInstance(y, c, { x: 100, y: 50, parent: f })
  const copy = one || [...readyShapes(y, undefined, measure)].find((s) => s.type === 'instance').id
  if (readShape(y, copy).parent !== f) updateShape(y, copy, { parent: f })
  const x = (t) => at(y, f, t).get(copy).inner.find((s) => s.id === part).moved?.m[4] || 0
  assert.deepEqual([0, 500, 1250].map(x).map(Math.round), [0, 50, 25], 'again and again')
  const all = readyShapes(y, undefined, measure)
  const reach = reachOf(all.find((s) => s.id === copy), all, readMotion(y), (s) => s)
  assert.ok(reach.x < 100 && reach.x + reach.w >= 300 && reach.x + reach.w < 320, 'and it reaches out of its box')
  updateShape(y, copy, { playFrom: 500, playPace: 2 })
  assert.deepEqual([250, 750].map(x).map(Math.round), [0, 50])
  assert.ok(movesOn(readyShapes(y, undefined, measure), readMotion(y))(f))
  const still = openFrame(packFrame(y, f, measure).bytes)
  assert.ok(movesOn(readyShapes(still.ydoc, undefined, measure), readMotion(still.ydoc))(still.frame), 'and takes it along')
  still.ydoc.destroy()
})

test('shown only where another shape is', () => {
  const { y, f, a, b } = design()
  updateShape(y, b, { matte: a })
  const shapes = readyShapes(y, undefined, measure)
  const svg = (how) => { updateShape(y, b, { matteHow: how }); return frameSvg(readyShapes(y, undefined, measure), f, { measure }) }
  assert.equal(shapes.find((s) => s.id === a).mattes, true)
  assert.match(svg('shape'), /<mask [^>]*mask-type:alpha/)
  assert.match(svg('light'), /mask-type:luminance/)
  assert.match(svg('outside'), /<filter [^>]*-f"/)
  assert.equal(svg('shape').split('#336699').length, 2, 'what it’s seen through is only drawn in the mask')
  assert.equal(shapeSvg(shapes.find((s) => s.id === a), { measure, exporting: true }), '')
  updateShape(y, a, { matte: b }) // (each through the other)
  assert.ok(svg('shape'))
})

test('words that come in letter by letter, and lines drawn from both ends', () => {
  const { y, f, a, b } = design()
  setMove(y, b, 'letters', 0, 0, 'even'); setMove(y, b, 'letters', 1000, 1)
  const words = (t) => shapeSvg({ ...at(y, f, t).get(b), moved: null }, { measure })
  assert.equal(words(0).includes('<text'), false)
  assert.ok(words(500).split('<text').length > 3)
  assert.equal(words(1000).split('<text').length, 2, 'all there: one piece again')
  updateShape(y, a, { stroke: '#000000', strokeWidth: 2 })
  setMove(y, a, 'from', 0, 0.25); setMove(y, a, 'draw', 0, 0.75)
  assert.match(shapeSvg({ ...at(y, f, 0).get(a), moved: null }, { measure }), /stroke-dasharray="0.5 1" stroke-dashoffset="-0.25"/)
})

test('all that a shape does: later, the other way round, on another', () => {
  const { y, a, b } = design()
  setMove(y, a, 'x', 100, 5, 'in'); setMove(y, a, 'x', 600, 50); updateShape(y, a, { ends: 1500, sway: 4 })
  const times = (id, what = 'x') => readMotion(y).get(id)[what].map((k) => [k.at, k.value, k.ease])
  shiftAll(y, readShape(y, a), 200)
  assert.deepEqual([times(a).map((k) => k[0]), readShape(y, a).begins, readShape(y, a).ends], [[300, 800], 200, 1700])
  shiftAll(y, readShape(y, a), -900)
  assert.deepEqual([times(a).map((k) => k[0]), readShape(y, a).begins], [[100, 600], 0], 'no further than the start')
  reverse(y, a)
  assert.deepEqual(times(a).map((k) => k.slice(0, 2)), [[100, 50], [600, 5]])
  assert.equal(times(a)[0][2], 'out')
  giveMotion(y, [b], takeMotion(y, readShape(y, a)))
  assert.deepEqual([times(b), readShape(y, b).sway], [times(a), 4])
})
