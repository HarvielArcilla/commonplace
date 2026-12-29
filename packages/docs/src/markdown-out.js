// A document as Markdown, read straight from its Y.XmlFragment (no editor
// needed): for the readable copy an Open folder keeps on disk. Headings,
// paragraphs, lists (with tasks), quotes, code, tables, rules, links,
// bold, italic, strikethrough, inline code, math, [[page links]] and
// ^[footnotes]. Edits to it come back through markdown-in.js. Changes only
// suggested so far aren't in it.

import * as Y from 'yjs'
import { imageMarkdown } from './kept.js'
import { suggestedIn } from './settle.js'

export function toMarkdown (fragment) {
  return markdownBlocks(fragment).map((b) => b.md).join('\n\n') + '\n'
}

// The top-level blocks that have Markdown, each with its place in the
// fragment: what an edited copy is compared with (markdown-in.js).
export function markdownBlocks (fragment) {
  const out = []
  fragment.toArray().forEach((n, index) => {
    const md = block(n, '')
    if (md === null) return
    const clean = md.replace(/\n{3,}/g, '\n\n').replace(/^\n+|\s+$/g, '')
    if (clean) out.push({ index, md: clean })
  })
  return out
}

function blocks (nodes, indent) {
  return nodes.map((n) => block(n, indent)).filter((s) => s !== null).join('\n\n')
}

function block (n, indent) {
  if (!(n instanceof Y.XmlElement)) return null
  const a = n.getAttributes()
  if (onlySuggested(n)) return null
  switch (n.nodeName) {
    case 'paragraph': return indent + inline(n)
    case 'heading': return `${indent}${'#'.repeat(Math.max(1, Math.min(6, Math.round(Number(a.level)) || 1)))} ${inline(n)}`
    case 'blockquote': return blocks(n.toArray(), '').split('\n').map((l) => `${indent}> ${l}`.trimEnd()).join('\n')
    case 'codeBlock': return `${indent}\`\`\`${a.language || ''}\n${text(n)}\n${indent}\`\`\``
    case 'horizontalRule': return `${indent}---`
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return n.toArray().filter((item) => !onlySuggested(item)).map((item, i) => {
        const mark = n.nodeName === 'orderedList' ? `${(Number(a.start) || 1) + i}.` : '-'
        const task = item.nodeName === 'taskItem' ? (item.getAttribute('checked') ? '[x] ' : '[ ] ') : ''
        const [first, ...rest] = item.toArray()
        const head = first ? block(first, '') ?? '' : ''
        const pad = ' '.repeat(mark.length + 1)
        const more = rest.map((c) => block(c, indent + pad)).filter((s) => s !== null)
        return [`${indent}${mark} ${task}${head}`, ...more].join('\n')
      }).join('\n')
    case 'table': {
      const rows = n.toArray().map((r) => r.toArray().map((c) => c.toArray().map((p) => inline(p)).join(' ').replace(/\|/g, '\\|')))
      if (!rows.length) return null
      const width = Math.max(...rows.map((r) => r.length))
      const line = (r) => `${indent}| ${Array.from({ length: width }, (_, i) => r[i] || '').join(' | ')} |`
      return [line(rows[0]), `${indent}|${' --- |'.repeat(width)}`, ...rows.slice(1).map(line)].join('\n')
    }
    case 'image': return `${indent}![${a.alt || ''}](${String(a.src || '').startsWith('data:') ? 'image' : a.src || ''})`
    case 'blockMath': return `${indent}$$\n${a.latex || ''}\n$$`
    case 'pageList': return `${indent}<!-- pages where="${String(a.where || '').replace(/"/g, '&quot;')}" sort="${a.sort || 'title'}" columns="${a.columns || ''}" -->`
    case 'pageBreak':
    case 'tableOfContents':
    case 'bibliography':
      return null
    default: return n.length ? blocks(n.toArray(), indent) : null
  }
}

// Whether there'd be nothing of this if what's suggested were rejected: it
// says so itself, or every word in it is suggested.
function onlySuggested (n) {
  if (suggestedIn(n.getAttributes())) return true
  let some = false
  const all = (x) => x.toArray().every((c) => (c instanceof Y.XmlText
    ? c.toDelta().every((d) => { if (d.insert === '\u200B' && !d.attributes?.insertion) return true; some = true; return Boolean(d.attributes?.insertion) })
    : c instanceof Y.XmlElement && (suggestedIn(c.getAttributes()) ? (some = true) : c.length > 0 && all(c))))
  return all(n) && some
}

const text = (n) => n.toArray().map((c) => (c instanceof Y.XmlText ? c.toString().replace(/<[^>]*>/g, '') : c instanceof Y.XmlElement ? text(c) : '')).join('')

function inline (n) {
  let out = ''
  for (const c of n.toArray()) {
    if (c instanceof Y.XmlText) {
      for (const d of c.toDelta()) {
        if (typeof d.insert !== 'string') continue
        const at = d.attributes || {}
        const said = at.insertion ? '' : d.insert.replace(/\u200B/g, '')
        if (!said) continue
        let s = said.replace(/([*_`[\]\\])/g, '\\$1')
        if (at.code) s = `\`${said}\``
        if (at.bold) s = `**${s}**`
        if (at.italic) s = `*${s}*`
        if (at.strike) s = `~~${s}~~`
        if (at.link?.href) s = `[${s}](${at.link.href})`
        out += s
      }
    } else if (c instanceof Y.XmlElement) {
      if (c.nodeName === 'hardBreak') out += '  \n'
      else if (c.nodeName === 'inlineMath') out += `$${c.getAttribute('latex') || ''}$`
      else if (c.nodeName === 'chip') out += c.getAttribute('kind') === 'page' ? `[[${c.getAttribute('label') || ''}]]` : c.getAttribute('label') || ''
      else if (c.nodeName === 'footnote') out += `^[${String(c.getAttribute('text') || '').replace(/([\]\\])/g, '\\$1')}]`
      else if (c.nodeName === 'kept' && c.getAttribute('kind') === 'image') out += imageMarkdown(c.getAttributes())
      else if (c.nodeName === 'kept') out += ['field', 'symbol'].includes(c.getAttribute('kind')) ? c.getAttribute('label') || '' : ''
      else out += inline(c)
    }
  }
  return out
}
