// Drawing a design as SVG markup: the canvas, and each frame exported on
// its own. commonBoard's renderer draws the shapes a design shares with a
// board (lines, drawing); this one draws frames, images, components and
// their copies, and the styled shapes and words of a design.

import { $t } from '@commonplace/words'
import { shapeSvg as boardShapeSvg, turned, wrap, textBox, DEFS } from '@commonplace/whiteboard/render'
import { bounds, extent } from '@commonplace/whiteboard/model'
import { stackOf } from '@commonplace/type'
import { CONTAINERS, FACE, FILLED, childrenOf, paintOrder } from './model.js'
import { headsOf, ribbonD, tracesOf } from './lines.js'
import { nodesD, onCanvas, outlineOf, partsOf, polygonPoints } from './path.js'

const INK = '#1f2430'
const LABEL = '"Source Serif 4", Georgia, serif'
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const family = (s) => stackOf(s.font || FACE)
const num = (x, or, lo = -Infinity, hi = Infinity) => Math.max(lo, Math.min(hi, Number.isFinite(x) ? x : or))
// (Ids in what's exported belong to it alone.)
const own = (s, what) => `${what}-${esc(s.id)}`

// How words that come in piece by piece look on the way: how far one is (0..1)
// to where it is, how much of it shows, and how large and turned.
export const LETTERS = [['rise', $t('Rise')], ['fall', $t('Fall')], ['fade', $t('Fade')], ['grow', $t('Scale up')], ['turn', $t('Rotate')], ['slide', $t('Slide')]]
export const LETTERS_BY = [['letter', $t('Letters')], ['word', $t('Words')], ['line', $t('Lines')]]
const COMING = {
  rise: (u, size) => ({ y: (1 - u) * size, show: u }),
  fall: (u, size) => ({ y: (u - 1) * size, show: u }),
  fade: (u) => ({ show: u }),
  grow: (u) => ({ k: 0.2 + 0.8 * u, show: Math.min(1, u * 2) }),
  turn: (u, size) => ({ y: (1 - u) * size * 0.6, turn: (1 - u) * 60, show: u }),
  slide: (u, size) => ({ x: (1 - u) * size * 1.6, show: u })
}
// Each piece as words of its own, where it is by now. lines: [{ text, x, y }].
function pieces (s, lines, size, wide, attrs) {
  const cut = { line: (t) => [t], word: (t) => t.match(/\s*\S+/g) || [], letter: (t) => [...new Intl.Segmenter().segment(t)].map((x) => x.segment) }[s.lettersBy] || ((t) => [...new Intl.Segmenter().segment(t)].map((x) => x.segment))
  const list = lines.flatMap(({ text, x, y }) => { let at = 0; return cut(text).map((part) => { const p = { part, x: x + wide(text.slice(0, at)), y }; at += part.length; return p }) }).filter((p) => p.part.trim())
  const each = Math.max(1 / Math.max(1, list.length), 0.35) // (how much of the whole time one takes)
  const how = COMING[s.letters] || COMING.rise
  return list.map((p, i) => {
    const u = Math.max(0, Math.min(1, (s.arrived - (list.length > 1 ? i / (list.length - 1) : 0) * (1 - each)) / each))
    if (u <= 0) return ''
    const { x = 0, y = 0, k = 1, turn = 0, show = 1 } = how(1 - (1 - u) ** 3, size)
    const [cx, cy] = [p.x + wide(p.part) / 2, p.y - size * 0.35]
    const r = (n) => Math.round(n * 100) / 100
    return `<text ${attrs} x="${r(p.x)}" y="${r(p.y)}"${x || y || k !== 1 || turn ? ` transform="translate(${r(x + cx)} ${r(y + cy)}) rotate(${r(turn)}) scale(${r(k)}) translate(${r(-cx)} ${r(-cy)})"` : ''}${show < 1 ? ` opacity="${r(show)}"` : ''} xml:space="preserve">${esc(p.part)}</text>`
  }).join('')
}

// The lines a shape's words are in, and where the first one stands.
export function linesOf (s, measure) {
  const size = s.size || 18
  const box = textBox(s)
  const { pad } = box
  const align = s.align || (s.type === 'text' ? 'left' : 'center')
  const track = num(s.track, 0, -0.2, 2) * size
  const wide = (t, sz = size) => measure(t, sz, s.font, `${s.italic ? 'italic ' : ''}${s.weight || ''}`) + track * t.length
  const lines = wrap(s.caps ? s.text.toLocaleUpperCase() : s.text, Math.max(10, box.w - pad * 2), size, wide)
  const lh = size * num(s.leading, 1.3, 0.5, 4)
  const top = s.type === 'text' ? box.y + pad : box.y + Math.max(pad, (box.h - lines.length * lh) / 2)
  // (The first line sits as it would at the usual spacing.)
  return { size, box, pad, align, track, wide, lines, lh, base: top + size * 0.8 + (lh - size * 1.3) / 2 }
}

