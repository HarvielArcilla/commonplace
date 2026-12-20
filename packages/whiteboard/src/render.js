// Drawing shapes as SVG markup. The board view and the SVG/PNG export use
// the same code, so an export looks like the board. Text is wrapped here
// (with a measure function from the caller), so the result is plain SVG
// that any program can open.

import { bounds, extent, BOXES } from './model.js'
import { connectorPoints, midpoint, ICONS } from './diagram.js'
import { FONTS, childrenOf as kids, paintOrder } from './design.js'

export const FONT = '"Iowan Old Style", Charter, "Sitka Text", Cambria, Georgia, serif'
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Breaks text into lines no wider than `width` (measure(text, size) -> px).
export function wrap (text, width, size, measure) {
  const out = []
  for (const para of String(text || '').split('\n')) {
    let line = ''
    for (const word of para.split(/(\s+)/)) {
      const next = line + word
      if (!line.trim() || measure(next.trimEnd(), size) <= width) line = next
      else { out.push(line.trimEnd()); line = word.trimStart() }
      // A single word wider than the box: break it.
      while (line.length > 1 && measure(line.trimEnd(), size) > width) {
        let cut = line.length - 1
        while (cut > 1 && measure(line.slice(0, cut), size) > width) cut--
        out.push(line.slice(0, cut))
        line = line.slice(cut)
      }
    }
    out.push(line.trimEnd())
  }
  return out
}

// Where a shape's words go: inside most, narrower in a diamond or a
// slanted box, under an icon.
export function textBox (s) {
  const pad = s.type === 'text' ? 4 : 14
  if (s.type === 'diamond') return { x: s.x + s.w * 0.2, y: s.y + s.h * 0.2, w: s.w * 0.6, h: s.h * 0.6, pad: 2 }
  if (s.type === 'parallelogram' || s.type === 'hexagon') return { x: s.x + s.w * 0.14, y: s.y, w: s.w * 0.72, h: s.h, pad: 6 }
  if (s.type === 'cylinder') return { x: s.x, y: s.y + s.h * 0.18, w: s.w, h: s.h * 0.82, pad: 8 }
  if (s.type === 'document') return { x: s.x, y: s.y, w: s.w, h: s.h * 0.85, pad }
  if (s.type === 'icon') return { x: s.x - 20, y: s.y + s.h * 0.68, w: s.w + 40, h: s.h * 0.32 + 24, pad: 0 }
  if (s.type === 'card') return { x: s.x + 10, y: s.y, w: s.w - 10, h: s.h, pad: 12 }
  return { x: s.x, y: s.y, w: s.w, h: s.h, pad }
}

function textBlock (s, measure, { color = '#1f2430' } = {}) {
  if (!s.text) return ''
  const size = s.size || 18
  const box = textBox(s)
  const pad = box.pad
  const lines = wrap(s.text, Math.max(10, box.w - pad * 2), size, (t, sz) => measure(t, sz, s.font, s.weight))
  const lh = size * 1.3
  // (Text in a design can be set left, centred or right.)
  const align = s.align || (s.type !== 'text' && s.type !== 'card' ? 'center' : 'left')
  const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : null
  const total = lines.length * lh
  const top = s.type === 'icon' ? box.y : s.type !== 'text' ? box.y + Math.max(pad, (box.h - total) / 2) : box.y + pad
  const x = align === 'center' ? box.x + box.w / 2 : align === 'right' ? box.x + box.w - pad : box.x + pad
  // (A card's first line is the name, in bold.)
  const tspans = lines.map((l, i) => `<tspan x="${x}" y="${top + size + i * lh - size * 0.2}"${s.type === 'card' && i === 0 ? ' font-weight="600"' : s.type === 'card' ? ' fill-opacity="0.7"' : ''}>${esc(l) || ' '}</tspan>`).join('')
  return `<text font-family="${esc(FONTS[s.font] || FONT)}" font-size="${size}"${s.weight ? ` font-weight="${s.weight}"` : ''} fill="${esc(color)}"${anchor ? ` text-anchor="${anchor}"` : ''} xml:space="preserve">${tspans}</text>`
}

const arrowHead = (from, to, color) => {
  const a = Math.atan2(to.y - from.y, to.x - from.x)
  const l = 14
  const p = (da) => `${to.x - l * Math.cos(a + da)},${to.y - l * Math.sin(a + da)}`
  return `<path d="M${p(0.42)} L${to.x},${to.y} L${p(-0.42)} Z" fill="${esc(color)}" stroke="${esc(color)}" stroke-width="1.5" stroke-linejoin="round"/>`
}

