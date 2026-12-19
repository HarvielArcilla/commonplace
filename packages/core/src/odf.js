// OpenDocument packages (.odt, .ods, .odp): reading and writing the zip and
// its XML, shared by Docs, Sheets and Slides. Files come from anywhere, so
// they're read defensively: limited in size and unpacked bytes, and nothing
// in them is ever run.

import JSZip from 'jszip'
import { DOMParser } from '@xmldom/xmldom'

export const MAX_ODF_BYTES = 200 * 1024 * 1024
const MAX_UNPACKED_BYTES = 400 * 1024 * 1024

export const ODF_TYPES = {
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation'
}

const all = (nodes) => Array.from(nodes || []) // xmldom's node lists aren't iterable
export const kids = (node, name) => (node ? all(node.childNodes).filter((n) => n.nodeType === 1 && (!name || n.nodeName === name)) : [])
export const kid = (node, name) => kids(node, name)[0] || null
export const attr = (node, name) => (node?.getAttribute?.(name) ?? null) || null
export const byTag = (node, name) => all(node?.getElementsByTagName?.(name))

// { xml(name) -> Document|null, bytes(name) -> Buffer|null }, or throws with
// a message for people.
export async function openOdf (bytes, kind) {
  const label = { odt: 'OpenDocument text', ods: 'OpenDocument spreadsheet', odp: 'OpenDocument presentation' }[kind]
  if (bytes.length > MAX_ODF_BYTES) throw new Error('That file is over 200 MB.')
  let zip
  try { zip = await JSZip.loadAsync(bytes) } catch { throw new Error(`That file isn’t an ${label} file.`) }
  let unpacked = 0
  for (const f of Object.values(zip.files)) unpacked += f._data?.uncompressedSize || 0
  if (unpacked > MAX_UNPACKED_BYTES) throw new Error('That file unpacks to more than 400 MB.')
  const mimetype = (await zip.file('mimetype')?.async('string'))?.trim()
  // (Templates, web pages and master documents are -template, -web, -master.)
  if (mimetype && !mimetype.startsWith(ODF_TYPES[kind])) throw new Error(`That file isn’t an ${label} file.`)
  const parse = (text) => new DOMParser({ onError: () => {} }).parseFromString(text, 'text/xml')
  const out = {
    async xml (name) { const t = await zip.file(name)?.async('string'); return t ? parse(t) : null },
    async bytes (name) { const f = zip.file(name.replace(/^\.\//, '')); return f ? f.async('nodebuffer') : null }
  }
  if (!(await zip.file('content.xml'))) throw new Error(`That file isn’t an ${label} file.`)
  return out
}

// A length ("2.5cm", "12pt", "1in") in CSS pixels (96 per inch).
export function lengthToPx (v, fallback = 0) {
  const m = /^(-?[\d.]+)\s*(cm|mm|in|pt|pc|px)?$/.exec(String(v ?? '').trim())
  if (!m) return fallback
  const n = Number(m[1])
  return n * ({ cm: 96 / 2.54, mm: 96 / 25.4, in: 96, pt: 96 / 72, pc: 16, px: 1 }[m[2] || 'px'])
}

export const escapeXml = (s) => String(s ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '') // eslint-disable-line no-control-regex

export const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0" xmlns:of="urn:oasis:names:tc:opendocument:xmlns:of:1.2" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:0.0" xmlns:dc="http://purl.org/dc/elements/1.1/"'

// A package of `kind` from its content.xml and styles.xml, plus any other
// files ({ 'Pictures/1.png': Buffer }).
export async function writeOdf (kind, { content, styles, files = {}, title = '' }) {
  const zip = new JSZip()
  // The mimetype comes first and isn't compressed, so other apps know it.
  zip.file('mimetype', ODF_TYPES[kind], { compression: 'STORE' })
  zip.file('content.xml', content)
  zip.file('styles.xml', styles || `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${NS} office:version="1.3"/>`)
  zip.file('meta.xml', `<?xml version="1.0" encoding="UTF-8"?><office:document-meta ${NS} office:version="1.3"><office:meta><meta:generator>commonplace</meta:generator>${title ? `<dc:title>${escapeXml(title)}</dc:title>` : ''}</office:meta></office:document-meta>`)
  for (const [name, data] of Object.entries(files)) zip.file(name, data)
  const entries = ['content.xml', 'styles.xml', 'meta.xml', ...Object.keys(files)]
  const typeOf = (n) => (n.endsWith('.xml') ? 'text/xml' : n.endsWith('.png') ? 'image/png' : /\.jpe?g$/.test(n) ? 'image/jpeg' : n.endsWith('.gif') ? 'image/gif' : 'application/octet-stream')
  zip.file('META-INF/manifest.xml', `<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3"><manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="${ODF_TYPES[kind]}"/>${entries.map((n) => `<manifest:file-entry manifest:full-path="${escapeXml(n)}" manifest:media-type="${typeOf(n)}"/>`).join('')}</manifest:manifest>`)
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', mimeType: ODF_TYPES[kind] })
}

// The text of a <text:p> or <text:h>: spaces (<text:s>), tabs, line breaks.
export function odfText (node) {
  let out = ''
  for (const n of all(node?.childNodes)) {
    if (n.nodeType === 3) out += n.nodeValue
    else if (n.nodeName === 'text:s') out += ' '.repeat(Number(attr(n, 'text:c')) || 1)
    else if (n.nodeName === 'text:tab') out += '\t'
    else if (n.nodeName === 'text:line-break') out += '\n'
    else if (n.nodeType === 1 && n.nodeName !== 'office:annotation') out += odfText(n)
  }
  return out
}
