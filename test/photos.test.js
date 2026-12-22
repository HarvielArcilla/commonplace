// commonPhotos (packages/photos/src/model.js): edits as a shared list.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import {
  readCrop, readAdjust, readCurve, readLayers, isEdited, setAdjust, setCrop, setCurve, resetAll,
  addLayer, updateLayer, removeLayer, addStroke, clearStrokes, outputSize, curveTable, curveTables, readEdits, MAX_LAYERS,
  toSource, fromSource, copyEdits, pasteEdits, addSpot, updateSpot, removeSpot, readSpots
} from '@commonplace/photos/model'

import { healed, placeFor } from '@commonplace/photos/heal'
import { readGrade, setGrade, mixTable, toneTint, setLook, LOOKS, readCube, lutBytes, autoLight } from '@commonplace/photos/grade'

const sync = (a, b) => { Y.applyUpdate(b, Y.encodeStateAsUpdate(a)); Y.applyUpdate(a, Y.encodeStateAsUpdate(b)) }

test('crop, turns and sizes', () => {
  const d = new Y.Doc()
  assert.deepEqual(readCrop(d), { box: { x: 0, y: 0, w: 1, h: 1 }, rotate: 0, flip: false, straighten: 0 })
  assert.ok(!isEdited(d))
  setCrop(d, { box: { x: 0.9, y: -1, w: 0.5, h: 0.5 }, rotate: 450, straighten: 80 })
  const c = readCrop(d)
  assert.deepEqual(c.box, { x: 0.5, y: 0, w: 0.5, h: 0.5 }, 'kept inside the picture')
  assert.equal(c.rotate, 90)
  assert.equal(c.straighten, 45)
  assert.deepEqual(outputSize(4000, 3000, c), { width: 1500, height: 2000 }, 'turned: tall')
  setCrop(d, { rotate: -90 })
  assert.equal(readCrop(d).rotate, 270)
  assert.ok(isEdited(d))
})

test('two people moving different sliders both land', () => {
  const a = new Y.Doc()
  const b = new Y.Doc()
  setAdjust(a, 'exposure', 0.7)
  setAdjust(b, 'warmth', 30)
  setAdjust(b, 'nonsense', 5)
  setAdjust(a, 'contrast', 400)
  sync(a, b)
  const both = readAdjust(b)
  assert.equal(both.exposure, 0.7)
  assert.equal(both.warmth, 30)
  assert.equal(both.contrast, 100, 'within its range')
  assert.equal(both.nonsense, undefined)
})

test('the tone curve', () => {
  const d = new Y.Doc()
  assert.deepEqual(readCurve(d), [[0, 0], [1, 1]])
  const flat = curveTable(readCurve(d))
  assert.equal(flat[0], 0); assert.equal(flat[128], 128); assert.equal(flat[255], 255)
  setCurve(d, [[0.5, 0.65], [0.25, 0.3]])
  const pts = readCurve(d)
  assert.deepEqual(pts, [[0, 0], [0.25, 0.3], [0.5, 0.65], [1, 1]], 'sorted, with its ends')
  const t = curveTable(pts)
  assert.ok(t[128] > 160, 'brighter mid-tones')
  for (let i = 1; i < 256; i++) assert.ok(t[i] >= t[i - 1], 'never goes back down')
  assert.ok(isEdited(d))
})

test('layers: painted strokes, merged; at most four', () => {
  const a = new Y.Doc()
  const id = addLayer(a, { name: 'Sky' })
  const b = new Y.Doc()
  sync(a, b)
  addStroke(a, id, { points: [0.1, 0.1, 0.2, 0.15], size: 0.05 })
  addStroke(b, id, { points: [0.8, 0.1, 0.9, 0.2], erase: true })
  addStroke(b, id, { points: [0.5] })
  sync(a, b)
  const [layer] = readLayers(a)
  assert.equal(layer.name, 'Sky')
  assert.equal(layer.strokes.length, 2, 'both people’s strokes')
  assert.ok(layer.strokes.some((s) => s.erase))
  updateLayer(a, id, { adjust: { exposure: -1.5, saturation: 300 }, name: 'Darker sky' })
  assert.deepEqual(readLayers(a)[0].adjust, { exposure: -1.5, contrast: 0, warmth: 0, saturation: 100 })
  clearStrokes(a, id)
  assert.equal(readLayers(a)[0].strokes.length, 0)
  for (let i = 1; i < MAX_LAYERS; i++) addLayer(a)
  assert.throws(() => addLayer(a), /4 layers/)
  removeLayer(a, id)
  assert.equal(readLayers(a).length, MAX_LAYERS - 1)
  resetAll(a)
  assert.ok(!isEdited(a))
  assert.equal(readLayers(a).length, 0)
})

