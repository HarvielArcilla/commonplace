// What's on a map, drawn on its sheet (map-plate.js): areas, then routes,
// then places with their names. For a file's own (map-view.js), commonMaps
// (maps-view.js) and pictures of either.
//
//   thing: { type: 'place' | 'route' | 'area', xy: [[x, y], …] in map
//            measure, inner: [[[x, y], …], …], name, color }

import { X, Y } from './map-math.js'

const AS = { line: 'route', area: 'area', point: 'place' }
// From a file (formats/geo.js), and from a map of ours (maps/model.js).
export const thingsOf = (shapes) => shapes.map((s) => ({ type: AS[s.kind], name: s.name, color: s.color || null, xy: toXY(s.points), inner: (s.holes || []).map(toXY) }))
export const thingsFrom = (items) => items.map((i) => ({ id: i.id, type: i.type, name: i.name, color: i.color, shown: true, points: i.points, holes: i.holes, xy: toXY(i.points), inner: i.holes.map(toXY) }))

export const toXY = (points) => points.map((p) => [X(p[0]), Y(p[1])])

// color: for those without one. picked(thing): drawn as chosen.
export function paintThings (plate, g, c, things, { color, picked = () => false, ends = false } = {}) {
  const paper = c('--paper')
  for (const t of things) {
    if (t.type !== 'area') continue
    const ink = t.color || color
    g.beginPath()
    for (const ring of [t.xy, ...t.inner]) plate.trace(g, ring, true)
    g.globalAlpha = picked(t) ? 0.24 : 0.14
    g.fillStyle = ink
    g.fill('evenodd')
    g.globalAlpha = 1
    g.strokeStyle = ink
    g.lineWidth = picked(t) ? 2.5 : 1.5
    g.stroke()
  }
  for (const t of things) {
    if (t.type !== 'route') continue
    for (const [stroke, width] of [[paper, picked(t) ? 8 : 6], [t.color || color, picked(t) ? 4 : 2.5]]) { g.beginPath(); plate.trace(g, t.xy); g.strokeStyle = stroke; g.lineWidth = width; g.stroke() }
  }
  const dot = (p, r, fill, stroke, width) => { const [a, b] = plate.px(p); g.beginPath(); g.arc(a, b, r, 0, 7); g.fillStyle = fill; g.fill(); g.strokeStyle = stroke; g.lineWidth = width; g.stroke() }
  // (Where a walk begins and ends.)
  const routes = things.filter((t) => t.type === 'route')
  if (ends && routes.length === 1) { const [r] = routes; const ink = r.color || color; dot(r.xy[0], 5, paper, ink, 2); dot(r.xy.at(-1), 5, ink, ink, 2) }
  const places = things.filter((t) => t.type === 'place').map((t) => [t, ...plate.px(t.xy[0])]).filter(([, a, b]) => a > -20 && b > -20 && a < plate.W + 20 && b < plate.H + 20)
  for (const [t] of places) dot(t.xy[0], picked(t) ? 7 : 5, t.color || color, paper, picked(t) ? 2.5 : 1.75)
  const named = plate.namer(g, c, places.length < 400 ? places.map(([, a, b]) => [a, b, 6]) : [])
  for (const [t, a, b] of places) if (t.name) named(t.name, a + 11, b)
  for (const t of things) {
    if (t.type === 'place' || !t.name || !t.shown) continue
    const [a, b] = plate.px(t.type === 'area' ? middle(t.xy) : t.xy[t.xy.length >> 1])
    if (a > 0 && b > 0 && a < plate.W && b < plate.H) named(t.name, a + 8, b)
  }
}

// How far in to go to show them all, at most: a route or an area says where it
// is by its shape; places alone, without streets, by the coast.
export const closestTo = (things) => (streets) => (streets || things().some((t) => t.type !== 'place') ? 2 ** 25 : 2 ** 15)

export const middle = (xy) => [xy.reduce((n, p) => n + p[0], 0) / xy.length, xy.reduce((n, p) => n + p[1], 0) / xy.length]