function connectorSvg (s, shapeOf, measure, editing) {
  const pts = connectorPoints(s, shapeOf || (() => null))
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ')
  let out = `<path d="${d}" fill="none" stroke="${esc(s.color)}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`
  if (s.head !== 'none') out += arrowHead(pts[pts.length - 2], pts[pts.length - 1], s.color)
  if (s.tail === 'arrow') out += arrowHead(pts[1], pts[0], s.color)
  if (s.text && !editing) {
    const m = midpoint(pts)
    const size = s.size || 15
    const lines = String(s.text).split('\n').slice(0, 3)
    const w = Math.max(...lines.map((l) => measure ? measure(l, size) : l.length * size * 0.55)) + 12
    const h = lines.length * size * 1.25 + 6
    out += `<rect x="${m.x - w / 2}" y="${m.y - h / 2}" width="${w}" height="${h}" rx="4" fill="#fbfbf9" fill-opacity="0.95"/>`
    out += `<text font-family="${esc(FONT)}" font-size="${size}" fill="#1f2430" text-anchor="middle">${lines.map((l, i) => `<tspan x="${m.x}" y="${m.y - h / 2 + 3 + size * (i + 1) * 1.25 - size * 0.25}">${esc(l)}</tspan>`).join('')}</text>`
  }
  return out
}

