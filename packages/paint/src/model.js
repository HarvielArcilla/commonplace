// commonPaint data model: a painting is layers, and a layer is the marks
// made on it, in order. Kept as marks, not pixels, two people painting at
// once merge, anything can be undone, and a file stays small. No DOM code.
//
//   ydoc.getMap('paint')         x, y, w, h: the part that's the picture
//                                (cropping only moves this); paper: a color,
//                                or null for see-through; thumb: a small
//                                picture of it, for the Drive; frames, fps:
//                                whether its layers are the frames of an
//                                animation, and how fast
//   ydoc.getMap('paint.layers')  id -> Y.Map { name, z, visible, opacity
//                                (0..1), blend, marks: Y.Array,
//                                clips: seen only where the one under it is;
//                                lock: painted only where there's paint;
//                                masked, mask: Y.Array of marks that hide it;
//                                still: in every frame; hold: for how many }
//   ydoc.getMap('paint.brushes') the brushes it was painted with (brushes.js)
//
// A mark is one of (all in the painting's pixels):
//   { t: 'stroke', brush, color, size, alpha, points, lean?, erase?, mirror? }
//   { t: 'fill', color, alpha, runs }         runs: pixels.js
//   { t: 'shape', shape, color, size, alpha, filled, x0, y0, x1, y1, mirror? }
//   { t: 'text', text, x, y, size, color, alpha, font, bold }
//   { t: 'image', src, x, y, w, h }
//   { t: 'move', area, dx, dy, copy, turn?, grow? }  a piece picked up and put
//                down, turned (degrees) and grown (times) about its middle
//   { t: 'clear', area }
//   { t: 'retouch', how, size, points, dx, dy, strength }  how: 'stamp',
//                'heal', 'blur' or 'push' (moved along with the brush)
// and any of them can have clip: an area it stays inside; within: painted
// only where the layer already was; at: when it was made.
// points: [x, y, press, ...], x and y in tenths and press in hundredths,
// each after the first pair as its difference from the one before.
// lean: [how far, which way, ...] for each point, in degrees, from a pen
// that says.
// area: [x, y, x, y, ...], a closed outline.

import { $t } from '@commonplace/words'
import { mapAt, mapsIn, listIn } from '@commonplace/core/maps'
import { newId } from '@commonplace/core/ids'
import * as Y from 'yjs'

export const PAINT = 'paint'
export const LAYERS = 'paint.layers'
export const BLENDS = [['normal', $t('Normal')], ['multiply', $t('Multiply')], ['screen', $t('Screen')], ['overlay', $t('Overlay')], ['soft-light', $t('Soft light')], ['darken', $t('Darken')], ['lighten', $t('Lighten')], ['color', $t('Color')]]
export const MAX_SIDE = 8192
export const MAX_PIXELS = 40e6
export const SIZES = [[$t('Landscape'), 1600, 1200], [$t('Portrait'), 1200, 1600], [$t('Square'), 1400, 1400], [$t('Widescreen'), 1920, 1080], [$t('Phone'), 1080, 1920], ['A4 page', 1654, 2339], [$t('Letter page'), 1700, 2200]]
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Number(n) || 0))

export function initPainting (ydoc, { w = 1600, h = 1200, paper = '#ffffff' } = {}) {
  ydoc.transact(() => { setPage(ydoc, { x: 0, y: 0, w, h, paper }); addLayer(ydoc) })
}

// Keeps a size to what can be painted on: { w, h }.
export function fitSize (w, h) {
  const k = Math.min(1, MAX_SIDE / Math.max(w, h), Math.sqrt(MAX_PIXELS / (w * h)))
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) }
}

