// commonPhotos: edits to a photo, kept in the photo's own file as a shared
// list, never in the picture. The upload stays as it came; what you see is
// the upload with these applied (render.js, on the GPU), and saving makes
// a new picture. No DOM code.
//
//   ydoc.getMap('photo.crop')    { x, y, w, h } (0..1 of the picture as
//                                taken), rotate (0, 90, 180, 270), flip
//                                (bool), straighten (degrees, -45..45),
//                                leanX, leanY, bow (warp.js)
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
//   ydoc.getMap('photo.effects') see EFFECTS: noise, haze, glow, and a color
//                                to see through (a green screen)
//   ydoc.getMap('photo.layers')  layers over the picture: layers.js
//   ydoc.getArray('photo.strokes') what's painted on each: layers.js

import { $t } from '@commonplace/words'
import { newId } from '@commonplace/core/ids'
import { GRADE, isGraded, readGrade } from './grade.js'
import { LAYERS, STROKES, readLayers, changesAnything } from './layers.js'
import { warped, unwarped } from './warp.js'

export * from './layers.js'

export const CROP = 'photo.crop'
export const ADJUST = 'photo.adjust'
export const CURVE = 'photo.curve'
export const EFFECTS = 'photo.effects'
export const SPOTS = 'photo.spots'
export const CHANNELS = ['rgb', 'r', 'g', 'b']
export const MAX_SPOTS = 300

// What each adjustment does, its range (exposure in stops) and where it's found.
export const ADJUSTMENTS = [
  ['exposure', $t('Exposure'), -3, 3, 0.05, 'light'],
  ['contrast', $t('Contrast'), -100, 100, 1, 'light'],
  ['highlights', $t('Highlights'), -100, 100, 1, 'light'],
  ['shadows', $t('Shadows'), -100, 100, 1, 'light'],
  ['clarity', $t('Clarity'), -100, 100, 1, 'light'],
  ['sharpen', $t('Sharpen'), 0, 100, 1, 'light'],
  ['vignette', $t('Vignette'), -100, 100, 1, 'light'],
  ['grain', $t('Grain'), 0, 100, 1, 'light'],
  ['fade', $t('Fade'), 0, 100, 1, 'light'],
  ['warmth', $t('Warmth'), -100, 100, 1, 'color'],
  ['tint', $t('Tint'), -100, 100, 1, 'color'],
  ['saturation', $t('Saturation'), -100, 100, 1, 'color'],
  ['vibrance', $t('Vibrance'), -100, 100, 1, 'color']
]
const RANGE = Object.fromEntries(ADJUSTMENTS.map(([k, , lo, hi]) => [k, [lo, hi]]))
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))

// Done to all of the picture beyond its light and color. key: a color that
// becomes see-through (keyColor), how much around it goes too (keyReach),
// how gently (keySoft), and its reflection taken off what stays (keySpill).
export const EFFECT_RANGES = { denoise: [0, 100, 0], dehaze: [-100, 100, 0], glow: [0, 100, 0], glowSize: [1, 100, 30], keyReach: [0, 100, 30], keySoft: [0, 100, 20], keySpill: [0, 100, 50] }
export function readEffects (ydoc) {
  const m = ydoc.getMap(EFFECTS)
  const out = Object.fromEntries(Object.entries(EFFECT_RANGES).map(([k, [lo, hi, or]]) => [k, clamp(Number(m.get(k) ?? or) || 0, lo, hi)]))
  out.keyColor = /^#[0-9a-f]{6}$/i.test(m.get('keyColor')) ? m.get('keyColor') : null
  return out
}
export function setEffects (ydoc, patch) {
  const m = ydoc.getMap(EFFECTS)
  ydoc.transact(() => {
    for (const [k, x] of Object.entries(patch)) {
      if (k === 'keyColor') { if (x) m.set(k, String(x)); else m.delete(k) } else if (EFFECT_RANGES[k]) m.set(k, clamp(Number(x) || 0, EFFECT_RANGES[k][0], EFFECT_RANGES[k][1]))
    }
  })
}

// Whether some of it can be see-through.
export const seesThrough = ({ effects, layers }) => Boolean(effects.keyColor) || layers.some((l) => l.kind === 'cut' && changesAnything(l))

// ---- reading ------------------------------------------------------------------------