test('grading: each hue on its own, tones, looks', () => {
  const a = new Y.Doc()
  const b = new Y.Doc()
  setGrade(a, { 'red.h': 40 })
  setGrade(b, { 'blue.s': -300, 'nope.h': 4 })
  sync(a, b)
  assert.deepEqual([readGrade(b)['red.h'], readGrade(a)['blue.s'], readGrade(a)['nope.h']], [40, -100, undefined], 'both land, kept in range')
  assert.ok(isEdited(a))
  const t = mixTable(readGrade(a))
  const at = (deg) => [...t.subarray(Math.round(deg / 360 * 256) * 4, Math.round(deg / 360 * 256) * 4 + 3)]
  assert.equal(at(0)[0], Math.round(128 + 1.27 * 40))
  assert.deepEqual(at(120), [128, 128, 128], 'other hues stay')
  assert.ok(at(225)[1] <= 2 && at(200)[1] > 2 && at(200)[1] < 128, 'and it eases between them')
  assert.deepEqual(toneTint(readGrade(a), 'mids'), [0, 0, 0, 0])
  setGrade(a, { 'mids.h': 0, 'mids.s': 100 })
  const [r, g] = toneTint(readGrade(a), 'mids')
  assert.ok(r > 0 && g < 0, 'red is laid in')
  setCrop(a, { rotate: 90 })
  for (const look of LOOKS) { setLook(a, look); assert.ok(isEdited(a), look.name) }
  setLook(a, null)
  assert.equal(readCrop(a).rotate, 90, 'the crop stays')
  setCrop(a, { rotate: 0 })
  assert.ok(!isEdited(a))
})

test('a curve for each color', () => {
  const d = new Y.Doc()
  setCurve(d, [[0, 0], [1, 0.5]], 'r')
  const t = curveTables(readEdits(d).curves)
  assert.deepEqual([...t.subarray(255 * 4)], [128, 255, 255, 255])
  setCurve(d, [[0, 1], [1, 0]])
  assert.deepEqual([...curveTables(readEdits(d).curves).subarray(0, 4)], [128, 255, 255, 255], 'after the one for all')
})

test('.cube looks', () => {
  const cube = (n, f) => `# made up\nTITLE "Swap"\nLUT_3D_SIZE ${n}\n${Array.from({ length: n ** 3 }, (_, i) => f(i % n / (n - 1), Math.floor(i / n) % n / (n - 1), Math.floor(i / n / n) / (n - 1)).join(' ')).join('\n')}\n`
  const lut = readCube(cube(3, (r, g, b) => [b, g, r]), 'x')
  assert.deepEqual([lut.name, lut.size, [...lutBytes(lut).subarray(3, 6)]], ['Swap', 3, [0, 0, 128]])
  const big = readCube(cube(65, (r, g, b) => [r, g, b]))
  assert.equal(big.size, 33)
  assert.deepEqual([...lutBytes(big).subarray(-3)], [255, 255, 255])
  const d = new Y.Doc()
  setGrade(d, { lut })
  assert.ok(isEdited(d) && readGrade(d).lut)
  setGrade(d, { lut: { ...lut, data: 'short' } })
  assert.equal(readGrade(d).lut, null, 'one that doesn’t add up isn’t used')
  assert.throws(() => readCube('LUT_3D_SIZE 3\n0 0 0'), /incomplete/)
  assert.throws(() => readCube('LUT_1D_SIZE 2\n0 0 0\n1 1 1'), /curves/)
})

