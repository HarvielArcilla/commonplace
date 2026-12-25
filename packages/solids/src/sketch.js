// A sketch: points, what's drawn between them, the rules it keeps and its
// sizes. Each thing is one value under its own id, so two people can draw in
// one sketch at once (model.js keeps them). Plain numbers here, in the file's
// unit: x to the right, y up, on whatever the sketch is drawn on.
//
//   { t: 'point', x, y, from? }              from: a corner of the model it's on
//   { t: 'line', a, b, aux? }                a and b: ids of points
//   { t: 'circle', c, r, aux? }
//   { t: 'arc', c, a, b, aux? }              from a to b, against the clock
//   { t: 'curve', through: [ids], closed?, aux? }
//   { t: 'ellipse', c, a, r, aux? }          a: the end of its long half; r: its short half
//   { t: 'text', at, text, face, size, turn }
//   { t: 'rule', how, of: [ids] }            HOW, below
//   { t: 'size', how, of: [ids], value, x, y }   value: as it's typed (sums.js)
//
// aux: only a guide, and encloses nothing. The point 'o' is the middle, and
// 'x' and 'y' the lines through it: always there, and never moved.

import { $t } from '@commonplace/words'
import { ellipse, through } from './curves.js'
import { solve } from './solve.js'
import { work } from './sums.js'

export const FIXED = { o: { t: 'point', x: 0, y: 0 }, x: { t: 'line', a: 'o', b: 'x1', aux: true }, x1: { t: 'point', x: 1000, y: 0 }, y: { t: 'line', a: 'o', b: 'y1', aux: true }, y1: { t: 'point', x: 0, y: 1000 } }
export const HOW = { together: $t('Coincident'), on: $t('On object'), middle: $t('Midpoint'), level: $t('Horizontal'), upright: $t('Vertical'), parallel: $t('Parallel'), square: $t('Perpendicular'), touch: $t('Tangent'), same: $t('Equal'), center: $t('Concentric'), mirror: $t('Symmetric'), still: $t('Fixed') }
export const SIZES = { length: $t('Length'), across: $t('Horizontal distance'), up: $t('Up'), angle: $t('Angle'), radius: $t('Radius'), wide: $t('Diameter') }
const RAD = Math.PI / 180

// How the ends of everything come to be drawn: what points a thing is on.
export const pointsOf = (e) => ({ line: () => [e.a, e.b], circle: () => [e.c], arc: () => [e.c, e.a, e.b], curve: () => e.through || [], ellipse: () => [e.c, e.a], text: () => [e.at], rule: () => [], size: () => [], point: () => [] }[e.t] || (() => []))()
const isRound = (e) => e?.t === 'circle' || e?.t === 'arc'

// Whether everything a thing needs is there: someone else may have taken
// away what this was drawn on.
export function whole (map) {
  const all = new Map([...Object.entries(FIXED), ...map])
  let gone = true
  while (gone) {
    gone = false
    for (const [id, e] of all) {
      if (pointsOf(e).every((p) => all.get(p)?.t === 'point') && (e.t !== 'rule' && e.t !== 'size' ? true : (e.of || []).length && e.of.every((o) => all.has(o)))) continue
      all.delete(id)
      gone = true
    }
  }
  return all
}

