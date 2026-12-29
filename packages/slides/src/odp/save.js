// Saves a presentation back into the OpenDocument file it was opened from.
// The file is read again (read.js) and each slide set beside what it was
// and what it is now. A slide nobody touched stays letter for letter; on
// one that was, only what changed is written: where a box is, its colors,
// the words that are different. Master slides, animations and the rest
// stay as they are. (tables.js and charts.js do those.)

import { isLine } from '../shapes.js'
import { $t } from '@commonplace/words'
import { timingXml, rootsOf } from './timing.js'
import { ACTS, readAct, sameActs } from '../builds.js'
import { kids, kid, attr, xmlOf, openTag, withAttrs, splice, within, esc, parseXml, findAll, align, matchUp, writeText, fromPx, toPx } from '@commonplace/formats/odf'
import { writeStacks, listStyle } from '@commonplace/formats/odf-words'
import { slideIds, readSlide, theme as deckOf } from '../model.js'
import { readText, newText, keyOf } from '../text.js'
import { Odp, ANIMATED, TRANSITIONS, transform, turned } from './read.js'
import { TYPES } from './shape.js'
import { saveTable, tableXml } from './tables.js'
import { saveChart, newChart } from './charts.js'

const GRAPHIC = 'style:graphic-properties'
const PAGE = 'style:drawing-page-properties'
const PARA = 'style:paragraph-properties'
const ALIGN = { left: 'start', center: 'center', right: 'end' }
const ARROW = 'cpArrow'
const PROPS = ['x', 'y', 'w', 'h', 'fill', 'stroke', 'strokeW', 'ends', 'rot', 'flip', 'shape', 'size', 'align', 'valign', 'color', 'bold', 'alt', 'src']
const seen = (t) => t.key !== undefined
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

export async function saveOdp (bytes, base, now) {
  const d = await Odp.open(bytes)
  const s = new Save(d, base, now)
  const edits = await s.slides()
  const styles = d.styles.edit()
  if (styles) edits.push(styles)
  if (edits.length) d.odf.set('content.xml', splice(d.odf.content, edits))
  s.styles()
  return d.odf.changed.size ? d.odf.toBuffer() : bytes
}

class Save {
  constructor (d, base, now) {
    Object.assign(this, { d, st: d.styles, base, now, wasDeck: deckOf(base), isDeck: deckOf(now) })
    this.names = new Set(d.slides.map((s) => attr(s.node, 'draw:name')))
  }

  async slides () {
    const { d, base, now } = this
    const src = new Map(d.slides.map((s) => [s.id, s]))
    const was = slideIds(base)
    if (was.length !== src.size || was.some((id) => !src.has(id))) throw new Error($t('This file has changed since it was opened, so it can’t be saved in place.'))
    const is = slideIds(now)
    const edits = []
    const pages = []
    for (const [n, id] of is.entries()) {
      const slide = readSlide(now, id)
      const s = src.get(id)
      if (s) {
        const mine = await this.slide(s, readSlide(base, id), slide)
        edits.push(...mine)
        pages.push(splice(d.odf.content, mine, s.node.start, s.node.end))
        continue
      }
      // New: a copy of one that was here, or made from nothing.
      const like = src.get(slide.elements.find((e) => e.id.includes('\u0001'))?.id.split('\u0001')[0])
      pages.push(like ? await this.copy(like, slide) : await this.make(slide, src.get(is[n - 1]) || d.slides[0]))
    }
    if (is.join('\n') === was.join('\n')) return edits
    // The slides in their order, in place of the ones there were.
    return d.slides.map((s, i) => ({ from: s.node.start, to: s.node.end, text: i ? '' : pages.join('') }))
  }

  name () { let n = this.d.slides.length + 1; while (this.names.has(`Slide ${n}`)) n++; this.names.add(`Slide ${n}`); return `Slide ${n}` }

