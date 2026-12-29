// Saves a presentation back into the PowerPoint file it was opened from.
// The file is read again (read.js) and each slide set beside what it was
// and what it is now. A slide nobody touched isn't written at all; on one
// that was, only the boxes that changed are, and in those only what did:
// where it is, its colors, the runs of words that are different. Masters,
// layouts, animations and the rest stay as they are. (tables.js and
// charts.js do those.)

import { $t } from '@commonplace/words'
import { kids, kid, attr, xmlOf, openTag, innerOf, withAttrs, withProps, splice, esc, parseXml, find, findAll, align, matchUp } from '@commonplace/formats/ooxml'
import { behindOf, slideIds, readSlide, theme as deckOf } from '../model.js'
import { Deck } from './read.js'
import { saveTable, tableXml, defineStyles } from './tables.js'
import { saveChart, chartFrame } from './charts.js'
import { timingXml } from './timing.js'
import { sameActs } from '../builds.js'
import { readText, newText, keyOf } from '../text.js'

const SPPR = 'a:xfrm a:custGeom a:prstGeom a:noFill a:solidFill a:gradFill a:blipFill a:pattFill a:grpFill a:ln a:effectLst a:effectDag a:scene3d a:sp3d a:extLst'.split(' ')
const FILLS = ['a:noFill', 'a:solidFill', 'a:gradFill', 'a:blipFill', 'a:pattFill', 'a:grpFill']
const RPR = 'a:ln a:noFill a:solidFill a:gradFill a:blipFill a:pattFill a:grpFill a:effectLst a:effectDag a:highlight a:uLnTx a:uLn a:uFillTx a:uFill a:latin a:ea a:cs a:sym a:hlinkClick a:hlinkMouseOver a:rtl a:extLst'.split(' ')
const PPR = 'a:lnSpc a:spcBef a:spcAft a:buClrTx a:buClr a:buSzTx a:buSzPct a:buSzPts a:buFontTx a:buFont a:buNone a:buAutoNum a:buChar a:buBlip a:tabLst a:defRPr a:extLst'.split(' ')
const BULLETS = ['a:buNone', 'a:buAutoNum', 'a:buChar', 'a:buBlip']
const ALIGN = { left: 'l', center: 'ctr', right: 'r' }
const ANCHOR = { top: 't', middle: 'ctr', bottom: 'b' }
const GEOMETRY = { rect: 'rect', round: 'roundRect', ellipse: 'ellipse' }
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
const TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.'
const solid = (c) => `<a:solidFill><a:srgbClr val="${String(c).replace('#', '').toUpperCase()}"/></a:solidFill>`
const endsXml = (ends) => `${['start', 'both'].includes(ends) ? '<a:headEnd type="triangle"/>' : ''}${['end', 'both'].includes(ends) ? '<a:tailEnd type="triangle"/>' : ''}`
const PROPS = ['x', 'y', 'w', 'h', 'fill', 'stroke', 'strokeW', 'ends', 'rot', 'flip', 'shape', 'size', 'align', 'valign', 'color', 'bold', 'alt', 'src']

export async function savePptx (bytes, base, now) {
  const d = await Deck.open(bytes)
  const s = new Save(d, base, now)
  await s.slides()
  await s.font()
  await defineStyles(s)
  return d.pkg.changed.size ? d.pkg.toBuffer() : bytes
}

class Save {
  constructor (d, base, now) {
    Object.assign(this, { d, pkg: d.pkg, base, now, wasDeck: deckOf(base), isDeck: deckOf(now) })
    this.media = new Map()
    this.layouts = new Map() // a layout and a master -> the layout that has both
    this.firsts = new Map() // parts of slides that were changed -> as they were
  }

  async slides () {
    const { d, base, now } = this
    const src = new Map(d.slides.map((s) => [s.id, s]))
    const was = slideIds(base)
    if (was.length !== src.size || was.some((id) => !src.has(id))) throw new Error($t('This file has changed since it was opened, so it can’t be saved in place.'))
    const is = slideIds(now)
    const entries = new Map() // slide id -> its line in the list of slides
    const fresh = []
    for (const [n, id] of is.entries()) {
      const slide = readSlide(now, id)
      const s = src.get(id)
      if (s) { await this.slide(s, readSlide(base, id), slide); entries.set(id, xmlOf(s.entry)); continue }
      // New: a copy of one that was here, or made from nothing.
      const like = src.get(/^(p\d+)e/.exec(slide.elements.find((e) => /^p\d+e/.test(e.id))?.id || '')?.[1])
      const made = like ? await this.copy(like, slide) : await this.make(slide, src.get(is[n - 1]) || d.slides[0])
      const next = Math.max(255, ...[...findAll(d.root, 'p:sldId').map((x) => Number(attr(x, 'id')) || 0), ...fresh.map((f) => f.num)]) + 1
      const rid = await this.pkg.relate(this.pkg.main, 'slide', this.near(this.pkg.main, made))
      entries.set(id, `<p:sldId id="${next}" r:id="${rid}"/>`)
      fresh.push({ id, num: next, after: is[n - 1] })
    }
    const gone = was.filter((id) => !is.includes(id))
    if (!gone.length && !fresh.length && is.join() === was.join()) return
    const edits = []
    const list = kid(d.root, 'p:sldIdLst')
    edits.push({ from: list.start, to: list.end, text: `<p:sldIdLst>${is.map((id) => entries.get(id)).join('')}</p:sldIdLst>` })
    // Sections and shows name their slides too.
    const numOf = (id) => fresh.find((f) => f.id === id)?.num || Number(id.slice(1))
    const lost = new Set(gone.map((id) => id.slice(1)))
    const rids = new Set(gone.map((id) => attr(src.get(id).entry, 'r:id')))
    const lists = findAll(d.root, 'p14:sldIdLst')
    for (const l of lists) {
      let ids = kids(l).map((x) => attr(x, 'id')).filter((x) => !lost.has(x))
      for (const f of fresh) { const at = f.after ? ids.indexOf(String(numOf(f.after))) : l === lists[0] ? -1 : null; if (at !== null && (at >= 0 || !f.after)) ids = [...ids.slice(0, at + 1), String(f.num), ...ids.slice(at + 1)] }
      const text = `<p14:sldIdLst>${ids.map((x) => `<p14:sldId id="${x}"/>`).join('')}</p14:sldIdLst>`
      edits.push({ from: l.start, to: l.end, text: ids.length ? text : '<p14:sldIdLst/>' })
    }
    for (const x of findAll(kid(d.root, 'p:custShowLst') || { kids: [] }, 'p:sld')) if (rids.has(attr(x, 'r:id'))) edits.push({ from: x.start, to: x.end, text: '' })
    this.pkg.set(this.pkg.main, splice(d.xml, edits))
    for (const id of gone) {
      const s = src.get(id)
      await this.pkg.unrelate(this.pkg.main, attr(s.entry, 'r:id'))
      for (const part of [s.path, s.notesPath].filter(Boolean)) {
        const at = part.lastIndexOf('/')
        for (const x of [part, `${part.slice(0, at)}/_rels${part.slice(at)}.rels`]) if (this.pkg.has(x)) { await this.pkg.undeclare(x); this.pkg.remove(x) }
      }
    }
    // Links to a slide that's gone.
    const paths = new Set(gone.map((id) => src.get(id).path))
    if (paths.size) {
      for (const path of Object.keys(this.pkg.zip.files).filter((x) => /^ppt\/slides\/[^/]+\.xml$/.test(x))) {
        for (const [id, r] of await this.pkg.rels(path)) {
          if (r.type !== 'slide' || !paths.has(r.target)) continue
          await this.pkg.unrelate(path, id)
          this.pkg.set(path, (await this.pkg.text(path)).replace(new RegExp(`<a:(hlinkClick|hlinkMouseOver)\\b[^>]*\\br:id="${id}"[^>]*?(?:/>|>[\\s\\S]*?</a:\\1>)`, 'g'), ''))
        }
      }
    }
  }