// Everything in its place. map: Map(id -> element); value: what a name is;
// drag: { id: [x, y] }, points being held somewhere just now.
// -> { all: Map(id -> element with its solved places), ok, wrong, idle, free, held: Set(ids) }
export function settle (map, { unit = 'mm', value, drag = null } = {}) {
  const all = whole(map)
  const vars = []
  const weights = []
  const at = new Map() // id -> which var is its x (y is next), or its radius
  const say = (n, w = 1) => { vars.push(Number(n) || 0); weights.push(w); return vars.length - 1 }
  for (const [id, e] of all) {
    if (e.t === 'point') {
      const p = drag?.[id] || [e.x, e.y]
      const w = Object.hasOwn(FIXED, id) || e.from ? 0 : drag?.[id] ? 1e-4 : 1
      at.set(id, say(p[0], w)); say(p[1], w)
    } else if (e.t === 'circle' || e.t === 'ellipse') at.set(id, say(Math.abs(e.r) || 1, e.from ? 0 : drag ? 0.05 : 1))
  }
  const rules = []
  const badSizes = []
  for (const [id, e] of all) {
    // (An arc's two ends are as far from its middle as each other.)
    if (e.t === 'arc' && !e.from) rules.push(rule(id, [e.c, e.a, e.b], ([cx, cy, ax, ay, bx, by]) => [Math.hypot(ax - cx, ay - cy) - Math.hypot(bx - cx, by - cy)]))
    if (e.t === 'rule') { const r = ruleFor(e, all); if (r) rules.push(rule(id, r.of, r.f)) }
    if (e.t === 'size') {
      let n
      try { n = work(e.value, { unit, value }) } catch { badSizes.push(id); continue }
      const r = sizeFor(e, all, n)
      if (r) rules.push(rule(id, r.of, r.f)); else badSizes.push(id)
    }
  }
  function rule (id, of, f) {
    const uses = of.flatMap((o) => { const v = at.get(o); return all.get(o).t === 'point' ? [v, v + 1] : [v] })
    return { id, uses, f }
  }
  const got = solve({ vars, weights, rules })
  const out = new Map()
  const held = new Set()
  for (const [id, e] of all) {
    const v = at.get(id)
    if (e.t === 'point') { out.set(id, { ...e, x: got.vars[v], y: got.vars[v + 1] }); if (got.held[v] && got.held[v + 1]) held.add(id) } else if (v != null) { out.set(id, { ...e, r: Math.abs(got.vars[v]) }); if (got.held[v]) held.add(id) } else out.set(id, e)
  }
  for (const [id, e] of all) if (['line', 'arc', 'curve', 'text'].includes(e.t) && pointsOf(e).every((p) => held.has(p))) held.add(id); else if ((e.t === 'circle' || e.t === 'ellipse') && !pointsOf(e).every((p) => held.has(p))) held.delete(id)
  return { all: out, ok: got.ok && !badSizes.length, wrong: [...new Set([...got.wrong, ...badSizes])], idle: got.idle, free: got.free, held }
}

// ---- the rules -----------------------------------------------------------------

const way = (ax, ay, bx, by) => { const l = Math.hypot(bx - ax, by - ay) || 1e-9; return [(bx - ax) / l, (by - ay) / l, l] }

// How far round something is, as variables: a circle has a radius of its own,
// and an arc's is from its middle to where it starts.
const roundOf = (id, e) => (e.t === 'circle' ? { of: [e.c, id], n: 3, r: (v) => v[2] } : { of: [e.c, e.a], n: 4, r: (v) => Math.hypot(v[2] - v[0], v[3] - v[1]) })

