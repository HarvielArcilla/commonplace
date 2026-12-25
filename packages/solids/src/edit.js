// Changing a sketch: what each tool puts in it or takes out. Everything here
// takes the sketch as it is (settled: sketch.js) and gives what to change,
// { id: element, or null to take it out }, without touching it. (model.js
// setSketch keeps it.) Points are [x, y].

import { $t } from '@commonplace/words'
import { newId } from '@commonplace/core/ids'
import { at, far, meets, nearestOn } from './curves.js'
import { FIXED, curvesFrom, pointsOf, settle } from './sketch.js'

const pt = (p, more = {}) => ({ t: 'point', x: p[0], y: p[1], ...more })
const xy = (e) => [e.x, e.y]

// A point where something's drawn: one that's there already, or a new one,
// which stays on what it was put on. spot: { p, id?, on?, middle? }.
export function pointAt (changes, spot) {
  if (spot.id) return spot.id
  const id = newId()
  changes[id] = pt(spot.p)
  if (spot.middle) changes[newId()] = { t: 'rule', how: 'middle', of: [id, spot.middle] }
  else if (spot.on) changes[newId()] = { t: 'rule', how: 'on', of: [id, spot.on] }
  return id
}
const rule = (changes, how, ...of) => { changes[newId()] = { t: 'rule', how, of } }

export function line (changes, a, b, { level = false, upright = false, aux } = {}) {
  const id = newId()
  changes[id] = { t: 'line', a, b, ...(aux ? { aux } : {}) }
  if (level) rule(changes, 'level', id)
  if (upright) rule(changes, 'upright', id)
  return id
}
export function rectangle (changes, from, to, { aux, middle = false } = {}) {
  let [p, q] = [from.p, to.p]
  let center = null
  if (middle) { center = pointAt(changes, from); p = [2 * p[0] - q[0], 2 * p[1] - q[1]] }
  const ids = [middle ? pointAt(changes, { p }) : pointAt(changes, from), pointAt(changes, { p: [q[0], p[1]] }), pointAt(changes, to), pointAt(changes, { p: [p[0], q[1]] })]
  const sides = ids.map((a, i) => line(changes, a, ids[(i + 1) % 4], { level: i % 2 === 0, upright: i % 2 === 1, aux }))
  if (center) { const d = line(changes, ids[0], ids[2], { aux: true }); rule(changes, 'middle', center, d) }
  return { ids, sides }
}
export function circle (changes, center, r, { aux } = {}) {
  const c = pointAt(changes, center)
  const id = newId()
  changes[id] = { t: 'circle', c, r, ...(aux ? { aux } : {}) }
  return id
}
// From one place to another, past a third.
export function arc (changes, a, b, over, { aux } = {}) {
  const c = roundCenter(a.p, over, b.p)
  if (!c) return null
  const side = (b.p[0] - a.p[0]) * (over[1] - a.p[1]) - (b.p[1] - a.p[1]) * (over[0] - a.p[0])
  const [from, to] = side < 0 ? [a, b] : [b, a]
  const id = newId()
  changes[id] = { t: 'arc', c: pointAt(changes, { p: c }), a: pointAt(changes, from), b: pointAt(changes, to), ...(aux ? { aux } : {}) }
  return id
}
export function roundCenter (a, b, c) {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]))
  if (Math.abs(d) < 1e-12) return null
  const s = (p) => p[0] * p[0] + p[1] * p[1]
  return [(s(a) * (b[1] - c[1]) + s(b) * (c[1] - a[1]) + s(c) * (a[1] - b[1])) / d, (s(a) * (c[0] - b[0]) + s(b) * (a[0] - c[0]) + s(c) * (b[0] - a[0])) / d]
}
// Sides the same length, corners on a circle that's only a guide.
export function polygon (changes, center, corner, sides, { aux } = {}) {
  const c = pointAt(changes, center)
  const r = far(center.p, corner.p)
  const a0 = Math.atan2(corner.p[1] - center.p[1], corner.p[0] - center.p[0])
  const round = newId()
  changes[round] = { t: 'circle', c, r, aux: true }
  const ids = Array.from({ length: sides }, (_, i) => { const id = i ? newId() : pointAt(changes, corner); const a = a0 + i * 2 * Math.PI / sides; if (i) changes[id] = pt([center.p[0] + r * Math.cos(a), center.p[1] + r * Math.sin(a)]); rule(changes, 'on', id, round); return id })
  const lines = ids.map((p, i) => line(changes, p, ids[(i + 1) % sides], { aux }))
  for (const l of lines.slice(1, -1)) rule(changes, 'same', lines[0], l)
  return lines
}
// Two half circles and the sides between them.
export function slot (changes, a, b, r, { aux } = {}) {
  const [c, d] = [pointAt(changes, a), pointAt(changes, b)]
  const l = far(a.p, b.p) || 1
  const n = [-(b.p[1] - a.p[1]) / l * r, (b.p[0] - a.p[0]) / l * r]
  const put = (p, s) => { const id = newId(); changes[id] = pt([p[0] + n[0] * s, p[1] + n[1] * s]); return id }
  const [p, q, u, v] = [put(a.p, 1), put(a.p, -1), put(b.p, -1), put(b.p, 1)]
  const [x, y] = [newId(), newId()]
  changes[x] = { t: 'arc', c, a: p, b: q, ...(aux ? { aux } : {}) }
  changes[y] = { t: 'arc', c: d, a: u, b: v, ...(aux ? { aux } : {}) }
  const [top, under] = [line(changes, p, v, { aux }), line(changes, q, u, { aux })]
  for (const [s, e] of [[top, x], [under, x], [top, y], [under, y]]) rule(changes, 'touch', s, e)
  return [x, y, top, under]
}

