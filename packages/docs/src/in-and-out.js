// A document filled from a file that isn't text (.docx, .odt), and brought
// up to date with a newer version of it. read(bytes) gives { nodes, page,
// look, left }: the file as the editor's nodes; and, if the file can have
// them, review: { threads, suggestions }, the comments in it and whose the
// changes suggested in it are.

import { orDamaged } from '@commonplace/formats/damaged'
import { diffArrays } from 'diff'
import * as Y from 'yjs'
import { updateYFragment, yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap'
import { readThreads } from '@commonplace/core/threads'
import { CONTENT_FIELD } from './index.js'
import { schemaOf, toY } from './schema.js'

const plain = (n) => JSON.stringify(n)

// Comments and suggestions as a file has them, in a document (comments.js).
export function putReview (ydoc, { threads, suggestions }) {
  const [a, b] = [ydoc.getMap('comments'), ydoc.getMap('suggestions')]
  const now = new Map(readThreads(ydoc).map((t) => [t.id, t]))
  const same = (t) => { const h = now.get(t.id); return h && plain([h.quote, h.resolved, h.messages]) === plain([t.quote, t.resolved, t.messages]) }
  for (const id of [...a.keys()]) if (!threads.some((t) => t.id === id)) a.delete(id)
  for (const t of threads) {
    if (same(t)) continue
    const m = new Y.Map(Object.entries({ quote: t.quote || '', userId: t.userId, at: t.at, resolved: t.resolved }))
    const messages = new Y.Array()
    messages.push(t.messages)
    m.set('messages', messages)
    a.set(t.id, m)
  }
  for (const id of [...b.keys()]) if (!suggestions[id]) b.delete(id)
  for (const [id, s] of Object.entries(suggestions)) if (plain(b.get(id)) !== plain(s)) b.set(id, s)
}

export function inAndOut (read) {
  const checked = async (bytes) => {
    const r = await read(bytes)
    // (The editor always has an empty line to type on at the end.)
    if (!r.nodes.length || r.nodes.at(-1).type !== 'paragraph') r.nodes.push({ type: 'paragraph' })
    schemaOf().nodeFromJSON({ type: 'doc', content: r.nodes }).check()
    return r
  }

  // Fills an empty document from a file. Returns { left }: what's in the
  // file and not shown, in words.
  async function open (ydoc, bytes) {
    const { nodes, page, look, left, review } = await checked(bytes)
    ydoc.transact(() => {
      ydoc.getXmlFragment(CONTENT_FIELD).insert(0, toY(nodes))
      ydoc.getMap('page').set('setup', page)
      ydoc.getMap('page').set('look', look)
      if (review) putReview(ydoc, review)
    })
    return { left }
  }

  // Makes a document say what a newer version of its file says, changing
  // only what's different.
  async function update (ydoc, bytes) {
    const { nodes, page, look, review } = await checked(bytes)
    const schema = schemaOf()
    ydoc.transact(() => {
      const frag = ydoc.getXmlFragment(CONTENT_FIELD)
      const next = schema.nodeFromJSON({ type: 'doc', content: nodes })
      const want = next.toJSON().content
      const have = schema.nodeFromJSON({ type: 'doc', content: yXmlFragmentToProsemirrorJSON(frag).content || [] }).toJSON().content || []
      const parts = diffArrays(have.map(plain), want.map(plain))
      const hunks = []
      let i = 0
      let j = 0
      let open = null
      for (const p of parts) {
        if (!p.added && !p.removed) { i += p.count; j += p.count; open = null; continue }
        if (!open) hunks.push(open = { at: i, gone: 0, from: j, come: 0 })
        if (p.removed) { open.gone += p.count; i += p.count } else { open.come += p.count; j += p.count }
      }
      for (const h of hunks.reverse()) {
        // One for one where they're the same kind of thing, words in place.
        const both = Math.min(h.gone, h.come)
        if (h.gone > both) frag.delete(h.at + both, h.gone - both)
        if (h.come > both) frag.insert(h.at + both, toY(want.slice(h.from + both, h.from + h.come)))
        for (let k = both - 1; k >= 0; k--) {
          const el = frag.get(h.at + k)
          const node = next.child(h.from + k)
          if (el.nodeName === node.type.name) updateYFragment(ydoc, el, node, { mapping: new Map(), isOMark: new Map() })
          else { frag.delete(h.at + k, 1); frag.insert(h.at + k, toY([want[h.from + k]])) }
        }
      }
      const map = ydoc.getMap('page')
      if (plain(map.get('setup')) !== plain(page)) map.set('setup', page)
      if (plain(map.get('look')) !== plain(look)) map.set('look', look)
      if (review) putReview(ydoc, review)
    })
  }
  return { open: orDamaged(open), update }
}
