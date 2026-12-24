// Shapes drawn with the pen, and any shape as a path: its points, the SVG for
// it, and the box around it. No DOM code.
//
// A path's fields on its Y.Map (besides a shape's own: x, y, w, h, color...):
//   'n.<id>'  a point: [part, order, x, y, ix, iy, ox, oy]: which piece of
//             the path it's in and its place along it, where it is, and its
//             two handles, from it (0, 0: a corner)
//   view      [x, y, w, h]: the part of the points' own space that the box
//             x, y, w, h shows
//   open      not joined up at the end
//
// Points keep their own units: moving, resizing or turning a path writes its
// box and leaves them alone, so people moving different points of one path
// (while someone else drags the whole of it) never undo each other.

import { newId } from '@commonplace/core/fields'

const round = (n) => Math.round(n * 1000) / 1000

// [{ id, part, order, x, y, ix, iy, ox, oy }], in order.
export function nodesOf (s) {
  const out = []
  for (const [k, p] of Object.entries(s)) {
    if (!k.startsWith('n.') || !Array.isArray(p) || p.length < 8 || !p.every(Number.isFinite)) continue
    const [part, order, x, y, ix, iy, ox, oy] = p
    out.push({ id: k.slice(2), part, order, x, y, ix, iy, ox, oy })
  }
  return out.sort((a, b) => a.part - b.part || a.order - b.order || (a.id < b.id ? -1 : 1))
}
export const nodeField = (n) => ({ [`n.${n.id}`]: [n.part, n.order, n.x, n.y, n.ix, n.iy, n.ox, n.oy].map(round) })
export const newNode = (part, order, x, y, more = {}) => ({ id: newId(), part, order, x, y, ix: 0, iy: 0, ox: 0, oy: 0, ...more })

export function partsOf (nodes) {
  const parts = new Map()
  for (const n of nodes) { if (!parts.has(n.part)) parts.set(n.part, []); parts.get(n.part).push(n) }
  return [...parts.values()]
}

// The curves between points: [[from, handle, handle, to], ...], each [x, y].
export function curvesOf (nodes, open = false) {
  return partsOf(nodes).flatMap((list) => list.map((a, i) => {
    const b = list[(i + 1) % list.length]
    if (list.length < 2 || (open && i === list.length - 1)) return null
    return { a, b, c: [[a.x, a.y], [a.x + a.ox, a.y + a.oy], [b.x + b.ix, b.y + b.iy], [b.x, b.y]] }
  }).filter(Boolean))
}

const along = ([p0, p1, p2, p3], t, k) => (1 - t) ** 3 * p0[k] + 3 * (1 - t) ** 2 * t * p1[k] + 3 * (1 - t) * t * t * p2[k] + t ** 3 * p3[k]
export const pointOn = (c, t) => [along(c, t, 0), along(c, t, 1)]

// The box around the curves themselves (their handles can lie outside it).
export function nodesBox (nodes, open = false) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  const see = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y) }
  for (const n of nodes) see(n.x, n.y)
  for (const { c } of curvesOf(nodes, open)) {
    for (const k of [0, 1]) {
      const [p0, p1, p2, p3] = c.map((p) => p[k])
      const a = -p0 + 3 * p1 - 3 * p2 + p3
      const b = 2 * (p0 - 2 * p1 + p2)
      const d = p1 - p0
      const roots = Math.abs(a) < 1e-9 ? (Math.abs(b) < 1e-9 ? [] : [-d / b]) : (() => { const q = b * b - 4 * a * d; return q < 0 ? [] : [(-b + Math.sqrt(q)) / (2 * a), (-b - Math.sqrt(q)) / (2 * a)] })()
      for (const t of roots) if (t > 0 && t < 1) see(...pointOn(c, t))
    }
  }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : { x: 0, y: 0, w: 0, h: 0 }
}

// From the points' space to the canvas's, and back. (A path flat one way
// has no scale that way.)
export function toCanvas (s) {
  const [vx, vy, vw, vh] = s.view || [0, 0, 1, 1]
  const kx = vw ? s.w / vw : 1
  const ky = vh ? s.h / vh : 1
  return { kx, ky, out: (x, y) => [s.x + (x - vx) * kx, s.y + (y - vy) * ky], in: (x, y) => [vx + (x - s.x) / kx, vy + (y - s.y) / ky] }
}
export function onCanvas (s) {
  const { kx, ky, out } = toCanvas(s)
  return nodesOf(s).map((n) => { const [x, y] = out(n.x, n.y); return { ...n, x, y, ix: n.ix * kx, iy: n.iy * ky, ox: n.ox * kx, oy: n.oy * ky } })
}

// A path's fields for these points, given where they are on the canvas: what
// a new one is made with.
export function pathFields (nodes, open = false) {
  const b = nodesBox(nodes, open)
  return { type: 'path', ...b, view: [b.x, b.y, b.w, b.h], open, ...Object.assign({}, ...nodes.map(nodeField)) }
}

// After its points have moved: the box it has now. (The points stay.)
export function refit (s) {
  const { kx, ky, out } = toCanvas(s)
  const b = nodesBox(nodesOf(s), s.open)
  const [x, y] = out(b.x, b.y)
  const next = { x, y, w: b.w * kx, h: b.h * ky }
  if (s.turn) {
    // (Its middle has moved, and it's turned about that: keep it in place.)
    const [cx, cy] = [s.x + s.w / 2, s.y + s.h / 2]
    const [mx, my] = [next.x + next.w / 2 - cx, next.y + next.h / 2 - cy]
    const [cos, sin] = [Math.cos((s.turn * Math.PI) / 180), Math.sin((s.turn * Math.PI) / 180)]
    next.x += cos * mx - sin * my - mx
    next.y += sin * mx + cos * my - my
  }
  return { ...next, view: [b.x, b.y, b.w, b.h] }
}

