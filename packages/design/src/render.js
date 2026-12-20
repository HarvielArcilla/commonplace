// Drawing a design as SVG markup: the canvas, and each frame exported on
// its own. commonBoard's renderer draws the shapes a design shares with a
// board (lines, drawing); this one draws frames, images, components and
// their copies, and the styled shapes and words of a design.

import { shapeSvg as boardShapeSvg, wrap, textBox, DEFS } from '@commonplace/whiteboard/render'
import { extent } from '@commonplace/whiteboard/model'
import { FONTS, childrenOf, paintOrder } from './model.js'

const INK = '#1f2430'
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const family = (s) => FONTS[s.font] || FONTS.serif

// Words in a shape: wrapped to its box, in its face, weight and alignment.
function words (s, measure) {
  if (!s.text) return ''
  const size = s.size || 18
  const box = textBox(s)
  const pad = box.pad
  const align = s.align || (s.type === 'text' ? 'left' : 'center')
  const lines = wrap(s.text, Math.max(10, box.w - pad * 2), size, (t, sz) => measure(t, sz, s.font, s.weight))
  const lh = size * 1.3
  const total = lines.length * lh
  const top = s.type === 'text' ? box.y + pad : box.y + Math.max(pad, (box.h - total) / 2)
  const x = align === 'center' ? box.x + box.w / 2 : align === 'right' ? box.x + box.w - pad : box.x + pad
  const anchor = align === 'center' ? ' text-anchor="middle"' : align === 'right' ? ' text-anchor="end"' : ''
  const color = s.type === 'text' ? s.color : s.ink || INK
  const tspans = lines.map((l, i) => `<tspan x="${x}" y="${top + size + i * lh - size * 0.2}">${esc(l) || ' '}</tspan>`).join('')
  return `<text font-family="${esc(family(s))}" font-size="${size}"${s.weight ? ` font-weight="${s.weight}"` : ''} fill="${esc(color || INK)}"${anchor} xml:space="preserve">${tspans}</text>`
}

const faded = (s, svg) => (s.opacity != null && s.opacity < 1 ? `<g opacity="${s.opacity}">${svg}</g>` : svg)

// One shape. `exporting` leaves out what's only there to work with (a
// frame's name, a component's outline).
export function shapeSvg (s, { measure, editing = false, shapeOf = null, childrenOf: kids = null, exporting = false } = {}) {
  const { x, y, w, h } = s
  const text = editing ? '' : words(s, measure)
  const line = s.stroke && s.stroke !== 'none' ? ` stroke="${esc(s.stroke)}" stroke-width="${s.strokeWidth ?? 2}" stroke-linejoin="round"` : ''
  switch (s.type) {
    case 'frame':
      return `${exporting ? '' : `<text x="${x}" y="${y - 10}" font-family="${esc(FONTS.serif)}" font-size="${Math.max(14, Math.min(28, w / 40))}" fill="#6b6f7a">${esc(s.name || 'Frame')}</text>`}<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${esc(s.color || '#ffffff')}"${exporting ? '' : ' stroke="#d6d4cf" stroke-width="1"'}/>`
    case 'component':
      return exporting ? '' : `<text x="${x}" y="${y - 10}" font-family="${esc(FONTS.serif)}" font-size="16" fill="#7a4fb0">◆ ${esc(s.name || 'Component')}</text><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#7a4fb0" stroke-width="1.5" stroke-dasharray="6 4"/>`
    case 'instance': {
      // A copy: the component's shapes, moved and scaled into this box.
      const def = shapeOf?.(s.ref)
      if (!def) return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#f3e9fb" stroke="#7a4fb0" stroke-dasharray="4 4"/>`
      const inner = (kids?.(def.id) || []).map((c) => shapeSvg(c, { measure, shapeOf, childrenOf: kids, exporting: true })).join('')
      return faded(s, `<g transform="translate(${x} ${y}) scale(${w / (def.w || 1)} ${h / (def.h || 1)}) translate(${-def.x} ${-def.y})">${inner}</g>`)
    }
    case 'image':
      if (!s.src) return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#eceae4" stroke="#c9c6be" stroke-dasharray="6 4"/>`
      return faded(s, `<image href="${esc(s.src)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="${s.fit === 'contain' ? 'xMidYMid meet' : 'xMidYMid slice'}"${s.radius ? ` clip-path="inset(0 round ${s.radius}px)"` : ''}/>`)
    case 'rect':
      return faded(s, `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${s.radius ?? 0}" fill="${esc(s.color)}"${line}/>${text}`)
    case 'ellipse':
      return faded(s, `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${Math.abs(w / 2)}" ry="${Math.abs(h / 2)}" fill="${esc(s.color)}"${line}/>${text}`)
    case 'text':
      return faded(s, text)
    default:
      return faded(s, boardShapeSvg(s, { measure, editing, shapeOf }))
  }
}

// Shapes on a frame are cut to it: each frame has a clip path, and what's
// on it refers to that.
export function clipOf (s, shapeOf) {
  const f = s.parent && shapeOf(s.parent)
  return f?.type === 'frame' ? `url(#clip-${esc(f.id)})` : null
}

export function frameClips (shapes) {
  return shapes.filter((s) => s.type === 'frame').map((f) => `<clipPath id="clip-${esc(f.id)}"><rect x="${f.x}" y="${f.y}" width="${f.w}" height="${f.h}"/></clipPath>`).join('')
}

// The whole canvas as an SVG document (for a preview of an old version).
export function designSvg (shapes, { measure, padding = 40, background = '#f3f2ee' } = {}) {
  const box = extent(shapes) || { x: 0, y: 0, w: 400, h: 300 }
  const x = box.x - padding
  const y = box.y - padding - 30
  const w = Math.ceil(box.w + padding * 2)
  const h = Math.ceil(box.h + padding * 2 + 30)
  const byId = new Map(shapes.map((s) => [s.id, s]))
  const shapeOf = (id) => byId.get(id) || null
  const kids = (id) => childrenOf(shapes, id)
  const body = paintOrder(shapes).map((s) => {
    const clip = clipOf(s, shapeOf)
    return `<g${clip ? ` clip-path="${clip}"` : ''}>${shapeSvg(s, { measure, shapeOf, childrenOf: kids })}</g>`
  }).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}">${DEFS}<defs>${frameClips(shapes)}</defs><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${background}"/>${body}</svg>`
}

// One frame as a standalone SVG: the frame and what's on it, at the
// frame's own size.
export function frameSvg (shapes, frameId, { measure }) {
  const byId = new Map(shapes.map((s) => [s.id, s]))
  const f = byId.get(frameId)
  if (f?.type !== 'frame') return null
  const shapeOf = (id) => byId.get(id) || null
  const kids = (id) => childrenOf(shapes, id)
  const mine = new Set(kids(frameId).map((c) => c.id))
  const body = [f, ...paintOrder(shapes).filter((s) => mine.has(s.id))].map((s) => shapeSvg(s, { measure, shapeOf, childrenOf: kids, exporting: true })).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(f.w)}" height="${Math.round(f.h)}" viewBox="${f.x} ${f.y} ${f.w} ${f.h}">${DEFS}<clipPath id="cp-frame"><rect x="${f.x}" y="${f.y}" width="${f.w}" height="${f.h}"/></clipPath><g clip-path="url(#cp-frame)">${body}</g></svg>`
}