// ---- taking away -------------------------------------------------------------------

// Things, with what was only there for them: points nothing else ends at,
// and rules and sizes about them.
export function without (all, ids) {
  const gone = new Set(ids)
  const changes = {}
  for (const id of ids) for (const [other, e] of all) if (!gone.has(other) && pointsOf(e).includes(id)) gone.add(other)
  const used = new Set()
  for (const [id, e] of all) if (!gone.has(id)) for (const p of pointsOf(e)) used.add(p)
  for (const id of [...gone]) for (const p of pointsOf(all.get(id) || {})) if (!used.has(p)) gone.add(p)
  for (const [id, e] of all) if ((e.t === 'rule' || e.t === 'size') && e.of.some((o) => gone.has(o))) gone.add(id)
  for (const id of gone) if (!Object.hasOwn(FIXED, id)) changes[id] = null
  return changes
}

const byId = (all) => (id) => xy(all.get(id))
// Cuts off the piece of a line, circle or arc that's between what crosses
// it, where it was clicked.
export function trim (all, id, spot) {
  const e = all.get(id)
  if (!['line', 'circle', 'arc'].includes(e?.t)) return null
  const p = byId(all)
  const [me] = curvesFrom(e, p)
  const cuts = []
  for (const [other, o] of all) {
    if (other === id || other === 'x' || other === 'y' || !['line', 'circle', 'arc', 'curve', 'ellipse'].includes(o.t)) continue
    for (const c of curvesFrom(o, p)) for (const [t] of meets(me, c, 1e-6)) cuts.push([t, other])
  }
  cuts.sort((a, b) => a[0] - b[0])
  const t = nearestOn(me, spot)
  const round = e.t === 'circle'
  const eps = 1e-7
  let lo = cuts.filter(([u]) => u < t && (round || u > eps)).at(-1)
  let hi = cuts.find(([u]) => u > t && (round || u < 1 - eps))
  if (round) { if (new Set(cuts.map(([u]) => (u % 1).toFixed(6))).size < 2) return without(all, [id]); lo ??= cuts.at(-1); hi ??= cuts[0] }
  if (!lo && !hi) return without(all, [id])
  const changes = {}
  const ended = ([u, on]) => { const q = at(me, u); const there = [...all].find(([i, x]) => x.t === 'point' && far(xy(x), q) < 1e-6 && i !== 'x1' && i !== 'y1'); return there ? there[0] : pointAt(changes, { p: q, on }) }
  const aux = e.aux ? { aux: true } : {}
  if (round) {
    changes[id] = null
    changes[newId()] = { t: 'arc', c: e.c, a: ended(hi), b: ended(lo), ...aux }
    for (const [r, x] of all) if ((x.t === 'rule' || x.t === 'size') && x.of.includes(id)) changes[r] = null
    return changes
  }
  // (A length it had isn't its length any more.)
  const loose = () => { for (const [r, x] of all) if (x.of?.includes(id) && (x.t === 'size' || ['same', 'middle'].includes(x.how)) && e.t === 'line') changes[r] = null }
  const tidy = (end) => { if (![...all].some(([o, x]) => o !== id && (pointsOf(x).includes(end) || x.of?.includes(end))) && !Object.hasOwn(FIXED, end)) changes[end] = null }
  loose()
  if (lo && hi) {
    changes[id] = { ...e, b: ended(lo) }
    const more = newId()
    changes[more] = { ...e, a: ended(hi), b: e.b }
    if (e.t === 'line') rule(changes, 'parallel', id, more)
  } else if (hi) { changes[id] = { ...e, a: ended(hi) }; tidy(e.a) } else { changes[id] = { ...e, b: ended(lo) }; tidy(e.b) }
  return changes
}

