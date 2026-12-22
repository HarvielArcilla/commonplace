// An Excel workbook (.xlsx, .xlsm, .xltx) as it is on disk: a zip of XML
// parts. Read here part by part, so a change can be made to the parts it
// touches and everything else (charts, pivot tables, macros, pictures,
// names, print settings, whatever came later) stays byte for byte.

import JSZip from 'jszip'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'

const MAX_UNPACKED = 600 * 1024 * 1024
export const MAX_CELLS = 400000

export const unesc = (s) => String(s).replace(/&(?:lt|gt|quot|apos|amp|#(\d+)|#x([0-9a-f]+));/gi, (m, d, x) => (d ? String.fromCodePoint(Number(d)) : x ? String.fromCodePoint(parseInt(x, 16)) : { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&amp;': '&' }[m.toLowerCase()]))
// (XML has no way to write most control characters; Excel writes _x0007_.)
export const esc = (s) => String(s).replace(/_x([0-9A-Fa-f]{4})_/g, '_x005F_x$1_').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, (c) => `_x${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')  
export const unwrite = (s) => unesc(s).replace(/_x([0-9A-Fa-f]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
export const attrOf = (attrs, name) => { const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs); return m ? unesc(m[1] ?? m[2]) : null }

export const parseXml = (text) => new DOMParser({ onError: () => {} }).parseFromString(text.replace(/^\uFEFF/, ''), 'text/xml')
export const writeXml = (doc) => { const s = new XMLSerializer().serializeToString(doc); return s.startsWith('<?xml') ? s : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${s}` }
export const kids = (n, name) => (n ? Array.from(n.childNodes).filter((c) => c.nodeType === 1 && (!name || c.localName === name)) : [])
export const kid = (n, name) => kids(n, name)[0] || null

const resolve = (from, target) => {
  if (target.startsWith('/')) return target.slice(1)
  const parts = from.split('/').slice(0, -1)
  for (const p of target.split('/')) { if (p === '..') parts.pop(); else if (p !== '.') parts.push(p) }
  return parts.join('/')
}

export class Book {
  static async open (bytes) {
    let zip
    try { zip = await JSZip.loadAsync(bytes) } catch {
      // (A workbook with a password is kept as an old-style file, encrypted.)
      if (Buffer.from(bytes.subarray(0, 4)).toString('hex') === 'd0cf11e0') throw new Error('This workbook has a password, so it can’t be opened here. Open it in Excel and save it without one.')
      throw new Error('This isn’t an Excel workbook, or it’s damaged.')
    }
    let size = 0
    for (const f of Object.values(zip.files)) size += f._data?.uncompressedSize || 0
    if (size > MAX_UNPACKED) throw new Error('This workbook is too big to open here.')
    const b = new Book()
    b.zip = zip
    b.changed = new Set()
    const rootRels = await b.rels('')
    b.main = [...rootRels.values()].find((r) => r.type === 'officeDocument')?.target
    b.workbook = b.main && await b.text(b.main)
    if (!b.workbook) throw new Error('This isn’t an Excel workbook, or it’s damaged.')
    b.workbookRels = await b.rels(b.main)
    b.date1904 = /<(?:\w+:)?workbookPr\b[^>]*\bdate1904\s*=\s*"(?:1|true)"/.test(b.workbook)
    b.sheets = []
    for (const m of b.workbook.matchAll(/<(?:\w+:)?sheet\b([^>]*?)\/?>/g)) {
      const id = attrOf(m[1], '[A-Za-z]+:id')
      const rel = b.workbookRels.get(id)
      b.sheets.push({ name: attrOf(m[1], 'name'), state: attrOf(m[1], 'state') || 'visible', rid: id, path: rel?.target, grid: rel?.type === 'worksheet', tag: m[0] })
    }
    return b
  }

  async text (path) { const f = this.zip.file(path); return f ? f.async('string') : null }
  set (path, text) { this.changed.add(path); this.zip.file(path, text, { createFolders: false }) }
  remove (path) { this.changed.add(path); this.zip.remove(path) }

  // A part's links to others: id -> { type, target }.
  async rels (part) {
    const dir = part.split('/').slice(0, -1).join('/')
    const xml = await this.text(`${dir ? `${dir}/` : ''}_rels/${part.split('/').pop()}.rels`)
    const out = new Map()
    for (const m of (xml || '').matchAll(/<(?:\w+:)?Relationship\b([^>]*?)\/?>/g)) {
      const external = attrOf(m[1], 'TargetMode') === 'External'
      out.set(attrOf(m[1], 'Id'), { type: (attrOf(m[1], 'Type') || '').split('/').pop(), target: external ? attrOf(m[1], 'Target') : resolve(part, attrOf(m[1], 'Target') || ''), external })
    }
    return out
  }

  async relate (part, type, target) {
    const at = `${part.split('/').slice(0, -1).join('/')}/_rels/${part.split('/').pop()}.rels`
    const xml = await this.text(at) || '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>'
    let n = 1
    while (xml.includes(`"rId${n}"`)) n++
    const tag = `<Relationship Id="rId${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${esc(target)}"/>`
    this.set(at, /<\/(?:\w+:)?Relationships>/.test(xml) ? xml.replace(/<\/(?:\w+:)?Relationships>/, (end) => tag + end) : xml.replace(/<Relationships\b([^>]*)\/>/, `<Relationships$1>${tag}</Relationships>`))
    return `rId${n}`
  }

  async unrelate (part, id) {
    const at = `${part.split('/').slice(0, -1).join('/')}/_rels/${part.split('/').pop()}.rels`
    const xml = await this.text(at)
    if (xml) this.set(at, xml.replace(/<(?:\w+:)?Relationship\b[^>]*?\/>/g, (t) => (attrOf(t, 'Id') === id ? '' : t)))
  }

  async declare (path, type) {
    const at = '[Content_Types].xml'
    const xml = await this.text(at)
    if (!xml.includes(`"/${path}"`)) this.set(at, xml.replace(/<\/(?:\w+:)?Types>/, (end) => `<Override PartName="/${path}" ContentType="${type}"/>${end}`))
  }

  async undeclare (path) {
    const at = '[Content_Types].xml'
    const xml = await this.text(at)
    this.set(at, xml.replace(/<(?:\w+:)?Override\b[^>]*?\/>/g, (t) => (attrOf(t, 'PartName') === `/${path}` ? '' : t)))
  }

  part (type) { return [...this.workbookRels.values()].find((r) => r.type === type)?.target || null }

  async strings () {
    if (this._strings) return this._strings
    const xml = await this.text(this.part('sharedStrings') || 'xl/sharedStrings.xml') || ''
    const out = []
    for (const m of xml.matchAll(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)) out.push(textIn(m[1] || ''))
    return (this._strings = out)
  }

  toBuffer () { return this.zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } }) }
}