  near (from, to) {
    const a = from.split('/').slice(0, -1)
    const b = to.split('/')
    while (a.length && b.length > 1 && a[0] === b[0]) { a.shift(); b.shift() }
    return '../'.repeat(a.length) + b.join('/')
  }

  // ---- a slide -----------------------------------------------------------------------------

  // path: where it's written (a copy goes somewhere else).
  async slide (s, was, is, path = s.path) {
    this.ids = Math.max(1, ...findAll(s.root, 'p:cNvPr').map((n) => Number(attr(n, 'id')) || 0).filter((n) => n < 1e9))
    this.k = this.d.geo
    this.path = path
    this.numbered = new Map() // new boxes -> their number here
    const src = new Map(s.elements.map((e) => [e.id, e]))
    const old = new Map(was.elements.map((e) => [e.id, e]))
    const edits = []
    const texts = new Map() // a box's node -> its new XML, when it's put somewhere else
    const gone = s.elements.filter((e) => !is.elements.some((x) => x.id === e.id))
    const fresh = []
    for (const e of is.elements) {
      const f = src.get(e.id)
      if (!f) { fresh.push(e); continue }
      const mine = await this.box(s, f, old.get(e.id), e)
      if (mine.length) { edits.push(...mine); texts.set(f.node.node, mine) }
    }

    // Boxes taken away, added, or put in front or behind.
    const order = (list) => [...new Set(list.map((e) => src.get(e.id)?.node.top || e.id))]
    const wasOrder = order(was.elements).filter((t) => typeof t === 'string' || is.elements.some((e) => src.get(e.id)?.node.top === t))
    const isOrder = order(is.elements)
    let tree = null
    const cut = gone.map((e) => e.node.node)
    // (A group with nothing left in it goes too.)
    for (const top of new Set(gone.map((e) => e.node.top))) if (top.name === 'p:grpSp' && !isOrder.includes(top)) { for (let i = cut.length - 1; i >= 0; i--) if (cut[i].start >= top.start && cut[i].end <= top.end) cut.splice(i, 1); cut.push(top) }
    if (fresh.length || wasOrder.some((t, i) => t !== isOrder[i])) {
      const made = new Map()
      for (const e of fresh) made.set(e.id, await this.newBox(s, e))
      const inside = (n) => splice(s.xml, [...edits, ...cut.map((c) => ({ from: c.start, to: c.end, text: '' }))].filter((x) => x.from >= n.start && x.to <= n.end), n.start, n.end)
      const all = kids(s.tree)
      const tops = new Set(isOrder.filter((t) => typeof t !== 'string'))
      let out = ''
      const after = new Map() // what isn't shown stays behind the box it followed
      let last = null
      let end = ''
      for (const n of all) {
        if (tops.has(n)) { last = n; continue }
        if (cut.includes(n)) continue
        if (n.name === 'p:extLst') { end += xmlOf(n); continue }
        if (last) after.set(last, (after.get(last) || '') + inside(n)); else out += inside(n)
      }
      for (const t of isOrder) out += typeof t === 'string' ? made.get(t) : inside(t) + (after.get(t) || '')
      tree = { from: s.tree.start, to: s.tree.end, text: `${openTag(s.tree)}${out}${end}</p:spTree>` }
    }
    const all = tree ? [tree] : [...edits, ...cut.map((c) => ({ from: c.start, to: c.end, text: '' }))]

    if (was.bg !== is.bg) {
      const have = kid(s.root, 'p:cSld', 'p:bg')
      const text = `<p:bg><p:bgPr>${solid(is.bg)}<a:effectLst/></p:bgPr></p:bg>`
      const at = kid(s.root, 'p:cSld')
      all.push(have ? { from: have.start, to: have.end, text } : { from: at.from, to: at.from, text })
    }
    if (Boolean(was.hidden) !== is.hidden) all.push({ from: s.root.start, to: s.root.from, text: withAttrs(openTag(s.root), { show: is.hidden ? 0 : null }) })
    if (was.transition !== is.transition) {
      const text = is.transition === 'none' ? '' : `<p:transition><p:${is.transition}/></p:transition>`
      const n = s.transitionNode
      const map = kid(s.root, 'p:clrMapOvr') || kid(s.root, 'p:cSld')
      all.push(n ? { from: n.start, to: n.end, text } : { from: map.end, to: map.end, text })
    }
    // Movements of a box that's gone.
    if (!sameActs(was, is)) {
      const have = kid(s.root, 'p:timing')
      const after = s.transitionNode || kid(s.root, 'p:clrMapOvr') || kid(s.root, 'p:cSld')
      const text = timingXml(is, (id) => src.get(id)?.node.raw || this.numbered.get(id))
      all.push(have ? { from: have.start, to: have.end, text } : { from: after.end, to: after.end, text })
    } else if (gone.length) { const t = this.timing(s, new Set(gone.map((e) => e.node.raw))); if (t) all.push(t) }
    if (all.length || path !== s.path) this.pkg.set(path, splice(s.xml, all))
    await this.master(s, was, is, path)
    if (was.notes !== is.notes) await this.notes(s, path, is.notes, path === s.path)
  }

