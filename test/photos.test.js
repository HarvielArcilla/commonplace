// commonPhotos (packages/photos/src/model.js): edits as a shared list.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import {
  readCrop, readAdjust, readCurve, readLayers, isEdited, setAdjust, setCrop, setCurve, resetAll,
  addLayer, updateLayer, removeLayer, addStroke, clearStrokes, outputSize, curveTable, curveTables, readEdits, MAX_LAYERS
} from '@commonplace/photos/model'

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
  const id = addLayer(a, 'Sky')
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
