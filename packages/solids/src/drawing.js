// Drawings: a model seen flat, on paper, with its sizes. The kernel does the
// seeing (build.js's window side asks it for a view: what lines show, and
// what's behind); here is how it's set out, and written as SVG or DXF.
//
// On a drawing (model.js 'solid.marks'), in millimeters of paper from its top
// left corner:
//   { t: 'view', from, x, y, scale?, hidden?, bodies?, cut? }
//        x, y: where its middle is. cut: { on: a plane }, seen cut there
//   { t: 'size', view, how, of: [ref], x, y }
//        of: what's measured: edges of the model { n, b, at }, or one end of
//        one { ..., end: 0 | 1 }. x, y: where the number is, from the view's
//        middle
//   { t: 'words', x, y, text, size }
//   { t: 'parts', x, y }                      a list of what it's made of

import { $t } from '@commonplace/words'
import { at as along, points } from './curves.js'
import { add, cross, dot, less, size, times, unit } from './space.js'
import { shown, UNITS } from './sums.js'

export const PAPERS = { A4: [210, 297], A3: [297, 420], A2: [420, 594], A1: [594, 841], Letter: [215.9, 279.4], Tabloid: [279.4, 431.8] }
export const paperOf = (d) => { const [w, h] = PAPERS[d.paper] || PAPERS.A4; return d.wide === false ? [w, h] : [h, w] }
export const EDGE = 10
// Which way each is seen from: toward whoever's looking, and their right.
export const SEEN = {
  front: [$t('Front'), [0, -1, 0], [1, 0, 0]], top: [$t('Top'), [0, 0, 1], [1, 0, 0]], right: [$t('Right'), [1, 0, 0], [0, 1, 0]],
  left: [$t('Left'), [-1, 0, 0], [0, -1, 0]], back: [$t('view|Back'), [0, 1, 0], [-1, 0, 0]], under: [$t('Bottom'), [0, 0, -1], [1, 0, 0]],
  corner: [$t('Isometric'), unit([1, -1, 1]), unit([1, 1, 0])], corner2: [$t('Isometric, back'), unit([-1, -1, 1]), unit([1, -1, 0])]
}
export function sight (from) { const [, n, x] = SEEN[from] || SEEN.front; return { n, x, y: cross(n, x) } }
export const flatten = (s, p) => [dot(p, s.x), dot(p, s.y)]
export const SCALES = [[20, 1], [10, 1], [5, 1], [2, 1], [1, 1], [1, 2], [1, 5], [1, 10], [1, 20], [1, 50], [1, 100], [1, 200], [1, 500], [1, 1000]]
export const scaleName = (k) => { const s = SCALES.find(([a, b]) => Math.abs(a / b - k) < 1e-9); return s ? s.join(':') : k >= 1 ? `${shown(k, 2)}:1` : `1:${shown(1 / k, 2)}` }

// Front, top, right and a corner view, as big as fits: views for a new
// drawing of something this size. third: laid out as in North America (each
// view on the side it's seen from) or as nearly everywhere else (rolled over).
export function laidOut (box, d, third = true) {
  const [W, H] = paperOf(d)
  const [x, y, z] = [0, 1, 2].map((i) => Math.max(1e-6, box[i + 3] - box[i]))
  const [w, h] = [W - EDGE * 2, H - EDGE * 2 - 24]
  const [across, down] = [x + y, z + y]
  const room = 34
  const fits = SCALES.map(([a, b]) => a / b).find((k) => across * k + room * 3 <= w && down * k + room * 3 <= h) || Math.min((w - room * 3) / across, (h - room * 3) / down)
  const [gx, gy] = [(w - across * fits) / 3, (h - down * fits) / 3]
  const cx = EDGE + gx + x * fits / 2
  const rx = EDGE + gx * 2 + (x + y / 2) * fits
  const hi = EDGE + gy
  const topY = third ? hi + y * fits / 2 : hi + gy + (z + y / 2) * fits
  const frontY = third ? hi + gy + (y + z / 2) * fits : hi + z * fits / 2
  const corner = Math.min(1, Math.min((w - across * fits) / 3 * 2 + y * fits, y * fits + gy) / ((x + y + z) * 0.8 * fits)) * fits
  return {
    scale: fits,
    marks: [{ t: 'view', from: 'front', x: cx, y: frontY }, { t: 'view', from: 'top', x: cx, y: topY }, { t: 'view', from: third ? 'right' : 'left', x: rx, y: frontY }, { t: 'view', from: 'corner', x: rx, y: topY, scale: SCALES.map(([a, b]) => a / b).find((k) => k <= corner) || corner }].map((m) => ({ ...m, x: Math.round(m.x * 10) / 10, y: Math.round(m.y * 10) / 10 }))
  }
}

