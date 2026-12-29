// Saves a document back into the OpenDocument file it was opened from. The
// file is read again (read.js) and set beside the document as it was then
// (base) and as it is now. Paragraphs nobody touched go back letter for
// letter; in one that was edited, words keep whatever was around them, and
// what looks different gets a style like the one it had. Everything else in
// the file stays as it is.

import { $t } from '@commonplace/words'
import { kids, kid, attr, xmlOf, openTag, withAttrs, withProps, splice, within, esc, parseXml, findAll, align, rising, matchUp, writeText, fromPx, toPx } from '@commonplace/formats/odf'
import { listStyle, writeStacks } from '@commonplace/formats/odf-words'
import { COLUMN_GAP, looksChanged, normalizePage, pageInches, pageLine, readLook } from '../page.js'
import { dataUrlToBuffer, imageType, imageSize } from '@commonplace/formats/image-size'
import { sameMarks } from '../marks.js'
import { partsOf } from '../entries.js'
import { captionsIn, flatten, keyOf, pair, layout, seen, isPara, blankEnd } from '../units.js'
import { CONTENT_FIELD } from '../index.js'
import { Text, INDENT, isList } from './read.js'
import { toMathML } from './math.js'

const TEXT = 'style:text-properties'
const PARA = 'style:paragraph-properties'
const ALIGN = { left: 'start', center: 'center', right: 'end', justify: 'justify' }
const inches = (v) => `${Math.round(v * 10000) / 10000}in`

export async function saveOdt (bytes, base, now) {
  const w = await Text.open(bytes)
  const was = foldBreaks(flatten(base.getXmlFragment(CONTENT_FIELD)))
  const is = foldBreaks(flatten(now.getXmlFragment(CONTENT_FIELD)))
  pair(w.units, was)
  const s = new Save(w)
  s.headings = is.filter((u) => /^h\d$/.test(u.k))
  s.captioned = captionsIn(is)
  const looks = s.restyle(readLook(now))
  const body = await s.compose(is, was, w.parts)
  await s.page(base, now)
  const edits = []
  if (body !== null) edits.push(within(w.body, s.ends(body)))
  const styles = w.styles.edit()
  if (styles) edits.push(styles)
  if (edits.length) w.odf.set('content.xml', splice(w.odf.content, edits))
  if (s.common.length) s.addCommon()
  s.dressStyles(looks)
  return w.odf.changed.size ? w.odf.toBuffer() : bytes
}

// A page break here is a line that starts a page there: the two as one.
export function foldBreaks (units) {
  const out = []
  units.forEach((u, i) => {
    const next = units[i + 1]
    if (u.k === 'break' && next && !next.list && !['table', 'kept', 'break', 'toc'].includes(next.k)) { next.fresh = true; next.said = null } else out.push(u)
  })
  return out
}
export const unfoldBreaks = (units) => units.flatMap((u) => (u.fresh ? [{ k: 'break' }, u] : [u]))

class Save {
  constructor (w) {
    this.w = w
    this.st = w.styles
    this.links = new Map()
    this.common = []
    this.used = new Set() // wrappers written already
  }

  // ---- a place's paragraphs: the text, or a cell ------------------------------------------

  // Its XML, or null if it's as it was.
  async compose (now, was, parts) {
    const real = was.filter((u) => u.file)
    const { match, taken } = matchUp(now, real, keyOf)
    const last = now.at(-1)
    if (now.length && match[now.length - 1] < 0 && !real.some((x) => x.id === last.id) && blankEnd(last, real)) now = now.slice(0, -1) // (the editor's empty last line)
    if (now.length === real.length && now.every((u, n) => match[n] === n && keyOf(u) === keyOf(real[n]))) return null
    const stay = rising(match.slice(0, now.length))
    const stacks = this.stacks(now, now.map((_, n) => real[match[n]] || null), real)
    const kept = new Set(stacks.flat())
    const items = []
    let i = 0
    // (What isn't shown goes where it was, if what's around it is still there.)
    const until = (unit) => { while (i < parts.length && parts[i].unit !== unit) { const p = parts[i++]; if (p.raw !== undefined && p.stack.every((x) => kept.has(x))) items.push(p) } i++ }
    // (What a text begins with, before any of its words, stays first.)
    while (parts[i]?.raw !== undefined && !parts[i].stack.length) items.push(parts[i++])
    let tail = [] // the words cut off the last one, which may be the next
    for (let n = 0; n < now.length; n++) {
      const u = now[n]
      const b = match[n] >= 0 ? real[match[n]] : null
      const next = b && !taken.has(match[n] + 1) ? real[match[n] + 1] : null
      const at = (k) => (match[k] >= 0 ? real[match[k]] : null)
      const { xml, rest } = await this.unit(u, b, { next, tail, before: now[n - 1], beforeWas: at(n - 1), after: now[n + 1], afterWas: at(n + 1) })
      tail = rest || []
      if (stay.has(n)) until(b.file)
      items.push({ text: xml ?? xmlOf(b.file.src.node), stack: stacks[n] })
    }
    until(null)
    return writeStacks(items, this.used)
  }

