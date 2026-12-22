// Reads a Word file as a list of paragraphs, pictures and tables ("units"),
// each knowing the piece of the file it came from, and turns them into a
// document. Saving (save.js) reads the file again the same way, and puts
// back every unit nobody changed exactly as it was.
//
//   unit { k: 'p' | 'h1' | 'h2' | 'h3' | 'code' | 'hr' | 'break' | 'image' |
//             'math' | 'table' | 'kept',
//          align, indent, first, quote, list: { kind, depth, ... },
//          tokens, src: { node, start, end, ... } }
//
// A paragraph's tokens are its letters and things, one by one: what shows
// (key), and what doesn't (bookmarks, the machinery of fields). Each knows
// the run it's in and what's wrapped around it (a link, a tracked change).

import crypto from 'node:crypto'
import { Package, parseXml, kids, kid, attr, textOf, xmlOf, openTag, find, findAll } from '@commonplace/formats/ooxml'
import { normalizePage, PAGE_SIZES } from '../page.js'
import { Styles } from './styles.js'
import { toLatex } from './math.js'
import { toMarks, markKey } from '../marks.js'

const MAX_PICTURE = 10 * 1024 * 1024
const MAX_PICTURES = 80 * 1024 * 1024
const PICTURES = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', jpe: 'jpeg', gif: 'gif', webp: 'webp', bmp: 'bmp', svg: 'svg+xml' }
export const INDENT = 720 // a step, in twentieths of a point: half an inch
const px = (emu) => Math.round(Number(emu) / 9525) || null
export const refOf = (xml) => crypto.createHash('sha256').update(xml).digest('hex').slice(0, 16)

export class Word {
  static async open (bytes) {
    const w = new Word()
    w.pkg = await Package.open(bytes, 'Word document')
    w.xml = await w.pkg.text(w.pkg.main)
    w.root = parseXml(w.xml)
    w.body = kid(w.root, 'w:body')
    if (!w.body) throw new Error('This isn’t a Word document commonplace can read.')
    w.rels = await w.pkg.rels(w.pkg.main)
    w.styles = await Styles.of(w.pkg, w.rels)
    w.look = w.styles.look()
    w.left = new Set() // what's in the file and not shown
    w.things = new Map() // ref -> its XML
    w.notes = new Map() // footnote id -> words
    const notes = [...w.rels.values()].find((r) => r.type === 'footnotes')?.target
    w.notesPart = notes
    if (notes) for (const n of kids(parseXml(await w.pkg.text(notes)), 'w:footnote')) w.notes.set(attr(n, 'w:id'), kids(n, 'w:p').map((p) => findAll(p, 'w:t').map(textOf).join('')).join('\n').trim())
    w.pictures = await w.loadPictures()
    w.setup = await w.page()
    w.units = w.read(w.body)
    if ([...w.rels.values()].some((r) => r.type === 'comments')) w.left.add('comments')
    if ([...w.rels.values()].some((r) => r.type === 'endnotes') && w.xml.includes('<w:endnoteReference')) w.left.add('endnotes')
    return w
  }

  async loadPictures () {
    const out = new Map()
    let total = 0
    for (const [id, r] of this.rels) {
      const type = r.type === 'image' && !r.external && PICTURES[r.target.split('.').pop().toLowerCase()]
      if (!type) continue
      const data = await this.pkg.bytes(r.target)
      if (!data || data.length > MAX_PICTURE || total + data.length > MAX_PICTURES) continue
      total += data.length
      out.set(id, `data:image/${type};base64,${data.toString('base64')}`)
    }
    return out
  }

  // ---- blocks -------------------------------------------------------------------------