// Words in a shape: wrapped to its box, in its face, weight and alignment.
function words (s, measure) {
  if (!s.text) return ''
  const { size, box, pad, align, track, wide, lines, lh, base } = linesOf(s, measure)
  // (Written letter by letter, each line starts where the whole one will.)
  const startOf = (l) => (align === 'center' ? box.x + (box.w - wide(l)) / 2 : align === 'right' ? box.x + box.w - pad - wide(l) : box.x + pad)
  const starts = Number.isFinite(s.written) && align !== 'left' ? lines.map(startOf) : null
  if (Number.isFinite(s.written)) { let left = s.written; lines.forEach((l, i) => { lines[i] = l.slice(0, Math.max(0, left)); left -= l.length + 1 }) } // (as far as they're written)
  const x = align === 'center' ? box.x + box.w / 2 : align === 'right' ? box.x + box.w - pad : box.x + pad
  const anchor = starts ? '' : align === 'center' ? ' text-anchor="middle"' : align === 'right' ? ' text-anchor="end"' : ''
  const color = s.type === 'text' ? s.color : s.ink || INK
  const attrs = `font-family="${esc(family(s))}" font-size="${size}"${s.weight ? ` font-weight="${s.weight}"` : ''}${s.italic ? ' font-style="italic"' : ''}${s.under ? ' text-decoration="underline"' : ''}${track ? ` letter-spacing="${track}"` : ''} fill="${esc(color || INK)}"`
  if (s.arrived < 1) return pieces(s, lines.map((text, i) => ({ text, x: startOf(text), y: base + i * lh })), size, wide, attrs)
  const tspans = lines.map((l, i) => `<tspan x="${starts ? starts[i] : x}" y="${base + i * lh}">${esc(l) || ' '}</tspan>`).join('')
  return `<text ${attrs}${anchor} xml:space="preserve">${tspans}</text>`
}

