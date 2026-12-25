// Drawing in a sketch: the tools, what they catch on, sizes typed as you go,
// and dragging what's still free. The sums are @commonplace/solids (sketch.js,
// edit.js); what's drawn, solid-over.js. v is the window's own (solid-view.js).

import { $t } from '@commonplace/words'
import { FIXED, HOW, curvesFrom, curvesOf, inOrder, pointsOf, rulesFrom, settle, sizeFrom, sizeNow } from '@commonplace/solids/sketch'
import { at as along, far, nearestOn } from '@commonplace/solids/curves'
import { regionsOf } from '@commonplace/solids/regions'
import * as E from '@commonplace/solids/edit'
import { setSketch } from '@commonplace/solids/model'
import { into } from '@commonplace/solids/space'
import { shown, work } from '@commonplace/solids/sums'
import { newId } from '@commonplace/core/ids'
import { el, toast, promptText } from './ui.js'
import { INK, lonePoints } from './solid-over.js'

const I = (d) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`
export const DRAW_TOOLS = [
  [['select', $t('Select and move'), 'V', I('<path d="M4 2.5v10l2.7-2.4 1.7 3.6 1.6-.8-1.700-3.500 3.500-.4z"/>')]],
  [
    ['line', $t('Line'), 'L', I('<path d="M3 13 13 3"/><circle cx="3" cy="13" r="1.300"/><circle cx="13" cy="3" r="1.300"/>')],
    ['rect', $t('Rectangle'), 'R', I('<path d="M2.500 4h11v8h-11z"/>')],
    ['rect2', $t('Center rectangle'), $t('Shift-R'), I('<path d="M2.500 4h11v8h-11z"/><path d="M8 7v2M7 8h2"/>')],
    ['circle', $t('Circle'), 'C', I('<circle cx="8" cy="8" r="5.500"/><path d="M8 7.500v1M7.500 8h1"/>')],
    ['arc', $t('Arc: two ends, then curvature'), 'A', I('<path d="M2.500 12a6.500 6.500 0 0 1 11 0"/>')],
    ['curve', $t('Spline through points (Enter to finish)'), 'S', I('<path d="M2 12c2.500-9 4-9 6-4s4 4 6-5"/>')],
    ['ellipse', $t('Ellipse'), 'E', I('<ellipse cx="8" cy="8" rx="6" ry="3.800"/>')],
    ['polygon', $t('Regular polygon'), 'P', I('<path d="M5 3h6l3 5-3 5H5L2 8z"/>')],
    ['slot', $t('Slot'), 'U', I('<path d="M5 4.500h6a3.500 3.500 0 0 1 0 7H5a3.500 3.500 0 0 1 0-7z"/>')],
    ['point', $t('Point, for holes'), '.', I('<path d="M8 4v8M4 8h8"/>')],
    ['text', $t('Text'), 'T', I('<path d="M3.500 4.500V3h9v1.500M8 3v10M6.500 13h3"/>')]
  ],
  [
    ['size', $t('Dimension: click what to measure, then where to place it'), 'D', I('<path d="M2.500 5v6M13.500 5v6M2.500 8h11M4.500 6.200 2.500 8l2 1.800M11.500 6.200l2 1.800-2 1.800"/>')],
    ['trim', $t('Trim: click the segment to remove'), 'X', I('<circle cx="4" cy="4.500" r="1.700"/><circle cx="4" cy="11.500" r="1.700"/><path d="m5.400 5.500 8.100 6M5.400 10.500l8.100-6"/>')],
    ['corner', $t('Fillet a corner'), 'F', I('<path d="M3 13V8a5 5 0 0 1 5-5h5"/><path d="M3 3h1M6 3h.500M3 6v.500" opacity=".6"/>')],
    ['mirror', $t('Mirror the selection across a line'), 'M', I('<path d="M8 2v12" stroke-dasharray="2 1.500"/><path d="M5.500 4.500 2 11h3.500zM10.500 4.500 14 11h-3.500z"/>')],
    ['trace', $t('Project model edges'), 'J', I('<path d="M3 5.500 8 3l5 2.500L8 8z"/><path d="M3 10.500 8 13l5-2.500" stroke-dasharray="1.500 1.500"/>')]
  ]
]
const NEAR = 9 // pixels
const NAMES = Object.fromEntries(DRAW_TOOLS.flat().map((t) => [t[0], t]))

export function enterSketch (v, id) {
  if (!v.draw) v.lookedFrom = v.scene.lookFrom()
  const d = v.draw = { id, tool: 'select', picked: new Set(), over: null, spots: [], aux: false, sides: 6, cursor: null }
  redo(v)
  // (An empty one: straight to drawing.)
  if (!lonely(d.sk.all).length) d.tool = 'line'
  v.scene.setDim(true)
  v.scene.setMarks({ picked: [], over: null })
  lookAt(v)
  v.root.dataset.drawing = ''
  v.changedMode()
}
const lonely = (all) => [...all.keys()].filter((id) => !Object.hasOwn(FIXED, id))
export function leaveSketch (v) {
  if (!v.draw) return
  closeBox(v)
  v.draw = null
  v.scene.setDim(false)
  if (v.lookedFrom) v.scene.look(v.lookedFrom)
  delete v.root.dataset.drawing
  v.changedMode()
}
export function lookAt (v) {
  const f = frameOf(v)
  if (!f) return
  // (Square on to it, with what's drawn and what it's on in view.)
  const b = v.scene.box
  const spots = [...v.draw.sk.all].filter(([id, e]) => e.t === 'point' && !Object.hasOwn(FIXED, id)).map(([, e]) => [e.x * v.mm, e.y * v.mm])
  if (b || spots.length > 1) v.scene.look(f.n, f.y, { box: b && !spots.length ? b : undefined })
  else v.scene.look(f.n, f.y, { box: null, zoom: 1, at: f.o })
}
const frameOf = (v) => v.built?.sketches[v.draw?.id]?.frame || null

// The sketch as it is now, worked out here (it's quick, and the kernel's
// thread may be busy with the rest).
export function redo (v, drag = null) {
  const d = v.draw
  const raw = new Map(v.sketches.get(d.id) || [])
  // (What's traced is where the kernel last found it.)
  const placed = new Map(v.built?.sketches[d.id]?.all || [])
  for (const [id, e] of raw) if (e.from && placed.has(id)) { const p = placed.get(id); raw.set(id, e.t === 'point' ? { ...e, x: p.x, y: p.y } : e.r != null ? { ...e, r: p.r } : e) }
  d.raw = raw
  const made = settle(raw, { unit: v.unit, value: v.value, drag })
  let regions = []
  if (!drag) try { regions = regionsOf(curvesOf(made.all, { letters: v.letters })) } catch {}
  d.sk = { ...made, regions }
  for (const id of [...d.picked]) if (!made.all.has(id)) d.picked.delete(id)
}

const keep = (v, changes, fresh = []) => {
  const got = E.withChanges(v.draw.raw, changes, { unit: v.unit, value: v.value }, fresh)
  if (got.why) { toast(got.why); return false }
  setSketch(v.ydoc, v.draw.id, got.changes)
  redo(v)
  v.say()
  return true
}

// ---- where the pointer is, and what it catches on ---------------------------------------

function snap (v, x, y, { from = null, free = false } = {}) {
  const d = v.draw
  const { see } = v
  const p = see.from(x, y)
  if (free) return { p }
  const px = (q) => { const s = see.to(q); return Math.hypot(s[0] - x, s[1] - y) }
  let best = null
  for (const [id, e] of d.sk.all) {
    if (e.t !== 'point' || id === 'x1' || id === 'y1') continue
    const far0 = px([e.x, e.y])
    if (far0 < NEAR && (!best || far0 < best.far)) best = { far: far0, p: [e.x, e.y], id }
  }
  if (best) return best
  const at = (id) => { const e = d.sk.all.get(id); return [e.x, e.y] }
  let line = null
  for (const [id, e] of d.sk.all) {
    if (!['line', 'circle', 'arc'].includes(e.t) || id === d.busy) continue
    for (const c of curvesFrom(e, at, v.letters)) {
      if (e.t === 'line' && id !== 'x' && id !== 'y') { const m = along(c, 0.5); if (px(m) < NEAR) return { p: m, middle: id } }
      const q = along(c, nearestOn(c, p))
      const w = px(q)
      if (w < NEAR && (!line || w < line.w)) line = { w, p: q, on: id }
    }
  }
  const out = line ? { p: line.p, on: line.on } : { p }
  // Level with, or right above, where the last point went.
  if (from) {
    const [sx, sy] = see.to(from)
    const o = see.to([0, 0])
    const lean = (q) => { const s = see.to(q); return Math.abs((x - sx) * (s[1] - o[1]) - (y - sy) * (s[0] - o[0])) / (Math.hypot(s[0] - o[0], s[1] - o[1]) || 1) }
    if (Math.hypot(x - sx, y - sy) > 14) {
      if (lean([1, 0]) < 6 && !line) { out.p = [p[0], from[1]]; out.level = true } else if (lean([0, 1]) < 6 && !line) { out.p = [from[0], p[1]]; out.upright = true }
    }
  }
  return out
}

// What's under the pointer, to pick: an id, or null.
function under (v, x, y) {
  const d = v.draw
  for (const [id, s] of d.sizeSpots || []) if (Math.abs(x - s.at[0]) < s.w / 2 && Math.abs(y - s.at[1]) < 11) return id
  for (const [id, sx, sy] of v.over.signsAt || []) if (Math.hypot(x - sx, y - sy) < 8) return id
  const px = (q) => { const s = v.see.to(q); return Math.hypot(s[0] - x, s[1] - y) }
  let best = null
  for (const [id, e] of d.sk.all) if (e.t === 'point' && id !== 'x1' && id !== 'y1') { const w = px([e.x, e.y]); if (w < NEAR && (!best || w < best.w)) best = { w, id } }
  if (best) return best.id
  const p = v.see.from(x, y)
  const at = (id) => { const e = d.sk.all.get(id); return [e.x, e.y] }
  for (const [id, e] of d.sk.all) {
    if (['point', 'rule', 'size'].includes(e.t)) continue
    if (e.t === 'text') { for (const c of curvesFrom(e, at, v.letters)) { const w = px(along(c, nearestOn(c, p))); if (w < NEAR && (!best || w < best.w)) best = { w, id } } continue }
    for (const c of curvesFrom(e, at, v.letters)) { const w = px(along(c, nearestOn(c, p))) + (id === 'x' || id === 'y' ? 3 : 0); if (w < NEAR && (!best || w < best.w)) best = { w, id } }
  }
  return best?.id || null
}

// ---- the pointer --------------------------------------------------------------------------

export function drawDown (v, e, x, y) {
  const d = v.draw
  if (!v.writable) return pickAt(v, x, y, e.shiftKey)
  closeBox(v)
  if (d.tool === 'select') {
    const id = under(v, x, y)
    const now = id && d.sk.all.get(id)
    d.press = { x, y, id, shift: e.shiftKey, was: d.picked.has(id) }
    if (now?.t === 'size') { d.press.size = now; return true }
    if (id && !['rule', 'size'].includes(now?.t) && !Object.hasOwn(FIXED, id)) { d.press.from = v.see.from(x, y); d.press.points = Object.fromEntries((now.t === 'point' ? [id] : pointsOf(now)).map((p) => [p, d.sk.all.get(p)]).map(([p, q]) => [p, [q.x, q.y]])); if (now.t === 'circle') { d.press.round = now } }
    if (!id) { d.press.box = true }
    return true
  }
  d.press = null
  click(v, x, y, e)
  return true
}

export function drawMove (v, e, x, y) {
  const d = v.draw
  d.cursor = [x, y]
  const p = d.press
  if (p && Math.hypot(x - p.x, y - p.y) > 3) p.moved = true
  if (p?.moved && p.size) { const q = v.see.from(x, y); d.sizeAt = { id: p.id, x: q[0], y: q[1] }; v.paint(); return }
  if (p?.moved && p.points && v.writable) {
    const q = v.see.from(x, y)
    const by = [q[0] - p.from[0], q[1] - p.from[1]]
    if (p.round) { const c = d.sk.all.get(p.round.c); const r = Math.hypot(q[0] - c.x, q[1] - c.y); const raw = new Map(d.raw); raw.set(p.id, { ...p.round, r }); const made = settle(raw, { unit: v.unit, value: v.value }); if (made.ok) d.sk = { ...made, regions: [] } } else {
      const hold = Object.fromEntries(Object.entries(p.points).filter(([id]) => !Object.hasOwn(FIXED, id)).map(([id, w]) => [id, [w[0] + by[0], w[1] + by[1]]]))
      // (Onto a point or a line it's let go over.)
      if (Object.keys(hold).length === 1) { d.busy = p.id; const s = snap(v, x, y); const [id] = Object.keys(hold); if (s.id && s.id !== id) { hold[id] = s.p; p.onto = s } else p.onto = null }
      redo(v, hold)
      d.sk.regions = []
    }
    v.paint()
    return
  }
  if (p?.moved && p.box) { d.box = [p.x, p.y, x, y]; v.paint(); return }
  if (d.tool === 'select') { d.over = under(v, x, y); v.holder.style.cursor = d.over ? 'pointer' : 'default' } else if (d.tool === 'size' || d.tool === 'trim' || d.tool === 'mirror' || d.tool === 'corner') d.over = d.placing ? null : under(v, x, y)
  else if (d.tool === 'trace') { const h = v.scene.hit(x, y, ['edge']); v.scene.setMarks({ picked: [], over: h?.kind === 'edge' ? h : null }) }
  v.paint()
}

export function drawUp (v, e, x, y) {
  const d = v.draw
  const p = d.press
  d.press = null
  d.busy = null
  if (!p) return
  if (p.size && p.moved) { setSketch(v.ydoc, d.id, { [p.id]: { ...d.raw.get(p.id), x: d.sizeAt.x, y: d.sizeAt.y } }); d.sizeAt = null; redo(v); v.paint(); return }
  if (p.size) { d.picked = new Set([p.id]); v.say(); v.paint(); return }
  if (p.points && p.moved && v.writable) {
    const changes = {}
    for (const [id, q] of d.sk.all) { const was = d.raw.get(id); if (was && q.t === 'point' && Math.hypot(was.x - q.x, was.y - q.y) > 1e-7) changes[id] = { ...was, x: q.x, y: q.y }; if (was?.r != null && Math.abs(was.r - q.r) > 1e-7) changes[id] = { ...was, r: q.r } }
    // (Let go on another point: they stay together.)
    if (p.onto?.id && !joined(d.raw, p.id, p.onto.id)) changes[newId()] = { t: 'rule', how: 'together', of: [p.id, p.onto.id] }
    setSketch(v.ydoc, d.id, changes)
    redo(v)
    v.say()
    v.paint()
    return
  }
  if (p.box && p.moved) {
    const [a, b] = [[Math.min(p.x, x), Math.min(p.y, y)], [Math.max(p.x, x), Math.max(p.y, y)]]
    const inside = (id) => { const q = d.sk.all.get(id); const s = v.see.to([q.x, q.y]); return s[0] >= a[0] && s[0] <= b[0] && s[1] >= a[1] && s[1] <= b[1] }
    if (!p.shift) d.picked.clear()
    for (const [id, q] of d.sk.all) if (!Object.hasOwn(FIXED, id) && !['rule', 'size'].includes(q.t) && (q.t === 'point' ? lonePoints(d.sk.all).includes(id) && inside(id) : pointsOf(q).every(inside))) d.picked.add(id)
    d.box = null
    v.say()
    v.paint()
    return
  }
  d.box = null
  pickAt(v, x, y, p.shift)
}
const joined = (map, a, b) => [...map.values()].some((e) => e.t === 'rule' && e.how === 'together' && e.of.includes(a) && e.of.includes(b)) || a === b

function pickAt (v, x, y, more) {
  const d = v.draw
  const id = under(v, x, y)
  if (!more) { const only = d.picked.size === 1 && d.picked.has(id); d.picked.clear(); if (id && !only) d.picked.add(id) } else if (id) d.picked.has(id) ? d.picked.delete(id) : d.picked.add(id)
  v.say()
  v.paint()
  return true
}

export function drawDouble (v, x, y) {
  const d = v.draw
  const id = under(v, x, y)
  const e = id && d.sk.all.get(id)
  if (d.spots.length) { finish(v); return }
  if (!v.writable) return
  if (e?.t === 'size') editSize(v, id)
  if (e?.t === 'text') editText(v, id)
}

// ---- a click with a tool ---------------------------------------------------------------------

async function click (v, x, y, e) {
  const d = v.draw
  const { spots } = d
  const last = spots.at(-1)
  const s = snap(v, x, y, { from: ['line', 'curve', 'slot'].includes(d.tool) ? last?.p : null, free: e?.altKey })
  const opts = { aux: d.aux }
  const changes = {}
  switch (d.tool) {
    case 'line': {
      if (!last) { spots.push(s); break }
      if (far(last.p, s.p) < 1e-9) { finish(v); return }
      const a = last.made || E.pointAt(changes, last)
      const b = E.pointAt(changes, s)
      E.line(changes, a, b, { level: s.level, upright: s.upright, ...opts })
      if (!keep(v, changes)) return
      spots.push({ p: placed(v, b, s.p), id: b, made: b })
      d.first ??= a
      if (b === d.first) finish(v)
      break
    }
    case 'rect': case 'rect2':
      if (!last) { spots.push(s); break }
      if (Math.abs(s.p[0] - last.p[0]) < 1e-9 || Math.abs(s.p[1] - last.p[1]) < 1e-9) return
      E.rectangle(changes, last, s, { ...opts, middle: d.tool === 'rect2' })
      if (keep(v, changes)) d.spots = []
      break
    case 'circle':
      if (!last) { spots.push(s); break }
      E.circle(changes, last, far(last.p, s.p), opts)
      if (keep(v, changes)) d.spots = []
      break
    case 'arc':
      if (spots.length < 2) { spots.push(s); break }
      if (!E.arc(changes, spots[0], spots[1], s.p, opts)) { toast($t('This would be a straight line. Move the last point to one side.')); return }
      if (keep(v, changes)) d.spots = []
      break
    case 'curve':
      if (spots.length > 2 && s.id && s.id === spots[0].id) { d.closed = true; finish(v); return }
      spots.push(s)
      // (So the first point's there to close it on.)
      if (spots.length === 1 && !s.id) { s.id = E.pointAt(changes, s); keep(v, changes) }
      break
    case 'ellipse':
      if (spots.length < 2) { spots.push(s); break }
      { const [c, a] = spots; const l = far(c.p, a.p); const r = Math.abs((s.p[0] - c.p[0]) * (a.p[1] - c.p[1]) - (s.p[1] - c.p[1]) * (a.p[0] - c.p[0])) / l; if (!(r > 0)) return; changes[newId()] = { t: 'ellipse', c: E.pointAt(changes, c), a: E.pointAt(changes, a), r, ...(d.aux ? { aux: true } : {}) } }
      if (keep(v, changes)) d.spots = []
      break
    case 'polygon':
      if (!last) { spots.push(s); break }
      E.polygon(changes, last, s, d.sides, opts)
      if (keep(v, changes)) d.spots = []
      break
    case 'slot':
      if (spots.length < 2) { spots.push(s); break }
      { const [a, b] = spots; const l = far(a.p, b.p); const r = Math.abs((s.p[0] - a.p[0]) * (b.p[1] - a.p[1]) - (s.p[1] - a.p[1]) * (b.p[0] - a.p[0])) / l; if (!(r > 1e-9)) return; E.slot(changes, a, b, r, opts) }
      if (keep(v, changes)) d.spots = []
      break
    case 'point':
      E.pointAt(changes, s)
      keep(v, changes)
      break
    case 'text': {
      const text = await promptText({ title: $t('Text'), label: $t('Text'), confirm: $t('Add') })
      if (!text || v.draw !== d) return
      await v.readLetters($t('Inter'), text)
      const id = newId()
      changes[id] = { t: 'text', at: E.pointAt(changes, s), text, face: 'Inter', size: Number(shown(40 * v.scene.pixel() / v.mm, 0)) || 10, turn: 0 }
      if (keep(v, changes)) { d.tool = 'select'; d.picked = new Set([id]); v.changedMode() }
      break
    }
    case 'size': return sizeClick(v, x, y)
    case 'trim': {
      const id = under(v, x, y)
      const cut = id && E.trim(d.sk.all, id, v.see.from(x, y))
      if (cut) keep(v, cut)
      break
    }
    case 'corner': {
      const id = under(v, x, y)
      if (d.sk.all.get(id)?.t !== 'point') { toast($t('Click a corner where two lines meet.')); return }
      const lens = [...d.sk.all.values()].filter((l) => l.t === 'line' && (l.a === id || l.b === id)).map((l) => far(...[l.a, l.b].map((q) => { const w = d.sk.all.get(q); return [w.x, w.y] })))
      const r = Number(shown(d.round || Math.min(...lens) / 5, 2)) || 1
      const got = E.corner(d.sk.all, id, r)
      if (!got) { toast($t('This needs a corner where two lines meet, each longer than the fillet radius.')); return }
      const size = newId()
      const m = got.changes[got.changes[got.arc].c]
      got.changes[size] = { t: 'size', how: 'radius', of: [got.arc], value: String(r), x: m.x, y: m.y }
      if (keep(v, got.changes)) editSize(v, size)
      break
    }
    case 'mirror': {
      const id = under(v, x, y)
      if (d.sk.all.get(id)?.t !== 'line') { toast($t('Click the line to mirror across.')); return }
      const made = E.mirrored(d.sk.all, [...d.picked], id)
      if (made && keep(v, made)) { d.tool = 'select'; v.changedMode() }
      break
    }
    case 'trace': trace(v, x, y); break
  }
  v.paint()
}
const placed = (v, id, p) => { const e = v.draw.sk.all.get(id); return e ? [e.x, e.y] : p }

// Ends what's half drawn, keeping what there is.
function finish (v) {
  const d = v.draw
  if (d.tool === 'curve' && d.spots.length > 1) {
    const changes = {}
    const through = d.spots.map((s) => E.pointAt(changes, s))
    changes[newId()] = { t: 'curve', through, ...(d.closed ? { closed: true } : {}), ...(d.aux ? { aux: true } : {}) }
    keep(v, changes)
  }
  d.spots = []
  d.first = d.closed = null
  closeBox(v)
  v.paint()
}

function trace (v, x, y) {
  const h = v.scene.hit(x, y, ['edge'])
  if (h?.kind !== 'edge') return
  const f = frameOf(v)
  const flat = (p) => into(f, p).slice(0, 2).map((n) => n / v.mm)
  const ref = { n: h.n, b: h.b, at: h.at }
  const changes = {}
  const point = (p, end) => { const id = newId(); const [px, py] = flat(p); changes[id] = { t: 'point', x: px, y: py, from: { ...ref, end } }; return id }
  const { kind, ends, o, r, way } = h.facts
  const level = way && Math.abs(way[0] * f.n[0] + way[1] * f.n[1] + way[2] * f.n[2]) > 0.999999
  if (kind === 'line') changes[newId()] = { t: 'line', a: point(ends[0], 0), b: point(ends[1], 1), from: ref }
  else if (kind === 'circle' && level && Math.hypot(...ends[0].map((n, i) => n - ends[1][i])) < 1e-6) changes[newId()] = { t: 'circle', c: point(o, 'c'), r: r / v.mm, from: ref }
  else if (kind === 'circle' && level) {
    const [c, a, b, m] = [o, ends[0], ends[1], h.at].map(flat)
    const turn = (p) => { const t = Math.atan2(p[1] - c[1], p[0] - c[0]) - Math.atan2(a[1] - c[1], a[0] - c[0]); return t - Math.floor(t / (2 * Math.PI)) * 2 * Math.PI }
    const [p, q] = [point(ends[0], 0), point(ends[1], 1)]
    const round = turn(m) < turn(b)
    changes[newId()] = { t: 'arc', c: point(o, 'c'), a: round ? p : q, b: round ? q : p, from: ref }
  } else { toast($t('Only straight edges, and circular edges parallel to the sketch, can be projected.')); return }
  keep(v, changes)
}

// ---- sizes -------------------------------------------------------------------------------------

function sizeClick (v, x, y) {
  const d = v.draw
  const id = under(v, x, y)
  const e = id && d.sk.all.get(id)
  if (e?.t === 'size') { editSize(v, id); return }
  const picks = d.placing?.ids || []
  const more = id && !picks.includes(id) && e.t !== 'rule' ? sizeFrom([...picks, id], d.sk.all) : null
  if (more) { d.placing = { ids: [...picks, id], ...more }; v.paint(); return }
  if (!d.placing) return
  // Clicked away: that's where it goes. (Beside a slanting line, straight
  // across or straight up if that's nearer.)
  const { how, of } = d.placing
  const p = v.see.from(x, y)
  const kind = turnedBy(v, how, of, p)
  const n = newId()
  const now = sizeNow({ how: kind, of }, d.sk.all)
  d.placing = null
  const value = shown(now, 3)
  if (keep(v, { [n]: { t: 'size', how: kind, of, value, x: p[0], y: p[1] } }, [n])) editSize(v, n)
}
function turnedBy (v, how, of, p) {
  const all = v.draw.sk.all
  const pts = of.length === 1 && all.get(of[0]).t === 'line' ? [all.get(of[0]).a, all.get(of[0]).b] : of.length === 2 && of.every((o) => all.get(o).t === 'point') ? of : null
  if (how !== 'length' || !pts) return how
  const [a, b] = pts.map((id) => all.get(id))
  const [w, h] = [Math.abs(b.x - a.x), Math.abs(b.y - a.y)]
  if (w < 1e-9 || h < 1e-9) return how
  const between = (n, s, t) => n > Math.min(s, t) && n < Math.max(s, t)
  if (between(p[0], a.x, b.x) && !between(p[1], a.y, b.y)) return 'across'
  if (between(p[1], a.y, b.y) && !between(p[0], a.x, b.x)) return 'up'
  return how
}

// A box to type in, where the size is. Values by name work, and so does
// making one: `width = 40`.
export function editSize (v, id) {
  const d = v.draw
  const e = d.raw.get(id)
  if (!e) return
  d.picked = new Set([id])
  v.say()
  v.paint()
  const at = d.sizeSpots?.get(id)?.at || v.see.to([e.x, e.y])
  typeAt(v, at, String(e.value), (text) => {
    const made = v.named(text)
    if (made == null) return false
    try { const n = work(made, { unit: v.unit, value: v.value }); if (e.how !== 'across' && e.how !== 'up' && n <= 0) throw new Error($t('Enter a value greater than zero.')) } catch (err) { toast(err.message); return false }
    const got = E.withChanges(d.raw, { [id]: { ...e, value: made } }, { unit: v.unit, value: v.value })
    if (!got.made.ok) { toast($t('This dimension conflicts with the others.')); return false }
    setSketch(v.ydoc, d.id, got.changes)
    redo(v)
    v.say()
    v.paint()
    return true
  })
}
function typeAt (v, [x, y], value, done, { hint = '' } = {}) {
  closeBox(v)
  const box = el('input', { type: 'text', class: 'solid-type', value, spellcheck: 'false', 'aria-label': $t('Size'), placeholder: hint })
  Object.assign(box.style, { left: `${x}px`, top: `${y}px` })
  box.onkeydown = (e) => {
    e.stopPropagation()
    if (e.key === 'Enter') { e.preventDefault(); box.busy = true; if (done(box.value.trim())) closeBox(v); box.busy = false }
    if (e.key === 'Escape') { closeBox(v); v.root.focus() }
  }
  box.onblur = () => { if (box.busy) return; if (v.typing === box && box.value.trim() && box.value.trim() !== value) done(box.value.trim()); closeBox(v) }
  v.typing = box
  v.holder.append(box)
  box.focus()
  box.select()
}
export function closeBox (v) { const b = v.typing; v.typing = null; b?.remove() }

async function editText (v, id) {
  const e = v.draw.raw.get(id)
  const text = await promptText({ title: $t('Text'), label: $t('Text'), value: e.text })
  if (!text || !v.draw) return
  await v.readLetters(e.face, text)
  setSketch(v.ydoc, v.draw.id, { [id]: { ...e, text } })
}

// A size typed while something's being drawn: 40, or 40, 30 for a rectangle.
function typed (v, first) {
  const d = v.draw
  const last = d.spots.at(-1)
  if (!last || !['line', 'rect', 'rect2', 'circle', 'slot'].includes(d.tool) || (d.tool === 'slot' && d.spots.length < 2)) return false
  const s = snap(v, ...d.cursor, { from: d.tool === 'line' ? last.p : null })
  typeAt(v, [d.cursor[0] + 40, d.cursor[1] - 22], first, (text) => {
    let list
    try { list = text.split(/[,;×]/).map((t) => { const n = v.named(t.trim()); return n == null ? null : [n, work(n, { unit: v.unit, value: v.value })] })
      if (list.includes(null)) return false } catch (err) { toast(err.message); return false }
    if (!(list[0][1] > 0)) return false
    const changes = {}
    const size = (how, of, value, p) => { const id = newId(); changes[id] = { t: 'size', how, of, value, x: p[0], y: p[1] }; return id }
    const away = 24 / v.see.k
    if (d.tool === 'line') {
      const l = far(last.p, s.p) || 1
      const u = [(s.p[0] - last.p[0]) / l, (s.p[1] - last.p[1]) / l]
      const to = { p: [last.p[0] + u[0] * list[0][1], last.p[1] + u[1] * list[0][1]] }
      const a = last.made || E.pointAt(changes, last)
      const b = E.pointAt(changes, to)
      const id = E.line(changes, a, b, { level: s.level, upright: s.upright, aux: d.aux })
      size('length', [id], list[0][0], [(last.p[0] + to.p[0]) / 2 - u[1] * away, (last.p[1] + to.p[1]) / 2 + u[0] * away])
      if (!keep(v, changes)) return false
      d.first ??= a
      d.spots.push({ p: placed(v, b, to.p), id: b, made: b })
    } else if (d.tool === 'circle') {
      const id = E.circle(changes, last, list[0][1] / 2, { aux: d.aux })
      size('wide', [id], list[0][0], [last.p[0] + list[0][1] * 0.35 + away, last.p[1] + list[0][1] * 0.35 + away])
      if (!keep(v, changes)) return false
      d.spots = []
    } else if (d.tool === 'slot') {
      const [c, e] = d.spots
      const [arc] = E.slot(changes, c, e, list[0][1] / 2, { aux: d.aux })
      size('radius', [arc], `(${list[0][0]})/2`, [c.p[0] - away, c.p[1] + away])
      if (!keep(v, changes)) return false
      d.spots = []
    } else {
      const [w, h] = [list[0], list[1] || list[0]]
      const sx = Math.sign(s.p[0] - last.p[0]) || 1
      const sy = Math.sign(s.p[1] - last.p[1]) || 1
      const half = d.tool === 'rect2' ? 2 : 1
      const to = { p: [last.p[0] + sx * w[1] / half, last.p[1] + sy * h[1] / half] }
      const { sides } = E.rectangle(changes, last, to, { aux: d.aux, middle: d.tool === 'rect2' })
      const [lo, left] = [Math.min(last.p[1], to.p[1]) - (half - 1) * h[1] / 2, Math.min(last.p[0], to.p[0]) - (half - 1) * w[1] / 2]
      size('length', [sides[0]], w[0], [(last.p[0] + to.p[0]) / 2, lo - away])
      size('length', [sides[1]], h[0], [left - away, (last.p[1] + to.p[1]) / 2])
      if (!keep(v, changes)) return false
      d.spots = []
    }
    v.root.focus()
    v.paint()
    return true
  }, { hint: d.tool.startsWith('rect') ? 'width, height' : '' })
  const b = v.typing
  b.setSelectionRange(b.value.length, b.value.length)
  return true
}

// ---- keys, and what the panel does ---------------------------------------------------------------

export function drawKeys (v, e) {
  const d = v.draw
  if (e.key === 'Escape') {
    if (d.placing) d.placing = null
    else if (d.spots.length) finishWithout(v)
    else if (d.tool !== 'select') { d.tool = 'select'; v.changedMode() } else if (d.picked.size) { d.picked.clear(); v.say() } else leaveSketch(v)
    v.paint()
    return true
  }
  if (e.key === 'Enter') { if (d.spots.length) finish(v); else leaveSketch(v); return true }
  if (!v.writable) return false
  if ((e.key === 'Delete' || e.key === 'Backspace') && d.picked.size) { remove(v); return true }
  if (/^[\d.(]$/.test(e.key) && !e.metaKey && !e.ctrlKey && d.spots.length && d.cursor) return typed(v, e.key)
  if (e.metaKey || e.ctrlKey) {
    if (e.key === 'd' && d.picked.size) { const by = [12, -12].map((n) => n / v.see.k); const c = E.copied(d.sk.all, [...d.picked], by); keep(v, c.changes); d.picked = new Set(c.ids); v.say(); return true }
    if (e.key === 'a') { d.picked = new Set([...d.sk.all].filter(([id, x]) => !Object.hasOwn(FIXED, id) && !['point', 'rule', 'size'].includes(x.t)).map(([id]) => id)); v.say(); v.paint(); return true }
    return false
  }
  if (e.key === 'g') { guide(v); return true }
  const key = e.shiftKey && e.key.toUpperCase() === 'R' ? $t('Shift-R') : e.key.toUpperCase()
  const t = DRAW_TOOLS.flat().find((x) => x[2] === key)
  if (!t) return false
  setTool(v, t[0])
  return true
}
const finishWithout = (v) => { const d = v.draw; if (d.tool === 'line' || d.tool === 'curve') finish(v); else { d.spots = []; closeBox(v) } }
export function setTool (v, tool) {
  const d = v.draw
  finishWithout(v)
  d.placing = null
  if (tool === 'mirror' && !d.picked.size) { toast($t('Select what to mirror first.')); return }
  // (Picked already: measured, or cut, without picking again.)
  if (tool === 'size' && d.picked.size && d.picked.size < 3) { const got = sizeFrom([...d.picked], d.sk.all); if (got) d.placing = { ids: [...d.picked], ...got } }
  d.tool = tool
  d.over = null
  v.changedMode()
  v.paint()
}
export const toolName = (id) => NAMES[id]?.[1] || ''
export function remove (v) { const c = E.without(v.draw.sk.all, [...v.draw.picked].filter((id) => !Object.hasOwn(FIXED, id))); v.draw.picked.clear(); keep(v, c) }
export function guide (v) {
  const d = v.draw
  const list = [...d.picked].filter((id) => ['line', 'circle', 'arc', 'curve', 'ellipse', 'point'].includes(d.raw.get(id)?.t))
  if (!list.length) { d.aux = !d.aux; v.changedMode(); return }
  const on = !list.every((id) => d.raw.get(id).aux)
  keep(v, Object.fromEntries(list.map((id) => { const { aux, ...e } = d.raw.get(id); void aux; return [id, on ? { ...e, aux: true } : e] })))
}
export const rulesNow = (v) => rulesFrom([...v.draw.picked], v.draw.sk.all)
export function addRule (v, how) {
  const d = v.draw
  const ids = [...d.picked]
  const changes = {}
  const fresh = []
  const put = (of) => { const id = newId(); changes[id] = { t: 'rule', how, of }; fresh.push(id) }
  // (Three lines made equal are two rules.)
  if (ids.length > 2 && how !== 'mirror' && how !== 'middle') for (const o of ids.slice(1)) put([ids[0], o])
  else if (['level', 'upright'].includes(how) && ids.length > 1 && ids.every((i) => d.sk.all.get(i).t === 'line')) for (const o of ids) put([o])
  else put(inOrder(how, ids, d.sk.all))
  if (keep(v, changes, fresh)) v.paint()
}
export const rulesAbout = (v) => { const d = v.draw; return [...d.raw].filter(([id, e]) => (e.t === 'rule' || e.t === 'size') && (d.picked.has(id) || e.of.some((o) => d.picked.has(o)))).map(([id, e]) => ({ id, ...e, label: e.t === 'rule' ? HOW[e.how] : `${{ wide: '⌀', radius: 'R' }[e.how] || ''}${e.value}${e.how === 'angle' ? '°' : ''}` })) }
export const dropOne = (v, id) => { keep(v, { [id]: null }) }
export const change = (v, id, fields) => keep(v, { [id]: { ...v.draw.raw.get(id), ...fields } })

// ---- drawn ------------------------------------------------------------------------------------------

export function paintSketch (v) {
  const d = v.draw
  const f = frameOf(v)
  if (!f) return
  const { over } = v
  // (The other sketches that show, faintly.)
  for (const id of v.others()) over.sketch(over.seeing(v.built.sketches[id].frame, v.mm), v.built.sketches[id], { letters: v.letters })
  v.see = over.seeing(f, v.mm)
  if (d.sizeAt) { const e = d.sk.all.get(d.sizeAt.id); if (e) d.sk.all.set(d.sizeAt.id, { ...e, x: d.sizeAt.x, y: d.sizeAt.y }) }
  over.sketch(v.see, d.sk, { editing: true, picked: d.picked, over: d.over, wrong: new Set(d.sk.wrong), letters: v.letters, says: v.sizeSays })
  // (Where each size's number is, to click on.)
  d.sizeSpots = new Map([...d.sk.all].filter(([, e]) => e.t === 'size').map(([id, e]) => { const s = over.sizeLines(v.see, d.sk, e); return [id, { at: s.at, w: v.over.g.measureText(v.sizeSays(e)).width + 14 }] }))
  const { g } = over
  if (d.box) { const [a, b, x, y] = d.box; g.strokeStyle = INK.pick; g.setLineDash([4, 3]); g.lineWidth = 1; g.strokeRect(a, b, x - a, y - b); g.setLineDash([]) }
  if (d.placing && d.cursor) { const p = v.see.from(...d.cursor); const how = turnedBy(v, d.placing.how, d.placing.of, p); over.size(v.see, d.sk, { how, of: d.placing.of, x: p[0], y: p[1], value: shown(sizeNow({ how, of: d.placing.of }, d.sk.all), 2) }, { on: true }) }
  if (!d.cursor || ['select', 'size', 'trim', 'corner', 'mirror', 'trace', 'text'].includes(d.tool)) return
  // What's about to be drawn.
  const last = d.spots.at(-1)
  const s = snap(v, ...d.cursor, { from: ['line', 'curve', 'slot'].includes(d.tool) ? last?.p : null })
  const draw = (c) => { g.beginPath(); over.trace(v.see, c); over.stroke(INK.pick, 1.5, d.aux ? [7, 5] : []) }
  const seg = (a, b) => draw({ k: 'line', a, b })
  let said = null
  if (last) {
    const l = far(last.p, s.p)
    if (d.tool === 'line') { seg(last.p, s.p); said = shown(l, 2) }
    if (d.tool === 'rect' || d.tool === 'rect2') { const [q, [x, y]] = [d.tool === 'rect2' ? [2 * last.p[0] - s.p[0], 2 * last.p[1] - s.p[1]] : last.p, s.p]; seg(q, [x, q[1]]); seg([x, q[1]], [x, y]); seg([x, y], [q[0], y]); seg([q[0], y], q); said = `${shown(Math.abs(x - q[0]), 2)}, ${shown(Math.abs(y - q[1]), 2)}` }
    if (d.tool === 'circle') { draw({ k: 'arc', c: last.p, r: l, from: 0, turn: 2 * Math.PI }); said = `⌀${shown(l * 2, 2)}` }
    if (d.tool === 'polygon') { const a0 = Math.atan2(s.p[1] - last.p[1], s.p[0] - last.p[0]); const at = (i) => [last.p[0] + l * Math.cos(a0 + i * 2 * Math.PI / d.sides), last.p[1] + l * Math.sin(a0 + i * 2 * Math.PI / d.sides)]; for (let i = 0; i < d.sides; i++) seg(at(i), at(i + 1)); said = `${d.sides} sides` }
    if (d.tool === 'arc' && d.spots.length === 1) seg(last.p, s.p)
    if (d.tool === 'arc' && d.spots.length === 2) { const c = {}; const id = E.arc(c, { p: d.spots[0].p }, { p: d.spots[1].p }, s.p); if (id) { const at = (i) => [c[i].x, c[i].y]; const [q] = curvesFrom(c[id], at); draw(q); said = `R${shown(q.r, 2)}` } }
    if (d.tool === 'curve') { const pts = [...d.spots.map((q) => q.p), s.p]; const c = Object.fromEntries(pts.map((p, i) => [i, p])); for (const q of curvesFrom({ t: 'curve', through: pts.map((_, i) => i) }, (i) => c[i])) draw(q) }
    if (d.tool === 'ellipse' || d.tool === 'slot') {
      if (d.spots.length === 1) { seg(last.p, s.p); said = shown(l, 2) } else {
        const [a, b] = d.spots
        const w = far(a.p, b.p) || 1
        const r = Math.abs((s.p[0] - a.p[0]) * (b.p[1] - a.p[1]) - (s.p[1] - a.p[1]) * (b.p[0] - a.p[0])) / w
        if (r > 1e-9) {
          const c = {}
          if (d.tool === 'slot') { const ids = E.slot(c, { p: a.p }, { p: b.p }, r); for (const i of ids) for (const q of curvesFrom(c[i], (k) => [c[k].x, c[k].y])) draw(q) } else for (const q of curvesFrom({ t: 'ellipse', c: 0, a: 1, r }, (i) => [a.p, b.p][i])) draw(q)
          said = shown(d.tool === 'slot' ? r * 2 : r, 2)
        }
      }
    }
  }
  const at = v.see.to(s.p)
  over.dot(at, 4, s.id || s.on || s.middle ? INK.pick : '#fff', '#141415')
  const why = s.id ? '' : s.middle ? $t('Middle') : s.on ? $t('On object') : s.level ? $t('Horizontal') : s.upright ? $t('Vertical') : ''
  if (said || why) over.label([at[0] + 14, at[1] + 20], [said, why].filter(Boolean).join('  '), INK.line)
}
