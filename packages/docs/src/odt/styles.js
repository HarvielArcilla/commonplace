// What an OpenDocument text file says things look like, as plain facts:
// styles of paragraphs built on other styles, and its kinds of list.

import { attr, kid } from '@commonplace/formats/odf'
import { OdfTextStyles, listLevel, points } from '@commonplace/formats/odf-words'

const TEXT = 'style:text-properties'
const PARA = 'style:paragraph-properties'
const nameOf = (n) => (attr(n, 'style:display-name') || attr(n, 'style:name') || '').replace(/_20_/g, ' ')

export class TextStyles extends OdfTextStyles {
  constructor (odf) {
    super(odf)
    this.known = new Map()
  }

  // A paragraph style: { r: its text, p: how it's set, kind }.
  para (name) {
    const key = name ?? ''
    if (this.known.has(key)) return this.known.get(key)
    let r = { font: 'Times New Roman', size: 12 }
    const p = {}
    const chain = this.chain('paragraph', this.get('paragraph', name) ? name : 'Standard')
    for (const s of chain) {
      r = this.run(kid(s, TEXT), r)
      const props = kid(s, PARA)
      const v = (n) => attr(props, n)
      const align = { start: 'left', left: 'left', center: 'center', end: 'right', right: 'right', justify: 'justify' }[v('fo:text-align')]
      if (align) p.align = align
      const all = points(v('fo:margin'))
      for (const [k, n] of [['before', 'fo:margin-top'], ['after', 'fo:margin-bottom'], ['left', 'fo:margin-left'], ['first', 'fo:text-indent']]) { const x = points(v(n)) ?? (n.includes('margin') ? all : null); if (x != null) p[k] = x }
      const line = /^([\d.]+)%$/.exec(v('fo:line-height') || '')
      if (line) p.line = line[1] / 100
      if (v('fo:border-bottom') || v('fo:border')) p.rule = v('fo:border-bottom') ? v('fo:border-bottom') !== 'none' : false
      if (v('fo:break-before')) p.fresh = v('fo:break-before') === 'page'
    }
    const out = { r, p, kind: this.kindOf(chain), style: name }
    this.known.set(key, out)
    return out
  }

  kindOf (chain) {
    for (const s of [...chain].reverse()) {
      if (!s.common) continue
      const name = nameOf(s)
      const h = /^heading (\d+)$/i.exec(name)
      if (h) return `h${Math.min(3, Number(h[1]))}`
      if (/^title$/i.test(name)) return 'h1'
      if (/^(quotations|quote)$/i.test(name)) return 'quote'
      if (/^(preformatted text|source code|code)$/i.test(name)) return 'code'
      if (/^horizontal line$/i.test(name)) return 'hr'
    }
    return 'p'
  }

  // The style of a kind of paragraph the file has already, or null.
  named (k) {
    const want = { quote: /^(quotations|quote)$/i, code: /^(preformatted text|source code|code)$/i, hr: /^horizontal line$/i }[k] || new RegExp(`^heading ${k[1]}$`, 'i')
    for (const [key, n] of this.by) if (n.common && key.startsWith('paragraph:') && want.test(nameOf(n))) return attr(n, 'style:name')
    return null
  }

  isLink (names) { return names.some((n) => this.chain('text', n).some((s) => /internet link/i.test(nameOf(s)))) }
  isCode (names) { return names.some((n) => this.chain('text', n).some((s) => s.common && /^(source text|teletype|code|source code)$/i.test(nameOf(s)))) }

  // A list's kind at a depth: { kind, start }, or null for one that shows
  // nothing in front of its lines.
  level (name, depth) {
    const list = this.lists.get(name)
    return list ? listLevel(list, depth) : { kind: 'bullet', start: 1 }
  }

  // How text looks when nothing's said: what the editor starts from.
  look () {
    const of = (name) => { const { r, p } = this.para(name); return { font: r.font, size: r.size, color: r.color || '', bold: Boolean(r.bold), italic: Boolean(r.italic), before: p.before || 0, after: p.after || 0, line: Math.round((p.line || 1) * 100) / 100 } }
    const p = of(null)
    const look = { p }
    for (const n of [1, 2, 3]) { const name = this.named(`h${n}`); look[`h${n}`] = name ? of(name) : { ...p, bold: true, size: [18, 15, 13][n - 1], before: 12, after: 4 } }
    return look
  }
}
