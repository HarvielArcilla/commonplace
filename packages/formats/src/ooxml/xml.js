// XML read so it can be put back: every element knows where it starts and
// ends in the text, so what isn't changed is copied as it is, letter for
// letter. Small on purpose: elements, attributes and words, which is all
// Office files have.
//
//   node { name, attrs (as written), kids, start, end, from, to }
//   from and to are around what's inside it; a text node has only `text`.

import { $t } from '@commonplace/words'

const PIECE = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<(\/?)([\w:.-]+)((?:[^<>"'/]|"[^<"]*"|'[^<']*'|\/(?!>))*)(\/?)>|[^<]+/g

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // (Characters XML can't hold.)
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
export const unesc = (s) => (s.includes('&') ? s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => { try { return hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : ENTITIES[name] ?? all } catch { return '' } }) : s)

// (One left open would be looked for to the end of the file, from each
// place it could start.)
const UNCLOSED = [['<!--', '-->'], ['<?', '?>'], ['<![CDATA[', ']]>'], ['<!DOCTYPE', '>']]
const leftOpen = (src) => UNCLOSED.some(([open, close]) => { const at = src.lastIndexOf(open); return at >= 0 && src.indexOf(close, at + open.length) < 0 })

export function parseXml (src) {
  if (leftOpen(src)) throw new Error($t('This file couldn’t be read. It may be damaged.'))
  const top = { name: '', attrs: '', kids: [], start: 0, end: src.length, from: 0, to: src.length, src, up: null }
  let at = top
  for (const m of src.matchAll(PIECE)) {
    const end = m.index + m[0].length
    if (m[3]) {
      if (m[2]) {
        if (at.name !== m[3]) throw new Error($t('This file couldn’t be read. It may be damaged.'))
        at.to = m.index
        at.end = end
        at = at.up
      } else {
        const node = { name: m[3], attrs: m[4], kids: [], start: m.index, end, from: end, to: end, src, up: at, empty: Boolean(m[5]) }
        at.kids.push(node)
        if (!m[5]) at = node
      }
    } else if (m[1] !== undefined || m[0][0] !== '<') at.kids.push({ name: '#text', text: m[1] ?? unesc(m[0]), start: m.index, end, kids: [], src, up: at })
  }
  if (at !== top) throw new Error($t('This file couldn’t be read. It may be damaged.'))
  const root = top.kids.find((k) => k.name !== '#text')
  if (!root) throw new Error($t('This file couldn’t be read. It may be damaged.'))
  root.up = null
  return root
}

export const xmlOf = (node) => (node ? node.src.slice(node.start, node.end) : '')
export const innerOf = (node) => (node ? node.src.slice(node.from, node.to) : '')
export const openTag = (node) => (node.empty ? node.src.slice(node.start, node.end).replace(/\/>$/, '>') : node.src.slice(node.start, node.from))
export const kids = (node, name) => (node ? node.kids.filter((k) => k.name !== '#text' && (!name || k.name === name)) : [])
// The child by a path of names: kid(p, 'w:pPr', 'w:jc').
export const kid = (node, ...names) => names.reduce((n, name) => n?.kids.find((k) => k.name === name) || null, node)
export function attr (node, name) {
  if (!node) return null
  const m = new RegExp(`(?:^|\\s)${name.replace('.', '\\.')}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(node.attrs)
  return m ? unesc(m[1] ?? m[2]) : null
}
export const textOf = (node) => (node.name === '#text' ? node.text : node.kids.map(textOf).join(''))
export function find (node, name) {
  for (const k of node?.kids || []) { if (k.name === name) return k; const in_ = find(k, name); if (in_) return in_ }
  return null
}
export function findAll (node, name, out = []) {
  for (const k of node?.kids || []) { if (k.name === name) out.push(k); findAll(k, name, out) }
  return out
}

// A tag's attributes changed: null takes one away.
export function withAttrs (tag, patch) {
  let out = tag
  for (const [name, value] of Object.entries(patch)) {
    const has = new RegExp(`(\\s${name})\\s*=\\s*(?:"[^"]*"|'[^']*')`)
    if (value == null) out = out.replace(has, '')
    else if (has.test(out)) out = out.replace(has, (_all, n) => `${n}="${esc(value)}"`)
    else out = out.replace(/^(<[\w:.-]+)/, (n) => `${n} ${name}="${esc(value)}"`)
  }
  return out
}

// A set of properties (<w:pPr>, <a:rPr>...) with some of them changed:
// changes is { childName: xml, or null to take it away }. New ones go in
// the order the format wants them.
export function withProps (xml, tag, order, changes) {
  const node = xml ? parseXml(xml) : null
  const list = node ? kids(node).map((k) => ({ name: k.name, xml: xmlOf(k) })) : []
  for (const [name, value] of Object.entries(changes)) {
    const at = list.findIndex((x) => x.name === name)
    if (value == null) { if (at >= 0) list.splice(at, 1); continue }
    if (at >= 0) { list[at].xml = value; continue }
    const rank = order.indexOf(name)
    let i = list.findIndex((x) => { const r = order.indexOf(x.name); return r < 0 || r > rank })
    if (i < 0) i = list.length
    list.splice(i, 0, { name, xml: value })
  }
  const open = node ? openTag(node) : `<${tag}>`
  if (!list.length && !/\s/.test(open)) return ''
  return `${open}${list.map((x) => x.xml).join('')}</${tag}>`
}

// Pieces of a text replaced: [{ from, to, text }], in any order.
export function splice (src, edits, from = 0, to = src.length) {
  let out = ''
  let at = from
  for (const e of edits.map((e, i) => ({ ...e, i })).sort((a, b) => a.from - b.from || a.to - b.to || a.i - b.i)) {
    if (e.from < at) throw new Error($t('Two changes to the same place.'))
    out += src.slice(at, e.from) + e.text
    at = e.to
  }
  return out + src.slice(at, to)
}
