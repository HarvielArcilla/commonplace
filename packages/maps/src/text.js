// A map as GeoJSON, which is what it is on disk: other map apps read it, and
// a script or an AI can change it. Coming back, an item is known by its id
// (or, without one, by what it's called and where it is), so only what's
// different is written.

import { put } from '@commonplace/core/fields'
import { addItems, addLayer, cleanPoints, COLORS, isColor, ITEMS, LEAST, readItems, readLayers, removeItems } from './model.js'

const KIND = { place: 'Point', route: 'LineString', area: 'Polygon' }
const TYPE = { Point: 'place', LineString: 'route', Polygon: 'area' }
const ring = (points) => { const [a, b] = [points[0], points.at(-1)]; return a[0] === b[0] && a[1] === b[1] ? points : [...points, a] }
const open = (points) => { const [a, b] = [points[0], points.at(-1)]; return points.length > 3 && a[0] === b[0] && a[1] === b[1] ? points.slice(0, -1) : points }
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b)

export function features (ydoc, items = readItems(ydoc)) {
  const layers = new Map(readLayers(ydoc).map((l) => [l.id, l.name]))
  return items.map((i) => ({
    type: 'Feature',
    id: i.id,
    properties: { name: i.name, ...(i.note ? { description: i.note } : {}), ...(i.color === COLORS[0][1] ? {} : { color: i.color }), ...(i.layer ? { layer: layers.get(i.layer) } : {}) },
    geometry: { type: KIND[i.type], coordinates: i.type === 'place' ? i.points[0] : i.type === 'route' ? i.points : [i.points, ...i.holes].map(ring) }
  }))
}

// (An item to a line, so a change to one is a change to one line.)
export function readText (ydoc) {
  const list = features(ydoc)
  return `{ "type": "FeatureCollection", "features": [${list.length ? `\n${list.map((f) => JSON.stringify(f)).join(',\n')}\n` : ''}] }\n`
}

export function writeText (ydoc, text) {
  let data
  try { data = JSON.parse(text) } catch { return } // (half written: next time)
  if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features)) return
  const had = new Map(readItems(ydoc).map((i) => [i.id, i]))
  const layers = new Map(readLayers(ydoc).map((l) => [l.name, l.id]))
  ydoc.transact(() => {
    const layerOf = (name) => { if (typeof name !== 'string' || !name) return null; if (!layers.has(name)) layers.set(name, addLayer(ydoc, name)); return layers.get(name) }
    const seen = new Set()
    const fresh = []
    for (const f of data.features) {
      const type = TYPE[f?.geometry?.type]
      const c = f?.geometry?.coordinates
      if (!type || !Array.isArray(c)) continue
      const points = type === 'area' ? open(cleanPoints(c[0])) : cleanPoints(type === 'place' ? [c] : c)
      if (points.length < LEAST[type]) continue
      const p = f.properties || {}
      const it = { type, points, holes: type === 'area' && c.length > 1 ? c.slice(1).map((r) => open(cleanPoints(r))).filter((r) => r.length > 2) : null, name: String(p.name ?? '') || null, note: String(p.description ?? '') || null, color: isColor(p.color) && p.color !== COLORS[0][1] ? p.color : null, layer: layerOf(p.layer) }
      const was = had.get(f.id) || (f.id == null ? [...had.values()].find((h) => !seen.has(h.id) && h.type === type && h.name === (it.name || '') && same(h.points, points)) : null)
      if (!was || seen.has(was.id)) { fresh.push(it); continue }
      seen.add(was.id)
      // (What reads the same is left as it is.)
      const { points: next, holes, ...rest } = it
      const areas = was.holes.map(open)
      put(ydoc.getMap(ITEMS), was.id, { ...rest, ...(same(open(was.points), open(next)) ? {} : { points: next }), ...(same(areas, holes || []) ? {} : { holes }) })
    }
    removeItems(ydoc, [...had.keys()].filter((id) => !seen.has(id)))
    addItems(ydoc, fresh)
  }, null)
}
