// What's drawn over a commonSolids model, flat and crisp: sketches, the
// shapes in them, planes, sizes. Everything here is on some plane in space
// ({ o, x, y, n }, in millimeters), seen through the scene's camera.

import { curvesFrom, pointsOf, FIXED, rays } from '@commonplace/solids/sketch'
import { points } from '@commonplace/solids/curves'
import { onto } from '@commonplace/solids/space'
import { el } from './ui.js'

export const INK = { line: '#ebeae7', free: '#8fb7e8', soft: 'rgba(235,234,231,.45)', aux: '#c7a76b', pick: '#7fc4a4', wrong: '#e58a7c', size: '#a5a4a1', fill: 'rgba(127,196,164,.13)', over: 'rgba(127,196,164,.24)', picked: 'rgba(127,196,164,.42)', plane: 'rgba(143,183,232,.1)' }
const SIGN = { level: '—', upright: '|', parallel: '∥', square: '⟂', touch: '⌒', same: '=', mirror: '⋈', middle: '△', on: '•', center: '◎', still: '⚓', together: '∘' }

export function openOver (holder, scene) {
  const canvas = el('canvas', { class: 'solid-over', 'aria-hidden': 'true' })
  holder.append(canvas)
  const g = canvas.getContext('2d')
  const over = { canvas, g }

  // A plane, seen: how to get from places on it to the screen and back. mm:
  // how long the sketch's unit is.
  over.seeing = (f, mm = 1) => {
    const o = scene.toScreen(f.o)
    const [x, y] = [f.x, f.y].map((d) => { const p = scene.toScreen(onto({ o: f.o, x: d, y: d, n: d }, [1000, 0])); return [(p[0] - o[0]) / 1000 * mm, (p[1] - o[1]) / 1000 * mm] })
    const det = x[0] * y[1] - x[1] * y[0]
    return {
      f, mm, k: Math.sqrt(Math.abs(det)) || 1e-9, flat: Math.abs(det) < 1e-9 * (Math.hypot(...x) * Math.hypot(...y) || 1),
      to: ([u, v]) => [o[0] + x[0] * u + y[0] * v, o[1] + x[1] * u + y[1] * v],
      from: (px, py) => { const [a, b] = [px - o[0], py - o[1]]; return [(a * y[1] - b * y[0]) / det, (x[0] * b - x[1] * a) / det] }
    }
  }

  over.clear = () => {
    const r = Math.min(2, window.devicePixelRatio || 1)
    const [w, h] = [Math.round(scene.w * r), Math.round(scene.h * r)]
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
    g.setTransform(r, 0, 0, r, 0, 0)
    g.clearRect(0, 0, scene.w, scene.h)
    g.lineCap = g.lineJoin = 'round'
  }
  const trace = (see, c) => { points(c, 0.35 / see.k).forEach((p, i) => { const [x, y] = see.to(p); i ? g.lineTo(x, y) : g.moveTo(x, y) }) }
  over.trace = trace
  over.traceOne = (see, sk, e, letters) => { for (const c of curvesFrom(e, (id) => { const q = sk.all.get(id); return [q.x, q.y] }, letters)) trace(see, c) }
  over.stroke = (color, width = 1.5, dash = []) => { g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash); g.stroke(); g.setLineDash([]) }
  over.dot = ([x, y], r, fill, ring = null) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = fill; g.fill(); if (ring) { g.strokeStyle = ring; g.lineWidth = 1.5; g.stroke() } }
  over.region = (see, r, fill) => {
    g.beginPath()
    for (const loop of r.loops) { loop.forEach((c, i) => points(c, 0.35 / see.k).forEach((p, j) => { const [x, y] = see.to(p); i || j ? g.lineTo(x, y) : g.moveTo(x, y) })); g.closePath() }
    g.fillStyle = fill
    g.fill('evenodd')
  }
  // A flat square standing for a plane.
  over.plane = (f, size, { on = false, name = '' } = {}) => {
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => scene.toScreen(onto(f, [x * size, y * size])))
    g.beginPath()
    corners.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    g.closePath()
    g.fillStyle = on ? INK.over : INK.plane
    g.fill()
    over.stroke(on ? INK.pick : 'rgba(143,183,232,.55)', on ? 1.75 : 1)
    if (name) { g.fillStyle = on ? INK.pick : '#8fb7e8'; g.font = '12px Inter, sans-serif'; g.fillText(name, corners[3][0] + 7, corners[3][1] + 16) }
    return corners
  }

  // ---- a sketch ------------------------------------------------------------------

  // sk: { all: Map, held: Set, wrong, regions }; o: { picked: Set, over: id,
  // editing, letters, regionOver, regionsOn: [regions], unit }
  over.sketch = (see, sk, o = {}) => {
    const { picked = new Set(), editing = false, wrong = new Set() } = o
    const p = (id) => { const e = sk.all.get(id); return [e.x, e.y] }
    for (const r of sk.regions || []) {
      const on = o.regionsOn?.includes(r)
      const at = o.regionOver === r
      if (editing || on || at || o.fills) over.region(see, r, on ? INK.picked : at ? INK.over : INK.fill)
    }
    const lines = []
    for (const [id, e] of sk.all) {
      if (Object.hasOwn(FIXED, id) || ['point', 'rule', 'size'].includes(e.t)) continue
      const color = wrong.has(id) ? INK.wrong : picked.has(id) ? INK.pick : e.aux ? INK.aux : !editing ? INK.soft : sk.held.has(id) || e.from ? INK.line : INK.free
      lines.push([color, picked.has(id) || o.over === id, e, id])
    }
    for (const [color, thick, e] of lines) {
      g.beginPath()
      for (const c of curvesFrom(e, p, o.letters)) trace(see, c)
      over.stroke(color, thick ? 2.75 : editing ? 1.75 : 1.25, e.aux ? [7, 5] : e.from ? [2, 3] : [])
    }
    if (!editing) { for (const id of lonePoints(sk.all)) over.dot(see.to(p(id)), picked.has(id) ? 5 : 3, picked.has(id) ? INK.pick : INK.soft); return }
    // The two lines through the middle.
    for (const [id, a, b] of [['x', [-1e4, 0], [1e4, 0]], ['y', [0, -1e4], [0, 1e4]]]) { g.beginPath(); trace(see, { k: 'line', a: a.map((n) => n / see.mm), b: b.map((n) => n / see.mm) }); over.stroke(picked.has(id) || o.over === id ? INK.pick : id === 'x' ? 'rgba(194,106,88,.65)' : 'rgba(111,163,107,.65)', picked.has(id) || o.over === id ? 2 : 1) }
    for (const [id, e] of sk.all) {
      if (e.t !== 'point' || id === 'x1' || id === 'y1') continue
      const at = see.to([e.x, e.y])
      const on = picked.has(id)
      over.dot(at, on || o.over === id ? 5 : id === 'o' ? 4 : 3.25, on ? INK.pick : o.over === id ? '#fff' : sk.held.has(id) ? INK.line : INK.free, '#141415')
    }
    signs(see, sk, o)
    for (const [id, e] of sk.all) if (e.t === 'size') over.size(see, sk, e, { on: picked.has(id) || o.over === id, wrong: wrong.has(id), said: o.says?.(e) })
  }

  // The rules, as small signs beside what they're about.
  function signs (see, sk, { picked = new Set(), over: at, wrong = new Set() }) {
    const count = new Map()
    over.signsAt = []
    g.font = '11px Inter, sans-serif'
    g.textAlign = 'center'
    for (const [id, e] of sk.all) {
      if (e.t !== 'rule' || !SIGN[e.how]) continue
      const on = picked.has(id) || at === id || e.of.some((o) => picked.has(o))
      const [target] = e.of
      const m = middle(sk, target)
      if (!m) continue
      const n = count.get(target) || 0
      count.set(target, n + 1)
      const [x, y] = see.to(m)
      const [sx, sy] = [x + 13 + n * 15, y - 11]
      over.signsAt.push([id, sx, sy])
      g.fillStyle = wrong.has(id) ? INK.wrong : on ? INK.pick : 'rgba(199,167,107,.75)'
      g.fillText(SIGN[e.how], sx, sy + 4)
    }
    g.textAlign = 'left'
  }

  // Where a size goes, in pixels: { lines, arrows, at }.
  over.sizeLines = (see, sk, e) => {
    const at = (id) => { const q = sk.all.get(id); return see.to([q.x, q.y]) }
    const [a, b] = e.of.map((id) => sk.all.get(id))
    const spot = see.to([e.x ?? 0, e.y ?? 0])
    if (e.how === 'radius' || e.how === 'wide') {
      const c = at(a.c)
      const r = (a.t === 'circle' ? a.r : Math.hypot(sk.all.get(a.a).x - sk.all.get(a.c).x, sk.all.get(a.a).y - sk.all.get(a.c).y)) * see.k
      const d = Math.hypot(spot[0] - c[0], spot[1] - c[1]) || 1
      const u = [(spot[0] - c[0]) / d, (spot[1] - c[1]) / d]
      const rim = [c[0] + u[0] * r, c[1] + u[1] * r]
      const other = [c[0] - u[0] * r, c[1] - u[1] * r]
      return { lines: [[e.how === 'wide' ? other : c, d > r ? spot : rim]], arrows: [[rim, u], ...(e.how === 'wide' ? [[other, [-u[0], -u[1]]]] : [])], at: spot }
    }
    if (e.how === 'angle') {
      const [l, m] = rays(a, b)
      const c0 = at(l[0])
      const [u, v] = [l, m].map(([p, q]) => { const [s, t] = [at(p), at(q)]; return Math.atan2(t[1] - s[1], t[0] - s[0]) })
      const shared = l[0] === m[0]
      const c = shared ? c0 : cross(at(l[0]), at(l[1]), at(m[0]), at(m[1])) || c0
      const r = Math.max(14, Math.hypot(spot[0] - c[0], spot[1] - c[1]))
      let turn = v - u
      while (turn > Math.PI) turn -= 2 * Math.PI
      while (turn < -Math.PI) turn += 2 * Math.PI
      return { arc: [c, r, u, u + turn], lines: [], arrows: [], at: spot }
    }
    let [p, q] = a.t === 'line' && !b ? [at(a.a), at(a.b)] : a.t === 'point' && b?.t === 'point' ? e.of.map(at) : []
    if (!p) { // from a point to a line, straight across
      const [pt, l] = a.t === 'point' ? [a, b] : b.t === 'point' ? [b, a] : [sk.all.get(a.a), b]
      p = see.to([pt.x, pt.y])
      const [s, t] = [at(l.a), at(l.b)]
      const d = [t[0] - s[0], t[1] - s[1]]
      const k = ((p[0] - s[0]) * d[0] + (p[1] - s[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1] || 1)
      q = [s[0] + d[0] * k, s[1] + d[1] * k]
    }
    const [ex, ey] = [see.to([1, 0]), see.to([0, 1])].map((w) => { const o = see.to([0, 0]); const l = Math.hypot(w[0] - o[0], w[1] - o[1]) || 1; return [(w[0] - o[0]) / l, (w[1] - o[1]) / l] })
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
    const d = e.how === 'across' ? ex : e.how === 'up' ? ey : [(q[0] - p[0]) / l, (q[1] - p[1]) / l]
    const n = [-d[1], d[0]]
    const off = (z) => (spot[0] - z[0]) * n[0] + (spot[1] - z[1]) * n[1]
    const [f, h] = [p, q].map((z) => [z[0] + n[0] * off(z), z[1] + n[1] * off(z)])
    const w = Math.hypot(h[0] - f[0], h[1] - f[1]) || 1
    const u = [(h[0] - f[0]) / w, (h[1] - f[1]) / w]
    return { lines: [[p, f], [q, h], [f, h]], arrows: [[h, u], [f, [-u[0], -u[1]]]], at: spot }
  }
  const cross = (a, b, c, d) => { const [u, v] = [[b[0] - a[0], b[1] - a[1]], [d[0] - c[0], d[1] - c[1]]]; const x = u[0] * v[1] - u[1] * v[0]; if (Math.abs(x) < 1e-9) return null; const t = ((c[0] - a[0]) * v[1] - (c[1] - a[1]) * v[0]) / x; return [a[0] + u[0] * t, a[1] + u[1] * t] }

  over.sizesAt = []
  over.size = (see, sk, e, { on = false, wrong = false, said = null } = {}) => {
    const s = over.sizeLines(see, sk, e)
    const color = wrong ? INK.wrong : on ? INK.pick : INK.size
    g.beginPath()
    for (const [a, b] of s.lines) { g.moveTo(...a); g.lineTo(...b) }
    if (s.arc) { const [c, r, a, b] = s.arc; g.moveTo(c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r); g.arc(...c, r, a, b, b < a) }
    over.stroke(color, 1)
    g.beginPath()
    for (const [t, u] of s.arrows) { const n = [-u[1], u[0]]; g.moveTo(...t); g.lineTo(t[0] - u[0] * 8 + n[0] * 2.6, t[1] - u[1] * 8 + n[1] * 2.6); g.lineTo(t[0] - u[0] * 8 - n[0] * 2.6, t[1] - u[1] * 8 - n[1] * 2.6); g.closePath() }
    g.fillStyle = color
    g.fill()
    const text = said ?? `${{ wide: '⌀', radius: 'R' }[e.how] || ''}${e.value}${e.how === 'angle' ? '°' : ''}`
    g.font = '12px Inter, sans-serif'
    const w = g.measureText(text).width + 12
    g.fillStyle = '#141415'
    g.beginPath(); g.roundRect(s.at[0] - w / 2, s.at[1] - 10, w, 20, 5); g.fill()
    g.fillStyle = wrong ? INK.wrong : on ? INK.pick : INK.line
    g.textAlign = 'center'
    g.fillText(text, s.at[0], s.at[1] + 4)
    g.textAlign = 'left'
    return { at: s.at, w }
  }
  over.label = ([x, y], text, color = INK.line) => {
    g.font = '12px Inter, sans-serif'
    const w = g.measureText(text).width + 12
    g.fillStyle = 'rgba(20,20,21,.85)'
    g.beginPath(); g.roundRect(x, y - 10, w, 20, 5); g.fill()
    g.fillStyle = color
    g.fillText(text, x + 6, y + 4)
  }
  return over
}

export function middle (sk, id) {
  const e = sk.all.get(id)
  if (!e) return null
  if (e.t === 'point') return [e.x, e.y]
  const pts = pointsOf(e).map((p) => sk.all.get(p)).filter(Boolean)
  if (!pts.length) return null
  if (e.t === 'circle') return [pts[0].x + e.r * 0.7071, pts[0].y + e.r * 0.7071]
  if (e.t === 'arc') { const p = (x) => { const q = sk.all.get(x); return [q.x, q.y] }; const [c] = curvesFrom(e, p); return points(c, 1e9)[2] }
  return [pts.reduce((n, p) => n + p.x, 0) / pts.length, pts.reduce((n, p) => n + p.y, 0) / pts.length]
}
// Points that aren't the end of anything: where holes go.
export function lonePoints (all) {
  const used = new Set()
  for (const [id, e] of all) if (e.t !== 'point' && !Object.hasOwn(FIXED, id)) for (const p of pointsOf(e)) used.add(p)
  return [...all].filter(([id, e]) => e.t === 'point' && !e.aux && !used.has(id) && !Object.hasOwn(FIXED, id)).map(([id]) => id)
}
