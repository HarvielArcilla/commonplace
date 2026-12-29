// Reads a PowerPoint file: every box, picture and line of text on every
// slide, with what each looks like once its layout, master and theme have
// had their say, and which piece of the file it is. Saving (save.js) reads
// the file the same way, and puts back what nobody changed as it was.
//
// A slide's id comes from the file's ("p256"), and a box's from its slide
// and its own ("p256e4"), so both are known again whenever it's read.
//
// The file is from anywhere, so it's read with limits, and nothing in it
// is ever run.

import { isLine } from '../shapes.js'
import { $t } from '@commonplace/words'
import crypto from 'node:crypto'
import { Package, parseXml, kids, kid, attr, textOf, xmlOf, openTag, find, findAll } from '@commonplace/formats/ooxml'
import { WIDTH, HEIGHT } from '../model.js'
import { readTable } from './tables.js'
import { readChart } from './charts.js'
import { readTiming } from './timing.js'
import { readTheme, colorOf, fillOf, outline } from './look.js'

export const MAX_PPTX_BYTES = 200 * 1024 * 1024
const MAX_SLIDES = 500
const MAX_PICTURE = 8 * 1024 * 1024
const MAX_PICTURES = 60 * 1024 * 1024
const PICTURES = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif', webp: 'webp', svg: 'svg+xml', bmp: 'bmp' }
const num = (v, d = 0) => (v == null || v === '' || !Number.isFinite(Number(v)) ? d : Number(v))
const SHAPES = ['p:sp', 'p:pic', 'p:grpSp', 'p:graphicFrame', 'p:cxnSp', 'mc:AlternateContent', 'p:contentPart']
const ROLES = { title: $t('title'), ctrTitle: 'title', body: 'body', subTitle: 'body', obj: 'body' }
const ALIGN = { l: 'left', ctr: 'center', r: 'right', just: 'left' }

export class Deck {
  static async open (bytes) {
    if (bytes.length > MAX_PPTX_BYTES) throw new Error($t('That presentation is over 200 MB.'))
    const d = new Deck()
    d.pkg = await Package.open(bytes, $t('PowerPoint presentation'))
    d.xml = await d.pkg.text(d.pkg.main)
    d.root = parseXml(d.xml)
    if (d.root.name !== 'p:presentation') throw new Error($t('This isn’t a PowerPoint presentation commonplace can read.'))
    d.rels = await d.pkg.rels(d.pkg.main)
    const size = kid(d.root, 'p:sldSz')
    const [cx, cy] = [num(attr(size, 'cx'), 12192000), num(attr(size, 'cy'), 6858000)]
    const k = Math.min(WIDTH / cx, HEIGHT / cy)
    d.geo = { k, ox: (WIDTH - cx * k) / 2, oy: (HEIGHT - cy * k) / 2, pt: k * 12700 }
    d.left = new Set()
    d.pictures = new Map()
    d.pictureBytes = 0
    d.parts = new Map()
    const styles = await d.part([...d.rels.values()].find((r) => r.type === 'tableStyles')?.target)
    d.tableStyles = new Map(kids(styles?.root, 'a:tblStyle').map((n) => [attr(n, 'styleId'), n]))
    d.slides = []
    const list = kids(kid(d.root, 'p:sldIdLst'), 'p:sldId')
    if (list.length > MAX_SLIDES) throw new Error($t('This presentation has more than 500 slides, which is over the limit.'))
    for (const s of list) {
      const part = d.rels.get(attr(s, 'r:id'))?.target
      if (part && d.pkg.has(part)) d.slides.push(await d.slide(`p${attr(s, 'id')}`, part, s))
    }
    if (!d.slides.length) throw new Error($t('This presentation has no slides commonplace can read.'))
    const master = d.slides[0].master
    const face = master?.theme.minor || ''
    d.font = /^[\w .-]+$/.test(face) ? `"${face}", Arial, Helvetica, sans-serif` : 'Arial, Helvetica, sans-serif'
    d.fg = d.slides[0].theme.colors[d.slides[0].theme.map?.tx1 || 'dk1'] || '#1f2430'
    d.accent = d.slides[0].theme.colors.accent1 || null
    for (const s of d.slides) for (const e of s.elements) if (e.color === d.fg) e.color = null
    return d
  }

