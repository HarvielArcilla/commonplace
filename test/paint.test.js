// commonPaint (packages/paint): marks on layers, and working on pixels.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import * as p from '@commonplace/paint/model'
import { readAbr } from 'ag-psd'
import { BRUSHES, fromAbr, INK, readBrush, SETS, soundBrush, useBrush } from '@commonplace/paint/brushes'
import { fromHsv, harmony, hsvOf } from '@commonplace/paint/colors'
import { flood, toRuns, eachRun, heal, push } from '@commonplace/paint/pixels'

const sync = (a, b) => { Y.applyUpdate(b, Y.encodeStateAsUpdate(a)); Y.applyUpdate(a, Y.encodeStateAsUpdate(b)) }

test('two people painting at once', () => {
  const a = new Y.Doc()
  p.initPainting(a, { w: 800, h: 600 })
  const b = new Y.Doc()
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
  const [first] = p.layerIds(a)
  p.addMark(a, first, { t: 'stroke', brush: 'brush', color: '#112233', size: 8, points: p.packPoints([[1, 2], [30, 40]]) })
  p.addMark(b, first, { t: 'fill', color: '#ffffff', x: 0, y: 0, w: 1, h: 1, runs: '' })
  const over = p.addLayer(b, { after: first })
  p.updateLayer(b, over, { opacity: 0.5, blend: 'multiply' })
  sync(a, b)
  assert.equal(p.readLayer(a, first).marks.length, 2)
  assert.deepEqual(p.readLayers(a).map((l) => [l.id, l.opacity, l.blend]), p.readLayers(b).map((l) => [l.id, l.opacity, l.blend]))
  assert.ok(p.moveLayer(a, over, -1) && !p.moveLayer(a, over, -1))
  assert.deepEqual(p.layerIds(a), [over, first])
  const copy = p.copyLayer(a, first)
  assert.deepEqual([p.layerIds(a).indexOf(copy), p.readLayer(a, copy).marks.length], [2, 2])
  for (const id of p.layerIds(a)) p.removeLayer(a, id)
  assert.equal(p.layerIds(a).length, 1, 'there is always one')
})

test('a page is no bigger than can be painted on', () => {
  const d = new Y.Doc()
  p.initPainting(d, { w: 20000, h: 10000, paper: 'red' })
  const page = p.readPage(d)
  assert.ok(page.w <= p.MAX_SIDE && page.w * page.h <= p.MAX_PIXELS * 1.01 && Math.abs(page.w / page.h - 2) < 0.01)
  assert.equal(page.paper, null)
})

test('points are packed small, and come back', () => {
  const pts = Array.from({ length: 300 }, (_, i) => [100 + i * 0.2, 50 + Math.sin(i / 20) * 3, i / 300])
  const back = p.unpackPoints(p.packPoints(pts, 10))
  assert.ok(back.length < 160)
  assert.ok(Math.hypot(back.at(-1)[0] - pts.at(-1)[0], back.at(-1)[1] - pts.at(-1)[1]) < 0.1)
  assert.deepEqual(p.unpackPoints(p.packPoints([[-3.25, 7, 2]])), [[-3.2, 7, 1]])
})

// A picture out of letters: '.' white, anything else black.
const picture = (rows) => { const [h, w] = [rows.length, rows[0].length]; const d = new Uint8ClampedArray(w * h * 4).fill(255); rows.join('').split('').forEach((c, i) => { if (c !== '.') d.fill(0, i * 4, i * 4 + 3) }); return { d, w, h } }

test('a fill stops at lines, and is kept as runs', () => {
  const { d, w, h } = picture(['..........', '.#######..', '.#.....#..', '.#..#..#..', '.#.....#..', '.#######..', '..........'])
  const f = flood(d, w, h, 3, 3)
  const got = Array.from({ length: h }, () => Array(w).fill('.'))
  const runs = toRuns(f.mask, w, f.box, 100, 200)
  eachRun(runs, (x, y, n) => { for (let i = 0; i < n; i++) got[y - 200][x - 100 + i] = 'o' })
  // (One pixel under the line, all round, and over the dot.)
  assert.deepEqual(got.map((r) => r.join('')), ['..........', '..ooooo...', '.ooooooo..', '.ooooooo..', '.ooooooo..', '..ooooo...', '..........'])
  assert.equal(flood(d, w, h, -1, 3), null)
  const all = flood(picture(['....', '....']).d, 4, 2, 0, 0)
  let n = 0
  eachRun(toRuns(all.mask, 4, all.box), (_x, _y, k) => { n += k })
  assert.equal(n, 8)
})