// All that a shape's drawing covers: its box, its line, its shadow, and words
// that run past the foot of their box.
export function drawnBox (s, measure) {
  const b = bounds(s)
  const pad = (s.strokeWidth || 3) + num(s.shadow, 0, 0, 200) * 1.5 + num(s.blur, 0, 0, 200) * 3 + Math.max(Math.abs(s.shadowX || 0), Math.abs(s.shadowY || 0)) + 4 + (s.room || 0) + (s.headStart || s.headEnd ? (s.strokeWidth || 3) * 2.5 : 0) + (s.along ? (s.size || 18) * (1.3 + Math.abs(s.alongUp ?? 0.25)) : 0)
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

// A gradient's colors: [[where (0..1), color], ...], in order. (Two, unless
// it has more: stops.)
export function stopsOf (s) {
  const list = Array.isArray(s.stops) ? s.stops.filter((x) => Array.isArray(x) && Number.isFinite(x[0]) && /^#[0-9a-f]{6}$/i.test(x[1])).slice(0, 12).map(([at, c]) => [num(at, 0, 0, 1), c]).sort((p, q) => p[0] - q[0]) : []
  return list.length > 1 ? list : [[0, s.color], [1, s.color2]]
}
// Repeating fills, drawn on a square of 10, in color2 over color.
export const PATTERNS = [['dots', $t('Dots')], ['lines', $t('Lines')], ['grid', $t('Grid')], ['checks', $t('Checks')], ['cross', $t('Crosses')], ['waves', $t('Waves')], ['zigzag', $t('Zigzag')], ['scales', $t('Scales')], ['triangles', $t('Triangles')]]
const TILES = {
  dots: (c) => `<circle cx="5" cy="5" r="2.2" fill="${c}"/>`,
  lines: (c) => `<rect width="10" height="3.4" fill="${c}"/>`,
  grid: (c) => `<path d="M0 .6H10M.6 0V10" stroke="${c}" stroke-width="1.2"/>`,
  checks: (c) => `<path d="M0 0h5v5H0zM5 5h5v5H5z" fill="${c}"/>`,
  cross: (c) => `<path d="M5 2.500V7.500M2.500 5H7.500" stroke="${c}" stroke-width="1.4" stroke-linecap="round"/>`,
  waves: (c) => `<path d="M-1 5C1 2 3.500 2 5 5S9 8 11 5" fill="none" stroke="${c}" stroke-width="1.4"/>`,
  zigzag: (c) => `<path d="M-1 6.500 2.500 3 7.500 8 11 4.500" fill="none" stroke="${c}" stroke-width="1.4"/>`,
  scales: (c) => `<path d="M0 0a5 5 0 0 0 10 0M-5 5a5 5 0 0 0 10 0a5 5 0 0 0 10 0" fill="none" stroke="${c}" stroke-width="1"/>`,
  triangles: (c) => `<path d="M0 10 5 0l5 10z" fill="${c}"/>`
}

// A fill: one color, one into others, or something over and over.
function fillOf (s) {
  if (s.color === 'none') return { fill: 'none', defs: '' }
  if (!s.color2 || !['line', 'round', 'pattern'].includes(s.fillStyle)) return { fill: esc(s.color), defs: '' }
  const id = own(s, 'fill')
  const fill = `url(#${id})`
  if (s.fillStyle === 'pattern') {
    const k = num(s.patternSize, 24, 2, 1000) / 10
    const tile = (TILES[s.pattern] || TILES.dots)(esc(s.color2))
    return { fill, defs: `<pattern id="${id}" patternUnits="userSpaceOnUse" width="10" height="10" patternTransform="translate(${s.x} ${s.y}) rotate(${num(s.fillTurn, 0)}) scale(${k})"><rect width="10.05" height="10.05" fill="${esc(s.color)}"/>${tile}</pattern>` }
  }
  const stops = stopsOf(s).map(([at, c]) => `<stop offset="${r4(at)}" stop-color="${esc(c)}"/>`).join('')
  return {
    fill,
    defs: s.fillStyle === 'round'
      ? `<radialGradient id="${id}">${stops}</radialGradient>`
      : `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0" gradientTransform="rotate(${num(s.fillTurn, 90)} 0.5 0.5)">${stops}</linearGradient>`
  }
}

const r4 = (n) => Math.round(n * 1e4) / 1e4
const DASHES = { dash: [4, 3], dot: [0.01, 2] }
const has = (s) => s.stroke && s.stroke !== 'none'
const dashOf = (s) => (s.dash === 'own' ? [num(s.dashOn, 4, 0.01, 200), num(s.dashOff, 3, 0.01, 200)] : DASHES[s.dash])
// How a line is drawn that's the same width all along.
function lineOf (s, usual = 2) {
  if (!has(s) || s.profile) return ''
  const w = num(s.strokeWidth, usual, 0)
  const [from, to] = [num(s.drawnFrom, 0, 0, 1), num(s.drawn, 1, 0, 1)]
  const corner = ['miter', 'bevel'].includes(s.corner) ? s.corner : 'round'
  const cap = (or) => { const c = ['butt', 'round', 'square'].includes(s.cap) ? s.cap : or; return c && c !== 'butt' ? ` stroke-linecap="${c}"` : '' }
  const alike = ` stroke="${esc(s.stroke)}" stroke-width="${w}" stroke-linejoin="${corner}"${corner === 'miter' ? ' stroke-miterlimit="8"' : ''}`
  // (Not all of it is drawn: a dash as long as what is, the rest of the way empty.)
  if (from > 0 || to < 1) return to <= from ? '' : `${alike}${cap('')} pathLength="1" stroke-dasharray="${r4(to - from)} 1"${from ? ` stroke-dashoffset="${r4(-from)}"` : ''}`
  const dash = dashOf(s)
  return `${alike}${dash ? ` stroke-dasharray="${dash.map((n) => n * w).join(' ')}"` : ''}${cap(s.dash === 'dot' ? 'round' : dash || (FILLED.has(s.type) && !s.open) ? '' : 'round')}`
}
// And what a line has besides: one that's wider here than there, its ends.
function lineMore (s, usual = 2) {
  if (!has(s)) return ''
  const w = num(s.strokeWidth, usual, 0)
  const color = esc(s.stroke)
  const [from, to] = [num(s.drawnFrom, 0, 0, 1), num(s.drawn, 1, 0, 1)]
  const ribbon = s.profile ? `<path d="${ribbonD(s, w, from, to)}" fill="${color}"/>` : ''
  const heads = to < 1 || from > 0 ? [] : headsOf(s, w)
  return ribbon + heads.map(({ d, open }) => (open ? `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>` : `<path d="${d}" fill="${color}"/>`)).join('')
}

// Words along an outline: along (what they say), alongAt (how far round they
// begin, 0..1), alongUp (how far off the line, in letters' heights).
function alongLine (s) {
  if (!s.along) return ''
  const t = tracesOf(s)[0]
  if (!t) return ''
  const id = own(s, 'way')
  const points = t.closed ? [...t.points, t.points[0]] : t.points
  const nodes = outlineOf(s)
  const d = nodes ? nodesD(partsOf(nodes)[0], Boolean(s.open)) : `M${points.map((p) => p.map(r4).join(' ')).join('L')}`
  const size = s.size || 18
  const track = num(s.track, 0, -0.2, 2) * size
  // (Round a shape that's closed, twice: words can go on past where it began.)
  return `<defs><path id="${id}" d="${d}${t.closed ? d.replace(/^M/, 'L') : ''}"/></defs><text font-family="${esc(family(s))}" font-size="${size}"${s.weight ? ` font-weight="${s.weight}"` : ''}${s.italic ? ' font-style="italic"' : ''}${track ? ` letter-spacing="${track}"` : ''} fill="${esc(s.ink || INK)}" dy="${r4(-num(s.alongUp, 0.25, -3, 3) * size)}"><textPath href="#${id}" startOffset="${r4(num(s.alongAt, 0, 0, 1) * (t.closed ? 50 : 100))}%">${esc(s.caps ? s.along.toLocaleUpperCase() : s.along)}</textPath></text>`
}

// Shadow, blur and how much it shows, around what's drawn.
function dressed (s, svg) {
  if (!svg) return svg
  const [shadow, blur] = [num(s.shadow, 0, 0, 200), num(s.blur, 0, 0, 200)]
  const lit = shadow > 0 || s.shadowX || s.shadowY
  let out = svg
  if (lit || blur) {
    const id = own(s, 'dress')
    const color = s.shadowColor || '#000000'
    const reach = shadow * 1.5 + blur * 3 + Math.max(Math.abs(s.shadowX || 0), Math.abs(s.shadowY || 0)) + 4 + (s.strokeWidth || 3) * 3 + (s.along ? (s.size || 18) * 2 : 0)
    const steps = `${blur ? `<feGaussianBlur in="SourceGraphic" stdDeviation="${blur}" result="soft"/>` : ''}${lit ? `<feDropShadow in="${blur ? 'soft' : 'SourceGraphic'}" dx="${num(s.shadowX, 0)}" dy="${num(s.shadowY, 0)}" stdDeviation="${shadow / 2}" flood-color="${esc(color)}" flood-opacity="${num(s.shadowStrength, 0.3, 0, 1)}"/>` : ''}`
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

// Seen through another shape (matte: its id): only as much of it shows as
// there is of that one there (or, matteHow, as there isn't; or by how light
// that one is, or how dark). What's looked through isn't seen itself.
export const MATTES = [['shape', $t('Shape')], ['outside', $t('Shape, inverted')], ['light', $t('Brightness')], ['dark', $t('Brightness, inverted')]]
const BLACK = '<feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"/>'
const NEGATIVE = '<feColorMatrix values="-1 0 0 0 1  0 -1 0 0 1  0 0 -1 0 1  0 0 0 1 0"/>'
export function matteSvg (s, how) {
  const by = s.matte && s.matte !== s.id && how.shapeOf?.(s.matte)
  if (!by) return ''
  const seen = (x) => shapeSvg({ ...x, mattes: false, matte: null }, { ...how, exporting: true })
  const inner = [by, ...(CONTAINERS.has(by.type) ? how.childrenOf?.(by.id) || [] : [])].map(seen).join('')
  const id = own(s, 'matte')
  // (As far as anything shows: the frame they're on.)
  const f = s.parent && how.shapeOf(s.parent)
  const [a, b] = [bounds(s), bounds(by)]
  const [x0, y0, x1, y1] = f ? [f.x, f.y, f.x + f.w, f.y + f.h] : [Math.min(a.x, b.x) - 200, Math.min(a.y, b.y) - 200, Math.max(a.x + a.w, b.x + b.w) + 200, Math.max(a.y + a.h, b.y + b.h) + 200]
  const box = `x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}"`
  const turned = { outside: BLACK, dark: NEGATIVE }[s.matteHow]
  return `<mask id="${id}" maskUnits="userSpaceOnUse" ${box} style="mask-type:${s.matteHow && s.matteHow !== 'shape' ? 'luminance' : 'alpha'}">${turned
    ? `<filter id="${id}-f" filterUnits="userSpaceOnUse" ${box} color-interpolation-filters="sRGB">${turned}</filter><rect ${box} fill="#ffffff"/><g filter="url(#${id}-f)">${inner}</g>`
    : inner}</mask>`
}
export const matteUrl = (s) => `url(#${own(s, 'matte')})`

// The mask of the group a shape is in, if it's cut to one.
const maskOf = (s, shapes) => (s.group && !s.mask && shapes.find((m) => m.mask && m.group === s.group)) || null

// One shape. exporting leaves out what's only there to work with (a frame's
// name, a component's outline). masks: the shapes there are, to find what a
// grouped one is cut to.
// matte: false when whoever draws it looks after that itself.
export function shapeSvg (s, how = {}) {
  if (s.mattes) return how.exporting ? '' : `<g opacity="0">${shapeSvg({ ...s, mattes: false }, how)}</g>`
  if (s.matte && how.matte !== false) {
    const mask = matteSvg(s, how)
    const svg = shapeSvg({ ...s, matte: null }, how)
    return mask && svg ? `${mask}<g mask="${matteUrl(s)}">${svg}</g>` : svg
  }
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
    return dressed(s, `${defs ? `<defs>${defs}</defs>` : ''}${outlineSvg(s, ` fill="${s.type === 'path' && s.open && !s.color ? 'none' : fill}"${lineOf(s)}`)}${lineMore(s)}${alongLine(s)}${text}`)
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
      const inner = (s.inner || kids?.(def.id) || []).map((c) => shapeSvg(s[`say.${c.id}`] != null ? { ...c, text: s[`say.${c.id}`] } : c, { ...how, exporting: true })).join('')
      return dressed(s, `<g transform="translate(${x} ${y}) scale(${w / (def.w || 1)} ${h / (def.h || 1)}) translate(${-def.x} ${-def.y})">${inner}</g>`)
    }
    case 'image':
      if (!/^data:image\//.test(s.src || '')) return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#eceae4" stroke="#c9c6be" stroke-dasharray="6 4"/>`
      return dressed(s, `<image href="${esc(s.src)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="${s.fit === 'contain' ? 'xMidYMid meet' : 'xMidYMid slice'}"${s.radius ? ` clip-path="inset(0 round ${s.radius}px)"` : ''}/>`)
    case 'text':
      return dressed(s, text)
    case 'line': {
      const l = { ...s, stroke: s.color }
      return dressed({ ...s, x: Math.min(s.x, s.x + w), y: Math.min(s.y, s.y + h), w: Math.abs(w), h: Math.abs(h) }, `<line x1="${x}" y1="${y}" x2="${x + w}" y2="${y + h}"${lineOf(l, 3)}/>${lineMore(l, 3)}${alongLine(s)}`)
    }
    case 'pen': {
      const l = { ...s, stroke: s.color }
      const [t] = tracesOf(s)
      return t ? dressed(s, `<path d="M${t.points.map((p) => p.join(' ')).join('L')}" fill="none"${lineOf(l, 3)}/>${lineMore(l, 3)}${alongLine(s)}`) : ''
    }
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
// box says: for putting a moving frame together from its pieces. light: how
// light it is instead, as how much of it shows.
export function piecesSvg (shapes, list, box, { measure, css = '', width, height, light = false }) {
  const byId = new Map(shapes.map((s) => [s.id, s]))
  const shapeOf = (id) => byId.get(id) || null
  const how = { measure, shapeOf, childrenOf: (id) => childrenOf(shapes, id), exporting: true, masks: shapes }
  const body = list.map((s) => { const svg = shapeSvg(s, how); return blendOf(s) && list.length > 1 ? `<g${styled(s)}>${svg}</g>` : svg }).join('')
  const masks = list.filter((s) => s.group).flatMap((s) => shapes.filter((m) => m.mask && m.group === s.group))
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${box.x} ${box.y} ${box.w} ${box.h}" preserveAspectRatio="none">${css ? `<style>${css}</style>` : ''}${DEFS}<defs>${frameClips([...new Set(masks)])}</defs>${light ? `<filter id="lightness" filterUnits="userSpaceOnUse" x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" color-interpolation-filters="sRGB"><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.2126 0.7152 0.0722 0 0"/></filter><g filter="url(#lightness)">${body}</g>` : body}</svg>`
}
