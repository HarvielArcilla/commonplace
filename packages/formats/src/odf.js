// An OpenDocument file (.odt, .ods, .odp) as what it is inside, to read and
// to write back with only some of its parts changed.

import { $t } from '@commonplace/words'
import JSZip from 'jszip'
import { openZip } from './zip.js'
import { esc, parseXml, attr, kid, kids, find, findAll, textOf, withAttrs, withProps, openTag, xmlOf } from './ooxml/xml.js'

export const ODF_TYPES = {
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation'
}
const NAMES = { odt: $t('OpenDocument text'), ods: $t('OpenDocument spreadsheet'), odp: $t('OpenDocument presentation') }
const MAX_UNPACKED = 1024 * 1024 * 1024
const PICTURES = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif', webp: 'webp', bmp: 'bmp', svg: 'svg+xml' }

export class Odf {
  static async open (bytes, kind) {
    const o = new Odf()
    o.kind = kind
    const not = $t('This isn’t an {kind} file, or it’s damaged.', { kind: NAMES[kind] })
    try { o.zip = await openZip(bytes, { max: MAX_UNPACKED }) } catch (err) { throw err.said ? err : new Error(not) }
    const type = (await o.text('mimetype'))?.trim()
    // (Templates, web pages and master documents are -template, -web, -master.)
    if (type && !type.startsWith(ODF_TYPES[kind])) throw new Error(not)
    if (/encryption-data/.test(await o.text('META-INF/manifest.xml') || '')) throw new Error($t('This file is password-protected, so it can’t be opened here. Save it without a password first.'))
    o.type = type || ODF_TYPES[kind]
    o.changed = new Set()
    o.content = await o.text('content.xml')
    if (!o.content) throw new Error(not)
    o.root = parseXml(o.content)
    o.styles = await o.text('styles.xml') || ''
    o.stylesRoot = o.styles ? parseXml(o.styles) : null
    o.body = kid(o.root, 'office:body')
    if (!o.body) throw new Error(not)
    return o
  }