  // A layout, master or theme: read once.
  async part (path) {
    if (!path || !this.pkg.has(path)) return null
    if (!this.parts.has(path)) this.parts.set(path, { path, root: parseXml(await this.pkg.text(path)), rels: await this.pkg.rels(path) })
    return this.parts.get(path)
  }

  async slide (id, path, entry) {
    const xml = await this.pkg.text(path)
    const root = parseXml(xml)
    const rels = await this.pkg.rels(path)
    const to = (r, type) => [...(r?.values() || [])].find((x) => x.type === type)?.target
    const layout = await this.part(to(rels, 'slideLayout'))
    const master = await this.part(to(layout?.rels, 'slideMaster')) || await this.part(to(this.rels, 'slideMaster'))
    if (master && !master.theme) {
      const t = await this.part(to(master.rels, 'theme') || to(this.rels, 'theme'))
      master.theme = t ? readTheme(t.root) : { colors: {}, minor: '', major: '' }
      const map = kid(master.root, 'p:clrMap')
      if (map) master.theme.map = Object.fromEntries(['bg1', 'tx1', 'bg2', 'tx2'].map((n) => [n, attr(map, n)]).filter(([, v]) => v))
    }
    const own = kid(root, 'p:clrMapOvr', 'a:overrideClrMapping')
    const theme = { ...(master?.theme || { colors: {}, minor: '', major: '' }) }
    if (own) theme.map = Object.fromEntries(['bg1', 'tx1', 'bg2', 'tx2'].map((n) => [n, attr(own, n)]))
    const s = { id, path, xml, root, rels, layout, master, theme, entry, tree: kid(root, 'p:cSld', 'p:spTree'), elements: [] }
    const ctx = { s, rels, seen: new Set(), theme }

    // The background, and what the layout and master put behind.
    const behind = []
    s.bg = null
    for (const p of [{ root, rels }, layout, master]) {
      const bg = p && kid(p.root, 'p:cSld', 'p:bg')
      if (!bg || s.bg) continue
      const pr = kid(bg, 'p:bgPr')
      const ref = kid(bg, 'p:bgRef')
      s.bg = (pr ? fillOf(pr, theme) : colorOf(ref, theme)) || null
      const blip = kid(pr, 'a:blipFill', 'a:blip')
      const src = blip && await this.picture(p.rels.get(attr(blip, 'r:embed'))?.target)
      if (src) { behind.push({ type: 'image', x: 0, y: 0, w: WIDTH, h: HEIGHT, src }); s.bg ||= '#ffffff' }
    }
    s.bg ||= '#ffffff'
    const hides = (r) => ['0', 'false'].includes(attr(r, 'showMasterSp'))
    for (const p of hides(root) ? [] : [layout && hides(layout.root) ? null : master, layout]) {
      if (!p) continue
      if (!p.drawn) {
        const c = { s: { ...s, id: 'x' }, rels: p.rels, seen: new Set(), theme, behind: true }
        p.drawn = (await this.shapes(kid(p.root, 'p:cSld', 'p:spTree'), c, null)).map(({ src: _s, id: _id, paras, node: _n, ...e }) => ({ ...e, src: _s && typeof _s === 'string' ? _s : undefined, words: (paras || []).map((x) => x.tokens.map((t) => t.key || '').join('')).join('\n') })).filter((e) => e.type === 'image' || e.fill || e.stroke || e.words.trim())
      }
      behind.push(...p.drawn)
    }
    if (behind.length) { s.backdrop = { key: crypto.createHash('sha256').update(JSON.stringify(behind)).digest('hex').slice(0, 12), list: behind } }

    s.elements = await this.shapes(s.tree, ctx, null)
    s.elements.forEach((e, i) => { e.z = i + 1 })
    const notes = to(rels, 'notesSlide')
    s.notesPath = notes && this.pkg.has(notes) ? notes : null
    if (s.notesPath) {
      const r = parseXml(await this.pkg.text(s.notesPath))
      const sp = findAll(r, 'p:sp').find((x) => attr(kid(x, 'p:nvSpPr', 'p:nvPr', 'p:ph'), 'type') === 'body')
      s.notesBody = kid(sp, 'p:txBody')
    }
    s.notes = kids(s.notesBody, 'a:p').map(said).join('\n').replace(/\s+$/, '')
    const tr = kids(root).find((n) => n.name === 'p:transition' || (n.name === 'mc:AlternateContent' && find(n, 'p:transition')))
    s.transitionNode = tr || null
    s.hidden = ['0', 'false'].includes(attr(root, 'show'))
    const kinds = tr ? (tr.name === 'p:transition' ? kids(tr) : findAll(tr, 'p:transition').flatMap((x) => kids(x))).map((x) => x.name.split(':')[1]) : []
    s.transition = ['fade', 'push', 'zoom'].find((x) => kinds.includes(x)) || 'none'
    const moves = readTiming(root)
    for (const e of s.elements) { const acts = moves.acts.get(e.node?.raw); if (acts) Object.assign(e, acts, acts.enter && { enter: { ...acts.enter, lines: acts.enter.lines && Boolean(e.paras) } }) }
    if (!moves.all) this.left.add($t('some animations'))
    return s
  }

