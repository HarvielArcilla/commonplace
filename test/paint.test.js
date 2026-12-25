// commonPaint (packages/paint): marks on layers, and working on pixels.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import * as p from '@commonplace/paint/model'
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