export function readCrop (ydoc) {
  const m = ydoc.getMap(CROP)
  const box = m.get('box')
  const ok = box && [box.x, box.y, box.w, box.h].every(Number.isFinite) && box.w > 0 && box.h > 0
  return {
    box: ok ? { x: clamp(box.x, 0, 1), y: clamp(box.y, 0, 1), w: clamp(box.w, 0.01, 1), h: clamp(box.h, 0.01, 1) } : { x: 0, y: 0, w: 1, h: 1 },
    rotate: [0, 90, 180, 270].includes(m.get('rotate')) ? m.get('rotate') : 0,
    flip: Boolean(m.get('flip')),
    straighten: clamp(Number(m.get('straighten')) || 0, -45, 45),
    // Leaning back or sideways, and lines that bow out or in (-100..100).
    leanY: clamp(Number(m.get('leanY')) || 0, -100, 100),
    leanX: clamp(Number(m.get('leanX')) || 0, -100, 100),
    bow: clamp(Number(m.get('bow')) || 0, -100, 100)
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

const cleanSpot = (s) => ({ id: String(s.id), x: pos(s.x), y: pos(s.y), r: clamp(Number(s.r) || 0.01, 0.001, 0.15), fx: pos(s.fx), fy: pos(s.fy), exact: Boolean(s.exact) })
export const readSpots = (ydoc) => ydoc.getArray(SPOTS).toArray().filter((s) => s && typeof s === 'object' && s.id).slice(0, MAX_SPOTS).map(cleanSpot)

// All of it, for drawing.
export const readEdits = (ydoc) => ({ crop: readCrop(ydoc), adjust: readAdjust(ydoc), curves: Object.fromEntries(CHANNELS.map((c) => [c, readCurve(ydoc, c)])), grade: readGrade(ydoc), effects: readEffects(ydoc), spots: readSpots(ydoc), layers: readLayers(ydoc) })

// Whether anything's been changed.
export function isEdited (ydoc) {
  const c = readCrop(ydoc)
  const fx = readEffects(ydoc)
  return c.rotate !== 0 || c.flip || c.straighten !== 0 || c.leanX !== 0 || c.leanY !== 0 || c.bow !== 0 || c.box.w < 1 || c.box.h < 1 ||
    Object.values(readAdjust(ydoc)).some((v) => v !== 0) ||
    CHANNELS.some((c) => readCurve(ydoc, c).some(([x, y]) => Math.abs(x - y) > 0.001)) ||
    isGraded(ydoc) || Boolean(fx.denoise || fx.dehaze || fx.glow || fx.keyColor) || readSpots(ydoc).length > 0 || readLayers(ydoc).some(changesAnything)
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
    for (const k of ['leanX', 'leanY', 'bow']) if (k in patch) m.set(k, clamp(Number(patch[k]) || 0, -100, 100))
  })
}

export function setCurve (ydoc, points, channel = 'rgb') {
  if (CHANNELS.includes(channel)) ydoc.getMap(CURVE).set(channel, points.slice(0, 16).map(([x, y]) => [Math.round(clamp(x, 0, 1) * 1000) / 1000, Math.round(clamp(y, 0, 1) * 1000) / 1000]))
}

// Back to the picture as it came.
export function resetAll (ydoc) {
  ydoc.transact(() => {
    for (const name of [CROP, ADJUST, CURVE, GRADE, EFFECTS, LAYERS]) { const m = ydoc.getMap(name); for (const k of [...m.keys()]) m.delete(k) }
    for (const name of [SPOTS, STROKES]) { const list = ydoc.getArray(name); if (list.length) list.delete(0, list.length) }
  })
}

// ---- the same edits on other photos ----------------------------------------------------

// What can go from one photo to another: its light, color, curve and look,
// and its crop when asked. (Layers and spots belong to the picture they
// were made on.)
export function copyEdits (ydoc, { crop = false } = {}) {
  return Object.fromEntries([ADJUST, CURVE, GRADE, EFFECTS, ...(crop ? [CROP] : [])].map((name) => [name, ydoc.getMap(name).toJSON()]))
}

// Puts them on, in place of what the photo had.
export function pasteEdits (ydoc, edits) {
  ydoc.transact(() => {
    for (const name of [ADJUST, CURVE, GRADE, EFFECTS, CROP]) {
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
  if (spots.length >= MAX_SPOTS) throw new Error($t('A photo can have up to {MAXSPOTS} corrections.', { MAXSPOTS: MAX_SPOTS }))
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

// ---- where a point is ------------------------------------------------------------------

// The picture as taken (0..1) under a point of what's shown (0..1), the
// same way the shader maps them; and back.
export function toSource (crop, [u, w], imgW, imgH) {
  let [x, y] = { 0: [u, w], 90: [w, 1 - u], 180: [1 - u, 1 - w], 270: [1 - w, u] }[crop.rotate]
  if (crop.flip) x = 1 - x
  return warped(crop, turned(crop, crop.box.x + x * crop.box.w, crop.box.y + y * crop.box.h, imgW, imgH, 1))
}

export function fromSource (crop, [sx, sy], imgW, imgH) {
  const [ax, ay] = turned(crop, ...unwarped(crop, [sx, sy]), imgW, imgH, -1)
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

// The crop's box made smaller, about its middle, until nothing outside the
// picture is in it (after straightening or leaning it).
export function insideBox (crop, imgW, imgH) {
  const { box } = crop
  const at = (k) => ({ x: box.x + box.w * (1 - k) / 2, y: box.y + box.h * (1 - k) / 2, w: box.w * k, h: box.h * k })
  const inside = (k) => {
    // (Turned about the middle the box has now, which stays where it is.)
    const c = { ...crop, box: at(k) }
    for (let i = 0; i <= 16; i++) for (const p of [[i / 16, 0], [i / 16, 1], [0, i / 16], [1, i / 16]]) if (toSource(c, p, imgW, imgH).some((n) => n < -1e-4 || n > 1 + 1e-4)) return false
    return true
  }
  if (inside(1)) return box
  let [lo, hi] = [0.05, 1]
  for (let i = 0; i < 18; i++) { const mid = (lo + hi) / 2; if (inside(mid)) lo = mid; else hi = mid }
  return at(lo)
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
