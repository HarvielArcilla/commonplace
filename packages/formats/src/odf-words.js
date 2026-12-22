// The words in an OpenDocument paragraph, one letter or thing at a time,
// each with what's around it (its "stack", outermost first): a list, an
// item, a link, a span with a style. Shared by text and presentations.
//
//   wrapper { node, open, close, style, href }
//   token   { key, stack, ... }, or { raw, stack } for what isn't shown

import { OdfStyles, attr, kid, kids, toPx, openTag, xmlOf, withAttrs, writeText } from './odf.js'

const TEXT = 'style:text-properties'
export const points = (v) => { const px = toPx(v); return px == null ? null : Math.round(px * 0.75 * 10) / 10 }
export const firstFont = (stack) => String(stack).split(',')[0].trim().replace(/^["']|["']$/g, '')
const hex = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v.slice(1).toUpperCase() : null)
export const wrapper = (node) => ({ node, open: openTag(node), close: `</${node.name}>` })
const OUT_OF_SIGHT = /^(text:(bookmark|reference-mark|change|toc-mark|user-index-mark|alphabetical-index-mark)(-start|-end)?|text:soft-page-break|office:annotation(-end)?|text:variable-set|text:user-field-decls|text:hidden-paragraph)$/

// Styles of text: what they say of how it looks, as plain facts ({ bold,
// font, size (points), color ('FF0000', '' for the usual) ... }).
export class OdfTextStyles extends OdfStyles {
  constructor (odf) {
    super(odf)
    this.fonts = new Map()
    for (const root of [odf.stylesRoot, odf.root]) for (const f of kids(kid(root, 'office:font-face-decls'))) this.fonts.set(attr(f, 'style:name'), firstFont(attr(f, 'svg:font-family') || attr(f, 'style:name')))
    this.spanned = new Map()
  }

  // What a set of text properties says, on top of `r`.
  run (props, r) {
    if (!props) return r
    const out = { ...r }
    const v = (n) => attr(props, n)
    const font = v('style:font-name') ? this.fonts.get(v('style:font-name')) || v('style:font-name') : v('fo:font-family') ? firstFont(v('fo:font-family')) : null
    if (font) out.font = font
    const size = v('fo:font-size')
    if (size) { const n = /%$/.test(size) ? (out.size || 12) * parseFloat(size) / 100 : points(size); if (n > 0) out.size = Math.round(n * 2) / 2 }
    if (v('fo:color')) out.color = hex(v('fo:color')) === '000000' ? '' : hex(v('fo:color')) || ''
    if (v('style:use-window-font-color') === 'true') out.color = ''
    if (v('fo:font-weight')) out.bold = v('fo:font-weight') === 'bold' || Number(v('fo:font-weight')) >= 600
    if (v('fo:font-style')) out.italic = v('fo:font-style') !== 'normal'
    if (v('style:text-underline-style')) out.underline = v('style:text-underline-style') !== 'none'
    if (v('style:text-line-through-style') || v('style:text-line-through-type')) out.strike = (v('style:text-line-through-style') || v('style:text-line-through-type')) !== 'none'
    if (v('fo:background-color')) out.highlight = hex(v('fo:background-color')) || ''
    const at = v('style:text-position')
    if (at) { const up = /^super/.test(at) ? 1 : /^sub/.test(at) ? -1 : parseFloat(at) || 0; out.superscript = up > 0; out.subscript = up < 0 }
    if (v('text:display')) out.hidden = v('text:display') === 'none'
    return out
  }

  // Text with these spans' styles around it, in a paragraph that looks
  // like r.
  spans (names, r) {
    let out = r
    for (const name of names) for (const s of this.chain('text', name)) if (s.name === 'style:style') out = this.run(kid(s, TEXT), out)
    return out
  }

  // What should be around some text for it to look as `to` says: what is
  // already, if it does. env: { key: what kind of place it's in, marks(stack),
  // same(a, b), usual: { font, size, color, highlight }, link }.
  around (stack, to, env) {
    const have = env.marks(stack)
    if (env.same(have, to)) return stack
    const at = stack.findLastIndex((s) => s.style !== undefined)
    const plain = have.code || to.code
    const name = at < 0 || plain ? null : stack[at].style
    const rest = plain ? [] : stack.slice(0, Math.max(0, at)).filter((s) => s.style !== undefined)
    const key = [env.key, name, JSON.stringify(have), JSON.stringify(to), rest.map((s) => s.style).join()].join('\u0000')
    const span = (style) => ({ style, open: `<text:span text:style-name="${style}">`, close: '</text:span>' })
    if (!this.spanned.has(key)) {
      // First by taking away what isn't wanted; said out loud if that isn't
      // enough (its paragraph is bold, say).
      let style = this.restyled(name, plain ? {} : have, to, null)
      const links = stack.filter((s) => s.href)
      const now = env.marks([...links, ...rest, span(style)])
      if (!to.code && !env.same(now, to)) style = this.restyled(style, now, to, env.usual)
      this.spanned.set(key, span(style))
    }
    const made = this.spanned.get(key)
    if (plain) return [...stack.filter((s) => s.style === undefined), ...(Object.keys(to).some((k) => k !== 'link') ? [made] : [])]
    return at < 0 ? [...stack, made] : [...stack.slice(0, at), made, ...stack.slice(at + 1)]
  }

  // A text style like `name`, changed from one look to another. usual: what
  // text is when nothing's said, to say it out loud; null to say nothing.
  restyled (name, from, to, usual) {
    if (to.code) return this.like('text', null, { [TEXT]: { 'fo:font-family': "'Courier New'", 'fo:background-color': '#f3f4f6' } })
    const set = {}
    const flag = (k, on, off) => { if (Boolean(to[k]) !== Boolean(from[k])) for (const [p, v] of Object.entries(on)) set[p] = to[k] ? v : usual ? off[p] ?? null : null }
    flag('bold', { 'fo:font-weight': 'bold', 'style:font-weight-asian': 'bold', 'style:font-weight-complex': 'bold' }, { 'fo:font-weight': 'normal' })
    flag('italic', { 'fo:font-style': 'italic', 'style:font-style-asian': 'italic', 'style:font-style-complex': 'italic' }, { 'fo:font-style': 'normal' })
    flag('underline', { 'style:text-underline-style': 'solid', 'style:text-underline-width': 'auto', 'style:text-underline-color': 'font-color' }, { 'style:text-underline-style': 'none' })
    flag('strike', { 'style:text-line-through-style': 'solid', 'style:text-line-through-type': 'single' }, { 'style:text-line-through-style': 'none', 'style:text-line-through-type': 'none' })
    const at = (m) => (m.superscript ? 'super 58%' : m.subscript ? 'sub 58%' : null)
    if (at(to) !== at(from)) set['style:text-position'] = at(to) || (usual ? '0% 100%' : null)
    const value = (k, write) => { if ((to[k] || null) !== (from[k] || null)) write(to[k] || usual?.[k] || null) }
    value('font', (f) => { set['style:font-name'] = null; set['fo:font-family'] = f && `'${f.replace(/'/g, '')}'` })
    value('size', (n) => { set['fo:font-size'] = n && `${n}pt` })
    value('color', (c) => { set['fo:color'] = c ? `#${c.toLowerCase()}` : usual ? '#000000' : null; set['style:use-window-font-color'] = null })
    value('highlight', (c) => { set['fo:background-color'] = c ? `#${c.toLowerCase()}` : usual ? 'transparent' : null })
    return this.like('text', name, { [TEXT]: set })
  }
}

// A paragraph's tokens. thing(node, xml, stack) says what a tag that isn't
// letters or something around them is: tokens, or null for out of sight.
export function readTokens (p, thing) {
  const out = []
  let space = true // (white space here is dropped, or runs into one)
  const put = (key, stack) => { out.push({ key, stack }); space = false }
  const walk = (node, stack) => {
    for (const n of node.kids) {
      if (n.name === '#text') {
        for (const ch of n.text) {
          if (/[ \t\r\n]/.test(ch)) { if (!space) { put(' ', stack); space = true } } else put(ch, stack)
        }
      } else if (n.name === 'text:s') { for (let i = Math.min(500, Number(attr(n, 'text:c') ?? 1)); i > 0; i--) put(' ', stack) } else if (n.name === 'text:tab') put('\t', stack)
      else if (n.name === 'text:line-break') { put('\n', stack); space = true } else if (['text:span', 'text:a', 'text:meta', 'text:meta-field'].includes(n.name)) {
        const from = out.length
        const w = wrapper(n)
        if (n.name === 'text:a') w.href = attr(n, 'xlink:href') || null
        if (n.name === 'text:span') w.style = attr(n, 'text:style-name')
        walk(n, [...stack, w])
        // (Nothing to see in it: kept whole.)
        if (!out.slice(from).some((t) => t.key !== undefined)) { out.length = from; out.push({ raw: xmlOf(n), stack }) }
      } else {
        const got = OUT_OF_SIGHT.test(n.name) ? null : thing(n, xmlOf(n), stack)
        if (!got?.length) { out.push({ raw: xmlOf(n), stack }); continue }
        for (const t of got) out.push({ stack, ...t })
        space = false
      }
    }
  }
  walk(p, [])
  return out
}

// Things ({ key } a letter, { xml }, { raw } or { text } as they are), each
// put inside what's around it. Something opened a second time can't have
// the same id again, or begin with the same number; `used` is what has been.
export function writeStacks (items, used = new Set()) {
  let out = ''
  const open = []
  const around = (stack) => {
    let k = 0
    while (k < open.length && k < stack.length && open[k] === stack[k]) k++
    while (open.length > k) out += open.pop().close
    for (; k < stack.length; k++) {
      const s = stack[k]
      out += used.has(s) ? again(s.open, used.size) : s.open
      used.add(s)
      open.push(s)
    }
  }
  let text = ''
  let first = true // (a space here has to be said out loud)
  const say = (end = false) => { if (text) { out += writeText(text, { start: first, end }); first = / $/.test(text) } text = '' }
  for (const t of items) {
    if (open.length !== t.stack.length || open.some((s, i) => s !== t.stack[i])) { say(); around(t.stack) }
    if (t.xml === undefined && t.key !== undefined) { text += t.key; continue }
    say()
    out += t.xml ?? t.raw ?? t.text
    if (t.xml !== undefined) first = false
  }
  say(true)
  around([])
  return out
}
function again (tag, n) {
  const name = /^<text:section/.test(tag) && /\stext:name="([^"]*)"/.exec(tag)?.[1]
  return withAttrs(tag, { 'xml:id': null, 'text:id': null, 'text:start-value': null, ...(name ? { 'text:name': `${name} (${n})` } : {}) })
}

