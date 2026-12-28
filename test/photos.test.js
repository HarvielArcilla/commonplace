// commonPhotos (packages/photos/src/model.js): edits as a shared list.
import { ratioOf, boxShape, boxOf, dragBox } from '@commonplace/photos/crop'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { colorToKeep, lightIn, toneTable, tonesIn } from '@commonplace/photos/develop'
import * as Y from 'yjs'
import fs from 'node:fs'
import { LOOKS_AT, found, refine, toInput } from '@commonplace/photos/subject'
import {
  seesThrough, readCrop, readAdjust, readCurve, readLayers, isEdited, setAdjust, setCrop, setCurve, resetAll,
  addLayer, updateLayer, removeLayer, moveLayer, copyLayer, LAYERS, setEffects, readEffects, insideBox, addStroke, clearStrokes, outputSize, curveTable, curveTables, readEdits, MAX_LAYERS,
  toSource, fromSource, copyEdits, pasteEdits, addSpot, updateSpot, removeSpot, readSpots
} from '@commonplace/photos/model'

import { waveform, vectorscope, wheelPlace } from '@commonplace/photos/scopes'
import { healed, placeFor } from '@commonplace/photos/heal'
import { readGrade, setGrade, mixTable, toneTint, setLook, LOOKS, readCube, lutBytes, autoLight, grayFrom } from '@commonplace/photos/grade'

const sync = (a, b) => { Y.applyUpdate(b, Y.encodeStateAsUpdate(a)); Y.applyUpdate(a, Y.encodeStateAsUpdate(b)) }

