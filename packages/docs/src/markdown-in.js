// A document's Markdown copy, edited outside commonplace (in an Open folder:
// by hand, a script or an AI), brought back in. No DOM code: this runs in
// the background process.
//
// Markdown can't hold everything a document can (comments, suggestions,
// colors, page setup), so the edit isn't loaded over the document. Instead:
//
//   - The document is compared with the edited file block by block (a
//     paragraph, a heading, a list, a table...). Blocks whose Markdown
//     didn't change aren't touched at all, so everything on them stays.
//   - A paragraph or heading reworded in place keeps its comments and
//     formatting on the words that didn't change: only the characters that
//     changed are changed.
//   - Anything else that changed is replaced by the edited Markdown, read
//     the way an imported .md file is.
//   - Things written as placeholders in the copy (a person or file chip, an
//     image kept inside the file, math) come back as what they were, if the
//     placeholder is still there. New [[Page]] links and ^[footnotes] work.
//   - Front matter changes the page's properties.

import * as Y from 'yjs'
import { diffArrays, diffChars } from 'diff'
import { MarkdownManager } from '@tiptap/markdown'
import { readSafely } from './markdown-safe.js'
import { yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap'
import { EXTENSIONS, schemaOf, toY } from './schema.js'
import { markdownBlocks } from './markdown-out.js'
import { readProps, setProp, removeProp, parseFrontMatter } from './wiki.js'

let parser = null
const tools = () => (parser ||= { schema: schemaOf(), md: new MarkdownManager({ extensions: EXTENSIONS }) })

// Marks Markdown can write; other marks on text (comments, colors) are
// left as they are when words around them change.
const MD_MARKS = new Set(['bold', 'italic', 'strike', 'code', 'link'])
const SEP = '\n\n'

// Brings `next` (the whole edited file) into the document `ydoc`, in one
// transaction. `resolvePage(title)` finds the page a new [[link]] points at
// ({ ref, label } or null). Returns whether anything changed.
export function applyMarkdown (ydoc, next, { field = 'content', resolvePage = () => null } = {}) {
  const { props, body } = parseFrontMatter(String(next).replace(/\r\n?/g, '\n'))
  const frag = ydoc.getXmlFragment(field)
  let changed = false
  ydoc.transact(() => {
    // Properties (front matter).
    const before = readProps(ydoc)
    for (const [k, v] of Object.entries(props)) if (before[k] !== v) { setProp(ydoc, k, v); changed = true }
    for (const k of Object.keys(before)) if (!(k in props)) { removeProp(ydoc, k); changed = true }

    // The body, block by block.
    const blocks = markdownBlocks(frag) // [{ index, md }] for blocks that have Markdown
    const nextBlocks = splitBlocks(body)
    const parts = diffArrays(blocks.map((b) => b.md), nextBlocks, { comparator: (a, b) => a === b })
    // Walk the comparison: runs of removed (old blocks) and added (new
    // Markdown) between unchanged blocks are the places that changed.
    const edits = [] // { remove: [index...], add: [md...], after: index | -1 }
    let bi = 0
    let last = -1
    let open = null
    for (const p of parts) {
      if (!p.added && !p.removed) {
        if (open) { edits.push(open); open = null }
        bi += p.count
        last = blocks[bi - 1].index
        continue
      }
      open ||= { remove: [], add: [], after: last }
      if (p.removed) { for (let i = 0; i < p.count; i++) open.remove.push(blocks[bi + i].index); bi += p.count } else open.add.push(...p.value)
    }
    if (open) edits.push(open)
    if (!edits.length) return
    changed = true
    const json = yXmlFragmentToProsemirrorJSON(frag).content || []
    // Last first, so earlier indexes stay right.
    for (const e of edits.reverse()) applyEdit(frag, json, e, resolvePage)
  }, 'local')
  return changed
}

const bulletOf = (line) => { const m = /^[-*+]\s+(\[[ xX]\](?:\s|$))?/.exec(line || ''); return m && (m[1] ? 'box' : 'dot') }

// The Markdown body as top-level blocks, the way markdownBlocks writes
// them: separated by a blank line, except inside a fenced code block or
// $$ math. (A list or table is one block: its lines are next to each other.
// Bullets and checkboxes after one another are two lists, as in a document.)
export function splitBlocks (body) {
  const out = []
  let cur = []
  let fence = null
  for (const line of body.replace(/\s+$/, '').split('\n')) {
    const t = line.trim()
    if (fence) {
      cur.push(line)
      if (t.startsWith(fence)) fence = null
      continue
    }
    const [was, is] = [bulletOf(cur[0]), bulletOf(line)]
    if (was && is && was !== is) { out.push(cur.join('\n')); cur = [] }
    if (/^(```|~~~)/.test(t)) fence = t.slice(0, 3)
    else if (t === '$$') fence = '$$'
    if (t === '' && !fence) {
      if (cur.length) { out.push(cur.join('\n')); cur = [] }
      continue
    }
    cur.push(line)
  }
  if (cur.length) out.push(cur.join('\n'))
  return out
}

function applyEdit (frag, json, { remove, add, after }, resolvePage) {
  // One paragraph or heading reworded: change only the characters.
  if (remove.length === 1 && add.length === 1 && rewordInPlace(frag.get(remove[0]), json[remove[0]], add[0], resolvePage)) return
  // Otherwise the changed blocks are replaced. Things that were on them
  // as placeholders come back as they were.
  const atoms = remove.flatMap((i) => atomsIn(json[i]))
  const nodes = parse(add.join(SEP), atoms, resolvePage)
  const at = remove.length ? remove[0] : after + 1
  for (const i of [...remove].reverse()) frag.delete(i, 1)
  if (nodes.length) frag.insert(at, toY(nodes))
}

// ---- reading Markdown -------------------------------------------------------------

// Things in a document that Markdown can't hold whole, and what the copy
// on disk shows for them (markdown-out.js): found again by that text.
function atomsIn (node, out = []) {
  if (!node) return out
  const md = placeholder(node)
  if (md) out.push({ md, node })
  else for (const c of node.content || []) atomsIn(c, out)
  return out
}

function placeholder (n) {
  const a = n.attrs || {}
  switch (n.type) {
    case 'chip': return a.kind === 'page' ? null : a.label || null // (page links are read anew)
    case 'inlineMath': return `$${a.latex || ''}$`
    case 'blockMath': return `$$\n${a.latex || ''}\n$$`
    case 'image': return String(a.src || '').startsWith('data:') ? `![${a.alt || ''}](image)` : null
    default: return null
  }
}

const TOKEN = (i) => `\uE000${i}\uE001`

// Markdown to ProseMirror JSON nodes for a document.
function parse (md, atoms, resolvePage) {
  // Placeholders still there become tokens the parser leaves alone.
  let text = md
  const used = []
  let from = 0
  for (const [i, a] of atoms.entries()) {
    const at = text.indexOf(a.md, from)
    if (at < 0) continue
    text = text.slice(0, at) + TOKEN(i) + text.slice(at + a.md.length)
    from = at + TOKEN(i).length
    used.push(i)
  }
  ;[text, atoms] = badges(text, atoms)
  const { schema, md: manager } = tools()
  const read = (md) => {
    const doc = fit(readSafely(md, (md) => manager.parse(md)))
    if (doc.content?.length) schema.nodeFromJSON(doc).check()
    return doc.content || []
  }
  let content
  try { content = read(text) } catch {
    // A block that can't be held is kept as its own words, rather than
    // lost; the rest are read as they should be.
    content = splitBlocks(text).flatMap((p) => { try { return read(p) } catch { return [{ type: 'paragraph', content: p ? [{ type: 'text', text: p }] : [] }] } })
  }
  return content.flatMap((n) => restore(n, atoms, resolvePage))
}

// Pictures that are links (a README's badges), which the parser would take
// apart: held as they are.
function badges (text, atoms) {
  const refs = new Map([...text.matchAll(/^ {0,3}\[([^\]]+)\]:\s*<?([^\s>]+)/gm)].map((m) => [m[1].toLowerCase(), m[2]]))
  const out = [...atoms]
  const at = (url, ref, label) => url ?? refs.get((ref || label).toLowerCase())
  const next = text.replace(/`[^`\n]*`|\[!\[([^\]\n]*)\](?:\(([^()\s]+)(?:\s+"[^"\n]*")?\)|\[([^\]\n]*)\])\](?:\(([^()\s]+)(?:\s+"[^"\n]*")?\)|\[([^\]\n]*)\])/g, (all, label, src, srcRef, href, hrefRef) => {
    if (all[0] === '`') return all
    const [s, h] = [at(src, srcRef, label), at(href, hrefRef, label)]
    if (!s || !h) return all
    out.push({ md: all, node: { type: 'kept', attrs: { kind: 'image', label, src: s, href: h } } })
    return TOKEN(out.length - 1)
  })
  return [next, out]
}

// What the parser gives, made to fit a document: a list item's words go in
// a paragraph, pictures among words become things among words, and no mark is on twice.
function fit (doc) {
  const block = (n) => {
    if ((n.type === 'listItem' || n.type === 'taskItem') && n.content?.length && n.content[0].type === 'text') n.content = [{ type: 'paragraph', content: n.content }]
    if (n.marks) n.marks = n.marks.filter((m, i) => n.marks.findIndex((x) => x.type === m.type) === i)
    if ((n.type === 'paragraph' || n.type === 'heading') && n.content?.some((c) => c.type === 'image')) {
      const only = n.content.filter((c) => c.type !== 'text' || c.text.trim())
      if (n.type === 'paragraph' && only.length === 1 && !only[0].marks?.length) return [only[0]]
      n.content = n.content.map((c) => (c.type !== 'image' ? c : { type: 'kept', attrs: { kind: 'image', label: c.attrs?.alt || '', src: c.attrs?.src || '', href: c.marks?.find((m) => m.type === 'link')?.attrs?.href || null } }))
    }
    if (n.content) n.content = n.content.flatMap(block)
    return [n]
  }
  if (doc.content) doc.content = doc.content.flatMap(block)
  return doc
}

// Tokens back into what they stood for; [[Page]] and ^[note] into links
// and footnotes.
function restore (node, atoms, resolvePage) {
  // (In code, everything is as it's written.)
  const asWritten = (n) => ({ ...n, text: n.text.replace(/\uE000(\d+)\uE001/g, (_t, i) => atoms[Number(i)]?.md || '') })
  if (node.type === 'codeBlock') return [{ ...node, ...(node.content ? { content: node.content.map(asWritten) } : {}) }]
  if (node.type === 'text') return node.marks?.some((m) => m.type === 'code') ? [asWritten(node)] : splitText(node, atoms, resolvePage)
  // A paragraph holding only a block (math, an image kept in the file) is
  // that block.
  if (node.type === 'paragraph' && node.content?.length === 1 && node.content[0].type === 'text') {
    const m = /^\uE000(\d+)\uE001$/.exec(node.content[0].text.trim())
    const atom = m && atoms[Number(m[1])]
    if (atom && !['chip', 'kept'].includes(atom.node.type) && atom.node.type !== 'inlineMath') return [atom.node]
  }
  if (node.content) node.content = node.content.flatMap((c) => restore(c, atoms, resolvePage))
  return [node]
}

const INLINE = /\uE000(\d+)\uE001|\[\[([^\]\n]+)\]\]|\^\[((?:[^\]\\\n]|\\.)*)\]/g

function splitText (node, atoms, resolvePage) {
  const out = []
  let last = 0
  const piece = (text) => { if (text) out.push({ ...node, text }) }
  for (const m of node.text.matchAll(INLINE)) {
    piece(node.text.slice(last, m.index))
    last = m.index + m[0].length
    if (m[1] != null) {
      const a = atoms[Number(m[1])]
      if (a) out.push(a.node)
    } else if (m[2] != null) {
      const label = m[2].trim()
      const page = resolvePage(label)
      out.push({ type: 'chip', attrs: { kind: page?.kind || 'page', ref: page?.ref || '', label: page?.label || label } })
    } else {
      out.push({ type: 'footnote', attrs: { text: m[3].replace(/\\(.)/g, '$1') } })
    }
  }
  piece(node.text.slice(last))
  return out
}

// ---- rewording in place ---------------------------------------------------------------

// A paragraph or heading whose new Markdown is the same kind of block with
// only words (and Markdown's marks) in it: the characters are changed in
// place, so comments and other formatting on the rest stay.
function rewordInPlace (el, json, md, resolvePage) {
  if (!(el instanceof Y.XmlElement) || !['paragraph', 'heading'].includes(el.nodeName)) return false
  const kids = el.toArray()
  if (kids.length !== 1 || !(kids[0] instanceof Y.XmlText)) return false
  const [node] = parse(md, [], resolvePage)
  if (!node || node.type !== el.nodeName || (node.content || []).some((c) => c.type !== 'text')) return false
  if (node.type === 'heading' && Number(node.attrs?.level) !== Number(el.getAttribute('level'))) return false
  const text = kids[0]
  // The new words, with Markdown's marks per character.
  const chars = []
  for (const t of node.content || []) {
    const marks = {}
    for (const m of t.marks || []) if (MD_MARKS.has(m.type)) marks[m.type] = m.attrs ? { ...m.attrs } : {}
    for (let i = 0; i < t.text.length; i++) chars.push(marks) // (per UTF-16 unit, as the diff counts)
  }
  const nextText = (node.content || []).map((t) => t.text).join('')
  // (Words only suggested aren't in the file, so they stay where they are.)
  const real = [] // where each letter the file has is in the paragraph
  let old = ''
  let place = 0
  for (const d of text.toDelta()) {
    const len = typeof d.insert === 'string' ? d.insert.length : 1
    if (typeof d.insert === 'string' && !d.attributes?.insertion) for (let i = 0; i < len; i++) if (d.insert[i] !== '\u200B') { old += d.insert[i]; real.push(place + i) }
    place += len
  }
  const steps = []
  let oi = 0
  let ni = 0
  for (const p of diffChars(old, nextText)) {
    const [o, n, len] = [oi, ni, p.value.length]
    if (p.removed) { steps.push(() => { for (let i = len - 1; i >= 0; i--) text.delete(real[o + i], 1) }); oi += len; continue }
    if (p.added) {
      // Inserted with the new marks; runs of equal marks go in together.
      steps.push(() => {
        let at = o > 0 ? real[o - 1] + 1 : 0
        for (let i = 0; i < len;) {
          let j = i + 1
          while (j < len && sameMarks(chars[n + j], chars[n + i])) j++
          text.insert(at, p.value.slice(i, j), { ...chars[n + i] })
          at += j - i
          i = j
        }
      })
      ni += len
      continue
    }
    // Unchanged words: their Markdown marks follow the file (bolded or
    // unbolded there); other marks stay.
    for (let i = 0; i < len; i++) {
      const want = chars[n + i]
      const have = attrsAt(text, real[o + i])
      const patch = {}
      for (const k of MD_MARKS) {
        const w = want[k] ? JSON.stringify(want[k]) : null
        const h = have[k] ? JSON.stringify(stripLink(k, have[k])) : null
        if (w !== h) patch[k] = want[k] || null
      }
      if (Object.keys(patch).length) steps.push(() => text.format(real[o + i], 1, patch))
    }
    oi += len
    ni += len
  }
  // From the end, so places before stay where they are.
  for (const step of steps.reverse()) step()
  return true
}

const sameMarks = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// A link's attributes as Markdown has them (just where it goes).
const stripLink = (k, v) => (k === 'link' ? { href: v.href, title: v.title ?? null } : v)

function attrsAt (text, index) {
  let at = 0
  for (const d of text.toDelta()) {
    const len = typeof d.insert === 'string' ? d.insert.length : 1
    if (index < at + len) return d.attributes || {}
    at += len
  }
  return {}
}
