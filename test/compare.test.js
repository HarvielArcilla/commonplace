// Two documents compared: accepting every change gives the second,
// rejecting every one gives back the first.

import test from 'node:test'
import assert from 'node:assert/strict'
import { getSchema } from '@tiptap/core'
import * as Y from 'yjs'
import { prosemirrorToYXmlFragment, yXmlFragmentToProseMirrorRootNode } from '@tiptap/y-tiptap'
import { EditorState } from '@tiptap/pm/state'
import { EXTENSIONS } from '../packages/docs/src/schema.js'
import { ReviewDocument } from '../packages/docs/src/review.js'
import { settle } from '../packages/docs/src/settle.js'
import { differences, suggestDifferences } from '@commonplace/docs/compare'

const schema = getSchema([ReviewDocument, ...EXTENSIONS.map((e) => (e.name === 'starterKit' ? e.configure({ document: false, undoRedo: false, code: false, heading: { levels: [1, 2, 3] } }) : e))])
const t = (text, ...marks) => ({ type: 'text', text, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) })
const p = (...parts) => ({ type: 'paragraph', content: parts.filter((x) => x !== '').map((x) => (typeof x === 'string' ? t(x) : x)) })
const h = (level, text) => ({ type: 'heading', attrs: { level }, content: [t(text)] })
const list = (...items) => ({ type: 'bulletList', content: items.map((i) => ({ type: 'listItem', content: [typeof i === 'string' ? p(i) : i].flat() })) })
const table = (...rows) => ({ type: 'table', content: rows.map((r) => ({ type: 'tableRow', content: r.map((c) => ({ type: 'tableCell', content: [p(c)] })) })) })
const doc = (...content) => schema.nodeFromJSON({ type: 'doc', content })

const run = (state, accept) => settle(state.tr, { accept }).doc
const plain = (node) => { node.check(); return JSON.stringify(node.toJSON()) }
function compare (a, b) {
  let n = 0
  const state = EditorState.create({ schema, doc: a })
  const changes = differences(a, b, () => `s${++n}`)
  const made = state.apply(suggestDifferences(state, changes))
  // (As it comes back from the shared document, which is all anyone else sees.)
  const ydoc = new Y.Doc()
  prosemirrorToYXmlFragment(made.doc, ydoc.getXmlFragment('x'))
  const next = EditorState.create({ schema, doc: yXmlFragmentToProseMirrorRootNode(ydoc.getXmlFragment('x'), schema) })
  assert.equal(plain(next.doc), plain(made.doc), 'all of it is kept')
  return { changes, next, yes: run(next, true), no: run(next, false) }
}
function check (a, b, note) {
  const r = compare(a, b)
  assert.equal(plain(r.yes), plain(b), `${note}: accepted`)
  assert.equal(plain(r.no), plain(a), `${note}: rejected`)
  return r
}
// Each change as 'taken out>put in'.
const said = (doc) => {
  const all = new Map()
  doc.descendants((node) => { for (const m of node.marks) if (['insertion', 'deletion'].includes(m.type.name)) { const x = all.get(m.attrs.id) || { insertion: [], deletion: [] }; all.set(m.attrs.id, x); const text = (node.text || node.textContent).replaceAll('\u200B', ''); if (text) x[m.type.name].push(text) } })
  return [...all.values()].map((x) => `${x.deletion.join('/')}>${x.insertion.join('/')}`)
}

test('words, looks and blocks that differ', () => {
  const a = doc(h(1, 'Lease'), p('The tenant pays 900 pounds each month, in advance.'), p('Pets are not allowed.'), p('Signed by both.'))
  const b = doc(h(1, 'Lease'), p('The tenant pays 950 pounds every month, in advance.'), p('The garden is shared with the flat below.'), p('Signed by ', t('both', 'bold'), '.'))
  const { next } = check(a, b, 'lease')
  assert.deepEqual(said(next.doc), ['900>950', 'each>every', 'Pets are not allowed.>The garden is shared with the flat below.', 'both>both'])
  assert.equal(differences(a, a, String).length, 0)
})

