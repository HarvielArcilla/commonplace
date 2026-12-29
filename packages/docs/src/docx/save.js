// Saves a document back into the Word file it was opened from. The file is
// read again (read.js) and set beside the document as it was then (base)
// and as it is now. Paragraphs nobody touched go back letter for letter;
// in one that was edited, only the runs that changed are written anew, and
// they keep whatever else was set on them. Styles, headers, charts,
// fields and all the rest of the file stay as they are. A change suggested
// here is a tracked change there, and a comment a comment (comments.js).

import { $t } from '@commonplace/words'
import { kids, kid, attr, xmlOf, openTag, withAttrs, withProps, splice, esc, unesc, parseXml, findAll, align, rising, matchUp } from '@commonplace/formats/ooxml'
import { COLUMN_GAP, looksChanged, normalizePage, pageInches, pageLine, readLook } from '../page.js'
import { dataUrlToBuffer, imageType, imageSize } from '@commonplace/formats/image-size'
import { sameLook, markKey } from '../marks.js'
import { Word, INDENT, refOf } from './read.js'
import { PENS } from './styles.js'
import { saveComments, markReplies, rangeStart, rangeEnd, authorOf, dateOf } from './comments.js'
import { readThreads } from '@commonplace/core/threads'
import { toOmml } from './math.js'
import { partsOf } from '../entries.js'
import { captionsIn, flatten, keyOf, pair, layout, seen, isPara, blankEnd } from '../units.js'
import { CONTENT_FIELD } from '../index.js'

const PPR = 'pStyle keepNext keepLines pageBreakBefore framePr widowControl numPr suppressLineNumbers pBdr shd tabs suppressAutoHyphens kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN bidi adjustRightInd snapToGrid spacing ind contextualSpacing mirrorIndents suppressOverlap jc textDirection textAlignment textboxTightWrap outlineLvl divId cnfStyle rPr sectPr pPrChange'.split(' ').map((x) => `w:${x}`)
const RPR = 'ins del moveFrom moveTo rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color spacing w kern position sz szCs highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath'.split(' ').map((x) => `w:${x}`)
const TCPR = 'cnfStyle tcW gridSpan hMerge vMerge tcBorders shd noWrap tcMar textDirection tcFitText vAlign hideMark'.split(' ').map((x) => `w:${x}`)
const TRPR = 'cnfStyle divId gridBefore gridAfter wBefore wAfter cantSplit trHeight tblHeader tblCellSpacing jc hidden'.split(' ').map((x) => `w:${x}`)
const SECT = 'headerReference footerReference footnotePr endnotePr type pgSz pgMar paperSrc pgBorders lnNumType pgNumType cols formProt vAlign noEndnote titlePg textDirection bidi rtlGutter docGrid printerSettings sectPrChange'.split(' ').map((x) => `w:${x}`)
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.'
const PENS_BY = new Map(Object.entries(PENS).map(([name, hex]) => [hex, name]))
const JC = { left: 'left', center: 'center', right: 'right', justify: 'both' }

export async function saveDocx (bytes, base, now) {
  const w = await Word.open(bytes)
  const s = new Save(w)
  const was = flatten(base.getXmlFragment(CONTENT_FIELD))
  const is = flatten(now.getXmlFragment(CONTENT_FIELD))
  pair(w.units, was)
  s.lists(is, was)
  s.suggestions = now.getMap('suggestions')
  const threads = readThreads(now)
  const words = every(is).flatMap((u) => u.tokens)
  // (A comment on words that aren't there any more has nowhere to be.)
  const about = new Set(words.flatMap((t) => t.m.com || []))
  const before = readThreads(base)
  const comments = await saveComments(w.pkg, w.comments, before, threads.filter((t) => about.has(t.id) || before.some((x) => x.id === t.id)))
  s.mark(every(is), every(was), comments, before)
  s.live = new Set([...words.map((t) => t.m), ...every(is).map((u) => u.mark || {})].flatMap((m) => [m.ins, m.del]).filter(Boolean))
  s.lived = new Set(every(was).flatMap((u) => [...u.tokens.map((t) => t.m), u.mark || {}]).flatMap((m) => [m.ins, m.del]).filter(Boolean))
  s.restyle(readLook(now))
  s.headings = is.filter((u) => u.k[0] === 'h' && u.k !== 'hr')
  s.captioned = captionsIn(is)
  let xml = splice(w.xml, [{ from: w.body.from, to: w.body.to, text: await s.compose(is, was, w.body.from, w.body.to) }])
  if (s.removed) xml = tidy(xml)
  if (comments.gone.length || comments.replies.length || s.moved.size) xml = markReplies(xml, { ...comments, moved: s.moved })
  xml = await s.page(xml, base, now)
  if (xml !== w.xml) w.pkg.setXml(w.pkg.main, xml)
  await s.finish()
  return w.pkg.changed.size ? w.pkg.toBuffer() : bytes
}

// Every unit, those in tables too.
const every = (units) => units.flatMap((u) => [u, ...(u.rows || []).flatMap((r) => r.cells.flatMap((c) => every(c.units)))])

class Save {
  constructor (w) {
    this.w = w
    this.links = new Map() // where to -> { open }
    this.runs = new Map()
    this.tracks = new Map() // a suggestion -> what's around its words
    this.starts = new Map() // a token -> the comments that start at it
    this.ends = new Map()
    this.change = Math.max(0, ...[...w.xml.matchAll(/<w:(?:ins|del|moveFrom|moveTo|rPrChange|pPrChange|bookmarkStart)\b[^>]*?w:id="(\d+)"/g)].map((m) => Number(m[1])))
    this.newStyles = []
    this.newLists = []
    this.restyled = new Set() // kinds of paragraph whose words look different now
    this.styleEdits = []
    this.used = new Set()
    this.rootHas = (prefix) => new RegExp(`\\sxmlns:${prefix}=`).test(w.root.attrs)
  }

  // ---- comments and suggested changes ---------------------------------------------------

  // Where new comments start and end, and ones that are about something
  // else than they were.
  mark (is, was, { ids }, before) {
    this.moved = new Set()
    const covers = (units, thread) => JSON.stringify(units.map((u) => [u.id, u.tokens.filter((t) => t.m.com?.includes(thread)).map((t) => t.key).join('')]).filter(([, x]) => x))
    const all = new Map(ids)
    for (const { id: thread } of before) {
      const now = covers(is, thread)
      if (now !== '[]' && now !== covers(was, thread)) { all.set(thread, thread.slice(1)); this.moved.add(thread.slice(1)) } else all.delete(thread)
    }
    const words = is.flatMap((u) => u.tokens)
    for (const [thread, id] of all) {
      const own = words.filter((t) => t.m.com?.includes(thread))
      if (!own.length) continue
      const put = (map, t) => map.set(t, [...(map.get(t) || []), id])
      put(this.starts, own[0])
      put(this.ends, own.at(-1))
    }
  }

  // What's around the words of a suggestion: a tracked change by whoever
  // suggested it.
  track (kind, id) {
    const key = `${kind}:${id}`
    if (!this.tracks.has(key)) {
      const by = this.suggestions?.get(id)
      this.tracks.set(key, { tracked: kind, id, about: `w:author="${esc(authorOf(by?.userId))}"${by?.at ? ` w:date="${dateOf(by.at)}"` : ''}`, close: `</w:${kind}>` })
    }
    return this.tracks.get(key)
  }

  // What should be around a token, for the suggestion it's part of now.
  tracked (stack, was, now) {
    const own = (k) => (was[k] || null) === (now[k] || null)
    if (own('ins') && own('del')) return stack
    const rest = stack.filter((s) => !s.tracked || (s.tracked === 'ins' && was.del && !now.del && !now.ins))
    return now.del ? [...rest, this.track('del', now.del)] : now.ins ? [...rest, this.track('ins', now.ins)] : rest
  }