  // The units inside something that holds paragraphs (the body, a cell).
  read (holder) {
    const units = []
    const walk = (node, box) => {
      const list = kids(node)
      const from = units.length
      for (const n of list) {
        if (n.name === 'w:p') units.push(this.paragraph(n))
        else if (n.name === 'w:tbl') units.push(this.table(n))
        else if (n.name === 'w:sdt') { const c = kid(n, 'w:sdtContent'); if (c) walk(c, n); continue } else if (n.name === 'w:customXml' || n.name === 'w:ins' || n.name === 'w:moveTo') { walk(n, n); continue } else if (n.name === 'w:altChunk' || n.name === 'm:oMathPara') units.push(this.keptBlock(n, n.name === 'w:altChunk' ? 'Another document' : 'Equation'))
        else continue
        units[units.length - 1].src.box = box
      }
      // (What's added after the last thing in a box goes after the box.)
      if (box && units.length > from) units[units.length - 1].src.after = box.end
    }
    walk(holder, null)
    for (const u of units) Object.assign(u.src, { start: u.src.node.start, end: u.src.node.end })
    return units
  }

  keptBlock (node, label, kind = 'thing') {
    const xml = xmlOf(node)
    const ref = refOf(xml)
    this.things.set(ref, { xml, block: true })
    return { k: 'kept', attrs: { ref, kind, label }, src: { node } }
  }

  paragraph (p) {
    const pPr = kid(p, 'w:pPr')
    const styleId = attr(kid(pPr, 'w:pStyle'), 'w:val')
    const style = this.styles.resolve(styleId)
    const own = this.styles.para(pPr)
    const props = { ...style.p, ...own }
    const src = { node: p, pPr: pPr ? xmlOf(pPr) : '', style, props, sect: Boolean(kid(pPr, 'w:sectPr')) }
    const u = { k: style.kind === 'quote' ? 'p' : style.kind, quote: style.kind === 'quote', align: props.align && props.align !== 'left' ? props.align : null, indent: 0, first: 0, list: null, src }
    const outline = Number(attr(kid(pPr, 'w:outlineLvl'), 'w:val') ?? 9)
    if (u.k === 'p' && outline < 9 && !u.quote) u.k = `h${Math.min(3, outline + 1)}`
    if (props.num && props.num !== '0') {
      let ilvl = props.level ?? 0
      const levels = this.styles.levels.get(props.num) || []
      // (A list style says its level the other way round: the level names the style.)
      if (own.num === undefined && style.style) { const i = levels.findIndex((l) => l?.style === style.style.id); if (i >= 0) ilvl = i }
      const l = levels[ilvl]
      if (u.k === 'p' && !u.quote && l?.kind) { u.list = { kind: l.kind, start: l.start, item: true }; Object.assign(src, { num: props.num, ilvl }) } else if (l?.kind && u.k !== 'p') this.left.add('heading numbers')
    }
    if (!u.list) {
      u.indent = Math.max(0, Math.min(8, Math.round((props.left || 0) / INDENT)))
      u.first = (props.first || 0) > 70 ? 1 : 0
    }
    // What text here looks like unless it says otherwise.
    src.look = this.look[u.k] || this.look.p
    src.runLook = style.r
    u.tokens = this.tokens(p, src)
    const shown = u.tokens.filter((t) => t.key !== undefined)
    const solid = shown.filter((t) => t.atom || t.key.trim())
    if (u.k === 'code' && (shown.some((t) => t.atom || t.key === '\n'))) u.k = 'p'
    if (u.k === 'p' && !u.list && solid.length === 1 && solid[0].atom) {
      const a = solid[0].atom
      if (a.type === 'kept' && a.attrs.kind === 'picture' && a.attrs.src) return { ...u, k: 'image', image: { src: a.attrs.src, alt: a.attrs.label || '', width: a.attrs.width, height: a.attrs.height } }
      if (a.type === 'kept' && a.attrs.kind === 'break') return { ...u, k: 'break' }
      if (a.type === 'inlineMath' && a.display) return { ...u, k: 'math', latex: a.attrs.latex }
    }
    if (u.k === 'p' && !u.list && !shown.length && kid(pPr, 'w:pBdr', 'w:bottom') && !kid(pPr, 'w:pBdr', 'w:top')) return { ...u, k: 'hr' }
    return u
  }

