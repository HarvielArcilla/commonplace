// Drawing a design as SVG markup: the canvas, and each frame exported on
// its own. commonBoard's renderer draws the shapes a design shares with a
// board (lines, drawing); this one draws frames, images, components and
// their copies, and the styled shapes and words of a design.

import { $t } from '@commonplace/words'
import { shapeSvg as boardShapeSvg, turned, wrap, textBox, DEFS } from '@commonplace/whiteboard/render'
import { bounds, extent } from '@commonplace/whiteboard/model'
import { stackOf } from '@commonplace/type'
import { FACE, FILLED, childrenOf, paintOrder } from './model.js'
import { nodesD, onCanvas, polygonPoints } from './path.js'

const INK = '#1f2430'
const LABEL = '"Source Serif 4", Georgia, serif'
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const family = (s) => stackOf(s.font || FACE)
const num = (x, or, lo = -Infinity, hi = Infinity) => Math.max(lo, Math.min(hi, Number.isFinite(x) ? x : or))
// (Ids in what's exported belong to it alone.)
const own = (s, what) => `${what}-${esc(s.id)}`

// Words in a shape: wrapped to its box, in its face, weight and alignment.
function words (s, measure) {
  if (!s.text) return ''
  const size = s.size || 18
  const box = textBox(s)
  const pad = box.pad
  const align = s.align || (s.type === 'text' ? 'left' : 'center')
  const track = num(s.track, 0, -0.2, 2) * size
  const said = s.caps ? s.text.toLocaleUpperCase() : s.text
  const lines = wrap(said, Math.max(10, box.w - pad * 2), size, (t, sz) => measure(t, sz, s.font, `${s.italic ? 'italic ' : ''}${s.weight || ''}`) + track * t.length)
  // (Written letter by letter, each line starts where the whole one will.)
  const starts = Number.isFinite(s.written) && align !== 'left' ? lines.map((l) => { const w = measure(l, size, s.font, `${s.italic ? 'italic ' : ''}${s.weight || ''}`) + track * l.length; return align === 'center' ? box.x + (box.w - w) / 2 : box.x + box.w - pad - w }) : null
  if (Number.isFinite(s.written)) { let left = s.written; lines.forEach((l, i) => { lines[i] = l.slice(0, Math.max(0, left)); left -= l.length + 1 }) } // (as far as they're written)
  const lh = size * num(s.leading, 1.3, 0.5, 4)
  const total = lines.length * lh
  const top = s.type === 'text' ? box.y + pad : box.y + Math.max(pad, (box.h - total) / 2)
  const x = align === 'center' ? box.x + box.w / 2 : align === 'right' ? box.x + box.w - pad : box.x + pad
  const anchor = starts ? '' : align === 'center' ? ' text-anchor="middle"' : align === 'right' ? ' text-anchor="end"' : ''
  const color = s.type === 'text' ? s.color : s.ink || INK
  // (The first line sits as it would at the usual spacing.)
  const base = top + size * 0.8 + (lh - size * 1.3) / 2
  const tspans = lines.map((l, i) => `<tspan x="${starts ? starts[i] : x}" y="${base + i * lh}">${esc(l) || ' '}</tspan>`).join('')
  return `<text font-family="${esc(family(s))}" font-size="${size}"${s.weight ? ` font-weight="${s.weight}"` : ''}${s.italic ? ' font-style="italic"' : ''}${s.under ? ' text-decoration="underline"' : ''}${track ? ` letter-spacing="${track}"` : ''} fill="${esc(color || INK)}"${anchor} xml:space="preserve">${tspans}</text>`
}

// All that a shape's drawing covers: its box, its line, its shadow, and words
// that run past the foot of their box.
export function drawnBox (s, measure) {
  const b = bounds(s)
  const pad = (s.strokeWidth || 3) + num(s.shadow, 0, 0, 200) * 1.5 + num(s.blur, 0, 0, 200) * 3 + Math.max(Math.abs(s.shadowX || 0), Math.abs(s.shadowY || 0)) + 4
  let { h } = b
  if (s.text) { const size = s.size || 18; const box = textBox(s); h = Math.max(h, wrap(s.text, Math.max(10, box.w - box.pad * 2), size, (t, sz) => measure(t, sz, s.font, `${s.weight || ''}`) + num(s.track, 0, -0.2, 2) * size * t.length).length * size * num(s.leading, 1.3, 0.5, 4) + box.pad * 2 + size) }
  return { x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: h + pad * 2 }
}