  // ---- a run of units: the body, or a cell ---------------------------------------------

  async compose (now, was, from, to) {
    const src = this.w.xml
    const real = was.filter((u) => u.file)
    const { match, taken } = matchUp(now, real, keyOf)
    const stay = rising(match)

    const edits = []
    let place = null // where what's new goes: after the last one that stayed
    let tail = [] // the words cut off the last one, which may be the next
    const first = real[0]?.file.src
    const start = first ? (first.box ? outer(first.box).start : first.start) : from
    for (let n = 0; n < now.length; n++) {
      const u = now[n]
      const b = match[n] >= 0 ? real[match[n]] : null
      if (n === now.length - 1 && !b && !real.some((x) => x.id === u.id) && to && blankEnd(u, real)) break // (the editor's empty last line)
      const next = b && !taken.has(match[n] + 1) ? real[match[n] + 1] : null
      const { xml, rest } = await this.unit(u, b, { next, tail, before: now[n - 1], beforeWas: match[n - 1] >= 0 ? real[match[n - 1]] : null, after: now[n + 1], afterWas: match[n + 1] >= 0 ? real[match[n + 1]] : null })
      tail = rest || []
      if (stay.has(n)) {
        const f = b.file.src
        if (xml !== null) edits.push({ from: f.start, to: f.end, text: xml })
        place = f.after ?? f.end
      } else {
        const text = xml ?? src.slice(b.file.src.start, b.file.src.end)
        edits.push({ from: place ?? start, to: place ?? start, text })
      }
    }
    // What's gone from where it was (deleted, or moved).
    const stayed = new Set([...stay].map((n) => match[n]))
    real.forEach((u, i) => {
      if (stayed.has(i)) return
      this.removed = true
      const f = u.file.src
      edits.push({ from: f.start, to: f.end, text: taken.has(i) ? '' : this.remains(u) })
    })
    // (An end of a box can be past a later edit's start only if that edit
    // is outside the box; the order they're made in settles ties.)
    return splice(src, edits, from, to)
  }