const n2 = (n) => Number(n.toFixed(3))
// A curve as part of an SVG path. put: [x, y] on the view to the paper
// (which turns it over: up is less on paper).
export function pathOf (c, put) {
  const p = (q) => put(q).map(n2).join(' ')
  if (c.k === 'line') return `M${p(c.a)}L${p(c.b)}`
  if (c.k === 'arc') {
    const r = n2(Math.hypot(...less([...put([c.c[0] + c.r, c.c[1]]), 0], [...put(c.c), 0])))
    const go = (t) => `A${r} ${r} 0 ${Math.abs(c.turn) * 0.5 > Math.PI - 1e-9 ? 1 : 0} ${c.turn > 0 ? 0 : 1} ${p(along(c, t))}`
    return Math.abs(c.turn) > 2 * Math.PI - 1e-6 ? `M${p(along(c, 0))}${go(0.5)}${go(1)}` : `M${p(along(c, 0))}A${r} ${r} 0 ${Math.abs(c.turn) > Math.PI ? 1 : 0} ${c.turn > 0 ? 0 : 1} ${p(along(c, 1))}`
  }
  const pts = c.k === 'pts' ? c.pts : points(c)
  return `M${pts.map(p).join('L')}`
}

// ---- sizes -----------------------------------------------------------------------

// The ways something on a view can be measured, best first. found: what each
// ref is now (an edge's facts from build.js, with `end` if it's one end).
export function measures (found) {
  const [a, b] = found
  if (!b) return a.end != null ? [] : a.kind === 'circle' ? (Math.abs(a.long - 2 * Math.PI * a.r) < 1e-6 ? ['wide', 'radius'] : ['radius', 'wide']) : a.kind === 'line' ? ['length', 'across', 'up'] : []
  if (a.end == null && b.end == null && a.kind === 'line' && b.kind === 'line') return Math.abs(dot(a.way, b.way)) > 0.99999 ? ['length'] : ['angle']
  return ['length', 'across', 'up']
}
const spot = (f) => (f.end != null ? f.ends[f.end] : f.kind === 'circle' ? f.o : f.ends[0])