const f = (n) => String(Math.round(n * 100) / 100)
export function nodesD (nodes, open = false) {
  return partsOf(nodes).map((list) => {
    let d = `M${f(list[0].x)} ${f(list[0].y)}`
    const to = (a, b) => (a.ox || a.oy || b.ix || b.iy ? `C${f(a.x + a.ox)} ${f(a.y + a.oy)} ${f(b.x + b.ix)} ${f(b.y + b.iy)} ${f(b.x)} ${f(b.y)}` : `L${f(b.x)} ${f(b.y)}`)
    for (let i = 1; i < list.length; i++) d += to(list[i - 1], list[i])
    if (!open && list.length > 1) d += `${list.at(-1).ox || list.at(-1).oy || list[0].ix || list[0].iy ? to(list.at(-1), list[0]) : ''}Z`
    return d
  }).join('')
}

const CIRCLE = 0.5522847498

// Any shape that has an outline, as points on the canvas (unturned); null for
// one that hasn't (text, a picture).
export function outlineOf (s) {
  const { x, y, w, h } = s
  const node = (i, px, py, more) => newNode(0, i, px, py, more)
  if (s.type === 'path') return onCanvas(s)
  if (s.type === 'rect' || s.type === 'frame') {
    const r = Math.min(s.radius || 0, w / 2, h / 2)
    if (!r) return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([a, b], i) => node(i, a, b))
    const k = r * CIRCLE
    return [
      [x, y + r, { oy: -k }], [x + r, y, { ix: -k }], [x + w - r, y, { ox: k }], [x + w, y + r, { iy: -k }],
      [x + w, y + h - r, { oy: k }], [x + w - r, y + h, { ix: k }], [x + r, y + h, { ox: -k }], [x, y + h - r, { iy: k }]
    ].map(([a, b, more], i) => node(i, a, b, more))
  }
  if (s.type === 'ellipse') {
    const [rx, ry] = [(w / 2) * CIRCLE, (h / 2) * CIRCLE]
    return [
      [x + w / 2, y, { ix: -rx, ox: rx }], [x + w, y + h / 2, { iy: -ry, oy: ry }], [x + w / 2, y + h, { ix: rx, ox: -rx }], [x, y + h / 2, { iy: ry, oy: -ry }]
    ].map(([a, b, more], i) => node(i, a, b, more))
  }
  if (s.type === 'polygon') return polygonPoints(s).map(([a, b], i) => node(i, a, b))
  return null
}

// A shape with this many corners, or a star with that many arms (inner: how
// far in the corners between them are, 0..1).
export function polygonPoints ({ x, y, w, h, sides = 6, star = 0 }) {
  const n = Math.max(3, Math.min(60, Math.round(sides)))
  const count = star ? n * 2 : n
  return Array.from({ length: count }, (_, i) => {
    const a = (i / count) * 2 * Math.PI - Math.PI / 2
    const r = star && i % 2 ? 1 - star : 1
    return [x + w / 2 + Math.cos(a) * r * w / 2, y + h / 2 + Math.sin(a) * r * h / 2]
  })
}

// How near a place is to the curves (both on the canvas): { far, a, t }, a
// being the point the nearest curve starts from and t how far along it.
export function nearest (nodes, open, px, py) {
  let best = null
  for (const { a, b, c } of curvesOf(nodes, open)) {
    for (let i = 0; i <= 32; i++) {
      const [x, y] = pointOn(c, i / 32)
      const far = Math.hypot(x - px, y - py)
      if (!best || far < best.far) best = { far, a, b, t: i / 32, c }
    }
  }
  return best
}

// A curve cut in two at t: the handles of the ends, and the new point.
export function cutCurve ([p0, p1, p2, p3], t) {
  const mix = (a, b) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  const [a, b, c] = [mix(p0, p1), mix(p1, p2), mix(p2, p3)]
  const [d, e] = [mix(a, b), mix(b, c)]
  const m = mix(d, e)
  const from = (h, p) => [h[0] - p[0], h[1] - p[1]]
  return { out: from(a, p0), at: m, atIn: from(d, m), atOut: from(e, m), into: from(c, p3) }
}

// Whether a place is inside (both on the canvas), by how often a line from it
// crosses the outline.
export function insidePath (nodes, px, py) {
  let odd = false
  for (const { c } of curvesOf(nodes)) {
    const straight = Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) + Math.hypot(c[2][0] - c[3][0], c[2][1] - c[3][1]) < 1e-6
    const n = straight ? 1 : 16
    let [x1, y1] = c[0]
    for (let i = 1; i <= n; i++) {
      const [x2, y2] = pointOn(c, i / n)
      if ((y1 > py) !== (y2 > py) && px < ((x2 - x1) * (py - y1)) / (y2 - y1) + x1) odd = !odd
      ;[x1, y1] = [x2, y2]
    }
  }
  return odd
}

// Turned about a place, for joining shapes that are.
export function turnNodes (nodes, deg, cx, cy) {
  if (!deg) return nodes
  const [cos, sin] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]
  const r = (x, y) => [cos * x - sin * y, sin * x + cos * y]
  return nodes.map((n) => { const [x, y] = r(n.x - cx, n.y - cy); const [ix, iy] = r(n.ix, n.iy); const [ox, oy] = r(n.ox, n.oy); return { ...n, x: cx + x, y: cy + y, ix, iy, ox, oy } })
}
