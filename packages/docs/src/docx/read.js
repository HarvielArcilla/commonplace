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

import { $t } from '@commonplace/words'
import crypto from 'node:crypto'
import { Package, parseXml, kids, kid, attr, textOf, xmlOf, openTag, find, findAll } from '@commonplace/formats/ooxml'
import { normalizePage, PAGE_SIZES, placed } from '../page.js'
import { Styles } from './styles.js'
import { toLatex } from './math.js'
import { marksOf } from '../marks.js'
import { numberRef } from '../entries.js'
import { blank, chipKey, spanned } from '../units.js'
import { readComments, personOf, timeOf } from './comments.js'

// What's kept as it is, and shown only as its name: one, and how several are
// listed among what can't be edited.
const THINGS = { chart: [$t('Chart'), $t('charts')], diagram: [$t('Diagram'), $t('diagrams')], object: [$t('Embedded object'), $t('embedded objects')], drawing: [$t('Drawing'), $t('drawings')] }

const spanOf = (n, d) => (n && Number(attr(n, 'w:val')) > 0 ? spanned(attr(n, 'w:val')) : d)

const MAX_PICTURE = 10 * 1024 * 1024
const MAX_PICTURES = 80 * 1024 * 1024
const PICTURES = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', jpe: 'jpeg', gif: 'gif', webp: 'webp', bmp: 'bmp', svg: 'svg+xml' }
export const INDENT = 720 // a step, in twentieths of a point: half an inch
const px = (emu) => Math.round(Number(emu) / 9525) || null
export const refOf = (xml) => crypto.createHash('sha256').update(xml).digest('hex').slice(0, 16)

export class Word {
  static async open (bytes) {
    const w = new Word()
    w.pkg = await Package.open(bytes, $t('Word document'))
    w.xml = await w.pkg.text(w.pkg.main)
    w.root = parseXml(w.xml)
    w.body = kid(w.root, 'w:body')
    if (!w.body) throw new Error($t('This isn’t a Word document commonplace can read.'))
    w.rels = await w.pkg.rels(w.pkg.main)
    w.styles = await Styles.of(w.pkg, w.rels)
    w.look = w.styles.look()
    w.left = new Set() // what's in the file and not shown
    w.things = new Map() // ref -> its XML
    w.notes = new Map() // footnote id -> words
    // (Bookmarks around a caption's number.)
    w.captions = new Set()
    for (const m of w.xml.matchAll(/<w:bookmarkStart\b[^>]*?w:name="(_Ref\w+)"[^>]*>([\s\S]*?)<\/w:p>/g)) if (/SEQ\s/.test(m[2])) w.captions.add(m[1])
    const notes = [...w.rels.values()].find((r) => r.type === 'footnotes')?.target
    w.notesPart = notes
    if (notes) for (const n of kids(parseXml(await w.pkg.text(notes)), 'w:footnote')) w.notes.set(attr(n, 'w:id'), kids(n, 'w:p').map((p) => findAll(p, 'w:t').map(textOf).join('')).join('\n').trim())
    w.pictures = await w.loadPictures()
    w.setup = await w.page()
    w.comments = await readComments(w.pkg, w.rels)
    w.about = new Set() // the comments on what's being read
    w.quotes = new Map() // thread -> the words it's about
    w.changes = new Map() // suggested changes: id -> { userId, at }
    w.units = w.read(w.body)
    for (const t of w.comments.threads) t.quote = (w.quotes.get(t.id) || '').slice(0, 300)
    if (/<w:(rPrChange|pPrChange|sectPrChange|tblPrChange|numberingChange)\b/.test(w.xml)) w.left.add($t('tracked formatting changes'))
    if (/<w:trPr>(?:(?!<\/w:trPr>)[\s\S])*<w:(ins|del)\b/.test(w.xml)) w.left.add($t('tracked table rows'))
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
    this.group = null
    const walk = (node, box) => {
      const list = kids(node)
      const from = units.length
      for (const n of list) {
        if (n.name === 'w:p') units.push(this.paragraph(n))
        else if (n.name === 'w:tbl') units.push(this.table(n))
        else if (n.name === 'w:sdt') { const c = kid(n, 'w:sdtContent'); if (c) walk(c, n); continue } else if (n.name === 'w:customXml' || n.name === 'w:ins' || n.name === 'w:moveTo') { walk(n, n); continue } else if (n.name === 'w:altChunk' || n.name === 'm:oMathPara') units.push(this.keptBlock(n, n.name === 'w:altChunk' ? $t('Another document') : $t('Equation')))
        else { this.range(n); continue }
        if (n.name !== 'w:p') this.group = null
        units[units.length - 1].src.box = box
      }
      // (What's added after the last thing in a box goes after the box.)
      if (box && units.length > from) units[units.length - 1].src.after = box.end
    }
    walk(holder, null)
    this.group = null
    for (const u of units) Object.assign(u.src, { start: u.src.node.start, end: u.src.node.end })
    return units
  }

