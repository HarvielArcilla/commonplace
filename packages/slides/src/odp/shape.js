// The outlines of shapes in OpenDocument files, in a box 1000 wide and
// high: SVG's paths, lists of points, and "custom shapes", which are little
// programs (numbers to begin with, formulas, and a path made of them).

import { attr, kids, kid } from '@commonplace/formats/odf'
import { PATHS } from '../pptx/look.js'

const round = (v) => Math.round(v * 10) / 10
const NAMES = {
  'isosceles-triangle': 'triangle', 'right-triangle': 'rtTriangle', diamond: 'diamond', parallelogram: 'parallelogram', trapezoid: 'trapezoid', 'pentagon-right': 'homePlate', chevron: 'chevron', 'right-arrow': 'rightArrow', 'left-arrow': 'leftArrow', 'up-arrow': 'upArrow', 'down-arrow': 'downArrow', 'left-right-arrow': 'leftRightArrow', star5: 'star5', cross: 'plus', hexagon: 'hexagon', octagon: 'octagon', pentagon: 'pentagon'
}
export const TYPES = { ...Object.fromEntries(Object.entries(NAMES).map(([a, b]) => [b, a])), rect: 'rectangle', round: 'round-rectangle', ellipse: 'ellipse' }

// { shape } for the plain ones, { shape, path } for others.
export function outline (node, size) {
  switch (node.name) {
    case 'draw:rect': return { shape: attr(node, 'draw:corner-radius') && parseFloat(attr(node, 'draw:corner-radius')) ? 'round' : 'rect' }
    case 'draw:ellipse': case 'draw:circle': return { shape: 'ellipse' }
    case 'draw:line': case 'draw:measure': return { shape: 'line', path: PATHS.line }
    case 'draw:connector': return drawn(attr(node, 'svg:d'), attr(node, 'svg:viewBox')) || { shape: 'line', path: PATHS.line }
    case 'draw:path': return drawn(attr(node, 'svg:d'), attr(node, 'svg:viewBox')) || { shape: 'rect' }
    case 'draw:polyline': case 'draw:polygon': {
      const points = (attr(node, 'draw:points') || '').trim().split(/\s+/)
      return drawn(points.length > 1 ? `M${points.join('L').replace(/,/g, ' ')}${node.name === 'draw:polygon' ? 'Z' : ''}` : '', attr(node, 'svg:viewBox')) || { shape: 'rect' }
    }
    case 'draw:regular-polygon': return { shape: { 3: 'triangle', 4: 'diamond', 5: 'pentagon', 6: 'hexagon', 8: 'octagon' }[attr(node, 'draw:corners')] || 'ellipse', path: PATHS[{ 3: 'triangle', 4: 'diamond', 5: 'pentagon', 6: 'hexagon', 8: 'octagon' }[attr(node, 'draw:corners')]] }
  }
  const g = kid(node, 'draw:enhanced-geometry')
  const type = String(attr(g, 'draw:type') || 'rectangle')
  if (/^(rectangle|ooxml-rect|mso-spt(1|202|75))$/.test(type)) return { shape: 'rect' }
  if (/^(ellipse|ooxml-ellipse|mso-spt3)$/.test(type)) return { shape: 'ellipse' }
  if (/^(round-rectangle|ooxml-roundRect|mso-spt2)$/.test(type)) return { shape: 'round' }
  if (PATHS[NAMES[type]]) return { shape: NAMES[type], path: PATHS[NAMES[type]] }
  const path = custom(g, size)
  return path ? { shape: 'drawn', path } : { shape: 'rect' }
}

