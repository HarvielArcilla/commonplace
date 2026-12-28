// What can be made of shapes in commonDesign: curves through points, lines of
// many kinds, paths changed, and pictures as shapes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { addShape, readShape, updateShape } from '@commonplace/whiteboard/model'
import { addPathLike, setPath, readyShapes } from '@commonplace/design/model'
import { cornersOf, fitted } from '@commonplace/design/fit'
import { headsOf, HEADS, PROFILES, ribbonD, trace, tracesOf } from '@commonplace/design/lines'
import { asOne, backwards, blended, grown, joinedUp, outlined, rounded, simplified, smoothed } from '@commonplace/design/ops'
import { newNode, nodesBox, nodesOf, onCanvas, outlineOf, partsOf, pathFields } from '@commonplace/design/path'
import { frameSvg, PATTERNS, shapeSvg, stopsOf } from '@commonplace/design/render'
import { traced } from '@commonplace/design/trace'

const measure = (t, size) => t.length * size * 0.5
const circle = (n, r = 50) => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * 2 * Math.PI) * r, Math.sin((i / n) * 2 * Math.PI) * r])
const rect = (more) => ({ id: 'r', type: 'rect', x: 0, y: 0, w: 100, h: 60, color: '#336699', ...more })
const path = (points, open, more = {}) => ({ id: 'p', ...pathFields(points.map(([x, y], i) => newNode(0, i, x, y)), open), color: '#336699', ...more })
const boxed = (nodes, open = false) => { const b = nodesBox(nodes, open); return [b.x, b.y, b.x + b.w, b.y + b.h].map((n) => Math.round(n)) }
const area = (nodes) => Math.abs(partsOf(nodes).reduce((t, list) => { const { points } = trace(list, false); return t + points.reduce((n, p, i) => { const q = points[(i + 1) % points.length]; return n + (p[0] * q[1] - q[0] * p[1]) / 2 }, 0) }, 0))

test('few curves through many points, near all of them', () => {
  const points = circle(200)
  const nodes = fitted(points, { closed: true, within: 0.3 })
  assert.ok(nodes.length >= 2 && nodes.length <= 8, `${nodes.length} points`)
  for (const [x, y] of trace(nodes, false).points) assert.ok(Math.abs(Math.hypot(x, y) - 50) < 0.6)
  // A square's corners stay corners, and its sides straight.
  const square = [...Array(80)].map((_, i) => [[i % 20 * 5, 0], [100, i % 20 * 5], [100 - i % 20 * 5, 100], [0, 100 - i % 20 * 5]][Math.floor(i / 20)])
  const corners = cornersOf(square, true, 50, 2)
  assert.deepEqual(corners, [0, 20, 40, 60])
  const four = fitted(square, { closed: true, within: 0.5, corners })
  assert.equal(four.length, 4)
  assert.ok(four.every((n) => !n.ix && !n.iy && !n.ox && !n.oy))
  assert.deepEqual(fitted([[1, 1], [1, 1]]), [])
  assert.equal(fitted([[0, 0], [10, 0]]).length, 2)
})

test('every width and every end draws, for every kind of line', () => {
  const lines = [{ id: 'l', type: 'line', x: 10, y: 10, w: 90, h: -40, color: '#111111' }, { id: 'q', type: 'pen', x: 0, y: 0, points: [0, 0, 20, 10, 40, 5, 80, 30], color: '#111111' }, path([[0, 0], [50, 50], [100, 0]], true, { stroke: '#111111', color: 'none' })]
  for (const s of lines) {
    for (const [profile] of PROFILES.slice(1)) {
      const svg = shapeSvg({ ...s, profile, strokeWidth: 12 }, { measure })
      assert.match(svg, /<path d="M[^"]+Z" fill="#111111"/, `${s.type} ${profile}`)
      assert.doesNotMatch(svg, /NaN|undefined/)
    }
    for (const [how] of HEADS.slice(1)) assert.equal(headsOf({ ...s, headStart: how, headEnd: how }, 3).length, 2, how)
  }
  assert.deepEqual(headsOf({ ...rect(), headEnd: 'arrow' }, 3), [], 'nothing at the end of what has none')
  assert.equal(ribbonD(lines[0], 0), '')
  // Drawn halfway: half as long.
  const half = [...ribbonD({ ...lines[0], profile: 'swell', h: 0 }, 10, 0, 0.5).matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[1]))
  assert.equal(Math.max(...half), 55)
})