test('healing takes texture from one place and color from around the spot', () => {
  const [w, h] = [24, 24]
  const spot = new Uint8ClampedArray(w * h * 4).fill(255)
  const from = new Uint8ClampedArray(w * h * 4).fill(255)
  const mask = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x
    const inside = Math.hypot(x - 12, y - 12) < 6
    spot.fill(inside ? 10 : 100 + x * 2, i * 4, i * 4 + 3) // a blot on a slope of grey
    from.fill(180 + (x + y) % 2 * 6, i * 4, i * 4 + 3)
    mask[i] = inside ? 1 : 0
  }
  heal(spot, from, mask, w, h)
  const at = (x, y) => spot[(y * w + x) * 4]
  assert.ok(Math.abs(at(12, 12) - 124) < 10, `like what’s around it (${at(12, 12)})`)
  assert.ok(at(8, 12) < at(16, 12), 'the slope goes on')
  assert.ok(Math.abs(at(12, 12) - at(13, 12)) >= 3, 'with the other’s texture')
  assert.equal(at(1, 1), 102, 'and nothing else is touched')
})

test('pushing moves what’s there along, once, and leaves the rest', () => {
  const [w, h] = [80, 60]
  const data = new Uint8ClampedArray(w * h * 4)
  const set = (x, y, c) => data.set(c, (y * w + x) * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, x < 40 ? [200, 40, 40, 255] : [0, 0, 0, 0])
  const out = push(data, w, h, [[30, 30], [52, 30]], 24, 1)
  const at = (x, y) => [...out.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)]
  assert.deepEqual(at(48, 30), [200, 40, 40, 255]) // (it went along, and brought no other color)
  assert.deepEqual(at(48, 50), [0, 0, 0, 0])
  assert.deepEqual(at(5, 5), [200, 40, 40, 255])
  assert.equal(at(70, 30)[3], 0)
  // Back again is nearly as it was; a dot, or a push right at the edge, is nothing much.
  assert.deepEqual([...push(data, w, h, [[30, 30]], 24)], [...data])
  assert.equal(push(data, w, h, [[0, 0], [-10, -20], [90, 70]], 30).length, data.length)
})

test('a piece picked up can be turned and sized about its middle', () => {
  assert.deepEqual(p.placed([0, 0, 10, 0, 10, 20, 0, 20], { dx: 5, dy: 1 }), [5, 1, 15, 1, 15, 21, 5, 21])
  assert.deepEqual(p.placed([0, 0, 10, 0, 10, 20, 0, 20], { turn: 90 }), [15, 5, 15, 15, -5, 15, -5, 5])
  assert.deepEqual(p.placed([0, 0, 10, 0, 10, 20, 0, 20], { grow: 2 }), [-5, -10, 15, -10, 15, 30, -5, 30])
})

test('a brush is kept in the painting once, named after what it says', () => {
  const [a, b] = [new Y.Doc(), new Y.Doc()]
  const id = useBrush(a, INK)
  assert.equal(useBrush(b, { ...INK, extra: 'not kept' }), id)
  assert.notEqual(useBrush(a, { ...INK, gap: 0.2 }), id)
  sync(a, b)
  assert.equal(b.getMap(BRUSHES).size, 2)
  assert.deepEqual(readBrush(b, id), soundBrush(INK))
  assert.equal(readBrush(b, 'nobody').tip, 'round', 'a stroke with a brush nobody knows is still drawn')
})

test('a brush from somebody else can’t say what can’t be drawn', () => {
  const b = soundBrush({ name: 'x'.repeat(500), tip: 'constructor', grain: '__proto__', gap: 0, count: 1e9, flow: NaN, scatter: Infinity, img: { w: 9999, h: 1, a: '' } })
  assert.deepEqual([b.name.length, b.tip, b.grain, b.gap, b.count, b.flow, b.scatter], [60, 'round', 'none', 0.02, 8, 1, 0])
  assert.equal(soundBrush({ tip: 'image', img: { w: 2, h: 2, a: 'AAAA' } }).tip, 'round', 'the picture is as big as it says')
  assert.equal(soundBrush({ tip: 'image', img: { w: 3, h: 1, a: 'AAAA' } }).tip, 'image')
  for (const s of SETS) for (const x of s.brushes) assert.deepEqual(soundBrush(x), x)
})

