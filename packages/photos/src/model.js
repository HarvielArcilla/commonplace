// commonPhotos: edits to a photo, kept in the photo's own file as a shared
// list, never in the picture. The upload stays as it came; what you see is
// the upload with these applied (render.js, on the GPU), and saving makes
// a new picture. No DOM code.
//
//   ydoc.getMap('photo.crop')    { x, y, w, h } (0..1 of the picture as
//                                taken), rotate (0, 90, 180, 270), flip
//                                (bool), straighten (degrees, -45..45)
//   ydoc.getMap('photo.adjust')  one value each, so people moving different
//                                sliders never collide: exposure (EV),
//                                contrast, highlights, shadows, warmth, tint,
//                                saturation, vibrance, clarity, vignette
//                                (-100..100), sharpen, grain, fade (0..100)
//   ydoc.getMap('photo.curve')   rgb, r, g, b: [[x, y], ...] (0..1), a tone
//                                curve for all of it, and one for each color
//   ydoc.getMap('photo.grade')   see grade.js
//   ydoc.getArray('photo.spots') { id, x, y, r, fx, fy, exact }: circles
//                                filled from another place (heal.js), before
//                                anything else; r is of the picture's width
//   ydoc.getArray('photo.layers') Y.Map { id, name, visible, adjust: {...},
//                                strokes: Y.Array of { points: [x, y, ...]
//                                (0..1 of the picture), size (0..1 of its
//                                width), soft (0..1), erase },
//                                area?: { kind: 'line', x1, y1, x2, y2 } (all
//                                of it at one end, none at the other) or
//                                { kind: 'round', x, y, rx, ry, soft, outside } }
// A layer changes only its area and where it's painted: brushes are strokes, so painting
// together merges, and a layer can be changed or hidden later.

import * as Y from 'yjs'
import { GRADE, isGraded, readGrade } from './grade.js'

export const CROP = 'photo.crop'
export const ADJUST = 'photo.adjust'
export const CURVE = 'photo.curve'
export const LAYERS = 'photo.layers'
export const SPOTS = 'photo.spots'
export const CHANNELS = ['rgb', 'r', 'g', 'b']
export const MAX_LAYERS = 4
export const MAX_SPOTS = 300

// What each adjustment does, its range (exposure in stops) and where it's found.
export const ADJUSTMENTS = [
  ['exposure', 'Exposure', -3, 3, 0.05, 'light'],
  ['contrast', 'Contrast', -100, 100, 1, 'light'],
  ['highlights', 'Highlights', -100, 100, 1, 'light'],
  ['shadows', 'Shadows', -100, 100, 1, 'light'],
  ['clarity', 'Clarity', -100, 100, 1, 'light'],
  ['sharpen', 'Sharpen', 0, 100, 1, 'light'],
  ['vignette', 'Vignette', -100, 100, 1, 'light'],
  ['grain', 'Grain', 0, 100, 1, 'light'],
  ['fade', 'Fade', 0, 100, 1, 'light'],
  ['warmth', 'Warmth', -100, 100, 1, 'color'],
  ['tint', 'Tint', -100, 100, 1, 'color'],
  ['saturation', 'Saturation', -100, 100, 1, 'color'],
  ['vibrance', 'Vibrance', -100, 100, 1, 'color']
]
export const LAYER_ADJUSTMENTS = ['exposure', 'contrast', 'warmth', 'saturation']
const RANGE = Object.fromEntries(ADJUSTMENTS.map(([k, , lo, hi]) => [k, [lo, hi]]))
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
const newId = () => Math.random().toString(36).slice(2, 10)

// ---- reading ------------------------------------------------------------------------

export function readCrop (ydoc) {
  const m = ydoc.getMap(CROP)
  const box = m.get('box')
  const ok = box && [box.x, box.y, box.w, box.h].every(Number.isFinite) && box.w > 0 && box.h > 0
  return {
    box: ok ? { x: clamp(box.x, 0, 1), y: clamp(box.y, 0, 1), w: clamp(box.w, 0.01, 1), h: clamp(box.h, 0.01, 1) } : { x: 0, y: 0, w: 1, h: 1 },
    rotate: [0, 90, 180, 270].includes(m.get('rotate')) ? m.get('rotate') : 0,
    flip: Boolean(m.get('flip')),
    straighten: clamp(Number(m.get('straighten')) || 0, -45, 45)
  }
}

export function readAdjust (ydoc) {
  const m = ydoc.getMap(ADJUST)
  return Object.fromEntries(ADJUSTMENTS.map(([k, , lo, hi]) => [k, clamp(Number(m.get(k)) || 0, lo, hi)]))
}