export function shapeSvg (s, { measure, editing = false, shapeOf = null, childrenOf = null, exporting = false } = {}) {
  const ink = '#1f2430'
  const text = editing ? '' : textBlock(s, measure, { color: s.type === 'text' ? s.color : s.ink || ink })
  // Style set in a design (stroke, its width, corners, opacity).
  const strokeColor = s.stroke === 'none' ? 'none' : s.stroke || ink
  const strokeWidth = s.strokeWidth ?? 2
  const box = `fill="${esc(s.color)}" stroke="${esc(strokeColor)}" stroke-width="${strokeWidth}" stroke-linejoin="round"`
  const { x, y, w, h } = s
  const wrapOpacity = (svg) => (s.opacity != null && s.opacity < 1 ? `<g opacity="${s.opacity}">${svg}</g>` : svg)
  switch (s.type) {
    case 'frame':
      // (Its name, above it, is for working on it, not for its picture.)
      return `${exporting ? '' : `<text x="${x}" y="${y - 10}" font-family="${esc(FONT)}" font-size="${Math.max(14, Math.min(28, w / 40))}" fill="#6b6f7a">${esc(s.name || 'Frame')}</text>`}<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${esc(s.color || '#ffffff')}"${exporting ? '' : ' stroke="#d6d4cf" stroke-width="1"'}/>`
    case 'image':
      return wrapOpacity(s.src ? `<image href="${esc(s.src)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="${s.fit === 'contain' ? 'xMidYMid meet' : 'xMidYMid slice'}"${s.radius ? ` clip-path="inset(0 round ${s.radius}px)"` : ''}/>` : `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#eceae4" stroke="#c9c6be" stroke-dasharray="6 4"/>`)
    case 'component':
      return exporting ? '' : `<text x="${x}" y="${y - 10}" font-family="${esc(FONT)}" font-size="16" fill="#7a4fb0">◆ ${esc(s.name || 'Component')}</text><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#7a4fb0" stroke-width="1.5" stroke-dasharray="6 4"/>`
    case 'instance': {
      // A copy: the component's shapes, moved and scaled into this box.
      const def = shapeOf?.(s.ref)
      if (!def) return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#f3e9fb" stroke="#7a4fb0" stroke-dasharray="4 4"/>`
      const kx = w / (def.w || 1)
      const ky = h / (def.h || 1)
      const inner = (childrenOf?.(def.id) || []).map((c) => shapeSvg(c, { measure, shapeOf, childrenOf, exporting: true })).join('')
      return `<g transform="translate(${x} ${y}) scale(${kx} ${ky}) translate(${-def.x} ${-def.y})">${inner}</g>`
    }
    case 'connector':
      return connectorSvg(s, shapeOf, measure, editing)
    case 'diamond':
      return `<path d="M${x + w / 2} ${y}L${x + w} ${y + h / 2}L${x + w / 2} ${y + h}L${x} ${y + h / 2}Z" ${box}/>${text}`
    case 'parallelogram': {
      const k = Math.min(w * 0.18, h * 0.6)
      return `<path d="M${x + k} ${y}H${x + w}L${x + w - k} ${y + h}H${x}Z" ${box}/>${text}`
    }
    case 'hexagon': {
      const k = Math.min(w * 0.18, h * 0.5)
      return `<path d="M${x + k} ${y}H${x + w - k}L${x + w} ${y + h / 2}L${x + w - k} ${y + h}H${x + k}L${x} ${y + h / 2}Z" ${box}/>${text}`
    }
    case 'terminal':
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(h, w) / 2}" ${box}/>${text}`
    case 'document': {
      const wave = h * 0.12
      return `<path d="M${x} ${y}H${x + w}V${y + h - wave}C${x + w * 0.75} ${y + h - wave * 2.6} ${x + w * 0.25} ${y + h + wave * 0.6} ${x} ${y + h - wave}Z" ${box}/>${text}`
    }
    case 'cylinder': {
      const ry = Math.min(h * 0.12, 16)
      return `<path d="M${x} ${y + ry}V${y + h - ry}A${w / 2} ${ry} 0 0 0 ${x + w} ${y + h - ry}V${y + ry}" ${box}/><ellipse cx="${x + w / 2}" cy="${y + ry}" rx="${w / 2}" ry="${ry}" ${box}/>${text}`
    }
    case 'cloud':
      return `<path d="M${x + w * 0.25} ${y + h * 0.85}C${x - w * 0.02} ${y + h * 0.85} ${x - w * 0.02} ${y + h * 0.42} ${x + w * 0.2} ${y + h * 0.42}C${x + w * 0.2} ${y + h * 0.1} ${x + w * 0.5} ${y} ${x + w * 0.6} ${y + h * 0.22}C${x + w * 0.75} ${y + h * 0.08} ${x + w * 0.95} ${y + h * 0.25} ${x + w * 0.85} ${y + h * 0.45}C${x + w * 1.04} ${y + h * 0.5} ${x + w * 1.02} ${y + h * 0.85} ${x + w * 0.78} ${y + h * 0.85}Z" ${box}/>${text}`
    case 'card':
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" ${box}/><rect x="${x + 1}" y="${y + 1}" width="7" height="${h - 2}" rx="4" fill="#3b6fd8"/>${text}`
    case 'icon': {
      const size = Math.min(w, h * 0.66)
      const k = size / 24
      const ix = x + (w - size) / 2
      return `<rect x="${x}" y="${y}" width="${w}" height="${h * 0.66}" rx="12" fill="${esc(s.color)}" stroke="${ink}" stroke-opacity="0.25" stroke-width="1.5"/><g transform="translate(${ix + size * 0.2} ${y + size * 0.13}) scale(${k * 0.6})"><path d="${esc(ICONS[s.icon] || ICONS.gear)}" fill="none" stroke="${ink}" stroke-width="${1.6 / 0.6}" stroke-linecap="round" stroke-linejoin="round"/></g>${text}`
    }
    case 'sticky':
      return `<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" rx="4" fill="${esc(s.color)}" filter="url(#cp-sticky-shadow)"/>${text}`
    case 'rect':
      return wrapOpacity(`<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" rx="${s.radius ?? 10}" ${box}/>${text}`)
    case 'ellipse':
      return wrapOpacity(`<ellipse cx="${s.x + s.w / 2}" cy="${s.y + s.h / 2}" rx="${Math.abs(s.w / 2)}" ry="${Math.abs(s.h / 2)}" ${box}/>${text}`)
    case 'text':
      return wrapOpacity(text)
    case 'line':
    case 'arrow': {
      const x2 = s.x + s.w
      const y2 = s.y + s.h
      let head = ''
      if (s.type === 'arrow') {
        const a = Math.atan2(s.h, s.w)
        const l = 16
        const p = (da) => `${x2 - l * Math.cos(a + da)},${y2 - l * Math.sin(a + da)}`
        head = `<polyline points="${p(0.45)} ${x2},${y2} ${p(-0.45)}" fill="none" stroke="${esc(s.color)}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`
      }
      return `<line x1="${s.x}" y1="${s.y}" x2="${x2}" y2="${y2}" stroke="${esc(s.color)}" stroke-width="3" stroke-linecap="round"/>${head}`
    }
    case 'pen': {
      const pts = s.points || []
      if (pts.length < 2) return ''
      let d = `M${s.x + pts[0]} ${s.y + pts[1]}`
      for (let i = 2; i < pts.length; i += 2) d += `L${s.x + pts[i]} ${s.y + pts[i + 1]}`
      return `<path d="${d}" fill="none" stroke="${esc(s.color)}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`
    }
    default:
      return ''
  }
}