  // The start or the end of what a comment is about.
  range (n) {
    if (n.name !== 'w:commentRangeStart' && n.name !== 'w:commentRangeEnd') return
    const id = attr(n, 'w:id')
    // (Replies are about what they answer.)
    if (this.comments.root.get(id) !== `c${id}`) return
    if (n.name === 'w:commentRangeStart') this.about.add(`c${id}`); else this.about.delete(`c${id}`)
  }

  // Which suggestion a tracked change is part of: one goes on for as long
  // as it's the same person's, made in the same minute, with nothing
  // between (Word has a change for every run).
  change (n) {
    const [who, date] = [attr(n, 'w:author'), attr(n, 'w:date')]
    const key = `${who}|${String(date || '').slice(0, 16)}`
    if (this.group?.key !== key) {
      this.group = { key, id: `t${this.changes.size + 1}` }
      this.changes.set(this.group.id, { userId: personOf(who), at: timeOf(date) })
    }
    return this.group.id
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
    const u = { k: style.kind === 'quote' ? 'p' : style.kind, quote: style.kind === 'quote', align: props.align && props.align !== 'left' ? props.align : null, indent: 0, first: 0, line: null, list: null, src }
    const outline = Number(attr(kid(pPr, 'w:outlineLvl'), 'w:val') ?? 9)
    if (u.k === 'p' && outline < 9 && !u.quote) u.k = `h${Math.min(3, outline + 1)}`
    if (props.num && props.num !== '0') {
      let ilvl = props.level ?? 0
      const levels = this.styles.levels.get(props.num) || []
      // (A list style says its level the other way round: the level names the style.)
      if (own.num === undefined && style.style) { const i = levels.findIndex((l) => l?.style === style.style.id); if (i >= 0) ilvl = i }
      const l = levels[ilvl]
      if (u.k === 'p' && !u.quote && l?.kind) { u.list = { kind: l.kind, start: l.start, item: true }; Object.assign(src, { num: props.num, ilvl }) } else if (l?.kind && u.k !== 'p') this.left.add($t('heading numbers'))
    }
    if (!u.list) {
      u.indent = Math.max(0, Math.min(8, Math.round((props.left || 0) / INDENT)))
      u.first = (props.first || 0) > 70 ? 1 : 0
    }
    // What text here looks like unless it says otherwise.
    src.look = this.look[u.k] || this.look.p
    if (props.line && Math.abs(props.line - src.look.line) > 0.011) u.line = Math.round(props.line * 100) / 100
    src.runLook = style.r
    src.code = u.k === 'code'
    u.tokens = this.tokens(p, src)
    const mark = kid(pPr, 'w:rPr')
    const [added, cut] = [kid(mark, 'w:ins'), kid(mark, 'w:del')]
    if (added || cut) u.mark = { [cut ? 'del' : 'ins']: this.change(cut || added) }; else this.group = null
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
    const add = (t) => { out.push(t); if (t.key !== undefined && !t.stack.some((s) => s.tracked)) this.group = null; return t }
    const hidden = (n, stack) => add({ raw: true, xml: xmlOf(n), stack })
    const kept = (attrs, xml) => { const ref = refOf(xml); this.things.set(ref, { xml, block: false }); return { type: 'kept', attrs: { ...attrs, ref } } }

    // Fields that begin and end here are one thing; one that goes on over
    // other paragraphs (a table of contents) is its words, and its
    // machinery out of sight.
    const whole = this.fieldsIn(p)
    let skip = 0

    // What's said about words here: comments on them, a change they're part of.
    const review = (stack) => {
      if (src.code) return {}
      const [del, ins] = ['del', 'ins'].map((k) => stack.findLast((s) => s.tracked === k)?.id)
      return { ...(this.about.size ? { com: [...this.about].sort() } : {}), ...(del ? { del } : ins ? { ins } : {}) }
    }
    const run = (r, stack) => {
      const gone = stack.some((s) => s.tracked === 'del')
      const rPr = kid(r, 'w:rPr')
      const direct = this.styles.run(rPr)
      const char = direct.style ? this.styles.resolve(direct.style) : null
      const charProps = char && char.style?.type === 'character' ? this.styles.byId.get(direct.style) && charChain(this.styles, direct.style) : {}
      const inherit = { ...src.runLook, ...charProps }
      const all = { ...inherit, ...direct }
      if (all.hidden) { hidden(r, stack); return }
      const link = stack.find((s) => s.href)?.href || r.link || null
      const m = marksOf(all, look, { link, linked: /hyperlink/i.test(char?.style?.name || ''), code: /^(html code|verbatim char|code char|code)$/i.test(char?.style?.name || '') || (/courier/i.test(direct.font || '') && direct.highlight === 'F3F4F6') })
      Object.assign(m, review(stack))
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
          const n = this.counted(p, r, field)
          put(n ? { ...n, xml } : { key: `§${refOf(xml)}`, atom: kept({ kind: 'field', label: field.label }, xml), xml })
          i = till
          continue
        }
        if (c.name === 'w:rPr') continue
        // (What's deleted shows its words, and only those.)
        if (gone && !['w:delText', 'w:tab', 'w:noBreakHyphen', 'w:softHyphen'].includes(c.name)) { put({ xml }); continue }
        if (c.name === 'w:t' || c.name === 'w:delText') {
          let t = textOf(c)
          if (attr(c, 'xml:space') !== 'preserve') t = t.trim()
          for (const ch of t.replace(/[\r\n\t]+/g, ' ')) { const x = put({ key: ch }); for (const id of x.m.com || []) this.quotes.set(id, (this.quotes.get(id) || '') + ch) }
        } else if (c.name === 'w:tab') put({ key: '\t', xml })
        else if (c.name === 'w:noBreakHyphen') put({ key: '\u2011', xml })
        else if (c.name === 'w:softHyphen') put({ key: '\u00ad', xml })
        else if (c.name === 'w:cr' || (c.name === 'w:br' && !['page', 'column'].includes(attr(c, 'w:type')))) put({ key: '\n', xml })
        else if (c.name === 'w:br') put({ key: `§${refOf(xml)}`, atom: kept({ kind: 'break', label: attr(c, 'w:type') === 'page' ? $t('Page break') : $t('Column break') }, xml), xml })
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
            const count = this.counted(p, n, field)
            if (count) { add({ ...count, raw: true, xml, stack, m }); continue }
            add({ key: `§${refOf(xml)}`, raw: true, xml, stack, m, atom: kept(field.picture || { kind: 'field', label: field.label }, xml) })
            continue
          }
        }
        if (n.name === 'w:r') { run(n, stack); continue }
        if (n.name === 'w:pPr') continue
        this.range(n)
        if (n.name === 'm:oMath' || n.name === 'm:oMathPara') {
          const maths = n.name === 'm:oMath' ? [n] : kids(n, 'm:oMath')
          const latex = maths.length === 1 ? toLatex(maths[0]) : null
          const xml = xmlOf(n)
          add({ key: latex ? `$${latex}` : `§${refOf(xml)}`, raw: true, xml, stack, m: {}, atom: latex ? { type: 'inlineMath', attrs: { latex }, display: n.name === 'm:oMathPara' } : kept({ kind: 'field', label: findAll(n, 'm:t').map(textOf).join('') || $t('Equation') }, xml) })
          continue
        }
        if (n.name === 'w:fldSimple') {
          const xml = xmlOf(n)
          const label = findAll(n, 'w:t').map(textOf).join('')
          const count = this.counted(p, n, { code: attr(n, 'w:instr') || '', label })
          if (count) { add({ ...count, raw: true, xml, stack, m: {} }); continue }
          add({ key: `§${refOf(xml)}`, raw: true, xml, stack, m: {}, atom: kept({ kind: 'field', label: findAll(n, 'w:t').map(textOf).join('') || '…' }, xml) })
          continue
        }
        const cut = n.name === 'w:del' || n.name === 'w:moveFrom'
        if (cut && src.code) { this.left.add($t('tracked changes in code (shown as if accepted)')); hidden(n, stack); continue }
        const inner = n.name === 'w:sdt' ? kid(n, 'w:sdtContent') : ['w:hyperlink', 'w:ins', 'w:moveTo', 'w:del', 'w:moveFrom', 'w:smartTag', 'w:customXml', 'w:dir', 'w:bdo'].includes(n.name) ? n : null
        if (!inner || !kids(inner).length) { hidden(n, stack); continue }
        const wrap = { open: inner === n ? openTag(n) : n.src.slice(n.start, inner.from), close: n.src.slice(inner.to, n.end), tracked: cut ? 'del' : n.name === 'w:ins' || n.name === 'w:moveTo' ? 'ins' : null }
        if (wrap.tracked) wrap.id = this.change(n)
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

  // A caption's number, or what's said of one somewhere else, as the chip it
  // is here (references.js): null for any other field.
  counted (p, at, { code, label }) {
    const chip = (attrs) => ({ key: chipKey(attrs), atom: { type: 'chip', attrs } })
    const seq = /^\s*SEQ\s+"?([^\s"\\]+)"?((?:\s*\\\*\s*(?:ARABIC|MERGEFORMAT))*)\s*$/i.exec(code)
    if (seq && /^\d+$/.test(label)) {
      const ends = kids(p, 'w:bookmarkEnd')
      const mine = kids(p, 'w:bookmarkStart').find((b) => /^_Ref/.test(attr(b, 'w:name') || '') && b.start < at.start && ends.some((x) => attr(x, 'w:id') === attr(b, 'w:id') && x.start > at.start))
      return chip({ kind: 'number', ref: numberRef(seq[1].replace(/_/g, ' '), attr(mine, 'w:name') || ''), label })
    }
    const ref = /^\s*REF\s+(_Ref\w+)((?:\s*\\(?:h|\*\s*MERGEFORMAT))*)\s*$/i.exec(code)
    return ref && /\d/.test(label) && this.captions.has(ref[1]) ? chip({ kind: 'see', ref: ref[1], label }) : null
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
              inRun.set(f.char, { end: c, code, label: (f.sep && said) || '…' })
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
            else if (label.length <= 120) starts.set(f.run, { code, label: label || '…', words, last: r, picture: pic ? this.drawing(pic) : null })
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
    if (words || find(node, 'w:txbxContent')) { this.left.add($t('text boxes')); return { kind: 'thing', label: $t('Text box{hasWords, select, true {: {words}} other {}}', { words: words ? words.slice(0, 200) : '', hasWords: Boolean(words) }) } }
    const blips = findAll(node, 'a:blip').concat(findAll(node, 'v:imagedata'))
    if (blips.length === 1) {
      const src = this.pictures.get(attr(blips[0], 'r:embed') || attr(blips[0], 'r:id'))
      if (!size.width) { const s = attr(find(node, 'v:shape') || { attrs: '' }, 'style') || ''; const pt = (k) => { const m = new RegExp(`(?:^|;)\\s*${k}:([\\d.]+)(pt|in|px)?`).exec(s); return m ? Math.round(m[1] * ({ in: 96, px: 1 }[m[2]] || 96 / 72)) : null }; size.width = pt('width'); size.height = pt('height') }
      if (src && node.name !== 'w:object') return { kind: 'picture', src, label, ...size }
      if (src) return { kind: 'object', src, label: $t('Embedded object'), ...size }
      this.left.add($t('images in unsupported formats'))
      return { kind: 'thing', label: label || $t('Picture') }
    }
    const what = find(node, 'c:chart') || find(node, 'cx:chart') ? THINGS.chart : find(node, 'dgm:relIds') ? THINGS.diagram : node.name === 'w:object' ? THINGS.object : node.name === 'w:ruby' ? null : THINGS.drawing
    if (!what) return { kind: 'field', label: findAll(find(node, 'w:rubyBase') || { kids: [] }, 'w:t').map(textOf).join('') || '…' }
    this.left.add(what[1])
    return { kind: 'thing', label: label ? `${what[0]}: ${label}` : what[0] }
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
      gap(spanOf(kid(trPr, 'w:gridBefore'), 0))
      const next = new Map()
      for (const tc of under(tr, 'w:tc')) {
        const tcPr = kid(tc, 'w:tcPr')
        const span = spanOf(kid(tcPr, 'w:gridSpan'), 1)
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
      gap(spanOf(kid(trPr, 'w:gridAfter'), 0))
      open.clear()
      for (const [k, v] of next) open.set(k, v)
      row.width = c
      width = Math.max(width, c)
      rows.push(row)
    }
    // Rows that stop short are filled out, for the editor.
    for (const row of rows) for (let c = row.width; c < width; c++) row.cells.push({ filler: true, col: c, colspan: 1, rowspan: 1, units: [blank()] })
    // (Every row of its own, somewhere: or it isn't a table the editor can hold.)
    if (!rows.length || rows.some((r) => !r.cells.length)) return this.keptBlock(tbl, $t('Table: {map}', { map: findAll(tbl, 'w:t').map(textOf).join(' ').slice(0, 200) }))
    // Columns of different widths stay so, within the page.
    const sizes = kids(kid(tbl, 'w:tblGrid'), 'w:gridCol').map((g) => (Number(attr(g, 'w:w')) || 0) / 15)
    if (sizes.length === width && Math.min(...sizes) > 8 && Math.max(...sizes) > Math.min(...sizes) * 1.1) {
      const k = Math.min(1, 620 / sizes.reduce((x, y) => x + y, 0))
      for (const row of rows) for (const c of row.cells) c.wide = sizes.slice(c.col, c.col + c.colspan).map((x) => Math.round(x * k))
    }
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
    const line = async (kind, which = 'default') => {
      const ref = kids(sect, `w:${kind}Reference`).find((r) => (attr(r, 'w:type') || 'default') === which)
      const part = ref && this.rels.get(attr(ref, 'r:id'))?.target
      const xml = part && await this.pkg.text(part)
      return xml ? headerText(parseXml(xml), (p) => { const pPr = kid(p, 'w:pPr'); return { ...this.styles.resolve(attr(kid(pPr, 'w:pStyle'), 'w:val')).p, ...this.styles.para(pPr) }.align }) : ''
    }
    const own = kid(sect, 'w:titlePg')
    const first = own && !/^(0|false|off)$/.test(attr(own, 'w:val') || '1') ? { header: await line('header', 'first'), footer: await line('footer', 'first') } : null
    const columns = Number(attr(kid(sect, 'w:cols'), 'w:num')) || 1
    return normalizePage({ size: paper, orientation: w > h ? 'landscape' : 'portrait', margins: { top: margin('top'), right: margin('right'), bottom: margin('bottom'), left: margin('left') }, header: await line('header'), footer: await line('footer'), first, columns })
  }
}