  async picture (target) {
    if (!target) return null
    if (this.pictures.has(target)) return this.pictures.get(target)
    const type = PICTURES[target.split('.').pop().toLowerCase()]
    const data = type && await this.pkg.bytes(target)
    let src = null
    if (data && data.length <= MAX_PICTURE && this.pictureBytes + data.length <= MAX_PICTURES) {
      this.pictureBytes += data.length
      src = `data:image/${type};base64,${data.toString('base64')}`
    }
    this.pictures.set(target, src)
    return src
  }

  // ---- boxes ----------------------------------------------------------------------------

  // Everything in a tree of shapes. A group's children are placed where the
  // group puts them ({ sx, sy, dx, dy }: from their numbers to the slide's).
  async shapes (tree, ctx, group) {
    const out = []
    for (const node of kids(tree)) {
      if (!SHAPES.includes(node.name)) continue
      if (node.name === 'p:grpSp') {
        const xf = kid(node, 'p:grpSpPr', 'a:xfrm')
        const g = (n, a) => num(attr(kid(xf, n), a))
        const [cw, ch] = [g('a:chExt', 'cx') || g('a:ext', 'cx') || 1, g('a:chExt', 'cy') || g('a:ext', 'cy') || 1]
        const sx = (g('a:ext', 'cx') || cw) / cw
        const sy = (g('a:ext', 'cy') || ch) / ch
        const up = group || { sx: 1, sy: 1, dx: 0, dy: 0 }
        const at = xf ? { sx: up.sx * sx, sy: up.sy * sy, dx: up.dx + (g('a:off', 'x') - g('a:chOff', 'x') * sx) * up.sx, dy: up.dy + (g('a:off', 'y') - g('a:chOff', 'y') * sy) * up.sy } : up
        out.push(...await this.shapes(node, ctx, { ...at, top: group?.top || node }))
        continue
      }
      const e = await this.shape(node, ctx, group)
      if (!e) continue
      const raw = attr(find(node, 'p:cNvPr'), 'id') || '0'
      let id = raw
      while (ctx.seen.has(id)) id += '_'
      ctx.seen.add(id)
      out.push({ ...e, id: `${ctx.s.id}e${id}`, node: { ...e.node, node, top: group?.top || node, group, raw } })
    }
    return out
  }

