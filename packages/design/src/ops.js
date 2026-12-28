// What can be done to a path: fewer points, smoother, rounder corners, larger
// or smaller all round, its line as a shape; shapes between two others; and
// the same shapes over and over. All give points on the canvas or a new
// shape's fields. No DOM code.

import { FillRule, PathBoolean, PathBooleanOperation, pathFromPathData, pathToPathData } from 'path-bool'
import { nodesFrom, outlineD } from './combine.js'
import { cornersOf, fitted } from './fit.js'
import { ribbonD, trace, tracesOf } from './lines.js'
import { newNode, nodesD, nodesOf, outlineOf, partsOf, turnNodes } from './path.js'

// Its points where they are once it's turned.
const turnedNodes = (s) => { const nodes = outlineOf(s); return nodes && turnNodes(nodes, s.turn || 0, s.x + s.w / 2, s.y + s.h / 2) }
// Whether the way it goes changes there, by more than a smooth line's would.
function isCorner (n, i, list) {
  const [a, b] = [list[(i - 1 + list.length) % list.length], list[(i + 1) % list.length]]
  const into = n.ix || n.iy ? [-n.ix, -n.iy] : [n.x - a.x - a.ox, n.y - a.y - a.oy]
  const out = n.ox || n.oy ? [n.ox, n.oy] : [b.x + b.ix - n.x, b.y + b.iy - n.y]
  return into[0] * out[0] + into[1] * out[1] < Math.cos(0.45) * Math.hypot(...into) * Math.hypot(...out)
}

// As few points as stay within so far of it.
export function simplified (s, within) {
  if (s.type === 'pen') { const { points } = tracesOf(s)[0] || { points: [] }; return fitted(points, { within, corners: cornersOf(points, false, 60, 3) }) }
  return partsOf(turnedNodes(s) || []).flatMap((list, part) => {
    const { points } = trace(list, Boolean(s.open))
    const sharp = list.filter(isCorner).map((n) => points.findIndex((p) => Math.hypot(p[0] - n.x, p[1] - n.y) < 1e-6)).filter((i) => i >= 0)
    return fitted(points, { closed: !s.open, within, corners: sharp, part })
  })
}

// Bent evenly through all of its points, and few of them where it was drawn
// by hand.
export function smoothed (s, within) {
  const nodes = s.type === 'pen' || nodesOf(s).length > 24 ? simplified(s, within) : turnedNodes(s) || []
  return partsOf(nodes).flatMap((list) => list.map((n, i) => {
    const ends = (s.open || s.type === 'pen') && (i === 0 || i === list.length - 1)
    const [a, b] = [list[(i - 1 + list.length) % list.length], list[(i + 1) % list.length]]
    const [p, q] = [Math.hypot(n.x - a.x, n.y - a.y), Math.hypot(b.x - n.x, b.y - n.y)]
    const all = Math.hypot(b.x - a.x, b.y - a.y) || 1
    const [u, v] = [(b.x - a.x) / all, (b.y - a.y) / all]
    return ends ? { ...n, ix: 0, iy: 0, ox: 0, oy: 0 } : { ...n, ix: -u * p / 3, iy: -v * p / 3, ox: u * q / 3, oy: v * q / 3 }
  }))
}

// Corners rounded off, by a circle of radius r where there's room for it.
export function rounded (s, r) {
  return partsOf(turnedNodes(s) || []).flatMap((list, part) => {
    const n = list.length
    const out = []
    const put = (x, y, more = {}) => out.push(newNode(part, out.length, x, y, more))
    list.forEach((b, i) => {
      const ends = s.open && (i === 0 || i === n - 1)
      const [a, c] = [list[(i - 1 + n) % n], list[(i + 1) % n]]
      // (Only between straight lines: a curve's end isn't a circle's.)
      const straight = !a.ox && !a.oy && !b.ix && !b.iy && !b.ox && !b.oy && !c.ix && !c.iy
      if (ends || !straight || n < 3) { put(b.x, b.y, { ix: b.ix, iy: b.iy, ox: b.ox, oy: b.oy }); return }
      const [p, q] = [[a.x - b.x, a.y - b.y], [c.x - b.x, c.y - b.y]]
      const [lp, lq] = [Math.hypot(...p), Math.hypot(...q)]
      const angle = Math.acos(Math.max(-1, Math.min(1, (p[0] * q[0] + p[1] * q[1]) / (lp * lq || 1))))
      if (!lp || !lq || angle > Math.PI - 0.02 || angle < 0.02) { put(b.x, b.y); return }
      const cut = Math.min(r / Math.tan(angle / 2), lp / 2, lq / 2)
      const real = cut * Math.tan(angle / 2)
      const arm = (4 / 3) * Math.tan((Math.PI - angle) / 4) * real
      const [u, v] = [p.map((x) => x / lp), q.map((x) => x / lq)]
      put(b.x + u[0] * cut, b.y + u[1] * cut, { ox: -u[0] * arm, oy: -u[1] * arm })
      put(b.x + v[0] * cut, b.y + v[1] * cut, { ix: -v[0] * arm, iy: -v[1] * arm })
    })
    return out
  })
}