  async copy (s, slide) {
    const was = readSlide(this.base, s.id)
    this.copying = true
    const xml = splice(this.d.odf.content, await this.slide(s, was, slide), s.node.start, s.node.end)
    this.copying = false
    this.copies = (this.copies || 0) + 1
    // (Two things in a file can't have the same id.)
    return xml.replace(/^<[^>]*>/, (t) => withAttrs(t, { 'draw:name': this.name() })).replace(/\s(xml:id|draw:id|smil:targetElement|draw:start-shape|draw:end-shape)="([^"]*)"/g, (_all, k, v) => ` ${k}="${v}c${this.copies}"`)
  }

  async make (slide, near) {
    const master = attr(near.node, 'draw:master-page-name')
    const page = `<draw:page draw:name="${esc(this.name())}"${near.style ? ` draw:style-name="${esc(near.style)}"` : ''}${master ? ` draw:master-page-name="${esc(master)}"` : ''}></draw:page>`
    const node = parseXml(page)
    // (What was behind it in the file it came from isn't in this one.)
    if (slide.backdrop.length && !this.d.slides.some((s) => s.backdrop)) slide = { ...slide, elements: [...slide.backdrop.map((e, i) => ({ ...e, id: `behind${i}` })), ...slide.elements] }
    this.placed = new Set()
    const edits = await this.slide({ ...near, node, elements: [], notesNode: null, notesFrame: null }, { elements: [], bg: near.bg, notes: '', transition: near.transition }, slide)
    this.placed = null
    return splice(page, edits)
  }

  // ---- a slide -----------------------------------------------------------------------------

  // What to change in its page.
  async slide (s, was, is) {
    this.master = s.master
    this.d.geo = s.master.geo
    const { node } = s
    const src = new Map(s.elements.map((e) => [e.id, e]))
    const old = new Map(was.elements.map((e) => [e.id, e]))
    const edits = []
    const gone = s.elements.filter((e) => !is.elements.some((x) => x.id === e.id))
    const fresh = []
    // Animations point at shapes by id: one without gets its own.
    const timing = sameActs(was, is) ? null : new Map()
    const named = (e) => {
      if (!timing || !ACTS.some((k) => readAct(e, k))) return {}
      const n = src.get(e.id)?.node.node
      const have = n && (attr(n, 'draw:id') || attr(n, 'xml:id'))
      this.animated ??= Math.max(0, ...[...this.d.odf.content.matchAll(/"cp-anim-(\d+)/g)].map((m) => Number(m[1])))
      const id = have || `${ANIMATED}${++this.animated}`
      timing.set(e.id, id)
      return have ? {} : { 'xml:id': id, 'draw:id': id }
    }
    const heads = new Map(is.elements.map((e) => [e.id, named(e)]))
    for (const e of is.elements) { const f = src.get(e.id); if (f) edits.push(...await this.box(f, old.get(e.id), e, heads.get(e.id))); else fresh.push(e) }

    // Boxes taken away, added, or put in front or behind.
    const order = (list) => [...new Set(list.map((e) => src.get(e.id)?.node.top || e.id))]
    const wasOrder = order(was.elements).filter((t) => typeof t === 'string' || is.elements.some((e) => src.get(e.id)?.node.top === t))
    const isOrder = order(is.elements)
    const cut = gone.map((e) => e.node.node)
    // (A group with nothing left in it goes too.)
    for (const top of new Set(gone.map((e) => e.node.top))) if (!isOrder.includes(top)) { for (let i = cut.length - 1; i >= 0; i--) if (cut[i].start >= top.start && cut[i].end <= top.end) cut.splice(i, 1); cut.push(top) }
    if (timing) cut.push(...rootsOf(node))
    else if (gone.length) cut.push(...steps(node, new Set(gone.flatMap((e) => [attr(e.node.node, 'draw:id'), attr(e.node.node, 'xml:id')]).filter(Boolean))))
    const all = [...edits, ...cut.map((c) => ({ from: c.start, to: c.end, text: '' }))]
    const head = {}
    const page = {}
    if (was.bg !== is.bg) Object.assign(page, { 'draw:fill': 'solid', 'draw:fill-color': is.bg, 'presentation:background-visible': 'true' })
    if (was.transition !== is.transition) { const [type, sub] = TRANSITIONS[is.transition] || []; Object.assign(page, { 'smil:type': type || null, 'smil:subtype': sub || null, 'presentation:transition-type': null, 'presentation:transition-style': null }) }
    if (Boolean(was.hidden) !== is.hidden) page['presentation:visibility'] = is.hidden ? 'hidden' : 'visible'
    if (Object.keys(page).length) head['draw:style-name'] = this.st.like('drawing-page', s.style, { [PAGE]: page })
    const moves = timing ? timingXml(is, (id) => timing.get(id)) : ''
    const notes = was.notes !== is.notes ? this.notes(s, is.notes) : null
    if (notes) all.push(notes)

    if (fresh.length || wasOrder.some((t, i) => t !== isOrder[i]) || (node.empty && (all.length || Object.keys(head).length))) {
      const made = new Map()
      for (const e of fresh) made.set(e.id, (await this.newBox(e)).replace(/^<[^>]*>/, (t) => withAttrs(t, heads.get(e.id))))
      const inside = (n) => splice(node.src, all.filter((x) => (x !== notes || x.from !== x.to) && x.from >= n.start && x.to <= n.end), n.start, n.end)
      const tops = new Set(isOrder.filter((t) => typeof t !== 'string'))
      let out = ''
      let end = ''
      const after = new Map() // what isn't shown stays behind the box it followed
      let last = null
      for (const n of kids(node)) {
        if (tops.has(n)) { last = n; continue }
        if (cut.includes(n)) continue
        if (n.name.startsWith('anim:') || n.name === 'presentation:notes') { end += inside(n); continue }
        if (last) after.set(last, (after.get(last) || '') + inside(n)); else out += inside(n)
      }
      for (const t of isOrder) out += typeof t === 'string' ? made.get(t) : inside(t) + (after.get(t) || '')
      const added = notes && notes.from === notes.to ? notes.text : ''
      return [{ from: node.start, to: node.end, text: `${withAttrs(openTag(node), head)}${out}${moves}${end}${added}</draw:page>` }]
    }
    if (moves) { const at = kid(node, 'presentation:notes')?.start ?? node.to; all.unshift({ from: at, to: at, text: moves }) }
    if (Object.keys(head).length) all.push({ from: node.start, to: node.from, text: withAttrs(openTag(node), head) })
    return all
  }

  notes (s, text) {
    const box = kid(s.notesFrame, 'draw:text-box')
    const p = findAll(box || { kids: [] }, 'text:p')[0]
    const open = p ? openTag(p) : '<text:p>'
    const lines = text.split('\n').map((l) => `${open}${writeText(l)}</text:p>`).join('')
    const frame = (inner) => `<draw:frame svg:x="1in" svg:y="4.6in" svg:width="6.5in" svg:height="5in" presentation:class="notes">${inner}</draw:frame>`
    if (box) return { from: s.notesFrame.start, to: s.notesFrame.end, text: `${withAttrs(openTag(s.notesFrame), { 'presentation:placeholder': null })}${splice(box.src, [within(box, lines)], s.notesFrame.from, s.notesFrame.to)}</draw:frame>` }
    const made = frame(`<draw:text-box>${lines}</draw:text-box>`)
    const n = s.notesNode
    if (n) return within(n, n.src.slice(n.from, n.to) + made)
    return { from: s.node.to, to: s.node.to, text: `<presentation:notes>${made}</presentation:notes>` }
  }

  // ---- a box ------------------------------------------------------------------------------

  async box (f, was, is, more = {}) {
    const { node, family, style, holder } = f.node
    const edits = []
    const changed = PROPS.filter((p) => (was[p] ?? null) !== (is[p] ?? null))
    const head = { ...more }
    let tag = null
    if (['x', 'y', 'w', 'h', 'rot', 'flip'].some((p) => changed.includes(p))) Object.assign(head, this.place(node, was, is))
    const look = {}
    if (changed.includes('fill')) Object.assign(look, is.fill ? { 'draw:fill': 'solid', 'draw:fill-color': is.fill } : { 'draw:fill': 'none' })
    if (changed.includes('stroke')) Object.assign(look, is.stroke ? { 'draw:stroke': 'solid', 'svg:stroke-color': is.stroke } : { 'draw:stroke': 'none' })
    if (changed.includes('strokeW') && is.stroke) look['svg:stroke-width'] = fromPx((is.strokeW || 1) / this.d.geo.k, 'cm')
    if (changed.includes('ends')) Object.assign(look, this.ends(is.ends))
    if (changed.includes('valign')) look['draw:textarea-vertical-align'] = is.valign || 'top'
    if (Object.keys(look).length) head[`${family === 'graphic' ? 'draw' : 'presentation'}:style-name`] = this.st.like(family, style, { [GRAPHIC]: look })
    const words = is.text && !f.node.noText ? this.text(f, was, is) : null
    if (words) { edits.push(within(holder, words)); if (attr(node, 'presentation:placeholder')) head['presentation:placeholder'] = null }
    if (changed.includes('shape') && TYPES[is.shape] && ['draw:custom-shape', 'draw:rect', 'draw:ellipse', 'draw:circle'].includes(node.name)) {
      const g = kid(node, 'draw:enhanced-geometry')
      tag = 'draw:custom-shape'
      for (const n of ['draw:corner-radius', 'draw:kind', 'draw:start-angle', 'draw:end-angle']) if (attr(node, n)) head[n] = null
      if (g) edits.push({ from: g.start, to: g.end, text: geometry(is.shape) })
      else if (words) edits[0].text += geometry(is.shape)
      else edits.push(within(node, node.src.slice(node.from, node.to) + geometry(is.shape)))
    }
    else if (changed.includes('flip')) { const g = kid(node, 'draw:enhanced-geometry'); if (g) edits.push({ from: g.start, to: g.empty ? g.end : g.from, text: withAttrs(g.src.slice(g.start, g.empty ? g.end : g.from), { 'draw:mirror-horizontal': is.flip?.includes('h') ? 'true' : null, 'draw:mirror-vertical': is.flip?.includes('v') ? 'true' : null }) }) }
    if (changed.includes('src') && is.src && f.node.image) { const path = await this.d.odf.addPicture(is.src); if (path) { const i = f.node.image; edits.push({ from: i.start, to: i.empty ? i.end : i.from, text: withAttrs(i.src.slice(i.start, i.empty ? i.end : i.from), { 'xlink:href': path, 'loext:mime-type': null, 'draw:mime-type': null }) }) } }
    if (is.type === 'table') edits.push(...saveTable(this, f, was, is))
    if (is.type === 'chart') edits.push(...await saveChart(this, f, was, is, this.copying))
    if (changed.includes('alt')) {
      for (const n of [kid(node, 'svg:title'), kid(node, 'svg:desc')].filter(Boolean)) edits.push({ from: n.start, to: n.end, text: '' })
      if (is.alt && !node.empty) edits.push({ from: node.to, to: node.to, text: `<svg:desc>${esc(is.alt)}</svg:desc>` })
    }
    if (!Object.keys(head).length && !tag) return edits
    const open = withAttrs(openTag(node), head)
    if (!tag && !node.empty) return [{ from: node.start, to: node.from, text: open }, ...edits]
    const name = tag || node.name
    const inner = node.empty ? edits.map((e) => e.text.replace(/^<[^>]*>|<\/[^>]*>$/g, '')).join('') : splice(node.src, edits, node.from, node.to)
    return [{ from: node.start, to: node.end, text: `${open.replace(/^<[\w:-]+/, `<${name}`)}${inner}</${name}>` }]
  }

  // A place on the slide in the file's own measure: as it was, moved by as
  // much as the box was here.
  place (node, was, is) {
    const { k, ox, oy } = this.d.geo
    const out = {}
    const set = (name, px) => { out[name] = fromPx(px, attr(node, name) || 'cm') }
    if (attr(node, 'svg:x1') != null) {
      for (const [a, x, w] of [['x', 'x', 'w'], ['y', 'y', 'h']]) {
        const [p, q] = [toPx(attr(node, `svg:${a}1`)) || 0, toPx(attr(node, `svg:${a}2`)) || 0]
        const start = Math.min(p, q) + (is[x] - was[x]) / k
        const long = Math.max(0, Math.abs(q - p) + (is[w] - was[w]) / k)
        const back = is.flip === was.flip ? p > q : Boolean(is.flip?.includes(a === 'x' ? 'h' : 'v'))
        set(`svg:${a}1`, back ? start + long : start)
        set(`svg:${a}2`, back ? start : start + long)
      }
      return out
    }
    const w0 = toPx(attr(node, 'svg:width')) || was.w / k
    const h0 = toPx(attr(node, 'svg:height')) || was.h / k
    const w = Math.max(1, w0 + (is.w - was.w) / k)
    const h = Math.max(1, h0 + (is.h - was.h) / k)
    if (is.w !== was.w) { set('svg:width', w); if (attr(node, 'style:rel-width')) out['style:rel-width'] = null }
    if (is.h !== was.h) { set('svg:height', h); if (attr(node, 'style:rel-height')) out['style:rel-height'] = null }
    if ((is.rot || 0) !== (was.rot || 0)) {
      const a = -(is.rot || 0) * Math.PI / 180
      const [cx, cy] = turned(w / 2, h / 2, a)
      Object.assign(out, { 'svg:x': null, 'svg:y': null, 'draw:transform': `rotate (${a}) translate (${fromPx((is.x + is.w / 2 - ox) / k - cx, 'cm')} ${fromPx((is.y + is.h / 2 - oy) / k - cy, 'cm')})` })
      return out
    }
    const t = transform(attr(node, 'draw:transform'))
    if (!t) {
      set('svg:x', attr(node, 'svg:x') ? toPx(attr(node, 'svg:x')) + (is.x - was.x) / k : (is.x - ox) / k)
      set('svg:y', attr(node, 'svg:y') ? toPx(attr(node, 'svg:y')) + (is.y - was.y) / k : (is.y - oy) / k)
      return out
    }
    // (Turned: about its corner there, about its middle here.)
    const [a, b] = turned(w0 / 2, h0 / 2, t.a)
    const [c, e] = turned(w / 2, h / 2, t.a)
    const x = t.x + a - c + (is.x + is.w / 2 - was.x - was.w / 2) / k
    const y = t.y + b - e + (is.y + is.h / 2 - was.y - was.h / 2) / k
    out['draw:transform'] = `${t.a ? `rotate (${t.a}) ` : ''}translate (${fromPx(x, 'cm')} ${fromPx(y, 'cm')})`
    return out
  }

  // ---- words --------------------------------------------------------------------------------

  // How a word looks in the end: what it says, or its box, or the deck.
  look (m, e, deck) {
    const c = String(m.color || e.color || (e.role === 'title' ? deck.title : deck.fg) || '').replace('#', '').toUpperCase()
    return { bold: Boolean(m.bold || e.bold), italic: Boolean(m.italic), underline: Boolean(m.underline), strike: Boolean(m.strike), code: Boolean(m.code), size: Math.round((m.size || e.size || 20) / this.d.geo.pt * 2) / 2, color: c === '000000' ? '' : c }
  }

  // The words of a box, or null if they're as they were.
  text (f, was, is) {
    const real = readText(was.text)
    const next = readText(is.text)
    const src = f.paras
    if (src.length === real.length) real.forEach((p, i) => { p.file = src[i] })
    else if (src.length || real.length > 1) throw new Error($t('The text on a slide couldn’t be matched, so the file can’t be saved in place.'))
    const redo = !same(this.look({}, was, this.wasDeck), this.look({}, is, this.isDeck))
    const aligned = (was.align || 'left') !== (is.align || 'left')
    if (!redo && !aligned && real.map(keyOf).join('\n') === next.map(keyOf).join('\n')) return null
    return this.paras(next, real.filter((p) => p.file), f.node.src, { was, is, redo, aligned })
  }

  paras (next, have, src, { was, is, redo, aligned }) {
    const { match, taken } = matchUp(next, have, keyOf)
    const items = []
    let tail = []
    let last = null // what's around the one before
    next.forEach((p, n) => {
      const b = match[n] >= 0 ? have[match[n]] : null
      const near = b || (match[n - 1] >= 0 ? have[match[n - 1]] : null) || have.find((x) => x.bullet === p.bullet) || null
      const stack = this.around(p, b, near, last)
      last = stack
      if (b && !redo && !aligned && keyOf(b) === keyOf(p)) { items.push({ text: xmlOf(b.file.node), stack }); tail = []; return }
      const follow = b && match[n] + 1 < have.length && !taken.has(match[n] + 1) ? have[match[n] + 1].file.tokens.filter(seen) : []
      const file = b?.file || (near && near.bullet === p.bullet ? near.file : null)
      let name = file?.name || null
      const depth = stack.filter((s) => /^<text:list[\s>]/.test(s.open)).length - 1
      const how = this.d.para(src, name, depth)
      const set = {}
      const want = aligned ? is.align || 'left' : null
      if ((want && want !== (how.align || 'left')) || (!file && is.align && is.align !== (how.align || 'left'))) set['fo:text-align'] = ALIGN[is.align || 'left']
      if (p.bullet && how.plain) set['text:enable-numbering'] = 'true'
      if (Object.keys(set).length) name = this.st.like('paragraph', name || src.text, { [PARA]: set })
      const r = this.line(p, b, b ? follow : tail, near, { base: this.d.para(src, name, depth).r, key: `${src.family}/${src.style}/${src.text}/${name}/${depth}`, was, is })
      tail = r.rest
      items.push({ text: `${withAttrs(file ? openTag(file.node) : '<text:p>', { 'text:style-name': name, ...(b ? {} : { 'xml:id': null, 'text:id': null }) })}${r.xml}</${file?.node.name || 'text:p'}>`, stack })
    })
    return writeStacks(items)
  }

  // The lists a paragraph should be in.
  around (p, b, near, last) {
    const list = (s) => /^<text:list[\s>]/.test(s.open)
    const own = b?.file.stack || null
    if (b && b.bullet === p.bullet && b.depth === p.depth) return own
    if (!p.bullet && !(p.depth && near?.file.stack.length)) return []
    const like = near?.file.stack.filter(list) || []
    const level = near && near.bullet ? Math.max(0, near.file.level + p.depth - near.depth) : p.depth
    const before = (last || []).filter(list)
    const holds = (last || []).filter((s) => !list(s))
    const out = []
    const alike = near?.bullet === p.bullet
    for (let i = 0; i <= level; i++) {
      const go = before[i] && (i < level || alike || before[i].kind === p.bullet)
      if (go) out.push(before[i]); else {
        const { name, xml } = listStyle(p.bullet === 'number' ? 'number' : 'bullet')
        if (!alike && !this.st.lists.has(name)) { this.st.lists.set(name, parseXml(xml)); this.st.add(xml) }
        out.push({ kind: p.bullet, open: alike && like[i] ? like[i].open : alike && like[0] ? '<text:list>' : `<text:list text:style-name="${name}">`, close: '</text:list>' })
      }
      out.push(go && i < level && holds[i] ? holds[i] : { open: '<text:list-item>', close: '</text:list-item>' })
    }
    return out
  }

  // One paragraph's words.
  line (p, b, pool, near, { base, key, was, is }) {
    const own = b?.file.tokens || []
    const shown = own.filter(seen)
    const all = [...shown, ...pool]
    const from = align(all.map((t) => t.key), p.tokens.map((t) => t.key))
    const env = { key, marks: (stack) => { const r = this.d.look(stack, base); return { bold: Boolean(r.bold), italic: Boolean(r.italic), underline: Boolean(r.underline), strike: Boolean(r.strike), code: false, size: r.size, color: r.color || '' } }, same: (x, y) => same({ ...x, code: 0 }, { ...y, code: 0 }) && !y.code, usual: { size: base.size, color: '' } }
    const items = []
    let i = 0
    let last = null
    const until = (t) => { while (i < own.length && own[i] !== t) { if (own[i].key === undefined) items.push(own[i]); i++ } if (own[i] === t) i++ }
    p.tokens.forEach((want, n) => {
      const t = from[n] >= 0 ? all[from[n]] : null
      const to = this.look(want.m, is, this.isDeck)
      if (t) {
        if (from[n] < shown.length) until(t)
        const stays = same(this.look(t.m, was, this.wasDeck), to)
        items.push({ ...t, stack: stays && from[n] < shown.length ? t.stack : this.st.around(t.stack, to, env) })
        last = t
        return
      }
      const nextOwn = from.slice(n + 1).find((x) => x >= 0)
      const model = last || (nextOwn !== undefined ? all[nextOwn] : null) || (near !== b && near?.file.tokens.filter(seen).at(-1)) || null
      items.push({ key: want.key, stack: this.st.around(model?.stack || [], to, env) })
    })
    until(null)
    return { xml: writeStacks(fields(items)), rest: all.slice(Math.max(-1, ...from) + 1) }
  }

  // ---- new boxes ------------------------------------------------------------------------------

  async newBox (e) {
    const { k, ox, oy } = this.d.geo
    const at = (v, o) => fromPx((v - o) / k, 'cm')
    const size = `svg:width="${fromPx(e.w / k, 'cm')}" svg:height="${fromPx(e.h / k, 'cm')}"`
    const a = -(e.rot || 0) * Math.PI / 180
    const [cx, cy] = turned(e.w / 2, e.h / 2, a)
    const where = e.rot ? `draw:transform="rotate (${a}) translate (${at(e.x + e.w / 2 - cx, ox)} ${at(e.y + e.h / 2 - cy, oy)})" ${size}` : `svg:x="${at(e.x, ox)}" svg:y="${at(e.y, oy)}" ${size}`
    if (e.words && !e.text) e = { ...e, text: newText(e.words.split('\n').map((w) => ({ level: 0, tokens: [...w].map((key) => ({ key, m: {} })) }))) }
    if (e.type === 'table') return tableXml(this, e, where)
    if (e.type === 'chart') return newChart(this, e, where)
    if (e.type === 'image' || (e.type === 'kept' && e.src)) {
      const path = await this.d.odf.addPicture(e.src)
      const style = this.st.like('graphic', null, { [GRAPHIC]: { 'draw:fill': 'none', 'draw:stroke': 'none' } })
      return path ? `<draw:frame draw:style-name="${style}" draw:layer="layout" ${where}><draw:image xlink:href="${path}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>${e.alt ? `<svg:desc>${esc(e.alt)}</svg:desc>` : ''}</draw:frame>` : ''
    }
    // A title is a title in the file too, if its master has a look for one.
    const roles = { title: ['title', 'title'], body: ['outline', 'outline1'] }[e.role]
    const place = roles && !this.placed?.has(e.role)
    const parent = place && this.st.get('presentation', `${this.master?.name}-${roles[1]}`) ? `${this.master.name}-${roles[1]}` : null
    if (place) this.placed?.add(e.role)
    const family = parent ? 'presentation' : 'graphic'
    const shape = e.type === 'shape'
    const style = this.st.like(family, parent || (this.st.get('graphic', 'standard') ? 'standard' : null), { [GRAPHIC]: { 'draw:fill': e.fill ? 'solid' : 'none', 'draw:fill-color': e.fill || null, 'draw:stroke': e.stroke ? 'solid' : 'none', 'svg:stroke-color': e.stroke || null, 'svg:stroke-width': e.stroke ? fromPx((e.strokeW || 1) / k, 'cm') : null, ...(e.ends ? this.ends(e.ends) : {}), 'draw:textarea-vertical-align': e.valign || 'top', 'fo:padding-top': '0.08in', 'fo:padding-bottom': '0.08in', 'fo:padding-left': '0.1in', 'fo:padding-right': '0.1in', 'draw:auto-grow-height': 'false', 'draw:auto-grow-width': 'false', 'fo:wrap-option': 'wrap' } })
    const src = { family, style, r: this.d.base(family, style), role: e.role || null, cls: roles?.[0], text: null }
    const next = readText(e.text)
    const said = next.some((p) => p.tokens.length) ? this.paras(next, [], src, { was: e, is: e, redo: true, aligned: true }) : ''
    const words = e.field === 'number' ? said.replace('#', '<text:page-number>&lt;number&gt;</text:page-number>') : said
    const attrs = `${parent ? `presentation:style-name="${style}"` : `draw:style-name="${style}"`} draw:layer="layout" ${where}${place ? ` presentation:class="${roles[0]}"${words ? '' : ' presentation:placeholder="true"'}` : ''}`
    if (!shape) return `<draw:frame ${attrs}><draw:text-box>${words}</draw:text-box></draw:frame>`
    // (A line that goes straight, or in straight pieces, is one in the file too.)
    if (e.shape === 'line' && !e.rot) {
      const [l, r, t, b] = [at(e.x, ox), at(e.x + e.w, ox), at(e.y, oy), at(e.y + e.h, oy)]
      const [h, v] = ['h', 'v'].map((k) => e.flip?.includes(k))
      return `<draw:line ${attrs.replace(where, `svg:x1="${h ? r : l}" svg:y1="${v ? b : t}" svg:x2="${h ? l : r}" svg:y2="${v ? t : b}"`)}>${words}</draw:line>`
    }
    if (isLine(e.shape) && !e.flip && /^[MLHV\d\s.]+$/.test(e.path || '')) {
      const points = cornersOf(e.path).map((p) => p.join(',')).join(' ')
      return `<draw:polyline ${attrs} svg:viewBox="0 0 1000 1000" draw:points="${points}">${words}</draw:polyline>`
    }
    return `<draw:custom-shape ${attrs}>${words || '<text:p/>'}${geometry(e.shape, e.path, e.flip)}</draw:custom-shape>`
  }

  // A line's arrowheads. (What one looks like is said once, for the file.)
  ends (ends) {
    if (ends) this.arrows = true
    const at = (on) => (on ? ARROW : null)
    const [a, b] = [['start', 'both'].includes(ends), ['end', 'both'].includes(ends)]
    return { 'draw:marker-start': at(a), 'draw:marker-start-width': a ? '0.3cm' : null, 'draw:marker-end': at(b), 'draw:marker-end-width': b ? '0.3cm' : null }
  }

  // ---- the deck -----------------------------------------------------------------------------

  // Another font for all of it is said by the styles everything's built on.
  styles () {
    const first = (s) => String(s).split(',')[0].trim().replace(/^["']|["']$/g, '')
    const { odf } = this.d
    const root = kid(odf.stylesRoot, 'office:styles')
    const edits = []
    if (this.arrows && root && !root.empty && !kids(root, 'draw:marker').some((m) => attr(m, 'draw:name') === ARROW)) edits.push({ from: root.from, to: root.from, text: `<draw:marker draw:name="${ARROW}" svg:viewBox="0 0 20 30" svg:d="M10 0l-10 30h20z"/>` })
    for (const s of first(this.wasDeck.font) === first(this.isDeck.font) ? [] : kids(root)) {
      if (!['graphic', 'presentation'].includes(attr(s, 'style:family'))) continue
      const t = kid(s, 'style:text-properties')
      const usual = s.name === 'style:default-style' || attr(s, 'style:name') === 'standard'
      if (!t || (!usual && !attr(t, 'style:font-name') && !attr(t, 'fo:font-family'))) continue
      const to = t.empty ? t.end : t.from
      edits.push({ from: t.start, to, text: withAttrs(odf.styles.slice(t.start, to), { 'style:font-name': null, 'fo:font-family': `'${first(this.isDeck.font)}'` }) })
    }
    if (edits.length) odf.set('styles.xml', splice(odf.styles, edits))
  }
}

// Fields (a page number, a date) go back whole if all of them is still there.
function fields (items) {
  const out = []
  for (let i = 0; i < items.length; i++) {
    const t = items[i]
    if (t.field && t.i === 0 && items.slice(i, i + t.of).every((x, n) => x.field === t.field && x.i === n) && i + t.of <= items.length) { out.push({ xml: t.field, stack: t.stack }); i += t.of - 1 } else out.push(t)
  }
  return out
}

// The steps of a slide's animations that move these.
function steps (page, ids) {
  if (!ids.size) return []
  const cut = new Set()
  const walk = (n) => { for (const k of kids(n)) { if (!k.name.startsWith('anim:')) continue; if (ids.has(attr(k, 'smil:targetElement'))) cut.add(k); else walk(k) } }
  walk(page)
  // (Up through steps that would be left with nothing in them.)
  const list = [...cut].map((n) => { let at = n; while (at.up?.name.startsWith('anim:') && kids(at.up).every((k) => k === at || cut.has(k))) at = at.up; cut.add(at); return at })
  return [...new Set(list)].filter((n) => { for (let u = n.up; u; u = u.up) if (list.includes(u)) return false; return true })
}

// The corners of a path of straight lines.
function cornersOf (path) {
  let at = [0, 0]
  return [...path.matchAll(/([MLHV])([^MLHV]*)/g)].map(([, c, rest]) => { const n = rest.trim().split(/[\s,]+/).map(Number); return (at = c === 'H' ? [n[0], at[1]] : c === 'V' ? [at[0], n[0]] : [n[0], n[1]]) })
}

function geometry (shape, path, flip) {
  const type = TYPES[shape]
  const mirror = `${flip?.includes('h') ? ' draw:mirror-horizontal="true"' : ''}${flip?.includes('v') ? ' draw:mirror-vertical="true"' : ''}`
  const own = path && !type ? enhanced(path) : null
  const made = own || { rect: 'M 0 0 L 1000 0 1000 1000 0 1000 0 0 Z N', ellipse: 'U 500 500 500 500 0 360 Z N', round: 'M 167 0 L 833 0 X 1000 167 L 1000 833 Y 833 1000 L 167 1000 X 0 833 L 0 167 Y 167 0 Z N' }[shape] || (path && enhanced(path)) || 'M 0 0 L 1000 0 1000 1000 0 1000 0 0 Z N'
  return `<draw:enhanced-geometry svg:viewBox="0 0 1000 1000"${mirror} draw:type="${own ? 'non-primitive' : type || 'non-primitive'}" draw:enhanced-path="${made}"/>`
}
// An outline as a custom shape has it, or null if it has more than lines
// and curves.
function enhanced (path) {
  let at = [0, 0]
  let out = ''
  for (const [, c, args] of path.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const n = (args.match(/-?[\d.]+/g) || []).map(Number)
    if (c === 'H') { at = [n[0], at[1]]; out += `L ${at.join(' ')} ` } else if (c === 'V') { at = [at[0], n[0]]; out += `L ${at.join(' ')} ` } else if ('MLCQ'.includes(c)) { at = n.slice(-2); out += `${c} ${n.join(' ')} ` } else if (c === 'Z') out += 'Z '
    else return null
  }
  return `${out}N`
}

