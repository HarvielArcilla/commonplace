// Layers over a photo (or a clip of a video): each changes the light, color
// or sharpness of part of what's under it, or puts something on it. No DOM
// code; render.js draws them.
//
//   ydoc.getMap('photo.layers')   '<id>.<field>' (core/fields.js)
//     order     its place, from the bottom       name      visible (true)
//     kind      'adjust', 'fill', 'text', 'picture', or 'cut' (what's
//               under it is see-through wherever it doesn't show)
//     opacity   0..100        blend     one of BLENDS
//     where it shows (all of it, where nothing here says less):
//       area    { kind: 'line', x1, y1, x2, y2 } (all of it at one end,
//               none at the other) or { kind: 'round', x, y, rx, ry, soft }
//       shape   a picture (a data: URL) as solid as it shows there: what the
//               photo is of, found by subject.js
//       like    a color ('#rrggbb'): only what's like it in the picture as
//               it was taken; likeReach, likeSoft (0..100)
//       darkest, lightest   0..100: only what's between them
//       flipped everywhere else instead
//       follows, followFrom   in a video: the path its circle goes along
//               with, and the moment (microseconds) it's where area says
//               (@commonplace/video/place)
//     adjust:   see LAYER_RANGES; blurKind, one of BLURS
//     fill:     color, color2 ('' for one color), style ('line', 'round'),
//               turn (degrees)
//     text:     text, font, weight, size (of the picture's width), color,
//               align, outline (0..100), shadow (0..100)
//     picture:  src (a data: URL), w (of the picture's width), ratio
//     both:     x, y (the middle, 0..1 of the picture), turn (degrees)
//   ydoc.getArray('photo.strokes')  { layer, points: [x, y, ...] (0..1 of
//     the picture), size (0..1 of its width), soft (0..1), erase, lasso
//     (all inside it, rather than along it), keep: [r, g, b] (only what
//     was near this color) }
//
// Strokes are only ever added, so painting together merges, whoever paints.

import { $t } from '@commonplace/words'
import { LETTERS, lettersIn } from '@commonplace/type'
import { newId } from '@commonplace/core/ids'
import { gather, put, drop, inOrder, reorder } from '@commonplace/core/fields'

export const LAYERS = 'photo.layers'
export const STROKES = 'photo.strokes'
export const MAX_LAYERS = 24
export const BLENDS = [['normal', $t('Normal')], ['multiply', $t('Multiply')], ['screen', $t('Screen')], ['overlay', $t('Overlay')], ['soft', $t('Soft light')], ['hard', $t('Hard light')], ['darken', $t('Darken')], ['lighten', $t('Lighten')], ['add', $t('Add')], ['difference', $t('Difference')], ['color', $t('Color')], ['light', $t('Lightness')]]
export const BLURS = [['even', $t('Gaussian')], ['lens', $t('Lens')], ['motion', $t('Motion')], ['zoom', $t('Zoom')]]