test('lists and tables are compared inside', () => {
  const a = doc(p('Bring:'), list('a warm coat', 'some water', 'a map of the hills'), table(['Day', 'Miles'], ['Friday', '12']))
  const b = doc(p('Bring:'), list('a warm coat', 'plenty of water', 'a map of the hills', 'a torch'), table(['Day', 'Miles'], ['Friday', '14']))
  const { next } = check(a, b, 'lists')
  assert.deepEqual(said(next.doc), ['some >plenty of ', '>a torch', '12>14'])
  check(a, doc(p('Bring:'), table(['Day', 'Miles', 'Climb'], ['Friday', '12', '300'])), 'another shape of table')
})

// Documents changed at random, over and over.
test('random edits: every change accepted, or none', () => {
  let seed = 7
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n) }
  const WORDS = 'the garden path runs beside an old wall where roses climb and bees hum all summer long until frost'.split(' ')
  const line = () => Array.from({ length: 3 + rnd(9) }, () => WORDS[rnd(WORDS.length)]).join(' ') + '.'
  const block = () => [() => p(line()), () => p(line(), t(' ' + line(), 'italic')), () => h(1 + rnd(3), line()), () => list(line(), line()), () => table([line(), line()], [line(), line()]), () => ({ type: 'horizontalRule' }), () => ({ type: 'paragraph' }), () => list([p(line()), p(line())], [p(line()), list(line(), line())]), () => ({ type: 'blockquote', content: [p(line()), h(2, line()), list(line())] }), () => ({ type: 'codeBlock', content: [t('let a = 1')] }), () => ({ type: 'image', attrs: { src: `x${rnd(9)}.png` } })][rnd(11)]()
  const change = (json) => {
    const out = structuredClone(json)
    for (let k = 0; k < 1 + rnd(4); k++) {
      const i = rnd(out.content.length)
      const r = rnd(5)
      const inner = out.content[i]
      if (r === 0) out.content.splice(i, 0, block())
      else if (r === 1 && out.content.length > 1) out.content.splice(i, 1)
      else if (r < 2 && /List/.test(inner.type)) inner.content.splice(rnd(inner.content.length + 1), rnd(2), ...list(line()).content)
      else if (r === 2 && inner.type === 'blockquote') inner.content.splice(rnd(inner.content.length), 1, p(line()))
      else if (r === 3 && /List/.test(inner.type) && inner.content.length > 1) inner.content.splice(rnd(inner.content.length), 1)
      else {
        const texts = []
        const walk = (n) => { if (n.type === 'text') texts.push(n); n.content?.forEach(walk) }
        walk(out.content[i])
        if (!texts.length) continue
        const x = texts[rnd(texts.length)]
        const w = x.text.split(' ')
        if (r === 2) w.splice(rnd(w.length), 1 + rnd(2)); else w.splice(rnd(w.length), rnd(2), WORDS[rnd(WORDS.length)])
        x.text = w.join(' ').trim() || 'x'
        if (r === 4 && !x.marks && inner.type !== 'codeBlock') x.marks = [{ type: 'bold' }]
      }
    }
    return out
  }
  for (let n = 0; n < 600; n++) {
    const json = { type: 'doc', content: Array.from({ length: 2 + rnd(7) }, block) }
    const b = change(json)
    const [x, y] = [schema.nodeFromJSON(json), schema.nodeFromJSON(b)]
    const { next } = check(x, y, `#${n}`)
    // One at a time, in any order, comes to the same.
    for (const accept of [true, false]) {
      let state = next
      const ids = new Set()
      next.doc.descendants((node) => { for (const m of node.marks) if (m.attrs.id) ids.add(m.attrs.id); if (node.attrs.suggested) ids.add(node.attrs.suggested.split(':')[1]) })
      for (const id of [...ids].map((id) => [rnd(1000), id]).sort((a, z) => a[0] - z[0]).map((z) => z[1])) state = state.apply(settle(state.tr, { id, accept }))
      assert.equal(plain(state.doc), plain(accept ? y : x), `#${n}: ${accept ? 'accepted' : 'rejected'} one by one`)
    }
  }
})