function drawn (d, viewBox) {
  const box = (viewBox || '').trim().split(/[\s,]+/).map(Number)
  const [x0, y0, w, h] = box.length === 4 && box.every(Number.isFinite) ? box : [0, 0, 1000, 1000]
  const sx = 1000 / (w || 1)
  const sy = 1000 / (h || 1)
  let out = ''
  let first = true
  for (const [, c, args] of String(d || '').matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)) {
    const n = (args.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []).map(Number)
    const C = c.toUpperCase()
    const rel = c !== C && !first
    const X = (v) => round((rel ? v : v - x0) * sx)
    const Y = (v) => round((rel ? v : v - y0) * sy)
    const at = first && C === 'M' && c === 'm' && n.length > 2 ? [`M${X(n[0])} ${Y(n[1])}l`, n.slice(2).map((v, i) => round(v * (i % 2 ? sy : sx))).join(' ')].join('') : null
    out += at ?? (first ? C : c) + (C === 'Z' ? '' : C === 'H' ? n.map(X).join(' ') : C === 'V' ? n.map(Y).join(' ') : C === 'A' ? n.map((v, i) => [round(v * sx), round(v * sy), v, v, v, X(v), Y(v)][i % 7]).join(' ') : n.map((v, i) => (i % 2 ? Y(v) : X(v))).join(' '))
    first = false
  }
  return out && !/NaN|Infinity/.test(out) ? { shape: 'drawn', path: out } : null
}