  // ---- masters ---------------------------------------------------------------------------------

  // What's behind a slide goes in its layout: a copy of the one it had, with
  // the same places for words, for the slides that share a master.
  async master (s, was, is, path) {
    const behind = (x) => (x.master ? behindOf(x) : '')
    if ((was.master || null) === is.master && behind(was) === behind(is)) return
    if (!s.layout || (!is.master && is.backdrop.length)) return
    // (One made here before is changed where it is.)
    const key = `${s.layout.path} ${is.master}`
    const layout = this.layouts.get(key) || await this.layoutWith(s, is, was.master && was.master === is.master ? s.layout.path : null)
    this.layouts.set(key, layout)
    if (layout === s.layout.path && path === s.path) return
    for (const [id, r] of await this.pkg.rels(path)) if (r.type === 'slideLayout') await this.pkg.unrelate(path, id)
    await this.pkg.relate(path, 'slideLayout', this.near(path, layout))
  }

  async layoutWith (s, slide, at) {
    const { pkg } = this
    const path = at || pkg.free('ppt/slideLayouts/slideLayout', '.xml')
    if (!at) await this.copyPart(s.layout.path, path, new Set(['slideMaster', 'image', 'hyperlink', 'theme']), new Set())
    const xml = await pkg.text(path)
    const root = parseXml(xml)
    const tree = kid(root, 'p:cSld', 'p:spTree')
    const [from, ids] = [this.path, this.ids]
    this.path = path
    this.ids = Math.max(1, ...findAll(root, 'p:cNvPr').map((n) => Number(attr(n, 'id')) || 0).filter((n) => n < 1e9))
    let boxes = ''
    for (const e of slide.backdrop) boxes += await this.newBox({ ...s, layout: null }, { ...e, id: `behind-${e.id}` })
    Object.assign(this, { path: from, ids })
    const start = kids(tree).filter((n) => ['p:nvGrpSpPr', 'p:grpSpPr'].includes(n.name))
    const places = kids(tree).filter((n) => find(n, 'p:ph'))
    const edits = [
      { from: root.start, to: root.from, text: withAttrs(openTag(root), { showMasterSp: 0, ...(at ? {} : { type: null, preserve: 1, userDrawn: 1 }) }) },
      { from: tree.start, to: tree.end, text: `${openTag(tree)}${start.map(xmlOf).join('')}${boxes}${places.map(xmlOf).join('')}</p:spTree>` }
    ]
    if (!at) { const c = kid(root, 'p:cSld'); edits.push({ from: c.start, to: c.from, text: withAttrs(openTag(c), { name: slide.masterName }) }) }
    const next = splice(xml, edits)
    pkg.set(path, next)
    if (at) return path
    // (In its master's list of layouts, with a number no other has.)
    const master = s.master.path
    const rid = await pkg.relate(master, 'slideLayout', this.near(master, path))
    const text = await pkg.text(master)
    const all = [text, await pkg.text(pkg.main)].join('')
    const num = Math.max(2147483648, ...[...all.matchAll(/<p:sld(?:Layout|Master)Id\b[^>]*?\sid="(\d+)"/g)].map((m) => Number(m[1]))) + 1
    const line = `<p:sldLayoutId id="${num}" r:id="${rid}"/>`
    pkg.set(master, /<\/p:sldLayoutIdLst>/.test(text) ? text.replace('</p:sldLayoutIdLst>', () => `${line}</p:sldLayoutIdLst>`) : text.replace(/<p:clrMap\b[^>]*?(\/>|>[\s\S]*?<\/p:clrMap>)/, (m) => `${m}<p:sldLayoutIdLst>${line}</p:sldLayoutIdLst>`))
    return path
  }

  // The steps of a slide's animations without those for boxes that are gone.
  timing (s, ids) {
    const t = kid(s.root, 'p:timing')
    if (!t) return null
    const cut = new Set()
    for (const n of findAll(t, 'p:bldP').concat(findAll(t, 'p:bldGraphic'), findAll(t, 'p:bldDgm'), findAll(t, 'p:bldOleChart'))) if (ids.has(attr(n, 'spid'))) cut.add(n)
    for (const n of findAll(t, 'p:spTgt')) {
      if (!ids.has(attr(n, 'spid'))) continue
      let at = n
      while (at && at !== t && at.name !== 'p:par') at = at.up
      // (Up through steps that would be left with nothing in them.)
      while (at && at !== t && at.up && at.up !== t && kids(at.up).every((k) => k === at || cut.has(k))) at = at.up
      cut.add(at || t)
    }
    if (!cut.size) return null
    const inTree = (n, set) => { for (let u = n.up; u; u = u.up) if (set.has(u)) return true; return false }
    const list = [...cut].filter((n) => !inTree(n, cut))
    const left = splice(s.xml, list.map((n) => ({ from: n.start, to: n.end, text: '' })), t.start, t.end)
    const sound = !list.includes(t) && /<p:spTgt\b/.test(left) && !/<p:(childTnLst|tnLst|bldLst)\s*>\s*<\/p:\1>/.test(left) && !/<p:(par|seq)\s*>\s*<\/p:\1>/.test(left)
    return { from: t.start, to: t.end, text: sound ? left : left.includes('<p:spTgt') ? left.replace(/<p:(childTnLst|bldLst)\s*>\s*<\/p:\1>/g, '') : '' }
  }

