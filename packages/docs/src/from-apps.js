// Pages from other apps' exports (Obsidian's notes, Notion's Markdown), made
// into documents with their links kept. No DOM code.
//
// `readPage` turns one app's Markdown into commonplace's: links to other
// files become [[cp:n]] and pictures ![](cp-picture:n), where n is its place
// in `links` and `pictures`. `fillPage` puts it in a document. What a link
// points at is the caller's to say (desktop/src/move-in.js knows the files).

import { $t } from '@commonplace/words'
import * as Y from 'yjs'
import { applyMarkdown } from './markdown-in.js'
import { parseFrontMatter } from './wiki.js'

const LINK = /(!?)\[((?:[^[\]\\]|\\.|\[[^[\]]*\])*)\]\((<[^>]+>|(?:[^\s()]|\([^\s()]*\))+)(?:\s+"[^"]*")?\)/g
const WIKI = /(!?)\[\[([^\]\n]+)\]\]/g
const LISTY = /^\s*([-*+]|\d+[.)])\s|^\s*[|>]/
const PLAIN = /^(?!\s*([-*+]|\d+[.)])\s|\s*[|>#<]|\s*(---|\*\*\*|___)\s*$|\s{4})\s*\S/
const decode = (s) => { try { return decodeURIComponent(s) } catch { return s } }

// find(target, { wiki }): what a link points at, or null:
//   { picture: n } its place among the caller's pictures, or { ref, kind, label }
// Returns { title, props, body, links, pictures, kept, broken: [target] }.
export function readPage (md, { from = null, find = () => null } = {}) {
  let text = String(md).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  let title = null
  let props = {}
  if (from === 'notion') {
    const m = /^#\s+(.+)\n*/.exec(text)
    if (m) { title = m[1].trim(); text = text.slice(m[0].length) }
    text = asides(text)
  } else {
    const read = parseFrontMatter(listsInFrontMatter(text))
    props = read.props
    text = read.body
  }
  const out = { title, props, links: [], pictures: [], kept: 0, broken: [] }

  const to = (target, words, embed, wiki) => {
    const got = find(target, { wiki })
    if (!got) return null
    out.kept++
    if (got.picture != null && embed) { out.pictures.push(got.picture); return { picture: out.pictures.length - 1 } }
    out.links.push({ ref: got.ref, kind: got.kind, label: (words || got.label || $t('Untitled')).replace(/\\(.)/g, '$1').slice(0, 300) })
    return `[[cp:${out.links.length - 1}]]`
  }
  const picture = (n, alt, alone) => { const md = `![${alt.replace(/[[\]]/g, '')}](cp-picture:${n})`; return alone ? `\n\n${md}\n\n` : md }

  const words = (part, alone) => part
    .replace(WIKI, (all, bang, inside) => {
      if (from !== 'obsidian') return all
      const [target, alias = ''] = inside.split(/\\?\|/).map((s) => s.trim())
      const [name, spot = ''] = target.split('#')
      if (!name) return alias || spot.replace(/^\^/, '') // (somewhere in this same page)
      // (![[picture.png|300]]: the number's its width.)
      const got = to(name, bang ? '' : alias || (spot && !spot.startsWith('^') ? `${name.split('/').pop()}, ${spot}` : name.split('/').pop()), Boolean(bang), true)
      if (got?.picture != null) return picture(got.picture, /^\d+(x\d+)?$/.test(alias) ? '' : alias, alone)
      return got || `[[${alias || name.split('/').pop()}]]` // (a page not written yet: still a link to one)
    })
    .replace(LINK, (all, bang, label, target) => {
      const at = target.replace(/^<|>$/g, '')
      if (at.startsWith('cp-picture:') || at.startsWith('#')) return all
      const outside = /^[a-z][a-z\d+.-]*:/i.test(at)
      if (outside && !(from === 'notion' && /^https:\/\/(www\.)?notion\.(so|site)\//.test(at))) return all
      const got = to(decode(at), label, Boolean(bang), false)
      if (got?.picture != null) return picture(got.picture, label, alone)
      if (got) return got
      if (!outside) { out.broken.push(decode(at)); return bang ? '' : label }
      return all
    })

  const lines = text.split('\n')
  let fence = null
  const done = lines.map((line, i) => {
    const t = line.trim()
    if (fence) { if (t.startsWith(fence)) fence = null; return line }
    if (/^(```|~~~)/.test(t)) { fence = t.slice(0, 3); return line }
    if (t === '$$') { fence = '$$'; return line }
    let s = line
    if (from === 'obsidian') {
      s = s.replace(/^(\s*>+\s*)\[!([\w-]+)\][+-]?\s*(.*)$/, (_a, mark, kind, name) => `${mark}**${name || kind[0].toUpperCase() + kind.slice(1)}**\n${mark.trimEnd()}`)
      s = s.replace(/\s\^[\w-]+$/, '') // (what a link to this line goes by)
    }
    const alone = !LISTY.test(s)
    // Everything but `code`.
    s = s.split(/(`+[^`]*`+)/).map((p, n) => (n % 2 ? p : words(p, alone))).join('')
    // One line after another is a new line there, not a longer one.
    if (from === 'obsidian' && PLAIN.test(line) && PLAIN.test(lines[i + 1] || '') && !/ {2}$/.test(s) && !s.endsWith('\n')) s += '  '
    return s
  })
  return { ...out, title, body: done.join('\n').replace(/\n{4,}/g, '\n\n\n').trim() }
}

// Notion's callouts and toggles, as quotes and bold lines.
const asides = (text) => text
  .replace(/^<aside>\n?([\s\S]*?)\n?<\/aside>/gm, (_a, inside) => inside.trim().split('\n').map((l) => `> ${l}`.trimEnd()).join('\n'))
  .replace(/^<details>\s*<summary>([\s\S]*?)<\/summary>/gm, (_a, s) => `**${s.trim()}**\n`).replace(/^<\/details>\s*$/gm, '')

// Lists in front matter ("tags:" and a line for each) as "a, b", which is
// what a property holds.
function listsInFrontMatter (text) {
  const m = /^---\n([\s\S]*?)\n---(\n|$)/.exec(text)
  if (!m) return text
  const head = m[1].replace(/^([^\s:#-][^:\n]*):[ \t]*((?:\n[ \t]*-[ \t]+[^\n]*)+)/gm, (_a, k, items) => `${k}: ${items.split('\n').map((l) => l.replace(/^\s*-\s+/, '').trim()).filter(Boolean).join(', ')}`)
    .replace(/^([^\s:#-][^:\n]*):[ \t]*\[([^\]\n]*)\][ \t]*$/gm, '$1: $2')
    .replace(/"\[\[([^\]|]+)(?:\|[^\]]*)?\]\]"/g, '$1')
  return `---\n${head}\n---\n${text.slice(m[0].length)}`
}

// images: data URLs, one for each of the page's pictures (null: left out).
export function fillPage (ydoc, page, images = []) {
  const props = Object.entries(page.props || {}).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`)
  applyMarkdown(ydoc, `${props.length ? `---\n${props.join('\n')}\n---\n\n` : ''}${page.body}`, { resolvePage: (label) => (label.startsWith('cp:') ? page.links[Number(label.slice(3))] : null) })
  if (!images.length) return
  const walk = (node) => {
    for (let i = node.length - 1; i >= 0; i--) {
      const c = node.get(i)
      if (!(c instanceof Y.XmlElement)) continue
      const n = /^cp-picture:(\d+)$/.exec(c.getAttribute('src') || '')
      if (!n) walk(c)
      else if (images[n[1]]) c.setAttribute('src', images[n[1]])
      else node.delete(i, 1)
    }
  }
  ydoc.transact(() => walk(ydoc.getXmlFragment('content')), 'local')
}

// Links in a document that turn out to be to files that came too become
// chips that open them. find(href, words): { ref, kind, label } or null.
// Returns how many.
export function relink (ydoc, find) {
  let n = 0
  const walk = (parent) => {
    for (let i = parent.length - 1; i >= 0; i--) {
      const c = parent.get(i)
      if (c instanceof Y.XmlElement) { walk(c); continue }
      if (!(c instanceof Y.XmlText)) continue
      const parts = c.toDelta()
      const found = parts.map((d) => (typeof d.insert === 'string' && d.attributes?.link?.href ? find(d.attributes.link.href, d.insert) : null))
      if (!found.some(Boolean)) continue
      const nodes = []
      let run = []
      const flush = () => { if (run.length) { const t = new Y.XmlText(); t.applyDelta(run); nodes.push(t); run = [] } }
      parts.forEach((d, at) => {
        if (!found[at]) { run.push(d); return }
        flush()
        const chip = new Y.XmlElement('chip')
        chip.setAttribute('kind', found[at].kind)
        chip.setAttribute('ref', found[at].ref)
        chip.setAttribute('label', d.insert.trim() || found[at].label)
        nodes.push(chip)
        n++
      })
      flush()
      parent.delete(i, 1)
      parent.insert(i, nodes)
    }
  }
  ydoc.transact(() => walk(ydoc.getXmlFragment('content')), 'local')
  return n
}
