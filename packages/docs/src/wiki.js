// commonWiki: documents as linked pages. No DOM code (the background
// process reads these too).
//
// - A page links to another with a page chip (chips.js, kind 'page'),
//   placed by typing [[. In Markdown it's [[Title]].
// - A page's properties are a map: ydoc.getMap('props'), name -> text
//   (status: draft, owner: Maya, due: 2027-01-15). In Markdown they're the
//   YAML front matter at the top.
// - A list of pages (a pageList block) shows the pages in the same folder
//   whose properties match, as a table: where "status = draft and
//   owner = Maya", sorted by a property.

import { $t } from '@commonplace/words'
import * as Y from 'yjs'
const CONTENT_FIELD = 'content' // (index.js's: a document's text)

export const PROPS = 'props'
const MAX_PROPS = 40
const NAME = /^[\p{L}\p{N}_][\p{L}\p{N}_ -]{0,39}$/u

// ---- properties -----------------------------------------------------------------

export function readProps (ydoc) {
  return Object.fromEntries([...ydoc.getMap(PROPS).entries()].filter(([, v]) => typeof v === 'string'))
}

export function setProp (ydoc, name, value) {
  const key = String(name || '').trim()
  if (!NAME.test(key)) throw new Error($t('A property name can contain letters, digits, spaces, - and _.'))
  const map = ydoc.getMap(PROPS)
  if (!map.has(key) && map.size >= MAX_PROPS) throw new Error($t('This page has reached the limit for properties.'))
  map.set(key, String(value ?? '').slice(0, 500))
}

export const removeProp = (ydoc, name) => ydoc.getMap(PROPS).delete(name)

// YAML front matter for a page's properties (strings, quoted when they
// need it), or '' when it has none.
export function frontMatter (props) {
  const entries = Object.entries(props || {})
  if (!entries.length) return ''
  const yaml = (s) => (/^[\p{L}\p{N}][\p{L}\p{N} ._/@-]*$/u.test(s) && !/^(true|false|null|yes|no|~)$/i.test(s) && !/:\s|\s#/.test(s) ? s : JSON.stringify(s))
  return `---\n${entries.map(([k, v]) => `${/^[\p{L}\p{N}_-]+$/u.test(k) ? k : JSON.stringify(k)}: ${yaml(v)}`).join('\n')}\n---\n\n`
}

// Front matter off the top of Markdown: { props, body }. Only plain
// "name: value" lines (lists and nesting are kept as their text).
export function parseFrontMatter (markdown) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(String(markdown || ''))
  if (!m) return { props: {}, body: String(markdown || '') }
  const props = {}
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^("(?:[^"\\]|\\.)*"|[^:#][^:]*?):\s*(.*)$/.exec(line)
    if (!kv) continue
    let [, k, v] = kv
    try { if (k.startsWith('"')) k = JSON.parse(k) } catch {}
    v = v.trim()
    if (/^".*"$/.test(v)) { try { v = JSON.parse(v) } catch {} } else if (/^'.*'$/.test(v)) v = v.slice(1, -1).replace(/''/g, "'")
    k = k.trim()
    if (NAME.test(k) && Object.keys(props).length < MAX_PROPS) props[k] = String(v).slice(0, 500)
  }
  return { props, body: String(markdown).slice(m[0].length) }
}

// ---- links between pages -----------------------------------------------------------

// The files a document points to, with chips or by showing something from
// them (embeds.js): Set of ids.
export function linksIn (ydoc) {
  const out = new Set()
  const walk = (node) => {
    for (const c of node.toArray()) {
      if (!(c instanceof Y.XmlElement)) continue
      if (c.nodeName === 'chip' && (c.getAttribute('kind') === 'page' || c.getAttribute('kind') === 'file') && c.getAttribute('ref')) out.add(c.getAttribute('ref'))
      if (c.getAttribute('from')?.file) out.add(c.getAttribute('from').file)
      walk(c)
    }
  }
  walk(ydoc.getXmlFragment(CONTENT_FIELD))
  return out
}

