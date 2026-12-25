// commonDocs: how kinds of paragraph look, and how far apart lines are, in
// Word and OpenDocument files too.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import JSZip from 'jszip'
import { exportDocx, openDocx, saveDocx } from '@commonplace/docs/docx'
import { exportOdt, openOdt, saveOdt } from '@commonplace/docs/odt'
import { DEFAULT_LOOK, LOOKS, looksChanged, normalizeLook, readLook, setLook } from '@commonplace/docs/page'

const text = (t, marks) => ({ type: 'text', text: t, ...(marks ? { marks } : {}) })
const DOC = { type: 'doc', content: [
  { type: 'heading', attrs: { level: 1 }, content: [text('Plan')] },
  { type: 'paragraph', content: [text('One '), text('two', [{ type: 'textStyle', attrs: { fontFamily: 'Arial' } }])] },
  { type: 'paragraph', attrs: { lineSpacing: 2 }, content: [text('Wide apart')] }
] }
const copy = (d) => { const n = new Y.Doc(); Y.applyUpdate(n, Y.encodeStateAsUpdate(d)); return n }
const opened = async (open, bytes) => { const d = new Y.Doc(); await open(d, bytes); return d }
const para = (d, i) => d.getXmlFragment('content').get(i)
const words = (d, i) => para(d, i).toArray().flatMap((t) => t.toDelta()).map((x) => [x.insert, x.attributes?.textStyle?.fontFamily ?? null])
const KINDS = [['docx', exportDocx, openDocx, saveDocx], ['odt', exportOdt, openOdt, saveOdt]]

test('a look is kept within what can be drawn', () => {
  const l = normalizeLook({ p: { font: 'A"<b>', size: 1e9, line: NaN, color: 'red' }, h1: 5 })
  assert.deepEqual([l.p.font, l.p.size, l.p.line, l.p.color], ['Ab', 400, 1.25, ''])
  assert.deepEqual(l.h1, normalizeLook(DEFAULT_LOOK).h1)
  assert.deepEqual(looksChanged(l, { ...l, h2: { ...l.h2, after: 9 } }), [{ k: 'h2', words: false }])
  assert.deepEqual(looksChanged(l, null), [])
  for (const x of LOOKS) assert.deepEqual(normalizeLook(x.look), x.look.p.color === '' ? normalizeLook(x.look) : x.look)
})

for (const [kind, make, open, save] of KINDS) {
  test(`.${kind}: line spacing is read, kept and changed in place`, async () => {
    const bytes = await make(DOC, null, {})
    const base = await opened(open, bytes)
    assert.deepEqual([0, 1, 2].map((i) => para(base, i).getAttribute('lineSpacing') ?? null), [null, null, 2])
    assert.equal(await save(bytes, base, copy(base)), bytes)
    const now = copy(base)
    para(now, 1).setAttribute('lineSpacing', 1.5)
    para(now, 2).removeAttribute('lineSpacing')
    const again = await opened(open, await save(bytes, base, now))
    assert.deepEqual([0, 1, 2].map((i) => para(again, i).getAttribute('lineSpacing') ?? null), [null, 1.5, null])
  })

  test(`.${kind}: a document given another look says so in its styles`, async () => {
    const bytes = await make(DOC, null, {})
    const base = await opened(open, bytes)
    const now = copy(base)
    const want = LOOKS.find((x) => x.id === 'modern').look
    setLook(now, want)
    const saved = await save(bytes, base, now)
    const again = await opened(open, saved)
    assert.deepEqual(looksChanged(want, readLook(again)), [])
    // (Words that had a font of their own keep it, and the rest have none.)
    assert.deepEqual(words(again, 1), words(base, 1))
    // Only the headings.
    const next = copy(again)
    setLook(next, { ...want, h2: { ...want.h2, italic: true, before: 30 } })
    const third = await opened(open, await save(saved, again, next))
    assert.deepEqual(looksChanged(readLook(next), readLook(third)), [])
    assert.deepEqual(looksChanged(want, readLook(third)).map((x) => x.k), ['h2'])
  })
}

test('.docx: words that repeat what the style said follow it when it changes', async () => {
  const zip = await JSZip.loadAsync(await exportDocx({ type: 'doc', content: [{ type: 'paragraph', content: [text('Plain')] }] }, null, {}))
  const xml = await zip.file('word/document.xml').async('string')
  zip.file('word/document.xml', xml.replace(/<w:r><w:t/, '<w:r><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/><w:sz w:val="24"/></w:rPr><w:t'))
  const bytes = await zip.generateAsync({ type: 'nodebuffer' })
  const base = await opened(openDocx, bytes)
  const now = copy(base)
  setLook(now, LOOKS.find((x) => x.id === 'modern').look)
  const again = await opened(openDocx, await saveDocx(bytes, base, now))
  assert.deepEqual(words(again, 0), [['Plain', null]])
})
