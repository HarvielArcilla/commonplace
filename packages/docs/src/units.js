// A document as units: paragraph after paragraph, picture, table. A Word or
// OpenDocument file is read as these (docx/read.js, odt/read.js); so is a
// document in Yjs, each with the id of the Yjs item that made it, so a
// paragraph is known to be the same one after it's edited.

import { lineOf } from './line-spacing.js'
import { $t } from '@commonplace/words'
import * as Y from 'yjs'
import { entriesOf, leaning, partsOf } from './entries.js'
import { fromAttributes, markKey, sameMarks, toMarks } from './marks.js'

const idOf = (el) => (el?._item ? `${el._item.id.client}:${el._item.id.clock}` : null)
const num = (v) => Number(v) || 0

// How many columns (or rows) a table's cell takes up. (A file, or someone
// else's copy, can say billions; each is a place in memory.)
export const spanned = (v, most = 200) => Math.max(1, Math.min(most, Math.floor(Number(v)) || 1))

export function flatten (frag) {
  const out = []
  blocks(frag.toArray(), out, { quote: false, list: null })
  // A break between paragraphs is a suggested change if what's on both
  // sides of it is the same one (review.js says it with letters that take
  // no room).
  out.forEach((u, i) => { const [a, b] = [u.edges?.[1], out[i + 1]?.edges?.[0]]; for (const k of ['ins', 'del']) if (a?.[k] && a[k] === b?.[k]) u.mark = { [k]: a[k] } })
  return out
}

function blocks (els, out, at) {
  for (const el of els) if (el instanceof Y.XmlElement) block(el, out, at)
}

function block (el, out, at) {
  const { suggested: _suggested, ...a } = el.getAttributes()
  const base = { id: idOf(el), quote: at.quote, list: at.list, align: null, indent: 0, first: 0, line: null, tokens: [] }
  switch (el.nodeName) {
    case 'paragraph':
    case 'heading':
      out.push({ ...base, k: el.nodeName === 'heading' ? `h${Math.min(3, num(a.level) || 1)}` : 'p', align: a.textAlign && a.textAlign !== 'left' ? a.textAlign : null, indent: num(a.indent), first: num(a.firstLine), line: lineOf(a.lineSpacing), tokens: inline(el), edges: edges(el) })
      return
    case 'blockquote': blocks(el.toArray(), out, { ...at, quote: true }); return
    case 'bulletList':
    case 'taskList': // (in Word and OpenDocument, bullets that start with a box)
    case 'orderedList': {
      const list = { kind: el.nodeName === 'orderedList' ? 'number' : 'bullet', key: idOf(el), depth: at.list ? at.list.depth + 1 : 0, up: at.list?.key || null, start: num(a.start) || 1 }
      for (const item of el.toArray()) {
        if (!(item instanceof Y.XmlElement)) continue
        const from = out.length
        item.toArray().forEach((c, i) => block(c, out, { ...at, list: { ...list, item: i === 0 } }))
        if (item.nodeName === 'taskItem') out[from]?.tokens.unshift(...[item.getAttribute('checked') ? '☑' : '☐', ' '].map((key) => ({ key, m: {} })))
      }
      return
    }
    case 'codeBlock': {
      const text = inline(el)
      let line = []
      const lines = [line]
      for (const t of text) if (t.key === '\n') lines.push(line = []); else line.push({ ...t, m: {} })
      lines.forEach((tokens, i) => out.push({ ...base, id: `${base.id}/${i}`, k: 'code', tokens }))
      return
    }
    case 'image': out.push({ ...base, k: 'image', image: { src: a.src || '', alt: a.alt || '', width: num(a.width) || null, height: num(a.height) || null } }); return
    case 'blockMath': out.push({ ...base, k: 'math', latex: a.latex || '' }); return
    case 'horizontalRule': out.push({ ...base, k: 'hr' }); return
    case 'pageBreak': out.push({ ...base, k: 'break' }); return
    case 'tableOfContents': out.push({ ...base, k: 'toc' }); return
    case 'bibliography': entriesOf(a).forEach((l, i) => out.push({ ...base, id: `${base.id}/${i}`, k: 'p', tokens: leaning(l).flatMap((t) => [...t.text].map((key) => ({ key, m: t.italic ? { italic: true } : {} }))) })); return
    case 'keptBlock': out.push({ ...base, k: 'kept', attrs: a }); return
    case 'table':
      out.push({
        ...base,
        k: 'table',
        rows: el.toArray().filter((r) => r instanceof Y.XmlElement).map((r) => {
          const cells = r.toArray().filter((c) => c instanceof Y.XmlElement)
          return { id: idOf(r), header: cells.length > 0 && cells.every((c) => c.nodeName === 'tableHeader'), cells: cells.map((c) => ({ id: idOf(c), colspan: spanned(c.getAttribute('colspan')), rowspan: spanned(c.getAttribute('rowspan'), 5000), wide: c.getAttribute('colwidth') || null, units: flatten(c) })) }
        })
      })
      return
    default: blocks(el.toArray(), out, at)
  }
}