// Rounds the corner where two lines meet.
export function corner (all, point, r) {
  const lines = [...all].filter(([, e]) => e.t === 'line' && (e.a === point || e.b === point))
  if (lines.length !== 2) return null
  const c = xy(all.get(point))
  const dirs = lines.map(([, e]) => { const o = xy(all.get(e.a === point ? e.b : e.a)); const l = far(o, c); return [(o[0] - c[0]) / l, (o[1] - c[1]) / l, l] })
  const half = Math.acos(Math.max(-1, Math.min(1, dirs[0][0] * dirs[1][0] + dirs[0][1] * dirs[1][1]))) / 2
  const back = r / Math.tan(half)
  if (!Number.isFinite(back) || half > Math.PI / 2 - 1e-6 || back >= Math.min(dirs[0][2], dirs[1][2])) return null
  const changes = {}
  const ends = lines.map(([id, e], i) => { const p = newId(); changes[p] = pt([c[0] + dirs[i][0] * back, c[1] + dirs[i][1] * back]); changes[id] = { ...e, [e.a === point ? 'a' : 'b']: p }; return p })
  const u = [dirs[0][0] + dirs[1][0], dirs[0][1] + dirs[1][1]]
  const ul = Math.hypot(...u)
  const mid = newId()
  changes[mid] = pt([c[0] + u[0] / ul * r / Math.sin(half), c[1] + u[1] / ul * r / Math.sin(half)])
  const side = dirs[0][0] * dirs[1][1] - dirs[0][1] * dirs[1][0]
  const id = newId()
  changes[id] = { t: 'arc', c: mid, a: side > 0 ? ends[1] : ends[0], b: side > 0 ? ends[0] : ends[1] }
  for (const [l] of lines) rule(changes, 'touch', l, id)
  // (The corner itself is still there to measure to, if anything did.)
  if ([...all.values()].some((e) => e.of?.includes(point))) for (const [l] of lines) rule(changes, 'on', point, l); else changes[point] = null
  return { changes, arc: id }
}

