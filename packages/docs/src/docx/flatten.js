// A document in Yjs as the same units a Word file is read as (read.js):
// paragraph after paragraph, each with the id of the Yjs item that made
// it, so a paragraph is known to be the same one after it's edited.

import * as Y from 'yjs'
import { fromAttributes, markKey, sameMarks } from '../marks.js'

const idOf = (el) => (el?._item ? `${el._item.id.client}:${el._item.id.clock}` : null)
const num = (v) => Number(v) || 0

export function flatten (frag) {
  const out = []
  blocks(frag.toArray(), out, { quote: false, list: null })
  return out
}

function blocks (els, out, at) {
  for (const el of els) if (el instanceof Y.XmlElement) block(el, out, at)
}

function block (el, out, at) {
  const a = el.getAttributes()
  const base = { id: idOf(el), quote: at.quote, list: at.list, align: null, indent: 0, first: 0, tokens: [] }
  switch (el.nodeName) {
    case 'paragraph':
    case 'heading':
      out.push({ ...base, k: el.nodeName === 'heading' ? `h${Math.min(3, num(a.level) || 1)}` : 'p', align: a.textAlign && a.textAlign !== 'left' ? a.textAlign : null, indent: num(a.indent), first: num(a.firstLine), tokens: inline(el) })
      return
    case 'blockquote': blocks(el.toArray(), out, { ...at, quote: true }); return
    case 'bulletList':
    case 'orderedList': {
      const list = { kind: el.nodeName === 'bulletList' ? 'bullet' : 'number', key: idOf(el), depth: at.list ? at.list.depth + 1 : 0, up: at.list?.key || null, start: num(a.start) || 1 }
      for (const item of el.toArray()) {
        if (!(item instanceof Y.XmlElement)) continue
        item.toArray().forEach((c, i) => block(c, out, { ...at, list: { ...list, item: i === 0 } }))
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
    case 'keptBlock': out.push({ ...base, k: 'kept', attrs: a }); return
    case 'table':
      out.push({
        ...base,
        k: 'table',
        rows: el.toArray().filter((r) => r instanceof Y.XmlElement).map((r) => {
          const cells = r.toArray().filter((c) => c instanceof Y.XmlElement)
          return { id: idOf(r), header: cells.length > 0 && cells.every((c) => c.nodeName === 'tableHeader'), cells: cells.map((c) => ({ id: idOf(c), colspan: num(c.getAttribute('colspan')) || 1, rowspan: num(c.getAttribute('rowspan')) || 1, units: flatten(c) })) }
        })
      })
      return
    default: blocks(el.toArray(), out, at)
  }
}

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
      const key = { hardBreak: '\n', kept: `§${a.ref}`, footnote: `fn:${a.text || ''}`, inlineMath: `$${a.latex || ''}`, chip: `@${a.label || ''}` }[n.nodeName]
      if (key) out.push({ key, m: {}, ...(key === '\n' ? {} : { atom: { type: n.nodeName, attrs: a } }) })
    }
  }
  return out
}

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
  return (u.said = JSON.stringify([u.k, u.align, u.indent, u.first, u.quote, u.list && [u.list.kind, u.list.depth, u.list.item], u.image, u.latex, u.attrs?.ref, words, u.rows?.map((r) => [r.header, r.cells.map((c) => [c.colspan, c.rowspan, c.units.map(keyOf)])])]))
}
