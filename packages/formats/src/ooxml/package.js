// An Office file (.docx, .xlsx, .pptx) as what it is inside: a zip of parts
// that point at each other. Parts nobody changes go back as they were.

import JSZip from 'jszip'
import { esc, unesc } from './xml.js'

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
export const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PKG = 'http://schemas.openxmlformats.org/package/2006'
const MAX_UNPACKED = 1024 * 1024 * 1024
const RELS = /<((?:\w+:)?)Relationship\b([^>]*?)\/?>/g


// (The strict kind of these files says the same things under other names.)
const STRICT = 'http://purl.oclc.org/ooxml/'
const strictly = (xml) => xml.replace(/http:\/\/schemas\.openxmlformats\.org\/(drawingml|officeDocument|wordprocessingml|spreadsheetml|presentationml)\/2006\/(?!metadata)/g, `${STRICT}$1/`)

export const attrIn = (attrs, name) => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs)
  return m ? unesc(m[1] ?? m[2]) : null
}
const relsPath = (part) => { const dir = part.split('/').slice(0, -1).join('/'); return `${dir ? `${dir}/` : ''}_rels/${part.split('/').pop()}.rels` }

export function resolvePart (from, target) {
  if (target.startsWith('/')) return target.slice(1)
  const parts = from.split('/').slice(0, -1)
  for (const p of target.split('/')) { if (p === '..') parts.pop(); else if (p !== '.') parts.push(p) }
  return parts.join('/')
}

export class Package {
  // what: 'Word document', for when it isn't one.
  static async open (bytes, what = 'Office file') {
    const p = new this()
    try { p.zip = await JSZip.loadAsync(bytes) } catch {
      // (A file with a password is kept as an old-style file, encrypted.)
      if (Buffer.from(bytes.subarray(0, 4)).toString('hex') === 'd0cf11e0') throw new Error('This file has a password, so it can’t be opened here. Save it without one first.')
      throw new Error(`This isn’t a ${what}, or it’s damaged.`)
    }
    let size = 0
    for (const f of Object.values(p.zip.files)) size += f._data?.uncompressedSize || 0
    if (size > MAX_UNPACKED) throw new Error('This file is too big to open here.')
    p.changed = new Set()
    p.strict = (await p.text('_rels/.rels') || '').includes(STRICT)
    p.main = [...(await p.rels('')).values()].find((r) => r.type === 'officeDocument')?.target
    if (!p.main || !p.has(p.main)) throw new Error(`This isn’t a ${what}, or it’s damaged.`)
    return p
  }

  // A new one: parts is { path: xml }, types { path: content type }.
  static async make (main, type) {
    const p = new this()
    p.zip = new JSZip()
    p.changed = new Set()
    p.main = main
    p.set('[Content_Types].xml', `${HEAD}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>`)
    await p.relate('', 'officeDocument', main)
    await p.declare(main, type)
    return p
  }

  has (path) { return Boolean(this.zip.file(path)) }
  async text (path) { const f = this.zip.file(path); return f ? (await f.async('string')).replace(/^\uFEFF/, '') : null }
  async bytes (path) { const f = this.zip.file(path); return f ? f.async('nodebuffer') : null }
  set (path, data) { this.changed.add(path); this.zip.file(path, this.strict && typeof data === 'string' ? strictly(data) : data, { createFolders: false }) }
  setXml (path, xml) { this.set(path, xml.startsWith('<?xml') ? xml : HEAD + xml) }
  remove (path) { this.changed.add(path); this.zip.remove(path) }

  // A part's links to others: id -> { type, target, external }.
  async rels (part) {
    const xml = await this.text(relsPath(part))
    const out = new Map()
    for (const m of (xml || '').matchAll(RELS)) {
      const external = attrIn(m[2], 'TargetMode') === 'External'
      const target = attrIn(m[2], 'Target') || ''
      out.set(attrIn(m[2], 'Id'), { type: (attrIn(m[2], 'Type') || '').split('/').pop(), target: external ? target : resolvePart(part, target), external })
    }
    return out
  }

  async relate (part, type, target, { external = false } = {}) {
    const at = relsPath(part)
    const xml = await this.text(at) || `${HEAD}<Relationships xmlns="${PKG}/relationships"></Relationships>`
    let n = 1
    while (xml.includes(`"rId${n}"`)) n++
    const tag = (ns) => `<${ns}Relationship Id="rId${n}" Type="${type.includes('://') ? type : `${REL}/${type}`}" Target="${esc(target)}"${external ? ' TargetMode="External"' : ''}/>`
    this.set(at, /<\/(?:\w+:)?Relationships>/.test(xml) ? xml.replace(/<\/((?:\w+:)?)Relationships>/, (end, ns) => tag(ns) + end) : xml.replace(/<((?:\w+:)?)Relationships\b([^>]*)\/>/, (_all, ns, attrs) => `<${ns}Relationships${attrs}>${tag(ns)}</${ns}Relationships>`))
    return `rId${n}`
  }

  async unrelate (part, id) {
    const at = relsPath(part)
    const xml = await this.text(at)
    if (xml) this.set(at, xml.replace(RELS, (t, _ns, attrs) => (attrIn(attrs, 'Id') === id ? '' : t)))
  }

  async declare (path, type) {
    const at = '[Content_Types].xml'
    const xml = await this.text(at)
    if (!xml.includes(`"/${path}"`)) this.set(at, xml.replace(/<\/((?:\w+:)?)Types>/, (end, ns) => `<${ns}Override PartName="/${path}" ContentType="${type}"/>${end}`))
  }

  async undeclare (path) {
    const at = '[Content_Types].xml'
    const xml = await this.text(at)
    this.set(at, xml.replace(/<(?:\w+:)?Override\b([^>]*?)\/>/g, (t, attrs) => (attrIn(attrs, 'PartName') === `/${path}` ? '' : t)))
  }

  // Files with an ending are of a type (pictures).
  async declareEnding (ext, type) {
    const at = '[Content_Types].xml'
    const xml = await this.text(at)
    if (new RegExp(`<(?:\\w+:)?Default\\b[^>]*Extension="${ext}"`, 'i').test(xml)) return
    this.set(at, xml.replace(/<((?:\w+:)?)Types\b[^>]*>/, (open, ns) => `${open}<${ns}Default Extension="${ext}" ContentType="${type}"/>`))
  }

  // A name no part has: free('word/media/image', '.png').
  free (stem, end) { let n = 1; while (this.has(`${stem}${n}${end}`)) n++; return `${stem}${n}${end}` }

  toBuffer () { return this.zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } }) }
}