// A size drawn: { lines: [[a, b]], arcs, arrows: [[tip, way]], text, at, turn, value }
// on the view, in millimeters of the model times k; at: where the number is.
export function sized (m, found, s, k, unitName, places = 2) {
  const mm = UNITS[unitName]
  const flat = (p) => times([...flatten(s, p), 0], k).slice(0, 2)
  const say = (n) => shown(n / mm, places)
  const at = [m.x, m.y]
  const [a, b] = found
  if (m.how === 'wide' || m.how === 'radius') {
    const c = flat(a.o)
    const r = a.r * k
    const away = unit([at[0] - c[0], at[1] - c[1], 0])
    const rim = [c[0] + away[0] * r, c[1] + away[1] * r]
    const out = Math.hypot(at[0] - c[0], at[1] - c[1]) > r
    const lines = [[m.how === 'wide' && !out ? [c[0] - away[0] * r, c[1] - away[1] * r] : out ? rim : c, out ? at : rim]]
    return { lines, arrows: [[rim, out ? times(away, -1) : away], ...(m.how === 'wide' && !out ? [[[c[0] - away[0] * r, c[1] - away[1] * r], times(away, -1)]] : [])], text: `${m.how === 'wide' ? '⌀' : 'R'}${say(a.r * (m.how === 'wide' ? 2 : 1))}`, at, turn: 0, value: a.r * (m.how === 'wide' ? 2 : 1) / mm }
  }
  if (m.how === 'angle') {
    const [p, q] = [a, b].map((e) => e.ends.map(flat))
    const [u, v] = [less([...p[1], 0], [...p[0], 0]), less([...q[1], 0], [...q[0], 0])]
    const x = u[0] * v[1] - u[1] * v[0]
    if (Math.abs(x) < 1e-9) return null
    const t = ((q[0][0] - p[0][0]) * v[1] - (q[0][1] - p[0][1]) * v[0]) / x
    const c = [p[0][0] + u[0] * t, p[0][1] + u[1] * t]
    const r = Math.hypot(at[0] - c[0], at[1] - c[1])
    const toward = Math.atan2(at[1] - c[1], at[0] - c[0])
    // (Of the four corners two lines make, the one the number's in.)
    const near = (w) => { const g = Math.atan2(w[1], w[0]); return [g, g + Math.PI] }
    const turn = (from, to) => { let d = to - from; d -= Math.floor(d / (2 * Math.PI)) * 2 * Math.PI; return d }
    let best = null
    for (const g of near(u)) for (const h of near(v)) for (const [f, e] of [[g, h], [h, g]]) { const d = turn(f, e); if (d < Math.PI && turn(f, toward) <= d && (!best || d < best.turn)) best = { from: f, turn: d } }
    if (!best) return null
    const tip = (g) => [c[0] + Math.cos(g) * r, c[1] + Math.sin(g) * r]
    return { lines: [], arcs: [{ k: 'arc', c, r, ...best }], arrows: [[tip(best.from), [Math.sin(best.from), -Math.cos(best.from), 0]], [tip(best.from + best.turn), [-Math.sin(best.from + best.turn), Math.cos(best.from + best.turn), 0]]], text: `${shown(best.turn * 180 / Math.PI, 1)}°`, at, turn: 0, value: best.turn * 180 / Math.PI }
  }
  let [p, q] = b ? [spot(a), spot(b)] : a.ends
  if (b && a.end == null && b.end == null && a.kind === 'line' && b.kind === 'line') q = add(b.ends[0], b.way, dot(less(p, b.ends[0]), b.way)) // (two lines side by side: straight across)
  const [f, g] = [flat(p), flat(q)]
  const d = m.how === 'across' ? [1, 0, 0] : m.how === 'up' ? [0, 1, 0] : unit([g[0] - f[0], g[1] - f[1], 0])
  const n = [-d[1], d[0]]
  const off = (z) => (at[0] - z[0]) * n[0] + (at[1] - z[1]) * n[1]
  const [f2, g2] = [f, g].map((z) => [z[0] + n[0] * off(z), z[1] + n[1] * off(z)])
  const long = Math.abs((g2[0] - f2[0]) * d[0] + (g2[1] - f2[1]) * d[1])
  // (Seen at a slant, it's still as long as it is.)
  const value = m.how === 'length' ? size(less(q, p)) : long / k
  const out = (z, z2) => { const w = unit([z2[0] - z[0], z2[1] - z[1], 0]); return Math.hypot(z2[0] - z[0], z2[1] - z[1]) < 0.5 ? null : [[z[0] + w[0], z[1] + w[1]], [z2[0] + w[0] * 1.6, z2[1] + w[1] * 1.6]] }
  const w = unit([g2[0] - f2[0], g2[1] - f2[1], 0])
  const tight = long < 9
  const lean = Math.atan2(w[1], w[0])
  return { lines: [out(f, f2), out(g, g2), tight ? [[f2[0] - w[0] * 5, f2[1] - w[1] * 5], [g2[0] + w[0] * 5, g2[1] + w[1] * 5]] : [f2, g2]].filter(Boolean), arrows: tight ? [[f2, w], [g2, times(w, -1)]] : [[f2, times(w, -1)], [g2, w]], text: say(value), at, turn: lean > Math.PI / 2 + 1e-6 || lean <= -Math.PI / 2 + 1e-6 ? lean + Math.PI : lean, value: value / mm }
}