// The marks on the first and last letters of a paragraph.
function edges (el) {
  const all = el.toArray().filter((n) => n instanceof Y.XmlText).flatMap((n) => n.toDelta()).filter((d) => typeof d.insert === 'string')
  return all.length ? [fromAttributes(all[0].attributes), fromAttributes(all.at(-1).attributes)] : null
}

// (Which caption a number is, or is about, is part of what it says.)
export const chipKey = ({ kind, ref, label }) => (kind === 'number' || kind === 'see' ? `${kind}:${ref || ''}:${label || ''}` : `@${label || ''}`)

function inline (el) {
  const out = []
  for (const n of el.toArray()) {
    if (n instanceof Y.XmlText) {
      for (const d of n.toDelta()) {
        if (typeof d.insert !== 'string') continue
        const m = fromAttributes(d.attributes)
        for (const ch of d.insert.replace(/\u200b/g, '')) out.push({ key: ch, m })
      }
    } else if (n instanceof Y.XmlElement) {
      const a = n.getAttributes()
      const key = { hardBreak: '\n', kept: `§${a.ref}`, footnote: `fn:${a.text || ''}`, inlineMath: `$${a.latex || ''}`, chip: chipKey(a) }[n.nodeName]
      if (key) out.push({ key, m: {}, ...(key === '\n' ? {} : { atom: { type: n.nodeName, attrs: a } }) })
    }
  }
  return out
}

// Which captions have a number something can point at.
export const captionsIn = (units) => new Set(units.flatMap((u) => [...u.tokens.filter((t) => t.atom?.attrs.kind === 'number' && t.atom.type === 'chip').map((t) => partsOf(t.atom.attrs.ref).id), ...(u.rows || []).flatMap((r) => r.cells.flatMap((c) => [...captionsIn(c.units)]))]))

// All that's said in a unit, to tell whether it changed.
export function keyOf (u) {
  if (u.said) return u.said
  const words = []
  let last = null
  for (const t of u.tokens) {
    if (last && !t.atom && sameMarks(last, t.m)) words[words.length - 1] += t.key
    else words.push(`${markKey(t.m)}\u0001${t.key}`)
    last = t.atom ? null : t.m
  }
  return (u.said = JSON.stringify([u.k, u.fresh, u.align, u.indent, u.first, u.line, u.quote, u.mark, u.list && [u.list.kind, u.list.depth, u.list.item], u.image, u.latex, u.attrs?.ref, words, u.rows?.map((r) => [r.header, r.cells.map((c) => [c.colspan, c.rowspan, c.units.map(keyOf)])])]))
}

export const seen = (t) => t.key !== undefined
export const isPara = (u) => /^(p|h\d|code)$/.test(u.k)
export const blank = () => ({ k: 'p', align: null, indent: 0, first: 0, line: null, quote: false, list: null, tokens: [], filler: true })
// The empty last line the editor always has, which isn't the file's.
export const blankEnd = (u, real) => u.k === 'p' && !u.tokens.length && !u.list && !u.quote && (!real.length || real.at(-1).k !== 'p' || Boolean(real.at(-1).list) || real.at(-1).quote)

// The file's units with the ones the document was opened as: the same, in
// the same order (and at most an empty line at the end, for the editor).
export function pair (src, was) {
  const real = was.length === src.length + 1 && was.at(-1).k === 'p' && !was.at(-1).tokens.length ? was.slice(0, -1) : was
  if (real.length !== src.length || real.some((u, i) => u.k !== src[i].k)) throw new Error($t('This file has changed since it was opened, so it can’t be saved in place.'))
  real.forEach((u, i) => {
    const f = src[i]
    if (f.filler) return
    u.file = f
    if (u.k !== 'table') return
    if (u.rows.length !== f.rows.length) throw new Error($t('A table in this file couldn’t be matched, so the file can’t be saved in place.'))
    u.rows.forEach((r, j) => {
      r.file = f.rows[j]
      if (r.cells.length !== r.file.cells.length) throw new Error($t('A table in this file couldn’t be matched, so the file can’t be saved in place.'))
      r.cells.forEach((c, n) => { c.file = r.file.cells[n]; if (!c.file.filler) pair(c.file.units, c.units) })
    })
  })
}

// Where each cell of a table is, with merged ones in every place they cover,
// and how much of its width each column has.
export function layout (u) {
  const grid = u.rows.map(() => [])
  u.rows.forEach((r, i) => {
    let c = 0
    for (const cell of r.cells) {
      while (grid[i][c]) c++
      for (let y = i; y < Math.min(u.rows.length, i + cell.rowspan); y++) for (let x = c; x < c + cell.colspan; x++) grid[y][x] = { cell, row: i, col: c }
      c += cell.colspan
    }
  })
  const width = Math.max(1, ...grid.map((r) => r.length))
  const px = Array.from({ length: width }, (_, c) => { for (const row of grid) { const w = row[c]?.cell.wide?.[c - row[c].col]; if (w > 0) return w } return 0 })
  const all = px.every(Boolean) ? px.reduce((x, y) => x + y, 0) : 0
  return { grid, width, shares: px.map((w) => (all ? w / all : 1 / width)) }
}