test('crop, turns and sizes', () => {
  const d = new Y.Doc()
  assert.deepEqual(readCrop(d), { box: { x: 0, y: 0, w: 1, h: 1 }, rotate: 0, flip: false, straighten: 0, leanY: 0, leanX: 0, bow: 0 })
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

test('layers: two people on one layer, painting and moving its sliders', () => {
  const a = new Y.Doc()
  const id = addLayer(a, { name: 'Sky' })
  const b = new Y.Doc()
  sync(a, b)
  addStroke(a, id, { points: [0.1, 0.1, 0.2, 0.15], size: 0.05 })
  addStroke(b, id, { points: [0.8, 0.1, 0.9, 0.2], erase: true })
  addStroke(b, id, { points: [0.5] })
  updateLayer(a, id, { exposure: -1.5 })
  updateLayer(b, id, { saturation: 300, name: 'Darker sky' })
  sync(a, b)
  const [layer] = readLayers(a)
  assert.deepEqual([layer.name, layer.exposure, layer.saturation, layer.warmth], ['Darker sky', -1.5, 100, 0], 'all of what both did')
  assert.equal(layer.strokes.length, 2, 'both people’s strokes')
  assert.ok(layer.strokes.some((s) => s.erase))
  assert.deepEqual(readLayers(b), readLayers(a))
  clearStrokes(a, id)
  assert.equal(readLayers(a)[0].strokes.length, 0)
  // One taking a layer out while another changes it: it's out.
  sync(a, b)
  removeLayer(a, id)
  updateLayer(b, id, { warmth: 20 })
  sync(a, b)
  assert.deepEqual([readLayers(a).length, readLayers(b).length], [0, 0])
  for (let i = 0; i < MAX_LAYERS; i++) addLayer(a)
  assert.throws(() => addLayer(a), /24 layers/)
  resetAll(a)
  assert.ok(!isEdited(a))
  assert.equal(readLayers(a).length, 0)
})

test('layers: their order, copies, and what isn’t what it should be', () => {
  const d = new Y.Doc()
  const [one, two, three] = ['one', 'two', 'three'].map((name) => addLayer(d, { name, kind: 'text', text: name }))
  const names = () => readLayers(d).map((l) => l.name)
  moveLayer(d, three, one)
  assert.deepEqual(names(), ['three', 'one', 'two'])
  moveLayer(d, three)
  assert.deepEqual(names(), ['one', 'two', 'three'])
  // (Fifty-odd moves into one gap run out of numbers between: numbered again.)
  for (let i = 0; i < 80; i++) moveLayer(d, i % 2 ? one : three, two)
  assert.deepEqual(names(), ['three', 'one', 'two'])
  addStroke(d, one, { points: [0, 0, 1, 1] })
  const copy = copyLayer(d, one)
  assert.deepEqual(names(), ['three', 'one', 'one copy', 'two'])
  assert.deepEqual([readLayers(d).find((l) => l.id === copy).text, readLayers(d).find((l) => l.id === copy).strokes.length], ['one', 1])
  // A picture's address is never fetched: only pictures kept in the file show.
  const odd = addLayer(d, { kind: 'picture', src: 'https://example.com/seen.png', blend: 'nope', opacity: 900 })
  d.getMap(LAYERS).set(`${odd}.color`, 'url(x)')
  const l = readLayers(d).at(-1)
  assert.deepEqual([l.src, l.blend, l.opacity, l.color], ['', 'normal', 100, '#ffffff'])
  assert.throws(() => addLayer(new Y.Doc(), null), TypeError)
})

test('effects, and a color to see through', () => {
  const d = new Y.Doc()
  assert.equal(readEffects(d).keyColor, null)
  setEffects(d, { keyColor: '#00FF00', denoise: 400 })
  assert.deepEqual([readEffects(d).keyColor, readEffects(d).denoise, readEffects(d).keyReach], ['#00FF00', 100, 30])
  assert.ok(isEdited(d))
  setEffects(d, { keyColor: null, denoise: 0 })
  assert.ok(!isEdited(d))
})

test('leaning and bowing: there and back, and a crop with no empty corners', () => {
  for (const lean of [{ leanX: 60, leanY: -40, bow: 0 }, { leanX: 0, leanY: 0, bow: 80 }, { leanX: -100, leanY: 100, bow: -60 }]) {
    const crop = { box: { x: 0.1, y: 0.2, w: 0.5, h: 0.6 }, rotate: 90, flip: true, straighten: -8, ...lean }
    const back = fromSource(crop, toSource(crop, [0.3, 0.8], 400, 300), 400, 300)
    assert.ok(Math.hypot(back[0] - 0.3, back[1] - 0.8) < 1e-5, JSON.stringify(lean))
  }
  const d = new Y.Doc()
  setCrop(d, { straighten: 10, leanY: 50 })
  const box = insideBox(readCrop(d), 400, 300)
  assert.ok(box.w < 0.95 && box.w > 0.4)
  setCrop(d, { box })
  for (const p of [[0, 0], [1, 0], [0, 1], [1, 1]]) for (const n of toSource(readCrop(d), p, 400, 300)) assert.ok(n > -0.001 && n < 1.001)
  assert.deepEqual(insideBox(readCrop(new Y.Doc()), 400, 300), { x: 0, y: 0, w: 1, h: 1 })
})

test('a gray picked from the picture comes out gray', () => {
  for (const rgb of [[200, 180, 160], [120, 130, 150], [90, 100, 85]]) {
    const { warmth: w, tint: t } = grayFrom(rgb)
    const out = [1 + 0.0026 * w, 1 + 0.0002 * w, 1 - 0.003 * w].map((k, i) => ((rgb[i] / 255) ** 2.2 * k) ** (1 / 2.2) * (i === 1 ? 1 - 0.002 * t : 1))
    assert.ok(Math.max(...out) - Math.min(...out) < 0.02, `${rgb}: ${out}`)
  }
})

test('scopes: each column’s levels, and a color’s place on the wheel', () => {
  const px = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 255, 0, 0, 255, 0, 0, 255, 255])
  const wave = waveform(px, 4, 1, 4)
  assert.equal(wave[0], 1)
  assert.equal(wave[128 + 127], 1)
  assert.deepEqual(wheelPlace(255, 0, 0).map(Math.round), [1, 0])
  assert.deepEqual(wheelPlace(90, 90, 90), [0, 0])
  const v = vectorscope(px, 65)
  assert.equal(v[32 * 65 + 32], 2, 'black and white are both in the middle')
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
      const crop = { box: { x: 0.1, y: 0.2, w: 0.5, h: 0.6 }, rotate, flip, straighten: 12, leanX: 0, leanY: 0, bow: 0 }
      const back = fromSource(crop, toSource(crop, [0.3, 0.8], 400, 300), 400, 300)
      assert.ok(Math.hypot(back[0] - 0.3, back[1] - 0.8) < 1e-9, `${rotate} ${flip}`)
    }
  }
})

