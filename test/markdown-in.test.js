// A document's Markdown copy edited outside commonplace (an Open folder:
// by hand, a script or an AI) and brought back in (packages/docs/src/
// markdown-in.js): only what changed changes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { markdownApp, CONTENT_FIELD } from '@commonplace/docs'
import { readProps } from '@commonplace/docs/wiki'
import { applyMarkdown, splitBlocks } from '@commonplace/docs/markdown-in'

const disk = markdownApp.disk
const frag = (d) => d.getXmlFragment(CONTENT_FIELD)

function docFrom (md) {
  const d = new Y.Doc()
  disk.write(d, md)
  return d
}

// Edits made the way an Open folder does: on a copy of the document as it
// was last written, then merged into the live one.
function editOnDisk (live, change, opts) {
  const base = new Y.Doc()
  Y.applyUpdate(base, Y.encodeStateAsUpdate(live))
  const sv = Y.encodeStateVector(base)
  disk.write(base, change(disk.read(base)), opts)
  Y.applyUpdate(live, Y.encodeStateAsUpdate(base, sv))
}

test('documents can be edited on disk', () => {
  assert.equal(disk.editable, true)
  assert.equal(disk.ext, 'md')
})

test('Markdown in and out round-trips', () => {
  const md = '# Garden plan\n\nWe plant **tomatoes** and *basil* in [the beds](https://example.com/beds).\n\n- Order compost\n- Fix the gate\n\n| Bed | Crop |\n| --- | --- |\n| 1 | Kale |\n\n```js\nconst x = 1\n\nconst y = 2\n```\n\n$$\na^2+b^2\n$$\n'
  const d = docFrom(md)
  assert.equal(disk.read(d), md)
  // Nothing changed: nothing touched.
  const before = Y.encodeStateVector(d)
  assert.equal(disk.write(d, md), false)
  assert.deepEqual(Y.encodeStateVector(d), before)
})

test('unchanged blocks are untouched; a reworded paragraph keeps its comment', () => {
  const d = docFrom('# Plan\n\nThe fence needs paint before spring.\n\nSecond paragraph stays.\n')
  const [heading, para, second] = frag(d).toArray()
  // A comment on "fence".
  para.get(0).format(4, 5, { comment: { id: 't1' } })
  const ids = [heading, second].map((el) => el._item.id)
  editOnDisk(d, (md) => md.replace('needs paint before spring', 'needs **new** paint before the first frost'))
  const now = frag(d).toArray()
  assert.deepEqual([now[0]._item.id, now[2]._item.id], ids, 'same blocks, not rewritten')
  assert.equal(now[1], para, 'the paragraph itself was edited in place')
  const delta = para.get(0).toDelta()
  assert.equal(delta.map((x) => x.insert).join(''), 'The fence needs new paint before the first frost.')
  assert.ok(delta.find((x) => x.insert === 'fence')?.attributes?.comment, 'the comment is still on "fence"')
  assert.ok(delta.find((x) => x.insert === 'new')?.attributes?.bold, 'new words get the file’s formatting')
})

test('blocks added, removed and moved; others’ edits made meanwhile survive', () => {
  const d = docFrom('One.\n\nTwo.\n\nThree.\n')
  // Someone else edits "Three." in commonplace while the file is open on disk.
  const base = new Y.Doc()
  Y.applyUpdate(base, Y.encodeStateAsUpdate(d))
  frag(d).get(2).get(0).insert(5, ', four')
  const sv = Y.encodeStateVector(base)
  disk.write(base, '# New heading\n\nOne.\n\nThree.\n\n- a list\n- added\n')
  Y.applyUpdate(d, Y.encodeStateAsUpdate(base, sv))
  assert.equal(disk.read(d), '# New heading\n\nOne.\n\nThree, four.\n\n- a list\n- added\n')
})

