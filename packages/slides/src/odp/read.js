// Reads an OpenDocument presentation: every box, picture and line of text
// on every slide, with what each looks like once its styles and its master
// slide have had their say, and which piece of the file it is. Saving
// (save.js) reads the file the same way, and puts back what nobody changed
// as it was.

import { isLine } from '../shapes.js'
import { $t } from '@commonplace/words'
import crypto from 'node:crypto'
import { readTiming } from './timing.js'
import { Odf, attr, kid, kids, textOf, readText, toPx } from '@commonplace/formats/odf'
import { OdfTextStyles, readTokens, wrapper, listLevel } from '@commonplace/formats/odf-words'
import { WIDTH, HEIGHT } from '../model.js'
import { outline } from './shape.js'
import { readTable } from './tables.js'
import { readChart } from './charts.js'

const MAX_SLIDES = 500
const MAX_PICTURES = 60 * 1024 * 1024
const GRAPHIC = 'style:graphic-properties'
export const ANIMATED = 'cp-anim-'
const PAGE = 'style:drawing-page-properties'
const PARA = 'style:paragraph-properties'
const SHAPES = new Set('draw:frame draw:custom-shape draw:rect draw:ellipse draw:circle draw:line draw:connector draw:polyline draw:polygon draw:path draw:regular-polygon draw:measure draw:caption draw:control dr3d:scene'.split(' '))
const ROLES = { title: 'title', outline: 'body', subtitle: 'body' }
// (On a master these say where a slide's own go; they aren't seen.)
const PLACES = new Set(['title', 'outline', 'subtitle', 'header', 'footer', 'date-time', 'page-number', 'notes', 'graphic', 'object', 'chart', 'table', 'orgchart', 'page'])
export const TRANSITIONS = { fade: ['fade', 'crossfade'], push: ['pushWipe', 'fromBottom'], zoom: ['zoom', 'rotateIn'] }
const color = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v.toLowerCase() : null)
export const css = (hex) => (hex ? `#${hex.toLowerCase()}` : null) // a text color ('FF0000') as here
const label = (n) => (textOf(kid(n, 'svg:desc') || kid(n, 'svg:title') || { kids: [] }) || '').trim()

export class Odp {
  static async open (bytes) {
    const d = new Odp()
    d.odf = await Odf.open(bytes, 'odp')
    d.body = kid(d.odf.body, 'office:presentation')
    if (!d.body) throw new Error($t('This isn’t a presentation commonplace can read.'))
    const st = d.styles = new OdfTextStyles(d.odf)
    d.named = new Map() // gradients and pictures to fill with
    for (const n of kids(kid(d.odf.stylesRoot, 'office:styles'))) if (n.name === 'draw:gradient' || n.name === 'draw:fill-image') d.named.set(`${n.name}:${attr(n, 'draw:name')}`, n)
    d.masters = new Map(kids(kid(d.odf.stylesRoot, 'office:master-styles'), 'style:master-page').map((m) => [attr(m, 'style:name'), { node: m, name: attr(m, 'style:name') }]))
    d.templates = new Map([kid(d.odf.stylesRoot, 'office:styles'), kid(d.odf.root, 'office:automatic-styles')].flatMap((h) => kids(h, 'table:table-template')).map((n) => [attr(n, 'table:name'), n]))
    const nodes = kids(d.body, 'draw:page')
    if (!nodes.length) throw new Error($t('This presentation has no slides commonplace can read.'))
    if (nodes.length > MAX_SLIDES) throw new Error($t('This presentation has more than 500 slides, which is over the limit.'))
    const layouts = new Map(kids(kid(d.odf.stylesRoot, 'office:automatic-styles'), 'style:page-layout').map((l) => [attr(l, 'style:name'), kid(l, 'style:page-layout-properties')]))
    for (const m of d.masters.values()) {
      const props = layouts.get(attr(m.node, 'style:page-layout-name'))
      const [w, h] = [toPx(attr(props, 'fo:page-width')) || 1058, toPx(attr(props, 'fo:page-height')) || 595]
      const k = Math.min(WIDTH / w, HEIGHT / h)
      m.geo = { k, ox: (WIDTH - w * k) / 2, oy: (HEIGHT - h * k) / 2, pt: k * 96 / 72 }
    }
    d.left = new Set()
    d.pictures = new Map()
    d.pictureBytes = 0
    for (const m of d.masters.values()) await d.master(m)
    d.slides = []
    const seen = new Set()
    for (const n of nodes) {
      let id = `o${(attr(n, 'draw:name') || String(d.slides.length + 1)).slice(0, 60)}`
      while (seen.has(id)) id += '_'
      seen.add(id)
      d.slides.push(await d.slide(id, n))
    }
    const usual = d.base('graphic', st.get('graphic', 'standard') ? 'standard' : null)
    d.font = /^[\w .-]+$/.test(usual.font || '') ? `"${usual.font}", Arial, Helvetica, sans-serif` : 'Arial, Helvetica, sans-serif'
    d.fg = css(usual.color) || '#000000'
    for (const s of d.slides) for (const e of s.elements) if (e.color === d.fg) e.color = null
    return d
  }

