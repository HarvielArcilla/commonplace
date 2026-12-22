// The words in a slide's box, as the paragraphs a PowerPoint file has them
// in, to and from the rich text the slide editor edits (../editor.js).

import * as Y from 'yjs'
import { getSchema } from '@tiptap/core'
import { prosemirrorJSONToYXmlFragment, updateYFragment } from '@tiptap/y-tiptap'
import { TEXT } from '../editor.js'

let made = null
const schema = () => (made ||= getSchema(TEXT))

const marksOf = (m) => [
  ...['bold', 'italic', 'underline', 'strike', 'code'].filter((k) => m[k]).map((type) => ({ type })),
  ...(m.color || m.size ? [{ type: 'textStyle', attrs: { color: m.color || null, fontSize: m.size ? `${m.size}px` : null } }] : [])
]
export const markKey = (m = {}) => ['bold', 'italic', 'underline', 'strike', 'code', 'color', 'size'].map((k) => (m[k] ? `${k}=${m[k]}` : '')).filter(Boolean).join(';')

// Paragraphs ([{ bullet, level, tokens }]) as the editor's nodes.
export function toNodes (paras) {
  const out = []
  let open = [] // the lists still open: [{ level, kind, node }]
  for (const p of paras) {
    const content = []
    let last = null
    for (const t of p.tokens) {
      if (t.key === undefined) continue
      if (t.key === '\n') { content.push({ type: 'hardBreak' }); last = null; continue }
      const key = markKey(t.m)
      if (last && last.key === key) { last.node.text += t.key; continue }
      const marks = marksOf(t.m || {})
      last = { key, node: { type: 'text', text: t.key, ...(marks.length ? { marks } : {}) } }
      content.push(last.node)
    }
    const para = { type: 'paragraph', content }
    if (!p.bullet) { open = []; out.push(para); continue }
    const kind = p.bullet === 'number' ? 'orderedList' : 'bulletList'
    while (open.length && open.at(-1).level > p.level) open.pop()
    if (open.length && open.at(-1).level === p.level && open.at(-1).kind !== kind) open.pop()
    let top = open.at(-1)
    if (!top || top.level < p.level) {
      const node = { type: kind, content: [] }
      if (top) top.node.content.at(-1).content.push(node); else out.push(node)
      open.push(top = { level: p.level, kind, node })
    }
    top.node.content.push({ type: 'listItem', content: [para] })
  }
  return out.length ? out : [{ type: 'paragraph' }]
}

export function newText (paras) {
  const frag = new Y.XmlFragment()
  const f = new Y.Doc().getXmlFragment('x')
  prosemirrorJSONToYXmlFragment(schema(), { type: 'doc', content: toNodes(paras) }, f)
  frag.insert(0, f.toArray().map((n) => n.clone()))
  return frag
}

// The same text box, made to say something else, in place.
export function changeText (ydoc, frag, paras) {
  updateYFragment(ydoc, frag, schema().nodeFromJSON({ type: 'doc', content: toNodes(paras) }), { mapping: new Map(), isOMark: new Map() })
}

// What's in a text box: [{ id, bullet, depth, item, tokens }].
export function readText (frag) {
  const out = []
  const walk = (els, list) => {
    for (const el of els) {
      if (!(el instanceof Y.XmlElement)) continue
      if (el.nodeName === 'bulletList' || el.nodeName === 'orderedList') {
        const at = { bullet: el.nodeName === 'orderedList' ? 'number' : 'bullet', depth: list ? list.depth + 1 : 0 }
        for (const item of el.toArray()) if (item instanceof Y.XmlElement) item.toArray().forEach((c, i) => walk([c], { ...at, item: i === 0 }))
      } else if (el.nodeName === 'paragraph' || el.nodeName === 'heading') out.push({ id: el._item ? `${el._item.id.client}:${el._item.id.clock}` : null, bullet: list?.item ? list.bullet : null, depth: list ? list.depth : 0, tokens: inline(el) })
      else walk(el.toArray(), list)
    }
  }
  if (frag) walk(frag.toArray(), null)
  return out
}

function inline (el) {
  const out = []
  for (const n of el.toArray()) {
    if (n instanceof Y.XmlText) {
      for (const d of n.toDelta()) {
        if (typeof d.insert !== 'string') continue
        const m = {}
        for (const [k, v] of Object.entries(d.attributes || {})) {
          if (v == null) continue
          if (k === 'textStyle') { if (v.color) m.color = String(v.color).toLowerCase(); const s = parseFloat(v.fontSize); if (s) m.size = s } else m[k] = true
        }
        for (const key of d.insert) out.push({ key, m })
      }
    } else if (n instanceof Y.XmlElement && n.nodeName === 'hardBreak') out.push({ key: '\n', m: {} })
  }
  return out
}

export function keyOf (p) {
  let last = null
  let words = ''
  for (const t of p.tokens) { const k = markKey(t.m); if (k !== last) words += `\u0001${k}\u0002`; words += t.key; last = k }
  return `${p.bullet}\u0000${p.depth}\u0000${words}`
}