  // ---- a box ------------------------------------------------------------------------------

  async box (s, f, was, is) {
    const { node } = f.node
    const edits = []
    const changed = PROPS.filter((p) => (was[p] ?? null) !== (is[p] ?? null))
    const moved = ['x', 'y', 'w', 'h', 'rot', 'flip'].some((p) => changed.includes(p))
    const xfrm = (x) => this.xfrm(x, f, was, is)
    if (f.node.spPr) {
      const set = {}
      if (moved) set['a:xfrm'] = xfrm(kid(f.node.spPr, 'a:xfrm'))
      if (changed.includes('fill')) { for (const n of FILLS) set[n] = null; set[is.fill ? 'a:solidFill' : 'a:noFill'] = is.fill ? solid(is.fill) : '<a:noFill/>' }
      if (['stroke', 'strokeW', 'ends'].some((p) => changed.includes(p))) set['a:ln'] = this.line(kid(f.node.spPr, 'a:ln'), is, changed)
      if (changed.includes('shape') && GEOMETRY[is.shape]) { set['a:custGeom'] = null; set['a:prstGeom'] = `<a:prstGeom prst="${GEOMETRY[is.shape]}"><a:avLst/></a:prstGeom>` }
      if (Object.keys(set).length) edits.push({ from: f.node.spPr.start, to: f.node.spPr.end, text: withProps(xmlOf(f.node.spPr), 'p:spPr', SPPR, set) || '<p:spPr/>' })
      const t = is.text && !f.node.noText ? this.text(s, f, was, is) : null
      if (t) edits.push(t)
    } else if (moved) {
      // A picture, a chart, a table: wherever it says where it is.
      const places = node.name === 'p:pic' ? [kid(node, 'p:spPr')] : node.name === 'p:graphicFrame' ? [kid(node, 'p:xfrm')] : []
      if (node.name === 'p:pic') edits.push({ from: places[0].start, to: places[0].end, text: withProps(xmlOf(places[0]), 'p:spPr', SPPR, { 'a:xfrm': xfrm(kid(places[0], 'a:xfrm')) }) })
      else if (places[0]) edits.push({ from: places[0].start, to: places[0].end, text: xfrm(places[0]) })
      else for (const x of findAll(node, 'a:xfrm').concat(findAll(node, 'p:xfrm')).filter((n) => n.up && ['p:spPr', 'p:graphicFrame'].includes(n.up.name) && n.up.up?.up?.up === node.up)) edits.push({ from: x.start, to: x.end, text: xfrm(x) })
      if (node.name === 'mc:AlternateContent' && !edits.length) for (const x of findAll(node, 'a:xfrm').concat(findAll(node, 'p:xfrm')).slice(0, 2)) edits.push({ from: x.start, to: x.end, text: xfrm(x) })
    }
    if (is.type === 'table') edits.push(...saveTable(this, s, f, was, is))
    if (is.type === 'chart') await saveChart(this, f, was, is)
    if (changed.includes('alt')) { const n = find(node, 'p:cNvPr'); edits.push({ from: n.start, to: n.empty ? n.end : n.from, text: withAttrs(s.xml.slice(n.start, n.empty ? n.end : n.from), { descr: is.alt || null }) }) }
    if (changed.includes('src') && is.src && node.name === 'p:pic') { const b = kid(node, 'p:blipFill'); const rid = await this.image(is.src); if (rid) edits.push({ from: b.start, to: b.end, text: `<p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` }) }
    return edits
  }

  // A place on the slide in the file's numbers: as it was, moved by as much
  // as the box was here (inside a group, by the group's own measure).
  xfrm (x, f, was, is) {
    const { k, ox, oy } = this.k
    const g = f?.node.group || { sx: 1, sy: 1 }
    const tag = x?.name || 'a:xfrm'
    const off = kid(x, 'a:off')
    const ext = kid(x, 'a:ext')
    const long = (name, a, b, by) => Number(attr(ext, name)) + (b - a) / k / by
    const at = off && ext && was
      ? { x: Number(attr(off, 'x')) + (is.x - was.x) / k / g.sx, y: Number(attr(off, 'y')) + (is.y - was.y) / k / g.sy, w: long('cx', was.w, is.w, g.sx), h: long('cy', was.h, is.h, g.sy) }
      : { x: (is.x - ox) / k, y: (is.y - oy) / k, w: is.w / k, h: is.h / k }
    const [ax, ay, aw, ah] = [at.x, at.y, Math.max(0, at.w), Math.max(0, at.h)].map(Math.round)
    const turned = was && ((was.rot || 0) !== (is.rot || 0) || (was.flip || '') !== (is.flip || ''))
    const open = withAttrs(x ? openTag(x) : `<${tag}>`, !was || turned ? { rot: is.rot ? Math.round(is.rot * 60000) : null, flipH: is.flip?.includes('h') ? 1 : null, flipV: is.flip?.includes('v') ? 1 : null } : {})
    return `${open}<a:off x="${ax}" y="${ay}"/><a:ext cx="${aw}" cy="${ah}"/></${tag}>`
  }

  // A box's border or a line, with what changed of it.
  line (ln, e, changed) {
    const open = withAttrs(ln ? openTag(ln) : '<a:ln w="9525">', changed.includes('strokeW') && e.stroke ? { w: Math.round((e.strokeW || 1) / this.k.k) } : {})
    const ends = changed.includes('ends') ? ['a:headEnd', 'a:tailEnd'] : []
    const rest = kids(ln).filter((n) => !FILLS.includes(n.name) && !ends.includes(n.name) && n.name !== 'a:extLst').map(xmlOf).join('')
    // (A color that was there is kept as it was said, a theme's too.)
    const fill = !changed.includes('stroke') && ln ? kids(ln).filter((n) => FILLS.includes(n.name)).map(xmlOf).join('') : e.stroke ? solid(e.stroke) : '<a:noFill/>'
    return `${open}${fill}${rest}${ends.length ? endsXml(e.ends) : ''}</a:ln>`
  }