  // What each one should have around it: its list, its item, its section.
  stacks (now, was, real) {
    const lists = new Map() // a list here -> what's around its lines there
    const before = (stack) => { const i = stack.findIndex(isList); return i < 0 ? stack : stack.slice(0, i) }
    now.forEach((u, n) => {
      const s = was[n]?.file.src.stack
      if (u.list && s && was[n].list?.kind === u.list.kind && was[n].list.depth === u.list.depth && !lists.has(u.list.key)) { const i = s.findLastIndex(isList); lists.set(u.list.key, { list: s[i], prefix: s.slice(0, i) }) }
    })
    const items = new Map()
    let last = real[0] ? before(real[0].file.src.stack) : []
    return now.map((u, n) => {
      const b = was[n]
      const own = b?.file.src.stack
      if (!u.list) return (last = own && (!b.list || !own.some(isList)) ? own : own ? before(own) : before(last))
      const { key, up, kind, item } = u.list
      const known = lists.get(key)
      const prefix = (up && items.get(up)) || known?.prefix || before(last)
      if (!known) lists.set(key, { list: this.newList(u.list), prefix })
      const { list } = lists.get(key)
      let stack = null
      const kin = b?.list && b.list.kind === kind && b.list.depth === u.list.depth && b.list.item === item
      if (kin && (item || own.at(-1) === items.get(key)?.at(-1))) stack = own
      else if (item || !items.has(key)) stack = [...prefix, list, { open: !known && u.list.start > 1 && !items.has(key) ? `<text:list-item text:start-value="${u.list.start}">` : '<text:list-item>', close: '</text:list-item>' }]
      else stack = items.get(key)
      items.set(key, stack)
      last = stack
      return stack
    })
  }

  newList ({ kind }) {
    const { name, xml } = listStyle(kind)
    if (!this.st.lists.has(name)) { this.st.lists.set(name, parseXml(xml)); this.st.add(xml) }
    return { list: true, open: `<text:list text:style-name="${name}">`, close: '</text:list>' }
  }

