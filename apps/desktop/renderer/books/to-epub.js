// Kindle books (.mobi, .azw3; without DRM) and FictionBook (.fb2), made into
// an ePub as they open, so commonBooks reads them like any other: one
// reader, the same highlights and notes. foliate-js (MIT) reads them; this
// writes what it read as an ePub's chapters, pictures and contents. The
// same file always makes the same ePub, so highlights stay where they were.

import { $t } from '@commonplace/words'
import JSZip from 'jszip'
import { inflate } from 'pako'
import { MOBI } from 'foliate-js/mobi.js'
import { makeFB2 } from 'foliate-js/fb2.js'

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/webp': 'webp', 'text/css': 'css', 'font/ttf': 'ttf', 'font/otf': 'otf', 'application/font-sfnt': 'ttf', 'application/vnd.ms-opentype': 'otf', 'font/woff': 'woff', 'font/woff2': 'woff2' }
const BLOB = /blob:[^"')\s]+/g
const names = (a) => (Array.isArray(a) ? a : [a]).map((x) => (typeof x === 'string' ? x : x?.name)).filter(Boolean)
const text = (x) => (typeof x === 'string' ? x : x && typeof x === 'object' ? Object.values(x)[0] : '') || ''

// bytes: the file, as an ArrayBuffer. -> an ePub, as an ArrayBuffer.
export async function toEpub (bytes, ext) {
  const blob = new Blob([bytes])
  const book = ext === 'fb2' ? await makeFB2(blob) : await new MOBI({ unzlib: (data) => inflate(data) }).open(blob)
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')

  // Pictures, styles and fonts the reader made addresses for: in the ePub.
  const files = new Map() // blob URL -> path in OEBPS
  const manifest = []
  async function bring (url) {
    if (files.has(url)) return files.get(url)
    const res = await fetch(url)
    const type = (res.headers.get('content-type') || '').split(';')[0] || 'application/octet-stream'
    const at = `res/r${files.size + 1}.${EXT[type] || 'bin'}`
    files.set(url, at)
    if (type === 'text/css') {
      let css = await res.text()
      css = await swap(css, async (u) => (await bring(u)).replace(/^res\//, ''))
      zip.file(`OEBPS/${at}`, css)
    } else zip.file(`OEBPS/${at}`, await res.arrayBuffer())
    manifest.push({ id: `r${files.size}`, href: at, type })
    return at
  }
  async function swap (str, to) {
    for (const url of new Set(str.match(BLOB) || [])) str = str.split(url).join(await to(url))
    return str
  }

  const chapters = []
  for (const [i, section] of book.sections.entries()) {
    let html
    try {
      const url = await section.load()
      html = await (await fetch(url)).text()
    } catch { continue }
    html = await swap(html, async (u) => `../${await bring(u)}`)
    // As XHTML: what ePub chapters are.
    let doc = new DOMParser().parseFromString(html, 'application/xhtml+xml')
    if (doc.querySelector('parsererror')) doc = new DOMParser().parseFromString(html, 'text/html')
    for (const s of doc.querySelectorAll('script')) s.remove()
    let body = new XMLSerializer().serializeToString(doc.documentElement)
    if (!/^<html[^>]*xmlns=/.test(body)) body = body.replace(/^<html/, '<html xmlns="http://www.w3.org/1999/xhtml"')
    const href = `text/c${i + 1}.xhtml`
    zip.file(`OEBPS/${href}`, `<?xml version="1.0" encoding="utf-8"?>\n${body}`)
    chapters.push({ index: i, id: `c${i + 1}`, href, linear: section.linear !== 'no' })
  }
  if (!chapters.length) throw new Error($t('This book couldn’t be read. Books from the Kindle store are protected by DRM and can be read only in Kindle.'))

  // Contents: where each entry points, as a chapter of this ePub.
  const where = async (href) => {
    try {
      const r = await book.resolveHref?.(href)
      const index = r?.index ?? (await book.splitTOCHref?.(href))?.[0]
      return chapters.find((c) => c.index === index)?.href || null
    } catch { return null }
  }
  async function items (list = []) {
    const out = []
    for (const t of list) {
      const href = await where(t.href)
      const kids = await items(t.subitems || [])
      if (href || kids.length) out.push({ label: t.label || $t('Untitled'), href: href || kids[0]?.href, kids })
    }
    return out
  }
  let toc = await items(book.toc || [])
  if (!toc.length) toc = chapters.map((c, n) => ({ label: $t('Part {n}', { n: n + 1 }), href: c.href, kids: [] }))
  const navList = (list) => `<ol>${list.map((t) => `<li><a href="${esc(t.href)}">${esc(t.label)}</a>${t.kids.length ? navList(t.kids) : ''}</li>`).join('')}</ol>`
  zip.file('OEBPS/nav.xhtml', `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc">${navList(toc)}</nav></body></html>`)

  const m = book.metadata || {}
  const title = text(m.title) || 'Untitled'
  const authors = names(m.author)
  const lang = (Array.isArray(m.language) ? m.language[0] : m.language) || 'en'
  const id = m.identifier || `commonplace-${title}`
  zip.file('OEBPS/content.opf', `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">${esc(id)}</dc:identifier><dc:title>${esc(title)}</dc:title>${authors.map((a) => `<dc:creator>${esc(a)}</dc:creator>`).join('')}<dc:language>${esc(lang)}</dc:language><meta property="dcterms:modified">2000-01-01T00:00:00Z</meta></metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${chapters.map((c) => `<item id="${c.id}" href="${c.href}" media-type="application/xhtml+xml"/>`).join('')}${manifest.map((r) => `<item id="${r.id}" href="${r.href}" media-type="${esc(r.type)}"/>`).join('')}</manifest>
<spine>${chapters.map((c) => `<itemref idref="${c.id}"${c.linear ? '' : ' linear="no"'}/>`).join('')}</spine>
</package>`)
  for (const s of book.sections) try { s.unload?.() } catch {}
  return zip.generateAsync({ type: 'arraybuffer' })
}
