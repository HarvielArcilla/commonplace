// A workbook's cell looks (styles.xml): read as commonSheets' own, and
// added to when a cell's look changes. A changed look starts from the one
// the cell had, so its border, font and the rest stay as they were.

import { getFormatFromId, isDateFormat } from 'numfmt'
import { kid, kids, parseXml, writeXml } from './book.js'

const INDEXED = '000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF 000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333'.split(' ')
const THEME = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink']
const builtIn = (id) => { try { return getFormatFromId(id) || null } catch { return null } }
export const FORMATS = { number: '#,##0.00', percent: '0%', currency: '"$"#,##0.00', date: 'yyyy\\-mm\\-dd', text: '@' }

export const formatCode = (st) => {
  const dp = st.dp
  const places = (d) => (d ? `.${'0'.repeat(d)}` : '')
  if (st.fmt) return st.fmt
  switch (st.nf) {
    case 'number': return `#,##0${places(dp ?? 2)}`
    case 'percent': return `0${places(dp ?? 0)}%`
    case 'currency': return `"${{ EUR: '€', GBP: '£', JPY: '¥' }[st.cur] || '$'}"#,##0${places(dp ?? 2)}`
    case 'date': return FORMATS.date
    case 'text': return '@'
  }
  return dp != null ? `0${places(dp)}` : 'General'
}