  // Ends of things (bookmarks, comments, changes) whose beginning is gone,
  // and beginnings whose end is.
  ends (xml) {
    const pairs = new Map()
    const found = [...xml.matchAll(/<(text:bookmark|text:reference-mark|text:change|text:toc-mark|text:user-index-mark|text:alphabetical-index-mark|office:annotation)(-start|-end)?\b([^>]*?)(\/?)>/g)]
    for (const m of found) {
      if (!m[2] && m[1] !== 'office:annotation') continue
      const id = /(?:text:name|text:change-id|text:id|office:name)="([^"]*)"/.exec(m[3])?.[1]
      if (id == null) continue
      const key = `${m[1]} ${id}`
      if (!pairs.has(key)) pairs.set(key, {})
      pairs.get(key)[m[2] === '-end' ? 'end' : 'start'] = m
    }
    const cut = []
    for (const { start, end } of pairs.values()) { const m = start && end ? null : end || (start[2] ? start : null); if (m) cut.push({ from: m.index, to: m.index + m[0].length, text: '' }) }
    return cut.length ? splice(xml, cut.sort((a, b) => a.from - b.from)) : xml
  }

  // One unit's XML: null if it's as it was.
  async unit (u, b, near) {
    if (b && keyOf(u) === keyOf(b)) return { xml: null }
    if (u.k === 'table') return { xml: b?.k === 'table' ? await this.table(u, b) : await this.newTable(u) }
    if (u.k === 'kept') { const t = this.w.things.get(u.attrs.ref); return { xml: t?.block ? t.xml : `<text:p>${t ? t.xml : writeText(u.attrs.label || '')}</text:p>` } }
    if (u.k === 'toc') return { xml: this.line($t('Contents'), { [TEXT]: { 'fo:font-weight': 'bold', 'fo:font-size': '14pt' } }) + this.headings.map((h) => this.line(h.tokens.map((t) => (t.atom ? '' : t.key)).join('') || $t('Untitled heading'), Number(h.k[1]) > 1 ? { [PARA]: { 'fo:margin-left': `${(Number(h.k[1]) - 1) * 0.25}in` } } : null)).join('') }
    const { name, extra } = this.props(u, b, near)
    const f = b && isPara(b) ? b.file.src : null
    const tag = u.k[0] === 'h' && u.k !== 'hr' ? 'text:h' : 'text:p'
    // (Its own number of a heading is finer than what's shown: 4 is under 3.)
    const level = tag === 'text:h' ? (b?.k === u.k && attr(b.file.src.node, 'text:outline-level')) || u.k[1] : null
    const open = withAttrs((b ? openTag(b.file.src.node) : '<text:p>').replace(/^<text:[ph]\b/, `<${tag}`), { 'text:style-name': name, 'text:outline-level': level, ...(b ? {} : { 'xml:id': null, 'text:id': null }), ...(tag === 'text:p' ? { 'text:is-list-header': null, 'text:restart-numbering': null, 'text:start-value': null } : {}) })
    const wrap = (inner) => ({ xml: `${open}${inner}</${tag}>` })
    if (u.k === 'hr') return wrap('')
    if (u.k === 'break') return wrap('')
    if (u.k === 'math') return wrap(await this.math(u.latex, true))
    if (u.k === 'image') return wrap(b?.k === 'image' && u.image.src === b.image.src ? this.resized(b.file.src.node, u.image, b.image) : await this.picture(u.image))
    const own = f ? b.file.tokens : []
    const pool = near.next && isPara(near.next) ? near.next.file.tokens.filter(seen) : near.tail && !b ? near.tail : []
    const hint = !b && near.beforeWas && isPara(near.beforeWas) && near.before.k === u.k ? near.beforeWas.file.tokens.filter(seen).at(-1) : null
    const { xml, rest } = await this.inline(u, own, pool, hint, { style: this.para(name, extra), look: this.w.look[u.k] || this.w.look.p })
    return { ...wrap(xml), rest }
  }

  line (text, patch) { return `<text:p text:style-name="${patch ? this.st.like('paragraph', this.normal(), patch) : this.normal()}">${writeText(text)}</text:p>` }
  normal () { return this.st.get('paragraph', 'Standard') ? 'Standard' : null }
  para (name) { return this.st.para(name) }

  // ---- how a paragraph is set -------------------------------------------------------------

  props (u, b, { before, beforeWas, after, afterWas }) {
    // A new paragraph is set like the one it follows, if it's the same kind.
    const alike = (x) => x && x.k === u.k && x.quote === u.quote && Boolean(x.list?.item) === Boolean(u.list?.item)
    const like = b?.file.src.style ? b : alike(before) && beforeWas?.file.src.style ? beforeWas : alike(after) && afterWas?.file.src.style ? afterWas : null
    let name = like ? like.file.src.name : null
    let was = like || { k: 'p', align: null, indent: 0, first: 0, line: null, quote: false, list: null }
    const first = !b
    if (u.k !== was.k || u.quote !== was.quote || !like) {
      name = /^h\d$/.test(u.k) ? this.style(u.k) : u.k === 'code' ? this.style('code') : u.quote ? this.style('quote') : u.k === 'hr' ? this.style('hr') : this.normal()
      const p = this.st.para(name).p
      was = { ...was, align: p.align && p.align !== 'left' ? p.align : null, indent: Math.round((p.left || 0) / INDENT), first: p.first > 3.5 ? 1 : 0, line: null }
      if (u.quote) was.indent = u.indent // (the style's own)
    }
    const p = this.st.para(name).p
    const set = {}
    if ((u.align || null) !== (was.align || null) && u.k !== 'hr') { set['fo:text-align'] = ALIGN[u.align || 'left']; set['style:justify-single-word'] = null }
    if (!u.list && !was.list && u.k !== 'hr') {
      if (u.indent !== was.indent) set['fo:margin-left'] = `${Math.round(Math.max(0, (p.left || 0) + (u.indent - was.indent) * INDENT) / 72 * 10000) / 10000}in`
      if (u.first !== was.first) set['fo:text-indent'] = u.first ? '0.5in' : '0in'
    } else if (was.list && !u.list && this.st.para(name).p.left) set['fo:margin-left'] = `${u.indent * 0.5}in`
    if ((u.line ?? null) !== (was.line ?? null) && u.k !== 'hr') set['fo:line-height'] = `${Math.round((u.line ?? (this.w.look[u.k] || this.w.look.p).line) * 100)}%`
    const fresh = Boolean(u.fresh || u.k === 'break')
    if (fresh !== Boolean(p.fresh)) set['fo:break-before'] = fresh ? 'page' : 'auto'
    const attrs = {}
    // (A style can begin a page of another kind: not for a second one.)
    if ((first || !fresh) && this.st.chain('paragraph', name).some((s) => attr(s, 'style:master-page-name'))) attrs['style:master-page-name'] = first || b.fresh ? '' : undefined
    if (attrs['style:master-page-name'] === undefined) delete attrs['style:master-page-name']
    if (Object.keys(set).length || Object.keys(attrs).length) name = this.st.like('paragraph', name, Object.keys(set).length ? { [PARA]: set } : {}, attrs)
    return { name }
  }

  // The style for a kind of paragraph, added to the file if it has none.
  style (k) {
    const have = this.st.named(k)
    if (have) return have
    const look = this.w.look[k]
    const [id, shown] = { quote: ['Quotations', null], code: ['Preformatted_20_Text', 'Preformatted Text'], hr: ['Horizontal_20_Line', 'Horizontal Line'] }[k] || [`Heading_20_${k[1]}`, `Heading ${k[1]}`]
    const body = {
      quote: `<${PARA} fo:margin-left="0.4in" fo:margin-right="0.4in" fo:border-left="1.5pt solid #a9b8da" fo:padding-left="0.12in"/>`,
      code: `<${PARA} fo:margin-top="0in" fo:margin-bottom="0in" fo:background-color="#f3f4f6"/><${TEXT} fo:font-family="'Courier New'" fo:font-size="10pt"/>`,
      hr: `<${PARA} fo:margin-top="0in" fo:margin-bottom="0.15in" fo:border-bottom="0.5pt solid #c9cdd5" fo:padding="0in"/><${TEXT} fo:font-size="6pt"/>`
    }[k] || `<${PARA} fo:margin-top="${look.before}pt" fo:margin-bottom="${look.after}pt" fo:keep-with-next="always"/><${TEXT} fo:font-family="'${look.font}'" fo:font-size="${look.size}pt" fo:font-weight="${look.bold ? 'bold' : 'normal'}" fo:font-style="${look.italic ? 'italic' : 'normal'}"${look.color ? ` fo:color="#${look.color.toLowerCase()}"` : ''}/>`
    const xml = `<style:style style:name="${id}"${shown ? ` style:display-name="${shown}"` : ''} style:family="paragraph"${this.normal() ? ' style:parent-style-name="Standard" style:next-style-name="Standard"' : ''}${/^h\d$/.test(k) ? ` style:default-outline-level="${k[1]}"` : ''}>${body}</style:style>`
    this.common.push(xml)
    const node = parseXml(xml)
    node.common = true
    this.st.by.set(`paragraph:${id}`, node)
    return id
  }

  // Kinds of paragraph made to look different here. (A heading that has no
  // style yet gets one that says so.)
  restyle (look) {
    const changed = looksChanged(this.w.look, look).map((x) => x.k)
    if (changed.length) this.w.look = look
    return changed.includes('p') ? ['p', ...['h1', 'h2', 'h3'].filter((k) => this.st.named(k))] : changed.filter((k) => this.style(k))
  }

  // Says how they look in the file's own styles.
  dressStyles (kinds) {
    if (!kinds.length) return
    const { odf } = this.w
    let xml = odf.stylesNow || odf.styles
    for (const k of kinds) {
      const l = this.w.look[k]
      const all = kids(kid(parseXml(xml), 'office:styles'))
      const name = k === 'p' ? this.normal() : this.st.named(k)
      const node = all.find((n) => n.name === 'style:style' && attr(n, 'style:family') === 'paragraph' && attr(n, 'style:name') === name) || (k === 'p' && all.find((n) => n.name === 'style:default-style' && attr(n, 'style:family') === 'paragraph'))
      if (!node) continue
      const props = {
        [PARA]: { 'fo:margin': null, 'fo:margin-top': `${l.before}pt`, 'fo:margin-bottom': `${l.after}pt`, 'fo:line-height': `${Math.round(l.line * 100)}%` },
        [TEXT]: { 'style:font-name': null, 'fo:font-family': `'${l.font}'`, 'fo:font-size': `${l.size}pt`, 'fo:font-weight': l.bold ? 'bold' : 'normal', 'fo:font-style': l.italic ? 'italic' : 'normal', 'fo:color': `#${(l.color || '000000').toLowerCase()}`, 'style:use-window-font-color': l.color ? null : 'true' }
      }
      const part = (tag) => { const own = kid(node, tag); return withAttrs(own ? xmlOf(own) : `<${tag}/>`, props[tag]) }
      const rest = kids(node).filter((n) => n.name !== PARA && n.name !== TEXT)
      xml = splice(xml, [{ from: node.start, to: node.end, text: `${openTag(node)}${part(PARA)}${part(TEXT)}${rest.map(xmlOf).join('')}</${node.name}>` }])
    }
    odf.stylesNow = xml
    odf.set('styles.xml', xml)
  }

  addCommon () {
    const { odf } = this.w
    const at = kid(parseXml(odf.stylesNow || odf.styles), 'office:styles')
    const xml = odf.stylesNow || odf.styles
    odf.set('styles.xml', at.empty ? `${xml.slice(0, at.start)}${openTag(at)}${this.common.join('')}</office:styles>${xml.slice(at.end)}` : xml.slice(0, at.to) + this.common.join('') + xml.slice(at.to))
  }

  // ---- words -------------------------------------------------------------------------------

  async inline (u, own, pool, hint, src) {
    const shown = own.filter(seen)
    const all = [...shown, ...pool]
    const from = align(all.map((t) => t.key), u.tokens.map((t) => t.key))
    const items = []
    let i = 0
    let last = null
    const until = (t) => { while (i < own.length && own[i] !== t) { if (own[i].key === undefined) items.push(own[i]); i++ } if (own[i] === t) i++ }
    const spare = shown.filter((t, n) => t.note && !from.includes(n)) // (footnotes reworded)
    const marks = (stack) => this.w.marks(stack, src)
    const env = { key: src.style.style, marks, same: sameMarks, usual: src.look }
    for (let n = 0; n < u.tokens.length; n++) {
      const want = u.tokens[n]
      let t = from[n] >= 0 ? all[from[n]] : null
      if (t) {
        if (from[n] < shown.length) until(t)
        last = t
      } else {
        // New: like what's before it, or after.
        const nextOwn = from.slice(n + 1).find((x) => x >= 0)
        const model = last || (nextOwn !== undefined ? all[nextOwn] : null) || shown[0] || hint
        t = await this.fresh(want, spare)
        t.stack = (model?.stack || []).filter((s) => !s.href || s.href === want.m.link)
      }
      const plain = t.xml !== undefined && !(t.atom?.type === 'kept' && t.atom.attrs.kind === 'field')
      const stack = this.around(t.stack, plain ? { ...marks(t.stack), link: want.m.link ?? (t.atom ? marks(t.stack).link : undefined) } : want.m, env)
      items.push({ ...t, stack })
    }
    until(null)
    const lastSeen = Math.max(-1, ...from)
    return { xml: writeStacks(items, this.used), rest: all.slice(lastSeen + 1) }
  }

  async fresh (want, spare) {
    if (!want.atom) return { key: want.key }
    const a = want.atom.attrs
    if (want.atom.type === 'footnote') return { key: want.key, xml: this.footnote(a.text || '', spare.shift()) }
    if (want.atom.type === 'inlineMath') return { key: want.key, xml: await this.math(a.latex, false) }
    if (want.atom.type === 'kept') {
      const t = this.w.things.get(a.ref)
      if (t && !t.block) return { key: want.key, xml: t.xml }
      if (a.kind === 'picture' && a.src) return { key: want.key, xml: await this.picture({ src: a.src, alt: a.label, width: Number(a.width), height: Number(a.height) }) }
      return { key: want.key, xml: a.kind === 'thing' ? '' : writeText(a.label || '') }
    }
    if (want.atom.type === 'chip' && a.kind === 'number') { const { series, id } = partsOf(a.ref); return { key: want.key, xml: `<text:sequence text:ref-name="${esc(id)}" text:name="${esc(series)}" text:formula="ooow:${esc(series)}+1" style:num-format="1">${esc(a.label)}</text:sequence>` } }
    if (want.atom.type === 'chip' && a.kind === 'see' && this.captioned.has(a.ref)) return { key: want.key, xml: `<text:sequence-ref text:reference-format="value" text:ref-name="${esc(a.ref)}">${esc(a.label)}</text:sequence-ref>` }
    return { key: want.key, xml: writeText(a.label || '') }
  }

  // What should be around some text for it to say and look as `to` does.
  around (stack, to, env) {
    const link = to.link || null
    let out = stack
    if ((stack.find((s) => s.href)?.href || null) !== link) {
      out = stack.filter((s) => s.href === undefined)
      if (link) {
        if (!this.links.has(link)) this.links.set(link, { href: link, open: `<text:a xlink:type="simple" xlink:href="${esc(link)}">`, close: '</text:a>' })
        out = [this.links.get(link), ...out]
      }
    }
    return this.st.around(out, to, env)
  }

  // ---- pictures, notes, equations -----------------------------------------------------------

  room () { const s = this.w.setup; return Math.round((pageInches(s).width - s.margins.left - s.margins.right) * 96) }

  async picture ({ src, alt, width, height }) {
    const file = dataUrlToBuffer(src)
    const path = file && await this.w.odf.addPicture(src)
    if (!path) return writeText(alt || '')
    const natural = (imageType(file.data) && imageSize(file.data)) || { width: 400, height: 300 }
    let w = width || natural.width
    let h = height || Math.round(w * natural.height / natural.width)
    const room = this.room()
    if (w > room) { h = Math.round(h * room / w); w = room }
    return `<draw:frame text:anchor-type="as-char" svg:width="${inches(w / 96)}" svg:height="${inches(h / 96)}"><draw:image xlink:href="${path}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>${alt ? `<svg:desc>${esc(alt)}</svg:desc>` : ''}</draw:frame>`
  }

  // The same picture at another size, or with other words for it.
  resized (p, now, was) {
    const inside = p.src.slice(p.from, p.to)
    const frame = findAll(p, 'draw:frame').find((f) => kid(f, 'draw:image'))
    const size = (n, a, b) => { const v = attr(frame, n); return a && b && a !== b && toPx(v) ? { [n]: fromPx(toPx(v) * a / b, v) } : {} }
    const edits = [{ from: frame.start, to: frame.from, text: withAttrs(openTag(frame), { ...size('svg:width', now.width, was.width), ...size('svg:height', now.height || (now.width && was.width && was.height * now.width / was.width), was.height), ...(now.width !== was.width ? { 'style:rel-width': null, 'style:rel-height': null } : {}) }) }]
    if (now.alt !== was.alt) {
      for (const n of kids(frame, 'svg:title').concat(kids(frame, 'svg:desc'))) edits.push({ from: n.start, to: n.end, text: '' })
      edits.push({ from: frame.to, to: frame.to, text: now.alt ? `<svg:desc>${esc(now.alt)}</svg:desc>` : '' })
    }
    return edits.length ? splice(p.src, edits, p.from, p.to) : inside
  }

  footnote (text, was) {
    const lines = text.split('\n')
    if (was) {
      const body = kid(was.note, 'text:note-body')
      const p = kids(body)[0]
      const open = p ? openTag(p) : '<text:p>'
      return splice(was.note.src, [{ from: body.from, to: body.to, text: lines.map((l) => `${open}${writeText(l)}</${p?.name || 'text:p'}>`).join('') }], was.note.start, was.note.end)
    }
    this.notes = (this.notes || 0) + 1
    const style = this.st.get('paragraph', 'Footnote') ? ' text:style-name="Footnote"' : ''
    return `<text:note text:id="cpn${this.notes}" text:note-class="footnote"><text:note-citation>${this.notes}</text:note-citation><text:note-body>${lines.map((l) => `<text:p${style}>${writeText(l)}</text:p>`).join('')}</text:note-body></text:note>`
  }

  async math (latex, display) {
    const { odf } = this.w
    const xml = toMathML(latex, display)
    if (!xml) return writeText(latex)
    let n = 1
    while (odf.has(`Formula ${n}/content.xml`)) n++
    await odf.addObject(`Formula ${n}`, 'application/vnd.oasis.opendocument.formula', `<?xml version="1.0" encoding="UTF-8"?>\n${xml}`)
    return `<draw:frame text:anchor-type="as-char"><draw:object xlink:href="./Formula ${n}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame>`
  }

  // ---- tables -------------------------------------------------------------------------------

  async cell (c, b) {
    const xml = await this.compose(c.units, b.units, b.file.parts)
    return xml ?? b.file.src.node.src.slice(b.file.src.node.from, b.file.src.node.to)
  }

  async table (u, b) {
    const shape = (t) => JSON.stringify(t.rows.map((r) => [r.id, r.header, r.cells.map((c) => [c.id, c.colspan, c.rowspan])]))
    if (shape(u) !== shape(b)) return this.reshaped(u, b)
    const edits = []
    for (const [i, r] of u.rows.entries()) {
      for (const [j, c] of r.cells.entries()) {
        const o = b.rows[i].cells[j]
        if (c.units.map(keyOf).join() !== o.units.map(keyOf).join()) edits.push(within(o.file.src.node, await this.cell(c, o)))
      }
    }
    return splice(this.w.odf.content, edits, b.file.src.node.start, b.file.src.node.end)
  }

  // Rows, columns or merged cells are different: the table is put together
  // again from the rows and cells it had.
  async reshaped (u, b) {
    const { node, cols } = b.file.src
    const rows = new Map(b.rows.map((r) => [r.id, r]))
    const cells = new Map(b.rows.flatMap((r) => r.cells.map((c) => [c.id, c])))
    const { grid, width } = layout(u)
    const from = Array.from({ length: width }, (_, c) => {
      for (const row of grid) { const at = row[c]; const o = at && cells.get(at.cell.id); if (o && o.colspan === at.cell.colspan) return o.file.col + (c - at.col) }
      return -1
    })
    const same = width === b.file.src.width && from.every((f, c) => f === c)
    const inside = kids(node)
    let out = openTag(node)
    if (same) out += inside.filter((k) => /^table:table-(columns?|header-columns|column-group)$/.test(k.name)).map(xmlOf).join('')
    else {
      // New columns are as wide as they are on average; all of them
      // together as wide as before.
      const size = (n) => toPx(this.st.value('table-column', attr(n, 'table:style-name'), 'style:table-column-properties', 'style:column-width'))
      const old = cols.map(size)
      const total = old.every(Boolean) && old.reduce((x, y) => x + y, 0)
      const sizes = from.map((f) => (f >= 0 && old[f]) || (total || this.room()) / width)
      const sum = sizes.reduce((x, y) => x + y, 0)
      out += sizes.map((x, c) => `<table:table-column table:style-name="${esc(this.st.like('table-column', attr(cols[Math.max(0, from[c])], 'table:style-name'), { 'style:table-column-properties': { 'style:column-width': fromPx(x * (total || this.room()) / sum), 'style:rel-column-width': null } }))}"/>`).join('')
    }
    let model = null // the row a new one is like
    let header = false
    for (const [i, r] of u.rows.entries()) {
      const o = rows.get(r.id)
      model = o || model || b.rows[0]
      if (r.header !== header && (header || i === 0)) { out += r.header ? '<table:table-header-rows>' : '</table:table-header-rows>'; header = r.header }
      out += o ? openTag(o.file.src.node) : withAttrs(openTag(model.file.src.node), { 'xml:id': null })
      for (let c = 0; c < width; c++) {
        const at = grid[i][c]
        if (at && (at.row !== i || at.col !== c)) { out += '<table:covered-table-cell/>'; continue }
        const was = at && cells.get(at.cell.id)
        const side = at && r.cells[r.cells.indexOf(at.cell) - 1]
        const like = was || (from[c] >= 0 && model.cells.find((x) => x.file.col === from[c])) || (side && cells.get(side.id)) || model.cells[0]
        const { colspan = 1, rowspan = 1 } = at?.cell || {}
        const open = withAttrs(openTag(like.file.src.node), { 'table:number-columns-spanned': colspan > 1 || rowspan > 1 ? colspan : null, 'table:number-rows-spanned': colspan > 1 || rowspan > 1 ? rowspan : null, ...(was ? {} : { 'xml:id': null, 'table:formula': null, 'office:value': null, 'office:date-value': null, 'office:time-value': null, 'office:boolean-value': null, 'office:value-type': 'string' }) })
        out += `${open}${was ? await this.cell(at.cell, was) : (at && await this.compose(at.cell.units, [], [])) || '<text:p/>'}</table:table-cell>`
      }
      out += '</table:table-row>'
    }
    return `${out}${header ? '</table:table-header-rows>' : ''}</table:table>`
  }

  async newTable (u) {
    const { grid, width, shares } = layout(u)
    const names = new Set([...this.w.odf.content.matchAll(/table:name="([^"]*)"/g)].map((m) => m[1]))
    let n = this.tables || 1
    while (names.has(`Table${n}`)) n++
    this.tables = n + 1
    const room = this.room()
    const line = '0.5pt solid #a6a6a6'
    const cell = this.st.like('table-cell', null, { 'style:table-cell-properties': { 'fo:padding': '0.05in', 'fo:border': line } })
    const top = this.st.like('table-cell', null, { 'style:table-cell-properties': { 'fo:padding': '0.05in', 'fo:border': line, 'fo:background-color': '#f1f2f5' } })
    let out = `<table:table table:name="Table${n}" table:style-name="${this.st.like('table', null, { 'style:table-properties': { 'style:width': fromPx(room), 'table:align': 'margins' } })}">${shares.map((x) => `<table:table-column table:style-name="${this.st.like('table-column', null, { 'style:table-column-properties': { 'style:column-width': fromPx(room * x) } })}"/>`).join('')}`
    let header = false
    for (const [i, r] of u.rows.entries()) {
      if (r.header !== header && (header || i === 0)) { out += r.header ? '<table:table-header-rows>' : '</table:table-header-rows>'; header = r.header }
      out += '<table:table-row>'
      for (let c = 0; c < width; c++) {
        const at = grid[i][c]
        if (at && (at.row !== i || at.col !== c)) { out += '<table:covered-table-cell/>'; continue }
        const { colspan = 1, rowspan = 1, units = [] } = at?.cell || {}
        out += `<table:table-cell table:style-name="${r.header ? top : cell}" office:value-type="string"${colspan > 1 || rowspan > 1 ? ` table:number-columns-spanned="${colspan}" table:number-rows-spanned="${rowspan}"` : ''}>${await this.compose(units, [], []) || '<text:p/>'}</table:table-cell>`
      }
      out += '</table:table-row>'
    }
    return `${out}${header ? '</table:table-header-rows>' : ''}</table:table>`
  }

  // ---- the page -------------------------------------------------------------------------

  async page (base, now) {
    const read = (d) => normalizePage(d.getMap('page').get('setup'))
    const was = read(base)
    const is = read(now)
    if (JSON.stringify(was) === JSON.stringify(is)) return
    const { odf } = this.w
    const { master, layout } = this.w.pageParts()
    if (!master || !layout) return
    const edits = []
    const props = kid(layout, 'style:page-layout-properties')
    const patch = {}
    if (was.size !== is.size || was.orientation !== is.orientation) { const { width, height } = pageInches(is); Object.assign(patch, { 'fo:page-width': inches(width), 'fo:page-height': inches(height), 'style:print-orientation': is.orientation }) }
    const sides = ['top', 'right', 'bottom', 'left']
    if (sides.some((k) => was.margins[k] !== is.margins[k])) {
      const all = attr(props, 'fo:margin')
      for (const k of sides) if (was.margins[k] !== is.margins[k]) patch[`fo:margin-${k}`] = inches(is.margins[k]); else if (all) patch[`fo:margin-${k}`] ??= attr(props, `fo:margin-${k}`) || all
      if (all) patch['fo:margin'] = null
    }
    const columns = was.columns !== is.columns
    if (props && (Object.keys(patch).length || columns)) {
      const made = columns ? withProps(xmlOf(props), 'style:page-layout-properties', ['style:background-image', 'style:columns', 'style:footnote-sep'], { 'style:columns': is.columns > 1 ? `<style:columns fo:column-count="${is.columns}" fo:column-gap="${COLUMN_GAP}in"/>` : null }) : null
      const whole = made ?? xmlOf(props)
      edits.push({ from: props.start, to: props.end, text: whole ? whole.replace(/^<[^>]*>/, (tag) => withAttrs(tag, patch)) : withAttrs('<style:page-layout-properties/>', patch) })
    }
    const lines = {}
    for (const kind of ['header', 'footer']) {
      const name = `style:${kind}`
      if (was[kind] !== is[kind]) lines[name] = this.pageLine(kid(master, name), kind, is[kind])
      if (was.first?.[kind] === is.first?.[kind] && Boolean(was.first) === Boolean(is.first)) continue
      // (A first page's own goes with one for the rest, if only an empty one.)
      if (is.first && !kid(master, name) && !lines[name]) lines[name] = `<${name}><text:p/></${name}>`
      lines[`${name}-first`] = is.first ? this.pageLine(kid(master, `${name}-first`), `${kind}-first`, is.first[kind]) || `<${name}-first><text:p/></${name}-first>` : null
    }
    const { width } = pageInches(is)
    const across = width - is.margins.left - is.margins.right
    const auto = kid(odf.stylesRoot, 'office:automatic-styles')
    const styles = (Object.values(lines).join('').match(/text:style-name="cp(Middle|Across)"/g) || []).length
      ? `<style:style style:name="cpMiddle" style:family="paragraph"><style:paragraph-properties fo:text-align="center"/></style:style><style:style style:name="cpAcross" style:family="paragraph"><style:paragraph-properties fo:text-align="start"><style:tab-stops><style:tab-stop style:position="${inches(across / 2)}" style:type="center"/><style:tab-stop style:position="${inches(across)}" style:type="right"/></style:tab-stops></style:paragraph-properties></style:style>`
      : ''
    if (styles && auto) {
      const old = kids(auto, 'style:style').filter((s) => /^cp(Middle|Across)$/.test(attr(s, 'style:name')))
      for (const s of old) edits.push({ from: s.start, to: s.end, text: '' })
      edits.push(auto.empty ? { from: auto.start, to: auto.end, text: `<office:automatic-styles>${styles}</office:automatic-styles>` } : { from: auto.to, to: auto.to, text: styles })
    }
    if (Object.keys(lines).length) edits.push({ from: master.start, to: master.end, text: withProps(xmlOf(master), 'style:master-page', ['style:header', 'style:header-left', 'style:header-first', 'style:footer', 'style:footer-left', 'style:footer-first'], lines) })
    if (!edits.length) return
    odf.stylesNow = splice(odf.styles, edits)
    odf.set('styles.xml', odf.stylesNow)
  }

  pageLine (old, kind, text) {
    if (!text) return null
    const said = pageLine(text).map((x) => (typeof x === 'string' ? x.split('\t').map((w) => (w ? writeText(w, { start: false }) : '')).join('<text:tab/>') : { page: '<text:page-number text:select-page="current">1</text:page-number>', pages: '<text:page-count>1</text:page-count>', title: '<text:title/>', date: '<text:date/>' }[x.field])).join('')
    return `${old ? openTag(old) : `<style:${kind}>`}<text:p text:style-name="${text.includes('\t') ? 'cpAcross' : 'cpMiddle'}">${said}</text:p></style:${kind}>`
  }
}