test('layers with an area, and edits taken to another photo', () => {
  const d = new Y.Doc()
  const id = addLayer(d, { name: 'Sky', exposure: -1, area: { kind: 'line', x1: 0.5, y1: 0, x2: 0.5, y2: 9 } })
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

test('a crop box: any shape, dragged by any corner or side', () => {
  assert.deepEqual(['16:9', '1080x1350', '2.39', '1,85:1', 'wide', '0:4', '900:1'].map((t) => ratioOf(t) && Number(ratioOf(t).toFixed(3))), [1.778, 0.8, 2.39, 1.85, null, null, null])
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is ${b}`)
  // On a 3000 by 2000 picture, and that picture turned on its side.
  for (const [ratio, rotate] of [[1, 0], [16 / 9, 0], [9 / 16, 0], [4 / 5, 90], [2.39, 270]]) {
    const k = boxShape(ratio, 3000, 2000, rotate)
    const comes = (b) => { const [w, h] = [b.w * 3000, b.h * 2000]; return rotate % 180 ? h / w : w / h }
    const box = boxOf(k)
    near(comes(box), ratio)
    assert.ok(Math.max(box.w, box.h) > 1 - 1e-9, 'as large as it goes')
    for (const how of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
      for (const [dx, dy] of [[0.1, 0.05], [-0.2, -0.3], [5, 5], [-5, -5], [5, -5]]) {
        const start = { x: 0.3, y: 0.3, w: 0.2, h: 0.2 / k > 0.6 ? 0.6 : 0.2 / k }
        start.w = start.h * k
        const b = dragBox(start, how, dx, dy, k)
        near(comes(b), ratio)
        assert.ok(b.x > -1e-9 && b.y > -1e-9 && b.x + b.w < 1 + 1e-9 && b.y + b.h < 1 + 1e-9, `${how} stays in the picture`)
        if (how.includes('e')) near(b.x, start.x)
        if (how.includes('w')) near(b.x + b.w, start.x + start.w)
        if (how.includes('s')) near(b.y, start.y)
        if (how.includes('n')) near(b.y + b.h, start.y + start.h)
      }
    }
  }
  // Free: each side on its own.
  assert.deepEqual(dragBox({ x: 0.25, y: 0.25, w: 0.5, h: 0.5 }, 'e', 0.125, 0.4), { x: 0.25, y: 0.25, w: 0.625, h: 0.5 })
  assert.deepEqual(dragBox({ x: 0.25, y: 0.25, w: 0.5, h: 0.5 }, 'move', 0.9, -0.9), { x: 0.5, y: 0, w: 0.5, h: 0.5 })
})

test('cut out: only where the mask is, and only then see-through', () => {
  const d = new Y.Doc()
  const id = addLayer(d, { kind: 'cut' })
  assert.equal(seesThrough(readEdits(d)), false, 'without a mask it takes nothing away')
  updateLayer(d, id, { shape: 'https://elsewhere.example/mask.png' })
  assert.equal(readLayers(d)[0].shape, '', 'a mask is only ever kept in the file')
  updateLayer(d, id, { shape: 'data:image/webp;base64,AAAA' })
  assert.equal(seesThrough(readEdits(d)), true)
  assert.ok(isEdited(d))
  updateLayer(d, id, { visible: false })
  assert.equal(seesThrough(readEdits(d)), false)
})

// A ball on a table, w by h, RGBA.
function ball (w, h) {
  const px = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const on = Math.hypot(x / w - 0.5, y / h - 0.5) < 0.25
      const shade = 20 * Math.sin(x * 0.9) * Math.sin(y * 0.7)
      px.set(on ? [205 - 160 * (x / w - 0.3), 60, 40, 255] : [150 + shade, 165 + shade, 170 + shade, 255], (y * w + x) * 4)
    }
  }
  return px
}
const inBall = (x, y, r = 0.25) => Math.hypot(x - 0.5, y - 0.5) < r

test('a rough mask gets the picture’s own edges', () => {
  const S = LOOKS_AT
  // (Soft over a tenth of the picture, and a little off.)
  const rough = Float32Array.from({ length: S * S }, (_, i) => Math.max(0, Math.min(1, 0.5 + (0.25 - Math.hypot((i % S) / S - 0.505, Math.floor(i / S) / S - 0.5)) * 25)))
  const [w, h] = [600, 450]
  const mask = refine(rough, ball(w, h), w, h)
  const wrong = [...mask].filter((m, i) => (m > 127) !== inBall((i % w) / w, Math.floor(i / w) / h)).length
  assert.ok(wrong / mask.length < 0.004, `${wrong} pixels on the wrong side`)
  assert.equal(found(rough), true)
  assert.equal(found(new Float32Array(S * S)), false)
})

test('finds what a photo is of', async () => {
  const S = LOOKS_AT
  const ort = await import('onnxruntime-web/wasm')
  ort.env.wasm.numThreads = 1
  const net = await ort.InferenceSession.create(fs.readFileSync(new URL('../apps/desktop/renderer/subject/subject.onnx', import.meta.url)))
  const { subject } = await net.run({ picture: new ort.Tensor('float32', toInput(ball(S, S)), [1, 3, S, S]) })
  let [on, off] = [0, 0]
  subject.data.forEach((m, i) => { const [x, y] = [(i % S) / S, Math.floor(i / S) / S]; if (inBall(x, y, 0.22)) on += m; else if (!inBall(x, y, 0.28)) off += m })
  assert.ok(found(subject.data) && on > off * 5, `${on} on it, ${off} beside it`)
  await net.release()
})

test('a RAW photo comes out as bright and as strong in color as the camera’s own picture', () => {
  // A scene of every brightness, and what a camera made of it.
  const linear = new Uint16Array(3 * 20000)
  const seen = new Uint8ClampedArray(4 * 20000)
  for (let i = 0; i < 20000; i++) {
    const x = 20 * 2 ** ((i / 20000) * 11) // (up to 40,960 of 65,535)
    const y = Math.min(1, 1.15 * (x / 40960) ** (1 / 2.4))
    for (let c = 0; c < 3; c++) { linear[i * 3 + c] = x; seen[i * 4 + c] = y * 255 }
    seen[i * 4 + 3] = 255
  }
  const table = toneTable(lightIn(linear), tonesIn(seen))
  for (const x of [200, 1000, 5000, 20000]) assert.ok(Math.abs(table[x] - 1.15 * (x / 40960) ** (1 / 2.4)) < 0.03, `${x}: ${table[x]}`)
  for (let i = 1; i < 65536; i++) assert.ok(table[i] >= table[i - 1], `goes down at ${i}`)
  assert.ok(table[65535] > 1.1, 'light past white is kept')
  assert.equal(table[0], 0)
  // With no picture to go by: every brightness, and its bright parts bright.
  const alone = toneTable(lightIn(linear), null)
  assert.ok(alone[36000] > 0.8 && alone[36000] < 1 && alone[500] > 0.02 && alone.every((y, i) => !i || y >= alone[i - 1]))
  assert.ok(toneTable(new Uint32Array(65536), new Uint32Array(256)).every(Number.isFinite))
  assert.equal(colorToKeep(0.1, 0.2), 0.5)
  assert.equal(colorToKeep(0.2, 0), 1)
})