// A character style and what it's built on, without the paragraph's.
function charChain (styles, id) {
  const chain = []
  for (let s = styles.byId.get(id); s && !chain.includes(s) && chain.length < 30; s = styles.byId.get(s.on)) chain.unshift(s)
  return Object.assign({}, ...chain.map((s) => s.r))
}

// A header or footer as one line, its page numbers as {page}, and tabs
// between what's at the left, in the middle and at the right.
function headerText (root, alignOf) {
  const places = { left: [], center: [], right: [] }
  const put = (where, words) => { const w = words.trim(); if (w && !places[where].includes(w)) places[where].push(w) }
  for (const p of findAll(root, 'w:p')) {
    let out = ''
    let field = null
    for (const n of findAll(p, 'w:t').concat(findAll(p, 'w:fldChar'), findAll(p, 'w:instrText'), findAll(p, 'w:tab').filter((t) => t.up?.name === 'w:r'), findAll(p, 'w:ptab'), findAll(p, 'w:fldSimple')).sort((a, b) => a.start - b.start)) {
      if (n.name === 'w:fldChar') { const t = attr(n, 'w:fldCharType'); if (t === 'begin') field = { code: '' }; else if (t === 'separate' && field) { field.name = nameOf(field.code); if (field.name) out += field.name } else if (t === 'end') { if (field && field.name === undefined) out += nameOf(field.code); field = null } } else if (n.name === 'w:instrText') { if (field) field.code += textOf(n) } else if (n.name === 'w:fldSimple') { const s = nameOf(attr(n, 'w:instr') || ''); if (s) { out += s; for (const t of findAll(n, 'w:t')) t.said = true } } else if (n.name === 'w:tab' || n.name === 'w:ptab') out += '\t'
      else if (!field?.name && !n.said) out += textOf(n)
    }
    if (!out.trim()) continue
    const bits = out.split('\t')
    if (bits.length === 1) put({ center: 'center', right: 'right' }[alignOf(p)] || 'left', out)
    else { put('left', bits[0]); if (bits.length > 2) put('center', bits[1]); put('right', bits.slice(bits.length > 2 ? 2 : 1).join(' ')) }
  }
  return placed(Object.fromEntries(Object.entries(places).map(([k, v]) => [k, v.join('   ')])))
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