// ---- on paper ----------------------------------------------------------------------

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const HATCH = '<pattern id="cut" width="2.2" height="2.2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0v2.2" stroke="#1d1d1b" stroke-width=".18"/></pattern>'

// One drawing as SVG. views: Map(mark id -> { lines, hidden, smooth, cut:
// [loops], middle }) from the kernel; find(ref): what it is now, or null.
export function sheetSvg (d, marks, { views, find, unit: u = 'mm', parts = [], title = '', by = '', date = '', picked = null } = {}) {
  const [W, H] = paperOf(d)
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}mm" height="${H}mm" font-family="Inter, sans-serif" fill="none" stroke="#1d1d1b" stroke-linecap="round" stroke-linejoin="round"><defs>${HATCH}</defs><rect width="${W}" height="${H}" fill="#fff" stroke="none"/>`]
  out.push(`<rect x="${EDGE}" y="${EDGE}" width="${W - EDGE * 2}" height="${H - EDGE * 2}" stroke-width=".5"/>`)
  for (const [id, m] of marks) {
    if (m.t === 'view') {
      const v = views.get(id)
      if (!v) continue
      const k = m.scale || d.scale || 1
      const put = ([x, y]) => [m.x + (x - v.middle[0]) * k, m.y - (y - v.middle[1]) * k]
      const path = (list) => list.map((c) => pathOf(c, put)).join('')
      out.push(`<g data-mark="${id}">`)
      const b = v.box && [...put([v.box[0], v.box[3]]), (v.box[2] - v.box[0]) * k, (v.box[3] - v.box[1]) * k]
      if (b) out.push(`<rect x="${n2(b[0] - 3)}" y="${n2(b[1] - 3)}" width="${n2(b[2] + 6)}" height="${n2(b[3] + 6)}" fill="#fff" fill-opacity="0" stroke="none"/>`)
      if (v.cut?.length) out.push(`<path d="${v.cut.map((l) => pathOf({ k: 'pts', pts: l }, put) + 'Z').join('')}" fill="url(#cut)" fill-rule="evenodd" stroke="none"/>`)
      if (v.smooth?.length) out.push(`<path d="${path(v.smooth)}" stroke-width=".13" stroke="#8b8a86"/>`)
      if (m.hidden !== false && !['corner', 'corner2'].includes(m.from) && !m.cut && v.hidden?.length) out.push(`<path d="${path(v.hidden)}" stroke-width=".18" stroke-dasharray="1.6 1"/>`)
      if (v.lines?.length) out.push(`<path d="${path(v.lines)}" stroke-width=".35"/>`)
      if (m.cut || (m.scale && Math.abs(m.scale - (d.scale || 1)) > 1e-9)) out.push(`<text x="${m.x}" y="${n2(b[1] + b[3] + 8)}" font-size="3" text-anchor="middle" fill="#1d1d1b" stroke="none">${esc([m.cut ? $t('Section') : '', m.scale ? scaleName(k) : ''].filter(Boolean).join(', '))}</text>`)
      out.push('</g>')
    } else if (m.t === 'size') {
      const v = marks.get(m.view)
      const seen = views.get(m.view)
      if (v?.t !== 'view' || !seen) continue
      const k = v.scale || d.scale || 1
      const found = m.of.map(find)
      const s = found.every(Boolean) && sized({ ...m, x: m.x + seen.middle[0] * k, y: m.y + seen.middle[1] * k }, found, sight(v.from), k, u, d.places ?? 2)
      const put = ([x, y]) => [v.x + x - seen.middle[0] * k, v.y - (y - seen.middle[1] * k)]
      if (!s) { const [x, y] = [v.x + m.x, v.y - m.y]; out.push(`<g data-mark="${id}"><text x="${n2(x)}" y="${n2(y)}" font-size="3" fill="#b3261e" stroke="none" text-anchor="middle">gone</text></g>`); continue }
      const on = picked === id ? ' stroke="#2f6b4f"' : ''
      const arrow = ([tip, w]) => { const n = [-w[1], w[0]]; const back = [tip[0] - w[0] * 2.4, tip[1] - w[1] * 2.4]; return `M${[tip, [back[0] + n[0] * 0.45, back[1] + n[1] * 0.45], [back[0] - n[0] * 0.45, back[1] - n[1] * 0.45]].map((p) => put(p).map(n2).join(' ')).join('L')}Z` }
      const [x, y] = put(s.at)
      const wide = s.text.length * 1.75 + 1.4
      const deg = n2(-s.turn * 180 / Math.PI)
      out.push(`<g data-mark="${id}"${on}><path d="${s.lines.map((l) => `M${l.map((p) => put(p).map(n2).join(' ')).join('L')}`).join('')}${(s.arcs || []).map((a) => pathOf(a, put)).join('')}" stroke-width=".18"/><path d="${s.arrows.map(arrow).join('')}" fill="${on ? '#2f6b4f' : '#1d1d1b'}" stroke="none"/><g transform="translate(${n2(x)} ${n2(y)}) rotate(${deg})"><rect x="${n2(-wide / 2)}" y="-2" width="${n2(wide)}" height="4" fill="#fff" stroke="none"/><text y="1.1" font-size="3" text-anchor="middle" fill="${on ? '#2f6b4f' : '#1d1d1b'}" stroke="none">${esc(s.text)}</text></g></g>`)
    } else if (m.t === 'words') {
      const size = Number(m.size) || 3.5
      out.push(`<g data-mark="${id}"><text x="${n2(m.x)}" y="${n2(m.y)}" font-size="${size}" fill="${picked === id ? '#2f6b4f' : '#1d1d1b'}" stroke="none">${String(m.text).split('\n').map((l, i) => `<tspan x="${n2(m.x)}" dy="${i ? size * 1.4 : 0}">${esc(l) || '&#160;'}</tspan>`).join('')}</text></g>`)
    } else if (m.t === 'parts') {
      const cols = [0, 9, 57, 87, 100]
      const row = (r, i) => `<path d="M${m.x} ${n2(m.y + i * 6 + 6)}h${cols.at(-1)}" stroke-width=".18"/>${r.map((t, c) => `<text x="${n2(m.x + cols[c] + 1.5)}" y="${n2(m.y + i * 6 + 4.2)}" font-size="2.9" fill="#1d1d1b" stroke="none"${i ? '' : ' font-weight="600"'}>${esc(t)}</text>`).join('')}`
      out.push(`<g data-mark="${id}"><rect x="${m.x}" y="${m.y}" width="${cols.at(-1)}" height="${(parts.length + 1) * 6}" fill="#fff" stroke-width=".35"/>${[['', $t('Part'), $t('Material'), $t('Count')], ...parts.map((p, i) => [i + 1, p.name.slice(0, 30), (p.material || '').slice(0, 18), p.count])].map(row).join('')}</g>`)
    }
  }
  // What it is, in the corner.
  const [bw, bh] = [120, 18]
  const [bx, by0] = [W - EDGE - bw, H - EDGE - bh]
  const cell = (x, y, w, h, name, text, size = 3.4) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff" stroke-width=".25"/><text x="${x + 1.6}" y="${y + 3}" font-size="2" fill="#6b6a66" stroke="none">${name}</text><text x="${x + 1.6}" y="${n2(y + h - 2)}" font-size="${size}" fill="#1d1d1b" stroke="none">${esc(text)}</text>`
  out.push('<g data-mark="title">', cell(bx, by0, 72, 10, $t('Title'), (d.title || title).slice(0, 34), 4.4), cell(bx + 72, by0, 24, 10, $t('drawing|Scale'), scaleName(d.scale || 1)), cell(bx + 96, by0, 24, 10, $t('Dimensions in'), u), cell(bx, by0 + 10, 48, 8, $t('Drawn by'), (d.by || by).slice(0, 26), 2.9), cell(bx + 48, by0 + 10, 24, 8, $t('Date'), date, 2.9), cell(bx + 72, by0 + 10, 48, 8, $t('Note'), (d.note || '').slice(0, 28), 2.9), '</g></svg>')
  return out.join('')
}