  // What a deleted paragraph leaves: a section's page setup, and the ends
  // of anything that began elsewhere.
  remains (u) {
    const f = u.file.src
    const xml = this.w.xml.slice(f.start, f.end)
    const ends = []
    for (const m of xml.matchAll(/<w:(bookmark|commentRange|perm|moveFromRange|moveToRange)(Start|End)\b[^>]*?\/>/g)) {
      const id = /w:id="([^"]*)"/.exec(m[0])?.[1]
      const other = m[2] === 'Start' ? 'End' : 'Start'
      if (!new RegExp(`<w:${m[1]}${other}\\b[^>]*w:id="${id}"`).test(xml)) ends.push(m[0])
    }
    const sect = f.sect && kid(f.node, 'w:pPr', 'w:sectPr')
    return ends.join('') + (sect ? `<w:p><w:pPr>${xmlOf(sect)}</w:pPr></w:p>` : '')
  }

  // One unit's XML: null if it's as it was.
  async unit (u, b, near) {
    if (b && keyOf(u) === keyOf(b) && !this.restyled.has(u.k) && !(u.k === 'table' && this.restyled.size)) return { xml: null }
    if (u.k === 'table') return { xml: b?.k === 'table' ? await this.table(u, b) : await this.newTable(u) }
    if (u.k === 'kept') { const t = this.w.things.get(u.attrs.ref); return { xml: t?.block ? t.xml : t ? `<w:p><w:r>${t.xml}</w:r></w:p>` : para('', words(u.attrs.label || '')) } }
    if (u.k === 'toc') return { xml: para('', words($t('Contents'), '<w:rPr><w:b/><w:sz w:val="28"/></w:rPr>')) + this.headings.map((h) => para(Number(h.k[1]) > 1 ? `<w:pPr><w:ind w:left="${(Number(h.k[1]) - 1) * 360}"/></w:pPr>` : '', words(h.tokens.map((t) => (t.atom ? '' : t.key)).join('') || $t('Untitled heading')))).join('') }
    if (u.k === 'image' && b?.k === 'image' && u.image.src === b.image.src) return { xml: this.resized(b.file.src.node, u.image, b.image) }
    const f = b?.file.src
    const open = f ? openTag(f.node) : '<w:p>'
    const pPr = this.props(u, b, near)
    if (u.k === 'hr') return { xml: `${open}${withProps(pPr, 'w:pPr', PPR, { 'w:pBdr': '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="C9CDD5"/></w:pBdr>' })}</w:p>` }
    if (u.k === 'break') return { xml: `${open}${pPr}<w:r><w:br w:type="page"/></w:r></w:p>` }
    if (u.k === 'math') { const m = toOmml(u.latex); return { xml: `${open}${pPr}${m ? `<m:oMathPara${this.ns('m')}>${m}</m:oMathPara>` : words(u.latex)}</w:p>` } }
    if (u.k === 'image') { const run = await this.picture(u.image); return { xml: `${open}${b ? pPr : withProps(pPr, 'w:pPr', PPR, { 'w:jc': '<w:jc w:val="center"/>' })}${run}</w:p>` } }
    const own = (b && isPara(b) ? b.file.tokens : []).filter((t) => t.key !== undefined || !this.moved.size || !this.moved.has(/<w:comment(?:RangeStart|RangeEnd|Reference)\b[^>]*?w:id="([^"]*)"/.exec(t.xml || '')?.[1]))
    const pool = near.next && isPara(near.next) ? near.next.file.tokens.filter(seen) : near.tail && !b ? near.tail : []
    const { xml, rest } = await this.inline(u, own, pool, { changed: b && (b.k !== u.k || this.restyled.has(u.k)), hint: !b && near.beforeWas && isPara(near.beforeWas) && near.before.k === u.k ? near.beforeWas.file.tokens.filter((t) => t.run).at(-1) : null })
    return { xml: `${open}${pPr}${xml}</w:p>`, rest }
  }

  // ---- how a paragraph is set -------------------------------------------------------------

  props (u, b, { before, beforeWas, after, afterWas }) {
    // A new paragraph is set like the one it follows, if it's the same kind.
    const alike = (x) => x && x.k === u.k && x.quote === u.quote && Boolean(x.list?.item) === Boolean(u.list?.item)
    const like = b || (alike(before) && beforeWas?.file && isPara(beforeWas) ? beforeWas : null) || (alike(after) && afterWas?.file && isPara(afterWas) ? afterWas : null)
    const f = like?.file.src
    let pPr = f?.pPr || ''
    const [mark, had] = [u.mark || {}, b?.mark || {}]
    const was = like || { k: 'p', align: null, indent: 0, first: 0, line: null, quote: false, list: null }
    const set = {}
    if (!b && pPr) {
      Object.assign(set, { 'w:sectPr': null, 'w:pageBreakBefore': null, 'w:framePr': null })
      const own = kid(parseXml(pPr), 'w:rPr')
      if (own && (kid(own, 'w:ins') || kid(own, 'w:del'))) set['w:rPr'] = withProps(xmlOf(own), 'w:rPr', RPR, { 'w:ins': null, 'w:del': null }) || null
    }
    // (A break that's suggested is said on the paragraph it ends.)
    if (mark.ins !== had.ins || mark.del !== had.del) {
      const own = set['w:rPr'] ?? (pPr && kid(parseXml(pPr), 'w:rPr') ? xmlOf(kid(parseXml(pPr), 'w:rPr')) : '')
      const [kind] = Object.keys(mark)
      set['w:rPr'] = withProps(own, 'w:rPr', RPR, { 'w:ins': null, 'w:del': null, ...(kind ? { [`w:${kind}`]: `<w:${kind} w:id="${++this.change}" ${this.track(kind, mark[kind]).about}/>` } : {}) }) || null
    }
    const style = (id) => { set['w:pStyle'] = id ? `<w:pStyle w:val="${esc(id)}"/>` : null }
    if (u.k !== was.k || u.quote !== was.quote) {
      style(u.k[0] === 'h' && u.k !== 'hr' ? this.style(u.k) : u.k === 'code' ? this.style('code') : u.quote ? this.style('quote') : null)
      set['w:outlineLvl'] = null
      if (was.k === 'hr') set['w:pBdr'] = null
    }
    const l = u.list
    const wl = was.list
    if (l?.item) {
      if (!wl?.item || wl.kind !== l.kind || wl.depth !== l.depth || (!b && l.key !== wl.key)) {
        const { num, ilvl } = this.numberOf(l)
        set['w:numPr'] = `<w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="${num}"/></w:numPr>`
        set['w:ind'] = null
      }
    } else if (wl?.item) {
      set['w:numPr'] = null
      set['w:ind'] = null
      if (u.k === 'p' && !u.quote && (f?.style.p.num || /^list/i.test(f?.style.style?.name || ''))) style(null)
    }
    if (l && !l.item) set['w:ind'] = `<w:ind w:left="${INDENT * (l.depth + 1)}"/>`
    else if (!l?.item && (u.indent !== was.indent || u.first !== was.first)) {
      const p = wl?.item ? {} : f?.props || {}
      const patch = {}
      if (u.indent !== was.indent) Object.assign(patch, { 'w:left': u.indent ? Math.max(0, (p.left || 0) + (u.indent - was.indent) * INDENT) : 0, 'w:start': null })
      if (u.first !== was.first) Object.assign(patch, { 'w:firstLine': u.first ? INDENT : 0, 'w:hanging': null })
      const ind = pPr && !wl?.item ? kid(parseXml(pPr), 'w:ind') : null
      set['w:ind'] = withAttrs(ind ? xmlOf(ind) : '<w:ind/>', patch)
    }
    if ((u.line ?? null) !== (was.line ?? null)) {
      const own = pPr ? kid(parseXml(pPr), 'w:spacing') : null
      set['w:spacing'] = withAttrs(own ? xmlOf(own) : '<w:spacing/>', { 'w:line': Math.round((u.line ?? (this.w.look[u.k] || this.w.look.p).line) * 240), 'w:lineRule': 'auto' })
    }
    if (u.align !== was.align) set['w:jc'] = `<w:jc w:val="${JC[u.align || 'left']}"/>`
    if (Object.keys(set).length) pPr = withProps(pPr, 'w:pPr', PPR, set)
    return pPr
  }

  // The style for a kind of paragraph, added to the file if it has none.
  style (k) {
    const { styles } = this.w
    const [type, name] = { h1: ['paragraph', 'heading 1'], h2: ['paragraph', 'heading 2'], h3: ['paragraph', 'heading 3'], quote: ['paragraph', 'Quote'], code: ['paragraph', 'Code'], link: ['character', 'Hyperlink'] }[k]
    const have = styles.byName.get(`${type}:${name.toLowerCase()}`)
    if (have) return have.id
    let id = { h1: 'Heading1', h2: 'Heading2', h3: 'Heading3', quote: 'Quote', code: 'Code', link: 'Hyperlink' }[k]
    while (styles.byId.has(id)) id += '1'
    const normal = styles.normal ? `<w:basedOn w:val="${esc(styles.normal.id)}"/>` : ''
    const look = this.w.look[k]
    const level = Number(k[1]) - 1
    const body = {
      code: '<w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F3F4F6"/><w:spacing w:before="0" w:after="0" w:line="260" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/><w:sz w:val="20"/></w:rPr>',
      quote: '<w:pPr><w:pBdr><w:left w:val="single" w:sz="12" w:space="12" w:color="A9B8DA"/></w:pBdr><w:ind w:left="540"/></w:pPr>',
      link: '<w:rPr><w:color w:val="284B8C"/><w:u w:val="single"/></w:rPr>'
    }[k] || `<w:pPr><w:keepNext/><w:spacing w:before="${Math.round(look.before * 20)}" w:after="${Math.round(look.after * 20)}" w:line="${Math.round(look.line * 240)}" w:lineRule="auto"/><w:outlineLvl w:val="${level}"/></w:pPr><w:rPr><w:rFonts w:ascii="${esc(look.font)}" w:hAnsi="${esc(look.font)}" w:cs="${esc(look.font)}"/>${look.bold ? '<w:b/>' : ''}${look.italic ? '<w:i/>' : ''}${look.color ? `<w:color w:val="${look.color}"/>` : ''}<w:sz w:val="${Math.round(look.size * 2)}"/></w:rPr>`
    this.newStyles.push(`<w:style w:type="${type}" w:styleId="${id}"><w:name w:val="${name}"/>${type === 'paragraph' ? normal + (k === 'code' ? '' : normal && `<w:next w:val="${esc(styles.normal.id)}"/>`) : ''}<w:qFormat/>${body}</w:style>`)
    const made = { id, name, type, r: {}, p: {} }
    styles.byId.set(id, made)
    styles.byName.set(`${type}:${name.toLowerCase()}`, made)
    return id
  }

  // Styles that were made to look different here: the file's own styles say
  // so. (Headings are built on the normal text, so when that changes they
  // say in full what they look like.)
  restyle (look) {
    const changed = looksChanged(this.w.look, look)
    if (!changed.length) return
    const { styles } = this.w
    for (const { k, words } of changed) if (words) this.restyled.add(k)
    const kinds = changed.some((x) => x.k === 'p') ? ['p', ...['h1', 'h2', 'h3'].filter((k) => styles.heading(Number(k[1])))] : changed.map((x) => x.k)
    this.w.look = look
    for (const k of kinds) {
      const id = k === 'p' ? styles.normal?.id : styles.heading(Number(k[1]))
      const l = look[k]
      const pPr = (was) => { const own = was ? kid(parseXml(was), 'w:spacing') : null; return withProps(was, 'w:pPr', PPR, { 'w:spacing': withAttrs(own ? xmlOf(own) : '<w:spacing/>', { 'w:before': Math.round(l.before * 20), 'w:after': Math.round(l.after * 20), 'w:line': Math.round(l.line * 240), 'w:lineRule': 'auto', 'w:beforeAutospacing': null, 'w:afterAutospacing': null }) }) }
      const flag = (n, on) => (on ? `<w:${n}/>` : `<w:${n} w:val="0"/>`)
      const rPr = (was) => withProps(was, 'w:rPr', RPR, { 'w:rFonts': `<w:rFonts w:ascii="${esc(l.font)}" w:hAnsi="${esc(l.font)}" w:cs="${esc(l.font)}"/>`, 'w:b': flag('b', l.bold), 'w:bCs': flag('bCs', l.bold), 'w:i': flag('i', l.italic), 'w:iCs': flag('iCs', l.italic), 'w:color': `<w:color w:val="${l.color || 'auto'}"/>`, 'w:sz': `<w:sz w:val="${Math.round(l.size * 2)}"/>`, 'w:szCs': `<w:szCs w:val="${Math.round(l.size * 2)}"/>` })
      const node = id && styles.byId.get(id).node
      if (node) {
        const has = (name) => { const n = kid(node, name); return n ? xmlOf(n) : '' }
        this.styleEdits.push({ from: node.start, to: node.end, text: `${openTag(node)}${kids(node).filter((n) => n.name !== 'w:pPr' && n.name !== 'w:rPr').map(xmlOf).join('')}${pPr(has('w:pPr'))}${rPr(has('w:rPr'))}</w:style>` })
      } else if (k === 'p') this.newStyles.push(`<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/>${pPr('')}${rPr('')}</w:style>`)
      else this.style(k)
    }
  }

  // ---- lists ------------------------------------------------------------------------------

  // Each list's number in the file: that of an item it had already.
  lists (is, was) {
    this.numbers = new Map()
    const old = new Map()
    every(was).forEach((u) => { if (u.list?.item && u.file) old.set(u.id, { num: u.file.src.num, ilvl: u.file.src.ilvl, kind: u.list.kind, depth: u.list.depth }) })
    every(is).forEach((u) => { const o = u.list?.item && old.get(u.id); if (o && o.kind === u.list.kind && o.depth === u.list.depth && !this.numbers.has(u.list.key)) this.numbers.set(u.list.key, o) })
  }

  numberOf (l) {
    const have = this.numbers.get(l.key)
    if (have) return have
    const up = l.up && this.numbers.get(l.up)
    let out = null
    if (up && this.w.styles.levels.get(up.num)?.[up.ilvl + 1]?.kind === l.kind) out = { num: up.num, ilvl: up.ilvl + 1 }
    else {
      const num = String(Math.max(0, ...[...this.w.styles.levels.keys()].map(Number).filter(Number.isFinite), ...this.newLists.map((x) => Number(x.num))) + 1)
      const ilvl = Math.min(8, l.depth)
      this.newLists.push({ num, kind: l.kind, start: l.start, ilvl })
      this.w.styles.levels.set(num, Array.from({ length: 9 }, () => ({ kind: l.kind })))
      out = { num, ilvl }
    }
    this.numbers.set(l.key, out)
    return out
  }

  // ---- words -------------------------------------------------------------------------------

  async inline (u, own, pool, { changed, hint }) {
    const look = this.w.look[u.k] || this.w.look.p
    const shown = own.filter(seen)
    const all = [...shown, ...pool]
    const from = align(all.map((t) => t.key), u.tokens.map((t) => t.key))
    const items = []
    let i = 0 // how far through its own (with what's out of sight)
    let last = null // the token before
    const until = (t) => { while (i < own.length && own[i] !== t) { if (own[i].key === undefined) items.push(own[i]); i++ } if (own[i] === t) i++ }
    const comments = (map, t, write) => { for (const id of map.get(t) || []) items.push({ raw: true, xml: write(id), stack: [] }) }
    let spare = shown.filter((t, n) => t.note && !from.includes(n)) // (footnotes reworded)
    for (let n = 0; n < u.tokens.length; n++) {
      const want = u.tokens[n]
      const t = from[n] >= 0 ? all[from[n]] : null
      if (t) {
        if (from[n] < shown.length) until(t)
        comments(this.starts, want, rangeStart)
        items.push(this.dress(t, want, look, changed))
        comments(this.ends, want, rangeEnd)
        last = t
        continue
      }
      // New: like what's before it, or after.
      const nextOwn = from.slice(n + 1).find((x) => x >= 0)
      const model = last || (nextOwn !== undefined ? all[nextOwn] : null) || own.find((x) => x.run) || hint
      const note = want.atom?.type === 'footnote' ? spare.shift() : null
      // (A caption counted again stays inside the bookmark it's in.)
      const same = want.atom?.type === 'chip' && want.atom.attrs.kind === 'number' && own.slice(i).find((x) => x.atom?.type === 'chip' && x.atom.attrs.ref === want.atom.attrs.ref)
      if (same) until(same)
      comments(this.starts, want, rangeStart)
      items.push(await this.fresh(want, note || same || model, look, changed, note, Boolean(same)))
      comments(this.ends, want, rangeEnd)
    }
    until(null)
    spare = null
    const lastSeen = Math.max(-1, ...from.filter((x) => x >= 0 && x < all.length))
    const xml = this.write(items.filter((t) => !t.dropped))
    return { xml, rest: all.slice(lastSeen + 1) }
  }

  // One of the file's own tokens, as it should look now.
  dress (t, want, look, changed) {
    // (What isn't words can't show a suggestion here: it's part of one until
    // that's been answered.)
    const settled = (stack) => (stack.some((s) => s.tracked && this.lived.has(s.id) && !this.live.has(s.id)) ? stack.filter((s) => !s.tracked) : stack)
    if (t.raw || (t.atom && t.atom.type !== 'kept')) return { ...t, of: t, stack: settled(this.wrap(t, want.m.link ?? t.m?.link)) }
    if (t.atom) return { ...t, of: t, stack: settled(t.stack) }
    const stack = t.key === '\n' ? settled(this.wrap(t, want.m.link)) : this.tracked(this.wrap(t, want.m.link), t.m, want.m)
    const anew = Boolean(t.m.del) !== Boolean(t.key === '\n' ? t.m.del : want.m.del) // (deleted words are written another way)
    if (!changed && sameLook(t.m, want.m)) return { ...t, of: t, stack, anew }
    return { ...t, of: t, stack, anew, rPr: this.look(t, want.m, look, changed) }
  }

  async fresh (want, model, look, changed, note, again = false) {
    const run = model?.run || null
    const m = want.m
    const plain = run && !model.m.code && !m.code
    const rPr = this.look(run ? { run, m: model.m } : null, m, look, changed || !plain)
    const stack = this.tracked(this.wrap(model ? { stack: model.stack.filter((s) => !s.tracked), m: model.m } : { stack: [], m: {} }, m.link), {}, m)
    if (want.key === '\n') return { xml: '<w:br/>', rPr, stack }
    if (!want.atom) return want.key === '\t' ? { xml: '<w:tab/>', rPr, stack } : { key: want.key, rPr, stack }
    const a = want.atom.attrs
    if (want.atom.type === 'footnote') return { xml: await this.footnote(a.text || '', note), rPr: note ? note.run.rPr : '<w:rPr><w:vertAlign w:val="superscript"/></w:rPr>', stack }
    if (want.atom.type === 'inlineMath') { const x = toOmml(a.latex); return x ? { raw: true, xml: x.replace('<m:oMath', `<m:oMath${this.ns('m')}`), stack } : { words: a.latex, rPr, stack } }
    if (want.atom.type === 'chip' && ['number', 'see'].includes(a.kind)) return { raw: true, xml: this.counted(a, rPr, again), stack }
    if (want.atom.type === 'kept') {
      const t = this.w.things.get(a.ref)
      if (t && !t.block) return /^<(?:w:r[ >]|w:hyperlink|w:fldSimple|m:)/.test(t.xml) ? { raw: true, xml: t.xml, stack } : { xml: t.xml, rPr, stack }
      if (a.kind === 'picture' && a.src) return { raw: true, xml: await this.picture({ src: a.src, alt: a.label, width: Number(a.width), height: Number(a.height) }), stack }
      return { words: a.kind === 'thing' || !a.label ? '' : a.label, rPr, stack }
    }
    return { words: a.label || '', rPr, stack }
  }

  // What's around a token, with the link it should have.
  wrap (t, link) {
    const has = t.stack.find((s) => s.href)
    if ((has?.href || null) === (link || null) || (!has && link && t.m?.link === link)) return t.stack
    const rest = t.stack.filter((s) => !s.href)
    if (!link) return rest
    if (!this.links.has(link)) this.links.set(link, { href: link, to: link })
    const at = rest.findIndex((s) => s.tracked)
    return at < 0 ? [...rest, this.links.get(link)] : [...rest.slice(0, at), this.links.get(link), ...rest.slice(at)]
  }

  // A run's properties, changed to look as `to` says and otherwise as
  // they were.
  look (t, to, look, afresh) {
    const run = t?.run
    const from = afresh || !t ? {} : t.m
    const inherit = afresh || !t ? look : run.inherit
    const rPr = run?.rPr || ''
    const key = `${rPr}\u0000${markKey(from)}\u0000${markKey(to)}\u0000${afresh}\u0000${inherit.font}${inherit.size}${inherit.color}${inherit.bold}${inherit.italic}\u0000${look.font}${look.size}${look.color}`
    if (this.runs.has(key)) return this.runs.get(key)
    const set = {}
    if (afresh) for (const n of 'rStyle rFonts b bCs i iCs color sz szCs highlight u shd vertAlign strike dstrike'.split(' ')) set[`w:${n}`] = null
    const flag = (k, tags, on, off) => { if (Boolean(to[k]) !== Boolean(from[k])) tags.forEach((tag, i) => { set[tag] = to[k] ? on(tag) : inherit[k] && !i ? off(tag) : null }) }
    const yes = (tag) => `<${tag}/>`
    const no = (tag) => `<${tag} w:val="0"/>`
    flag('bold', ['w:b', 'w:bCs'], yes, no)
    flag('italic', ['w:i', 'w:iCs'], yes, no)
    flag('underline', ['w:u'], () => '<w:u w:val="single"/>', () => '<w:u w:val="none"/>')
    if (Boolean(to.strike) !== Boolean(from.strike)) { set['w:strike'] = to.strike ? '<w:strike/>' : inherit.strike ? no('w:strike') : null; set['w:dstrike'] = null }
    const v = (m) => (m.superscript ? 'superscript' : m.subscript ? 'subscript' : null)
    if (v(to) !== v(from)) set['w:vertAlign'] = v(to) ? `<w:vertAlign w:val="${v(to)}"/>` : inherit.superscript || inherit.subscript ? '<w:vertAlign w:val="baseline"/>' : null
    // (A mark that's gone means "as the paragraph is": said out loud only
    // if the run's own style says otherwise.)
    const value = (k, write) => { if ((to[k] || null) === (from[k] || null)) return; const x = to[k] || (inherit[k] !== look[k] ? look[k] : null); write(x || null) }
    value('font', (f) => { set['w:rFonts'] = f ? `<w:rFonts w:ascii="${esc(f)}" w:hAnsi="${esc(f)}" w:cs="${esc(f)}"/>` : null })
    value('size', (n) => { set['w:sz'] = n ? `<w:sz w:val="${Math.round(n * 2)}"/>` : null; set['w:szCs'] = n ? `<w:szCs w:val="${Math.round(n * 2)}"/>` : null })
    value('color', (c) => { set['w:color'] = c ? `<w:color w:val="${c}"/>` : null })
    if ((to.highlight || null) !== (from.highlight || null)) {
      set['w:highlight'] = PENS_BY.has(to.highlight) ? `<w:highlight w:val="${PENS_BY.get(to.highlight)}"/>` : null
      set['w:shd'] = to.highlight && !PENS_BY.has(to.highlight) ? `<w:shd w:val="clear" w:color="auto" w:fill="${to.highlight}"/>` : null
    }
    if (Boolean(to.link) !== Boolean(from.link)) set['w:rStyle'] = to.link ? `<w:rStyle w:val="${this.style('link')}"/>` : null
    if (Boolean(to.code) !== Boolean(from.code)) {
      set['w:rStyle'] = null
      set['w:rFonts'] = to.code ? '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>' : null
      set['w:shd'] = to.code ? '<w:shd w:val="clear" w:color="auto" w:fill="F3F4F6"/>' : null
    }
    const out = Object.keys(set).length ? withProps(rPr, 'w:rPr', RPR, set) : rPr
    this.runs.set(key, out)
    return out
  }

  // Tokens as XML: runs put together again, inside what's around them.
  write (items) {
    let out = ''
    const open = []
    const around = (stack) => {
      let k = 0
      while (k < open.length && k < stack.length && open[k] === stack[k]) k++
      while (open.length > k) { const s = open.pop(); out += s.to ? '</w:hyperlink>' : s.close }
      for (; k < stack.length; k++) { open.push(stack[k]); out += stack[k].to ? `<w:hyperlink cp-to="${esc(stack[k].to)}">` : stack[k].about ? `<w:${stack[k].tracked} w:id="${++this.change}" ${stack[k].about}>` : stack[k].open }
    }
    const sameStack = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])
    for (let i = 0; i < items.length;) {
      const t = items[i]
      around(t.stack)
      if (t.raw) { out += t.xml; i++; continue }
      const rPr = t.rPr ?? t.run.rPr
      let j = i + 1
      while (j < items.length && !items[j].raw && (items[j].rPr ?? items[j].run?.rPr) === rPr && sameStack(items[j].stack, t.stack) && (items[j].run && t.run ? items[j].run === t.run || (items[j].run.open === t.run.open && (items[j].rPr !== undefined || t.rPr !== undefined)) : true)) j++
      const group = items.slice(i, j)
      i = j
      // A run nobody touched: as it was.
      const run = t.run
      if (run && group.length === run.tokens.length && group.every((x, n) => !x.anew && (x.of ? x.of === run.tokens[n] && x.rPr === undefined : x === run.tokens[n]))) { out += xmlOf(run.node); continue }
      out += `${run?.open || '<w:r>'}${rPr}`
      let text = ''
      const tag = t.stack.some((s) => s.tracked === 'del') ? 'w:delText' : 'w:t'
      const say = () => { if (text) out += `<${tag} xml:space="preserve">${esc(text)}</${tag}>`; text = '' }
      for (const x of group) {
        if (x.words !== undefined) text += x.words
        else if (x.xml !== undefined) { say(); out += x.xml } else text += x.key
      }
      say()
      out += '</w:r>'
    }
    around([])
    return out
  }

  // ---- pictures, notes, equations -----------------------------------------------------------

  ns (prefix) { return this.rootHas(prefix) ? '' : ` xmlns:${prefix}="${{ m: 'http://schemas.openxmlformats.org/officeDocument/2006/math', r: R }[prefix]}"` }

  async picture ({ src, alt, width, height }) {
    const { pkg } = this.w
    const file = dataUrlToBuffer(src)
    const type = file && (imageType(file.data) || { 'image/webp': 'webp', 'image/svg+xml': 'svg' }[file.mime])
    if (!type) return words(alt || '')
    const natural = imageSize(file.data) || { width: 400, height: 300 }
    const { width: page } = pageInches(this.w.setup)
    const room = Math.round((page - this.w.setup.margins.left - this.w.setup.margins.right) * 96)
    let w = width || natural.width
    let h = height || Math.round(w * natural.height / natural.width)
    if (w > room) { h = Math.round(h * room / w); w = room }
    const key = refOf(src)
    this.media ||= new Map()
    if (!this.media.has(key)) {
      const ext = type === 'jpg' ? 'jpeg' : type
      const path = pkg.free('word/media/image', `.${ext}`)
      pkg.set(path, file.data)
      await pkg.declareEnding(ext, `image/${ext === 'svg' ? 'svg+xml' : ext}`)
      this.media.set(key, await pkg.relate(pkg.main, 'image', relative(pkg.main, path)))
    }
    const id = this.nextId()
    const name = esc(alt || 'Picture')
    const size = `cx="${w * 9525}" cy="${h * 9525}"`
    return `<w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent ${size}/><wp:docPr id="${id}" name="Picture ${id}" descr="${name}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${this.media.get(key)}" xmlns:r="${R}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  }

  nextId () { this.ids ||= Math.max(0, ...[...this.w.xml.matchAll(/<wp:docPr\b[^>]*?\bid="(\d+)"/g)].map((m) => Number(m[1])).filter((n) => n < 1e9)); return ++this.ids }

  // The same picture at another size, or with other words for it.
  resized (node, now, was) {
    const edits = []
    const tag = (n, patch) => edits.push({ from: n.start, to: n.empty ? n.end : n.from, text: withAttrs(this.w.xml.slice(n.start, n.empty ? n.end : n.from), patch) })
    const [sx, sy] = [now.width && was.width ? now.width / was.width : 1, now.height && was.height ? now.height / was.height : now.width && was.width ? now.width / was.width : 1]
    if (sx !== 1 || sy !== 1) {
      const scale = (n) => tag(n, { cx: Math.max(1, Math.round(Number(attr(n, 'cx')) * sx)), cy: Math.max(1, Math.round(Number(attr(n, 'cy')) * sy)) })
      findAll(node, 'wp:extent').forEach(scale)
      findAll(node, 'pic:spPr').forEach((p) => { const e = kid(p, 'a:xfrm', 'a:ext'); if (e) scale(e) })
      for (const s of findAll(node, 'v:shape')) {
        const style = attr(s, 'style')
        if (style) tag(s, { style: style.replace(/((?:^|;)\s*width:)([\d.]+)/, (_a, k, v) => k + Math.round(v * sx * 100) / 100).replace(/((?:^|;)\s*height:)([\d.]+)/, (_a, k, v) => k + Math.round(v * sy * 100) / 100) })
      }
    }
    if (now.alt !== was.alt) findAll(node, 'wp:docPr').forEach((n) => tag(n, { descr: now.alt || '' }))
    return splice(this.w.xml, edits, node.start, node.end)
  }

  // A caption's number as Word counts them, and what points at one.
  // again: it's where it was, bookmark and all.
  counted ({ kind, ref, label }, rPr, again) {
    const { series, id } = partsOf(ref)
    const name = /^_Ref\w+$/.test(id) ? id : `_Ref${id.replace(/\W/g, '')}`.slice(0, 40)
    if (kind === 'see' && !this.captioned.has(ref)) return `<w:r>${rPr}<w:t xml:space="preserve">${esc(label)}</w:t></w:r>`
    const field = `<w:fldSimple w:instr="${kind === 'see' ? ` REF ${name} \\h ` : ` SEQ ${esc(series.replace(/\s+/g, '_') || 'Figure')} \\* ARABIC `}"><w:r>${rPr}<w:t>${esc(label)}</w:t></w:r></w:fldSimple>`
    if (kind === 'see' || !id || again) return field
    const n = ++this.change
    return `<w:bookmarkStart w:id="${n}" w:name="${name}"/>${field}<w:bookmarkEnd w:id="${n}"/>`
  }

  async footnote (text, was) {
    const lines = text.split('\n')
    const body = (first) => lines.map((t, i) => `<w:p>${first && i === 0 ? '' : ''}${i === 0 ? '<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>' : ''}<w:r><w:t xml:space="preserve">${esc(t)}</w:t></w:r></w:p>`).join('')
    const { pkg } = this.w
    if (!this.w.notesPart) {
      this.w.notesPart = 'word/footnotes.xml'
      pkg.setXml(this.w.notesPart, `<w:footnotes xmlns:w="${W}"><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote></w:footnotes>`)
      await pkg.declare(this.w.notesPart, `${TYPE}footnotes+xml`)
      await pkg.relate(pkg.main, 'footnotes', relative(pkg.main, this.w.notesPart))
    }
    const xml = await pkg.text(this.w.notesPart)
    const root = parseXml(xml)
    const notes = kids(root, 'w:footnote')
    if (was) {
      // Reworded: its first words' run says how they look.
      const n = notes.find((x) => attr(x, 'w:id') === was.note)
      if (n) {
        const p = kids(n, 'w:p')
        const runs = findAll(n, 'w:r').filter((r) => kid(r, 'w:t') && kids(r, 'w:t').some((t) => xmlOf(t).replace(/<[^>]+>/g, '').trim()))
        const rPr = runs[0] && kid(runs[0], 'w:rPr') ? xmlOf(kid(runs[0], 'w:rPr')) : ''
        const mark = findAll(n, 'w:r').find((r) => kid(r, 'w:footnoteRef'))
        const pPr = p[0] && kid(p[0], 'w:pPr') ? xmlOf(kid(p[0], 'w:pPr')) : ''
        pkg.set(this.w.notesPart, splice(xml, [{ from: n.from, to: n.to, text: lines.map((t, i) => `<w:p>${pPr}${i === 0 && mark ? `${xmlOf(mark)}<w:r><w:t xml:space="preserve"> </w:t></w:r>` : ''}<w:r>${rPr}<w:t xml:space="preserve">${esc(t)}</w:t></w:r></w:p>`).join('') }]))
      }
      return was.xml
    }
    const id = Math.max(0, ...notes.map((n) => Number(attr(n, 'w:id')) || 0)) + 1
    pkg.set(this.w.notesPart, xml.slice(0, root.to) + `<w:footnote w:id="${id}">${body(true)}</w:footnote>` + xml.slice(root.to))
    return `<w:footnoteReference w:id="${id}"/>`
  }

  // ---- tables -------------------------------------------------------------------------------

  async cell (c, b) {
    const { node, tcPr } = b.file.src
    const from = tcPr ? tcPr.end : node.from
    const xml = await this.compose(c.units, b.units, from, node.to)
    return c.units.at(-1)?.k === 'table' ? `${xml}<w:p/>` : xml
  }

  async table (u, b) {
    const shape = (t) => JSON.stringify(t.rows.map((r) => [r.id, r.header, r.cells.map((c) => [c.id, c.colspan, c.rowspan])]))
    const used = (c) => c.units.some((x) => x.k !== 'p' || x.tokens.length)
    if (shape(u) === shape(b) && !u.rows.some((r, i) => r.cells.some((c, j) => b.rows[i].cells[j].file.filler && used(c)))) {
      const edits = []
      for (const [i, r] of u.rows.entries()) {
        for (const [j, c] of r.cells.entries()) {
          const o = b.rows[i].cells[j]
          if (o.file.filler || c.units.map(keyOf).join() === o.units.map(keyOf).join()) continue
          const { node, tcPr } = o.file.src
          edits.push({ from: tcPr ? tcPr.end : node.from, to: node.to, text: await this.cell(c, o) })
        }
      }
      return splice(this.w.xml, edits, b.file.src.start, b.file.src.end)
    }
    return this.reshaped(u, b)
  }

  // Rows, columns or merged cells are different: the table is put together
  // again from the rows and cells it had.
  async reshaped (u, b) {
    this.removed = true
    const node = b.file.src.node
    const rows = new Map(b.rows.map((r) => [r.id, r]))
    const cells = new Map(b.rows.flatMap((r) => r.cells.map((c) => [c.id, c])))
    const { grid, width } = layout(u)
    // How wide each column was; a new one is as wide as they are on average.
    const old = kids(kid(node, 'w:tblGrid'), 'w:gridCol').map((g) => Number(attr(g, 'w:w')) || 0)
    while (old.length < b.file.src.width) old.push(0)
    const total = old.reduce((x, y) => x + y, 0) || 9360
    const from = Array.from({ length: width }, (_, c) => {
      for (const row of grid) { const at = row[c]; const was = at && cells.get(at.cell.id); if (was && was.colspan === at.cell.colspan) return was.file.col + (c - at.col) }
      return -1
    })
    const same = width === old.length && from.every((f, c) => f === c)
    let sizes = from.map((f) => (f >= 0 ? old[f] : 0) || Math.round(total / Math.max(1, width)))
    const sum = sizes.reduce((x, y) => x + y, 0)
    if (!same) sizes = sizes.map((x) => Math.round(x * total / sum))
    const wide = (c, span) => sizes.slice(c, c + span).reduce((x, y) => x + y, 0)
    const propsOf = (c) => (c?.file && !c.file.filler && c.file.src.tcPr ? xmlOf(c.file.src.tcPr) : '')
    let out = openTag(node) + (kid(node, 'w:tblPr') ? xmlOf(kid(node, 'w:tblPr')) : '') + (same && kid(node, 'w:tblGrid') ? xmlOf(kid(node, 'w:tblGrid')) : `<w:tblGrid>${sizes.map((x) => `<w:gridCol w:w="${x}"/>`).join('')}</w:tblGrid>`)
    let model = null // the row a new one is like
    for (const [i, r] of u.rows.entries()) {
      const was = rows.get(r.id)
      model = was || model || b.rows[0]
      const tr = model.file.src.node
      const trPr = kid(tr, 'w:trPr')
      out += (was ? openTag(tr) : '<w:tr>') + withProps(trPr ? xmlOf(trPr) : '', 'w:trPr', TRPR, { 'w:gridBefore': null, 'w:gridAfter': null, 'w:wBefore': null, 'w:wAfter': null, 'w:ins': null, 'w:del': null, ...(r.header !== model.header || !was ? { 'w:tblHeader': r.header ? '<w:tblHeader/>' : null } : {}) })
      for (let c = 0; c < width; c++) {
        const at = grid[i][c]
        if (!at) { out += `<w:tc><w:tcPr><w:tcW w:w="${wide(c, 1)}" w:type="dxa"/></w:tcPr><w:p/></w:tc>`; continue }
        if (at.col !== c) continue
        const o = cells.get(at.cell.id)
        const { colspan, rowspan } = at.cell
        const goes = at.row !== i // (part of a cell from above)
        const more = goes && o?.file.src?.more?.[i - at.row - 1]
        const side = r.cells[r.cells.indexOf(at.cell) - 1]
        // A new cell is like the one in its column, or beside it.
        const column = from[c] >= 0 && model.cells.find((x) => x.file && !x.file.filler && x.file.col === from[c])
        const props = more ? (kid(more, 'w:tcPr') ? xmlOf(kid(more, 'w:tcPr')) : '') : propsOf(o?.file && !o.file.filler ? o : column || (side && cells.get(side.id)) || model.cells.find((x) => x.file && !x.file.filler))
        const set = { 'w:gridSpan': colspan > 1 ? `<w:gridSpan w:val="${colspan}"/>` : null, 'w:hMerge': null, 'w:vMerge': rowspan > 1 ? (goes ? '<w:vMerge/>' : '<w:vMerge w:val="restart"/>') : null }
        if (!same || !o || o.colspan !== colspan) set['w:tcW'] = `<w:tcW w:w="${wide(c, colspan)}" w:type="dxa"/>`
        const real = o?.file && !o.file.filler
        const inner = goes ? (more ? this.w.xml.slice(kid(more, 'w:tcPr')?.end ?? more.from, more.to) : '<w:p/>') : real ? await this.cell(at.cell, o) : await this.compose(at.cell.units, [], 0, 0)
        out += `${more ? openTag(more) : real && !goes ? openTag(o.file.src.node) : '<w:tc>'}${withProps(props, 'w:tcPr', TCPR, set)}${inner}</w:tc>`
      }
      out += '</w:tr>'
    }
    return `${out}</w:tbl>`
  }

  async newTable (u) {
    const { grid, width, shares } = layout(u)
    const { width: page } = pageInches(this.w.setup)
    const room = Math.round((page - this.w.setup.margins.left - this.w.setup.margins.right) * 1440)
    const sizes = shares.map((x) => Math.floor(room * x))
    const wide = (c, n) => sizes.slice(c, c + n).reduce((x, y) => x + y, 0)
    const line = (side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="A6A6A6"/>`
    let out = `<w:tbl><w:tblPr><w:tblW w:w="${wide(0, width)}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(line).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${sizes.map((x) => `<w:gridCol w:w="${x}"/>`).join('')}</w:tblGrid>`
    for (const [i, r] of u.rows.entries()) {
      out += `<w:tr>${r.header ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}`
      for (let c = 0; c < width; c++) {
        const at = grid[i][c]
        if (at && at.col !== c) continue
        const { colspan = 1, rowspan = 1 } = at?.cell || {}
        const goes = at && at.row !== i
        out += `<w:tc><w:tcPr><w:tcW w:w="${wide(c, colspan)}" w:type="dxa"/>${colspan > 1 ? `<w:gridSpan w:val="${colspan}"/>` : ''}${rowspan > 1 ? (goes ? '<w:vMerge/>' : '<w:vMerge w:val="restart"/>') : ''}${r.header ? '<w:shd w:val="clear" w:color="auto" w:fill="F1F2F5"/>' : ''}</w:tcPr>${!at || goes ? '<w:p/>' : await this.compose(at.cell.units, [], 0, 0) + (at.cell.units.at(-1)?.k === 'table' ? '<w:p/>' : '')}</w:tc>`
      }
      out += '</w:tr>'
    }
    return `${out}</w:tbl>`
  }

  // ---- the page, and what goes in other parts -------------------------------------------------

  async page (xml, base, now) {
    const read = (d) => normalizePage(d.getMap('page').get('setup'))
    const was = read(base)
    const is = read(now)
    if (JSON.stringify(was) === JSON.stringify(is)) return xml
    const inches = (v) => Math.round(v * 1440)
    const paper = was.size !== is.size || was.orientation !== is.orientation
    const { width, height } = pageInches(is)
    const refs = []
    const wide = inches(width - is.margins.left - is.margins.right)
    for (const kind of ['header', 'footer']) {
      if (was[kind] !== is[kind]) refs.push([kind, 'default', await this.pageLine(kind, is[kind], 'default', wide)])
      if (is.first && was.first?.[kind] !== is.first[kind]) refs.push([kind, 'first', await this.pageLine(kind, is.first[kind], 'first', wide)])
    }
    const set = (sect, main) => {
      const node = parseXml(sect)
      const one = (name) => (kid(node, name) ? xmlOf(kid(node, name)) : `<${name}/>`)
      const patch = {}
      if (paper) patch['w:pgSz'] = withAttrs(one('w:pgSz'), { 'w:w': inches(width), 'w:h': inches(height), 'w:orient': is.orientation === 'landscape' ? 'landscape' : null })
      const sides = Object.fromEntries(['top', 'right', 'bottom', 'left'].filter((k) => is.margins[k] !== was.margins[k]).map((k) => [`w:${k}`, inches(is.margins[k])]))
      if (Object.keys(sides).length) {
        const have = kid(node, 'w:pgMar')
        patch['w:pgMar'] = withAttrs(have ? xmlOf(have) : `<w:pgMar w:top="${inches(is.margins.top)}" w:right="${inches(is.margins.right)}" w:bottom="${inches(is.margins.bottom)}" w:left="${inches(is.margins.left)}" w:header="720" w:footer="720" w:gutter="0"/>`, sides)
      }
      if (was.columns !== is.columns) patch['w:cols'] = `<w:cols${is.columns > 1 ? ` w:num="${is.columns}"` : ''} w:space="${inches(COLUMN_GAP)}"/>`
      if (main && Boolean(was.first) !== Boolean(is.first)) patch['w:titlePg'] = is.first ? '<w:titlePg/>' : null
      let out = withProps(sect, 'w:sectPr', SECT, patch)
      if (main) for (const [kind, type, id] of refs) if (id) out = out.replace(/^<w:sectPr\b[^>]*>/, (open) => `${open}<w:${kind}Reference w:type="${type}" r:id="${id}"${this.ns('r')}/>`)
      return out
    }
    // (The document's last section says how the page is; a file with none
    // gets one.)
    const root = parseXml(xml)
    const body = kid(root, 'w:body')
    const last = kids(body, 'w:sectPr').pop()
    if (!last) { const fresh = `<w:sectPr><w:pgSz w:w="${inches(width)}" w:h="${inches(height)}"/></w:sectPr>`; return xml.slice(0, body.to) + set(fresh, true) + xml.slice(body.to) }
    return splice(xml, findAll(body, 'w:sectPr').filter((s) => s.up?.name !== 'w:sectPrChange').map((s) => ({ from: s.start, to: s.end, text: set(xmlOf(s), s === last) })))
  }

  // A header or footer's words. Returns its link if it's new. wide: between
  // the margins, where tabs reach across to.
  async pageLine (kind, text, type, wide) {
    const { pkg, rels, body } = this.w
    const tag = kind === 'header' ? 'w:hdr' : 'w:ftr'
    const sect = kids(body, 'w:sectPr').pop()
    const ref = kids(sect, `w:${kind}Reference`).find((r) => (attr(r, 'w:type') || 'default') === type)
    const part = ref && rels.get(attr(ref, 'r:id'))?.target
    const old = part && await pkg.text(part)
    const p = old && findAll(parseXml(old), 'w:p')[0]
    const run = p && findAll(p, 'w:r')[0]
    const across = text.includes('\t')
    const pPr = withProps(p && kid(p, 'w:pPr') ? xmlOf(kid(p, 'w:pPr')) : '<w:pPr></w:pPr>', 'w:pPr', PPR, {
      'w:jc': `<w:jc w:val="${across ? 'left' : 'center'}"/>`,
      ...(across ? { 'w:tabs': `<w:tabs>${[4680, 9360].filter((x) => x !== wide / 2 && x !== wide).map((x) => `<w:tab w:val="clear" w:pos="${x}"/>`).join('')}<w:tab w:val="center" w:pos="${Math.round(wide / 2)}"/><w:tab w:val="right" w:pos="${wide}"/></w:tabs>` } : {})
    })
    const rPr = run ? (kid(run, 'w:rPr') ? xmlOf(kid(run, 'w:rPr')) : '') : '<w:rPr><w:color w:val="8A8F9B"/><w:sz w:val="18"/></w:rPr>'
    const field = (code) => ['begin', null, 'separate', '1', 'end'].map((x) => `<w:r>${rPr}${x === null ? `<w:instrText xml:space="preserve"> ${code} </w:instrText>` : x === '1' ? '<w:t>1</w:t>' : `<w:fldChar w:fldCharType="${x}"/>`}</w:r>`).join('')
    const line = para(pPr, pageLine(text).map((x) => (typeof x === 'string' ? x.split('\t').map((w) => words(w, rPr)).join(`<w:r>${rPr}<w:tab/></w:r>`) : field({ page: 'PAGE', pages: 'NUMPAGES', title: 'TITLE', date: 'DATE' }[x.field]))).join(''))
    if (old) { const root = parseXml(old); pkg.set(part, old.slice(0, root.from) + line + old.slice(root.to)); return null }
    const path = pkg.free(`word/${kind}`, '.xml')
    pkg.setXml(path, `<${tag} xmlns:w="${W}">${line}</${tag}>`)
    await pkg.declare(path, `${TYPE}${kind}+xml`)
    return pkg.relate(pkg.main, kind, relative(pkg.main, path))
  }

  async finish () {
    const { pkg, rels } = this.w
    const part = async (type, path, kind, empty) => {
      const have = [...rels.values()].find((r) => r.type === type)?.target
      if (have && pkg.has(have)) return have
      pkg.setXml(path, empty)
      await pkg.declare(path, `${TYPE}${kind}+xml`)
      await pkg.relate(pkg.main, type, relative(pkg.main, path))
      return path
    }
    if (this.links.size && pkg.changed.has(pkg.main)) {
      const ids = new Map()
      const xml = await pkg.text(pkg.main)
      const LINK = /<w:hyperlink cp-to="([^"]*)">/g
      for (const [, to] of xml.matchAll(LINK)) if (!to.startsWith('#') && !ids.has(to)) ids.set(to, await pkg.relate(pkg.main, 'hyperlink', unesc(to), { external: true }))
      pkg.set(pkg.main, xml.replace(LINK, (_all, to) => (to.startsWith('#') ? `<w:hyperlink w:anchor="${to.slice(1)}">` : `<w:hyperlink r:id="${ids.get(to)}"${this.ns('r')}>`)))
    }
    if (this.newStyles.length || this.styleEdits.length) {
      const path = await part('styles', 'word/styles.xml', 'styles', `<w:styles xmlns:w="${W}"></w:styles>`)
      const xml = splice(await pkg.text(path), this.styleEdits)
      pkg.set(path, xml.replace(/<\/w:styles>\s*$/, () => `${this.newStyles.join('')}</w:styles>`))
    }
    if (this.newLists.length) {
      const path = await part('numbering', 'word/numbering.xml', 'numbering', `<w:numbering xmlns:w="${W}"></w:numbering>`)
      let xml = await pkg.text(path)
      const root = parseXml(xml)
      let id = Math.max(-1, ...kids(root, 'w:abstractNum').map((a) => Number(attr(a, 'w:abstractNumId')) || 0)) + 1
      const shared = {}
      let abstract = ''
      let nums = ''
      for (const l of this.newLists) {
        if (shared[l.kind] === undefined) { shared[l.kind] = id++; abstract += numbering(shared[l.kind], l.kind) }
        nums += `<w:num w:numId="${l.num}"><w:abstractNumId w:val="${shared[l.kind]}"/>${l.kind === 'number' ? `<w:lvlOverride w:ilvl="${l.ilvl}"><w:startOverride w:val="${l.start}"/></w:lvlOverride>` : ''}</w:num>`
      }
      // (Kinds of list first, then the lists.)
      const list = kids(root)
      const firstNum = list.find((k) => k.name === 'w:num' || k.name === 'w:numIdMacAtCleanup')?.start ?? root.to
      const afterNums = list.find((k) => k.name === 'w:numIdMacAtCleanup')?.start ?? root.to
      if (root.empty) xml = `${xml.slice(0, root.start)}${openTag(root)}${abstract}${nums}</w:numbering>`
      else xml = splice(xml, [{ from: firstNum, to: firstNum, text: abstract }, { from: afterNums, to: afterNums, text: nums }])
      pkg.set(path, xml)
    }
  }
}