  // ---- what's in a paragraph --------------------------------------------------------------

  tokens (p, src) {
    const out = []
    const { look } = src
    const add = (t) => { out.push(t); return t }
    const hidden = (n, stack) => add({ raw: true, xml: xmlOf(n), stack })
    const kept = (attrs, xml) => { const ref = refOf(xml); this.things.set(ref, { xml, block: false }); return { type: 'kept', attrs: { ...attrs, ref } } }

    // Fields that begin and end here are one thing; one that goes on over
    // other paragraphs (a table of contents) is its words, and its
    // machinery out of sight.
    const whole = this.fieldsIn(p)
    let skip = 0

    const run = (r, stack) => {
      const rPr = kid(r, 'w:rPr')
      const direct = this.styles.run(rPr)
      const char = direct.style ? this.styles.resolve(direct.style) : null
      const charProps = char && char.style?.type === 'character' ? this.styles.byId.get(direct.style) && charChain(this.styles, direct.style) : {}
      const inherit = { ...src.runLook, ...charProps }
      const all = { ...inherit, ...direct }
      if (all.hidden) { hidden(r, stack); return }
      const link = stack.find((s) => s.href)?.href || r.link || null
      const m = marksOf(all, look, { link, linked: /hyperlink/i.test(char?.style?.name || ''), code: /^(html code|verbatim char|code char|code)$/i.test(char?.style?.name || '') || (/courier/i.test(direct.font || '') && direct.highlight === 'F3F4F6') })
      const info = { node: r, open: openTag(r), rPr: rPr ? xmlOf(rPr) : '', inherit, look, tokens: [] }
      const put = (t) => { const x = add({ run: info, stack, m, ...t }); info.tokens.push(x); return x }
      const list = kids(r)
      for (let i = 0; i < list.length; i++) {
        const c = list[i]
        const xml = xmlOf(c)
        const field = whole.inRun.get(c)
        if (field) {
          // A field all in one run.
          const till = list.indexOf(field.end)
          const xml = r.src.slice(c.start, field.end.end)
          put({ key: `§${refOf(xml)}`, atom: kept({ kind: 'field', label: field.label }, xml), xml })
          i = till
          continue
        }
        if (c.name === 'w:rPr') continue
        if (c.name === 'w:t') {
          let t = textOf(c)
          if (attr(c, 'xml:space') !== 'preserve') t = t.trim()
          for (const ch of t.replace(/[\r\n\t]+/g, ' ')) put({ key: ch })
        } else if (c.name === 'w:tab') put({ key: '\t', xml })
        else if (c.name === 'w:noBreakHyphen') put({ key: '\u2011', xml })
        else if (c.name === 'w:softHyphen') put({ key: '\u00ad', xml })
        else if (c.name === 'w:cr' || (c.name === 'w:br' && !['page', 'column'].includes(attr(c, 'w:type')))) put({ key: '\n', xml })
        else if (c.name === 'w:br') put({ key: `§${refOf(xml)}`, atom: kept({ kind: 'break', label: attr(c, 'w:type') === 'page' ? 'Page break' : 'Column break' }, xml), xml })
        else if (c.name === 'w:sym') put({ key: `§${refOf(xml)}`, atom: kept({ kind: 'symbol', label: symbol(c) }, xml), xml })
        else if (c.name === 'w:footnoteReference') { const text = this.notes.get(attr(c, 'w:id')) || ''; put({ key: `fn:${text}`, atom: { type: 'footnote', attrs: { text } }, note: attr(c, 'w:id'), xml }) } else if (c.name === 'w:endnoteReference') put({ key: `§${refOf(xml)}`, atom: kept({ kind: 'field', label: `[${attr(c, 'w:id')}]` }, xml), xml })
        else if (['w:drawing', 'w:pict', 'w:object', 'mc:AlternateContent', 'w:ruby'].includes(c.name)) put({ key: `§${refOf(xml)}`, atom: kept(this.drawing(c), xml), xml })
        else put({ xml }) // (out of sight)
      }
      if (!info.tokens.length) hidden(r, stack)
    }

    const walk = (list, stack) => {
      for (const n of list) {
        if (skip && n.start < skip) continue
        const field = whole.starts.get(n)
        if (field) {
          if (field.link) { for (const r of field.words) r.link = field.link } else {
            const xml = n.src.slice(n.start, field.last.end)
            skip = field.last.end
            const r = field.words[0]
            const m = r ? marksOf({ ...src.runLook, ...this.styles.run(kid(r, 'w:rPr')) }, look, {}) : {}
            delete m.code
            add({ key: `§${refOf(xml)}`, raw: true, xml, stack, m, atom: kept(field.picture || { kind: 'field', label: field.label }, xml) })
            continue
          }
        }
        if (n.name === 'w:r') { run(n, stack); continue }
        if (n.name === 'w:pPr') continue
        if (n.name === 'm:oMath' || n.name === 'm:oMathPara') {
          const maths = n.name === 'm:oMath' ? [n] : kids(n, 'm:oMath')
          const latex = maths.length === 1 ? toLatex(maths[0]) : null
          const xml = xmlOf(n)
          add({ key: latex ? `$${latex}` : `§${refOf(xml)}`, raw: true, xml, stack, m: {}, atom: latex ? { type: 'inlineMath', attrs: { latex }, display: n.name === 'm:oMathPara' } : kept({ kind: 'field', label: findAll(n, 'm:t').map(textOf).join('') || 'Equation' }, xml) })
          continue
        }
        if (n.name === 'w:fldSimple') {
          const xml = xmlOf(n)
          add({ key: `§${refOf(xml)}`, raw: true, xml, stack, m: {}, atom: kept({ kind: 'field', label: findAll(n, 'w:t').map(textOf).join('') || '…' }, xml) })
          continue
        }
        if (n.name === 'w:del' || n.name === 'w:moveFrom') { this.left.add('tracked changes (shown as if accepted)'); hidden(n, stack); continue }
        const inner = n.name === 'w:sdt' ? kid(n, 'w:sdtContent') : ['w:hyperlink', 'w:ins', 'w:moveTo', 'w:smartTag', 'w:customXml', 'w:dir', 'w:bdo'].includes(n.name) ? n : null
        if (!inner || !kids(inner).length) { hidden(n, stack); continue }
        if (n.name === 'w:ins') this.left.add('tracked changes (shown as if accepted)')
        const wrap = { open: inner === n ? openTag(n) : n.src.slice(n.start, inner.from), close: n.src.slice(inner.to, n.end), tracked: n.name === 'w:ins' || n.name === 'w:moveTo' }
        if (n.name === 'w:hyperlink') {
          const id = attr(n, 'r:id')
          const anchor = attr(n, 'w:anchor')
          wrap.href = `${(id && this.rels.get(id)?.target) || ''}${anchor ? `#${anchor}` : ''}` || null
        }
        const from = out.length
        walk(kids(inner), [...stack, wrap])
        // (Nothing to see in it: kept whole.)
        if (!out.slice(from).some((t) => t.key !== undefined)) { out.length = from; hidden(n, stack) }
      }
    }
    walk(kids(p), [])
    return out
  }

