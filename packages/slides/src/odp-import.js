// .odp (OpenDocument presentation) import for commonSlides (runs in the
// background process): each page's text boxes (titles, outlines and plain
// frames, with bullets, numbering, bold, italic, underline, color, size and
// alignment), rectangles and ellipses, pictures, solid backgrounds and
// speaker notes. What can't be carried over is counted in `warnings`.

import { openOdf, kids, kid, attr, byTag, lengthToPx } from '@commonplace/core/odf'
import { WIDTH, HEIGHT } from './model.js'
import { writeDeck } from './deck-write.js'

const MAX_SLIDES = 500
const MAX_IMAGE_BYTES = 8 * 1024 * 1024
const MAX_IMAGES_BYTES = 60 * 1024 * 1024
const IMAGE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }
const ALIGN = { start: 'left', left: 'left', center: 'center', end: 'right', right: 'right', justify: 'left' }
const ROLES = { title: 'title', subtitle: 'body', outline: 'body', text: 'body' }
const SIZES = { title: 44, subtitle: 24, outline: 28 }

export async function importOdp (ydoc, bytes) {
  const pkg = await openOdf(bytes, 'odp')
  const content = await pkg.xml('content.xml')
  const stylesDoc = await pkg.xml('styles.xml')
  const styles = readStyles([stylesDoc, content])

  // The page size, from the first master page's layout (not the handout's
  // or the notes', which come first).
  const layoutName = attr(byTag(stylesDoc, 'style:master-page')[0], 'style:page-layout-name')
  const layout = kid(byTag(stylesDoc, 'style:page-layout').find((l) => attr(l, 'style:name') === layoutName), 'style:page-layout-properties') ||
    byTag(stylesDoc, 'style:page-layout-properties').find((l) => attr(l, 'style:print-orientation') === 'landscape')
  const pw = lengthToPx(attr(layout, 'fo:page-width'), 1056) // 28cm × 15.75cm by default
  const ph = lengthToPx(attr(layout, 'fo:page-height'), 594)
  const k = Math.min(WIDTH / pw, HEIGHT / ph)
  const geo = { k, ox: (WIDTH - pw * k) / 2, oy: (HEIGHT - ph * k) / 2 }

  const masters = new Map(byTag(stylesDoc, 'style:master-page').map((m) => [attr(m, 'style:name'), m]))
  const warnings = { count: 0 }
  const images = { bytes: 0 }
  const ctx = { geo, styles, warnings, images, pkg }
  const pages = byTag(content, 'draw:page')
  if (pages.length > MAX_SLIDES) warnings.count += pages.length - MAX_SLIDES

  const slides = []
  for (const page of pages.slice(0, MAX_SLIDES)) {
    const master = masters.get(attr(page, 'draw:master-page-name'))
    const elements = []
    for (const n of kids(page)) await element(n, ctx, elements)
    slides.push({
      bg: styles.fill(attr(page, 'draw:style-name')) || styles.fill(attr(master, 'draw:style-name')) || '#ffffff',
      elements,
      notes: notesText(kid(page, 'presentation:notes'))
    })
  }
  if (!slides.length) throw new Error('That presentation has no slides commonplace can read.')
  const font = styles.defaultFont || 'Arial, Helvetica, sans-serif'
  writeDeck(ydoc, { slides, font, fg: '#1f2430' })
  return { slides: slides.length, warnings: warnings.count }
}

function box (n, ctx) {
  const w = lengthToPx(attr(n, 'svg:width'))
  const h = lengthToPx(attr(n, 'svg:height'))
  if (!w || !h) return null
  const { k, ox, oy } = ctx.geo
  return { x: Math.round(ox + lengthToPx(attr(n, 'svg:x')) * k), y: Math.round(oy + lengthToPx(attr(n, 'svg:y')) * k), w: Math.max(4, Math.round(w * k)), h: Math.max(4, Math.round(h * k)) }
}