// Bullets and numbers, for a list that's new: { name, xml }.
export function listStyle (kind) {
  const place = (l) => `<style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" fo:text-indent="-0.25in" fo:margin-left="${0.5 * l}in"/></style:list-level-properties>`
  const name = kind === 'bullet' ? 'cpBullets' : 'cpNumbers'
  return { name, xml: `<text:list-style style:name="${name}">${Array.from({ length: 10 }, (_, i) => (kind === 'bullet' ? `<text:list-level-style-bullet text:level="${i + 1}" text:bullet-char="${'•◦▪'[i % 3]}">${place(i + 1)}</text:list-level-style-bullet>` : `<text:list-level-style-number text:level="${i + 1}" style:num-suffix="." style:num-format="${'1ai'[i % 3]}">${place(i + 1)}</text:list-level-style-number>`)).join('')}</text:list-style>` }
}

// What a list has in front of its lines at a level (from 0): { kind, start },
// or null for nothing.
export function listLevel (list, depth) {
  const l = kids(list).find((x) => Number(attr(x, 'text:level')) === depth + 1)
  if (!l) return null
  if (l.name !== 'text:list-level-style-number') return attr(l, 'text:bullet-char')?.trim() === '' ? null : { kind: 'bullet', start: 1 }
  return attr(l, 'style:num-format') ? { kind: 'number', start: Number(attr(l, 'text:start-value') ?? 1) } : null
}