  // The fields that begin and end in this paragraph, among the same things.
  fieldsIn (p) {
    const starts = new Map()
    const inRun = new Map()
    const look = (holder) => {
      const list = kids(holder)
      let open = null
      let depth = 0
      list.forEach((r, i) => {
        if (r.name !== 'w:r') { if (['w:hyperlink', 'w:ins', 'w:sdt', 'w:sdtContent', 'w:smartTag', 'w:moveTo'].includes(r.name)) look(r); return }
        for (const c of kids(r, 'w:fldChar')) {
          const type = attr(c, 'w:fldCharType')
          if (type === 'begin') { if (!depth++) open = { at: i, run: r, char: c } } else if (type === 'separate') { if (depth === 1 && open) open.sep = { at: i, char: c } } else if (type === 'end') {
            if (!depth) continue
            if (--depth || !open) continue
            const f = open
            open = null
            const runs = list.slice(f.at, i + 1)
            const code = runs.map((x) => findAll(x, 'w:instrText').map(textOf).join('')).join('')
            if (f.run === r) {
              const parts = kids(r)
              const said = parts.slice(parts.indexOf(f.sep?.char) + 1, parts.indexOf(c)).filter((x) => x.name === 'w:t').map(textOf).join('')
              inRun.set(f.char, { end: c, label: (f.sep && said) || '…' })
              continue
            }
            const words = f.sep ? runs.slice(f.sep.at - f.at) : []
            const link = /^\s*HYPERLINK\s+(?:\\l\s+)?"([^"]*)"/.exec(code)
            const pure = kids(f.run).every((x) => ['w:rPr', 'w:fldChar', 'w:instrText'].includes(x.name)) && kids(r).every((x) => ['w:rPr', 'w:fldChar'].includes(x.name))
            if (!pure) continue
            const pic = words.flatMap((x) => findAll(x, 'w:drawing').concat(findAll(x, 'w:pict')))[0]
            const label = words.map((x) => findAll(x, 'w:t').map(textOf).join('')).join('')
            // (A long one is mostly its words: shown as words.)
            if (link) starts.set(f.run, { link: /\\l/.test(code) ? `#${link[1]}` : link[1], words, last: r })
            else if (label.length <= 120) starts.set(f.run, { label: label || '…', words, last: r, picture: pic ? this.drawing(pic) : null })
          }
        }
      })
    }
    look(p)
    return { starts, inRun }
  }

  // What a drawing is: a picture, or the name of what it is.
  drawing (n) {
    const node = n.name === 'mc:AlternateContent' ? kid(n, 'mc:Choice') || n : n
    const doc = find(node, 'wp:docPr')
    const ext = find(node, 'wp:extent')
    const label = attr(doc, 'descr') || ''
    const size = { width: px(attr(ext, 'cx')), height: px(attr(ext, 'cy')) }
    const words = findAll(find(node, 'w:txbxContent') || { kids: [] }, 'w:t').map(textOf).join(' ').trim()
    if (words || find(node, 'w:txbxContent')) { this.left.add('text boxes'); return { kind: 'thing', label: `Text box${words ? `: ${words.slice(0, 200)}` : ''}` } }
    const blips = findAll(node, 'a:blip').concat(findAll(node, 'v:imagedata'))
    if (blips.length === 1) {
      const src = this.pictures.get(attr(blips[0], 'r:embed') || attr(blips[0], 'r:id'))
      if (!size.width) { const s = attr(find(node, 'v:shape') || { attrs: '' }, 'style') || ''; const pt = (k) => { const m = new RegExp(`(?:^|;)\\s*${k}:([\\d.]+)(pt|in|px)?`).exec(s); return m ? Math.round(m[1] * ({ in: 96, px: 1 }[m[2]] || 96 / 72)) : null }; size.width = pt('width'); size.height = pt('height') }
      if (src && node.name !== 'w:object') return { kind: 'picture', src, label, ...size }
      if (src) return { kind: 'object', src, label: 'Embedded object', ...size }
      this.left.add('pictures of a kind that can’t be shown')
      return { kind: 'thing', label: label || 'Picture' }
    }
    const what = find(node, 'c:chart') || find(node, 'cx:chart') ? 'Chart' : find(node, 'dgm:relIds') ? 'Diagram' : node.name === 'w:object' ? 'Embedded object' : node.name === 'w:ruby' ? null : 'Drawing'
    if (!what) return { kind: 'field', label: findAll(find(node, 'w:rubyBase') || { kids: [] }, 'w:t').map(textOf).join('') || '…' }
    this.left.add({ Chart: 'charts', Diagram: 'diagrams', Drawing: 'drawings', 'Embedded object': 'embedded objects' }[what])
    return { kind: 'thing', label: label ? `${what}: ${label}` : what }
  }

  // ---- tables ---------------------------------------------------------------------------

  table (tbl) {
    const rows = []
    const under = (n, name) => kids(n).flatMap((k) => (k.name === name ? [k] : k.name === 'w:sdt' ? under(kid(k, 'w:sdtContent'), name) : k.name === 'w:customXml' || k.name === 'w:ins' ? under(k, name) : []))
    const open = new Map() // column -> the cell above that goes on
    let width = 0
    for (const tr of under(tbl, 'w:tr')) {
      const trPr = kid(tr, 'w:trPr')
      const row = { src: { node: tr }, header: Boolean(kid(trPr, 'w:tblHeader')) && !['0', 'false'].includes(attr(kid(trPr, 'w:tblHeader'), 'w:val')), cells: [] }
      let c = 0
      const gap = (n) => { for (let i = 0; i < n; i++) row.cells.push({ filler: true, col: c++, colspan: 1, rowspan: 1, units: [blank()] }) }
      gap(Number(attr(kid(trPr, 'w:gridBefore'), 'w:val')) || 0)
      const next = new Map()
      for (const tc of under(tr, 'w:tc')) {
        const tcPr = kid(tc, 'w:tcPr')
        const span = Math.max(1, Number(attr(kid(tcPr, 'w:gridSpan'), 'w:val')) || 1)
        const merge = kid(tcPr, 'w:vMerge')
        const above = open.get(c)
        if (merge && (attr(merge, 'w:val') || 'continue') === 'continue' && above && above.colspan === span) {
          above.rowspan++
          above.src.more.push(tc)
          next.set(c, above)
        } else {
          const cell = { src: { node: tc, tcPr, more: [] }, col: c, colspan: span, rowspan: 1, units: this.read(tc) }
          if (!cell.units.length) cell.units.push(blank())
          row.cells.push(cell)
          if (merge) next.set(c, cell)
        }
        c += span
      }
      gap(Number(attr(kid(trPr, 'w:gridAfter'), 'w:val')) || 0)
      open.clear()
      for (const [k, v] of next) open.set(k, v)
      row.width = c
      width = Math.max(width, c)
      rows.push(row)
    }
    // Rows that stop short are filled out, for the editor.
    for (const row of rows) for (let c = row.width; c < width; c++) row.cells.push({ filler: true, col: c, colspan: 1, rowspan: 1, units: [blank()] })
    // (Every row of its own, somewhere: or it isn't a table the editor can hold.)
    if (!rows.length || rows.some((r) => !r.cells.length)) return this.keptBlock(tbl, `Table: ${findAll(tbl, 'w:t').map(textOf).join(' ').slice(0, 200)}`)
    return { k: 'table', rows, src: { node: tbl, width } }
  }

  // ---- the page -------------------------------------------------------------------------

  async page () {
    const sect = kids(this.body, 'w:sectPr').pop()
    const size = kid(sect, 'w:pgSz')
    const w = Number(attr(size, 'w:w')) / 1440
    const h = Number(attr(size, 'w:h')) / 1440
    let paper = 'letter'
    let best = Infinity
    for (const [key, s] of Object.entries(PAGE_SIZES)) { const d = Math.abs(s.width - Math.min(w, h)) + Math.abs(s.height - Math.max(w, h)); if (d < best) { best = d; paper = key } }
    const margin = (side) => { const v = Number(attr(kid(sect, 'w:pgMar'), `w:${side}`)); return Number.isFinite(v) && attr(kid(sect, 'w:pgMar'), `w:${side}`) != null ? Math.round(Math.abs(v) / 14.4) / 100 : 1 }
    const line = async (kind) => {
      const ref = kids(sect, `w:${kind}Reference`).find((r) => (attr(r, 'w:type') || 'default') === 'default')
      const part = ref && this.rels.get(attr(ref, 'r:id'))?.target
      const xml = part && await this.pkg.text(part)
      return xml ? headerText(parseXml(xml)) : ''
    }
    return normalizePage({ size: paper, orientation: w > h ? 'landscape' : 'portrait', margins: { top: margin('top'), right: margin('right'), bottom: margin('bottom'), left: margin('left') }, header: await line('header'), footer: await line('footer') })
  }
}