// ---- helpers --------------------------------------------------------------------------------

const para = (pPr, inner) => `<w:p>${pPr}${inner}</w:p>`
const words = (text, rPr = '') => (text ? `<w:r>${rPr}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>` : '')
const relative = (from, to) => { const dir = from.split('/').slice(0, -1).join('/'); return to.startsWith(`${dir}/`) ? to.slice(dir.length + 1) : `/${to}` }
const outer = (box) => { let b = box; for (let u = box.up; u && u.name !== 'w:body' && u.name !== 'w:tc'; u = u.up) if (u.name === 'w:sdt' || u.name === 'w:customXml') b = u; return b }

// Fields whose beginning or end was deleted become their words.
function tidy (xml) {
  const open = []
  const cut = []
  for (const m of xml.matchAll(/<w:fldChar\b[^>]*?w:fldCharType="(\w+)"[^>]*?(?:\/>|>[\s\S]*?<\/w:fldChar>)|<w:instrText\b[^>]*?(?:\/>|>[^<]*<\/w:instrText>)/g)) {
    const at = { from: m.index, to: m.index + m[0].length, text: '' }
    if (m[1] === 'begin') open.push([at])
    else if (!open.length) cut.push(at)
    else { open.at(-1).push(at); if (m[1] === 'end') open.pop() }
  }
  cut.push(...open.flat())
  return cut.length ? splice(xml, cut) : xml
}

function numbering (id, kind) {
  const lvl = (i) => {
    const fmt = kind === 'bullet' ? 'bullet' : ['decimal', 'lowerLetter', 'lowerRoman'][i % 3]
    return `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${kind === 'bullet' ? ['•', '◦', '▪'][i % 3] : `%${i + 1}.`}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${INDENT * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`
  }
  return `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="hybridMultilevel"/>${Array.from({ length: 9 }, (_, i) => lvl(i)).join('')}</w:abstractNum>`
}
