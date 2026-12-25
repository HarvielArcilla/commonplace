// A CAD drawing (.dxf) as lines to draw: every line, arc, circle, curve
// and block, flattened to runs of points, with its words. Fills, hatching
// and dimensions' own styles aren't kept. Units are the drawing's own.

import { $t } from '@commonplace/words'
import DxfParser from 'dxf-parser'

const MAX_POINTS = 2000000
const MAX_THINGS = 1000000 // (a block can be made of blocks made of blocks...)
const UNITS = { 1: 'in', 2: 'ft', 4: 'mm', 5: 'cm', 6: 'm', 7: 'km' }
const RAD = Math.PI / 180

const same = (p) => p
const chain = (outer, inner) => (p) => outer(inner(p))
const plain = (t) => String(t || '').replace(/\\P/g, '\n').replace(/\\[A-Za-z][^;\\{}]*;/g, '').replace(/[{}]/g, '').replace(/%%d/gi, '°').replace(/%%p/gi, '±').replace(/%%c/gi, 'ø').replace(/%%[uo]/gi, '').trim()

function arc (cx, cy, r, from, to) {
  if (to <= from) to += Math.PI * 2
  const n = Math.max(6, Math.ceil((to - from) / (Math.PI / 36)))
  return Array.from({ length: n + 1 }, (_, i) => { const a = from + (to - from) * i / n; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r] })
}

// A polyline's corners, with the arcs its "bulges" stand for.
function poly (vertices, closed) {
  const out = []
  const n = vertices.length
  for (let i = 0; i < n; i++) {
    const a = vertices[i]
    out.push([a.x, a.y])
    const b = vertices[(i + 1) % n]
    if (!a.bulge || (i === n - 1 && !closed)) continue
    const angle = 4 * Math.atan(a.bulge)
    const [dx, dy] = [b.x - a.x, b.y - a.y]
    const chord = Math.hypot(dx, dy)
    if (!chord) continue
    const r = chord / 2 / Math.sin(angle / 2)
    const h = r * Math.cos(angle / 2)
    const [cx, cy] = [(a.x + b.x) / 2 - dy / chord * h, (a.y + b.y) / 2 + dx / chord * h]
    const start = Math.atan2(a.y - cy, a.x - cx)
    const steps = Math.max(4, Math.ceil(Math.abs(angle) / (Math.PI / 24)))
    for (let k = 1; k < steps; k++) { const t = start + angle * k / steps; out.push([cx + Math.cos(t) * Math.abs(r), cy + Math.sin(t) * Math.abs(r)]) }
  }
  if (closed && n) out.push([vertices[0].x, vertices[0].y])
  return out
}

// A smooth curve through points (Catmull-Rom).
function through (p) {
  if (p.length < 3) return p
  const out = [p[0]]
  for (let i = 0; i < p.length - 1; i++) {
    const [a, b, c, d] = [p[i - 1] || p[i], p[i], p[i + 1], p[i + 2] || p[i + 1]]
    for (let s = 1; s <= 12; s++) {
      const t = s / 12
      out.push([0, 1].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t)))
    }
  }
  return out
}

// A B-spline, by de Boor's method.
function spline (e) {
  const c = e.controlPoints || []
  if (!c.length) return through((e.fitPoints || []).map((p) => [p.x, p.y]))
  const k = e.degreeOfSplineCurve || 3
  const u = e.knotValues || []
  if (u.length !== c.length + k + 1) return c.map((p) => [p.x, p.y])
  const out = []
  const steps = Math.min(400, c.length * 10)
  for (let s = 0; s <= steps; s++) {
    const t = u[k] + (u[c.length] - u[k]) * s / steps
    let j = k
    while (j < c.length - 1 && t >= u[j + 1]) j++
    const d = Array.from({ length: k + 1 }, (_, i) => [c[i + j - k].x, c[i + j - k].y])
    for (let r = 1; r <= k; r++) {
      for (let i = k; i >= r; i--) {
        const lo = u[i + j - k]
        const a = (t - lo) / ((u[i + 1 + j - r] - lo) || 1)
        d[i] = [(1 - a) * d[i - 1][0] + a * d[i][0], (1 - a) * d[i - 1][1] + a * d[i][1]]
      }
    }
    out.push(d[k])
  }
  return out
}

