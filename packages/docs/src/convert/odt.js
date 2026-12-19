// .odt (OpenDocument text) import and export for commonDocs (runs in the
// background process).
//
// Import gives HTML the editor loads (like .docx import): headings,
// paragraphs and their alignment, bulleted and numbered lists, tables,
// links, pictures, bold, italic, underline, strikethrough and color, plus
// the page setup. Export writes the editor's document (its JSON) the same
// way back, with the page size, orientation, margins and page numbers.

import { openOdf, writeOdf, kids, kid, attr, byTag, lengthToPx, escapeXml, NS } from '@commonplace/core/odf'
import { DEFAULT_PAGE, PAGE_SIZES } from '../page.js'
import { dataUrlToBuffer, imageType, imageSize } from './image-size.js'

const MAX_IMAGE_BYTES = 8 * 1024 * 1024
const MAX_IMAGES_BYTES = 60 * 1024 * 1024
const IMAGE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: null }
const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]))

// ---- import ------------------------------------------------------------------------

export async function importOdt (bytes) {
  const pkg = await openOdf(bytes, 'odt')
  const content = await pkg.xml('content.xml')
  const stylesDoc = await pkg.xml('styles.xml')
  const styles = readStyles(content, stylesDoc)
  const ctx = { pkg, styles, warnings: 0, images: 0 }
  const body = byTag(content, 'office:text')[0]
  const html = body ? await blocksHtml(kids(body), ctx) : ''
  return { html, page: readPage(stylesDoc), warnings: ctx.warnings }
}

