// What a Word file says things look like: styles built on other styles,
// the theme's fonts, and lists' numbering.

import { parseXml, kids, kid, attr, find } from '@commonplace/formats/ooxml'
import { toHex } from '../marks.js'

const on = (node) => (node ? !['0', 'false', 'off'].includes(attr(node, 'w:val')) : undefined)
// Word's highlighter pens.
export const PENS = { yellow: 'FFFF00', green: '00FF00', cyan: '00FFFF', magenta: 'FF00FF', blue: '0000FF', red: 'FF0000', darkBlue: '000080', darkCyan: '008080', darkGreen: '008000', darkMagenta: '800080', darkRed: '800000', darkYellow: '808000', darkGray: '808080', lightGray: 'C0C0C0', black: '000000', white: 'FFFFFF' }

export class Styles {
  constructor (styles, theme, numbering) {
    this.byId = new Map()
    this.byName = new Map()
    this.fonts = {}
    for (const [kind, tag] of [['major', 'a:majorFont'], ['minor', 'a:minorFont']]) this.fonts[kind] = theme && attr(kid(find(theme, tag), 'a:latin'), 'typeface')
    for (const s of kids(styles, 'w:style')) {
      const style = { id: attr(s, 'w:styleId'), type: attr(s, 'w:type') || 'paragraph', name: attr(kid(s, 'w:name'), 'w:val') || '', on: attr(kid(s, 'w:basedOn'), 'w:val'), r: this.run(kid(s, 'w:rPr')), p: this.para(kid(s, 'w:pPr')), node: s }
      this.byId.set(style.id, style)
      this.byName.set(`${style.type}:${style.name.toLowerCase()}`, style)
      if (['1', 'true'].includes(attr(s, 'w:default')) && style.type === 'paragraph') this.normal = style
    }
    const d = kid(styles, 'w:docDefaults')
    this.defaults = { r: { font: 'Times New Roman', size: 10, ...this.run(kid(d, 'w:rPrDefault', 'w:rPr')) }, p: this.para(kid(d, 'w:pPrDefault', 'w:pPr')) }
    this.cache = new Map()
    this.levels = new Map() // numId -> [{ kind, start, ... }]
    const abstract = new Map(kids(numbering, 'w:abstractNum').map((a) => [attr(a, 'w:abstractNumId'), a]))
    for (const n of kids(numbering, 'w:num')) {
      let a = abstract.get(attr(kid(n, 'w:abstractNumId'), 'w:val'))
      const linked = !kids(a, 'w:lvl').length && attr(kid(a, 'w:numStyleLink'), 'w:val')
      if (linked) a = [...abstract.values()].find((x) => attr(kid(x, 'w:styleLink'), 'w:val') === linked) || a
      const levels = []
      for (const l of kids(a, 'w:lvl')) levels[Number(attr(l, 'w:ilvl'))] = level(l)
      for (const o of kids(n, 'w:lvlOverride')) {
        const i = Number(attr(o, 'w:ilvl'))
        if (kid(o, 'w:lvl')) levels[i] = level(kid(o, 'w:lvl'))
        const start = attr(kid(o, 'w:startOverride'), 'w:val')
        if (start != null && levels[i]) levels[i] = { ...levels[i], start: Number(start) }
      }
      this.levels.set(attr(n, 'w:numId'), levels)
    }
  }

  static async of (pkg, rels) {
    const read = async (type) => { const r = [...rels.values()].find((x) => x.type === type); const t = r && await pkg.text(r.target); return t ? parseXml(t) : null }
    return new Styles(await read('styles'), await read('theme'), await read('numbering'))
  }

  // What a run's properties say.
  run (rPr) {
    const out = {}
    if (!rPr) return out
    const set = (k, v) => { if (v !== undefined && v !== null) out[k] = v }
    const f = kid(rPr, 'w:rFonts')
    const themed = attr(f, 'w:asciiTheme') || attr(f, 'w:hAnsiTheme')
    set('font', (themed && this.fonts[themed.startsWith('major') ? 'major' : 'minor']) || attr(f, 'w:ascii') || attr(f, 'w:hAnsi'))
    const size = Number(attr(kid(rPr, 'w:sz'), 'w:val')) / 2
    if (size > 0) out.size = size
    const c = attr(kid(rPr, 'w:color'), 'w:val')
    if (c) out.color = c === 'auto' ? '' : toHex(c) || ''
    set('bold', on(kid(rPr, 'w:b')))
    set('italic', on(kid(rPr, 'w:i')))
    const u = kid(rPr, 'w:u')
    if (u) out.underline = (attr(u, 'w:val') || 'single') !== 'none'
    set('strike', on(kid(rPr, 'w:strike')) || on(kid(rPr, 'w:dstrike')) || (kid(rPr, 'w:strike') ? false : undefined))
    const v = attr(kid(rPr, 'w:vertAlign'), 'w:val')
    if (v) { out.superscript = v === 'superscript'; out.subscript = v === 'subscript' }
    const pen = attr(kid(rPr, 'w:highlight'), 'w:val')
    if (pen) out.highlight = PENS[pen] || ''
    else { const fill = attr(kid(rPr, 'w:shd'), 'w:fill'); if (fill) out.highlight = fill === 'auto' ? '' : toHex(fill) || '' }
    set('hidden', on(kid(rPr, 'w:vanish')))
    set('style', attr(kid(rPr, 'w:rStyle'), 'w:val'))
    return out
  }