async function element (n, ctx, out) {
  switch (n.nodeName) {
    case 'draw:g':
      for (const c of kids(n)) await element(c, ctx, out)
      return
    case 'draw:frame': {
      const at = box(n, ctx)
      if (!at) { ctx.warnings.count++; return }
      const img = kid(n, 'draw:image')
      const tb = kid(n, 'draw:text-box')
      if (tb) {
        const cls = attr(n, 'presentation:class')
        const paragraphs = readParagraphs(tb, ctx, { bullets: cls === 'outline' })
        if (!paragraphs.some((p) => p.runs.some((r) => r.text.trim()))) return // an empty placeholder
        out.push(textBox(n, at, paragraphs, ctx, { role: ROLES[cls] || null, size: SIZES[cls], center: cls === 'title' || cls === 'subtitle' }))
      } else if (img) {
        const src = await imageData(attr(img, 'xlink:href'), ctx)
        if (src) out.push({ type: 'image', ...at, src, alt: kid(n, 'svg:title')?.textContent || kid(n, 'svg:desc')?.textContent || '' })
        else ctx.warnings.count++
      } else ctx.warnings.count++ // charts, tables, video and the like
      return
    }
    case 'draw:custom-shape':
    case 'draw:rect':
    case 'draw:ellipse':
    case 'draw:circle': {
      const at = box(n, ctx)
      if (!at) { ctx.warnings.count++; return }
      // (Geometry names vary: rectangle, ooxml-rect, round-rectangle, ooxml-roundRect, ellipse…)
      const geom = String(attr(kid(n, 'draw:enhanced-geometry'), 'draw:type') || 'rect').toLowerCase()
      const shape = n.nodeName === 'draw:ellipse' || n.nodeName === 'draw:circle' || /ellipse|circle/.test(geom) ? 'ellipse' : /round/.test(geom) ? 'round' : /rect|^mso-spt1$/.test(geom) ? 'rect' : null
      const look = ctx.styles.graphic(attr(n, 'draw:style-name'))
      const paragraphs = readParagraphs(n, ctx, { bullets: false })
      const hasText = paragraphs.some((p) => p.runs.some((r) => r.text.trim()))
      if (!shape && !hasText) { ctx.warnings.count++; return }
      if (shape && (look.fill || look.stroke)) out.push({ ...textBox(n, at, paragraphs, ctx, { center: true }), type: 'shape', shape, fill: look.fill, stroke: look.stroke, valign: 'middle' })
      else if (hasText) out.push(textBox(n, at, paragraphs, ctx, {}))
      if (!shape) ctx.warnings.count++
      return
    }
    case 'presentation:notes':
    case 'office:forms':
    case 'anim:par':
    case 'anim:seq':
      return
    default:
      if (n.nodeName.startsWith('draw:')) ctx.warnings.count++
  }
}

function textBox (n, at, paragraphs, ctx, { role = null, size = null, center = false }) {
  const firstSize = paragraphs.flatMap((p) => p.runs).find((r) => r.size)?.size
  for (const r of paragraphs.flatMap((p) => p.runs)) if (r.size && firstSize && Math.abs(r.size - firstSize) < 0.5) r.size = null
  const anchor = ctx.styles.graphic(attr(n, 'draw:style-name')).anchor || ctx.styles.graphic(attr(n, 'presentation:style-name')).anchor
  return {
    type: 'text',
    role,
    ...at,
    size: Math.round(firstSize || (size ? size * 96 / 72 * ctx.geo.k : 18)),
    align: paragraphs[0]?.align || (center ? 'center' : 'left'),
    valign: anchor === 'middle' ? 'middle' : anchor === 'bottom' ? 'bottom' : 'top',
    paragraphs
  }
}

// Paragraphs of a text box (or shape), with lists flattened into bullets.
function readParagraphs (node, ctx, { bullets }) {
  const out = []
  const walk = (n, list) => {
    for (const c of kids(n)) {
      if (c.nodeName === 'text:p' || c.nodeName === 'text:h') out.push(paragraph(c, ctx, list || (bullets ? 'bullet' : null)))
      else if (c.nodeName === 'text:list') walk(c, ctx.styles.listKind(attr(c, 'text:style-name')) || list || 'bullet')
      else if (c.nodeName === 'text:list-item' || c.nodeName === 'text:list-header') walk(c, list)
    }
  }
  walk(node, null)
  return out
}

function paragraph (p, ctx, bullet) {
  const pst = ctx.styles.text(attr(p, 'text:style-name'))
  const runs = []
  const visit = (n, st) => {
    for (const c of Array.from(n.childNodes || [])) {
      if (c.nodeType === 3) { if (c.nodeValue) runs.push(run(c.nodeValue, st, ctx)); continue }
      if (c.nodeType !== 1) continue
      if (c.nodeName === 'text:span') visit(c, { ...st, ...ctx.styles.text(attr(c, 'text:style-name')) })
      else if (c.nodeName === 'text:line-break') runs.push({ text: '', br: true })
      else if (c.nodeName === 'text:s') runs.push(run(' '.repeat(Number(attr(c, 'text:c')) || 1), st, ctx))
      else if (c.nodeName === 'text:tab') runs.push(run('\t', st, ctx))
      else if (c.nodeName !== 'office:annotation') visit(c, st)
    }
  }
  visit(p, pst)
  const empty = !runs.some((r) => r.text)
  return { bullet: empty ? null : bullet, align: pst.align || null, runs }
}