// The curve's points, sorted, always from x 0 to x 1.
export function readCurve (ydoc, channel = 'rgb') {
  const pts = ydoc.getMap(CURVE).get(channel)
  const list = Array.isArray(pts) ? pts.filter((p) => Array.isArray(p) && p.every(Number.isFinite)).map(([x, y]) => [clamp(x, 0, 1), clamp(y, 0, 1)]) : []
  const sorted = list.sort((a, b) => a[0] - b[0])
  if (!sorted.length || sorted[0][0] > 0) sorted.unshift([0, 0])
  if (sorted[sorted.length - 1][0] < 1) sorted.push([1, 1])
  return sorted
}

const pos = (x) => clamp(Number(x) || 0, -0.5, 1.5)
function cleanArea (a) {
  if (a?.kind === 'line') return { kind: 'line', x1: pos(a.x1), y1: pos(a.y1), x2: pos(a.x2), y2: pos(a.y2) }
  if (a?.kind === 'round') return { kind: 'round', x: pos(a.x), y: pos(a.y), rx: clamp(Number(a.rx) || 0, 0.005, 2), ry: clamp(Number(a.ry) || 0, 0.005, 2), soft: clamp(Number(a.soft ?? 0.5) || 0, 0, 1), outside: Boolean(a.outside) }
  return null
}

const cleanSpot = (s) => ({ id: String(s.id), x: pos(s.x), y: pos(s.y), r: clamp(Number(s.r) || 0.01, 0.001, 0.15), fx: pos(s.fx), fy: pos(s.fy), exact: Boolean(s.exact) })
export const readSpots = (ydoc) => ydoc.getArray(SPOTS).toArray().filter((s) => s && typeof s === 'object' && s.id).slice(0, MAX_SPOTS).map(cleanSpot)

export function readLayers (ydoc) {
  return ydoc.getArray(LAYERS).toArray().filter((l) => l instanceof Y.Map).slice(0, MAX_LAYERS).map((l) => ({
    id: l.get('id'),
    name: l.get('name') || 'Layer',
    visible: l.get('visible') !== false,
    adjust: Object.fromEntries(LAYER_ADJUSTMENTS.map((k) => [k, clamp(Number(l.get('adjust')?.[k]) || 0, ...RANGE[k])])),
    area: cleanArea(l.get('area')),
    strokes: (l.get('strokes')?.toArray() || []).filter((s) => s && Array.isArray(s.points))
  }))
}

// All of it, for drawing.
export const readEdits = (ydoc) => ({ crop: readCrop(ydoc), adjust: readAdjust(ydoc), curves: Object.fromEntries(CHANNELS.map((c) => [c, readCurve(ydoc, c)])), grade: readGrade(ydoc), spots: readSpots(ydoc), layers: readLayers(ydoc) })

// Whether anything's been changed.
export function isEdited (ydoc) {
  const c = readCrop(ydoc)
  return c.rotate !== 0 || c.flip || c.straighten !== 0 || c.box.w < 1 || c.box.h < 1 ||
    Object.values(readAdjust(ydoc)).some((v) => v !== 0) ||
    CHANNELS.some((c) => readCurve(ydoc, c).some(([x, y]) => Math.abs(x - y) > 0.001)) ||
    isGraded(ydoc) || readSpots(ydoc).length > 0 ||
    readLayers(ydoc).some((l) => l.visible && (l.area || l.strokes.length) && Object.values(l.adjust).some((v) => v !== 0))
}

// ---- changing ---------------------------------------------------------------------

export function setAdjust (ydoc, key, value) {
  if (!RANGE[key]) return
  ydoc.getMap(ADJUST).set(key, clamp(Number(value) || 0, ...RANGE[key]))
}

export function setCrop (ydoc, patch) {
  const m = ydoc.getMap(CROP)
  ydoc.transact(() => {
    if (patch.box) {
      const { x, y, w, h } = patch.box
      const cw = clamp(w, 0.01, 1)
      const ch = clamp(h, 0.01, 1)
      m.set('box', { x: clamp(x, 0, 1 - cw), y: clamp(y, 0, 1 - ch), w: cw, h: ch })
    }
    if ('rotate' in patch) m.set('rotate', (((Math.round(patch.rotate / 90) * 90) % 360) + 360) % 360)
    if ('flip' in patch) m.set('flip', Boolean(patch.flip))
    if ('straighten' in patch) m.set('straighten', clamp(Number(patch.straighten) || 0, -45, 45))
  })
}