// The same again on the other side of a line, and kept so.
export function mirrored (all, ids, over) {
  const l = all.get(over)
  if (l?.t !== 'line') return null
  const [a, b] = [xy(all.get(l.a)), xy(all.get(l.b))]
  const n = far(a, b)
  const [dx, dy] = [(b[0] - a[0]) / n, (b[1] - a[1]) / n]
  const flip = (p) => { const k = 2 * ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy); return [2 * a[0] + k * dx - p[0], 2 * a[1] + k * dy - p[1]] }
  const changes = {}
  const to = new Map()
  const point = (id) => {
    if (to.has(id)) return to.get(id)
    const p = xy(all.get(id))
    const q = flip(p)
    if (far(p, q) < 1e-9) { to.set(id, id); return id }
    const made = newId()
    changes[made] = pt(q)
    rule(changes, 'mirror', id, made, over)
    to.set(id, made)
    return made
  }
  for (const id of ids) {
    const e = all.get(id)
    if (id === over || !e) continue
    if (e.t === 'point') { point(id); continue }
    if (e.t === 'rule' || e.t === 'size' || e.t === 'text') continue
    const { from, ...rest } = e
    void from
    const made = newId()
    if (e.t === 'line') changes[made] = { ...rest, a: point(e.a), b: point(e.b) }
    if (e.t === 'arc') changes[made] = { ...rest, c: point(e.c), a: point(e.b), b: point(e.a) }
    if (e.t === 'circle') { changes[made] = { ...rest, c: point(e.c) }; rule(changes, 'same', id, made) }
    if (e.t === 'curve') changes[made] = { ...rest, through: e.through.map(point) }
    if (e.t === 'ellipse') changes[made] = { ...rest, c: point(e.c), a: point(e.a) }
  }
  return Object.keys(changes).length ? changes : null
}

// A copy of some things, so far away. (Rules and sizes between them come too.)
export function copied (all, ids, by) {
  const want = new Set(ids)
  for (const id of ids) for (const p of pointsOf(all.get(id) || {})) want.add(p)
  const to = new Map([...want].filter((id) => !Object.hasOwn(FIXED, id)).map((id) => [id, newId()]))
  const name = (id) => to.get(id) || id
  const changes = {}
  for (const id of to.keys()) {
    const { from, ...e } = all.get(id)
    void from
    if (e.t === 'point') changes[to.get(id)] = { ...e, x: e.x + by[0], y: e.y + by[1] }
    else if (e.t !== 'rule' && e.t !== 'size') changes[to.get(id)] = { ...e, ...Object.fromEntries(['a', 'b', 'c', 'at'].filter((k) => typeof e[k] === 'string').map((k) => [k, name(e[k])])), ...(e.through ? { through: e.through.map(name) } : {}) }
  }
  for (const [, e] of all) if ((e.t === 'rule' || e.t === 'size') && e.how !== 'still' && e.of.every((o) => to.has(o))) changes[newId()] = { ...e, of: e.of.map(name), ...(e.t === 'size' ? { x: (e.x || 0) + by[0], y: (e.y || 0) + by[1] } : {}) }
  return { changes, ids: ids.map(name) }
}

// ---- making it so --------------------------------------------------------------------

// What a sketch comes to with changes made, and everything that moved
// because of them, to be kept with them. fresh: ids of new rules and sizes,
// which are refused if they can't be true, or say nothing new.
// -> { changes, made } or { why }
export function withChanges (map, changes, o = {}, fresh = []) {
  const next = new Map(map)
  for (const [id, e] of Object.entries(changes)) e ? next.set(id, e) : next.delete(id)
  const made = settle(next, o)
  if (fresh.length) {
    if (fresh.some((id) => made.wrong.includes(id)) || (!made.ok && settle(map, o).ok)) return { why: $t('This conflicts with the other constraints.') }
    if (fresh.some((id) => made.idle.includes(id))) return { why: $t('This is already determined by the other constraints.') }
  }
  const all = { ...changes }
  for (const [id, e] of made.all) {
    const was = next.get(id)
    if (!was || Object.hasOwn(FIXED, id)) continue
    if (e.t === 'point' && Math.hypot(e.x - was.x, e.y - was.y) > 1e-7) all[id] = { ...was, x: e.x, y: e.y }
    if ((e.t === 'circle' || e.t === 'ellipse') && Math.abs(e.r - was.r) > 1e-7) all[id] = { ...was, r: e.r }
  }
  return { changes: all, made }
}