function ruleFor ({ how, of }, all) {
  const [a, b, c] = of
  const [p, q, m] = of.map((id) => all.get(id))
  const kinds = of.map((id) => (isRound(all.get(id)) ? 'round' : all.get(id).t)).join(' ')
  const line = (l) => [l.a, l.b]
  const swap = () => ruleFor({ how, of: [b, a, c].filter(Boolean) }, all)
  switch (how) {
    case 'together':
      return kinds === 'point point' ? { of, f: ([ax, ay, bx, by]) => [ax - bx, ay - by] } : null
    case 'on':
      if (kinds === 'point line') return { of: [a, ...line(q)], f: ([x, y, ax, ay, bx, by]) => { const [dx, dy] = way(ax, ay, bx, by); return [(x - ax) * dy - (y - ay) * dx] } }
      if (kinds === 'point round') { const r = roundOf(b, q); return { of: [a, ...r.of], f: ([x, y, ...v]) => [Math.hypot(x - v[0], y - v[1]) - r.r(v)] } }
      return kinds === 'line point' || kinds === 'round point' ? swap() : null
    case 'middle':
      if (kinds === 'point line') return { of: [a, ...line(q)], f: ([x, y, ax, ay, bx, by]) => [x - (ax + bx) / 2, y - (ay + by) / 2] }
      if (kinds === 'point point point') return { of, f: ([x, y, ax, ay, bx, by]) => [x - (ax + bx) / 2, y - (ay + by) / 2] }
      return kinds === 'line point' ? swap() : null
    case 'level': case 'upright': {
      const pts = kinds === 'line' ? line(p) : kinds === 'point point' ? of : null
      return pts && { of: pts, f: ([ax, ay, bx, by]) => [how === 'level' ? ay - by : ax - bx] }
    }
    case 'parallel': case 'square':
      return kinds === 'line line'
        ? { of: [...line(p), ...line(q)], f: ([ax, ay, bx, by, cx, cy, dx, dy]) => { const [ux, uy, l] = way(ax, ay, bx, by); const [vx, vy, k] = way(cx, cy, dx, dy); return [(how === 'parallel' ? ux * vy - uy * vx : ux * vx + uy * vy) * Math.min(l, k)] } }
        : null
    case 'touch':
      if (kinds === 'line round') {
        const r = roundOf(b, q)
        // (At the end they share, if they do: square to the way out from the middle there.)
        const end = q.t === 'arc' && line(p).find((id) => id === q.a || id === q.b)
        if (end) { const other = line(p).find((id) => id !== end); return { of: [q.c, end, other], f: ([cx, cy, ex, ey, ox, oy]) => { const [ux, uy, l] = way(cx, cy, ex, ey); const [vx, vy] = way(ex, ey, ox, oy); return [(ux * vx + uy * vy) * l] } } }
        return { of: [...line(p), ...r.of], f: ([ax, ay, bx, by, ...v]) => { const [dx, dy] = way(ax, ay, bx, by); return [Math.abs((v[0] - ax) * dy - (v[1] - ay) * dx) - r.r(v)] } }
      }
      if (kinds === 'round round') {
        const [r, s] = [roundOf(a, p), roundOf(b, q)]
        const end = p.t === 'arc' && q.t === 'arc' && [p.a, p.b].find((id) => id === q.a || id === q.b)
        if (end) return { of: [p.c, q.c, end], f: ([cx, cy, dx, dy, ex, ey]) => { const [ux, uy, l] = way(cx, cy, ex, ey); const [vx, vy, k] = way(dx, dy, ex, ey); return [(ux * vy - uy * vx) * Math.min(l, k)] } }
        // (Inside or outside, whichever it's nearer to now.)
        const [cp, cq] = [all.get(p.c), all.get(q.c)]
        const [rp, rq] = [radiusNow(p, all), radiusNow(q, all)]
        const d = Math.hypot(cp.x - cq.x, cp.y - cq.y)
        const inside = Math.abs(d - Math.abs(rp - rq)) < Math.abs(d - rp - rq)
        return { of: [...r.of, ...s.of], f: (v) => { const [x, y] = [v.slice(0, r.n), v.slice(r.n)]; const far = Math.hypot(x[0] - y[0], x[1] - y[1]); return [far - (inside ? Math.abs(r.r(x) - s.r(y)) : r.r(x) + s.r(y))] } }
      }
      return kinds === 'round line' ? swap() : null
    case 'same':
      if (kinds === 'line line') return { of: [...line(p), ...line(q)], f: ([ax, ay, bx, by, cx, cy, dx, dy]) => [Math.hypot(bx - ax, by - ay) - Math.hypot(dx - cx, dy - cy)] }
      if (kinds === 'round round') { const [r, s] = [roundOf(a, p), roundOf(b, q)]; return { of: [...r.of, ...s.of], f: (v) => [r.r(v.slice(0, r.n)) - s.r(v.slice(r.n))] } }
      return null
    case 'center':
      if (kinds === 'round round') return { of: [p.c, q.c], f: ([ax, ay, bx, by]) => [ax - bx, ay - by] }
      if (kinds === 'point round') return { of: [a, q.c], f: ([ax, ay, bx, by]) => [ax - bx, ay - by] }
      return kinds === 'round point' ? swap() : null
    case 'mirror': // two points, either side of a line
      return kinds === 'point point line'
        ? { of: [a, b, ...line(m)], f: ([px, py, qx, qy, ax, ay, bx, by]) => { const [dx, dy] = way(ax, ay, bx, by); return [((px + qx) / 2 - ax) * dy - ((py + qy) / 2 - ay) * dx, (qx - px) * dx + (qy - py) * dy] } }
        : null
    case 'still': { // where it was put
      if (kinds !== 'point') return null
      const [x0, y0] = [p.x, p.y]
      return { of, f: ([x, y]) => [x - x0, y - y0] }
    }
  }
  return null
}
const radiusNow = (e, all) => (e.t === 'circle' ? e.r : Math.hypot(all.get(e.a).x - all.get(e.c).x, all.get(e.a).y - all.get(e.c).y))