  para (pPr) {
    const out = {}
    if (!pPr) return out
    const jc = attr(kid(pPr, 'w:jc'), 'w:val')
    if (jc) out.align = { center: 'center', right: 'right', end: 'right', both: 'justify', distribute: 'justify' }[jc] || 'left'
    const ind = kid(pPr, 'w:ind')
    if (ind) {
      const left = attr(ind, 'w:left') ?? attr(ind, 'w:start')
      if (left != null) out.left = Number(left) || 0
      if (attr(ind, 'w:firstLine') != null) out.first = Number(attr(ind, 'w:firstLine')) || 0
      if (Number(attr(ind, 'w:hanging'))) out.first = -Number(attr(ind, 'w:hanging'))
    }
    const num = kid(pPr, 'w:numPr')
    if (num) { const id = attr(kid(num, 'w:numId'), 'w:val'); if (id != null) out.num = id; const l = attr(kid(num, 'w:ilvl'), 'w:val'); if (l != null) out.level = Number(l) }
    const sp = kid(pPr, 'w:spacing')
    if (sp) {
      for (const [k, n] of [['before', 'w:before'], ['after', 'w:after']]) if (attr(sp, n) != null) out[k] = Number(attr(sp, n)) / 20
      const line = Number(attr(sp, 'w:line'))
      if (line > 0 && !['exact', 'atLeast'].includes(attr(sp, 'w:lineRule'))) out.line = line / 240
    }
    return out
  }

  // A style with everything it's built on.
  resolve (id) {
    const start = this.byId.get(id) || this.normal
    const key = start?.id ?? ''
    if (this.cache.has(key)) return this.cache.get(key)
    const chain = []
    for (let s = start; s && !chain.includes(s) && chain.length < 30; s = this.byId.get(s.on)) chain.unshift(s)
    const out = { r: Object.assign({}, this.defaults.r, ...chain.map((s) => s.r)), p: Object.assign({}, this.defaults.p, ...chain.map((s) => s.p)), kind: this.kindOf(start, chain), style: start }
    this.cache.set(key, out)
    return out
  }

  kindOf (style, chain) {
    for (const s of [...chain].reverse()) {
      const h = /^heading (\d)$/i.exec(s.name)
      if (h) return `h${Math.min(3, Number(h[1]))}`
      if (/^title$/i.test(s.name)) return 'h1'
      if (/^(intense )?quote$|^block text$/i.test(s.name)) return 'quote'
    }
    return style && /^(code|source code|html preformatted)$/i.test(style.name) ? 'code' : 'p'
  }

  heading (n) { return this.byName.get(`paragraph:heading ${n}`)?.id || null }

  // How text looks here when nothing is said: what the editor starts from.
  look () {
    const of = (id) => {
      const { r, p } = this.resolve(id)
      return { font: r.font, size: r.size, color: r.color || '', bold: Boolean(r.bold), italic: Boolean(r.italic), before: p.before || 0, after: p.after || 0, line: Math.round((p.line || 1) * 100) / 100 }
    }
    const p = of(null)
    const look = { p }
    for (const n of [1, 2, 3]) { const id = this.heading(n); look[`h${n}`] = id ? of(id) : { ...p, bold: true, size: [20, 16, 13][n - 1], before: 12, after: 4 } }
    return look
  }
}

function level (l) {
  const fmt = attr(kid(l, 'w:numFmt'), 'w:val') || 'decimal'
  return { fmt, kind: fmt === 'bullet' ? 'bullet' : fmt === 'none' ? null : 'number', start: Number(attr(kid(l, 'w:start'), 'w:val') ?? 1), style: attr(kid(l, 'w:pStyle'), 'w:val') }
}