  // ---- words --------------------------------------------------------------------------------

  // How a word looks in the end: what it says, or its box, or the deck.
  look (m, e, deck) {
    return { bold: Boolean(m.bold || e.bold), italic: Boolean(m.italic), underline: Boolean(m.underline), strike: Boolean(m.strike), code: Boolean(m.code), size: m.size || e.size || 20, color: (m.color || e.color || (e.role === 'title' ? deck.title : deck.fg) || '').toLowerCase() }
  }

  text (s, f, was, is) {
    const { body, levels, tag = 'p:txBody' } = f.node
    const real = readText(was.text)
    const next = readText(is.text)
    const src = f.paras
    if (src.length === real.length) real.forEach((p, i) => { p.file = src[i] })
    else if (src.length || real.length > 1) throw new Error($t('The text on a slide couldn’t be matched, so the file can’t be saved in place.'))
    const looks = (m) => [JSON.stringify(this.look(m, was, this.wasDeck)), JSON.stringify(this.look(m, is, this.isDeck))]
    const redo = (() => { const [a, b] = looks({}); return a !== b })()
    const aligned = (was.align || 'left') !== (is.align || 'left')
    const anchored = (was.valign || 'top') !== (is.valign || 'top')
    const words = real.map(keyOf).join('\n') !== next.map(keyOf).join('\n')
    if (!redo && !aligned && !anchored && !words) return null
    const have = real.filter((p) => p.file)
    const { match, taken } = matchUp(next, have, keyOf)
    let out = ''
    let tail = []
    next.forEach((p, n) => {
      const b = match[n] >= 0 ? have[match[n]] : null
      if (b && !redo && !aligned && keyOf(b) === keyOf(p)) { out += xmlOf(b.file.node); tail = []; return }
      const follow = b && match[n] + 1 < have.length && !taken.has(match[n] + 1) ? have[match[n] + 1].file.tokens.filter(seen) : []
      const near = b || (match[n - 1] >= 0 ? have[match[n - 1]] : null) || have.find((x) => x.bullet === p.bullet) || null
      const r = this.para(p, b, near, b ? follow : tail, { was, is, aligned, levels, scale: f.node.scale })
      out += r.xml
      tail = r.rest
    })
    const bodyPr = kid(body, 'a:bodyPr')
    const frame = bodyPr ? (anchored ? withAttrs(xmlOf(bodyPr).slice(0, bodyPr.empty ? undefined : bodyPr.from - bodyPr.start), { anchor: ANCHOR[is.valign || 'top'] }) + (bodyPr.empty ? '' : innerOf(bodyPr) + '</a:bodyPr>') : xmlOf(bodyPr)) : `<a:bodyPr anchor="${ANCHOR[is.valign || 'top']}"/>`
    const xml = `${body ? openTag(body) : `<${tag}>`}${frame}${kid(body, 'a:lstStyle') ? xmlOf(kid(body, 'a:lstStyle')) : '<a:lstStyle/>'}${out || '<a:p/>'}</${tag}>`
    if (body) return { from: body.start, to: body.end, text: xml }
    if (!words) return null
    const after = kid(f.node.node, 'p:style') || f.node.spPr || f.node.node
    return { from: after.end, to: after.end, text: xml }
  }

  // The words of a table's cell: its own changed (null if they aren't), or
  // new ones set like the cell nearest to it. from: that cell in the file.
  cellText (s, from, own, was, is) {
    const { body, levels = () => ({}), scale = 1 } = from || {}
    if (own) return this.text(s, { paras: own.paras, node: { ...own, tag: 'a:txBody' } }, was, is)?.text ?? null
    const real = from && readText(was.text)
    if (real?.length === from?.paras.length) real?.forEach((p, i) => { p.file = from.paras[i] })
    const near = real?.find((p) => p.file) || null
    const out = readText(is.text).map((p) => this.para(p, null, near, [], { was: was || is, is, aligned: !near || (was.align || 'left') !== (is.align || 'left'), levels, scale }).xml).join('')
    return `<a:txBody>${kid(body, 'a:bodyPr') ? xmlOf(kid(body, 'a:bodyPr')) : '<a:bodyPr/>'}<a:lstStyle/>${out || '<a:p/>'}</a:txBody>`
  }

  solid (c) { return solid(c) }