  // The text of a style of boxes, before its paragraphs say anything.
  base (family, name) {
    let r = { font: 'Arial', size: 18, color: '' }
    for (const s of this.styles.chain(family, name)) r = this.styles.run(kid(s, 'style:text-properties'), r)
    return r
  }

  async picture (href) {
    if (!href) return null
    if (this.pictures.has(href)) return this.pictures.get(href)
    let src = await this.odf.picture(href, 8 * 1024 * 1024)
    if (src && (this.pictureBytes += src.length) > MAX_PICTURES) src = null
    this.pictures.set(href, src)
    return src
  }

  // A fill: its color, null for none, undefined if it says nothing.
  fill (family, name, group, usual) {
    const v = (p) => this.styles.value(family, name, group, p)
    const kind = v('draw:fill')
    if (kind === 'none') return null
    if (kind === 'gradient') { const g = this.named.get(`draw:gradient:${v('draw:fill-gradient-name')}`); return color(attr(g, 'draw:start-color')) || color(v('draw:fill-color')) }
    if (kind === 'bitmap') return color(v('draw:fill-color')) || '#ffffff'
    if (!kind && usual === undefined) return undefined
    return color(v('draw:fill-color')) || (kind ? '#729fcf' : usual)
  }

  async pageFill (style) {
    const v = (p) => this.styles.value('drawing-page', style, PAGE, p)
    if (v('draw:fill') !== 'bitmap') return { bg: this.fill('drawing-page', style, PAGE) }
    const image = this.named.get(`draw:fill-image:${v('draw:fill-image-name')}`)
    return { bg: '#ffffff', src: await this.picture(attr(image, 'xlink:href')) }
  }

  // What a master slide puts behind the ones made from it.
  async master (m) {
    this.geo = m.geo
    Object.assign(m, await this.pageFill(attr(m.node, 'draw:style-name')))
    const list = await this.shapes(m.node, { id: 'x', behind: true, seen: new Set() })
    m.behind = list.map(({ paras, node: _n, id: _id, ...e }) => ({ ...e, words: (paras || []).map((p) => p.tokens.map((t) => t.key || '').join('')).join('\n') })).filter((e) => e.type === 'image' || e.fill || e.stroke || e.words.trim())
  }

  async slide (id, node) {
    const style = attr(node, 'draw:style-name')
    const master = this.masters.get(attr(node, 'draw:master-page-name')) || [...this.masters.values()][0] || { bg: null, behind: [], geo: { k: WIDTH / 1058, ox: 0, oy: 0, pt: WIDTH / 1058 * 96 / 72 } }
    this.geo = master.geo // (slides needn't all be one size)
    const v = (p) => this.styles.value('drawing-page', style, PAGE, p)
    const own = await this.pageFill(style)
    const s = { id, node, style, master, bg: (own.bg === undefined ? null : own.bg) || master.bg || '#ffffff', elements: [] }
    const behind = []
    const src = own.src || (own.bg == null && master.src)
    if (src) behind.push({ type: 'image', x: 0, y: 0, w: WIDTH, h: HEIGHT, src })
    if (v('presentation:background-objects-visible') !== 'false') behind.push(...master.behind)
    if (behind.length) s.backdrop = { key: crypto.createHash('sha256').update(JSON.stringify(behind)).digest('hex').slice(0, 12), list: behind }
    s.elements = await this.shapes(node, { id, seen: new Set() })
    s.elements.forEach((e, i) => { e.z = i + 1 })
    s.notesNode = kid(node, 'presentation:notes')
    s.notesFrame = kids(s.notesNode, 'draw:frame').find((f) => attr(f, 'presentation:class') === 'notes') || null
    const lines = []
    const walk = (n) => { for (const k of kids(n)) if (k.name === 'text:p') lines.push(readText(k)); else walk(k) }
    if (s.notesFrame && attr(s.notesFrame, 'presentation:placeholder') !== 'true') walk(s.notesFrame)
    s.notes = lines.join('\n').replace(/\s+$/, '')
    const kind = v('smil:type')
    s.hidden = v('presentation:visibility') === 'hidden'
    s.transition = Object.keys(TRANSITIONS).find((t) => TRANSITIONS[t][0] === kind) || 'none'
    const moves = readTiming(node)
    for (const e of s.elements) { const enter = moves.enters.get(attr(e.node.node, 'draw:id') || attr(e.node.node, 'xml:id')); if (enter) e.enter = enter }
    if (!moves.all) this.left.add($t('some animations'))
    return s
  }