test('Photoshop’s brushes come in', () => {
  // The older kind: a round one, and one with a tip of its own, 4 by 2.
  const bytes = []
  const n = (v, size) => { for (let i = size - 1; i >= 0; i--) bytes.push(Math.floor(v / 256 ** i) & 255) }
  const brush = (type, fill) => { n(type, 2); const at = bytes.length; n(0, 4); fill(); const size = bytes.length - at - 4; for (let i = 0; i < 4; i++) bytes[at + i] = size >> (24 - i * 8) & 255 }
  n(1, 2); n(2, 2)
  brush(1, () => { n(0, 4); n(25, 2); n(30, 2); n(50, 2); n(45, 2); n(80, 2) })
  brush(2, () => { n(0, 4); n(10, 2); n(1, 1); for (let i = 0; i < 4; i++) n(0, 2); for (const v of [0, 0, 2, 4]) n(v, 4); n(8, 2); n(0, 1); bytes.push(0, 255, 128, 0, 0, 255, 255, 0) })
  const { brushes, left } = fromAbr(readAbr(new Uint8Array(bytes)))
  assert.equal(left, 0)
  assert.deepEqual([brushes[0].tip, brushes[0].size, brushes[0].round, brushes[0].angle, brushes[0].hard, brushes[0].gap], ['round', 30, 0.5, -45, 0.8, 0.25])
  // (Cut to where it has something.)
  assert.deepEqual([brushes[1].tip, brushes[1].img.w, brushes[1].img.h, [...Buffer.from(brushes[1].img.a, 'base64')]], ['image', 2, 2, [255, 128, 255, 255]])
  // What a newer one says about how it's used.
  const [b] = fromAbr({ samples: [], brushes: [{ name: 'Wet', shape: { type: 'computed', size: 20, angle: 0, roundness: 1, hardness: 0.5, spacingOn: true, spacing: 0.1 }, shapeDynamics: { sizeDynamics: { control: 'pen pressure', minimum: 0.2, jitter: 0.1 }, angleDynamics: { control: 'direction', jitter: 0 } }, scatter: { count: 3, scatterDynamics: { jitter: 1.5 } } }, { shape: { type: 'tips' } }] }).brushes
  assert.deepEqual([b.name, b.pressSize, b.varySize, b.follow, b.count, b.scatter], ['Wet', 0.8, 0.1, true, 3, 1.5])
})

test('a stroke keeps how a pen leaned, when it did', () => {
  assert.equal(p.packStroke([[0, 0, 0.5, 0, 0], [30, 0, 0.5, 2, 0]]).lean, undefined)
  const s = p.packStroke([[0, 0, 0.5, 40, 90], [30, 0, 0.5, 50.4, -20]])
  assert.deepEqual(p.unpackPoints(s.points, s.lean), [[0, 0, 0.5, 40, 90], [30, 0, 0.5, 50, -20]])
})

test('masks, clipping and a locked layer', () => {
  const a = new Y.Doc()
  p.initPainting(a, { w: 100, h: 80 })
  const [id] = p.layerIds(a)
  const b = new Y.Doc()
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
  // Two mask it at once: both their marks are on one mask.
  p.maskLayer(a, id); p.addMark(a, id, { t: 'clear', area: [0, 0, 1, 0, 1, 1] }, 'mask')
  p.maskLayer(b, id, [10, 10, 20, 10, 20, 20])
  sync(a, b)
  assert.deepEqual(p.readLayer(a, id).mask, p.readLayer(b, id).mask)
  assert.equal(p.readLayer(a, id).mask.length, 3)
  p.updateLayer(a, id, { lock: true })
  p.addMark(a, id, { t: 'fill', color: '#ffffff', x: 0, y: 0, w: 1, h: 1, runs: '' })
  assert.equal(p.readLayer(a, id).marks[0].within, true)
  const copy = p.readLayer(a, p.copyLayer(a, id))
  assert.deepEqual([copy.lock, copy.masked, copy.mask.length], [true, true, 3])
  p.removeMask(a, id)
  assert.deepEqual([p.readLayer(a, id).masked, p.readLayer(a, id).mask.length], [false, 0])
})

test('frames are the layers that aren’t still, with what’s clipped to them', () => {
  const l = (id, more = {}) => ({ id, hold: 1, ...more })
  const list = [l('ground', { still: true }), l('grass', { clips: true }), l('one'), l('shade', { clips: true }), l('two', { hold: 3 })]
  assert.deepEqual(p.framesOf(list), [{ id: 'one', ids: ['one', 'shade'], hold: 1 }, { id: 'two', ids: ['two'], hold: 3 }])
})

test('how it was painted: in the order it was, and each layer’s in its own', () => {
  const m = (at) => ({ t: 'fill', at })
  const steps = p.making([{ id: 'a', marks: [m(10), m(5), m(30)], mask: [m(1)] }, { id: 'b', marks: [m(20)], masked: true, mask: [m(25)] }])
  assert.deepEqual(steps.map((s) => `${s.id}${s.where[2]}${s.n}`), ['ar0', 'ar1', 'br0', 'bs0', 'ar2'])
})

test('colors that go together', () => {
  assert.deepEqual(harmony('#ff0000', 'complement'), ['#00ffff'])
  assert.deepEqual(harmony('#ff0000', 'triad'), ['#00ff00', '#0000ff'])
  for (const c of ['#27466e', '#000000', '#ffffff', '#c9583c']) assert.equal(fromHsv(...hsvOf(c)), c)
})