  // One paragraph. near: the one it's set like, if it's new.
  para (p, b, near, pool, { was, is, aligned, levels, scale }) {
    const file = b?.file || near?.file
    const node = kid(file?.node, 'a:pPr')
    const own = b?.file.tokens || []
    const shown = own.filter(seen)
    const all = [...shown, ...pool]
    const from = align(all.map((t) => t.key), p.tokens.map((t) => t.key))
    // How it's set: its level, bullet and alignment.
    const level = file ? Math.max(0, Math.min(8, file.level + p.depth - near_(b, near).depth)) : p.depth
    const attrs = {}
    const set = {}
    if (level !== (file?.level ?? 0)) attrs.lvl = level || null
    if (aligned || (!file && is.align && is.align !== 'left')) attrs.algn = ALIGN[is.align || 'left'] || 'l'
    const inherits = levels ? levels(level).bullet || null : null
    const had = file ? near_(b, near).bullet : inherits
    if (p.bullet !== had || (!file && p.bullet !== inherits)) {
      for (const n of BULLETS) set[n] = null
      if (p.bullet === inherits) { attrs.marL = null; attrs.indent = null } else if (!p.bullet) { set['a:buNone'] = '<a:buNone/>'; attrs.marL = 0; attrs.indent = 0 } else {
        if (p.bullet === 'number') set['a:buAutoNum'] = '<a:buAutoNum type="arabicPeriod"/>'
        else { set['a:buFont'] = '<a:buFont typeface="Arial"/>'; set['a:buChar'] = '<a:buChar char="•"/>' }
        attrs.marL = 285750 + level * 457200
        attrs.indent = -285750
      }
    }
    let pPr = node ? xmlOf(node) : ''
    if (Object.keys(set).length || Object.keys(attrs).length) {
      const open = withAttrs(node ? openTag(node) : '<a:pPr>', attrs)
      pPr = withProps(`${open}${node ? innerOf(node) : ''}</a:pPr>`, 'a:pPr', PPR, set)
    }
    const items = []
    let i = 0
    let last = null
    const until = (t) => { while (i < own.length && own[i] !== t) { if (own[i].key === undefined) items.push(own[i]); i++ } if (own[i] === t) i++ }
    p.tokens.forEach((want, n) => {
      const t = from[n] >= 0 ? all[from[n]] : null
      const to = this.look(want.m, is, this.isDeck)
      if (t) {
        if (from[n] < shown.length) until(t)
        const before = this.look(t.m || {}, was, this.wasDeck)
        items.push(same(before, to) ? { ...t, of: t } : { ...t, of: t, rPr: this.run(t.run.rPr, before, to, scale) })
        last = t
        return
      }
      const nextOwn = from.slice(n + 1).find((x) => x >= 0)
      const model = last || (nextOwn !== undefined ? all[nextOwn] : null) || near?.file?.tokens.find((x) => x.run) || null
      items.push({ key: want.key, rPr: this.run(model?.run.rPr || '', model ? this.look(model.m || {}, was, this.wasDeck) : null, to, scale) })
    })
    until(null)
    let end = kid(b?.file.node, 'a:endParaRPr') ? xmlOf(kid(b.file.node, 'a:endParaRPr')) : ''
    // (With no words left, how they'd look is still said.)
    if (!p.tokens.length) {
      const model = own.find((x) => x.run) || near?.file?.tokens.find((x) => x.run) || null
      if (!end && kid(near?.file?.node, 'a:endParaRPr')) end = xmlOf(kid(near.file.node, 'a:endParaRPr'))
      const rPr = this.run(model?.run.rPr || end.replace(/endParaRPr/g, 'rPr'), model ? this.look(model.m || {}, was, this.wasDeck) : file ? this.look({}, was, this.wasDeck) : null, this.look({}, is, this.isDeck), scale)
      end = rPr.replace(/(<\/?a:)rPr/g, '$1endParaRPr')
    }
    const lastSeen = Math.max(-1, ...from)
    return { xml: `<a:p>${pPr}${write(items)}${end}</a:p>`, rest: all.slice(lastSeen + 1) }
  }

  // A run's properties, to look like `to`. from: how it looked; null says
  // everything out loud.
  run (rPr, from, to, scale = 1) {
    const key = [rPr, JSON.stringify(from), JSON.stringify(to), scale].join('\u0000')
    this.runs ||= new Map()
    if (this.runs.has(key)) return this.runs.get(key)
    const attrs = {}
    const set = {}
    const diff = (k) => !from || from[k] !== to[k]
    if (diff('bold')) attrs.b = to.bold ? 1 : 0
    if (from ? diff('italic') : to.italic) attrs.i = to.italic ? 1 : 0
    if (from ? diff('underline') : to.underline) attrs.u = to.underline ? 'sng' : 'none'
    if (from ? diff('strike') : to.strike) attrs.strike = to.strike ? 'sngStrike' : 'noStrike'
    if (diff('size')) attrs.sz = Math.max(100, Math.round(to.size / (this.d.geo.pt * scale) * 100))
    if (diff('color') && to.color) { for (const f of FILLS) set[f] = null; set['a:solidFill'] = solid(to.color) }
    if (from ? diff('code') : to.code) { set['a:latin'] = to.code ? '<a:latin typeface="Courier New"/>' : null; set['a:cs'] = null; set['a:ea'] = null }
    if (!Object.keys(attrs).length && !Object.keys(set).length) { this.runs.set(key, rPr); return rPr }
    const node = rPr ? parseXml(rPr) : null
    const open = withAttrs(node ? openTag(node) : '<a:rPr>', attrs)
    const out = withProps(`${open}${node ? innerOf(node) : ''}</a:rPr>`, 'a:rPr', RPR, set)
    this.runs.set(key, out)
    return out
  }

  // ---- new boxes, slides and notes -----------------------------------------------------------