const sum = (list, how) => new PathBoolean(list).get(PathBooleanOperation[how]).map(pathToPathData).join(' ')
const dOf = (points) => `M${points.map((p) => p.map((n) => n.toFixed(3)).join(' ')).join('L')}Z`

// Everything within r of a line, as one shape's `d`: round where it turns,
// and at its ends unless they're flat.
function around ({ points, closed }, r, flat = false) {
  const list = points.filter((p, i) => !i || Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) > 1e-4)
  const n = list.length
  const side = (order) => {
    const out = []
    const m = order.length
    for (let i = 0; i < (closed ? m : m - 1); i++) {
      const [a, b, c] = [order[i], order[(i + 1) % m], order[(i + 2) % m]]
      const way = Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.PI / 2
      out.push([a[0] + Math.cos(way) * r, a[1] + Math.sin(way) * r], [b[0] + Math.cos(way) * r, b[1] + Math.sin(way) * r])
      if (!closed && i === m - 2) { if (!flat) for (let k = 1; k < 12; k++) out.push([b[0] + Math.cos(way + (Math.PI * k) / 12) * r, b[1] + Math.sin(way + (Math.PI * k) / 12) * r]); continue }
      // Round the outside of a turn.
      const next = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.PI / 2
      const turn = ((next - way + 3 * Math.PI) % (2 * Math.PI)) - Math.PI
      if (turn > 0.05) { const some = Math.ceil(turn / 0.25); for (let k = 1; k < some; k++) out.push([b[0] + Math.cos(way + (turn * k) / some) * r, b[1] + Math.sin(way + (turn * k) / some) * r]) }
      // (On the inside it goes by the point, and what crosses is cleaned up.)
      if (turn < -0.05) out.push(b)
    }
    return out
  }
  if (n < 2) return ''
  if (!closed) return dOf([...side(list), ...side([...list].reverse())])
  return dOf(side(list)) + dOf(side([...list].reverse()))
}

// Points of a `d` made of many short lines, as curves again.
function curved (d, within = 0.35) {
  return partsOf(nodesFrom(d).nodes).filter((list) => list.length > 2).flatMap((list, part) => {
    // (What's hardly apart is one point, or a corner between two isn't seen.)
    const points = list.map((n) => [n.x, n.y]).filter((p, i, all) => { const q = all.at(i - 1); return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.05 })
    return fitted(points, { closed: true, within, corners: cornersOf(points, true, 35, 1), part })
  })
}
const cleaned = (d) => sum([{ path: pathFromPathData(d), fillRule: FillRule.NonZero }, { path: pathFromPathData(d), fillRule: FillRule.NonZero }], 'Union')

// What's inside any of its pieces, going round the same way: one shape.
export const asOne = (nodes) => nodesFrom(cleaned(nodesD(nodes))).nodes

// A shape's line, as a shape. w: how wide it is.
export function outlined (s, w) {
  const d = s.profile ? ribbonD(s, w) : tracesOf(s).map((t) => around(t, w / 2, s.cap === 'butt')).join('')
  if (!d) return []
  const nodes = curved(cleaned(d), Math.min(0.5, w / 12))
  return turnNodes(nodes, s.turn || 0, s.x + s.w / 2, s.y + s.h / 2)
}

// A shape larger (or smaller: by less than nothing) by so much all round.
export function grown (s, by) {
  if (!by || s.open) return turnedNodes(s)
  const band = tracesOf(s).map((t) => around(t, Math.abs(by))).join('')
  const own = outlineD({ ...s, turn: 0 })
  const d = sum([{ path: pathFromPathData(own), fillRule: FillRule.EvenOdd }, { path: pathFromPathData(cleaned(band)), fillRule: FillRule.EvenOdd }], by > 0 ? 'Union' : 'Difference')
  return d.trim() ? turnNodes(curved(d), s.turn || 0, s.x + s.w / 2, s.y + s.h / 2) : []
}