// How a page opens: its words before the first heading.
export function opening (ydoc) {
  const words = (node) => node.toArray().map((c) => (c instanceof Y.XmlText ? c.toDelta().map((d) => (typeof d.insert === 'string' ? d.insert : '')).join('') : c.nodeName === 'chip' ? c.getAttribute('label') || '' : words(c))).join('')
  const out = []
  for (const c of ydoc.getXmlFragment(CONTENT_FIELD).toArray()) {
    if (c.nodeName === 'heading') break
    if (['paragraph', 'blockquote'].includes(c.nodeName)) out.push(words(c))
  }
  return out.join(' ').replace(/\s+/g, ' ').trim().slice(0, 400)
}

// The words around a link to `ref`, to show with a backlink.
export function linkContext (ydoc, ref) {
  let found = ''
  const text = (node) => node.toArray().map((c) => (c instanceof Y.XmlText ? c.toString().replace(/<[^>]+>/g, '') : c instanceof Y.XmlElement ? (c.nodeName === 'chip' ? `[[${c.getAttribute('label') || ''}]]` : text(c)) : '')).join('')
  const has = (node) => node.toArray().some((c) => c instanceof Y.XmlElement && ((c.nodeName === 'chip' && c.getAttribute('ref') === ref) || has(c)))
  const walk = (node) => {
    for (const c of node.toArray()) {
      if (found || !(c instanceof Y.XmlElement)) continue
      if (['paragraph', 'heading', 'listItem', 'taskItem', 'tableCell', 'tableHeader'].includes(c.nodeName) && has(c)) { found = text(c).replace(/\s+/g, ' ').trim(); return }
      walk(c)
    }
  }
  walk(ydoc.getXmlFragment(CONTENT_FIELD))
  return found.length > 200 ? `${found.slice(0, 199)}…` : found
}

// ---- lists of pages ---------------------------------------------------------------

// "status = draft and owner != Lee and title contains plan and due > 2027-01-01
// and tags has" -> a test of a page ({ title, props }). Unknown words match
// nothing rather than everything.
export function parseWhere (where) {
  const text = String(where || '').trim()
  if (!text) return () => true
  const clauses = text.split(/\s+and\s+/i).map((c) => {
    const m = /^(.+?)\s*(!=|=|>=|<=|>|<|\bcontains\b|\bhas\b|\bis empty\b)\s*(.*)$/i.exec(c.trim())
    if (!m) return () => false
    const [, rawKey, rawOp, rawValue] = m
    const key = rawKey.trim().toLowerCase()
    const op = rawOp.toLowerCase()
    const want = rawValue.trim().replace(/^["'](.*)["']$/, '$1').toLowerCase()
    return (page) => {
      const props = Object.fromEntries(Object.entries(page.props || {}).map(([k, v]) => [k.toLowerCase(), String(v)]))
      const got = (key === 'title' ? page.title || '' : props[key] ?? null)
      const v = got == null ? null : got.toLowerCase()
      switch (op) {
        case '=': return v === want
        case '!=': return v !== want
        case 'contains': return v != null && v.includes(want)
        case 'has': return v != null && v !== ''
        case 'is empty': return v == null || v === ''
        default: {
          if (v == null) return false
          const [a, b] = [Number(v), Number(want)]
          const cmp = Number.isFinite(a) && Number.isFinite(b) && v !== '' && want !== '' ? a - b : v.localeCompare(want)
          return op === '>' ? cmp > 0 : op === '<' ? cmp < 0 : op === '>=' ? cmp >= 0 : cmp <= 0
        }
      }
    }
  })
  return (page) => clauses.every((t) => t(page))
}

// Pages ([{ docId, title, props }]) that match, sorted ("due", "-due" for
// newest first, or "title").
export function queryPages (pages, { where = '', sort = 'title' } = {}) {
  const test = parseWhere(where)
  const desc = String(sort || '').startsWith('-')
  const key = String(sort || 'title').replace(/^-/, '').trim().toLowerCase() || 'title'
  const val = (p) => (key === 'title' ? p.title || '' : Object.entries(p.props || {}).find(([k]) => k.toLowerCase() === key)?.[1] ?? '')
  return pages.filter(test).sort((a, b) => {
    const [x, y] = [val(a), val(b)]
    const n = Number.isFinite(Number(x)) && Number.isFinite(Number(y)) && x !== '' && y !== '' ? Number(x) - Number(y) : String(x).localeCompare(String(y), undefined, { numeric: true })
    return (desc ? -n : n) || (a.title || '').localeCompare(b.title || '')
  })
}