// Named styles (styles.xml) and automatic ones (content.xml), with what
// each means once its parents are followed.
function readStyles (content, stylesDoc) {
  const raw = new Map()
  const lists = new Map()
  for (const doc of [stylesDoc, content]) {
    for (const st of byTag(doc, 'style:style')) raw.set(attr(st, 'style:name'), st)
    for (const ls of byTag(doc, 'text:list-style')) {
      const levels = []
      for (const l of kids(ls)) if (l.nodeName.startsWith('text:list-level-style')) levels[(Number(attr(l, 'text:level')) || 1) - 1] = l.nodeName === 'text:list-level-style-number' ? 'ol' : 'ul'
      lists.set(attr(ls, 'style:name'), levels)
    }
  }
  const cache = new Map()
  const resolve = (name, seen = new Set()) => {
    if (!name || seen.has(name)) return {}
    if (cache.has(name)) return cache.get(name)
    seen.add(name)
    const st = raw.get(name)
    if (!st) return {}
    const out = { ...resolve(attr(st, 'style:parent-style-name'), seen) }
    const text = kid(st, 'style:text-properties')
    const para = kid(st, 'style:paragraph-properties')
    if (attr(text, 'fo:font-weight')) out.bold = attr(text, 'fo:font-weight') === 'bold' || Number(attr(text, 'fo:font-weight')) >= 600
    if (attr(text, 'fo:font-style')) out.italic = attr(text, 'fo:font-style') === 'italic'
    if (attr(text, 'style:text-underline-style')) out.underline = attr(text, 'style:text-underline-style') !== 'none'
    if (attr(text, 'style:text-line-through-style')) out.strike = attr(text, 'style:text-line-through-style') !== 'none'
    const color = attr(text, 'fo:color')
    if (/^#[0-9a-f]{6}$/i.test(color || '')) out.color = color.toLowerCase() === '#000000' ? null : color.toLowerCase()
    const align = { start: 'left', left: 'left', center: 'center', end: 'right', right: 'right', justify: 'justify' }[attr(para, 'fo:text-align')]
    if (align) out.align = align
    if (attr(st, 'style:list-style-name')) out.list = attr(st, 'style:list-style-name')
    // Headings by their style: an outline level, or the usual names.
    const display = attr(st, 'style:display-name') || name
    const level = Number(attr(st, 'style:default-outline-level')) || Number(/^Heading(?:_20_| )(\d)$/i.exec(display)?.[1])
    if (level) out.heading = Math.min(6, level)
    if (/^(title)$/i.test(display)) out.heading = 1
    if (/^(subtitle)$/i.test(display)) out.heading = 2
    cache.set(name, out)
    return out
  }
  // Bulleted or numbered, at a depth (0 for the outermost).
  return { of: resolve, listKind: (name, depth) => lists.get(name)?.[depth] || lists.get(name)?.[0] || 'ul' }
}

async function blocksHtml (nodes, ctx) {
  let out = ''
  for (const n of nodes) out += await blockHtml(n, ctx)
  return out
}

async function blockHtml (n, ctx) {
  const st = ctx.styles.of(attr(n, 'text:style-name'))
  const align = st.align && st.align !== 'left' ? ` style="text-align:${st.align}"` : ''
  switch (n.nodeName) {
    case 'text:h': {
      const level = Math.min(6, Math.max(1, Number(attr(n, 'text:outline-level')) || 1))
      return `<h${level}${align}>${await inlineHtml(n, ctx, st)}</h${level}>`
    }
    case 'text:p': {
      // Pictures anchored to a paragraph come out as their own block.
      if (st.heading) return `<h${st.heading}${align}>${await inlineHtml(n, ctx, st)}</h${st.heading}>`
      return `<p${align}>${await inlineHtml(n, ctx, st)}</p>`
    }
    case 'text:list': {
      // A list inside another takes its kind from its own style, else from
      // the outer list's style at its depth.
      const own = attr(n, 'text:style-name')
      const outer = { list: ctx.list, depth: ctx.depth || 0 }
      const depth = ctx.list == null ? 0 : outer.depth + 1
      const kind = ctx.styles.listKind(own || ctx.list, depth)
      ctx.list = own || ctx.list || ''
      ctx.depth = depth
      let items = ''
      for (const item of kids(n)) {
        if (item.nodeName !== 'text:list-item' && item.nodeName !== 'text:list-header') continue
        items += `<li>${await blocksHtml(kids(item), ctx)}</li>`
      }
      ctx.list = outer.list
      ctx.depth = outer.depth
      return `<${kind}>${items}</${kind}>`
    }
    case 'table:table': {
      let rows = ''
      for (const row of byTag(n, 'table:table-row')) {
        let cells = ''
        for (const cell of kids(row)) {
          if (cell.nodeName !== 'table:table-cell') continue
          const span = Number(attr(cell, 'table:number-columns-spanned')) || 1
          const rspan = Number(attr(cell, 'table:number-rows-spanned')) || 1
          cells += `<td${span > 1 ? ` colspan="${span}"` : ''}${rspan > 1 ? ` rowspan="${rspan}"` : ''}>${await blocksHtml(kids(cell), ctx) || '<p></p>'}</td>`
        }
        rows += `<tr>${cells}</tr>`
      }
      return `<table><tbody>${rows}</tbody></table>`
    }
    case 'text:section':
    case 'text:index-body':
      return blocksHtml(kids(n), ctx)
    case 'text:table-of-content':
    case 'text:alphabetical-index':
    case 'text:illustration-index':
      return blocksHtml(kids(kid(n, 'text:index-body')), ctx)
    case 'draw:frame':
      return `<p>${await inlineHtml({ childNodes: [n] }, ctx, {})}</p>`
    case 'text:sequence-decls':
    case 'text:variable-decls':
    case 'office:forms':
    case 'text:soft-page-break':
      return ''
    default:
      if (n.nodeType === 1) ctx.warnings++
      return ''
  }
}

async function inlineHtml (node, ctx, inherited) {
  let out = ''
  for (const n of Array.from(node.childNodes || [])) {
    if (n.nodeType === 3) { out += esc(n.nodeValue); continue }
    if (n.nodeType !== 1) continue
    switch (n.nodeName) {
      case 'text:span': {
        const st = { ...inherited, ...ctx.styles.of(attr(n, 'text:style-name')) }
        out += wrap(await inlineHtml(n, ctx, st), st, inherited)
        break
      }
      case 'text:a': {
        const href = attr(n, 'xlink:href') || ''
        const inner = await inlineHtml(n, ctx, inherited)
        out += /^(https?:|mailto:)/i.test(href) ? `<a href="${esc(href)}">${inner}</a>` : inner
        break
      }
      case 'text:line-break': out += '<br>'; break
      case 'text:tab': out += '\t'; break
      case 'text:s': out += ' '.repeat(Math.min(Number(attr(n, 'text:c')) || 1, 200)); break
      case 'draw:frame': {
        const img = kid(n, 'draw:image')
        const src = img && await imageData(attr(img, 'xlink:href'), ctx)
        if (src) {
          const w = Math.round(lengthToPx(attr(n, 'svg:width')))
          const h = Math.round(lengthToPx(attr(n, 'svg:height')))
          out += `<img src="${src}"${w ? ` width="${w}"` : ''}${h ? ` height="${h}"` : ''} alt="${esc(kid(n, 'svg:title')?.textContent || kid(n, 'svg:desc')?.textContent || '')}">`
        } else if (kid(n, 'draw:text-box')) out += await inlineHtml(kid(n, 'draw:text-box'), ctx, inherited)
        else ctx.warnings++
        break
      }
      case 'text:note':
      case 'office:annotation':
      case 'office:annotation-end':
      case 'text:bookmark':
      case 'text:bookmark-start':
      case 'text:bookmark-end':
      case 'text:soft-page-break':
        break
      case 'text:p':
        out += await inlineHtml(n, ctx, inherited)
        break
      default:
        out += await inlineHtml(n, ctx, inherited) // fields and the like: their text
    }
  }
  return out
}

// A span's own formatting, where it differs from the paragraph's.
function wrap (html, st, outer) {
  if (!html) return html
  let out = html
  if (st.color && st.color !== outer.color) out = `<span style="color:${st.color}">${out}</span>`
  if (st.strike && !outer.strike) out = `<s>${out}</s>`
  if (st.underline && !outer.underline) out = `<u>${out}</u>`
  if (st.italic && !outer.italic) out = `<em>${out}</em>`
  if (st.bold && !outer.bold) out = `<strong>${out}</strong>`
  return out
}

async function imageData (href, ctx) {
  if (!href || /^[a-z]+:/i.test(href)) return null // only pictures inside the file
  const ext = href.split('.').pop().toLowerCase()
  if (!IMAGE_TYPES[ext]) { ctx.warnings++; return null }
  const data = await ctx.pkg.bytes(href)
  if (!data || data.length > MAX_IMAGE_BYTES || ctx.images + data.length > MAX_IMAGES_BYTES) { ctx.warnings++; return null }
  ctx.images += data.length
  return `data:${IMAGE_TYPES[ext]};base64,${data.toString('base64')}`
}

// Page size, orientation and margins of the first page layout.
function readPage (stylesDoc) {
  const props = byTag(stylesDoc, 'style:page-layout-properties')[0]
  if (!props) return { ...DEFAULT_PAGE }
  const inch = (v) => lengthToPx(v) / 96
  const w = inch(attr(props, 'fo:page-width'))
  const h = inch(attr(props, 'fo:page-height'))
  let size = DEFAULT_PAGE.size
  let best = Infinity
  for (const [key, s] of Object.entries(PAGE_SIZES)) {
    const d = Math.abs(s.width - Math.min(w, h)) + Math.abs(s.height - Math.max(w, h))
    if (d < best) { best = d; size = key }
  }
  const margin = (side) => { const v = inch(attr(props, `fo:margin-${side}`)); return v > 0 ? Math.round(v * 100) / 100 : DEFAULT_PAGE.margins[side] }
  return {
    ...DEFAULT_PAGE,
    size: w && h ? size : DEFAULT_PAGE.size,
    orientation: attr(props, 'style:print-orientation') === 'landscape' || w > h ? 'landscape' : 'portrait',
    margins: { top: margin('top'), right: margin('right'), bottom: margin('bottom'), left: margin('left') }
  }
}

// ---- export --------------------------------------------------------------------------------

export async function exportOdt (json, pageSetup = DEFAULT_PAGE, { title = '' } = {}) {
  const ctx = { spans: new Map(), paras: new Map(), pictures: {}, n: 0, contentWidthPx: contentWidth(pageSetup) }
  const body = blocks(json?.content || [], ctx)
  const auto = [
    ...[...ctx.paras].map(([key, name]) => {
      const p = JSON.parse(key)
      const props = [p.align && `fo:text-align="${p.align === 'left' ? 'start' : p.align === 'right' ? 'end' : p.align}"`, p.indent && `fo:margin-left="${p.indent}in"`, p.breakBefore && 'fo:break-before="page"', p.rule && 'fo:border-bottom="0.5pt solid #c9cdd5" fo:padding-bottom="0.05in"', p.quote && 'fo:border-left="1.5pt solid #a9b8da" fo:padding-left="0.12in"'].filter(Boolean).join(' ')
      return `<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="${p.parent || 'Standard'}"><style:paragraph-properties ${props}/>${p.mono ? '<style:text-properties style:font-name="Courier New" fo:font-family="\'Courier New\'" fo:font-size="10pt" fo:background-color="#f3f4f6"/>' : ''}</style:style>`
    }),
    ...[...ctx.spans].map(([key, name]) => {
      const s = JSON.parse(key)
      const props = [s.bold && 'fo:font-weight="bold"', s.italic && 'fo:font-style="italic"', s.underline && 'style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"', s.strike && 'style:text-line-through-style="solid"', s.color && `fo:color="${s.color}"`, s.highlight && `fo:background-color="${s.highlight}"`, s.mono && 'fo:font-family="\'Courier New\'"', s.size && `fo:font-size="${s.size}pt"`].filter(Boolean).join(' ')
      return `<style:style style:name="${name}" style:family="text"><style:text-properties ${props}/></style:style>`
    }),
    '<text:list-style style:name="LB">' + [1, 2, 3, 4, 5].map((l) => `<text:list-level-style-bullet text:level="${l}" text:bullet-char="${'•◦▪•◦'[l - 1]}"><style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" fo:text-indent="-0.25in" fo:margin-left="${0.5 * l}in"/></style:list-level-properties></text:list-level-style-bullet>`).join('') + '</text:list-style>',
    '<text:list-style style:name="LN">' + [1, 2, 3, 4, 5].map((l) => `<text:list-level-style-number text:level="${l}" style:num-suffix="." style:num-format="${'1ai1a'[l - 1]}"><style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" fo:text-indent="-0.25in" fo:margin-left="${0.5 * l}in"/></style:list-level-properties></text:list-level-style-number>`).join('') + '</text:list-style>',
    '<style:style style:name="Tbl" style:family="table"><style:table-properties style:width="100%" table:align="margins"/></style:style>',
    '<style:style style:name="TblCell" style:family="table-cell"><style:table-cell-properties fo:padding="0.04in" fo:border="0.5pt solid #c9cdd5"/></style:style>'
  ].join('')
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS} office:version="1.3"><office:automatic-styles>${auto}</office:automatic-styles><office:body><office:text>${body || '<text:p/>'}</office:text></office:body></office:document-content>`
  return writeOdf('odt', { content, styles: stylesXml(pageSetup, title), files: ctx.pictures, title })
}

function contentWidth (page) {
  const size = PAGE_SIZES[page?.size] || PAGE_SIZES.letter
  const w = page?.orientation === 'landscape' ? size.height : size.width
  return Math.round((w - (page?.margins?.left ?? 1) - (page?.margins?.right ?? 1)) * 96)
}

function stylesXml (page, title) {
  const size = PAGE_SIZES[page?.size] || PAGE_SIZES.letter
  const land = page?.orientation === 'landscape'
  const m = { ...DEFAULT_PAGE.margins, ...(page?.margins || {}) }
  const field = (text) => escapeXml(text).replace(/\{page\}/g, '<text:page-number text:select-page="current"/>').replace(/\{pages\}/g, '<text:page-count/>').replace(/\{title\}/g, escapeXml(title)).replace(/\{date\}/g, '<text:date/>')
  const headings = [1, 2, 3, 4, 5, 6].map((l) => `<style:style style:name="Heading_20_${l}" style:display-name="Heading ${l}" style:family="paragraph" style:parent-style-name="Standard" style:next-style-name="Standard" style:default-outline-level="${l}"><style:paragraph-properties fo:margin-top="${l < 3 ? 0.2 : 0.14}in" fo:margin-bottom="0.08in" fo:keep-with-next="always"/><style:text-properties fo:font-size="${[22, 17, 14, 12, 11, 11][l - 1]}pt" fo:font-weight="bold"/></style:style>`).join('')
  return `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${NS} office:version="1.3"><office:styles><style:default-style style:family="paragraph"><style:text-properties style:font-name="Georgia" fo:font-family="Georgia" fo:font-size="11pt"/></style:default-style><style:style style:name="Standard" style:family="paragraph"><style:paragraph-properties fo:margin-bottom="0.08in" fo:line-height="130%"/></style:style>${headings}</office:styles><office:automatic-styles><style:page-layout style:name="PL"><style:page-layout-properties fo:page-width="${land ? size.height : size.width}in" fo:page-height="${land ? size.width : size.height}in" style:print-orientation="${land ? 'landscape' : 'portrait'}" fo:margin-top="${m.top}in" fo:margin-bottom="${m.bottom}in" fo:margin-left="${m.left}in" fo:margin-right="${m.right}in"/></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="PL">${page?.header ? `<style:header><text:p>${field(page.header)}</text:p></style:header>` : ''}${page?.footer ? `<style:footer><text:p>${field(page.footer)}</text:p></style:footer>` : ''}</style:master-page></office:master-styles></office:document-styles>`
}

const paraStyle = (ctx, props) => {
  const clean = Object.fromEntries(Object.entries(props).filter(([, v]) => v))
  if (!Object.keys(clean).length) return null
  const key = JSON.stringify(clean)
  if (!ctx.paras.has(key)) ctx.paras.set(key, `P${ctx.paras.size + 1}`)
  return ctx.paras.get(key)
}

function blocks (nodes, ctx, para = {}) {
  return nodes.map((n) => block(n, ctx, para)).join('')
}

function block (node, ctx, para) {
  const align = node.attrs?.textAlign && node.attrs.textAlign !== 'left' ? node.attrs.textAlign : null
  const indent = (para.indent || 0) + (node.attrs?.indent || 0) * 0.5
  switch (node.type) {
    case 'paragraph': {
      const st = paraStyle(ctx, { align, indent, quote: para.quote })
      return `<text:p${st ? ` text:style-name="${st}"` : ''}>${inlines(node.content, ctx)}</text:p>`
    }
    case 'heading': {
      const level = Math.min(6, Math.max(1, node.attrs?.level || 1))
      const st = paraStyle(ctx, { parent: `Heading_20_${level}`, align, indent }) || `Heading_20_${level}`
      return `<text:h text:style-name="${st}" text:outline-level="${level}">${inlines(node.content, ctx)}</text:h>`
    }
    case 'bulletList':
    case 'orderedList':
      return list(node, ctx, para)
    case 'blockquote':
      return blocks(node.content || [], ctx, { ...para, quote: true, indent: (para.indent || 0) + 0.3 })
    case 'codeBlock': {
      const st = paraStyle(ctx, { mono: true, indent })
      const text = (node.content || []).map((t) => t.text || '').join('')
      return text.split('\n').map((line) => `<text:p text:style-name="${st}">${spaces(line)}</text:p>`).join('')
    }
    case 'horizontalRule':
      return `<text:p text:style-name="${paraStyle(ctx, { rule: true })}"/>`
    case 'pageBreak':
      return `<text:p text:style-name="${paraStyle(ctx, { breakBefore: true })}"/>`
    case 'blockMath':
      return `<text:p text:style-name="${paraStyle(ctx, { align: 'center' })}">${escapeXml(node.attrs?.latex || '')}</text:p>`
    case 'image': {
      const frame = imageFrame(node.attrs, ctx)
      return frame ? `<text:p text:style-name="${paraStyle(ctx, { align: 'center' })}">${frame}</text:p>` : ''
    }
    case 'table':
      return table(node, ctx)
    case 'tableOfContents':
      return '' // (the headings carry it; apps rebuild contents themselves)
    default:
      return node.content ? blocks(node.content, ctx, para) : ''
  }
}

function list (node, ctx, para) {
  const style = node.type === 'orderedList' ? 'LN' : 'LB'
  // (A list inside a list item keeps its own style: a numbered list in a
  // bulleted one stays numbered.)
  const items = (node.content || []).map((item) => `<text:list-item>${(item.content || []).map((child) => block(child, ctx, {})).join('')}</text:list-item>`).join('')
  return `<text:list text:style-name="${style}">${items}</text:list>`
}

function table (node, ctx) {
  const rows = node.content || []
  const cols = Math.max(1, ...rows.map((r) => (r.content || []).reduce((n, c) => n + (c.attrs?.colspan || 1), 0)))
  ctx.n++
  return `<table:table table:name="Table${ctx.n}" table:style-name="Tbl"><table:table-column table:number-columns-repeated="${cols}"/>${rows.map((row) => `<table:table-row>${(row.content || []).map((cell) => {
    const span = cell.attrs?.colspan > 1 ? ` table:number-columns-spanned="${cell.attrs.colspan}"` : ''
    const rspan = cell.attrs?.rowspan > 1 ? ` table:number-rows-spanned="${cell.attrs.rowspan}"` : ''
    const inner = blocks(cell.content || [], ctx)
    const content = cell.type === 'tableHeader' ? inner.replace(/<text:p([^>]*)>/g, (m, a) => `<text:p${a}><text:span text:style-name="${spanStyle(ctx, { bold: true })}">`).replace(/<\/text:p>/g, '</text:span></text:p>') : inner
    return `<table:table-cell table:style-name="TblCell" office:value-type="string"${span}${rspan}>${content || '<text:p/>'}</table:table-cell>${'<table:covered-table-cell/>'.repeat((cell.attrs?.colspan || 1) - 1)}`
  }).join('')}</table:table-row>`).join('')}</table:table>`
}

function imageFrame (attrs, ctx) {
  const parsed = dataUrlToBuffer(attrs?.src)
  if (!parsed) return null
  const type = imageType(parsed.data)
  if (!type) return null
  const natural = imageSize(parsed.data) || { width: 400, height: 300 }
  let w = attrs.width || natural.width
  let h = attrs.height || Math.round(w * natural.height / natural.width)
  if (w > ctx.contentWidthPx) { h = Math.round(h * ctx.contentWidthPx / w); w = ctx.contentWidthPx }
  const name = `Pictures/${Object.keys(ctx.pictures).length + 1}.${type === 'jpg' ? 'jpg' : type}`
  ctx.pictures[name] = parsed.data
  return `<draw:frame text:anchor-type="as-char" svg:width="${(w / 96).toFixed(3)}in" svg:height="${(h / 96).toFixed(3)}in"><draw:image xlink:href="${name}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>${attrs.alt ? `<svg:title>${escapeXml(attrs.alt)}</svg:title>` : ''}</draw:frame>`
}