export function setCurve (ydoc, points, channel = 'rgb') {
  if (CHANNELS.includes(channel)) ydoc.getMap(CURVE).set(channel, points.slice(0, 16).map(([x, y]) => [Math.round(clamp(x, 0, 1) * 1000) / 1000, Math.round(clamp(y, 0, 1) * 1000) / 1000]))
}

// Back to the picture as it came.
export function resetAll (ydoc) {
  ydoc.transact(() => {
    for (const name of [CROP, ADJUST, CURVE, GRADE]) { const m = ydoc.getMap(name); for (const k of [...m.keys()]) m.delete(k) }
    for (const name of [SPOTS, LAYERS]) { const list = ydoc.getArray(name); if (list.length) list.delete(0, list.length) }
  })
}

// ---- the same edits on other photos ----------------------------------------------------

// What can go from one photo to another: its light, color, curve and look,
// and its crop when asked. (Layers and spots belong to the picture they
// were made on.)
export function copyEdits (ydoc, { crop = false } = {}) {
  return Object.fromEntries([ADJUST, CURVE, GRADE, ...(crop ? [CROP] : [])].map((name) => [name, ydoc.getMap(name).toJSON()]))
}

// Puts them on, in place of what the photo had.
export function pasteEdits (ydoc, edits) {
  ydoc.transact(() => {
    for (const name of [ADJUST, CURVE, GRADE, CROP]) {
      if (!edits?.[name] || typeof edits[name] !== 'object') continue
      const m = ydoc.getMap(name)
      for (const k of [...m.keys()]) if (!(k in edits[name])) m.delete(k)
      for (const [k, x] of Object.entries(edits[name])) m.set(k, x)
    }
  })
}

// ---- spots -------------------------------------------------------------------------------

export function addSpot (ydoc, spot) {
  const spots = ydoc.getArray(SPOTS)
  if (spots.length >= MAX_SPOTS) throw new Error(`A photo can have ${MAX_SPOTS} spots.`)
  const id = newId()
  spots.push([cleanSpot({ ...spot, id })])
  return id
}

export function updateSpot (ydoc, id, patch) {
  const spots = ydoc.getArray(SPOTS)
  const i = spots.toArray().findIndex((s) => s?.id === id)
  if (i < 0) return
  const next = cleanSpot({ ...spots.get(i), ...patch, id })
  ydoc.transact(() => { spots.delete(i, 1); spots.insert(i, [next]) })
}

export function removeSpot (ydoc, id) {
  const spots = ydoc.getArray(SPOTS)
  const i = spots.toArray().findIndex((s) => s?.id === id)
  if (i >= 0) spots.delete(i, 1)
}

// ---- layers --------------------------------------------------------------------------------

export function addLayer (ydoc, { name = null, area = null } = {}) {
  const layers = ydoc.getArray(LAYERS)
  if (layers.length >= MAX_LAYERS) throw new Error(`A photo can have ${MAX_LAYERS} layers.`)
  const id = newId()
  ydoc.transact(() => {
    const l = new Y.Map()
    layers.push([l])
    l.set('id', id)
    l.set('name', name || `Layer ${layers.length}`)
    l.set('visible', true)
    l.set('adjust', { exposure: 0.5, contrast: 0, warmth: 0, saturation: 0 })
    l.set('strokes', new Y.Array())
    if (area) l.set('area', cleanArea(area))
  })
  return id
}

const layerMap = (ydoc, id) => ydoc.getArray(LAYERS).toArray().find((l) => l.get?.('id') === id) || null

export function updateLayer (ydoc, id, patch) {
  const l = layerMap(ydoc, id)
  if (!l) return
  ydoc.transact(() => {
    if ('name' in patch) l.set('name', String(patch.name || '').slice(0, 60) || 'Layer')
    if ('visible' in patch) l.set('visible', Boolean(patch.visible))
    if (patch.area) l.set('area', cleanArea({ ...l.get('area'), ...patch.area }))
    if (patch.adjust) {
      const next = { ...l.get('adjust') }
      for (const k of LAYER_ADJUSTMENTS) if (k in patch.adjust) next[k] = clamp(Number(patch.adjust[k]) || 0, ...RANGE[k])
      l.set('adjust', next)
    }
  })
}

export function removeLayer (ydoc, id) {
  const layers = ydoc.getArray(LAYERS)
  const i = layers.toArray().findIndex((l) => l.get?.('id') === id)
  if (i >= 0) layers.delete(i, 1)
}