const blank = () => ({ k: 'p', align: null, indent: 0, first: 0, quote: false, list: null, tokens: [], filler: true })

// A character style and what it's built on, without the paragraph's.
function charChain (styles, id) {
  const chain = []
  for (let s = styles.byId.get(id); s && !chain.includes(s) && chain.length < 30; s = styles.byId.get(s.on)) chain.unshift(s)
  return Object.assign({}, ...chain.map((s) => s.r))
}

// How a run looks, as marks: only what differs from its kind of paragraph.
function marksOf (r, look, { link, linked, code }) {
  if (code && !link) return { code: true }
  const m = {}
  if (link) m.link = link
  if (r.bold && !look.bold) m.bold = true
  if (r.italic && !look.italic) m.italic = true
  if (r.underline && !linked) m.underline = true
  for (const k of ['strike', 'superscript', 'subscript']) if (r[k]) m[k] = true
  if (r.highlight) m.highlight = r.highlight
  if (r.font && r.font.toLowerCase() !== (look.font || '').toLowerCase()) m.font = r.font
  if (r.size && r.size !== look.size) m.size = r.size
  if (r.color && r.color !== look.color && !linked) m.color = r.color
  return m
}

// A header or footer as one line, its page numbers as {page}.
function headerText (root) {
  const lines = []
  for (const p of findAll(root, 'w:p')) {
    let out = ''
    let field = null
    for (const n of findAll(p, 'w:t').concat(findAll(p, 'w:fldChar'), findAll(p, 'w:instrText'), findAll(p, 'w:tab'), findAll(p, 'w:fldSimple')).sort((a, b) => a.start - b.start)) {
      if (n.name === 'w:fldChar') { const t = attr(n, 'w:fldCharType'); if (t === 'begin') field = { code: '' }; else if (t === 'separate' && field) { field.name = nameOf(field.code); if (field.name) out += field.name } else if (t === 'end') { if (field && field.name === undefined) out += nameOf(field.code); field = null } } else if (n.name === 'w:instrText') { if (field) field.code += textOf(n) } else if (n.name === 'w:fldSimple') { const s = nameOf(attr(n, 'w:instr') || ''); if (s) { out += s; for (const t of findAll(n, 'w:t')) t.said = true } } else if (n.name === 'w:tab') out += '  '
      else if (!field?.name && !n.said) out += textOf(n)
    }
    if (out.trim()) lines.push(out.trim())
  }
  return [...new Set(lines)].join('   ')
}
const nameOf = (code) => ({ PAGE: '{page}', NUMPAGES: '{pages}', TITLE: '{title}', DATE: '{date}' }[/^\s*(\w+)/.exec(code)?.[1]?.toUpperCase()] || '')