// A story's lines, where story.js put them.
function storyLines ({ laid }) {
  if (!laid) return ''
  const r = (n) => Math.round(n * 100) / 100
  const attrs = new Map(Object.entries(laid.styles).map(([k, st]) => [k, `font-family="${esc(family(st))}" fill="${esc(st.color || INK)}"${st.track ? ` letter-spacing="${st.track * st.size}"` : ''}`]))
  return laid.lines.map((l) => {
    const st = laid.styles[l.style]
    const how = `${attrs.get(l.style)} font-size="${r(l.size || st.size)}"`
    const run = ([t, b, i]) => { const [w, it] = [b ? Math.max(700, st.weight) : st.weight, i !== st.italic]; return b || i ? `<tspan font-weight="${w}"${it !== st.italic ? ` font-style="${it ? 'italic' : 'normal'}"` : ''}>${esc(t)}</tspan>` : esc(t) }
    const at = (x) => `<text x="${r(x)}" y="${r(l.y)}" ${how} font-weight="${st.weight}"${st.italic ? ' font-style="italic"' : ''}`
    return `${l.mark ? `${at(l.markX)}>${esc(l.mark)}</text>` : ''}${at(l.x)}${l.gap ? ` word-spacing="${r(l.gap)}"` : ''} xml:space="preserve">${l.runs.map(run).join('')}</text>${l.row ? `${at(l.end)} text-anchor="end">${esc(l.row)}</text>` : ''}`
  }).join('')
}

// A fill: one color, or one into another.
function fillOf (s) {
  if (s.color === 'none') return { fill: 'none', defs: '' }
  if (!s.color2 || !['line', 'round'].includes(s.fillStyle)) return { fill: esc(s.color), defs: '' }
  const id = own(s, 'fill')
  const stops = `<stop offset="0" stop-color="${esc(s.color)}"/><stop offset="1" stop-color="${esc(s.color2)}"/>`
  return {
    fill: `url(#${id})`,
    defs: s.fillStyle === 'round'
      ? `<radialGradient id="${id}">${stops}</radialGradient>`
      : `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0" gradientTransform="rotate(${num(s.fillTurn, 90)} 0.5 0.5)">${stops}</linearGradient>`
  }
}

const DASHES = { dash: [4, 3], dot: [0.01, 2] }
function lineOf (s, usual = 2) {
  if (!s.stroke || s.stroke === 'none') return ''
  const w = num(s.strokeWidth, usual, 0)
  if (Number.isFinite(s.drawn) && s.drawn < 1) return s.drawn <= 0 ? '' : ` stroke="${esc(s.stroke)}" stroke-width="${w}" stroke-linejoin="round" pathLength="1" stroke-dasharray="${num(s.drawn, 1, 0, 1)} 1"`
  const dash = DASHES[s.dash]
  return ` stroke="${esc(s.stroke)}" stroke-width="${w}" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash.map((n) => n * w).join(' ')}" stroke-linecap="${s.dash === 'dot' ? 'round' : 'butt'}"` : ''}`
}

// Shadow, blur and how much it shows, around what's drawn.
function dressed (s, svg) {
  if (!svg) return svg
  const [shadow, blur] = [num(s.shadow, 0, 0, 200), num(s.blur, 0, 0, 200)]
  const has = shadow > 0 || s.shadowX || s.shadowY
  let out = svg
  if (has || blur) {
    const id = own(s, 'dress')
    const color = s.shadowColor || '#000000'
    const reach = shadow * 1.5 + blur * 3 + Math.max(Math.abs(s.shadowX || 0), Math.abs(s.shadowY || 0)) + 4
    const steps = `${blur ? `<feGaussianBlur in="SourceGraphic" stdDeviation="${blur}" result="soft"/>` : ''}${has ? `<feDropShadow in="${blur ? 'soft' : 'SourceGraphic'}" dx="${num(s.shadowX, 0)}" dy="${num(s.shadowY, 0)}" stdDeviation="${shadow / 2}" flood-color="${esc(color)}" flood-opacity="${num(s.shadowStrength, 0.3, 0, 1)}"/>` : ''}`
    out = `<defs><filter id="${id}" filterUnits="userSpaceOnUse" x="${s.x - reach}" y="${s.y - reach}" width="${s.w + reach * 2}" height="${s.h + reach * 2}" color-interpolation-filters="sRGB">${steps}</filter></defs><g filter="url(#${id})">${svg}</g>`
  }
  return s.opacity != null && s.opacity < 1 ? `<g opacity="${s.opacity}">${out}</g>` : out
}

// Just its outline: what's filled, and what a mask cuts to.
export function outlineSvg (s, attrs = '') {
  const { x, y, w, h } = s
  if (s.type === 'ellipse') return `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${Math.abs(w / 2)}" ry="${Math.abs(h / 2)}"${attrs}/>`
  if (s.type === 'polygon') return `<path d="M${polygonPoints(s).map((p) => p.map((n) => Math.round(n * 100) / 100).join(' ')).join('L')}Z"${attrs}/>`
  if (s.type === 'path') return `<path d="${nodesD(onCanvas(s), s.open)}" fill-rule="evenodd"${attrs}/>`
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${s.radius ?? 0}"${attrs}/>`
}