  // Where a box is: { x, y, w, h } on the slide, turned and mirrored how.
  place (xfrm, group) {
    const off = kid(xfrm, 'a:off')
    const ext = kid(xfrm, 'a:ext')
    if (!off || !ext) return null
    const { k, ox, oy } = this.geo
    const g = group || { sx: 1, sy: 1, dx: 0, dy: 0 }
    const at = { x: num(attr(off, 'x')) * g.sx + g.dx, y: num(attr(off, 'y')) * g.sy + g.dy, w: num(attr(ext, 'cx')) * g.sx, h: num(attr(ext, 'cy')) * g.sy }
    const rot = Math.round(num(attr(xfrm, 'rot')) / 6000) / 10
    const flip = `${attr(xfrm, 'flipH') === '1' ? 'h' : ''}${attr(xfrm, 'flipV') === '1' ? 'v' : ''}`
    return { x: Math.round(ox + at.x * k), y: Math.round(oy + at.y * k), w: Math.max(1, Math.round(at.w * k)), h: Math.max(1, Math.round(at.h * k)), ...(rot ? { rot } : {}), ...(flip ? { flip } : {}) }
  }

  async shape (node, ctx, group) {
    const { theme } = ctx
    if (attr(find(node, 'p:cNvPr'), 'hidden') === '1') return null
    if (node.name === 'mc:AlternateContent' || node.name === 'p:contentPart') {
      const inner = kids(kid(node, 'mc:Fallback')).find((x) => SHAPES.includes(x.name))
      const e = inner && inner.name !== 'p:grpSp' ? await this.shape(inner, ctx, group) : null
      if (!e || ctx.behind) return e
      return { type: 'kept', label: e.label || $t('Drawing'), src: e.src, x: e.x, y: e.y, w: e.w, h: e.h, node: {} }
    }
    if (node.name === 'p:graphicFrame') {
      const at = this.place(kid(node, 'p:xfrm'), group)
      if (!at || ctx.behind) return null
      const data = kid(node, 'a:graphic', 'a:graphicData')
      const uri = attr(data, 'uri') || ''
      const table = kid(data, 'a:tbl')
      const e = table ? readTable(this, table, at, ctx, group) : /\/chart$/.test(uri) ? await readChart(this, kid(data, 'c:chart'), at, ctx) : null
      if (e) return e
      const [label, several] = table ? [$t('Table'), $t('tables')] : /chart/.test(uri) ? [$t('Chart'), $t('charts that can’t be edited')] : /diagram/.test(uri) ? [$t('Diagram'), $t('diagrams')] : /ole/.test(uri) ? [$t('Embedded object'), $t('embedded objects')] : [$t('Drawing'), $t('drawings')]
      this.left.add(several)
      const blip = findAll(data, 'a:blip')[0]
      return { type: 'kept', label, ...at, src: blip ? await this.picture(ctx.rels.get(attr(blip, 'r:embed'))?.target) : null, node: {} }
    }
    const spPr = kid(node, 'p:spPr')
    if (node.name === 'p:pic') {
      const ph = kid(node, 'p:nvPicPr', 'p:nvPr', 'p:ph')
      const at = this.place(kid(spPr, 'a:xfrm'), group) || (ph && this.place(kid(this.like(ph, ctx.s).find((x) => kid(x, 'p:spPr', 'a:xfrm')), 'p:spPr', 'a:xfrm'), null))
      if (!at) return null
      const src = await this.picture(ctx.rels.get(attr(kid(node, 'p:blipFill', 'a:blip'), 'r:embed'))?.target)
      const alt = attr(kid(node, 'p:nvPicPr', 'p:cNvPr'), 'descr') || ''
      if (!src) { this.left.add($t('images in unsupported formats')); return ctx.behind ? null : { type: 'kept', label: alt || $t('Picture'), ...at, node: {} } }
      const cut = kid(node, 'p:blipFill', 'a:srcRect')
      const crop = cut && ['l', 't', 'r', 'b'].map((s) => num(attr(cut, s)) / 100000)
      return { type: 'image', ...at, src, alt, ...(crop?.some(Boolean) ? { crop } : {}), node: {} }
    }

    // Words, shapes and lines.
    const nv = kid(node, node.name === 'p:cxnSp' ? 'p:nvCxnSpPr' : 'p:nvSpPr')
    const ph = kid(nv, 'p:nvPr', 'p:ph')
    if (ph && ctx.behind) return null
    const kind = ph ? attr(ph, 'type') || 'obj' : null
    const parents = ph ? this.like(ph, ctx.s) : []
    const from = parents.find((x) => kid(x, 'p:spPr', 'a:xfrm'))
    const at = this.place(kid(spPr, 'a:xfrm'), group) || (from && this.place(kid(from, 'p:spPr', 'a:xfrm'), null))
    if (!at) return null
    const style = kid(node, 'p:style')
    const first = (fn) => { for (const p of [spPr, ...parents.map((x) => kid(x, 'p:spPr'))]) { const v = fn(p); if (v !== undefined) return v } }
    const line = (p) => fillOf(kid(p, 'a:ln'), theme, colorOf(kid(style, 'a:lnRef'), theme))
    const has = (n) => num(attr(kid(style, n), 'idx')) > 0
    const fill = node.name === 'p:cxnSp' ? null : first((p) => fillOf(p, theme)) ?? (first((p) => fillOf(p, theme)) === null || !has('a:fillRef') ? null : colorOf(kid(style, 'a:fillRef'), theme))
    const stroke = first(line) ?? (first(line) === null || !has('a:lnRef') ? null : colorOf(kid(style, 'a:lnRef'), theme))
    const width = first((p) => attr(kid(p, 'a:ln'), 'w') ?? undefined)
    const body = kid(node, 'p:txBody')
    const levels = this.levels(node, kind, parents, ctx, style)
    const bodyPr = kid(body, 'a:bodyPr')
    const scale = num(attr(kid(bodyPr, 'a:normAutofit'), 'fontScale'), 100000) / 100000 || 1
    const { paras, runs, size, color } = this.words(body, levels, theme, scale)
    const words = paras.some((p) => p.tokens.some((t) => t.key?.trim()))
    const box = outline(spPr)
    const isShape = Boolean(fill || stroke) && (!ph || words || kid(spPr, 'a:solidFill') || kid(spPr, 'a:ln'))
    if (!isShape && !words && !ph) return null
    if (!isShape && !words && !ROLES[kind]) return null // (an empty date, footer or picture box)
    if (ctx.behind && !isShape && !words) return null
    const anchor = attr(bodyPr, 'anchor') || parents.map((x) => attr(kid(x, 'p:txBody', 'a:bodyPr'), 'anchor')).find(Boolean)
    return {
      type: isShape ? 'shape' : 'text',
      role: ROLES[kind] || null,
      ...at,
      ...(isShape ? { shape: box.shape, path: box.path || null, fill, stroke, strokeW: stroke ? Math.max(1, Math.round(num(width, 9525) * this.geo.k * 10) / 10) : null, ends: isLine(box.shape) ? endsOf(first((p) => kid(p, 'a:ln') || undefined)) : null } : {}),
      ...(!runs.length && levels(0).bold ? { bold: true } : {}),
      ...(isNumber(paras) ? { field: 'number' } : {}),
      size,
      color,
      align: paras[0]?.align || levels(0).align || 'left',
      valign: anchor === 'ctr' ? 'middle' : anchor === 'b' ? 'bottom' : 'top',
      paras,
      node: { spPr, body, scale, levels, kind, noText: node.name === 'p:cxnSp' }
    }
  }