// Characters from Word's symbol fonts, as the nearest ordinary one.
const SYMBOLS = { wingdings: { F0FC: '✓', F0FB: '✗', F0FE: '☑', F0A8: '☐', F06F: '☐', F0A7: '▪', F0D8: '➢', F0E0: '→', F0DF: '←', F04A: '☺', F028: '☎', F02A: '✉' }, symbol: { F0B7: '•', F0B0: '°', F0B1: '±', F0B4: '×', F0A3: '≤', F0B3: '≥', F0AE: '→', F0A5: '∞', F061: 'α', F062: 'β', F067: 'γ', F064: 'δ', F06D: 'μ', F070: 'π', F073: 'σ', F044: 'Δ', F053: 'Σ', F057: 'Ω' } }
function symbol (n) {
  const code = (attr(n, 'w:char') || '').toUpperCase()
  const known = SYMBOLS[(attr(n, 'w:font') || '').toLowerCase()]?.[code]
  const c = parseInt(code, 16)
  return known || (c && (c < 0xE000 || c > 0xF8FF) ? String.fromCodePoint(c) : '▪')
}

// ---- units as the editor's nodes -------------------------------------------------------


export function inlineNodes (tokens) {
  const out = []
  let run = null
  for (const t of tokens) {
    if (t.key === undefined) continue
    const marks = toMarks(t.m || {})
    if (t.atom || t.key === '\n') { run = null; const { type, attrs } = t.atom || { type: 'hardBreak' }; out.push({ type, ...(attrs ? { attrs } : {}), ...(marks.length && t.atom?.type === 'kept' ? { marks } : {}) }); continue }
    const key = markKey(t.m || {})
    if (run && run.key === key) { run.node.text += t.key; continue }
    run = { key, node: { type: 'text', text: t.key, ...(marks.length ? { marks } : {}) } }
    out.push(run.node)
  }
  return out
}

