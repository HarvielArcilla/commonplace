// commonMaps data model: places, routes and areas on a map, in layers.
//
//   ydoc.getMap('map.items')   fields (core/fields.js): '<id>.<field>'.
//                              order, type ('place' | 'route' | 'area'),
//                              points: [[lon, lat, height?], …] (a place has
//                              one), holes: [points, …], name, note, color,
//                              layer (its id; none: loose)
//   ydoc.getMap('map.layers')  fields: order, name, hidden
//
// Points are kept whole: a route two people drag at once is as one of them
// left it, and its name, color and the rest merge on their own. No DOM code.

import { $t } from '@commonplace/words'
import { drop, gather, inOrder, put, reorder } from '@commonplace/core/fields'
import { newId } from '@commonplace/core/ids'
import { areaOf, lengthOf } from '@commonplace/formats/geo-measure'

export const ITEMS = 'map.items'
export const LAYERS = 'map.layers'
export const ROOTS = [ITEMS, LAYERS]
export const TYPES = ['place', 'route', 'area']
export const LEAST = { place: 1, route: 2, area: 3 }
export const TYPE_NAMES = { place: $t('Place'), route: $t('Route'), area: $t('Area') }
export const COLORS = [[$t('Green'), '#2c6e55'], [$t('Red'), '#b3372f'], [$t('Orange'), '#c0692a'], [$t('Blue'), '#2f6496'], [$t('Purple'), '#74508f'], [$t('Pink'), '#b0527c'], [$t('Gray'), '#5f6266']]
export const MOST_POINTS = 100000 // in one item
export const MOST_ITEMS = 5000 // brought in at once

const num = (n) => (Number.isFinite(n) ? n : 0)
const words = (v) => (typeof v === 'string' ? v : '')
const isPoint = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 540 && Math.abs(p[1]) <= 90
// (A tenth of a metre is closer than anyone points.)
const round = (p) => [Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6, ...(Number.isFinite(p[2]) ? [Math.round(p[2] * 10) / 10] : [])]
export const cleanPoints = (list) => (Array.isArray(list) ? list.slice(0, MOST_POINTS).filter(isPoint).map(round) : [])
export const isColor = (c) => /^#[0-9a-f]{6}$/i.test(c || '')

// ---- items -----------------------------------------------------------------------

// An item as it's kept is looked over once: what's kept doesn't change, only
// gets replaced.
const known = new WeakMap()
function pointsOf (kept) {
  if (!Array.isArray(kept)) return []
  let clean = known.get(kept)
  if (!clean) known.set(kept, clean = kept.length <= MOST_POINTS && kept.every(isPoint) ? kept : cleanPoints(kept))
  return clean
}

export function readItems (ydoc) {
  const layers = new Set(readLayers(ydoc).map((l) => l.id))
  return inOrder([...gather(ydoc.getMap(ITEMS), 'type')].map(([id, r]) => ({
    id,
    order: num(r.order),
    type: r.type,
    points: pointsOf(r.points),
    holes: Array.isArray(r.holes) ? r.holes.slice(0, 1000).map(pointsOf).filter((h) => h.length > 2) : [],
    name: words(r.name),
    note: words(r.note),
    color: isColor(r.color) ? r.color : COLORS[0][1],
    layer: layers.has(r.layer) ? r.layer : null
  })).filter((r) => TYPES.includes(r.type) && r.points.length >= LEAST[r.type]))
}

// Gives its id, or null when there's nothing to put there.
export function addItem (ydoc, { type, points, holes = null, ...fields }) {
  const clean = cleanPoints(points)
  if (clean.length < LEAST[type]) return null
  return addItems(ydoc, [{ type, points: clean, holes, ...fields }])[0]
}

export function addItems (ydoc, items) {
  const map = ydoc.getMap(ITEMS)
  let last = 0
  for (const [k, v] of map.entries()) if (k.endsWith('.order')) last = Math.max(last, num(v))
  return ydoc.transact(() => items.map(({ type, points, holes, name, note, color, layer }) => {
    const id = newId()
    put(map, id, { type, order: ++last, points, holes: holes?.length ? holes.map(cleanPoints) : null, name: name || null, note: note || null, color: color || null, layer: layer || null })
    return id
  }))
}

export function setItem (ydoc, id, fields) {
  const map = ydoc.getMap(ITEMS)
  if (!map.has(`${id}.type`)) return
  const clean = { ...fields }
  if (clean.points) { clean.points = cleanPoints(clean.points); if (clean.points.length < LEAST[map.get(`${id}.type`)]) return }
  for (const k of ['name', 'note']) if (clean[k] === '') clean[k] = null
  ydoc.transact(() => put(map, id, clean))
}
export const removeItems = (ydoc, ids) => ydoc.transact(() => { for (const id of ids) drop(ydoc.getMap(ITEMS), id) })
export const moveItem = (ydoc, id, before) => ydoc.transact(() => reorder(ydoc.getMap(ITEMS), readItems(ydoc), id, before))

// ---- layers ----------------------------------------------------------------------