  // A box's words, and how most of them look. The box says that; words that
  // differ say so themselves.
  words (body, levels, theme, scale) {
    const paras = this.paragraphs(body, levels, theme)
    const runs = paras.flatMap((p) => p.tokens.filter((t) => t.key !== undefined && t.look))
    const end = kid(paras[0]?.node, 'a:endParaRPr')
    const lead = runs[0]?.look || { ...levels(0), ...runLook(end, theme) }
    const size = Math.round((lead.size || 18) * this.geo.pt * scale) || 1
    const color = lead.color || null
    for (const t of runs) {
      const px = (t.look.size || 18) * this.geo.pt * scale
      t.m = { ...(t.look.bold ? { bold: true } : {}), ...(t.look.italic ? { italic: true } : {}), ...(t.look.underline ? { underline: true } : {}), ...(t.look.strike ? { strike: true } : {}), ...(Math.abs(px - size) >= 0.75 ? { size: Math.round(px) } : {}), ...(t.look.color && t.look.color !== color ? { color: t.look.color } : {}) }
    }
    return { paras, runs, lead, size, color }
  }

  usualColor ({ theme }) { return theme.colors[theme.map?.tx1 || 'dk1'] || '#1f2430' }

  // The layout's and master's boxes that a placeholder takes after.
  like (ph, s) {
    const type = attr(ph, 'type') || 'obj'
    const idx = attr(ph, 'idx')
    const phOf = (sp) => kid(sp, 'p:nvSpPr', 'p:nvPr', 'p:ph') || kid(sp, 'p:nvPicPr', 'p:nvPr', 'p:ph')
    const typeOf = (sp) => attr(phOf(sp), 'type') || 'obj'
    const out = []
    const find = (part, test) => { if (!part) return null; part.places ||= findAll(kid(part.root, 'p:cSld', 'p:spTree'), 'p:sp').filter(phOf); return part.places.find(test) || null }
    const near = { ctrTitle: ['ctrTitle', 'title'], title: ['title', 'ctrTitle'], subTitle: ['subTitle', 'body'], obj: ['obj', 'body'], body: ['body', 'obj'] }[type] || [type]
    const layout = (idx != null && find(s.layout, (sp) => attr(phOf(sp), 'idx') === idx)) || near.map((t) => find(s.layout, (sp) => typeOf(sp) === t)).find(Boolean)
    if (layout) out.push(layout)
    const kind = { ctrTitle: 'title', subTitle: 'body', obj: 'body' }[layout ? typeOf(layout) : type] || (layout ? typeOf(layout) : type)
    const master = find(s.master, (sp) => typeOf(sp) === kind)
    if (master) out.push(master)
    return out
  }