// A custom shape's program, worked out.
function custom (g, size) {
  const program = attr(g, 'draw:enhanced-path')
  if (!program) return null
  try {
    const box = (attr(g, 'svg:viewBox') || '0 0 21600 21600').trim().split(/[\s,]+/).map(Number)
    let [left, top, w, h] = box
    if (!w || !h) [left, top, w, h] = [0, 0, Math.round(size.w * 26.458), Math.round(size.h * 26.458)] // (its size itself, in hundredths of a mm)
    const given = (attr(g, 'draw:modifiers') || '').trim().split(/[\s,]+/).map(Number)
    const formulas = new Map(kids(g, 'draw:equation').map((e) => [attr(e, 'draw:name'), attr(e, 'draw:formula')]))
    const known = new Map()
    const words = { left, top, right: left + w, bottom: top + h, width: w, height: h, logwidth: w, logheight: h, pi: Math.PI, xstretch: 0, ystretch: 0, hasstroke: 1, hasfill: 1 }
    const value = (name, depth) => {
      if (known.has(name)) return known.get(name)
      if (depth > 60 || !formulas.has(name)) throw new Error('unknown')
      const v = work(formulas.get(name), (t) => (t[0] === '$' ? given[Number(t.slice(1))] || 0 : t[0] === '?' ? value(t.slice(1), depth + 1) : words[t]))
      known.set(name, v)
      return v
    }
    const X = (v) => round((v - left) / w * 1000)
    const Y = (v) => round((v - top) / h * 1000)
    let out = ''
    let at = [0, 0]
    const go = (x, y) => { at = [x, y]; return `${X(x)} ${Y(y)}` }
    // Part of an ellipse, from one angle (degrees) to another.
    const arc = (cx, cy, rx, ry, a, b, join) => {
      const p = (t) => [cx + rx * Math.cos(t * Math.PI / 180), cy + ry * Math.sin(t * Math.PI / 180)]
      let s = `${join}${go(...p(a))}`
      const n = Math.max(1, Math.ceil(Math.abs(b - a) / 170))
      for (let i = 1; i <= n; i++) s += `A${round(Math.abs(rx) / w * 1000)} ${round(Math.abs(ry) / h * 1000)} 0 0 ${b > a ? 1 : 0} ${go(...p(a + (b - a) * i / n))}`
      return s
    }
    for (const [, c, args] of program.matchAll(/([A-Z])([^A-Z]*)/g)) {
      const n = (args.match(/\?[\w-]+|\$\d+|-?[\d.]+(?:e-?\d+)?|[a-z]+/g) || []).map((t) => (/^[-\d.]/.test(t) ? Number(t) : t[0] === '$' ? given[Number(t.slice(1))] || 0 : t[0] === '?' ? value(t.slice(1), 0) : words[t]))
      const by = (k, fn) => { for (let i = 0; i + k <= n.length; i += k) out += fn(n.slice(i, i + k), i) }
      if (c === 'M') by(2, (p, i) => `${i ? 'L' : 'M'}${go(...p)}`)
      else if (c === 'L') by(2, (p) => `L${go(...p)}`)
      else if (c === 'C') by(6, (p) => `C${X(p[0])} ${Y(p[1])} ${X(p[2])} ${Y(p[3])} ${go(p[4], p[5])}`)
      else if (c === 'Q') by(4, (p) => `Q${X(p[0])} ${Y(p[1])} ${go(p[2], p[3])}`)
      else if (c === 'Z') out += 'Z'
      else if (c === 'X' || c === 'Y') by(2, (p, i) => { const across = (c === 'X') === ((i / 2) % 2 === 0); const [x, y] = at; const k = 0.5523; const m = across ? [x + (p[0] - x) * k, y, p[0], p[1] - (p[1] - y) * k] : [x, y + (p[1] - y) * k, p[0] - (p[0] - x) * k, p[1]]; return `C${X(m[0])} ${Y(m[1])} ${X(m[2])} ${Y(m[3])} ${go(...p)}` })
      else if (c === 'U' || c === 'T') by(6, (p) => arc(p[0], p[1], p[2], p[3], p[4], p[5], c === 'U' ? 'M' : 'L'))
      else if (c === 'G') by(4, (p) => { const [rx, ry, a, s] = p; const cx = at[0] - rx * Math.cos(a * Math.PI / 180); const cy = at[1] - ry * Math.sin(a * Math.PI / 180); return arc(cx, cy, rx, ry, a, a + s, 'L') })
      else if ('ABWV'.includes(c)) {
        by(8, (p) => {
          const [x1, y1, x2, y2, x3, y3, x4, y4] = p
          const [cx, cy, rx, ry] = [(x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2 || 1, Math.abs(y2 - y1) / 2 || 1]
          const angle = (x, y) => Math.atan2((y - cy) / ry, (x - cx) / rx) * 180 / Math.PI
          const a = angle(x3, y3)
          let b = angle(x4, y4)
          const clockwise = c === 'W' || c === 'V'
          if (clockwise) while (b <= a) b += 360; else while (b >= a) b -= 360
          return arc(cx, cy, rx, ry, a, b, c === 'A' || c === 'W' ? 'L' : 'M')
        })
      }
    }
    return out && out[0] === 'M' && !/NaN|Infinity|undefined/.test(out) ? out : null
  } catch { return null }
}

// Sums as these files write them: "if(?f2 ,?f3 ,min(width,$0))*3/4".
function work (text, word) {
  const tokens = String(text).match(/\?[\w-]+|\$\d+|[a-z]+\d?|\d*\.?\d+(?:e-?\d+)?|[-+*/(),]/gi) || []
  let i = 0
  const FN = { abs: Math.abs, sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, atan: Math.atan, atan2: Math.atan2, min: Math.min, max: Math.max, if: (a, b, c) => (a > 0 ? b : c) }
  const sum = () => { let v = product(); while (tokens[i] === '+' || tokens[i] === '-') v = tokens[i++] === '+' ? v + product() : v - product(); return v }
  const product = () => { let v = one(); while (tokens[i] === '*' || tokens[i] === '/') v = tokens[i++] === '*' ? v * one() : v / one(); return v }
  const one = () => {
    const t = tokens[i++]
    if (t === '-') return -one()
    if (t === '+') return one()
    if (t === '(') { const v = sum(); i++; return v }
    if (/^[\d.]/.test(t)) return Number(t)
    if (Object.hasOwn(FN, t) && tokens[i] === '(') { const args = []; do { i++; args.push(sum()) } while (tokens[i] === ','); i++; return FN[t](...args) }
    const v = word(t)
    if (typeof v !== 'number') throw new Error('unknown')
    return v
  }
  return sum()
}