export function readPage (ydoc) {
  const m = ydoc.getMap(PAINT)
  const paper = m.get('paper')
  return { x: Math.round(m.get('x') || 0), y: Math.round(m.get('y') || 0), ...fitSize(clamp(m.get('w'), 1, 1e5) || 1600, clamp(m.get('h'), 1, 1e5) || 1200), paper: /^#[0-9a-f]{6}$/i.test(paper) ? paper : null }
}
export function setPage (ydoc, patch) {
  const m = ydoc.getMap(PAINT)
  ydoc.transact(() => { for (const [k, v] of Object.entries(patch)) if (m.get(k) !== v) m.set(k, v) })
}

export const layerIds = (ydoc) => mapsIn(ydoc.getMap(LAYERS)).map(([id, l]) => [l.get('z') || 0, id]).sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1)).map((x) => x[1])

// A mark as it can be drawn, whoever wrote it: its numbers are numbers, and
// near enough to the painting that drawing it ends. (Nearly every mark is,
// and comes back as itself.)
const FAR = 1e5
const RANGE = { size: [0.1, 4000], alpha: [0, 1], strength: [0, 1], grow: [0, 100], turn: [-1e6, 1e6], w: [-FAR, FAR], h: [-FAR, FAR] }
for (const k of ['x', 'y', 'x0', 'y0', 'x1', 'y1', 'dx', 'dy']) RANGE[k] = [-FAR, FAR]
const FILL = { ...RANGE, w: [1, MAX_SIDE + 2], h: [1, MAX_SIDE + 2] }
const NEEDS = { stroke: ['size'], retouch: ['size'], shape: ['size', 'x0', 'y0', 'x1', 'y1'], text: ['size', 'x', 'y'], image: ['x', 'y', 'w', 'h'], fill: ['x', 'y', 'w', 'h'], move: ['dx', 'dy'] }
const LISTS = { points: 60000, lean: 40000, area: 40000, clip: 40000 }
const okay = (list, most) => Array.isArray(list) && list.length <= most && list.every((n) => Number.isFinite(n) && Math.abs(n) <= FAR * 10)
const seen = new WeakMap()
export function sound (m) {
  if (seen.has(m)) return seen.get(m)
  const mend = {}
  const range = m.t === 'fill' ? FILL : RANGE
  for (const k of new Set([...Object.keys(m), ...(Object.hasOwn(NEEDS, m.t) ? NEEDS[m.t] : [])])) {
    if (Object.hasOwn(range, k)) { const n = clamp(m[k], ...range[k]); if (n !== m[k]) mend[k] = n } else if (Object.hasOwn(LISTS, k) && m[k] != null && !okay(m[k], LISTS[k])) mend[k] = []
  }
  if (m.t === 'fill' && [m.w, m.h].some((n) => !Number.isInteger(n))) Object.assign(mend, { w: 1, h: 1 })
  if (m.mirror && ![m.mirror.x, m.mirror.y].every((n) => n == null || Math.abs(n) <= FAR)) mend.mirror = null
  const out = Object.keys(mend).length ? { ...m, ...mend } : m
  seen.set(m, out)
  return out
}

export function readLayer (ydoc, id) {
  const l = mapAt(ydoc.getMap(LAYERS), id)
  if (!l) return null
  const blend = l.get('blend')
  const marks = (key) => listIn(l, key).filter((m) => m && typeof m === 'object').map(sound)
  return { id, name: String(l.get('name') || $t('Layer')), visible: l.get('visible') !== false, opacity: l.has('opacity') ? clamp(l.get('opacity'), 0, 1) : 1, blend: BLENDS.some(([b]) => b === blend) ? blend : 'normal', clips: l.get('clips') === true, lock: l.get('lock') === true, masked: l.get('masked') === true, still: l.get('still') === true, hold: Math.round(clamp(l.get('hold') || 1, 1, 240)), marks: marks('marks'), mask: marks('mask') }
}
// Bottom first.
export const readLayers = (ydoc) => layerIds(ydoc).map((id) => readLayer(ydoc, id))