  // How a box's words look at each level, before they say anything.
  levels (node, kind, parents, { s, theme }, style) {
    const group = kind && /title/i.test(kind) ? 'p:titleStyle' : kind && ROLES[kind] ? 'p:bodyStyle' : 'p:otherStyle'
    const from = [kid(this.root, 'p:defaultTextStyle'), kid(s.master?.root, 'p:txStyles', group), ...[...parents].reverse().map((p) => kid(p, 'p:txBody', 'a:lstStyle')), kid(node, 'p:txBody', 'a:lstStyle')].filter(Boolean)
    const cache = []
    return (n) => {
      if (cache[n]) return cache[n]
      const out = { size: 18, color: theme.colors[theme.map?.tx1 || 'dk1'] || null }
      from.forEach((l, i) => {
        if (i && kid(style, 'a:fontRef') && l === from.at(-1)) Object.assign(out, fontRef(style, theme))
        for (const p of [kid(l, 'a:defPPr'), kid(l, `a:lvl${n + 1}pPr`)]) if (p) Object.assign(out, paraLook(p), runLook(kid(p, 'a:defRPr'), theme))
      })
      if (kid(style, 'a:fontRef') && !kids(from.at(-1)).length) Object.assign(out, fontRef(style, theme))
      return (cache[n] = out)
    }
  }