function sizeFor ({ how, of }, all, n) {
  const [a, b] = of
  const [p, q] = of.map((id) => all.get(id))
  const kinds = of.map((id) => (isRound(all.get(id)) ? 'round' : all.get(id).t)).join(' ')
  const pts = kinds === 'line' ? [p.a, p.b] : kinds === 'point point' ? of : null
  switch (how) {
    case 'length':
      if (n < 0) return null
      if (pts) return { of: pts, f: ([ax, ay, bx, by]) => [Math.hypot(bx - ax, by - ay) - n] }
      if (kinds === 'line point') return sizeFor({ how, of: [b, a] }, all, n)
      if (kinds === 'point line' || kinds === 'line line') {
        const [spot, l] = [kinds === 'point line' ? a : p.a, q]
        const f = ([x, y, ax, ay, bx, by]) => { const [dx, dy] = way(ax, ay, bx, by); return [Math.abs((x - ax) * dy - (y - ay) * dx) - n] }
        return { of: [spot, l.a, l.b], f }
      }
      return null
    case 'across': case 'up': {
      if (!pts) return null
      const i = how === 'up' ? 1 : 0
      const s = Math.sign([all.get(pts[1]).x - all.get(pts[0]).x, all.get(pts[1]).y - all.get(pts[0]).y][i]) || 1
      return { of: pts, f: (v) => [(v[2 + i] - v[i]) * s - n] }
    }
    case 'radius': case 'wide': {
      if (kinds !== 'round' || n <= 0) return null
      const r = roundOf(a, p)
      return { of: r.of, f: (v) => [r.r(v) - (how === 'wide' ? n / 2 : n)] }
    }
    case 'angle': {
      if (kinds !== 'line line') return null
      // (Each way along the lines that it's drawn: from the corner they
      // share, if they do.)
      const [l, m] = rays(p, q)
      const now = signed(l.map((id) => all.get(id)), m.map((id) => all.get(id)))
      const want = n * RAD * (now < 0 ? -1 : 1)
      return { of: [...l, ...m], f: ([ax, ay, bx, by, cx, cy, dx, dy]) => { const [ux, uy, j] = way(ax, ay, bx, by); const [vx, vy, k] = way(cx, cy, dx, dy); let off = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy) - want; off -= Math.round(off / (2 * Math.PI)) * 2 * Math.PI; return [off * Math.min(j, k)] } }
    }
  }
  return null
}
export function rays (p, q) {
  const shared = [p.a, p.b].find((id) => id === q.a || id === q.b)
  return shared ? [[shared, p.a === shared ? p.b : p.a], [shared, q.a === shared ? q.b : q.a]] : [[p.a, p.b], [q.a, q.b]]
}
const signed = ([a, b], [c, d]) => { const [ux, uy] = way(a.x, a.y, b.x, b.y); const [vx, vy] = way(c.x, c.y, d.x, d.y); return Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy) }

// What a size comes to now, as it's drawn: what a new one starts at.
export function sizeNow ({ how, of }, all) {
  const [p, q] = of.map((id) => all.get(id))
  const at = (id) => all.get(id)
  if (how === 'radius' || how === 'wide') return radiusNow(p, all) * (how === 'wide' ? 2 : 1)
  if (how === 'angle') { const [l, m] = rays(p, q); return Math.abs(signed(l.map(at), m.map(at))) / RAD }
  const pts = p.t === 'line' && !q ? [at(p.a), at(p.b)] : p.t === 'point' && q?.t === 'point' ? [p, q] : null
  if (pts) { const [dx, dy] = [pts[1].x - pts[0].x, pts[1].y - pts[0].y]; return how === 'across' ? Math.abs(dx) : how === 'up' ? Math.abs(dy) : Math.hypot(dx, dy) }
  const [spot, l] = p.t === 'point' ? [p, q] : q.t === 'point' ? [q, p] : [at(p.a), q]
  const [a, b] = [at(l.a), at(l.b)]
  const [dx, dy] = way(a.x, a.y, b.x, b.y)
  return Math.abs((spot.x - a.x) * dy - (spot.y - a.y) * dx)
}