  // ---- boxes ----------------------------------------------------------------------------

  async shapes (holder, ctx, top = null) {
    const out = []
    for (const node of kids(holder)) {
      if (node.name === 'draw:g' || node.name === 'draw:a') { out.push(...await this.shapes(node, ctx, top || node)); continue }
      if (!SHAPES.has(node.name)) continue
      const e = await this.shape(node, ctx)
      if (!e) continue
      // (Not by an id given it only to animate it: it had none before.)
      const own = [attr(node, 'draw:id'), attr(node, 'xml:id')].find((x) => x && !x.startsWith(ANIMATED)) || attr(node, 'draw:name')
      ctx.count = (ctx.count || 0) + 1
      let raw = own && !ctx.seen.has(own) ? own : String(ctx.count)
      while (ctx.seen.has(raw)) raw += '_'
      ctx.seen.add(raw)
      out.push({ ...e, id: `${ctx.id}\u0001${raw}`, node: { ...e.node, node, top: top || node } })
    }
    return out
  }

  // Where a box is: { x, y, w, h } on the slide, turned and mirrored how.
  place (node) {
    const { k, ox, oy } = this.geo
    const px = (n) => toPx(attr(node, n))
    const round = (at, more) => ({ x: Math.round(ox + at.x * k), y: Math.round(oy + at.y * k), w: Math.max(1, Math.round(at.w * k)), h: Math.max(1, Math.round(at.h * k)), ...more })
    if (attr(node, 'svg:x1') != null) {
      const [x1, y1, x2, y2] = ['svg:x1', 'svg:y1', 'svg:x2', 'svg:y2'].map((n) => px(n) || 0)
      const flip = attr(node, 'svg:d') ? '' : `${x2 < x1 ? 'h' : ''}${y2 < y1 ? 'v' : ''}`
      return round({ x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) }, flip ? { flip } : {})
    }
    const at = { x: px('svg:x') || 0, y: px('svg:y') || 0, w: px('svg:width'), h: px('svg:height') ?? toPx(attr(kid(node, 'draw:text-box'), 'fo:min-height')) }
    if (at.w == null || at.h == null) return null
    const g = kid(node, 'draw:enhanced-geometry')
    const flip = `${attr(g, 'draw:mirror-horizontal') === 'true' ? 'h' : ''}${attr(g, 'draw:mirror-vertical') === 'true' ? 'v' : ''}`
    const turn = transform(attr(node, 'draw:transform'))
    if (turn) { const [cx, cy] = turned(at.w / 2, at.h / 2, turn.a); at.x += turn.x + cx - at.w / 2; at.y += turn.y + cy - at.h / 2 }
    const rot = turn ? Math.round(-turn.a * 1800 / Math.PI) / 10 : 0
    return round(at, { ...(rot ? { rot: (rot + 360) % 360 } : {}), ...(flip ? { flip } : {}) })
  }

  async shape (node, ctx) {
    const at = this.place(node)
    const cls = attr(node, 'presentation:class')
    if (!at || (ctx.behind && PLACES.has(cls))) return null
    const family = attr(node, 'presentation:style-name') != null ? 'presentation' : 'graphic'
    const style = attr(node, `${family === 'graphic' ? 'draw' : 'presentation'}:style-name`)
    const v = (p) => this.styles.value(family, style, GRAPHIC, p)
    const kept = (name, plural, more) => { this.left.add(plural); return ctx.behind ? null : { type: 'kept', label: label(node) ? `${name}: ${label(node)}` : name, ...at, ...more, node: { family, style } } }
    const box = kid(node, 'draw:text-box')
    if (node.name === 'draw:frame' && !box) {
      const images = kids(node, 'draw:image')
      let src = null
      for (const i of images) src ||= await this.picture(attr(i, 'xlink:href'))
      const table = kid(node, 'table:table')
      if (table && !ctx.behind) return readTable(this, node, table, at) || kept($t('Table'), 'tables', { src })
      const object = kid(node, 'draw:object')
      if (object) {
        const name = decodeURIComponent(attr(object, 'xlink:href') || '').replace(/^\.\//, '')
        const xml = await this.odf.text(`${name}/content.xml`)
        if (!/<office:chart\b/.test(xml || '')) return kept($t('Embedded object'), $t('embedded objects'), { src })
        return (!ctx.behind && readChart(xml, at, name)) || kept($t('Chart'), $t('charts that can’t be edited'), { src })
      }
      if (kid(node, 'draw:object-ole')) return kept($t('Embedded object'), $t('embedded objects'), { src })
      if (kid(node, 'draw:plugin')) return kept($t('Video or sound'), $t('videos and sounds'), { src })
      if (!src) return images.length ? kept(label(node) || $t('Picture'), $t('images in unsupported formats')) : null
      return { type: 'image', ...at, src, alt: label(node), node: { family, style, image: images[0] } }
    }
    if (['draw:control', 'dr3d:scene', 'draw:caption'].includes(node.name)) return kept({ 'draw:control': $t('Form field'), 'dr3d:scene': $t('3D drawing'), 'draw:caption': $t('Callout') }[node.name], 'drawings')

    // Words, shapes and lines.
    const r = this.base(family, style)
    const holder = box || node
    const src = { family, style, r, role: ROLES[cls] || null, cls, text: attr(node, 'draw:text-style-name') }
    const paras = this.paragraphs(holder, src)
    const words = paras.some((p) => p.tokens.some((t) => t.key?.trim()))
    const line = ['draw:line', 'draw:connector', 'draw:measure', 'draw:polyline'].includes(node.name)
    const known = this.styles.get(family, style)
    const fill = line ? null : this.fill(family, style, GRAPHIC, box ? null : known ? null : '#729fcf') ?? null
    const stroked = v('draw:stroke')
    const stroke = stroked === 'none' || (!stroked && (box || known)) ? null : color(v('svg:stroke-color')) || '#3465a4'
    const isShape = Boolean(fill || stroke)
    const role = ROLES[cls] || null
    if (!isShape && !words && !role) return null
    if (ctx.behind && !isShape && !words) return null
    const { runs, lead, size, color: own } = this.words(paras, src, role)
    const valign = { middle: 'middle', bottom: 'bottom', justify: 'top', top: 'top' }[v('draw:textarea-vertical-align')] || (box ? 'top' : 'middle')
    const shape = isShape && !box ? outline(node, { w: toPx(attr(node, 'svg:width')) || 1, h: toPx(attr(node, 'svg:height')) || 1 }) : { shape: 'rect' }
    return {
      type: isShape ? 'shape' : 'text',
      role,
      ...at,
      ...(isShape ? { shape: shape.shape, path: shape.path || null, fill, stroke, strokeW: stroke ? Math.max(1, Math.round((toPx(v('svg:stroke-width')) || 0) * this.geo.k * 10) / 10) : null, ends: isLine(shape.shape) || line ? endsOf(v('draw:marker-start'), v('draw:marker-end')) : null } : {}),
      ...(isNumber(paras) ? { field: 'number' } : {}),
      ...(!runs.length && lead.bold ? { bold: true } : {}),
      size,
      color: own,
      align: paras[0]?.align || this.para(src, null, role === 'body' ? 0 : -1).align || 'left',
      valign,
      paras,
      node: { family, style, holder, src, noText: line }
    }
  }

  // A box's words, and how most of them look. The box says that; words that
  // differ say so themselves.
  words (paras, src, role) {
    const runs = paras.flatMap((p) => p.tokens.filter((t) => t.key !== undefined))
    const lead = runs[0]?.look || paras[0]?.look || this.para(src, null, role === 'body' ? 0 : -1).r
    const size = Math.round((lead.size || 18) * this.geo.pt) || 1
    const own = css(lead.color)
    for (const t of runs) {
      const px = (t.look.size || 18) * this.geo.pt
      const c = css(t.look.color)
      t.m = { ...(t.look.bold ? { bold: true } : {}), ...(t.look.italic ? { italic: true } : {}), ...(t.look.underline ? { underline: true } : {}), ...(t.look.strike ? { strike: true } : {}), ...(Math.abs(px - size) >= 0.75 ? { size: Math.round(px) } : {}), ...(c !== own ? { color: c || '#000000' } : {}) }
    }
    return { paras, runs, lead, size, color: own }
  }

  // ---- words ---------------------------------------------------------------------------

  // How a paragraph is before its words say anything: { r, align, plain }.
  para ({ family, style, r, text, role }, name, level) {
    const st = this.styles
    let out = r
    let align = null
    let plain = false // (its list shows nothing in front of it)
    const take = (chain, words = true) => { for (const s of chain) { if (words) out = st.run(kid(s, 'style:text-properties'), out); const p = kid(s, PARA); align = { start: 'left', left: 'left', center: 'center', end: 'right', right: 'right', justify: 'left' }[attr(p, 'fo:text-align')] || align; if (attr(p, 'text:enable-numbering')) plain = attr(p, 'text:enable-numbering') === 'false' } }
    take(st.chain(family, style), false)
    // (The master's look for each level of an outline.)
    if (role === 'body' && level > 0) { const m = st.chain(family, style).map((s) => attr(s, 'style:name')).filter((n) => /outline1$/.test(n || '')).at(-1); if (m) take(st.chain('presentation', m.replace(/1$/, String(level + 1))).filter((s) => s.name === 'style:style')) }
    for (const n of [text, name]) if (n) take(st.chain('paragraph', n).filter((s) => s.name === 'style:style'))
    return { r: out, align, plain }
  }

  // [{ bullet, level, align, tokens, stack, node }]
  paragraphs (holder, src) {
    const out = []
    const embedded = this.styles.chain(src.family, src.style).map((s) => kid(s, GRAPHIC, 'text:list-style')).filter(Boolean).at(-1)
    const walk = (node, stack, list) => {
      for (const n of kids(node)) {
        if (n.name === 'text:list') { const style = attr(n, 'text:style-name'); walk(n, [...stack, wrapper(n)], { style: (style && this.styles.lists.get(style)) || list?.style || embedded || null, depth: list ? list.depth + 1 : 0 }) } else if (n.name === 'text:list-item') walk(n, [...stack, wrapper(n)], { ...list, first: true })
        else if (n.name === 'text:list-header') walk(n, [...stack, wrapper(n)], { ...list, first: false })
        else if (n.name === 'text:p' || n.name === 'text:h') {
          const depth = list ? list.depth : -1
          const how = this.para(src, attr(n, 'text:style-name'), depth)
          const tokens = readTokens(n, (f, xml) => (f.name.startsWith('draw:') || f.name === 'text:note' ? null : [...(readText(f) || (/^presentation:/.test(f.name) ? '' : '…'))].map((key, i, all) => ({ key, field: xml, i, of: all.length }))))
          for (const t of tokens) if (t.key !== undefined) t.look = this.look(t.stack, how.r)
          const shows = list?.first && !how.plain && tokens.some((t) => t.key !== undefined) ? (list.style ? listLevel(list.style, depth)?.kind : 'bullet') : null
          out.push({ bullet: shows || null, level: Math.max(0, depth), align: how.align, tokens, stack, node: n, look: how.r, name: attr(n, 'text:style-name') })
          if (list) list.first = false
        }
      }
    }
    walk(holder, [], null)
    return out
  }

  look (stack, r) { return this.styles.spans(stack.filter((s) => s.style).map((s) => s.style), r) }
}

const endsOf = (a, b) => (a && b ? 'both' : a ? 'start' : b ? 'end' : null)
const isNumber = (paras) => { const t = paras.flatMap((p) => p.tokens.filter((x) => x.key !== undefined)); return t.length > 0 && t.every((x) => /^<text:page-number\b/.test(x.field || '')) }

// "rotate (0.5) translate (2cm 3cm)": the angle, and where to.
export function transform (t) {
  if (!t) return null
  const out = { a: 0, x: 0, y: 0 }
  for (const [, name, args] of t.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const n = args.trim().split(/[\s,]+/)
    if (name === 'rotate') { const a = Number(n[0]) || 0; [out.x, out.y] = turned(out.x, out.y, a); out.a += a } else if (name === 'translate') { out.x += toPx(n[0]) || 0; out.y += toPx(n[1]) || 0 }
  }
  return out
}
export const turned = (x, y, a) => [x * Math.cos(a) + y * Math.sin(a), -x * Math.sin(a) + y * Math.cos(a)]

