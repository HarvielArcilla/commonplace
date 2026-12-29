// Reads an OpenDocument text file as units (units.js), each knowing the
// piece of the file it came from and what's around it there: a list, an
// item of it, a section. Saving (save.js) reads the file the same way
// again, and puts back every unit nobody changed as it was.
//
//   wrapper { node, open, close }    what's around something, in the file:
//                                    a "stack" is these, outermost first
//   part    { unit | raw, stack }    all that's in a place, in order: raw
//                                    is what isn't shown

import { $t } from '@commonplace/words'
import crypto from 'node:crypto'
import { Odf, attr, kid, kids, find, findAll, textOf, xmlOf, readText, toPx } from '@commonplace/formats/odf'
import { wrapper, readTokens } from '@commonplace/formats/odf-words'
import { normalizePage, PAGE_SIZES, placed } from '../page.js'
import { marksOf } from '../marks.js'
import { numberRef } from '../entries.js'
import { blank, chipKey, seen, spanned } from '../units.js'
import { TextStyles } from './styles.js'
import { toLatex } from './math.js'

const MAX_PICTURES = 80 * 1024 * 1024
export const INDENT = 36 // a step, in points: half an inch
const AROUND = new Set('text:section text:list text:list-item text:list-header text:table-of-content text:illustration-index text:table-index text:object-index text:user-index text:alphabetical-index text:bibliography text:index-body text:index-title'.split(' '))
const OBJECTS = { chart: [$t('Chart'), $t('charts')], drawing: [$t('Drawing'), $t('drawings')], object: [$t('Embedded object'), $t('embedded objects')], box: [$t('Text box'), $t('text boxes')] }
const px = (v) => Math.round(toPx(v)) || null
export const refOf = (xml) => crypto.createHash('sha256').update(xml).digest('hex').slice(0, 16)
export const isList = (w) => w.node ? w.node.name === 'text:list' : Boolean(w.list)

export class Text {
  static async open (bytes) {
    const w = new Text()
    w.odf = await Odf.open(bytes, 'odt')
    w.body = kid(w.odf.body, 'office:text')
    if (!w.body) throw new Error($t('This isn’t a text document commonplace can read.'))
    w.styles = new TextStyles(w.odf)
    w.look = w.styles.look()
    w.left = new Set()
    w.things = new Map() // ref -> its XML
    w.pictures = new Map()
    w.maths = new Map()
    await w.load()
    w.setup = w.page()
    w.parts = w.read(w.body)
    w.units = w.parts.filter((p) => p.unit).map((p) => p.unit)
    if (find(w.body, 'text:tracked-changes') && find(w.body, 'text:changed-region')) w.left.add($t('tracked changes (shown as if accepted)'))
    if (find(w.body, 'office:annotation')) w.left.add('comments')
    return w
  }