  async text (path) { const f = this.zip.file(path); return f ? (await f.async('string')).replace(/^\uFEFF/, '') : null }
  async bytes (path) { const f = this.zip.file(path.replace(/^\.\//, '')); return f ? f.async('nodebuffer') : null }
  has (path) { return Boolean(this.zip.file(path)) }
  set (path, data) {
    this.changed.add(path)
    // (Written as UTF-8, whatever it was.)
    this.zip.file(path, typeof data === 'string' ? data.replace(/^(<\?xml[^>]*encoding=)(["'])[^"']*\2/, '$1$2UTF-8$2') : data, { createFolders: false })
  }

  async picture (href, max = 10 * 1024 * 1024) {
    const type = PICTURES[String(href || '').split('.').pop().toLowerCase()]
    const data = type && !/^\w+:/.test(href) ? await this.bytes(href) : null
    return data && data.length <= max ? `data:image/${type};base64,${data.toString('base64')}` : null
  }

  // Puts a picture (a data URL) in the file; its path there.
  async addPicture (src) {
    const m = /^data:image\/([\w+.-]+);base64,(.+)$/s.exec(src || '')
    const ext = m && { png: 'png', jpeg: 'jpg', jpg: 'jpg', gif: 'gif', webp: 'webp', bmp: 'bmp', 'svg+xml': 'svg' }[m[1]]
    if (!ext) return null
    this.pictures ||= new Map()
    if (this.pictures.has(src)) return this.pictures.get(src)
    let n = 1
    while (this.has(`Pictures/cp${n}.${ext}`)) n++
    const path = `Pictures/cp${n}.${ext}`
    this.set(path, Buffer.from(m[2], 'base64'))
    await this.list([[path, `image/${m[1]}`]])
    this.pictures.set(src, path)
    return path
  }

  // Puts something of its own (an equation, a chart) in the file.
  async addObject (name, type, content) {
    this.set(`${name}/content.xml`, content)
    await this.list([[`${name}/`, type], [`${name}/content.xml`, 'text/xml']])
  }

  // The file's list of what's in it, with these too.
  async list (entries) {
    const list = await this.text('META-INF/manifest.xml')
    if (list) this.set('META-INF/manifest.xml', list.replace(/<\/((?:\w+:)?)manifest>\s*$/, (end, ns) => entries.map(([path, type]) => `<${ns}file-entry ${ns}full-path="${path}" ${ns}media-type="${type}"/>`).join('') + end))
  }

  async toBuffer () {
    // (Every kind of name used has to be said at the top.)
    for (const path of ['content.xml', 'styles.xml']) {
      if (!this.changed.has(path)) continue
      const xml = await this.text(path)
      const top = /<office:document-[\w-]+\b[^>]*>/.exec(xml)
      if (!top) continue
      const used = new Set([...xml.matchAll(/[<\s]([a-z]+):[\w-]+(?=[\s=/>])/g)].map((m) => m[1]))
      const missing = [...ODF_NS.matchAll(/xmlns:(\w+)="[^"]*"/g)].filter(([, p]) => used.has(p) && !xml.includes(`xmlns:${p}=`)).map((m) => m[0])
      if (missing.length) this.zip.file(path, xml.slice(0, top.index) + top[0].replace(/>$/, ` ${missing.join(' ')}>`) + xml.slice(top.index + top[0].length), { createFolders: false })
    }
    // (The type comes first and as it is, so other apps know the file by it.)
    this.zip.file('mimetype', this.type, { compression: 'STORE', createFolders: false })
    return this.zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } })
  }
}

// ---- styles ---------------------------------------------------------------------------

// Styles by name, each with what it's built on, and new ones made as they're
// needed: a copy of the one something had, with a difference.
export class OdfStyles {
  constructor (odf, prefix = 'cp') {
    this.odf = odf
    this.prefix = prefix
    this.auto = kid(odf.root, 'office:automatic-styles')
    this.by = new Map() // `family:name` -> node
    this.data = new Map() // number styles by name
    this.lists = new Map()
    this.defaults = new Map()
    for (const holder of [kid(odf.stylesRoot, 'office:styles'), kid(odf.stylesRoot, 'office:automatic-styles'), this.auto]) {
      for (const n of kids(holder)) {
        const name = attr(n, 'style:name')
        if (n.name === 'style:style') { n.common = holder.name === 'office:styles'; this.by.set(`${attr(n, 'style:family')}:${name}`, n) } else if (n.name === 'style:default-style') this.defaults.set(attr(n, 'style:family'), n)
        else if (n.name.startsWith('number:')) this.data.set(name, n)
        else if (n.name === 'text:list-style') this.lists.set(name, n)
      }
    }
    this.made = new Map() // what it's for -> { name, xml }
    this.cache = new Map()
  }

  get (family, name) { return this.by.get(`${family}:${name}`) || null }

  // A style and all it's built on, nearest last.
  chain (family, name) {
    const out = []
    for (let n = this.get(family, name); n && !out.includes(n) && out.length < 30; n = this.get(family, attr(n, 'style:parent-style-name'))) out.unshift(n)
    return this.defaults.has(family) ? [this.defaults.get(family), ...out] : out
  }

  // One property as it ends up: value('table-cell', 'ce1',
  // 'style:text-properties', 'fo:color').
  value (family, name, group, prop) {
    let v = null
    for (const n of this.chain(family, name)) v = attr(kid(n, group), prop) ?? v
    return v
  }

  // The name of a style like `name` but for `patch`: { 'style:text-
  // properties': { 'fo:color': '#f00' (null takes it away) } }, and attrs on
  // the style itself. The same one for the same ask.
  like (family, name, patch, attrs = {}) {
    const key = `${family}\u0000${name}\u0000${JSON.stringify(patch)}\u0000${JSON.stringify(attrs)}`
    if (this.made.has(key)) return this.made.get(key).name
    const from = this.get(family, name) || this.madeNode(family, name)
    let n = this.count || 1
    while (this.by.has(`${family}:${this.prefix}${n}`)) n++
    this.count = n + 1
    const made = `${this.prefix}${n}`
    // (Built on a style with a name of its own; a copy of one without.)
    const own = from && !from.common ? from : null
    let xml = own ? xmlOf(own) : '<style:style></style:style>'
    if (own?.empty) xml = `${openTag(own)}</style:style>`
    const node = parseXml(xml)
    const open = withAttrs(openTag(node), { 'style:name': made, 'style:family': family, 'style:display-name': null, ...(own ? {} : { 'style:parent-style-name': name || null }), ...attrs })
    const sets = {}
    for (const [group, props] of Object.entries(patch)) {
      const have = kid(node, group)
      const tag = withAttrs(have ? openTag(have) : `<${group}>`, props)
      const inside = have ? node.src.slice(have.from, have.to) : ''
      sets[group] = /\s/.test(tag) || inside ? `${tag}${inside}</${group}>` : null
    }
    const full = withProps(`${open}${node.src.slice(node.from, node.to)}</style:style>`, 'style:style', ORDER, sets)
    this.made.set(key, { name: made, xml: full })
    this.by.set(`${family}:${made}`, parseXml(full))
    return made
  }

  madeNode (family, name) { return this.by.get(`${family}:${name}`) || null }

  add (xml) { this.extra = (this.extra || '') + xml }

  // What to add to the document's own styles: { from, to, text }, or null.
  edit () {
    const text = [...this.made.values()].map((x) => x.xml).join('') + (this.extra || '')
    if (!text) return null
    if (this.auto) return this.auto.empty ? { from: this.auto.start, to: this.auto.end, text: `${openTag(this.auto)}${text}</office:automatic-styles>` } : { from: this.auto.to, to: this.auto.to, text }
    const body = this.odf.body
    return { from: body.start, to: body.start, text: `<office:automatic-styles>${text}</office:automatic-styles>` }
  }
}
const ORDER = 'style:table-properties style:table-column-properties style:table-row-properties style:table-cell-properties style:section-properties style:graphic-properties loext:graphic-properties style:drawing-page-properties style:chart-properties style:paragraph-properties style:text-properties style:ruby-properties style:map'.split(' ')

// An edit (for splice): what's inside a tag, replaced.
export const within = (node, text) => (node.empty ? { from: node.start, to: node.end, text: `${openTag(node)}${text}</${node.name}>` } : { from: node.from, to: node.to, text })

// ---- small things ----------------------------------------------------------------------

// A length ("2.5cm", "12pt", "1in") in CSS pixels (96 per inch), or null.
export function toPx (v) {
  const m = /^(-?[\d.]+)\s*(cm|mm|in|pt|pc|px)$/.exec(String(v ?? '').trim())
  return m ? Number(m[1]) * { cm: 96 / 2.54, mm: 96 / 25.4, in: 96, pt: 96 / 72, pc: 16, px: 1 }[m[2]] : null
}
// Pixels in the unit another length has, or inches.
export function fromPx (px, like = 'in') {
  const unit = /(cm|mm|in|pt|pc)$/.exec(String(like || ''))?.[1] || 'in'
  return `${Math.round(px / { cm: 96 / 2.54, mm: 96 / 25.4, in: 96, pt: 96 / 72, pc: 16 }[unit] * 10000) / 10000}${unit}`
}

// Words as ODF writes them: runs of spaces, tabs and new lines are tags.
export function writeText (text, { start = true, end = true } = {}) {
  let out = ''
  let spaces = 0
  let first = start
  const flush = (last) => {
    if (!spaces) return
    if (first || last) out += `<text:s${spaces > 1 ? ` text:c="${spaces}"` : ''}/>`
    else out += ' ' + (spaces > 1 ? `<text:s${spaces > 2 ? ` text:c="${spaces - 1}"` : ''}/>` : '')
    spaces = 0
  }
  for (const ch of String(text)) {
    if (ch === ' ') { spaces++; continue }
    flush(false)
    out += ch === '\t' ? '<text:tab/>' : ch === '\n' ? '<text:line-break/>' : esc(ch)
    first = ch === '\t' || ch === '\n'
  }
  flush(end)
  return out
}

// How many spaces a <text:s> stands for (no more than anyone means).
export const spacesIn = (n) => ' '.repeat(Math.max(1, Math.min(1000, Math.floor(Number(attr(n, 'text:c'))) || 1)))

// The words in a paragraph: white space run together as ODF says, and its
// tags for spaces, tabs and new lines.
export function readText (node) {
  let out = ''
  const walk = (n) => {
    for (const k of n.kids) {
      if (k.name === '#text') { const t = k.text.replace(/[ \t\r\n]+/g, ' '); out += /(^|[ \t\n])$/.test(out) ? t.replace(/^ /, '') : t } else if (k.name === 'text:s') out += spacesIn(k)
      else if (k.name === 'text:tab') out += '\t'
      else if (k.name === 'text:line-break') out += '\n'
      else if (!['office:annotation', 'office:annotation-end', 'text:note'].includes(k.name) && !k.name.startsWith('draw:')) walk(k)
    }
  }
  walk(node)
  return out
}

// A new, empty file: { 'content.xml', 'styles.xml' } inside the root tags.
export const ODF_NS = 'xmlns:anim="urn:oasis:names:tc:opendocument:xmlns:animation:1.0" xmlns:loext="urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0" xmlns:chart="urn:oasis:names:tc:opendocument:xmlns:chart:1.0" xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0" xmlns:of="urn:oasis:names:tc:opendocument:xmlns:of:1.2" xmlns:number="urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:smil="urn:oasis:names:tc:opendocument:xmlns:smil-compatible:1.0" xmlns:math="http://www.w3.org/1998/Math/MathML"'
export async function blankOdf (kind, { content, styles = '', title = '' }) {
  const zip = new JSZip()
  const head = '<?xml version="1.0" encoding="UTF-8"?>\n'
  zip.file('mimetype', ODF_TYPES[kind], { compression: 'STORE' })
  zip.file('content.xml', `${head}<office:document-content ${ODF_NS} office:version="1.3">${content}</office:document-content>`)
  zip.file('styles.xml', `${head}<office:document-styles ${ODF_NS} office:version="1.3">${styles}</office:document-styles>`)
  zip.file('meta.xml', `${head}<office:document-meta ${ODF_NS} office:version="1.3"><office:meta><meta:generator>commonplace</meta:generator>${title ? `<dc:title>${esc(title)}</dc:title>` : ''}</office:meta></office:document-meta>`)
  zip.file('META-INF/manifest.xml', `${head}<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3"><manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="${ODF_TYPES[kind]}"/>${['content.xml', 'styles.xml', 'meta.xml'].map((n) => `<manifest:file-entry manifest:full-path="${n}" manifest:media-type="text/xml"/>`).join('')}</manifest:manifest>`, { createFolders: false })
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

export { esc, parseXml, attr, kid, kids, find, findAll, textOf, withAttrs, withProps, openTag, xmlOf }
export { splice, innerOf, unesc } from './ooxml/xml.js'
export { align, matchUp, rising } from './ooxml/match.js'