// ---- units as the editor's nodes -------------------------------------------------------

function inlineNodes (tokens) {
  const out = []
  let run = null
  for (const t of tokens) {
    if (t.key === undefined) continue
    const marks = toMarks(t.m || {})
    if (t.atom || t.key === '\n') { run = null; const { type, attrs } = t.atom || { type: 'hardBreak' }; out.push({ type, ...(attrs ? { attrs } : {}), ...(marks.length && t.atom?.type === 'kept' ? { marks } : {}) }); continue }
    const key = markKey(t.m || {})
    if (run && run.key === key) { run.node.text += t.key; continue }
    run = { key, node: { type: 'text', text: t.key, ...(marks.length ? { marks } : {}) } }
    out.push(run.node)
  }
  return out
}

const line = (u) => {
  const attrs = { textAlign: u.align, indent: u.indent, firstLine: u.first, lineSpacing: u.line ?? null }
  const content = inlineNodes([u.before, ...u.tokens, u.after].filter(Boolean))
  return u.k[0] === 'h' && u.k !== 'hr' ? { type: 'heading', attrs: { level: Number(u.k[1]), ...attrs }, content } : { type: 'paragraph', attrs, content }
}

// (Anything but a list or lines of code.)
function nodeOf (u) {
  return u.k === 'image' ? { type: 'image', attrs: u.image }
    : u.k === 'math' ? { type: 'blockMath', attrs: { latex: u.latex } }
    : u.k === 'hr' ? { type: 'horizontalRule' }
    : u.k === 'break' ? { type: 'pageBreak' }
    : u.k === 'kept' ? { type: 'keptBlock', attrs: u.attrs }
    : u.k === 'table' ? tableNode(u)
    : line(u)
}

export function toNodes (units) {
  // (A suggested break shows on both sides of it: see flatten.)
  units.forEach((u, i) => {
    const next = units[i + 1]
    if (!u.mark || !isPara(u) || !next || !isPara(next) || u.k === 'code' || next.k === 'code') return
    const [k] = Object.keys(u.mark)
    const has = (t) => t && !t.atom && t.key !== '\n' && t.m?.[k] === u.mark[k]
    if (!has(u.tokens.filter(seen).at(-1))) u.after = { key: '\u200b', m: { ...u.mark } }
    if (!has(next.tokens.find(seen))) next.before = { key: '\u200b', m: { ...u.mark } }
  })
  const out = []
  let lists = [] // the lists still open: [{ ilvl, num, kind, node }]
  let counts = new Map() // `num:level` -> how far it's counted
  let quote = null
  let code = null
  for (const u of units) {
    if (!u.list) lists = []
    if (!u.quote) quote = null
    if (u.k !== 'code') code = null
    if (u.list) {
      const { num, ilvl } = u.src
      while (lists.length && lists.at(-1).ilvl > ilvl) lists.pop()
      // (More of the item before: another paragraph, a picture.)
      if (!u.list.item && lists.length) { lists.at(-1).node.content.at(-1).content.push(nodeOf(u)); continue }
      if (lists.length && lists.at(-1).ilvl === ilvl && (lists.at(-1).num !== num || lists.at(-1).kind !== u.list.kind)) lists.pop()
      const at = `${num}:${ilvl}`
      const n = (counts.get(at) ?? u.list.start - 1) + 1
      counts.set(at, n)
      for (const k of [...counts.keys()]) if (k.startsWith(`${num}:`) && Number(k.split(':')[1]) > ilvl) counts.delete(k)
      let top = lists.at(-1)
      if (!top || top.ilvl < ilvl) {
        const node = { type: u.list.kind === 'bullet' ? 'bulletList' : 'orderedList', ...(u.list.kind === 'bullet' ? {} : { attrs: { start: n } }), content: [] }
        if (top) top.node.content.at(-1).content.push(node); else out.push(node)
        top = { ilvl, num, kind: u.list.kind, node }
        lists.push(top)
      }
      top.node.content.push({ type: 'listItem', content: [line(u)] })
      continue
    }
    if (u.k === 'code') {
      const text = u.tokens.filter((t) => t.key !== undefined).map((t) => t.key).join('')
      if (!code) { code = { type: 'codeBlock', content: [{ type: 'text', text }] }; out.push(code); if (!text) code.content = [] } else {
        const all = `${code.content[0]?.text || ''}\n${text}`
        code.content = [{ type: 'text', text: all }]
      }
      continue
    }
    const node = nodeOf(u)
    if (u.quote) { if (!quote) { quote = { type: 'blockquote', content: [] }; out.push(quote) } quote.content.push(node) } else out.push(node)
  }
  counts = null
  return out
}

const tableNode = (u) => ({ type: 'table', content: u.rows.map((r) => ({ type: 'tableRow', content: r.cells.map((c) => ({ type: r.header ? 'tableHeader' : 'tableCell', attrs: { colspan: c.colspan, rowspan: c.rowspan, ...(c.wide ? { colwidth: c.wide } : {}) }, content: toNodes(c.units) })) })) })