// Two open paths as one, from the ends nearest each other.
export function joinedUp (a, b) {
  let [p, q] = [a, b].map((s) => [...(turnedNodes(s) || [])])
  const far = (m, n) => Math.hypot(m.x - n.x, m.y - n.y)
  const ways = [[p.at(-1), q[0], false, false], [p.at(-1), q.at(-1), false, true], [p[0], q[0], true, false], [p[0], q.at(-1), true, true]].sort((m, n) => far(m[0], m[1]) - far(n[0], n[1]))
  const [, , first, second] = ways[0]
  if (first) p = backwards(p)
  if (second) q = backwards(q)
  const touching = far(p.at(-1), q[0]) < 0.5
  if (touching) Object.assign(p.at(-1), { ox: q[0].ox, oy: q[0].oy })
  return [...p, ...(touching ? q.slice(1) : q)].map((n, i) => ({ ...newNode(0, i, n.x, n.y), ix: n.ix, iy: n.iy, ox: n.ox, oy: n.oy }))
}
export const backwards = (nodes) => [...nodes].reverse().map((n, i) => ({ ...n, order: i, ix: n.ox, iy: n.oy, ox: n.ix, oy: n.iy }))

// ---- between two shapes --------------------------------------------------------------

const hex = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : null)
const mixed = (a, b, k) => { const [p, q] = [hex(a), hex(b)]; return p && q ? `#${p.map((n, i) => Math.round(n + (q[i] - n) * k).toString(16).padStart(2, '0')).join('')}` : k < 0.5 ? a : b }
const SAME = ['x', 'y', 'w', 'h', 'turn', 'radius', 'strokeWidth', 'opacity', 'star', 'blur']
// n steps from one shape to another: how each one looks, and is.
export function blended (a, b, n) {
  const alike = a.type === b.type && a.type !== 'path' && (a.sides || 0) === (b.sides || 0) && Boolean(a.star) === Boolean(b.star)
  const POINTS = 96
  const even = (s) => {
    const { points } = trace(partsOf(turnedNodes(s) || [])[0] || [], Boolean(s.open))
    const all = s.open ? points : [...points, points[0]]
    const far = [0]
    for (let i = 1; i < all.length; i++) far.push(far[i - 1] + Math.hypot(all[i][0] - all[i - 1][0], all[i][1] - all[i - 1][1]))
    let j = 1
    return Array.from({ length: POINTS }, (_, i) => { const d = (far.at(-1) * i) / (s.open ? POINTS - 1 : POINTS); while (j < far.length - 1 && far[j] < d) j++; const k = (d - far[j - 1]) / (far[j] - far[j - 1] || 1); return [0, 1].map((x) => all[j - 1][x] + (all[j][x] - all[j - 1][x]) * k) })
  }
  let [p, q] = alike ? [] : [even(a), even(b)]
  if (!alike) {
    // Each point to the one across from it: begun where they're nearest, and
    // going round the same way.
    const area = (l) => l.reduce((t, m, i) => { const o = l[(i + 1) % l.length]; return t + m[0] * o[1] - o[0] * m[1] }, 0)
    if (!a.open && !b.open && area(p) * area(q) < 0) q = [...q].reverse()
    const mid = (l) => [0, 1].map((x) => l.reduce((t, m) => t + m[x], 0) / l.length)
    const [mp, mq] = [mid(p), mid(q)]
    if (!a.open && !b.open) {
      let best = [Infinity, 0]
      for (let o = 0; o < POINTS; o++) { let d = 0; for (let i = 0; i < POINTS; i += 4) d += Math.hypot(p[i][0] - mp[0] - q[(i + o) % POINTS][0] + mq[0], p[i][1] - mp[1] - q[(i + o) % POINTS][1] + mq[1]); if (d < best[0]) best = [d, o] }
      q = q.map((_, i) => q[(i + best[1]) % POINTS])
    }
  }
  return Array.from({ length: n }, (_, i) => {
    const k = (i + 1) / (n + 1)
    const look = Object.fromEntries([['color', mixed(a.color, b.color, k)], ['color2', mixed(a.color2, b.color2, k)], ['stroke', mixed(a.stroke, b.stroke, k)]].filter(([, c]) => c))
    for (const f of SAME) if (Number.isFinite(a[f]) || Number.isFinite(b[f])) { const or = f === 'opacity' ? 1 : 0; look[f] = (a[f] ?? or) + ((b[f] ?? or) - (a[f] ?? or)) * k }
    if (alike) return { look }
    const open = Boolean(a.open && b.open)
    const points = p.map((m, j) => [0, 1].map((x) => m[x] + (q[j][x] - m[x]) * k))
    return { look, nodes: fitted(points, { closed: !open, within: 0.4, corners: cornersOf(points, !open, 40, 1) }), open }
  })
}