  // Pictures and equations, which are files of their own.
  async load () {
    let total = 0
    for (const n of findAll(this.body, 'draw:image')) {
      const href = attr(n, 'xlink:href')
      if (!href || this.pictures.has(href)) continue
      const src = await this.odf.picture(href)
      total += src?.length || 0
      this.pictures.set(href, total < MAX_PICTURES ? src : null)
    }
    for (const n of findAll(this.body, 'draw:object')) {
      const href = (attr(n, 'xlink:href') || '').replace(/^\.\//, '')
      if (!href || this.maths.has(href)) continue
      const xml = await this.odf.text(`${href}/content.xml`)
      const root = xml && /<(?:[\w-]+:)?math\b/.exec(xml.slice(0, 5000)) ? toLatex(xml) : null
      this.maths.set(href, { latex: root, kind: root ? 'math' : /<office:chart\b/.test(xml || '') ? 'chart' : 'object' })
    }
  }

  // ---- blocks -------------------------------------------------------------------------

  // What's inside something that holds paragraphs (the text, a cell).
  read (holder) {
    const out = []
    let roots = 0
    const walk = (node, stack, list) => {
      let at = node.from
      const gap = (to) => { const raw = node.src.slice(at, to); if (raw) out.push({ raw, stack, blank: !raw.trim() }) }
      for (const n of kids(node)) {
        gap(n.start)
        at = n.end
        if (AROUND.has(n.name) && !n.empty) {
          const inside = [...stack, wrapper(n)]
          if (n.name === 'text:list') {
            const style = attr(n, 'text:style-name') || list?.style || null
            const depth = list ? list.depth + 1 : 0
            const own = this.styles.level(style, depth)
            walk(n, inside, { style, depth, num: list ? list.num : attr(n, 'text:continue-numbering') === 'true' && roots ? String(roots) : String(++roots), kind: own?.kind || null, start: own?.start ?? 1 })
          } else walk(n, inside, n.name === 'text:list-item' && list ? { ...list, item: { begun: false, start: Number(attr(n, 'text:start-value')) || null } } : n.name === 'text:list-header' && list ? { ...list, kind: null } : list)
          continue
        }
        const unit = this.block(n, list)
        out.push(unit ? { unit, stack } : { raw: xmlOf(n), stack })
        if (unit) unit.src.stack = stack
      }
      gap(node.to)
    }
    walk(holder, [], null)
    return out
  }

  block (n, list) {
    if (n.name === 'text:p' || n.name === 'text:h') return this.paragraph(n, list)
    if (n.name === 'table:table') return this.inList(this.table(n), list)
    if (n.name.startsWith('draw:') || n.name === 'text:numbered-paragraph') { const { kind, label, src, width, height } = n.name.startsWith('draw:') ? this.drawing(n) : { kind: 'thing', label: readText(n) }; return this.keptBlock(n, label, kind, { src, width, height }) }
    return null
  }

  // (A table or a picture in a list item, after its first line.)
  inList (u, list) {
    if (list?.kind && list.item?.begun) u.list = { kind: list.kind, start: list.start, item: false }
    Object.assign(u.src, { num: list?.num, ilvl: list?.depth })
    return u
  }

  keptBlock (node, label, kind = 'thing', more = {}) {
    const xml = xmlOf(node)
    const ref = refOf(xml)
    this.things.set(ref, { xml, block: true })
    return { ...blank(), filler: undefined, k: 'kept', attrs: { ref, kind, label, ...(more.src ? more : {}) }, src: { node } }
  }

  paragraph (p, list) {
    const name = attr(p, 'text:style-name')
    const style = this.styles.para(name)
    const src = { node: p, name, style }
    const u = { ...blank(), filler: undefined, k: ['quote', 'hr'].includes(style.kind) ? 'p' : style.kind, quote: style.kind === 'quote', src }
    if (p.name === 'text:h') { u.k = `h${Math.min(3, Number(attr(p, 'text:outline-level')) || 1)}`; u.quote = false }
    const { align, left = 0, first = 0 } = style.p
    if (align && align !== 'left') u.align = align
    if (list?.kind && u.k === 'p' && !u.quote) {
      Object.assign(src, { num: list.num, ilvl: list.depth })
      const { item } = list
      u.list = { kind: list.kind, start: item?.start ?? list.start, item: !item?.begun }
      if (item) item.begun = true
    } else if (!list) {
      u.indent = Math.max(0, Math.min(8, Math.round(left / INDENT)))
      u.first = first > 3.5 ? 1 : 0
      // (A page break is a paragraph that starts a page.)
      if (style.p.fresh) u.fresh = true
    }
    src.look = this.look[u.k] || this.look.p
    if (style.p.line && Math.abs(style.p.line - src.look.line) > 0.011) u.line = Math.round(style.p.line * 100) / 100
    u.tokens = this.tokens(p, src)
    const shown = u.tokens.filter(seen)
    const solid = shown.filter((t) => t.atom || t.key.trim())
    if (u.k === 'code' && shown.some((t) => t.atom || t.key === '\n')) u.k = 'p'
    if (u.k === 'p' && !u.list?.item && solid.length === 1 && solid[0].atom) {
      const a = solid[0].atom
      if (a.type === 'kept' && a.attrs.kind === 'picture' && a.attrs.src) return { ...u, k: 'image', image: { src: a.attrs.src, alt: a.attrs.label || '', width: a.attrs.width, height: a.attrs.height } }
      if (a.type === 'inlineMath') return { ...u, k: 'math', latex: a.attrs.latex }
    }
    if (u.k === 'p' && !u.list && !shown.length && (style.kind === 'hr' || style.p.rule)) return { ...u, k: 'hr', align: null }
    return u
  }

  // ---- what's in a paragraph --------------------------------------------------------------

  // Its letters and things, one by one: { key, stack, m, atom, xml }, and
  // { raw } for what isn't shown.
  tokens (p, src) {
    const kept = (attrs, xml) => { const ref = refOf(xml); this.things.set(ref, { xml, block: false }); return [{ key: `§${ref}`, xml, atom: { type: 'kept', attrs: { ...attrs, ref } } }] }
    const out = readTokens(p, (n, xml) => {
      if (n.name === 'draw:frame' && !kids(n).length) return null
      if (n.name === 'text:note') {
        const text = kids(kid(n, 'text:note-body')).map(readText).join('\n').trim()
        if (attr(n, 'text:note-class') !== 'endnote') return [{ key: `fn:${text}`, xml, note: n, atom: { type: 'footnote', attrs: { text } } }]
        this.left.add('endnotes')
        return kept({ kind: 'field', label: `[${readText(kid(n, 'text:note-citation') || n)}]` }, xml)
      }
      if (n.name.startsWith('draw:') || n.name.startsWith('dr3d:')) {
        const what = this.drawing(n)
        return what.latex ? [{ key: `$${what.latex}`, xml, atom: { type: 'inlineMath', attrs: { latex: what.latex } } }] : kept(what, xml)
      }
      // (A caption's number, and what points at one: references.js.)
      const [says, name] = [readText(n), attr(n, 'text:ref-name')]
      if (/^\d+$/.test(says) && (n.name === 'text:sequence' || (n.name === 'text:sequence-ref' && attr(n, 'text:reference-format') === 'value'))) {
        const attrs = n.name === 'text:sequence' ? { kind: 'number', ref: numberRef(attr(n, 'text:name') || '', name || ''), label: says } : { kind: 'see', ref: name || '', label: says }
        return [{ key: chipKey(attrs), xml, atom: { type: 'chip', attrs } }]
      }
      return kept({ kind: 'field', label: (n.name === 'text:ruby' ? readText(kid(n, 'text:ruby-base') || n) : readText(n)) || '…' }, xml)
    })
    const looks = new Map()
    for (const t of out) {
      if (t.key === undefined) continue
      const top = t.stack.at(-1)
      if (!looks.has(top)) looks.set(top, this.marks(t.stack, src))
      t.m = looks.get(top)
    }
    return out
  }

  // How text looks with these around it.
  marks (stack, src) {
    const names = stack.filter((s) => s.style).map((s) => s.style)
    const link = stack.find((s) => s.href)?.href || null
    const r = this.styles.spans(names, src.style.r)
    const mono = /courier|liberation mono|consolas/i
    return marksOf(r, src.look, { link, linked: Boolean(link) && this.styles.isLink(names), code: this.styles.isCode(names) || (r.highlight === 'F3F4F6' && mono.test(r.font || '') && !mono.test(src.look.font || '')) })
  }

  // What a drawing is: a picture, an equation, or the name of what it is.
  drawing (n) {
    const width = px(attr(n, 'svg:width'))
    const height = px(attr(n, 'svg:height'))
    const label = (textOf(kid(n, 'svg:desc') || kid(n, 'svg:title') || { kids: [] }) || '').trim()
    const thing = (what, more = '') => { this.left.add(OBJECTS[what][1]); return { kind: 'thing', label: `${OBJECTS[what][0]}${more || label ? `: ${more || label}` : ''}` } }
    if (n.name === 'draw:a' && kids(n).length === 1) return { ...this.drawing(kids(n)[0]), latex: undefined }
    if (n.name !== 'draw:frame') return thing('drawing', readText(n).slice(0, 200))
    const box = kid(n, 'draw:text-box')
    if (box) return thing('box', kids(box).map(readText).join(' ').trim().slice(0, 200))
    const image = kids(n, 'draw:image').map((i) => this.pictures.get(attr(i, 'xlink:href'))).find(Boolean)
    const object = kid(n, 'draw:object')
    if (object) {
      const o = this.maths.get((attr(object, 'xlink:href') || '').replace(/^\.\//, '')) || (find(object, 'math') || find(object, 'math:math') ? { latex: toLatex(xmlOf(kids(object)[0])), kind: 'object' } : { kind: 'object' })
      if (o.latex) return { latex: o.latex }
      return image ? { ...thing(o.kind), kind: 'object', src: image, width, height } : thing(o.kind)
    }
    if (kid(n, 'draw:object-ole')) return image ? { ...thing('object'), kind: 'object', src: image, width, height } : thing('object')
    if (image) return { kind: 'picture', src: image, label, width, height }
    if (kid(n, 'draw:image')) this.left.add($t('images in unsupported formats'))
    return { kind: 'thing', label: label || $t('Picture') }
  }

  // ---- tables ---------------------------------------------------------------------------

  table (t) {
    const lines = []
    const cols = []
    const walk = (n, header) => {
      for (const k of kids(n)) {
        if (k.name === 'table:table-row') lines.push({ node: k, header })
        else if (k.name === 'table:table-column') { for (let i = Math.min(200, Number(attr(k, 'table:number-columns-repeated')) || 1); i > 0; i--) cols.push(k) } else if (/^table:table-(header-)?(rows|columns)$|^table:table-(row|column)-group$/.test(k.name)) walk(k, header || k.name === 'table:table-header-rows')
      }
    }
    walk(t, false)
    const whole = () => this.keptBlock(t, $t('Table: {readText}', { readText: readText(t).slice(0, 200) }))
    if (!lines.length || lines.length > 5000) return whole()
    let ok = true
    const rows = lines.map(({ node, header }) => {
      if (Number(attr(node, 'table:number-rows-repeated')) > 1) ok = false
      const row = { src: { node }, header, cells: [] }
      let c = 0
      for (const x of kids(node)) {
        const times = Number(attr(x, 'table:number-columns-repeated')) || 1
        if (x.name === 'table:covered-table-cell') { c += times; continue }
        if (x.name !== 'table:table-cell') continue
        if (times > 1) { ok = false; break }
        const parts = this.read(x)
        const units = parts.filter((p) => p.unit).map((p) => p.unit)
        for (const u of units) delete u.fresh
        const cell = { src: { node: x }, parts, col: c, colspan: spanned(attr(x, 'table:number-columns-spanned')), rowspan: spanned(attr(x, 'table:number-rows-spanned'), 5000), units: units.length ? units : [blank()] }
        row.cells.push(cell)
        c++
      }
      return row
    })
    if (!ok || rows.some((r) => !r.cells.length)) return whole()
    // Every place in it covered once: or it isn't a table the editor can hold.
    const grid = rows.map(() => [])
    rows.forEach((r, i) => r.cells.forEach((cell) => {
      cell.rowspan = Math.min(cell.rowspan, rows.length - i)
      for (let y = i; y < i + cell.rowspan; y++) for (let x = cell.col; x < cell.col + cell.colspan; x++) { if (grid[y][x]) ok = false; grid[y][x] = true }
    }))
    const width = Math.max(...grid.map((r) => r.length))
    if (!ok || grid.some((r) => r.length !== width || r.includes(undefined))) return whole()
    return { ...blank(), filler: undefined, k: 'table', rows, src: { node: t, width, cols } }
  }

  // ---- the page -------------------------------------------------------------------------

  // The first page's look: { master, layout } in styles.xml.
  pageParts () {
    const root = this.odf.stylesRoot
    const masters = kids(kid(root, 'office:master-styles'), 'style:master-page')
    const master = masters.find((m) => attr(m, 'style:name') === 'Standard') || masters[0] || null
    const layout = kids(kid(root, 'office:automatic-styles'), 'style:page-layout').find((l) => attr(l, 'style:name') === attr(master, 'style:page-layout-name')) || null
    return { master, layout }
  }

  page () {
    const { master, layout } = this.pageParts()
    const props = kid(layout, 'style:page-layout-properties')
    const inch = (n) => { const v = toPx(attr(props, n)); return v == null ? null : v / 96 }
    const [w, h] = [inch('fo:page-width'), inch('fo:page-height')]
    let size = 'letter'
    let best = Infinity
    if (w && h) for (const [key, s] of Object.entries(PAGE_SIZES)) { const d = Math.abs(s.width - Math.min(w, h)) + Math.abs(s.height - Math.max(w, h)); if (d < best) { best = d; size = key } }
    const margin = (k) => { const v = inch(`fo:margin-${k}`) ?? inch('fo:margin'); return v == null ? 1 : Math.round(v * 100) / 100 }
    const line = (kind) => {
      const places = { left: [], center: [], right: [] }
      for (const p of kids(kid(master, `style:${kind}`))) {
        const bits = lineText(p).split('\t').map((x) => x.trim())
        if (!bits.some(Boolean)) continue
        if (bits.length === 1) places[{ center: 'center', end: 'right', right: 'right' }[this.lineAlign(p)] || 'left'].push(bits[0])
        else { places.left.push(bits[0]); if (bits.length > 2) places.center.push(bits[1]); places.right.push(bits.slice(bits.length > 2 ? 2 : 1).join(' ')) }
      }
      return placed(Object.fromEntries(Object.entries(places).map(([k, v]) => [k, v.filter(Boolean).join('   ')])))
    }
    const first = ['header', 'footer'].some((k) => kid(master, `style:${k}-first`)) ? { header: line('header-first'), footer: line('footer-first') } : null
    const columns = Number(attr(kid(props, 'style:columns'), 'fo:column-count')) || 1
    return normalizePage({ size, orientation: w > h ? 'landscape' : 'portrait', margins: { top: margin('top'), right: margin('right'), bottom: margin('bottom'), left: margin('left') }, header: line('header'), footer: line('footer'), first, columns })
  }

  // How a header's paragraph is set: its style's, or one it's built on.
  lineAlign (p) {
    const root = this.odf.stylesRoot
    const all = [...kids(kid(root, 'office:automatic-styles'), 'style:style'), ...kids(kid(root, 'office:styles'), 'style:style')]
    for (let name = attr(p, 'text:style-name'), n = 0; name && n < 20; n++) {
      const s = all.find((x) => attr(x, 'style:name') === name)
      const said = attr(kid(s, 'style:paragraph-properties'), 'fo:text-align')
      if (said) return said
      name = attr(s, 'style:parent-style-name')
    }
    return null
  }
}

const FIELDS = { 'text:page-number': '{page}', 'text:page-count': '{pages}', 'text:title': '{title}', 'text:date': '{date}' }
function lineText (n) {
  let out = ''
  const walk = (k) => {
    for (const x of k.kids) {
      if (x.name === '#text') out += x.text.replace(/\s+/g, ' ')
      else if (FIELDS[x.name]) out += FIELDS[x.name]
      else if (x.name === 'text:s') out += ' '
      else if (x.name === 'text:tab') out += '\t'
      else if (!x.name.startsWith('draw:')) walk(x)
    }
  }
  walk(n)
  return out
}