  // [{ bullet, level, align, tokens, node }]
  paragraphs (body, levels, theme) {
    return kids(body, 'a:p').map((p) => {
      const pPr = kid(p, 'a:pPr')
      const level = Math.min(8, num(attr(pPr, 'lvl')))
      const base = { ...levels(level) }
      const own = paraLook(pPr)
      const tokens = []
      const field = []
      for (const r of kids(p)) {
        if (r.name === 'a:pPr' || r.name === 'a:endParaRPr') continue
        const look = { ...base, ...runLook(kid(r, 'a:rPr'), theme) }
        const run = { node: r, open: openTag(r), rPr: kid(r, 'a:rPr') ? xmlOf(kid(r, 'a:rPr')) : '', tokens: [], base }
        const put = (t) => { const x = { run, look, ...t }; run.tokens.push(x); tokens.push(x) }
        if (r.name === 'a:r' || r.name === 'a:fld') { if (r.name === 'a:fld') field.push(run); for (const ch of textOf(kid(r, 'a:t') || { kids: [] }).replace(/[\r\n]+/g, ' ').replace(/\u000b/g, ' ')) put({ key: ch }) } else if (r.name === 'a:br') put({ key: '\n' })
        if (!run.tokens.length) { if (find(r, 'm:oMath')) this.left.add('equations'); tokens.push({ raw: true, xml: xmlOf(r) }) }
      }
      const bullet = own.bullet !== undefined ? own.bullet : base.bullet || null
      return { bullet, level, align: own.align || null, tokens, node: p, inherits: base.bullet || null }
    })
  }
}

// Whether a line begins or ends in an arrowhead.
const endsOf = (ln) => { const [a, b] = ['a:headEnd', 'a:tailEnd'].map((n) => !['none', null].includes(attr(kid(ln, n), 'type'))); return a && b ? 'both' : a ? 'start' : b ? 'end' : null }
// Whether all a box says is the slide's number.
const isNumber = (paras) => { const t = paras.flatMap((p) => p.tokens.filter((x) => x.key !== undefined)); return t.length > 0 && t.every((x) => x.run?.node.name === 'a:fld' && attr(x.run.node, 'type') === 'slidenum') }
const said = (p) => kids(p).map((r) => (r.name === 'a:br' ? '\n' : r.name === 'a:r' || r.name === 'a:fld' ? textOf(kid(r, 'a:t') || { kids: [] }) : '')).join('')
const fontRef = (style, theme) => { const c = colorOf(kid(style, 'a:fontRef'), theme); return c ? { color: c } : {} }

function paraLook (pPr) {
  const out = {}
  if (!pPr) return out
  const a = attr(pPr, 'algn')
  if (a) out.align = ALIGN[a] || 'left'
  if (kid(pPr, 'a:buNone')) out.bullet = null
  else if (kid(pPr, 'a:buAutoNum')) out.bullet = 'number'
  else if (kid(pPr, 'a:buChar') || kid(pPr, 'a:buBlip')) out.bullet = 'bullet'
  return out
}

function runLook (rPr, theme) {
  const out = {}
  if (!rPr) return out
  const flag = (name) => { const v = attr(rPr, name); return v == null ? undefined : v === '1' || v === 'true' }
  if (attr(rPr, 'sz')) out.size = num(attr(rPr, 'sz')) / 100
  for (const [k, n] of [['bold', 'b'], ['italic', 'i']]) if (flag(n) !== undefined) out[k] = flag(n)
  if (attr(rPr, 'u')) out.underline = attr(rPr, 'u') !== 'none'
  if (attr(rPr, 'strike')) out.strike = attr(rPr, 'strike') !== 'noStrike'
  const c = fillOf(rPr, theme)
  if (c) out.color = c
  return out
}