export function addLayer (ydoc, { name = null, after = null, marks = [], mask = [] } = {}) {
  const ids = layerIds(ydoc)
  const id = newId()
  ydoc.transact(() => {
    const map = ydoc.getMap(LAYERS)
    const z = (i) => map.get(ids[i])?.get('z') || 0
    const i = after ? ids.indexOf(after) : ids.length - 1
    const l = new Y.Map()
    map.set(id, l)
    l.set('name', name || $t('Layer {idsCount}', { idsCount: ids.length + 1 }))
    l.set('z', i < 0 ? 1 : i === ids.length - 1 ? z(i) + 1 : (z(i) + z(i + 1)) / 2)
    const list = new Y.Array()
    if (marks.length) list.push(marks)
    l.set('marks', list)
    // (Always there, so two people masking it at once don't make two.)
    const hides = new Y.Array()
    if (mask.length) hides.push(mask)
    l.set('mask', hides)
  })
  return id
}
export function updateLayer (ydoc, id, patch) {
  const l = ydoc.getMap(LAYERS).get(id)
  if (l) ydoc.transact(() => { for (const k of ['name', 'visible', 'opacity', 'blend', 'clips', 'lock', 'masked', 'still', 'hold']) if (k in patch) l.set(k, patch[k]) })
}
export function removeLayer (ydoc, id) {
  const map = ydoc.getMap(LAYERS)
  if (map.size > 1) map.delete(id)
}
// One up (by 1) or down (by -1).
export function moveLayer (ydoc, id, by) {
  const ids = layerIds(ydoc)
  const i = ids.indexOf(id)
  if (i < 0 || !ids[i + by]) return false
  const map = ydoc.getMap(LAYERS)
  const [a, b] = [map.get(id), map.get(ids[i + by])]
  ydoc.transact(() => { const z = a.get('z'); a.set('z', b.get('z')); b.set('z', z) })
  return true
}
export function copyLayer (ydoc, id) {
  const l = readLayer(ydoc, id)
  if (!l) return null
  const made = addLayer(ydoc, { name: $t('{name} copy', { name: l.name }), after: id, marks: l.marks, mask: l.mask })
  updateLayer(ydoc, made, { opacity: l.opacity, blend: l.blend, clips: l.clips, lock: l.lock, masked: l.masked, still: l.still, hold: l.hold })
  return made
}

// where: 'marks', or 'mask' for one that hides.
export function addMark (ydoc, layerId, mark, where = 'marks') {
  const l = ydoc.getMap(LAYERS).get(layerId)
  l?.get(where)?.push([{ ...mark, ...(where === 'marks' && l.get('lock') ? { within: true } : {}), at: Date.now() }])
}

// A mask that hides everything but an area (or nothing, to start with).
export function maskLayer (ydoc, id, area = null) {
  ydoc.transact(() => {
    updateLayer(ydoc, id, { masked: true })
    if (!area) return
    const { x, y, w, h } = readPage(ydoc)
    addMark(ydoc, id, { t: 'shape', shape: 'rect', color: '#000000', size: 1, alpha: 1, filled: true, x0: x, y0: y, x1: x + w, y1: y + h }, 'mask')
    addMark(ydoc, id, { t: 'clear', area }, 'mask')
  })
}
export function removeMask (ydoc, id) {
  const l = ydoc.getMap(LAYERS).get(id)
  ydoc.transact(() => { updateLayer(ydoc, id, { masked: false }); l?.get('mask')?.delete(0, l.get('mask').length) })
}

// ---- an animation, a frame to a layer -------------------------------------------------

export const readMoving = (ydoc) => { const m = ydoc.getMap(PAINT); return { on: m.get('frames') === true, fps: Math.round(clamp(m.get('fps') || 8, 1, 30)) } }
// The frames, first to last (the lowest first): [{ id, ids, hold }]. What's
// clipped to a layer goes with it; a still one is in all of them.
export function framesOf (layers) {
  const out = []
  let last = null
  for (const l of layers) {
    if (l.clips && last) { last.ids?.push(l.id); continue }
    if (l.still) { last = {}; continue }
    out.push(last = { id: l.id, ids: [l.id], hold: l.hold })
  }
  return out
}

// ---- how it was painted ----------------------------------------------------------------