// The words in a piece of rich text (without how to pronounce them).
export function textIn (xml) {
  let out = ''
  for (const m of xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?t>)/g)) out += unwrite(m[1] || '')
  return out
}

// ---- a sheet's cells ------------------------------------------------------------

export const colNumber = (s) => { let n = 0; for (let i = 0; i < s.length; i++) n = n * 26 + s.charCodeAt(i) - 64; return n - 1 }

// Splits a sheet's XML around its cells: { before, data, after }.
export function splitSheet (xml) {
  const m = /<((?:\w+:)?)sheetData\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?sheetData>)/.exec(xml)
  if (!m) throw new Error('This workbook couldn’t be read. It may be damaged.')
  return { before: xml.slice(0, m.index), data: m[2] || '', after: xml.slice(m.index + m[0].length), ns: m[1] }
}

const ROW = /<(?:\w+:)?row\b((?:[^>"']|"[^"]*"|'[^']*')*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g
const CELL = /<(?:\w+:)?c\b((?:[^>"']|"[^"]*"|'[^']*')*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g

// Every row: { r, attrs, inner, xml }.
export function * rowsOf (data) {
  let next = 0
  for (const m of data.matchAll(ROW)) {
    const given = attrOf(m[1], 'r')
    const r = given ? Number(given) - 1 : next
    next = r + 1
    yield { r, attrs: m[1], inner: m[2] || '', xml: m[0] }
  }
}

// Every cell of a row: { c, attrs, inner, xml }.
export function * cellsOf (inner) {
  let next = 0
  for (const m of inner.matchAll(CELL)) {
    const given = attrOf(m[1], 'r')
    const c = given ? colNumber(given.replace(/\d+/g, '')) : next
    next = c + 1
    yield { c, attrs: m[1], inner: m[2] || '', xml: m[0] }
  }
}

const FORMULA = /<(?:\w+:)?f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?f>)/
const VALUE = /<(?:\w+:)?v\b[^>]*?>([\s\S]*?)<\/(?:\w+:)?v>/

// What a cell holds: { style, type, value, formula: { text, shared, ref, kind } }.
export function readCell (cell, strings) {
  const type = attrOf(cell.attrs, 't') || 'n'
  const f = FORMULA.exec(cell.inner)
  const raw = VALUE.exec(cell.inner)?.[1]
  let value = null
  if (type === 'inlineStr') value = textIn(cell.inner)
  else if (raw != null) {
    const v = unesc(raw)
    if (type === 's') value = strings[Number(v)] ?? ''
    else if (type === 'str') value = unwrite(raw)
    else if (type === 'b') value = v === '1' || v === 'true'
    else if (type === 'e') value = { error: v }
    else if (type === 'd') value = { date: v }
    else value = v === '' ? null : Number(v)
  }
  return {
    style: Number(attrOf(cell.attrs, 's')) || 0,
    type,
    value,
    formula: f ? { text: f[2] == null ? null : unesc(f[2]), kind: attrOf(f[1], 't'), shared: attrOf(f[1], 'si'), ref: attrOf(f[1], 'ref') } : null
  }
}