// The mask of the group a shape is in, if it's cut to one.
const maskOf = (s, shapes) => (s.group && !s.mask && shapes.find((m) => m.mask && m.group === s.group)) || null

// One shape. exporting leaves out what's only there to work with (a frame's
// name, a component's outline). masks: the shapes there are, to find what a
// grouped one is cut to.
export function shapeSvg (s, how = {}) {
  if (s.moved) {
    const { m, show } = s.moved
    if (show <= 0) return ''
    return `<g transform="matrix(${m.map((n) => Math.round(n * 1e4) / 1e4).join(' ')})"${show < 1 ? ` opacity="${Math.round(show * 1e3) / 1e3}"` : ''}>${shapeSvg({ ...s, moved: null }, how)}</g>`
  }
  if (s.mask) return how.exporting ? '' : `<g opacity="0.0">${turned(s, outlineSvg(s))}</g>`
  const svg = turned(s, plain(s, how))
  const mask = how.masks && maskOf(s, how.masks)
  return mask ? `<g clip-path="url(#${own(mask, 'mask')})">${svg}</g>` : svg
}

function plain (s, how) {
  const { measure, editing = false, shapeOf = null, childrenOf: kids = null, exporting = false } = how
  const { x, y, w, h } = s
  const text = editing ? '' : words(s, measure)
  if (FILLED.has(s.type)) {
    const { fill, defs } = fillOf(s)
    return dressed(s, `${defs ? `<defs>${defs}</defs>` : ''}${outlineSvg(s, ` fill="${s.type === 'path' && s.open && !s.color ? 'none' : fill}"${lineOf(s)}${s.type === 'path' && s.open ? ' stroke-linecap="round"' : ''}`)}${text}`)
  }
  switch (s.type) {
    case 'frame': {
      const { fill, defs } = fillOf({ ...s, color: s.color || '#ffffff' })
      // (A page with a bleed is painted out to it.)
      const out = exporting ? how.bleed || 0 : 0
      const name = exporting ? '' : `<text x="${x}" y="${y - 10}" font-family="${esc(LABEL)}" font-size="${Math.max(14, Math.min(28, w / 40))}" fill="#6b6f7a">${esc(s.name || $t('Frame'))}</text>`
      const under = s.under ? `<g clip-path="url(#clip-${esc(s.id)})">${s.under.map((c) => shapeSvg(c, { ...how, exporting: true, masks: s.under })).join('')}</g>` : ''
      return `${name}${defs ? `<defs>${defs}</defs>` : ''}<rect x="${x - out}" y="${y - out}" width="${w + out * 2}" height="${h + out * 2}" rx="${s.radius || 0}" fill="${fill}"${lineOf(s) || (exporting ? '' : ' stroke="#d6d4cf" stroke-width="1"')}/>${under}`
    }
    case 'story':
      return dressed(s, storyLines(s) || (exporting ? '' : `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="transparent"/>`))
    case 'component':
      return exporting ? '' : `<text x="${x}" y="${y - 10}" font-family="${esc(LABEL)}" font-size="16" fill="#7a4fb0">◆ ${esc(s.name || $t('Component'))}</text><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#7a4fb0" stroke-width="1.5" stroke-dasharray="6 4"/>`
    case 'instance': {
      // A copy: the component's shapes, moved and scaled into this box, the
      // words that are its own in place of theirs.
      const def = shapeOf?.(s.ref)
      if (!def) return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#f3e9fb" stroke="#7a4fb0" stroke-dasharray="4 4"/>`
      const inner = (kids?.(def.id) || []).map((c) => shapeSvg(s[`say.${c.id}`] != null ? { ...c, text: s[`say.${c.id}`] } : c, { ...how, exporting: true })).join('')
      return dressed(s, `<g transform="translate(${x} ${y}) scale(${w / (def.w || 1)} ${h / (def.h || 1)}) translate(${-def.x} ${-def.y})">${inner}</g>`)
    }
    case 'image':
      if (!/^data:image\//.test(s.src || '')) return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#eceae4" stroke="#c9c6be" stroke-dasharray="6 4"/>`
      return dressed(s, `<image href="${esc(s.src)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="${s.fit === 'contain' ? 'xMidYMid meet' : 'xMidYMid slice'}"${s.radius ? ` clip-path="inset(0 round ${s.radius}px)"` : ''}/>`)
    case 'text':
      return dressed(s, text)
    case 'line':
      return dressed({ ...s, x: Math.min(s.x, s.x + w), y: Math.min(s.y, s.y + h), w: Math.abs(w), h: Math.abs(h) }, `<line x1="${x}" y1="${y}" x2="${x + w}" y2="${y + h}"${lineOf({ ...s, stroke: s.color }, 3)}${s.dash === 'dot' ? '' : ' stroke-linecap="round"'}/>`)
    default:
      return dressed(s, boardShapeSvg(s, { measure, editing, shapeOf }))
  }
}

export const blendOf = (s) => (s.blend && s.blend !== 'normal' && /^[a-z-]+$/.test(s.blend) ? s.blend : '')

// Shapes on a frame are cut to it: each frame has a clip path, and what's
// on it refers to that.
export function clipOf (s, shapeOf) {
  const f = s.parent && shapeOf(s.parent)
  return f?.type === 'frame' ? `url(#clip-${esc(f.id)})` : null
}

// (A page's things may reach over its fold, and out to the bleed.)
const clipRect = (f) => { const b = f.spread || f; return `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="${f.spread ? 0 : f.radius || 0}"/>` }

// What shapes are cut to: their frames, and the masks of their groups.
export function frameClips (shapes) {
  return shapes.map((f) => (f.type === 'frame'
    ? `<clipPath id="clip-${esc(f.id)}">${clipRect(f)}</clipPath>`
    : f.mask && (FILLED.has(f.type) || f.type === 'image') ? `<clipPath id="${own(f, 'mask')}">${outlineSvg(f, ` clip-rule="evenodd"${f.turn ? ` transform="rotate(${f.turn} ${f.x + f.w / 2} ${f.y + f.h / 2})"` : ''}`)}</clipPath>` : '')).join('')
}
const styled = (s) => (blendOf(s) ? ` style="mix-blend-mode:${blendOf(s)}"` : '')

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
    return `<g${clip ? ` clip-path="${clip}"` : ''}${styled(s)}>${shapeSvg(s, { measure, shapeOf, childrenOf: kids, masks: shapes })}</g>`
  }).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}">${DEFS}<defs>${frameClips(shapes)}</defs><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${background}"/>${body}</svg>`
}

// One frame as a standalone SVG: the frame and what's on it, at the
// frame's own size. bleed: how much past a page's edge to draw too.
export function frameSvg (shapes, frameId, { measure, bleed = 0, attrs = '' }) {
  const byId = new Map(shapes.map((s) => [s.id, s]))
  const f = byId.get(frameId)
  if (f?.type !== 'frame') return null
  const shapeOf = (id) => byId.get(id) || null
  const kids = (id) => childrenOf(shapes, id)
  // (What's on the page beside it can reach onto this one.)
  const mine = new Set([f.id, ...(f.mate && byId.has(f.mate) ? [f.mate] : [])].flatMap((id) => [id, ...kids(id).map((c) => c.id)]))
  const list = paintOrder(shapes).filter((s) => mine.has(s.id))
  const how = { measure, shapeOf, childrenOf: kids, exporting: true, masks: shapes, bleed }
  const body = list.map((s) => { const svg = shapeSvg(s, how); return blendOf(s) ? `<g${styled(s)}>${svg}</g>` : svg }).join('')
  const box = { x: f.x - bleed, y: f.y - bleed, w: f.w + bleed * 2, h: f.h + bleed * 2 }
  const clips = [...list, ...list.flatMap((s) => s.under || [])].filter((s) => s.mask || s.spread)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(box.w)}" height="${Math.round(box.h)}" viewBox="${box.x} ${box.y} ${box.w} ${box.h}"${attrs}>${DEFS}<defs>${frameClips(clips)}<clipPath id="cp-${esc(f.id)}"><rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="${bleed ? 0 : f.radius || 0}"/></clipPath></defs><g clip-path="url(#cp-${esc(f.id)})">${body}</g></svg>`
}

// Some of a frame's shapes by themselves, as large a part of the canvas as
// box says: for putting a moving frame together from its pieces.
export function piecesSvg (shapes, list, box, { measure, css = '', width, height }) {
  const byId = new Map(shapes.map((s) => [s.id, s]))
  const shapeOf = (id) => byId.get(id) || null
  const how = { measure, shapeOf, childrenOf: (id) => childrenOf(shapes, id), exporting: true, masks: shapes }
  const body = list.map((s) => { const svg = shapeSvg(s, how); return blendOf(s) && list.length > 1 ? `<g${styled(s)}>${svg}</g>` : svg }).join('')
  const masks = list.filter((s) => s.group).flatMap((s) => shapes.filter((m) => m.mask && m.group === s.group))
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${box.x} ${box.y} ${box.w} ${box.h}" preserveAspectRatio="none">${css ? `<style>${css}</style>` : ''}${DEFS}<defs>${frameClips([...new Set(masks)])}</defs>${body}</svg>`
}
