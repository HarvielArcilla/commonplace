// commonDocs app descriptors. No DOM code here: commonDrive loads this in the
// background process to create files and render previews. The editor lives in
// ./editor.js and runs in the window.
//
// Two document types share one content format (a ProseMirror tree in the
// Y.XmlFragment "content"), so either can be converted to the other later:
//   markdown - flowing text, Notion-like, round-trips with .md files
//   paged    - real pages with page setup, round-trips with .docx files

import { $t } from '@commonplace/words'
import { frontMatter, linksIn, readProps } from './wiki.js'
import { toMarkdown } from './markdown-out.js'
import { applyMarkdown } from './markdown-in.js'
import { mendMarkdown } from './markdown-mend.js'
import * as Y from 'yjs'
import { DEFAULT_PAGE } from './page.js'
import { reviewCounts } from './comments.js'
import { pagedTemplates, markdownTemplates } from './templates.js'

export const CONTENT_FIELD = 'content'

function preview (ydoc) {
  const parts = []
  let length = 0
  const walk = (node) => {
    if (length > 240) return
    if (node instanceof Y.XmlText) {
      const text = node.toDelta().map((d) => (typeof d.insert === 'string' ? d.insert : '')).join('')
      if (text) { parts.push(text); length += text.length }
    } else if (node instanceof Y.XmlElement || node instanceof Y.XmlFragment) {
      if (node instanceof Y.XmlElement && (node.nodeName === 'inlineMath' || node.nodeName === 'blockMath')) {
        const latex = node.getAttribute('latex')
        if (latex) { parts.push(latex); length += latex.length }
        return
      }
      node.toArray().forEach(walk)
    }
  }
  walk(ydoc.getXmlFragment(CONTENT_FIELD))
  // (A list of pages is kept in Markdown as a note to whoever draws it.)
  return parts.join(' ').replace(/<!--.*?(-->|$)/gs, ' ').replace(/\s+/g, ' ').trim()
}

// Its words, a line for each paragraph, heading or cell.
const LINES = new Set(['paragraph', 'heading', 'codeBlock'])
function words (ydoc) {
  const out = []
  let line = ''
  const walk = (node) => {
    if (node instanceof Y.XmlText) { line += node.toDelta().map((d) => (typeof d.insert === 'string' ? d.insert : '')).join(''); return }
    if (node instanceof Y.XmlElement) {
      if (node.nodeName === 'chip') { line += node.getAttribute('label') || ''; return }
      if (node.nodeName === 'footnote') { line += ` ${node.getAttribute('text') || ''} `; return }
      if (node.nodeName === 'inlineMath' || node.nodeName === 'blockMath') { line += node.getAttribute('latex') || ''; return }
      if (node.nodeName === 'hardBreak') { line += ' '; return }
    }
    node.toArray().forEach(walk)
    if (node instanceof Y.XmlElement && LINES.has(node.nodeName) && line.trim()) { out.push(line.trim()); line = '' }
  }
  walk(ydoc.getXmlFragment(CONTENT_FIELD))
  if (line.trim()) out.push(line.trim())
  return [...Object.values(readProps(ydoc)), ...out].join('\n')
}

// Conflict units: each top-level block of the content (paragraph, heading,
// list, table, image...). A block is identified by the CRDT item that
// created it, so the same paragraph has the same key everywhere. (The title
// is the envelope's: see core container.js.)
const plainText = (node) => {
  if (node instanceof Y.XmlText) return node.toDelta().map((d) => (typeof d.insert === 'string' ? d.insert : '')).join('')
  if (node instanceof Y.XmlElement && (node.nodeName === 'inlineMath' || node.nodeName === 'blockMath')) return `$${node.getAttribute('latex') || ''}$`
  if (node instanceof Y.XmlElement || node instanceof Y.XmlFragment) {
    const parts = node.toArray().map(plainText)
    return node instanceof Y.XmlElement && ['paragraph', 'heading', 'listItem', 'taskItem', 'tableCell', 'tableHeader'].includes(node.nodeName) ? parts.join('') : parts.join('\n')
  }
  return ''
}

export const blockKey = (el) => (el?._item ? `${el._item.id.client}:${el._item.id.clock}` : null)

export function snapshotBlock (el) {
  const d = new Y.Doc()
  d.getXmlFragment('block').insert(0, [el.clone()])
  return Buffer.from(Y.encodeStateAsUpdate(d)).toString('base64')
}