// -> { lines: [[[x, y]…]], words: [{ at, height, turn, text }], bounds, unit, left }
export function readDxf (text) {
  let dxf
  try { dxf = new DxfParser().parseSync(String(text)) } catch {}
  if (!dxf?.entities) throw new Error($t('This drawing couldn’t be read. If it’s a binary DXF or a DWG file, save it as an ASCII DXF first.'))
  const lines = []
  const words = []
  const unread = new Set()
  let points = 0
  const hidden = new Set(Object.values(dxf.tables?.layer?.layers || {}).filter((l) => l.visible === false || l.frozen).map((l) => l.name))

  const add = (pts, place) => {
    const run = pts.map(place).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
    points += run.length
    if (run.length && points <= MAX_POINTS) lines.push(run)
  }
  let things = 0
  const walk = (entities, place, turn, scale, depth) => {
    for (const e of entities || []) {
      if (++things > MAX_THINGS) return
      if (e.visible === false || hidden.has(e.layer) || points > MAX_POINTS) continue
      // (Drawn from below: x runs the other way.)
      const at = e.extrusionDirectionZ === -1 || e.extrusionDirection?.z === -1 ? chain(place, ([x, y]) => [-x, y]) : place
      const v = e.vertices || []
      if (e.type === 'LINE') add(v.map((p) => [p.x, p.y]), place)
      else if (e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') add(poly(v, e.shape), at)
      else if (e.type === 'CIRCLE') add(arc(e.center.x, e.center.y, e.radius, 0, Math.PI * 2), at)
      else if (e.type === 'ARC') add(arc(e.center.x, e.center.y, e.radius, e.startAngle, e.endAngle), at)
      else if (e.type === 'ELLIPSE') {
        const { x, y } = e.majorAxisEndPoint
        const k = e.axisRatio
        add(arc(0, 0, 1, e.startAngle || 0, e.endAngle || Math.PI * 2).map(([a, b]) => [e.center.x + a * x - b * y * k, e.center.y + a * y + b * x * k]), place)
      } else if (e.type === 'SPLINE') add(spline(e), place)
      else if (e.type === 'SOLID' || e.type === '3DFACE') { const p = (e.points || v).map((q) => [q.x, q.y]); if (e.type === 'SOLID' && p.length === 4) p.push(p.splice(2, 1)[0]); if (p.length) add([...p, p[0]], at) } else if (e.type === 'POINT' && e.position) add([[e.position.x, e.position.y]], place)
      else if (e.type === 'TEXT' || e.type === 'MTEXT' || e.type === 'ATTRIB') {
        const p = (e.halign || e.valign ? e.endPoint : null) || e.startPoint || e.position
        const says = plain(e.text)
        if (p && says) words.push({ at: at([p.x, p.y]), height: (e.textHeight || e.height || 1) * scale, turn: turn + (e.rotation || 0) * RAD, text: says, middle: Boolean(e.halign === 1 || e.halign === 4 || [2, 5, 8].includes(e.attachmentPoint)), top: e.type === 'MTEXT' && (e.attachmentPoint || 1) <= 3 })
      } else if (e.type === 'INSERT' || e.type === 'DIMENSION') {
        const block = dxf.blocks?.[e.name || e.block]
        if (!block || depth > 12) continue
        const o = block.position || { x: 0, y: 0 }
        const p = e.type === 'INSERT' ? e.position : { x: o.x, y: o.y }
        const [sx, sy] = e.type === 'INSERT' ? [e.xScale || 1, e.yScale || 1] : [1, 1]
        const a = e.type === 'INSERT' ? (e.rotation || 0) * RAD : 0
        const [cos, sin] = [Math.cos(a), Math.sin(a)]
        for (let row = 0; row < Math.min(e.rowCount || 1, 200); row++) {
          for (let col = 0; col < Math.min(e.columnCount || 1, 200); col++) {
            const inner = ([x, y]) => {
              const X = (x - o.x) * sx + col * (e.columnSpacing || 0)
              const Y = (y - o.y) * sy + row * (e.rowSpacing || 0)
              return [p.x + X * cos - Y * sin, p.y + X * sin + Y * cos]
            }
            walk(block.entities, chain(at, inner), turn + a, scale * Math.abs(sy), depth + 1)
          }
        }
      } else if (e.type !== 'ATTDEF' && e.type !== 'VIEWPORT') unread.add(e.type)
    }
  }
  walk(dxf.entities.filter((e) => !e.inPaperSpace), same, 0, 1, 0)
  if (!lines.length && !words.length) throw new Error($t('This drawing contains nothing to display.'))
  const bounds = [Infinity, Infinity, -Infinity, -Infinity]
  const grow = ([x, y]) => { bounds[0] = Math.min(bounds[0], x); bounds[1] = Math.min(bounds[1], y); bounds[2] = Math.max(bounds[2], x); bounds[3] = Math.max(bounds[3], y) }
  for (const l of lines) for (const p of l) grow(p)
  for (const w of words) grow(w.at)
  return { lines, words, bounds, unit: UNITS[dxf.header?.$INSUNITS] || '', left: [...unread], cut: points > MAX_POINTS }
}