const line = (u) => {
  const attrs = { textAlign: u.align, indent: u.indent, firstLine: u.first }
  const content = inlineNodes(u.tokens)
  return u.k[0] === 'h' && u.k !== 'hr' ? { type: 'heading', attrs: { level: Number(u.k[1]), ...attrs }, content } : { type: 'paragraph', attrs, content }
}

export function toNodes (units) {
  const out = []
  let lists = [] // the lists still open: [{ ilvl, num, kind, node }]
  let counts = new Map() // `num:level` -> how far it's counted
  let quote = null
  let code = null
  for (const u of units) {
    if (!u.list) lists = []
    if (!u.quote) quote = null
    if (u.k !== 'code') code = null
    if (u.list) {
      const { num, ilvl } = u.src
      while (lists.length && lists.at(-1).ilvl > ilvl) lists.pop()
      if (lists.length && lists.at(-1).ilvl === ilvl && (lists.at(-1).num !== num || lists.at(-1).kind !== u.list.kind)) lists.pop()
      const at = `${num}:${ilvl}`
      const n = (counts.get(at) ?? u.list.start - 1) + 1
      counts.set(at, n)
      for (const k of [...counts.keys()]) if (k.startsWith(`${num}:`) && Number(k.split(':')[1]) > ilvl) counts.delete(k)
      let top = lists.at(-1)
      if (!top || top.ilvl < ilvl) {
        const node = { type: u.list.kind === 'bullet' ? 'bulletList' : 'orderedList', ...(u.list.kind === 'bullet' ? {} : { attrs: { start: n } }), content: [] }
        if (top) top.node.content.at(-1).content.push(node); else out.push(node)
        top = { ilvl, num, kind: u.list.kind, node }
        lists.push(top)
      }
      top.node.content.push({ type: 'listItem', content: [line(u)] })
      continue
    }
    if (u.k === 'code') {
      const text = u.tokens.filter((t) => t.key !== undefined).map((t) => t.key).join('')
      if (!code) { code = { type: 'codeBlock', content: [{ type: 'text', text }] }; out.push(code); if (!text) code.content = [] } else {
        const all = `${code.content[0]?.text || ''}\n${text}`
        code.content = [{ type: 'text', text: all }]
      }
      continue
    }
    const node = u.k === 'image' ? { type: 'image', attrs: u.image }
      : u.k === 'math' ? { type: 'blockMath', attrs: { latex: u.latex } }
        : u.k === 'hr' ? { type: 'horizontalRule' }
          : u.k === 'break' ? { type: 'pageBreak' }
            : u.k === 'kept' ? { type: 'keptBlock', attrs: u.attrs }
              : u.k === 'table' ? tableNode(u)
                : line(u)
    if (u.quote) { if (!quote) { quote = { type: 'blockquote', content: [] }; out.push(quote) } quote.content.push(node) } else out.push(node)
  }
  counts = null
  return out
}

const tableNode = (u) => ({ type: 'table', content: u.rows.map((r) => ({ type: 'tableRow', content: r.cells.map((c) => ({ type: r.header ? 'tableHeader' : 'tableCell', attrs: { colspan: c.colspan, rowspan: c.rowspan }, content: toNodes(c.units) })) })) })