export const readLayers = (ydoc) => inOrder([...gather(ydoc.getMap(LAYERS), 'name')].map(([id, r]) => ({ id, order: num(r.order), name: words(r.name), hidden: r.hidden === true })))
export function addLayer (ydoc, name) {
  const id = newId()
  const all = readLayers(ydoc)
  ydoc.transact(() => put(ydoc.getMap(LAYERS), id, { name: String(name || $t('Layer {n}', { n: all.length + 1 })).slice(0, 200), order: (all.at(-1)?.order ?? 0) + 1 }))
  return id
}
export const setLayer = (ydoc, id, fields) => ydoc.transact(() => { if (ydoc.getMap(LAYERS).has(`${id}.name`)) put(ydoc.getMap(LAYERS), id, fields) })
// With what's in it, or leaving that loose.
export function removeLayer (ydoc, id, { keep = false } = {}) {
  ydoc.transact(() => {
    for (const i of readItems(ydoc)) if (i.layer === id) { if (keep) put(ydoc.getMap(ITEMS), i.id, { layer: null }); else drop(ydoc.getMap(ITEMS), i.id) }
    drop(ydoc.getMap(LAYERS), id)
  })
}

// What shows: not in a hidden layer.
export function shownItems (ydoc) {
  const hidden = new Set(readLayers(ydoc).filter((l) => l.hidden).map((l) => l.id))
  return readItems(ydoc).filter((i) => !hidden.has(i.layer))
}

// ---- from files --------------------------------------------------------------------

const AS = { point: 'place', line: 'route', area: 'area' }

// Shapes as formats/geo.js reads them, into a layer of their own. Gives how
// many, and how many there was no room for.
export function putInPlaces (ydoc, shapes, name = null) {
  const some = shapes.slice(0, MOST_ITEMS)
  return ydoc.transact(() => {
    const layer = name ? addLayer(ydoc, name) : null
    const items = some.map((s) => ({ type: AS[s.kind], points: thinned(cleanPoints(s.points)), holes: s.holes, name: words(s.name).slice(0, 500), note: words(s.note).slice(0, 5000), color: isColor(s.color) ? s.color : null, layer })).filter((i) => i.points.length >= LEAST[i.type])
    addItems(ydoc, items)
    return { added: items.length, left: shapes.length - items.length, layer }
  })
}

// A watch keeps a point a second. Those within a couple of metres of the
// line without them go: it looks the same at any size a street map has.
function thinned (points) {
  if (points.length < 500) return points
  const [, lat] = points[0]
  const [kx, ky] = [111320 * Math.cos(lat * Math.PI / 180), 111320]
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const todo = [[0, points.length - 1]]
  while (todo.length) {
    const [a, b] = todo.pop()
    const [dx, dy] = [(points[b][0] - points[a][0]) * kx, (points[b][1] - points[a][1]) * ky]
    const len = dx * dx + dy * dy
    let far = 0
    let at = -1
    for (let i = a + 1; i < b; i++) {
      const [px, py] = [(points[i][0] - points[a][0]) * kx, (points[i][1] - points[a][1]) * ky]
      const t = len ? Math.max(0, Math.min(1, (px * dx + py * dy) / len)) : 0
      // (A height counts as much as a step aside.)
      const h = points[i][2] == null ? 0 : points[i][2] - ((points[a][2] ?? 0) + ((points[b][2] ?? 0) - (points[a][2] ?? 0)) * t)
      const d = Math.max(Math.hypot(px - t * dx, py - t * dy), Math.abs(h) / 2)
      if (d > far) { far = d; at = i }
    }
    if (far > 1.5) { keep[at] = 1; todo.push([a, at], [at, b]) }
  }
  return points.filter((_, i) => keep[i])
}

// ---- saying what's there -------------------------------------------------------------

export const boundsOf = (items) => {
  const b = [Infinity, Infinity, -Infinity, -Infinity]
  for (const i of items) for (const [x, y] of i.points) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y) }
  return b[0] <= b[2] ? b : null
}
export const sizeOf = (i) => (i.type === 'route' ? lengthOf(i.points) : i.type === 'area' ? Math.max(0, areaOf(i.points) - i.holes.reduce((n, h) => n + areaOf(h), 0)) : 0)

export const preview = (ydoc) => readItems(ydoc).map((i) => i.name).filter(Boolean).slice(0, 20).join(', ').slice(0, 300)
export const searchWords = (ydoc) => [...readLayers(ydoc).map((l) => l.name), ...readItems(ydoc).flatMap((i) => [i.name, i.note])].filter(Boolean).join('\n')
// What's on it in miniature, for the Drive to draw (renderer/covers.js): a
// few points of each shape, and no more than it takes.
const COVER = { items: 60, points: 80, all: 600 }
export function thumbnail (ydoc) {
  const items = []
  let left = COVER.all
  for (const i of shownItems(ydoc)) {
    if (items.length === COVER.items || left < 2) break
    const most = Math.min(COVER.points, left)
    const step = Math.max(1, (i.points.length - 1) / (most - 1))
    const points = Array.from({ length: Math.min(most, i.points.length) }, (_, n) => i.points[Math.round(n * step)].slice(0, 2))
    left -= points.length
    items.push({ type: i.type, name: i.name.slice(0, 60), color: i.color, points })
  }
  return items.length ? { items } : null
}