const spaces = (text) => escapeXml(text).replace(/\t/g, '<text:tab/>').replace(/ {2,}/g, (m) => ` <text:s text:c="${m.length - 1}"/>`).replace(/^ /, '<text:s/>')

function spanStyle (ctx, s) {
  const clean = Object.fromEntries(Object.entries(s).filter(([, v]) => v))
  const key = JSON.stringify(clean)
  if (!ctx.spans.has(key)) ctx.spans.set(key, `T${ctx.spans.size + 1}`)
  return ctx.spans.get(key)
}

const hexColor = (c) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(c || '').trim()) || /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(String(c || '').trim())
  if (!m) return null
  return `#${m.length === 4 ? m.slice(1).map((x) => x + x).join('') : m[1]}`.toLowerCase()
}

function inlines (nodes = [], ctx) {
  let out = ''
  for (const node of nodes) {
    if (node.type === 'hardBreak') { out += '<text:line-break/>'; continue }
    if (node.type === 'image') { out += imageFrame(node.attrs, ctx) || ''; continue }
    if (node.type === 'inlineMath') { out += escapeXml(node.attrs?.latex || ''); continue }
    if (node.type === 'chip') { out += escapeXml(node.attrs?.label || ''); continue }
    if (node.type === 'footnote') { ctx.n++; out += `<text:note text:id="n${ctx.n}" text:note-class="footnote"><text:note-citation>${ctx.n}</text:note-citation><text:note-body><text:p>${escapeXml(node.attrs?.text || '')}</text:p></text:note-body></text:note>`; continue }
    if (node.type !== 'text') continue
    const s = {}
    let href = null
    for (const m of node.marks || []) {
      if (m.type === 'bold') s.bold = true
      else if (m.type === 'italic') s.italic = true
      else if (m.type === 'underline') s.underline = true
      else if (m.type === 'strike') s.strike = true
      else if (m.type === 'code') s.mono = true
      else if (m.type === 'textStyle') {
        s.color = hexColor(m.attrs?.color)
        const px = /^([\d.]+)px$/.exec(m.attrs?.fontSize || '')
        if (px) s.size = Math.round(Number(px[1]) * 0.75 * 10) / 10
      } else if (m.type === 'highlight') s.highlight = hexColor(m.attrs?.color) || '#fff3a3'
      else if (m.type === 'link' && /^(https?:|mailto:)/i.test(m.attrs?.href || '')) href = m.attrs.href
    }
    let run = spaces(node.text || '')
    if (Object.values(s).some(Boolean)) run = `<text:span text:style-name="${spanStyle(ctx, s)}">${run}</text:span>`
    if (href) run = `<text:a xlink:type="simple" xlink:href="${escapeXml(href)}">${run}</text:a>`
    out += run
  }
  return out
}