// A brush stroke on a layer: points in 0..1 of the picture as taken.
export function addStroke (ydoc, id, { points, size = 0.05, soft = 0.6, erase = false }) {
  const l = layerMap(ydoc, id)
  if (!l || !Array.isArray(points) || points.length < 2) return
  const pts = points.slice(0, 4000).map((n) => Math.round(clamp(n, -0.5, 1.5) * 10000) / 10000)
  l.get('strokes').push([{ points: pts, size: clamp(size, 0.002, 0.5), soft: clamp(soft, 0, 1), erase: Boolean(erase) }])
}

export function clearStrokes (ydoc, id) {
  const s = layerMap(ydoc, id)?.get('strokes')
  if (s?.length) s.delete(0, s.length)
}

// ---- where a point is ------------------------------------------------------------------

// The picture as taken (0..1) under a point of what's shown (0..1), the
// same way the shader maps them; and back.
export function toSource (crop, [u, w], imgW, imgH) {
  let [x, y] = { 0: [u, w], 90: [w, 1 - u], 180: [1 - u, 1 - w], 270: [1 - w, u] }[crop.rotate]
  if (crop.flip) x = 1 - x
  return turned(crop, crop.box.x + x * crop.box.w, crop.box.y + y * crop.box.h, imgW, imgH, 1)
}

export function fromSource (crop, [sx, sy], imgW, imgH) {
  const [ax, ay] = turned(crop, sx, sy, imgW, imgH, -1)
  let x = (ax - crop.box.x) / crop.box.w
  const y = (ay - crop.box.y) / crop.box.h
  if (crop.flip) x = 1 - x
  return { 0: [x, y], 90: [1 - y, x], 180: [1 - x, 1 - y], 270: [y, 1 - x] }[crop.rotate]
}

function turned (crop, x, y, imgW, imgH, way) {
  if (!crop.straighten) return [x, y]
  const a = (way * crop.straighten * Math.PI) / 180
  const cx = (crop.box.x + crop.box.w / 2) * imgW
  const cy = (crop.box.y + crop.box.h / 2) * imgH
  const dx = x * imgW - cx
  const dy = y * imgH - cy
  return [(cx + Math.cos(a) * dx - Math.sin(a) * dy) / imgW, (cy + Math.sin(a) * dx + Math.cos(a) * dy) / imgH]
}

// ---- the size of what's shown ----------------------------------------------------------

// The picture's size after cropping and turning, from its own size.
export function outputSize (width, height, crop) {
  const w = Math.max(1, Math.round(width * crop.box.w))
  const h = Math.max(1, Math.round(height * crop.box.h))
  return crop.rotate % 180 ? { width: h, height: w } : { width: w, height: h }
}

// A tone curve as 256 values (0..255), through its points (monotone
// cubic, so it never overshoots).
export function curveTable (points) {
  const p = points
  const n = p.length
  const dx = []
  const slope = []
  for (let i = 0; i < n - 1; i++) { dx[i] = p[i + 1][0] - p[i][0] || 1e-6; slope[i] = (p[i + 1][1] - p[i][1]) / dx[i] }
  const m = [slope[0]]
  for (let i = 1; i < n - 1; i++) m[i] = slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2
  m[n - 1] = slope[n - 2]
  for (let i = 0; i < n - 1; i++) {
    if (!slope[i]) { m[i] = 0; m[i + 1] = 0; continue }
    const a = m[i] / slope[i]
    const b = m[i + 1] / slope[i]
    const s = a * a + b * b
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * slope[i]; m[i + 1] = t * b * slope[i] }
  }
  const out = new Uint8Array(256)
  let k = 0
  for (let j = 0; j < 256; j++) {
    const x = j / 255
    while (k < n - 2 && x > p[k + 1][0]) k++
    const h = dx[k]
    const t = Math.max(0, Math.min(1, (x - p[k][0]) / h))
    const t2 = t * t
    const t3 = t2 * t
    const y = (2 * t3 - 3 * t2 + 1) * p[k][1] + (t3 - 2 * t2 + t) * h * m[k] + (-2 * t3 + 3 * t2) * p[k + 1][1] + (t3 - t2) * h * m[k + 1]
    out[j] = Math.round(clamp(y, 0, 1) * 255)
  }
  return out
}

// All four curves as one table: 256 steps of [r, g, b, 255], each color
// through the curve for everything and then its own.
export function curveTables (curves) {
  const all = curveTable(curves.rgb)
  const own = ['r', 'g', 'b'].map((c) => curveTable(curves[c]))
  const out = new Uint8Array(1024)
  for (let i = 0; i < 256; i++) { own.forEach((t, j) => { out[i * 4 + j] = t[all[i]] }); out[i * 4 + 3] = 255 }
  return out
}