// [least, most, step, what it's called]
export const LAYER_RANGES = {
  exposure: [-3, 3, 0.05, $t('Exposure')],
  contrast: [-100, 100, 1, $t('Contrast')],
  highlights: [-100, 100, 1, $t('Highlights')],
  shadows: [-100, 100, 1, $t('Shadows')],
  warmth: [-100, 100, 1, $t('Warmth')],
  tint: [-100, 100, 1, $t('Tint')],
  saturation: [-100, 100, 1, $t('Saturation')],
  hue: [-180, 180, 1, $t('Hue')],
  detail: [-100, 100, 1, $t('Detail')],
  blur: [0, 100, 1, $t('Blur')],
  blurTurn: [-180, 180, 1, $t('Angle')]
}
const ADJUSTS = Object.keys(LAYER_RANGES).filter((k) => k !== 'blurTurn')

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
const num = (or, lo, hi) => (x) => clamp(Number.isFinite(x) ? x : or, lo, hi)
const oneOf = (list, or) => (x) => (list.some((o) => (Array.isArray(o) ? o[0] : o) === x) ? x : or)
const color = (or) => (x) => (/^#[0-9a-f]{6}$/i.test(x) ? x.toLowerCase() : or)
const text = (most, or = '') => (x) => String(x ?? or).slice(0, most)
const pos = num(0.5, -0.5, 1.5)

function area (a) {
  if (a?.kind === 'line') return { kind: 'line', x1: pos(a.x1), y1: pos(a.y1), x2: pos(a.x2), y2: pos(a.y2) }
  if (a?.kind === 'round') return { kind: 'round', x: pos(a.x), y: pos(a.y), rx: clamp(Number(a.rx) || 0, 0.005, 2), ry: clamp(Number(a.ry) || 0, 0.005, 2), soft: clamp(Number(a.soft ?? 0.5) || 0, 0, 1) }
  return null
}

// What each field may be, whoever wrote it. (A src from someone else's app
// is only ever a picture kept in the file, never an address to fetch.)
const picture = (x) => (/^data:image\/(png|jpeg|webp|avif);base64,[a-z0-9+/=]+$/i.test(x) ? x : '')
const FIELDS = {
  name: text(60),
  visible: (x) => x !== false,
  opacity: num(100, 0, 100),
  blend: oneOf(BLENDS, 'normal'),
  area,
  shape: picture,
  like: color(''),
  likeReach: num(25, 0, 100),
  likeSoft: num(30, 0, 100),
  darkest: num(0, 0, 100),
  lightest: num(100, 0, 100),
  flipped: Boolean,
  follows: text(60),
  followFrom: num(0, 0, 1e13),
  ...Object.fromEntries(Object.entries(LAYER_RANGES).map(([k, [lo, hi]]) => [k, num(0, lo, hi)])),
  blurKind: oneOf(BLURS, 'even'),
  color: color('#ffffff'),
  color2: color(''),
  style: oneOf(['line', 'round'], 'line'),
  turn: num(0, -180, 180),
  text: text(2000),
  font: (x) => (x == null ? LETTERS : lettersIn(x)),
  weight: oneOf([300, 400, 600, 700, 900], 400),
  size: num(0.08, 0.005, 1),
  align: oneOf(['left', 'center', 'right'], 'center'),
  outline: num(0, 0, 100),
  shadow: num(0, 0, 100),
  src: picture,
  w: num(0.4, 0.01, 4),
  ratio: num(1, 0.01, 100),
  x: pos,
  y: pos
}
const KINDS = { adjust: $t('Change'), fill: $t('Color'), text: $t('Text'), picture: $t('Image'), cut: $t('Cutout') }

export function readLayers (ydoc) {
  const strokes = new Map()
  for (const s of ydoc.getArray(STROKES).toArray()) {
    if (!s || !Array.isArray(s.points) || s.points.length < 4) continue
    if (!strokes.has(s.layer)) strokes.set(s.layer, [])
    strokes.get(s.layer).push(s)
  }
  const list = [...gather(ydoc.getMap(LAYERS), 'order')].filter(([, f]) => KINDS[f.kind] && Number.isFinite(f.order)).map(([id, f]) => ({
    id,
    order: f.order,
    kind: f.kind,
    ...Object.fromEntries(Object.entries(FIELDS).map(([k, clean]) => [k, clean(f[k])])),
    name: f.name || KINDS[f.kind],
    strokes: strokes.get(id) || []
  }))
  return inOrder(list).slice(0, MAX_LAYERS)
}

// Whether something says where it shows (rather than all over).
export const isPartial = (l) => Boolean(l.area || l.shape || l.strokes.length || l.like || l.darkest > 0 || l.lightest < 100)

export function changesAnything (l) {
  if (!l.visible || !l.opacity) return false
  if (l.kind === 'adjust') return ADJUSTS.some((k) => l[k] !== 0) || l.blend !== 'normal'
  if (l.kind === 'cut') return isPartial(l)
  return l.kind === 'text' ? Boolean(l.text.trim()) : l.kind === 'picture' ? Boolean(l.src) : true
}

// fields: any of the above. Returns its id.
export function addLayer (ydoc, { kind = 'adjust', name = null, ...fields } = {}) {
  const map = ydoc.getMap(LAYERS)
  const layers = readLayers(ydoc)
  if (layers.length >= MAX_LAYERS) throw new Error($t('A photo can have up to {MAXLAYERS} layers.', { MAXLAYERS: MAX_LAYERS }))
  const id = newId()
  const n = layers.filter((l) => l.kind === kind).length
  ydoc.transact(() => put(map, id, { order: (layers.at(-1)?.order ?? 0) + 1, kind, name: name || `${KINDS[kind]}${n ? ` ${n + 1}` : ''}`, ...cleaned(fields) }))
  return id
}

const cleaned = (patch) => Object.fromEntries(Object.entries(patch).filter(([k]) => k in FIELDS).map(([k, x]) => [k, x == null ? null : FIELDS[k](x)]))

// (null takes a field away: an area, say.)
export function updateLayer (ydoc, id, patch) {
  const map = ydoc.getMap(LAYERS)
  if (!map.has(`${id}.order`)) return
  const { area: change, ...rest } = patch
  const next = cleaned(rest)
  if (change !== undefined) next.area = change && area({ ...map.get(`${id}.area`), ...change })
  ydoc.transact(() => put(map, id, next))
}

export function removeLayer (ydoc, id) {
  ydoc.transact(() => { drop(ydoc.getMap(LAYERS), id); clearStrokes(ydoc, id) })
}

// To just under another in the pile (null: to the top).
export const moveLayer = (ydoc, id, before = null) => ydoc.transact(() => reorder(ydoc.getMap(LAYERS), readLayers(ydoc), id, before))

export function copyLayer (ydoc, id) {
  const from = readLayers(ydoc).find((l) => l.id === id)
  if (!from) return null
  let made
  ydoc.transact(() => {
    const map = ydoc.getMap(LAYERS)
    made = addLayer(ydoc, { kind: from.kind, name: `${from.name} copy` })
    for (const [k, x] of Object.entries(gather(map).get(id))) if (!['order', 'name', 'kind'].includes(k)) map.set(`${made}.${k}`, x)
    if (from.strokes.length) ydoc.getArray(STROKES).push(from.strokes.map((s) => ({ ...s, layer: made })))
    const above = readLayers(ydoc)
    const i = above.findIndex((l) => l.id === id)
    if (above[i + 1] && above[i + 1].id !== made) moveLayer(ydoc, made, above[i + 1].id)
  })
  return made
}

// A brush stroke or a loop: points in 0..1 of the picture as taken.
export function addStroke (ydoc, id, { points, size = 0.05, soft = 0.6, erase = false, lasso = false, keep = null }) {
  if (!ydoc.getMap(LAYERS).has(`${id}.order`) || !Array.isArray(points) || points.length < (lasso ? 6 : 2)) return
  const pts = points.slice(0, 4000).map((n) => Math.round(clamp(n, -0.5, 1.5) * 10000) / 10000)
  ydoc.getArray(STROKES).push([{ layer: id, points: pts, size: clamp(size, 0.002, 0.5), soft: clamp(soft, 0, 1), erase: Boolean(erase), ...(lasso ? { lasso: true } : {}), ...(keep ? { keep: keep.slice(0, 3).map((n) => clamp(Math.round(n), 0, 255)) } : {}) }])
}

export function clearStrokes (ydoc, id) {
  const all = ydoc.getArray(STROKES)
  ydoc.transact(() => { for (let i = all.length - 1; i >= 0; i--) if (all.get(i)?.layer === id) all.delete(i, 1) })
}