test('what Markdown shows as placeholders comes back as it was', () => {
  const d = new Y.Doc()
  const p = new Y.XmlElement('paragraph')
  const img = new Y.XmlElement('image')
  frag(d).insert(0, [p, img])
  const chip = new Y.XmlElement('chip')
  const math = new Y.XmlElement('inlineMath')
  p.insert(0, [new Y.XmlText('Ask '), chip, new Y.XmlText(' about '), math, new Y.XmlText(' today.')])
  chip.setAttribute('kind', 'person'); chip.setAttribute('ref', 'user-sam'); chip.setAttribute('label', '@Sam')
  math.setAttribute('latex', 'x^2')
  img.setAttribute('src', 'data:image/png;base64,AAAA'); img.setAttribute('alt', 'Beds')
  assert.equal(disk.read(d), 'Ask @Sam about $x^2$ today.\n\n![Beds](image)\n')
  editOnDisk(d, (md) => md.replace('today.', 'tomorrow, and see [[Seed list]].^[Order by March.]'), {
    resolvePage: (title) => (title === 'Seed list' ? { ref: 'doc-seeds', label: 'Seed list' } : null)
  })
  const [para, image] = frag(d).toArray()
  const els = para.toArray().filter((c) => c instanceof Y.XmlElement)
  assert.deepEqual(els.map((e) => [e.nodeName, e.getAttribute('ref') ?? e.getAttribute('latex') ?? e.getAttribute('text')]), [
    ['chip', 'user-sam'], ['inlineMath', 'x^2'], ['chip', 'doc-seeds'], ['footnote', 'Order by March.']
  ])
  assert.equal(image.getAttribute('src'), 'data:image/png;base64,AAAA', 'the image kept in the file is untouched')
  assert.match(disk.read(d), /\[\[Seed list\]\]\.\^\[Order by March\.\]/)
})

test('front matter changes the page’s properties', () => {
  const d = docFrom('---\nstatus: draft\nowner: Maya\n---\n\nBody.\n')
  assert.deepEqual(readProps(d), { status: 'draft', owner: 'Maya' })
  editOnDisk(d, (md) => md.replace('status: draft', 'status: done').replace('owner: Maya\n', 'due: 2027-03-01\n'))
  assert.deepEqual(readProps(d), { status: 'done', due: '2027-03-01' })
  assert.match(disk.read(d), /Body\.\n$/)
})

test('blocks split where Markdown splits them', () => {
  assert.deepEqual(splitBlocks('a\nb\n\n\n```\nx\n\ny\n```\n\n$$\n1\n\n2\n$$\nc'), ['a\nb', '```\nx\n\ny\n```', '$$\n1\n\n2\n$$\nc'])
})

test('checklists come in, go out and are ticked outside', async () => {
  const { exportDocx } = await import('@commonplace/docs/convert')
  const JSZip = (await import('jszip')).default
  const y = new Y.Doc()
  applyMarkdown(y, '- [ ] Ask about a **second** stall\n- [x] Done\n')
  const items = () => y.getXmlFragment('content').get(0).toArray().map((i) => [i.nodeName, i.getAttribute('checked')])
  assert.deepEqual(items(), [['taskItem', false], ['taskItem', true]])
  assert.equal(markdownApp.disk.read(y), '- [ ] Ask about a **second** stall\n- [x] Done\n')
  applyMarkdown(y, '- [x] Ask about a **second** stall\n- [x] Done\n')
  assert.deepEqual(items()[0], ['taskItem', true])
  // (Word has no such list: a box, as a word.)
  const { yXmlFragmentToProsemirrorJSON } = await import('@tiptap/y-tiptap')
  const xml = await (await JSZip.loadAsync(await exportDocx(yXmlFragmentToProsemirrorJSON(y.getXmlFragment('content')), null, { title: 'x' }))).file('word/document.xml').async('string')
  assert.match(xml.replace(/<[^>]+>/g, ''), /☑ Ask about a second stall.*☑ Done/)
})