  async newBox (s, e) {
    const id = ++this.ids
    this.numbered.set(e.id, id)
    const name = (n) => `<p:cNvPr id="${id}" name="${n} ${id}"`
    const at = this.xfrm(null, null, null, e)
    if (e.words && !e.text) e = { ...e, text: newText(e.words.split('\n').map((w) => ({ level: 0, tokens: [...w].map((key) => ({ key, m: {} })) }))) }
    if (e.type === 'table') return tableXml(this, s, id, e, name('Table'))
    if (e.type === 'chart') return chartFrame(this, e, name('Chart'))
    if (e.type === 'image' || (e.type === 'kept' && e.src)) {
      const rid = await this.image(e.src)
      if (!rid) return ''
      return `<p:pic><p:nvPicPr>${name('Picture')} descr="${esc(e.alt || '')}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/>${e.crop ? `<a:srcRect ${['l', 't', 'r', 'b'].map((k, i) => `${k}="${Math.round(e.crop[i] * 100000)}"`).join(' ')}/>` : ''}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${at}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
    }
    // A title is a title in the file too, if the layout has a place for one.
    const place = e.role && s.layout && !this.placed?.has(e.role) && findAll(s.layout.root, 'p:ph').find((n) => (e.role === 'title' ? /^(title|ctrTitle)$/ : /^(body|subTitle|obj)$/).test(attr(n, 'type') || 'obj'))
    if (place) (this.placed ||= new Set()).add(e.role)
    const levels = place ? this.d.levels(null, attr(place, 'type') || 'obj', this.d.like(place, s), { s, theme: s.theme }, null) : () => ({})
    const paras = readText(e.text)
    const said = paras.map((p) => this.para(p, null, null, [], { was: e, is: e, aligned: true, levels, scale: 1 }).xml).join('')
    const words = e.field === 'number' ? said.replace(/<a:r>([\s\S]*?)<a:t>[^<]*<\/a:t><\/a:r>/, '<a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum">$1<a:t>‹#›</a:t></a:fld>') : said
    const look = e.type === 'shape'
      ? `<a:prstGeom prst="${GEOMETRY[e.shape] || (e.path && /^[a-z][A-Za-z0-9]+$/.test(e.shape || '') && e.shape !== 'drawn' ? e.shape : 'rect')}"><a:avLst/></a:prstGeom>${e.fill ? solid(e.fill) : '<a:noFill/>'}${e.stroke ? `<a:ln w="${Math.round((e.strokeW || 1) / this.d.geo.k)}">${solid(e.stroke)}${endsXml(e.ends)}</a:ln>` : '<a:ln><a:noFill/></a:ln>'}`
      : place ? '' : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/>'
    return `<p:sp><p:nvSpPr>${name(e.type === 'shape' ? 'Shape' : e.role === 'title' ? 'Title' : 'Text')}/><p:cNvSpPr${e.type === 'text' && !place ? ' txBox="1"' : ''}/><p:nvPr>${place ? xmlOf(place) : ''}</p:nvPr></p:nvSpPr><p:spPr>${at}${look}</p:spPr><p:txBody><a:bodyPr wrap="square" lIns="101600" tIns="76200" rIns="101600" bIns="76200" anchor="${ANCHOR[e.valign || 'top']}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${words || '<a:p/>'}</p:txBody></p:sp>`
  }

  async image (src) {
    const m = /^data:image\/([\w+.-]+);base64,(.+)$/s.exec(src || '')
    if (!m) return null
    const ext = { jpeg: 'jpeg', jpg: 'jpeg', png: 'png', gif: 'gif', webp: 'webp', bmp: 'bmp', 'svg+xml': 'svg' }[m[1]]
    if (!ext) return null
    if (!this.media.has(src)) {
      const path = this.pkg.free('ppt/media/image', `.${ext}`)
      this.pkg.set(path, Buffer.from(m[2], 'base64'))
      await this.pkg.declareEnding(ext, `image/${m[1] === 'jpg' ? 'jpeg' : m[1]}`)
      this.media.set(src, path)
    }
    return this.pkg.relate(this.path, 'image', this.near(this.path, this.media.get(src)))
  }

  // A slide copied from one in the file: what it shows is its own; its
  // layout and pictures are shared.
  async copy (s, slide) {
    const path = this.pkg.free('ppt/slides/slide', '.xml')
    await this.copyPart(s.path, path, new Set(['slideLayout', 'image', 'media', 'video', 'audio', 'hyperlink', 'slide', 'theme', 'slideMaster']), new Set(['notesSlide', 'comments']))
    const was = readSlide(this.base, s.id)
    await this.slide({ ...s, notesPath: null, notesBody: null }, { ...was, notes: '' }, slide, path)
    return path
  }

  // Changes a part of a slide (a chart, its workbook). A copy of the slide
  // starts from what it was.
  async change (path, data) {
    if (!this.firsts.has(path)) this.firsts.set(path, await this.pkg.bytes(path))
    this.pkg.set(path, data)
  }

  async copyPart (from, to, share, drop) {
    const data = this.firsts.get(from) || await this.pkg.bytes(from)
    this.pkg.set(to, data)
    const types = await this.pkg.text('[Content_Types].xml')
    const type = new RegExp(`<(?:\\w+:)?Override\\b[^>]*PartName="/${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>`).exec(types)?.[0]
    if (type) await this.pkg.declare(to, /ContentType="([^"]*)"/.exec(type)[1])
    const relsOf = (p) => `${p.split('/').slice(0, -1).join('/')}/_rels/${p.split('/').pop()}.rels`
    const xml = await this.pkg.text(relsOf(from))
    if (!xml) return
    let out = xml
    for (const [id, r] of await this.pkg.rels(from)) {
      const tag = new RegExp(`<(?:\\w+:)?Relationship\\b[^>]*\\bId="${id}"[^>]*?/>`)
      if (drop.has(r.type)) { out = out.replace(tag, ''); continue }
      if (r.external || share.has(r.type) || !this.pkg.has(r.target)) continue
      const m = /^(.*?)(\d*)(\.[^./]+)$/.exec(r.target)
      const path = this.pkg.free(m[1], m[3])
      await this.copyPart(r.target, path, share, drop)
      out = out.replace(tag, (t) => withAttrs(t, { Target: this.near(to, path) }))
    }
    this.pkg.set(relsOf(to), out)
  }