// Every mark, in the order they were made: [{ id, where, n, m, at, work }].
export function making (layers) {
  const out = layers.flatMap((l) => [['marks', l.marks], ...(l.masked ? [['mask', l.mask]] : [])].flatMap(([where, list]) => {
    // (Each list has an order of its own, whatever a clock said.)
    let at = 0
    return list.map((m, n) => ({ id: l.id, where, n, m, at: at = Math.max(at, Number(m.at) || 0), work: m.t === 'stroke' ? Math.max(8, m.points.length / 3) : 24 }))
  }))
  return out.sort((a, b) => a.at - b.at || a.n - b.n)
}

// Where a piece ends up: its outline, moved, turned and grown.
export function placed (area, { dx = 0, dy = 0, turn = 0, grow = 1 }) {
  const [cx, cy] = middle(area)
  const [cos, sin] = [Math.cos(turn * Math.PI / 180) * grow, Math.sin(turn * Math.PI / 180) * grow]
  const out = []
  for (let i = 0; i + 1 < area.length; i += 2) { const [x, y] = [area[i] - cx, area[i + 1] - cy]; out.push(Math.round(cx + dx + x * cos - y * sin), Math.round(cy + dy + x * sin + y * cos)) }
  return out
}
export function middle (area) {
  const xs = area.filter((_n, i) => !(i % 2))
  const ys = area.filter((_n, i) => i % 2)
  const mid = (l) => (l.reduce((a, b) => Math.min(a, b), Infinity) + l.reduce((a, b) => Math.max(a, b), -Infinity)) / 2
  return [mid(xs), mid(ys)]
}

// ---- points, packed ----------------------------------------------------------------

// From [[x, y, press], ...] as they came, leaving out what adds nothing.
export const packPoints = (list, size = 4) => packStroke(list, size).points
// The same, with how a pen leaned: [[x, y, press, how far, which way], ...].
export function packStroke (list, size = 4) {
  const least = Math.max(0.6, size * 0.04)
  const kept = []
  list.forEach((p, i) => { const last = kept.at(-1); if (!last || i === list.length - 1 || Math.hypot(p[0] - last[0], p[1] - last[1]) >= least) kept.push(p) })
  const out = []
  let [px, py] = [0, 0]
  for (const [x, y, press = 0.5] of kept.slice(0, 20000)) {
    const [ix, iy] = [Math.round(x * 10), Math.round(y * 10)]
    out.push(ix - px, iy - py, Math.round(clamp(press, 0, 1) * 100))
    ;[px, py] = [ix, iy]
  }
  return { points: out, ...(kept.some((p) => p[3] > 8) ? { lean: kept.slice(0, 20000).flatMap((p) => [Math.round(clamp(p[3], 0, 90)), Math.round(clamp(p[4], -360, 360))]) } : {}) }
}
export function unpackPoints (points, lean = null) {
  const out = []
  let [x, y] = [0, 0]
  for (let i = 0; i + 2 < (points?.length || 0); i += 3) { x += points[i]; y += points[i + 1]; out.push(lean ? [x / 10, y / 10, points[i + 2] / 100, clamp(lean[i / 3 * 2], 0, 90), clamp(lean[i / 3 * 2 + 1], -360, 360)] : [x / 10, y / 10, points[i + 2] / 100]) }
  return out
}

export function preview (ydoc) {
  const p = readPage(ydoc)
  const n = readLayers(ydoc).reduce((a, l) => a + l.marks.length, 0)
  const words = readLayers(ydoc).flatMap((l) => l.marks.filter((m) => m.t === 'text').map((m) => m.text)).join(' ')
  return words.slice(0, 200) || (n ? $t('Painting, {w} × {h}', { w: p.w, h: p.h }) : $t('Blank canvas'))
}
export const thumbnail = (ydoc) => ({ image: /^data:image\/webp;base64,/.test(ydoc.getMap(PAINT).get('thumb') || '') ? ydoc.getMap(PAINT).get('thumb') : null })