test('light set from the photo', () => {
  const dark = new Array(256).fill(0)
  for (let i = 0; i < 90; i++) dark[i] = 10
  const to = autoLight(dark)
  assert.ok(to.exposure > 0.5 && to.contrast > 0)
  const even = new Array(256).fill(1)
  assert.ok(Math.abs(autoLight(even).exposure) < 0.2)
})

test('a point goes to the picture and back, however it’s cropped, turned and straightened', () => {
  for (const rotate of [0, 90, 180, 270]) {
    for (const flip of [false, true]) {
      const crop = { box: { x: 0.1, y: 0.2, w: 0.5, h: 0.6 }, rotate, flip, straighten: 12 }
      const back = fromSource(crop, toSource(crop, [0.3, 0.8], 400, 300), 400, 300)
      assert.ok(Math.hypot(back[0] - 0.3, back[1] - 0.8) < 1e-9, `${rotate} ${flip}`)
    }
  }
})

test('layers with an area, and edits taken to another photo', () => {
  const d = new Y.Doc()
  const id = addLayer(d, { name: 'Sky', area: { kind: 'line', x1: 0.5, y1: 0, x2: 0.5, y2: 9 } })
  assert.deepEqual(readLayers(d)[0].area, { kind: 'line', x1: 0.5, y1: 0, x2: 0.5, y2: 1.5 })
  assert.ok(isEdited(d), 'with nothing painted')
  updateLayer(d, id, { area: { y2: 0.4 } })
  assert.equal(readLayers(d)[0].area.y2, 0.4)
  setAdjust(d, 'warmth', 20)
  setCurve(d, [[0, 0.1], [1, 1]])
  setCrop(d, { rotate: 90 })
  setLook(d, LOOKS[0])
  const other = new Y.Doc()
  setAdjust(other, 'contrast', 50)
  setCrop(other, { flip: true })
  pasteEdits(other, structuredClone(copyEdits(d)))
  assert.deepEqual([readAdjust(other), readCurve(other), readGrade(other)], [readAdjust(d), readCurve(d), readGrade(d)])
  assert.deepEqual([readCrop(other).flip, readCrop(other).rotate, readLayers(other).length], [true, 0, 0], 'its own crop, and no layers')
  pasteEdits(other, copyEdits(d, { crop: true }))
  assert.deepEqual([readCrop(other).flip, readCrop(other).rotate], [false, 90])
})

test('a spot is filled to match what’s around it', () => {
  // Light falling off to the right, fine stripes, and a dark blot.
  const [W, H] = [200, 120]
  const px = new Uint8ClampedArray(W * H * 4)
  const clean = (x, y) => 220 - x * 0.6 + (y % 6 < 3 ? 8 : 0)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = Math.hypot(x - 100, y - 60) < 7 ? 20 : clean(x, y); px.set([v, v - 10, v - 20, 255], (y * W + x) * 4) }
  const read = (x, y, w, h) => { const out = new Uint8ClampedArray(w * h * 4); for (let j = 0; j < h; j++) out.set(px.subarray(((y + j) * W + x) * 4, ((y + j) * W + x + w) * 4), j * w * 4); return out }
  const spot = { x: 0.5, y: 0.5, r: 10 / W }
  const from = placeFor(read, W, H, spot)
  assert.ok(Math.hypot(from.fx * W - 100, from.fy * H - 60) > 17, 'not from the blot itself')
  const p = healed(read, W, H, { ...spot, ...from })
  let most = 0
  for (let y = 53; y < 67; y++) for (let x = 93; x < 107; x++) if (Math.hypot(x - 100, y - 60) < 7) most = Math.max(most, Math.abs(p.data[((y - p.y) * p.width + x - p.x) * 4] - clean(x, y)))
  assert.ok(most <= 10, `off by ${most}`)
  assert.equal(healed(read, W, H, { x: -0.5, y: 0.5, r: 0.01, fx: 0, fy: 0 }), null)
  const d = new Y.Doc()
  const id = addSpot(d, { ...spot, ...from })
  assert.ok(isEdited(d))
  updateSpot(d, id, { exact: true })
  assert.equal(readSpots(d)[0].exact, true)
  removeSpot(d, id)
  assert.ok(!isEdited(d))
})
