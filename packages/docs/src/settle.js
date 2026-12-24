// Accepting and rejecting suggestions (review.js). What a suggestion took
// out or put in is where its marks are; marks that run on from the end of
// one paragraph to the start of the next have the break between them too,
// with a letter that takes no room (\u200B) where there'd be nothing to mark.
//
// (In place of the suggestion library's own, which takes a space with each
// deletion, can't take out the end of a document, and leaves a changed
// format in the wrong place.)

// A whole block taken out or put in, such as a picture or a table, says so
// in its `suggested` attribute ('deletion:<id>'): the shared document keeps
// attributes of blocks, not marks on them. The words in it are marked too,
// which is what a Word file keeps.

const NOTHING = /\u200B/g

export function suggestionOn (node) {
  const [, kind, id] = /^(insertion|deletion):(.+)$/.exec(node.attrs?.suggested || '') || []
  return kind ? { kind, id } : null
}

// Whether a block with these attributes is only suggested, and not there yet.
export const suggestedIn = (attrs) => String(attrs?.suggested || '').startsWith('insertion:')

// Marks a whole block as suggested, with the words in it.
export function suggestBlock (tr, pos, kind, id) {
  const node = tr.doc.nodeAt(pos)
  if (node.content.size) tr.addMark(pos + 1, pos + node.nodeSize - 1, tr.doc.type.schema.marks[kind].create({ id }))
  return tr.setNodeAttribute(pos, 'suggested', `${kind}:${id}`)
}

// Settles one suggestion, several (a Set), or all of them (no id), in a
// transaction.
export function settle (tr, { id = null, accept }) {
  const wanted = (x) => id == null || (id instanceof Set ? id.has(x) : x === id)
  const { doc } = tr
  const { insertion, deletion, modification } = doc.type.schema.marks
  const [stays, goes] = accept ? [insertion, deletion] : [deletion, insertion]
  const mine = (node, type) => node.marks.find((m) => m.type === type && wanted(m.attrs.id))
  const cuts = [] // what's taken out: { from, to, block } or { from, to, id, end, n }
  const keeps = [] // what's no longer a suggestion
  const looks = []
  let n = -1 // which paragraph this is
  doc.descendants((node, pos, parent) => {
    if (node.isTextblock) n++
    const whole = suggestionOn(node)
    if (whole && wanted(whole.id)) {
      if (whole.kind === goes.name) {
        node.descendants((x) => { if (x.isTextblock) n++ })
        cuts.push({ from: pos, to: pos + node.nodeSize, block: true })
        return false
      }
      keeps.push({ pos, node })
    }
    const gone = node.isInline && mine(node, goes)
    if (gone) {
      const $pos = doc.resolve(pos)
      const last = cuts.at(-1)
      const starts = $pos.parentOffset === 0
      const ends = $pos.parentOffset + node.nodeSize === parent.content.size
      const runs = last && !last.block && last.id === gone.attrs.id && (last.to === pos || (last.end && starts && last.n === n - 1 && !leafBetween(doc, last.to, pos)))
      if (runs) Object.assign(last, { to: pos + node.nodeSize, end: ends, n }); else cuts.push({ from: pos, to: pos + node.nodeSize, id: gone.attrs.id, end: ends, n })
      return false
    }
    const kept = node.isInline && mine(node, stays)
    if (kept) keeps.push({ pos, node, mark: kept })
    for (const m of node.marks) if (m.type === modification && wanted(m.attrs.id)) looks.push({ pos, node, mark: m })
    return true
  })

  for (const { pos, node, mark } of looks) {
    const { schema } = doc.type
    const { type, attrName, previousValue } = mark.attrs
    if (node.isInline) tr.removeMark(pos, pos + node.nodeSize, mark); else tr.removeNodeMark(pos, mark)
    if (accept) continue
    if (type === 'attr' && typeof attrName === 'string') tr.setNodeAttribute(pos, attrName, previousValue)
    else if (type === 'nodeType' && schema.nodes[previousValue]) tr.setNodeMarkup(pos, schema.nodes[previousValue], null)
    else if (type === 'mark') {
      const [old, now] = [previousValue, mark.attrs.newValue].map((v) => v && schema.markFromJSON(v))
      for (const [m, on] of [[now, false], [old, true]]) {
        if (!m) continue
        if (node.isInline) tr[on ? 'addMark' : 'removeMark'](pos, pos + node.nodeSize, m); else tr[on ? 'addNodeMark' : 'removeNodeMark'](pos, m)
      }
    }
  }
  // Taken from the end, so places before stay where they are.
  for (const { pos, node, mark } of keeps) if (node.isInline) tr.removeMark(pos, pos + node.nodeSize, mark); else tr.setNodeAttribute(pos, 'suggested', null)
  const takes = cuts.slice()
  for (const { pos, node } of keeps) if (node.isText) for (const m of node.text.matchAll(NOTHING)) takes.push({ from: pos + m.index, to: pos + m.index + 1 })
  takes.sort((a, b) => b.from - a.from)
  for (const c of takes) {
    if (!c.block) { tr.delete(c.from, c.to); continue }
    // (The last thing in something that can't be empty takes that with it; a
    // document is left with an empty paragraph.)
    const $from = tr.doc.resolve(c.from)
    if ($from.depth === 0 && $from.parent.childCount === 1) tr.replaceWith(c.from, c.to, doc.type.schema.nodes.paragraph.create())
    else if ($from.parent.childCount > 1) tr.delete(c.from, c.to); else tr.deleteRange(c.from, c.to)
  }
  return tr
}

function leafBetween (doc, from, to) {
  let found = false
  doc.nodesBetween(from, to, (node, pos) => { if (node.isLeaf && !node.isInline && pos >= from && pos < to) found = true; return !found })
  return found
}
