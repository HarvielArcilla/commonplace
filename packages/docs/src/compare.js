// Comparing two documents: what would turn one into the other, as changes
// small enough to read, put into the first as suggestions. Accepting them
// all gives the second document; rejecting them all, the first.

import { Fragment } from '@tiptap/pm/model'
import { yXmlFragmentToProseMirrorRootNode } from '@tiptap/y-tiptap'
import { suggestChangesKey } from '@handlewithcare/prosemirror-suggest-changes'
import { diffArrays } from 'diff'
import { suggestBlock, suggestionOn } from './settle.js'

// What says nothing about what a document says: marks for reviewing, and how
// its words and paragraphs are set. (Bold, italics, links and headings do.)
const ASIDE = new Set(['comment', 'insertion', 'modification'])
const DRESS = new Set([...ASIDE, 'textStyle', 'highlight'])
const LAYOUT = new Set(['id', 'suggested', 'textAlign', 'indent', 'firstLine', 'lineSpacing', 'colwidth', 'align', 'width', 'height'])
const ALIKE = 0.4 // how much of two blocks must be the same to show what differs inside

// A document (its Y.Doc fragment) as nodes of this schema, as it would be
// with its own suggestions accepted and no comments.
export function settled (fragment, schema) {
  const walk = (node) => {
    if (node.marks.some((m) => m.type.name === 'deletion') || suggestionOn(node)?.kind === 'deletion') return null
    const kids = []
    node.forEach((k) => { const w = walk(k); if (w) kids.push(w) })
    const marks = node.marks.filter((m) => !ASIDE.has(m.type.name))
    return node.isText ? schema.text(node.text.replace(/\u200B/g, '') || ' ', marks) : node.type.create({ ...node.attrs, ...(node.attrs.suggested ? { suggested: null } : {}) }, Fragment.fromArray(kids), marks)
  }
  return walk(yXmlFragmentToProseMirrorRootNode(fragment, schema))
}

const marksKey = (node) => node.marks.filter((m) => !DRESS.has(m.type.name)).map((m) => `${m.type.name}${JSON.stringify(m.attrs)}`).sort().join()
const attrsKey = (node) => JSON.stringify(Object.entries(node.attrs).filter(([k, v]) => v != null && !LAYOUT.has(k)).sort())
const keys = new WeakMap()
function keyOf (node) {
  if (keys.has(node)) return keys.get(node)
  let inner = ''
  node.forEach((k) => { inner += keyOf(k) })
  const key = `<${node.type.name}${attrsKey(node)}${marksKey(node)}>${node.isText ? node.text : inner}</>`
  keys.set(node, key)
  return key
}

