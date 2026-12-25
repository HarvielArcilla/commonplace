// Changes an AI suggests to a document, for someone to accept or reject. It
// reads and writes Markdown, as it would to change the document itself
// (markdown-in.js); what it writes is compared with the document as it
// stands, and goes in as suggestions. No DOM code.
//
// An AI often goes over its own work, so it reads a document with its own
// suggestions in it and nobody else's, and each time it writes, what it had
// suggested is taken out and suggested afresh: one tidy set of changes,
// never changes to changes.

import * as Y from 'yjs'
import { EditorState } from '@tiptap/pm/state'
import { updateYFragment, yXmlFragmentToProseMirrorRootNode } from '@tiptap/y-tiptap'
import { differences, suggestDifferences } from './compare.js'
import { recordSuggestions } from './comments.js'
import { settle, suggestionOn } from './settle.js'
import { schemaOf } from './schema.js'

const FIELD = 'content'
const ofIts = (ydoc, by, userId) => new Set([...ydoc.getMap('suggestions')].filter(([, s]) => s.by === by && s.userId === userId).map(([id]) => id))
// (A document nobody's opened yet may have nothing in it at all.)
const nodeOf = (ydoc) => (ydoc.getXmlFragment(FIELD).length ? yXmlFragmentToProseMirrorRootNode(ydoc.getXmlFragment(FIELD), schemaOf()) : schemaOf().topNodeType.createAndFill())
const start = (doc) => EditorState.create({ doc }).tr
const put = (ydoc, doc) => updateYFragment(ydoc, ydoc.getXmlFragment(FIELD), doc, { mapping: new Map(), isOMark: new Map() })

// The document as this AI has it: a copy, with its suggestions accepted.
function itsCopy (ydoc, by, userId) {
  const copy = new Y.Doc()
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(ydoc))
  const ids = ofIts(copy, by, userId)
  if (ids.size) copy.transact(() => put(copy, settle(start(nodeOf(copy)), { id: ids, accept: true }).doc))
  return copy
}

// read(ydoc): a document as text. What this AI reads.
export function readSuggested (ydoc, read, { by, userId }) {
  const copy = itsCopy(ydoc, by, userId)
  try { return read(copy) } finally { copy.destroy() }
}

// A document as the editor's nodes, for the exporters: as it would be
// without what's only suggested.
export const jsonOf = (ydoc) => settle(start(nodeOf(ydoc)), { accept: false }).doc.toJSON()

export class Taken extends Error {}

// write(ydoc): changes a document. Suggests what it changes, and returns how
// many suggestions there are from this AI now. Throws Taken, having done
// nothing, where someone else's suggestion is in the way.
export function suggest (ydoc, write, { by, userId }) {
  const copy = itsCopy(ydoc, by, userId)
  let next
  // (Of anyone else's suggestions, none count: they may yet be rejected.)
  try { write(copy); next = settle(start(nodeOf(copy)), { accept: false }).doc } finally { copy.destroy() }

  const was = ofIts(ydoc, by, userId)
  // The document without this AI's suggestions, then without anyone's, and
  // the way back from places in the second to places in the first.
  const base = settle(start(nodeOf(ydoc)), { id: was, accept: false }).doc
  const plain = settle(start(base), { accept: false })
  const back = plain.mapping.invert()
  const ids = new Set()
  const newId = () => { const id = crypto.randomUUID().replace(/-/g, '').slice(0, 16); ids.add(id); return id }
  const changes = differences(plain.doc, next, newId).map((c) => ({
    ...c,
    ...(c.pos != null ? { pos: back.map(c.pos, -1) } : {}),
    ...(c.block != null ? { block: back.map(c.block, 1) } : {}),
    ...(c.from != null ? { from: back.map(c.from, 1), to: back.map(c.to, -1) } : {})
  }))
  for (const c of changes) {
    const [from, to] = c.block != null ? [c.block, c.block + base.nodeAt(c.block).nodeSize] : c.from != null ? [c.from, c.to] : [c.pos, c.pos]
    if (to > from) base.nodesBetween(from, to, (node) => { if (suggestionOn(node) || node.marks.some((m) => /^(insertion|deletion|modification)$/.test(m.type.name))) throw new Taken(node.textContent.slice(0, 80)) })
  }
  const done = suggestDifferences(EditorState.create({ doc: base }), changes).doc
  const used = new Set(changes.map((c) => c.id))
  ydoc.transact(() => {
    put(ydoc, done)
    const map = ydoc.getMap('suggestions')
    for (const id of was) map.delete(id)
    recordSuggestions(ydoc, [...used], userId, by)
  }, 'local')
  return used.size
}