// How a number format shows here: one of ours where it's the same, and
// otherwise the format itself, followed to the letter.
export function look (code, d1904) {
  if (!code || /^general$/i.test(code)) return {}
  if (code === '@') return { nf: 'text' }
  const first = code.split(';')[0]
  const plain = first.replace(/"[^"]*"|\\.|\[[^\]]*\]|_./g, '')
  const dp = (/\.(0+)/.exec(plain)?.[1] || '').length
  if (isDateFormat(code)) return { nf: 'date', ...(/^m\/d\/yy$/.test(code) ? {} : { fmt: code }), ...(d1904 ? { d4: true } : {}) }
  if (/^#,##0(\.0+)?$/.test(code)) return { nf: 'number', dp }
  if (/^0(\.0+)?%$/.test(code)) return { nf: 'percent', dp }
  return { nf: /%/.test(plain) ? 'percent' : /[$€£¥]|\[\$/.test(first) ? 'currency' : 'number', dp, fmt: code }
}

export class Styles {
  static async of (book) {
    const s = new Styles()
    s.book = book
    s.path = book.part('styles') || 'xl/styles.xml'
    s.doc = parseXml(await book.text(s.path) || '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>')
    s.root = s.doc.documentElement
    s.ns = s.root.namespaceURI
    const theme = book.part('theme') && await book.text(book.part('theme'))
    const scheme = theme && kid(kid(parseXml(theme).documentElement, 'themeElements'), 'clrScheme')
    s.theme = Object.fromEntries(kids(scheme).map((c) => { const v = kids(c)[0]; return [c.localName, v?.getAttribute('lastClr') || v?.getAttribute('val')] }))
    s.codes = new Map(kids(kid(s.root, 'numFmts'), 'numFmt').map((n) => [Number(n.getAttribute('numFmtId')), n.getAttribute('formatCode')]))
    s.fonts = kids(kid(s.root, 'fonts'), 'font')
    s.fills = kids(kid(s.root, 'fills'), 'fill')
    s.xfs = kids(kid(s.root, 'cellXfs'), 'xf')
    s.looks = new Map()
    s.made = new Map()
    return s
  }

  color (n) {
    if (!n) return null
    let hex = n.getAttribute('rgb')?.slice(-6)
    if (!hex && n.getAttribute('theme')) hex = this.theme[THEME[Number(n.getAttribute('theme'))]]
    if (!hex && n.getAttribute('indexed')) hex = INDEXED[Number(n.getAttribute('indexed'))]
    if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return null
    const tint = Number(n.getAttribute('tint')) || 0
    if (tint) hex = tinted(hex, tint)
    return `#${hex.toLowerCase()}`
  }

  // The look of cell format i, as a cell's own style here (or null).
  look (i) {
    if (this.looks.has(i)) return this.looks.get(i)
    const xf = this.xfs[i]
    const st = {}
    if (xf) {
      const font = this.fonts[Number(xf.getAttribute('fontId')) || 0]
      const on = (name) => { const n = kid(font, name); return n && !/^(0|false|none)$/.test(n.getAttribute('val') || '') }
      if (on('b')) st.b = true
      if (on('i')) st.i = true
      if (on('u')) st.u = true
      const fg = this.color(kid(font, 'color'))
      if (fg && fg !== '#000000') st.fg = fg
      const fill = kid(this.fills[Number(xf.getAttribute('fillId')) || 0], 'patternFill')
      const bg = fill?.getAttribute('patternType') === 'solid' ? this.color(kid(fill, 'fgColor')) : null
      if (bg && bg !== '#ffffff') st.bg = bg
      const al = kid(xf, 'alignment')?.getAttribute('horizontal')
      if (['left', 'center', 'right'].includes(al)) st.al = al
      const id = Number(xf.getAttribute('numFmtId')) || 0
      Object.assign(st, look(this.codes.get(id) || builtIn(id) || 'General', this.book.date1904))
    }
    const out = Object.keys(st).length ? st : null
    this.looks.set(i, out)
    return out
  }

  // Whether cells that look like i can be changed on a protected sheet.
  open (i) { return /^(0|false)$/.test(kid(this.xfs[i], 'protection')?.getAttribute('locked') || '') }

  // The number of a cell format like i, but changed the way `was` became
  // `now`; made if there isn't one yet.
  formatFor (i, was, now) {
    const a = was || {}
    const b = now || {}
    const changed = ['b', 'i', 'u', 'fg', 'bg', 'al', 'nf', 'dp', 'cur', 'fmt'].filter((k) => (a[k] ?? null) !== (b[k] ?? null))
    if (!changed.length) return i
    const key = JSON.stringify([i, ...changed.map((k) => [k, b[k] ?? null])])
    if (this.made.has(key)) return this.made.get(key)
    const xf = (this.xfs[i] || this.xfs[0]).cloneNode(true)
    const has = (...k) => k.some((x) => changed.includes(x))
    const make = (name) => this.doc.createElementNS(this.ns, this.root.prefix ? `${this.root.prefix}:${name}` : name)
    if (has('b', 'i', 'u', 'fg')) {
      const font = (this.fonts[Number(xf.getAttribute('fontId')) || 0] || make('font')).cloneNode(true)
      // (In the order Excel wants them.)
      const ORDER = ['b', 'i', 'strike', 'condense', 'extend', 'outline', 'shadow', 'u', 'vertAlign', 'sz', 'color', 'name', 'family', 'charset', 'scheme']
      const put = (name, on, attrs = {}) => {
        const old = kid(font, name)
        if (old) font.removeChild(old)
        if (!on) return
        const n = make(name)
        for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v)
        font.insertBefore(n, kids(font).find((x) => ORDER.indexOf(x.localName) > ORDER.indexOf(name)) || null)
      }
      for (const k of ['b', 'i', 'u']) if (changed.includes(k)) put(k, b[k])
      if (changed.includes('fg')) put('color', b.fg, { rgb: `FF${(b.fg || '').slice(1).toUpperCase()}` })
      xf.setAttribute('fontId', this.add('fonts', font, this.fonts))
      xf.setAttribute('applyFont', '1')
    }
    if (has('bg')) {
      const fill = make('fill')
      const p = make('patternFill')
      fill.appendChild(p)
      p.setAttribute('patternType', b.bg ? 'solid' : 'none')
      if (b.bg) { const c = make('fgColor'); c.setAttribute('rgb', `FF${b.bg.slice(1).toUpperCase()}`); p.appendChild(c); const c2 = make('bgColor'); c2.setAttribute('indexed', '64'); p.appendChild(c2) }
      xf.setAttribute('fillId', this.add('fills', fill, this.fills))
      xf.setAttribute('applyFill', '1')
    }
    if (has('al')) {
      let al = kid(xf, 'alignment')
      if (!al) { al = make('alignment'); xf.insertBefore(al, xf.firstChild) }
      if (b.al) al.setAttribute('horizontal', b.al); else al.removeAttribute('horizontal')
      xf.setAttribute('applyAlignment', '1')
    }
    if (has('nf', 'dp', 'cur', 'fmt')) {
      xf.setAttribute('numFmtId', String(this.codeId(formatCode(b))))
      xf.setAttribute('applyNumberFormat', '1')
    }
    const id = this.add('cellXfs', xf, this.xfs)
    this.made.set(key, id)
    this.looks.set(id, now && Object.keys(now).length ? now : null)
    return id
  }

  codeId (code) {
    if (code === 'General') return 0
    for (const [id, c] of this.codes) if (c === code) return id
    for (let id = 1; id < 50; id++) if (builtIn(id) === code) return id
    const id = Math.max(163, ...this.codes.keys()) + 1
    this.codes.set(id, code)
    const n = this.doc.createElementNS(this.ns, this.root.prefix ? `${this.root.prefix}:numFmt` : 'numFmt')
    n.setAttribute('numFmtId', String(id))
    n.setAttribute('formatCode', code)
    this.add('numFmts', n)
    return id
  }

  // A look for a rule (what cells that match change to).
  rule (style) {
    const make = (name, attrs = {}, ...inner) => { const n = this.doc.createElementNS(this.ns, this.root.prefix ? `${this.root.prefix}:${name}` : name); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); for (const x of inner) if (x) n.appendChild(x); return n }
    const argb = (c) => `FF${c.slice(1).toUpperCase()}`
    return this.add('dxfs', make('dxf', {},
      style?.b || style?.fg ? make('font', {}, style.b ? make('b') : null, style.fg ? make('color', { rgb: argb(style.fg) }) : null) : null,
      style?.bg ? make('fill', {}, make('patternFill', {}, make('bgColor', { rgb: argb(style.bg) }))) : null))
  }

  ruleLook (i) {
    const d = kids(kid(this.root, 'dxfs'), 'dxf')[i]
    const st = {}
    if (kid(kid(d, 'font'), 'b')) st.b = true
    const fg = this.color(kid(kid(d, 'font'), 'color'))
    if (fg) st.fg = fg
    const p = kid(kid(d, 'fill'), 'patternFill')
    const bg = this.color(kid(p, 'bgColor')) || this.color(kid(p, 'fgColor'))
    if (bg) st.bg = bg
    return st
  }

  add (list, node, into = null) {
    const ORDER = ['numFmts', 'fonts', 'fills', 'borders', 'cellStyleXfs', 'cellXfs', 'cellStyles', 'dxfs', 'tableStyles', 'colors', 'extLst']
    let box = kid(this.root, list)
    if (!box) {
      box = this.doc.createElementNS(this.ns, this.root.prefix ? `${this.root.prefix}:${list}` : list)
      this.root.insertBefore(box, kids(this.root).find((n) => ORDER.indexOf(n.localName) > ORDER.indexOf(list)) || null)
    }
    box.appendChild(node)
    into?.push(node)
    const n = kids(box).length
    box.setAttribute('count', String(n))
    this.dirty = true
    return n - 1
  }

  save () { if (this.dirty) this.book.set(this.path, writeXml(this.doc)) }
}

// Lighter or darker, the way Office does it: by lightness alone.
function tinted (hex, tint) {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  let l = (max + min) / 2
  const d = max - min
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  l = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(h % 2 - 1))
  const m = l - c / 2
  const [p, q, t] = h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x]
  return [p, q, t].map((v) => Math.max(0, Math.min(255, Math.round((v + m) * 255))).toString(16).padStart(2, '0')).join('')
}