// A paragraph's words, spaces and other things in it, each with its place.
// (1,500 and 9:30 are each one word.)
function piecesOf (block) {
  const out = []
  block.forEach((node, offset) => {
    if (!node.isText) { out.push({ key: keyOf(node), text: '', from: offset, to: offset + node.nodeSize }); return }
    const look = marksKey(node)
    for (const m of node.text.matchAll(/\p{N}+(?:[.,:]\p{N}+)+|[\p{L}\p{N}'’]+|\s+|[^\p{L}\p{N}\s]/gu)) out.push({ key: `${m[0]}|${look}`, text: m[0], from: offset + m.index, to: offset + m.index + m[0].length })
  })
  return out
}

const wordsOf = (node) => (node.textBetween(0, node.content.size, ' ', ' ').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
// How much two blocks have in common, 0 to 1.
function alike (a, b) {
  if (a.type !== b.type) return 0
  const [x, y] = [wordsOf(a), wordsOf(b)]
  if (!x.length && !y.length) return keyOf(a) === keyOf(b) ? 1 : 0.5
  const left = new Map()
  for (const w of x) left.set(w, (left.get(w) || 0) + 1)
  let same = 0
  for (const w of y) if (left.get(w) > 0) { same++; left.set(w, left.get(w) - 1) }
  return (2 * same) / (x.length + y.length)
}

// Which of the blocks taken out became which of the ones put in, in order.
function pairUp (gone, come) {
  if (gone.length * come.length > 40000) return []
  const best = Array.from({ length: gone.length + 1 }, () => new Float64Array(come.length + 1))
  const score = gone.map((a) => come.map((b) => { const s = alike(a, b); return s >= ALIKE ? s : 0 }))
  for (let i = gone.length - 1; i >= 0; i--) for (let j = come.length - 1; j >= 0; j--) best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], score[i][j] ? score[i][j] + best[i + 1][j + 1] : 0)
  const out = []
  for (let i = 0, j = 0; i < gone.length && j < come.length;) {
    if (score[i][j] && best[i][j] === score[i][j] + best[i + 1][j + 1]) out.push([i++, j++])
    else if (best[i][j] === best[i + 1][j]) i++
    else j++
  }
  return out
}

// ---- the changes ------------------------------------------------------------------------------

// Changes are said the way typing them would be (review.js): marks on the
// words, and where whole paragraphs come or go, a letter that takes no room
// at the end of the paragraph before (or the start of the one after), so
// the break between them is part of the change. That's also how Word has it.
const NOTHING = '\u200B'

// Whether a block is only paragraphs, however deep: all of it can be marked.
function wordy (node) {
  if (node.isTextblock) return node.type.spec.marks !== '' && !node.type.spec.code
  if (node.isLeaf || node.type.spec.tableRole) return false
  let all = true
  node.forEach((k) => { all &&= wordy(k) })
  return all
}

// Where the last (or first) paragraph in a block at pos ends (or begins).
function edgeOf (node, pos, last) {
  if (node.isTextblock) return last ? pos + node.nodeSize - 1 : pos + 1
  const k = last ? node.lastChild : node.firstChild
  return edgeOf(k, last ? pos + node.nodeSize - 1 - k.nodeSize : pos + 1, last)
}

// Whether a block's words could run on from another's without changing
// what kind of paragraph they're in (or whether a checklist's box is ticked).
const runsOn = (a, b) => a.type === b.type && attrsKey(a) === attrsKey(b) && (a.isTextblock || (a.childCount > 0 && b.childCount > 0 && runsOn(a.firstChild, b.firstChild)))

// The changes, in order: [{ id, pos, insert }], [{ id, from, to }] taken
// out, and [{ id, block }] for a whole block that can't be marked inside.
// Places are in the first document.
export function differences (was, next, newId) {
  // The blocks of a for those of b. top: the document's own. Returns null
  // when it can't be said there, so what they're in has to change whole.
  const blocks = (a, b, start, top) => {
    const [x, y] = [a, b].map((n) => { const list = []; n.forEach((k, offset) => list.push({ node: k, at: start + offset })); return list })
    const steps = []
    let [i, j] = [0, 0]
    for (const part of diffArrays(x.map((k) => keyOf(k.node)), y.map((k) => keyOf(k.node)))) {
      if (part.added) steps.push({ come: y.slice(j, j += part.count) })
      else if (part.removed) steps.push({ gone: x.slice(i, i += part.count) })
      else { steps.push({ same: x.slice(i, i += part.count) }); j += part.count }
    }
    // Stretches of blocks for others, between ones that stay.
    const out = []
    let before = null
    for (let k = 0; k < steps.length; k++) {
      if (steps[k].same) { before = steps[k].same.at(-1); continue }
      const [gone, come] = [[], []]
      for (; k < steps.length && !steps[k].same; k++) { gone.push(...steps[k].gone || []); come.push(...steps[k].come || []) }
      const after = steps[k]?.same[0] || null
      const pairs = pairUp(gone.map((g) => g.node), come.map((c) => c.node))
      // (With nothing on either side to hold on to, the first becomes the first.)
      if (!before && !after && !pairs.length && gone[0]?.node.isTextblock && gone[0].node.type === come[0]?.node.type) pairs.push([0, 0])
      let [g, c] = [0, 0]
      let left = [[], []]
      const flush = (to) => {
        if (!left[0].length && !left[1].length) return true
        const ops = whole(...left, before, to, top, start + a.content.size)
        left = [[], []]
        return ops && out.push(...ops)
      }
      for (const [pg, pc] of pairs) {
        left[0].push(...gone.slice(g, pg))
        left[1].push(...come.slice(c, pc))
        const ops = inside(gone[pg].node, come[pc].node, gone[pg].at)
        if (ops) { if (!flush(gone[pg])) return null; out.push(...ops); before = gone[pg] } else { left[0].push(gone[pg]); left[1].push(come[pc]) }
        ;[g, c] = [pg + 1, pc + 1]
      }
      left[0].push(...gone.slice(g))
      left[1].push(...come.slice(c))
      if (!flush(after)) return null
      if (after) before = steps[k].same.at(-1)
    }
    return out
  }

  // Whole blocks taken out and put in, after `before` and ahead of `after`.
  const whole = (gone, come, before, after, top, end) => {
    const id = newId()
    const pos = gone.length ? gone.at(-1).at + gone.at(-1).node.nodeSize : before ? before.at + before.node.nodeSize : after ? after.at : end
    const said = [...gone, ...come].every((k) => wordy(k.node))
    const hold = before && wordy(before.node) ? 'before' : after && wordy(after.node) && [gone[0], come[0]].every((k) => !k || runsOn(k.node, after.node)) && !(gone.length && come.length) ? 'after' : null
    if (!said || !hold) {
      if (!top) return null
      return [...gone.map((k) => ({ id, block: k.at })), ...(come.length ? [{ id, pos, insert: Fragment.fromArray(come.map((k) => k.node)) }] : [])]
    }
    const ops = []
    const tie = (kind, at) => ops.push({ id, pos: at, nothing: kind })
    if (gone.length) {
      if (hold === 'before') tie('deletion', edgeOf(before.node, before.at, true))
      for (const k of gone) {
        const mark = (node, at) => { if (node.isTextblock) { if (node.content.size) ops.push({ id, from: at + 1, to: at + 1 + node.content.size }); else tie('deletion', at + 1) } else node.forEach((n, offset) => mark(n, at + 1 + offset)) }
        mark(k.node, k.at)
      }
    }
    if (come.length) {
      const last = gone.at(-1) || (hold === 'before' ? before : null)
      if (last) tie('insertion', edgeOf(last.node, last.at, true))
      ops.push({ id, pos, insert: Fragment.fromArray(come.map((k) => k.node)), words: true })
    }
    if (hold === 'after') tie(gone.length ? 'deletion' : 'insertion', edgeOf(after.node, after.at, false))
    return ops
  }

  const inside = (a, b, at) => {
    if (a.type !== b.type || a.isLeaf || !sameShape(a, b)) return null
    if (a.isTextblock) return wordy(a) ? words(a, b, at + 1) : null
    if (!a.type.spec.tableRole || /cell/.test(a.type.spec.tableRole)) return blocks(a, b, at + 1, false)
    const out = []
    let ok = true
    a.forEach((k, offset, n) => { if (ok && keyOf(k) !== keyOf(b.child(n))) { const ops = inside(k, b.child(n), at + 1 + offset); if (ops) out.push(...ops); else ok = false } })
    return ok ? out : null
  }

  const words = (a, b, start) => {
    const [x, y] = [piecesOf(a), piecesOf(b)]
    let [i, j] = [0, 0]
    const found = []
    for (const part of diffArrays(x.map((k) => k.key), y.map((k) => k.key))) {
      if (!part.added && !part.removed) { i += part.count; j += part.count; continue }
      const last = found.at(-1)
      const at = { i, i2: i + (part.removed ? part.count : 0), j, j2: j + (part.added ? part.count : 0) }
      // (Changes with only a space between them read as one.)
      if (last && (last.i2 === at.i || (at.i - last.i2 === 1 && /^\s+$/.test(x[last.i2].text)))) { last.i2 = at.i2; last.j2 = at.j2 } else found.push(at)
      ;[i, j] = [at.i2, at.j2]
    }
    return found.flatMap((f) => {
      const id = newId()
      const from = start + (x[f.i]?.from ?? a.content.size)
      const to = f.i2 > f.i ? start + x[f.i2 - 1].to : from
      return [...(to > from ? [{ id, from, to }] : []), ...(f.j2 > f.j ? [{ id, pos: to, insert: b.content.cut(y[f.j].from, y[f.j2 - 1].to), words: true }] : [])]
    })
  }

  return blocks(was, next, 0, true)
}

function sameShape (a, b) {
  if (attrsKey(a) !== attrsKey(b)) return false
  if (a.type.spec.tableRole !== 'table') return true
  if (a.childCount !== b.childCount) return false
  for (let r = 0; r < a.childCount; r++) {
    if (a.child(r).childCount !== b.child(r).childCount) return false
    for (let c = 0; c < a.child(r).childCount; c++) if (a.child(r).child(c).type !== b.child(r).child(c).type || attrsKey(a.child(r).child(c)) !== attrsKey(b.child(r).child(c))) return false
  }
  return true
}

// A transaction that puts them into the first document as suggestions.
export function suggestDifferences (state, changes) {
  const { tr, schema } = state
  const { insertion, deletion } = schema.marks
  // Everything inline marked, and something to mark in an empty paragraph.
  const marked = (fragment, mark, parent) => {
    const out = []
    fragment.forEach((n) => out.push(n.isInline ? n.mark(mark.addToSet(n.marks)) : n.copy(marked(n.content, mark, n))))
    if (!out.length && parent?.isTextblock) out.push(schema.text(NOTHING, [mark]))
    return Fragment.fromArray(out)
  }
  // From the end, so places before stay where they are.
  const placed = changes.map((c, n) => ({ c, n, at: c.pos ?? c.to ?? c.block })).sort((a, b) => b.at - a.at || b.n - a.n)
  for (const { c } of placed) {
    if (c.block != null) suggestBlock(tr, c.block, 'deletion', c.id)
    else if (c.from != null) tr.addMark(c.from, c.to, deletion.create({ id: c.id }))
    else if (c.nothing) tr.insert(c.pos, schema.text(NOTHING, [schema.marks[c.nothing].create({ id: c.id })]))
    else if (c.words) tr.insert(c.pos, marked(c.insert, insertion.create({ id: c.id })))
    else { let at = c.pos; tr.insert(at, c.insert); c.insert.forEach((n) => { suggestBlock(tr, at, 'insertion', c.id); at += n.nodeSize }) }
  }
  return tr.setMeta(suggestChangesKey, { skip: true })
}