function units (ydoc) {
  const out = new Map()
  let prev = null
  ydoc.getXmlFragment(CONTENT_FIELD).toArray().forEach((el, index) => {
    const key = blockKey(el)
    if (!key) return
    out.set(key, { kind: 'block', name: el.nodeName, sig: el.toString(), text: plainText(el), prev, index, el })
    prev = key
  })
  return out
}

// Applies the owner's decision. choice: 'v0' | 'v1' (one version), 'both'
// (one after the other), or 'current' (keep what the merge produced).
function resolve (ydoc, rec, choice) {
  if (choice === 'current') return
  const picked = choice === 'both' ? rec.versions : [rec.versions[Number(String(choice).slice(1))]].filter(Boolean)
  const frag = ydoc.getXmlFragment(CONTENT_FIELD)
  const arr = frag.toArray()
  let at = arr.findIndex((el) => blockKey(el) === rec.unit)
  if (at >= 0) frag.delete(at, 1)
  else {
    // The merge deleted it: put it back after the block that came before it.
    const p = rec.prev ? arr.findIndex((el) => blockKey(el) === rec.prev) : -1
    at = p >= 0 ? p + 1 : Math.min(rec.index ?? 0, arr.length)
  }
  const clones = picked.filter((v) => v.exists && v.snapshot).map((v) => {
    const d = new Y.Doc()
    Y.applyUpdate(d, Buffer.from(v.snapshot, 'base64'))
    return d.getXmlFragment('block').get(0).clone()
  })
  if (clones.length) frag.insert(at, clones)
}

// In an Open folder, a document is a Markdown file. Edited there (by hand,
// a script or an AI), the changes come back in block by block, keeping
// what Markdown can't hold (markdown-in.js).
const DISK = {
  ext: 'md',
  editable: true,
  read: (ydoc) => frontMatter(readProps(ydoc)) + toMarkdown(ydoc.getXmlFragment(CONTENT_FIELD)),
  write: (ydoc, text, { resolvePage } = {}) => applyMarkdown(ydoc, text, { field: CONTENT_FIELD, resolvePage }),
  // A file of someone's own, saved back in its own style.
  mend: (raw, base, now) => mendMarkdown(raw, base, now, (md) => { const d = new Y.Doc(); applyMarkdown(d, md, { field: CONTENT_FIELD }); return toMarkdown(d.getXmlFragment(CONTENT_FIELD)) })
}

export const markdownApp = {
  type: 'markdown',
  kind: 'markdown',
  name: $t('Markdown document'),
  description: $t('Continuous text with Markdown shortcuts. Imports and exports .md files.'),
  schemaVersion: 1,
  exports: ['md', 'docx', 'odt'],
  initContent (ydoc) { ydoc.getXmlFragment(CONTENT_FIELD) },
  preview,
  words,
  linksTo: linksIn,
  units,
  resolve,
  snapshotBlock,
  review: reviewCounts,
  templates: markdownTemplates,
  disk: DISK,
  // What restoring an old version puts back (the title always comes back).
  history: { roots: [{ name: CONTENT_FIELD, type: 'xml' }, { name: 'props', type: 'map' }] }
}

export const pagedApp = {
  type: 'paged',
  kind: 'paged',
  name: $t('Paged document'),
  description: $t('Pages, margins, fonts and alignment. Imports and exports .docx files.'),
  schemaVersion: 1,
  exports: ['docx', 'odt', 'pdf', 'md'],
  initContent (ydoc) {
    ydoc.getXmlFragment(CONTENT_FIELD)
    ydoc.getMap('page').set('setup', { ...DEFAULT_PAGE, margins: { ...DEFAULT_PAGE.margins } })
  },
  preview,
  words,
  linksTo: linksIn,
  units,
  resolve,
  snapshotBlock,
  review: reviewCounts,
  templates: pagedTemplates,
  disk: DISK,
  history: { roots: [{ name: CONTENT_FIELD, type: 'xml' }, { name: 'page', type: 'map' }, { name: 'props', type: 'map' }] }
}

// Files created before there were two types used "docs"; they are markdown.
export const docsApp = { ...markdownApp, type: 'docs', hidden: true, templates: [] }

export const docsApps = [markdownApp, pagedApp, docsApp]

export default docsApp