const run = (text, st, ctx) => ({
  text,
  bold: Boolean(st.bold),
  italic: Boolean(st.italic),
  underline: Boolean(st.underline),
  color: st.color || null,
  size: st.pt ? st.pt * 96 / 72 * ctx.geo.k : null
})

function notesText (notes) {
  for (const f of byTag(notes, 'draw:frame')) {
    if (attr(f, 'presentation:class') !== 'notes') continue
    return byTag(f, 'text:p').map((p) => p.textContent).join('\n').trim()
  }
  return ''
}

async function imageData (href, ctx) {
  if (!href || /^[a-z]+:/i.test(href)) return null
  const ext = href.split('.').pop().toLowerCase()
  if (!IMAGE_TYPES[ext]) return null
  const data = await ctx.pkg.bytes(href)
  if (!data || data.length > MAX_IMAGE_BYTES || ctx.images.bytes + data.length > MAX_IMAGES_BYTES) return null
  ctx.images.bytes += data.length
  return `data:${IMAGE_TYPES[ext]};base64,${data.toString('base64')}`
}

// Styles from styles.xml and content.xml, following their parents.
function readStyles (docs) {
  const raw = new Map()
  const lists = new Map()
  let defaultFont = null
  for (const doc of docs) {
    for (const st of byTag(doc, 'style:style')) raw.set(`${attr(st, 'style:family')}|${attr(st, 'style:name')}`, st)
    for (const ls of byTag(doc, 'text:list-style')) {
      const first = kids(ls).find((n) => n.nodeName.startsWith('text:list-level-style'))
      lists.set(attr(ls, 'style:name'), first?.nodeName === 'text:list-level-style-number' ? 'number' : 'bullet')
    }
    const face = byTag(doc, 'style:font-face')[0]
    if (!defaultFont && attr(face, 'svg:font-family')) {
      const name = attr(face, 'svg:font-family').replace(/^'|'$/g, '')
      if (/^[\w .-]+$/.test(name)) defaultFont = `"${name}", Arial, Helvetica, sans-serif`
    }
  }
  const find = (name) => [...['paragraph', 'text', 'graphic', 'presentation', 'drawing-page'].map((f) => raw.get(`${f}|${name}`))].find(Boolean)
  const chain = (name, fn, seen = new Set()) => {
    if (!name || seen.has(name)) return {}
    seen.add(name)
    const st = find(name)
    if (!st) return {}
    return { ...chain(attr(st, 'style:parent-style-name'), fn, seen), ...fn(st) }
  }
  const color = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v.toLowerCase() : null)
  return {
    defaultFont,
    listKind: (name) => lists.get(name) || null,
    text: (name) => chain(name, (st) => {
      const t = kid(st, 'style:text-properties')
      const p = kid(st, 'style:paragraph-properties')
      const out = {}
      if (attr(t, 'fo:font-weight')) out.bold = attr(t, 'fo:font-weight') === 'bold'
      if (attr(t, 'fo:font-style')) out.italic = attr(t, 'fo:font-style') === 'italic'
      if (attr(t, 'style:text-underline-style')) out.underline = attr(t, 'style:text-underline-style') !== 'none'
      if (color(attr(t, 'fo:color'))) out.color = color(attr(t, 'fo:color'))
      const pt = /^([\d.]+)pt$/.exec(attr(t, 'fo:font-size') || '')
      if (pt) out.pt = Number(pt[1])
      if (ALIGN[attr(p, 'fo:text-align')]) out.align = ALIGN[attr(p, 'fo:text-align')]
      return out
    }),
    graphic: (name) => chain(name, (st) => {
      const g = kid(st, 'style:graphic-properties')
      const out = {}
      if (attr(g, 'draw:fill') === 'none') out.fill = null
      else if (color(attr(g, 'draw:fill-color'))) out.fill = color(attr(g, 'draw:fill-color'))
      if (attr(g, 'draw:stroke') === 'none') out.stroke = null
      else if (color(attr(g, 'svg:stroke-color'))) out.stroke = color(attr(g, 'svg:stroke-color'))
      if (attr(g, 'draw:textarea-vertical-align')) out.anchor = attr(g, 'draw:textarea-vertical-align')
      return out
    }),
    fill: (name) => {
      const look = chain(name, (st) => {
        const d = kid(st, 'style:drawing-page-properties') || kid(st, 'style:graphic-properties')
        return attr(d, 'draw:fill') === 'solid' && color(attr(d, 'draw:fill-color')) ? { fill: color(attr(d, 'draw:fill-color')) } : {}
      })
      return look.fill || null
    }
  }
}