  // A slide made here, on the layout nearest to what it is.
  async make (slide, near) {
    const { pkg } = this
    const path = pkg.free('ppt/slides/slide', '.xml')
    const roles = new Set(slide.elements.map((e) => e.role).filter(Boolean))
    const want = roles.has('title') && roles.has('body') ? ['obj', 'title'] : roles.has('title') ? ['titleOnly', 'secHead', 'title'] : ['blank']
    if (slide.elements.some((e) => e.role === 'title' && e.align === 'center')) want.unshift('title')
    const master = near.master && await pkg.rels(near.master.path)
    const layouts = []
    for (const r of master?.values() || []) if (r.type === 'slideLayout') layouts.push(await this.d.part(r.target))
    const layout = want.map((t) => layouts.find((l) => l && attr(l.root, 'type') === t)).find(Boolean) || near.layout
    pkg.set(path, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sld ${NS}><p:cSld><p:bg><p:bgPr>${solid(slide.bg)}<a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`)
    await pkg.declare(path, `${TYPE}slide+xml`)
    // (What was behind it in the file it came from isn't in this one.)
    if (!slide.master && slide.backdrop.length && !this.d.slides.some((s) => s.backdrop)) slide = { ...slide, elements: [...slide.backdrop.map((e, i) => ({ ...e, id: `behind${i}` })), ...slide.elements] }
    if (layout) await pkg.relate(path, 'slideLayout', this.near(path, layout.path))
    const xml = await pkg.text(path)
    const root = parseXml(xml)
    this.placed = new Set()
    await this.slide({ path, xml, root, tree: kid(root, 'p:cSld', 'p:spTree'), elements: [], layout, master: near.master, theme: near.theme, transitionNode: null, notesPath: null }, { elements: [], bg: slide.bg, notes: '', transition: 'none' }, slide)
    this.placed = null
    return path
  }

  async notes (s, path, text, own) {
    const { pkg } = this
    const lines = text.split('\n')
    const line = (t) => `<a:p>${t ? `<a:r><a:rPr lang="en-US"/><a:t>${esc(t)}</a:t></a:r>` : ''}</a:p>`
    if (own && s.notesPath && s.notesBody) {
      const xml = await pkg.text(s.notesPath)
      const old = kids(s.notesBody, 'a:p')
      const from = align(old.map((p) => kids(p).map((r) => kids(r, 'a:t').map((t) => t.kids.map((x) => x.text).join('')).join('')).join('')), lines)
      const first = old[0]
      pkg.set(s.notesPath, splice(xml, [{ from: first ? first.start : s.notesBody.to, to: old.length ? old.at(-1).end : s.notesBody.to, text: lines.map((t, i) => (from[i] >= 0 ? xmlOf(old[from[i]]) : line(t))).join('') }]))
      return
    }
    const master = await this.notesMaster()
    const at = pkg.free('ppt/notesSlides/notesSlide', '.xml')
    pkg.setXml(at, `<p:notes ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${lines.map(line).join('')}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`)
    await pkg.declare(at, `${TYPE}notesSlide+xml`)
    await pkg.relate(at, 'notesMaster', this.near(at, master))
    await pkg.relate(at, 'slide', this.near(at, path))
    await pkg.relate(path, 'notesSlide', this.near(path, at))
  }

  async notesMaster () {
    const { pkg, d } = this
    const have = [...(await pkg.rels(pkg.main)).values()].find((r) => r.type === 'notesMaster')?.target
    if (have) return have
    const path = 'ppt/notesMasters/notesMaster1.xml'
    const theme = pkg.free('ppt/theme/theme', '.xml')
    const from = [...(d.slides[0].master?.rels.values() || d.rels.values())].find((r) => r.type === 'theme')?.target
    pkg.set(theme, await pkg.text(from))
    await pkg.declare(theme, 'application/vnd.openxmlformats-officedocument.theme+xml')
    const box = (id, name, ph, y, h) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr><p:ph type="${ph}"${ph === 'body' ? ' idx="1"' : ' idx="2"'}/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="685800" y="${y}"/><a:ext cx="5486400" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>${ph === 'body' ? '<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody>' : ''}</p:sp>`
    pkg.setXml(path, `<p:notesMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${box(2, 'Slide Image', 'sldImg', 1143000, 3086100)}${box(3, 'Notes', 'body', 4400550, 3600450)}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:notesMaster>`)
    await pkg.declare(path, `${TYPE}notesMaster+xml`)
    await pkg.relate(path, 'theme', this.near(path, theme))
    const rid = await pkg.relate(pkg.main, 'notesMaster', this.near(pkg.main, path))
    // (In the list of parts, right after the slide masters.)
    const xml = await pkg.text(pkg.main)
    const after = kid(parseXml(xml), 'p:sldMasterIdLst')
    const list = `<p:notesMasterIdLst><p:notesMasterId r:id="${rid}"/></p:notesMasterIdLst>`
    const next = after ? xml.slice(0, after.end) + list + xml.slice(after.end) : xml.replace(/<p:presentation\b[^>]*>/, (o) => o + list)
    pkg.set(pkg.main, next)
    d.xml = next
    d.root = parseXml(next)
    for (const s of d.slides) s.entry = findAll(d.root, 'p:sldId').find((n) => `p${attr(n, 'id')}` === s.id)
    return path
  }

  // The deck's font is its theme's.
  async font () {
    if (this.wasDeck.font === this.isDeck.font) return
    const face = esc(String(this.isDeck.font).split(',')[0].trim().replace(/^["']|["']$/g, ''))
    for (const path of new Set(this.d.slides.map((s) => s.master?.rels && [...s.master.rels.values()].find((r) => r.type === 'theme')?.target).filter(Boolean))) {
      const xml = await this.pkg.text(path)
      this.pkg.set(path, xml.replace(/(<a:(?:major|minor)Font>\s*<a:latin\b[^>]*?typeface=")[^"]*(")/g, (_all, a, b) => a + face + b))
    }
  }
}

const seen = (t) => t.key !== undefined
const near_ = (b, near) => b || near
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// Tokens as runs again; one nobody touched is as it was.
function write (items) {
  let out = ''
  const whole = (i) => { const list = items[i].run?.tokens; return Boolean(list) && list.every((x, n) => items[i + n]?.of === x && items[i + n].rPr === undefined) }
  for (let i = 0; i < items.length;) {
    const t = items[i]
    if (t.raw) { out += t.xml; i++; continue }
    const rPr = t.rPr ?? t.run.rPr
    if (t.key === '\n') { out += t.of && t.rPr === undefined ? xmlOf(t.run.node) : `<a:br>${rPr}</a:br>`; i++; continue }
    if (whole(i)) { out += xmlOf(t.run.node); i += t.run.tokens.length; continue }
    let j = i + 1
    while (j < items.length && !items[j].raw && items[j].key !== '\n' && (items[j].rPr ?? items[j].run?.rPr) === rPr && !whole(j)) j++
    const group = items.slice(i, j)
    i = j
    out += `<a:r>${rPr}<a:t>${esc(group.map((x) => x.key).join(''))}</a:t></a:r>`
  }
  return out
}