// The size that means the most for what's picked, or null.
export function sizeFrom (ids, all) {
  const kinds = ids.map((id) => all.get(id)).map((e) => (isRound(e) ? e.t : e?.t)).join(' ')
  if (kinds === 'circle') return { how: 'wide', of: ids }
  if (kinds === 'arc') return { how: 'radius', of: ids }
  if (kinds === 'line' || kinds === 'point point' || kinds === 'point line' || kinds === 'line point') return { how: 'length', of: ids }
  if (/^(circle|arc|point) (circle|arc|point)$/.test(kinds)) return { how: 'length', of: ids.map((id) => all.get(id).c || id) }
  if (/^(circle|arc) line$/.test(kinds)) return { how: 'length', of: [all.get(ids[0]).c, ids[1]] }
  if (/^line (circle|arc)$/.test(kinds)) return { how: 'length', of: [all.get(ids[1]).c, ids[0]] }
  if (kinds === 'line line') {
    const [p, q] = ids.map((id) => all.get(id))
    const turn = Math.abs(signed([p.a, p.b].map((id) => all.get(id)), [q.a, q.b].map((id) => all.get(id))))
    return Math.min(turn, Math.PI - turn) < 1e-4 ? { how: 'length', of: ids } : { how: 'angle', of: ids }
  }
  return null
}

// The rules that can be made of what's picked: [how].
export function rulesFrom (ids, all) {
  return Object.keys(HOW).filter((how) => { const of = inOrder(how, ids, all); return of && ruleFor({ how, of }, all) })
}
// (A mirror's line goes last, whichever was picked last.)
export function inOrder (how, ids, all) {
  if (!ids.length || ids.some((id) => !all.has(id))) return null
  return how === 'mirror' ? [...ids].sort((a, b) => (all.get(a).t === 'line') - (all.get(b).t === 'line')) : ids
}

// ---- as curves --------------------------------------------------------------------

// What's drawn, as curves (curves.js), from a settled sketch. letters: gives
// a text's outlines, as bends and lines round its own start, at size 1.
export function curvesOf (all, { aux = false, letters = () => [] } = {}) {
  const out = []
  const p = (id) => { const e = all.get(id); return [e.x, e.y] }
  for (const [id, e] of all) {
    if (Object.hasOwn(FIXED, id) || Boolean(e.aux) !== aux) continue
    out.push(...curvesFrom(e, p, letters).map((c) => ({ ...c, of: id })))
  }
  return out
}
export function curvesFrom (e, p, letters = () => []) {
  if (e.t === 'line') return [{ k: 'line', a: p(e.a), b: p(e.b) }]
  if (e.t === 'circle') return [{ k: 'arc', c: p(e.c), r: e.r, from: 0, turn: 2 * Math.PI }]
  if (e.t === 'arc') {
    const [c, a, b] = [p(e.c), p(e.a), p(e.b)]
    const [from, to] = [Math.atan2(a[1] - c[1], a[0] - c[0]), Math.atan2(b[1] - c[1], b[0] - c[0])]
    let turn = to - from
    while (turn <= 1e-9) turn += 2 * Math.PI
    return [{ k: 'arc', c, r: Math.hypot(a[0] - c[0], a[1] - c[1]), from, turn }]
  }
  if (e.t === 'curve') return through(e.through.map(p), e.closed)
  if (e.t === 'ellipse') { const [c, a] = [p(e.c), p(e.a)]; return ellipse(c, Math.hypot(a[0] - c[0], a[1] - c[1]), e.r, Math.atan2(a[1] - c[1], a[0] - c[0])) }
  if (e.t === 'text') {
    const [[x, y], s, a] = [p(e.at), Number(e.size) || 10, (Number(e.turn) || 0) * RAD]
    const put = ([u, v]) => [x + s * (u * Math.cos(a) - v * Math.sin(a)), y + s * (u * Math.sin(a) + v * Math.cos(a))]
    return letters(e).map((c) => (c.k === 'line' ? { ...c, a: put(c.a), b: put(c.b) } : { ...c, p: c.p.map(put) }))
  }
  return []
}