export const DEFS = '<defs><filter id="cp-sticky-shadow" x="-10%" y="-10%" width="130%" height="140%"><feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#000" flood-opacity="0.16"/></filter></defs>'

// The whole board as a standalone SVG document, cropped to its shapes.
export function boardSvg (shapes, { measure, padding = 40, background = '#fbfbf9' } = {}) {
  const box = extent(shapes) || { x: 0, y: 0, w: 400, h: 300 }
  const x = box.x - padding
  const y = box.y - padding
  const w = Math.ceil(box.w + padding * 2)
  const h = Math.ceil(box.h + padding * 2)
  const byId = new Map(shapes.map((s) => [s.id, s]))
  const shapeOf = (id) => byId.get(id) || null
  const childrenOf = (id) => kids(shapes, id)
  const body = paintOrder(shapes).map((s) => `<g${clipFor(s, shapeOf)}>${shapeSvg(s, { measure, shapeOf, childrenOf })}</g>`).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}">${DEFS}<defs>${frameClips(shapes)}</defs><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${background}"/>${body}</svg>`
}

// Shapes on a frame are cut to it: each frame has a clip path (frameClips),
// and what's on it refers to that.
export function clipFor (s, shapeOf) {
  const f = s.parent && shapeOf(s.parent)
  return f?.type === 'frame' ? ` clip-path="url(#clip-${esc(f.id)})"` : ''
}

export function frameClips (shapes) {
  return shapes.filter((s) => s.type === 'frame').map((f) => `<clipPath id="clip-${esc(f.id)}"><rect x="${f.x}" y="${f.y}" width="${f.w}" height="${f.h}"/></clipPath>`).join('')
}

// One frame of a design as a standalone SVG: the frame and what's on it, at
// the frame's own size.
export function frameSvg (shapes, frameId, { measure }) {
  const byId = new Map(shapes.map((s) => [s.id, s]))
  const f = byId.get(frameId)
  if (!f) return null
  const shapeOf = (id) => byId.get(id) || null
  const childrenOf = (id) => kids(shapes, id)
  const mine = new Set(kids(shapes, frameId).map((c) => c.id))
  const inside = paintOrder(shapes).filter((s) => mine.has(s.id))
  const body = [f, ...inside].map((s) => shapeSvg(s, { measure, shapeOf, childrenOf, exporting: true })).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(f.w)}" height="${Math.round(f.h)}" viewBox="${f.x} ${f.y} ${f.w} ${f.h}">${DEFS}<clipPath id="cp-frame"><rect x="${f.x}" y="${f.y}" width="${f.w}" height="${f.h}"/></clipPath><g clip-path="url(#cp-frame)">${body}</g></svg>`
}

// Whether a point (board units) is on a shape, for clicking.
export function hits (s, px, py, slop = 6, shapeOf = null) {
  if (s.type === 'connector') {
    const p = connectorPoints(s, shapeOf || (() => null))
    for (let i = 1; i < p.length; i++) if (nearSegment(px, py, p[i - 1].x, p[i - 1].y, p[i].x, p[i].y) <= slop + 3) return true
    return false
  }
  if (BOXES.has(s.type)) {
    if (s.type === 'ellipse') {
      const rx = s.w / 2; const ry = s.h / 2
      const dx = (px - (s.x + rx)) / (rx + slop); const dy = (py - (s.y + ry)) / (ry + slop)
      return dx * dx + dy * dy <= 1
    }
    return px >= s.x - slop && px <= s.x + s.w + slop && py >= s.y - slop && py <= s.y + s.h + slop
  }
  if (s.type === 'line' || s.type === 'arrow') return nearSegment(px, py, s.x, s.y, s.x + s.w, s.y + s.h) <= slop + 2
  if (s.type === 'pen') {
    const p = s.points || []
    for (let i = 2; i < p.length; i += 2) if (nearSegment(px, py, s.x + p[i - 2], s.y + p[i - 1], s.x + p[i], s.y + p[i + 1]) <= slop + 2) return true
    return false
  }
  const b = bounds(s)
  return px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h
}

function nearSegment (px, py, x1, y1, x2, y2) {
  const dx = x2 - x1; const dy = y2 - y1
  const len = dx * dx + dy * dy
  const t = len ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len)) : 0
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
}