test('gradients of many colors, patterns, dashes of one’s own, and words along a line', () => {
  const g = rect({ fillStyle: 'line', color2: '#ffffff', stops: [[1, '#0000ff'], [0, '#ff0000'], [0.5, '#00ff00'], ['x', 1], [2, 'url(x)']] })
  assert.deepEqual(stopsOf(g).map((s) => s[1]), ['#ff0000', '#00ff00', '#0000ff'])
  assert.equal(shapeSvg(g, { measure }).split('<stop').length, 4)
  assert.deepEqual(stopsOf(rect({ color2: '#ffffff', stops: [[0, '#000000']] })), [[0, '#336699'], [1, '#ffffff']])
  for (const [pattern] of PATTERNS) assert.match(shapeSvg(rect({ fillStyle: 'pattern', color2: '#ffffff', pattern }), { measure }), /<pattern id="fill-r"[^>]*>.*#ffffff/)
  assert.match(shapeSvg(rect({ fillStyle: 'pattern', color2: '#ffffff', pattern: 'constructor' }), { measure }), /<pattern/)
  assert.match(shapeSvg(rect({ stroke: '#000000', strokeWidth: 2, dash: 'own', dashOn: 5, dashOff: 1 }), { measure }), /stroke-dasharray="10 2"/)
  const svg = shapeSvg({ ...rect(), type: 'ellipse', along: 'Round & round', size: 12 }, { measure })
  assert.match(svg, /<textPath href="#way-r"[^>]*>Round &amp; round<\/textPath>/)
  assert.doesNotMatch(svg, /NaN|undefined/)
})

test('a path with fewer points, rounder corners, larger, and its line as a shape', () => {
  const many = path(circle(120, 80), false)
  const few = simplified(many, 0.8)
  assert.ok(few.length < 12)
  assert.deepEqual(boxed(few), [-80, -80, 80, 80])
  assert.equal(simplified({ ...rect(), type: 'rect' }, 1).length, 4, 'corners stay')
  assert.ok(smoothed(rect(), 1).every((n) => n.ox || n.oy))
  assert.deepEqual(smoothed(path([[0, 0], [50, 50], [100, 0]], true), 1).map((n) => Boolean(n.ox)), [false, true, false], 'the ends of an open one stay')

  const soft = rounded(path([[0, 0], [100, 0], [100, 60], [0, 60]], false), 10)
  assert.equal(soft.length, 8)
  assert.ok(Math.abs(area(soft) - (6000 - (4 - Math.PI) * 100)) < 2)
  assert.equal(rounded(path([[0, 0], [100, 0], [100, 60]], true), 10).length, 4, 'the ends of an open one stay')

  assert.deepEqual(boxed(grown(rect(), 10)), [-10, -10, 110, 70])
  assert.ok(Math.abs(area(grown(rect(), 10)) - (6000 + 3200 + Math.PI * 100)) < 25)
  assert.deepEqual(boxed(grown(rect(), -10)), [10, 10, 90, 50])
  assert.deepEqual(grown(rect(), -40), [], 'nothing left')

  const ring = outlined(rect({ strokeWidth: 10 }), 10)
  assert.deepEqual(boxed(ring), [-5, -5, 105, 65])
  assert.equal(partsOf(ring).length, 2, 'with a hole in it')
  const bar = outlined({ id: 'l', type: 'line', x: 0, y: 0, w: 100, h: 0, cap: 'butt' }, 10)
  assert.ok(Math.abs(area(bar) - 1000) < 5)
  // Crossing itself, it's still one shape without a hole where it crosses.
  const eight = outlined(path([[0, 0], [100, 60], [100, 0], [0, 60]], true), 12)
  assert.ok(eight.length > 6 && area(eight) > 2500)
  assert.deepEqual(boxed(grown(rect({ turn: 90 }), 0)), [20, -20, 80, 80], 'where it is, turned')
})

test('pieces that overlap are one, and a hole stays a hole', () => {
  const square = (part, x, y, r, back = false) => { const list = [[x, y], [x + r, y], [x + r, y + r], [x, y + r]]; return (back ? list.reverse() : list).map(([a, b], i) => newNode(part, i, a, b)) }
  assert.equal(area(asOne([...square(0, 0, 0, 20), ...square(1, 10, 10, 20)])), 700)
  const ring = asOne([...square(0, 0, 0, 30), ...square(1, 10, 10, 10, true)])
  assert.equal(partsOf(ring).length, 2)
})

test('two paths as one, and one the other way', () => {
  const [a, b] = [path([[0, 0], [50, 0]], true), path([[100, 0], [52, 0]], true)]
  assert.deepEqual(joinedUp(a, b).map((n) => n.x), [0, 50, 52, 100])
  assert.deepEqual(joinedUp(a, path([[50, 0], [50, 50]], true)).map((n) => [n.x, n.y]), [[0, 0], [50, 0], [50, 50]], 'one point where they touch')
  assert.deepEqual(backwards(onCanvas(a)).map((n) => [n.order, n.x]), [[0, 50], [1, 0]])
})

test('steps from one shape to another', () => {
  const steps = blended(rect({ color: '#000000', opacity: 1 }), rect({ x: 200, w: 200, color: '#ffffff', opacity: 0 }), 3)
  assert.deepEqual(steps.map(({ look }) => [look.x, look.w, look.color, look.opacity]), [[50, 125, '#404040', 0.75], [100, 150, '#808080', 0.5], [150, 175, '#bfbfbf', 0.25]])
  const [mid] = blended(rect({ w: 100, h: 100 }), { id: 'e', type: 'ellipse', x: 0, y: 0, w: 100, h: 100, color: '#ffffff' }, 1)
  assert.deepEqual(boxed(mid.nodes), [0, 0, 100, 100])
  const a = area(mid.nodes)
  assert.ok(a > 7900 && a < 9900, `between a circle and a square: ${a}`)
})

test('a shape becomes a path in its place, and copies look like it', () => {
  const d = new Y.Doc()
  const pen = addShape(d, { type: 'pen', x: 0, y: 0, points: [0, 0, 10, 10, 30, 0], color: '#aa0000' })
  assert.ok(setPath(d, pen, simplified(readShape(d, pen), 1), true))
  const s = readShape(d, pen)
  assert.deepEqual([s.type, s.stroke, s.color, s.open, s.points], ['path', '#aa0000', 'none', true, undefined])
  const was = nodesOf(s).length
  setPath(d, pen, outlineOf(rect()), false)
  assert.equal(nodesOf(readShape(d, pen)).length, 4, `not the ${was} from before too`)
  assert.equal(setPath(d, pen, [], false), false)
  updateShape(d, pen, { color: '#00aa00', profile: 'brush' })
  const like = readShape(d, addPathLike(d, readShape(d, pen), outlineOf(rect({ x: 50 })), false, { color: '#0000aa' }))
  assert.deepEqual([like.color, like.profile, like.x], ['#0000aa', 'brush', 50])
  const f = addShape(d, { type: 'frame', x: -10, y: -10, w: 300, h: 200, color: '#ffffff' })
  assert.doesNotMatch(frameSvg(readyShapes(d, undefined, measure), f, { measure }), /NaN|undefined/)
  assert.equal(tracesOf({ type: 'text' }).length, 0)
})

test('a picture as shapes: its colors, its areas and the holes in them', () => {
  const [w, h] = [120, 90]
  const px = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const r = Math.hypot(x - 60, y - 45)
      const c = r < 12 ? [250, 250, 250] : r < 32 ? [200, 30, 30] : [250, 250, 250]
      const noise = ((x * 7 + y * 13) % 5) - 2
      px.set([...c.map((n) => n + noise), x < 4 ? 0 : 255], (y * w + x) * 4)
    }
  }
  const shapes = traced(px, w, h, { colors: 4, detail: 0.6 })
  assert.equal(shapes.length, 2, shapes.map((s) => `${s.color} ${s.area}`).join())
  const [white, red] = shapes
  assert.match(red.color, /^#c[0-9a-f]1[0-9a-f]1|^#c[0-9a-f][12]/)
  assert.deepEqual([partsOf(white.nodes).length, partsOf(red.nodes).length], [3, 2], 'round the outside, the hole, and what’s in it')
  assert.ok(Math.abs(area(red.nodes) - Math.PI * (32 * 32 - 12 * 12)) < 120, `${area(red.nodes)}`)
  assert.deepEqual(boxed(white.nodes), [4, 0, 120, 90], 'to the edge, and not where it’s see-through')
  assert.ok(red.nodes.length < 24, `${red.nodes.length} points`)
  assert.deepEqual(traced(new Uint8ClampedArray(400), 10, 10), [])
})