// ---- DXF --------------------------------------------------------------------------------

// Curves as an AutoCAD drawing: what laser cutters and other CAD programs
// take. layers: { name: [curves] }, in millimeters, y up.
export function dxf (layers) {
  const out = [0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC', 0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, Object.keys(layers).length]
  Object.keys(layers).forEach((n, i) => out.push(0, 'LAYER', 2, n, 70, 0, 62, [7, 8, 1, 3, 5][i % 5], 6, 'CONTINUOUS'))
  out.push(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES')
  const f = (n) => Number(n.toFixed(6))
  const deg = (r) => f(((r * 180 / Math.PI) % 360 + 360) % 360)
  for (const [layer, curves] of Object.entries(layers)) {
    for (const c of curves) {
      if (c.k === 'line') out.push(0, 'LINE', 8, layer, 10, f(c.a[0]), 20, f(c.a[1]), 30, 0, 11, f(c.b[0]), 21, f(c.b[1]), 31, 0)
      else if (c.k === 'arc' && Math.abs(c.turn) > 2 * Math.PI - 1e-6) out.push(0, 'CIRCLE', 8, layer, 10, f(c.c[0]), 20, f(c.c[1]), 30, 0, 40, f(c.r))
      else if (c.k === 'arc') { const [a, b] = c.turn > 0 ? [c.from, c.from + c.turn] : [c.from + c.turn, c.from]; out.push(0, 'ARC', 8, layer, 10, f(c.c[0]), 20, f(c.c[1]), 30, 0, 40, f(c.r), 50, deg(a), 51, deg(b)) } else {
        out.push(0, 'POLYLINE', 8, layer, 66, 1, 10, 0, 20, 0, 30, 0, 70, 0)
        for (const p of c.k === 'pts' ? c.pts : points(c, 0.01)) out.push(0, 'VERTEX', 8, layer, 10, f(p[0]), 20, f(p[1]), 30, 0)
        out.push(0, 'SEQEND', 8, layer)
      }
    }
  }
  out.push(0, 'ENDSEC', 0, 'EOF')
  return out.join('\r\n') + '\r\n'
}
// A whole drawing's views, where they are on the paper.
export function sheetDxf (d, marks, views) {
  const H = paperOf(d)[1]
  const layers = { Visible: [], Hidden: [] }
  for (const [id, m] of marks) {
    const v = m.t === 'view' && views.get(id)
    if (!v) continue
    const k = m.scale || d.scale || 1
    const put = ([x, y]) => [m.x + (x - v.middle[0]) * k, H - m.y + (y - v.middle[1]) * k]
    const move = (c) => (c.k === 'line' ? { ...c, a: put(c.a), b: put(c.b) } : c.k === 'arc' ? { ...c, c: put(c.c), r: c.r * k } : { k: 'pts', pts: (c.pts || points(c)).map(put) })
    layers.Visible.push(...(v.lines || []).map(move))
    if (m.hidden !== false && !m.cut && !m.from.startsWith('corner')) layers.Hidden.push(...(v.hidden || []).map(move))
  }
  return dxf(layers)
}
