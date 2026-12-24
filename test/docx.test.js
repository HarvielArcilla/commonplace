// Word files saved in place: what's edited changes, and nothing else does.
import { readThreads, addThread, reply, setResolved } from '@commonplace/core/threads'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import * as Y from 'yjs'
import { flatten } from '../packages/docs/src/units.js'
import { openDocx, saveDocx, updateFromDocx, exportDocx } from '@commonplace/docs/docx'

const P = (inner, pPr = '') => `<w:p w:rsidR="00AB12CD">${pPr}${inner}</w:p>`
const R = (text, rPr = '') => `<w:r>${rPr && `<w:rPr>${rPr}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`
const TOC = P('<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> TOC </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>' + R('Soil 1')) + P(R('Water 2')) + P('<w:r><w:fldChar w:fldCharType="end"/></w:r>')
const TABLE = `<w:tbl><w:tblPr><w:tblStyle w:val="Fancy"/></w:tblPr><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="6000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/><w:shd w:val="clear" w:fill="ABCDEF"/></w:tcPr>${P(R('Item'))}</w:tc><w:tc>${P(R('Cost'))}</w:tc></w:tr></w:tbl>`

async function word (body) {
  const zip = new JSZip()
  const pkg = 'http://schemas.openxmlformats.org/package/2006'
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  zip.file('[Content_Types].xml', `<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>`)
  zip.file('_rels/.rels', `<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="word/document.xml"/></Relationships>`)
  zip.file('word/document.xml', `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${rel}"><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`)
  zip.file('custom/thing.bin', Buffer.from([1, 2, 3]))
  return zip.generateAsync({ type: 'nodebuffer' })
}

async function edited (body, change) {
  const bytes = await word(body)
  const base = new Y.Doc()
  const { left } = await openDocx(base, bytes)
  const now = new Y.Doc()
  Y.applyUpdate(now, Y.encodeStateAsUpdate(base))
  const frag = now.getXmlFragment('content')
  now.transact(() => change(frag, now))
  const out = await saveDocx(bytes, base, now)
  const zip = await JSZip.loadAsync(out)
  return { bytes, base, now, out, left, zip, xml: await zip.file('word/document.xml').async('string') }
}
const text = (el) => { const t = el.get(0); return t }

test('a Word file nobody edits is the same file', async () => {
  const { bytes, out } = await edited(P(R('One')) + TOC + TABLE + P(R('Two')), () => {})
  assert.equal(out, bytes)
})

test('an edit changes its run, and keeps what else is set on it', async () => {
  const odd = '<w:rFonts w:ascii="Odd"/><w:spacing w:val="20"/><w:lang w:val="fr-FR"/>'
  const first = P(R('Leave me', '<w:kern w:val="3"/>'))
  const body = first + P('<w:bookmarkStart w:id="1" w:name="here"/>' + R('Two hours', odd) + '<w:bookmarkEnd w:id="1"/>' + R(' of sun')) + P(R('Last'))
  const { xml, zip } = await edited(body, (f) => text(f.get(1)).insert(3, ' whole'))
  assert.ok(xml.includes(first))
  assert.ok(xml.includes(`<w:bookmarkStart w:id="1" w:name="here"/><w:r><w:rPr>${odd}</w:rPr><w:t xml:space="preserve">Two whole hours</w:t></w:r><w:bookmarkEnd w:id="1"/>${R(' of sun')}`))
  assert.deepEqual([...await zip.file('custom/thing.bin').async('nodebuffer')], [1, 2, 3])

  // Bold on some of it splits the run.
  const b = await edited(body, (f) => text(f.get(1)).format(0, 3, { bold: {} }))
  assert.match(b.xml, /<w:rFonts w:ascii="Odd"\/><w:b\/><w:bCs\/><w:spacing w:val="20"\/><w:lang w:val="fr-FR"\/><\/w:rPr><w:t xml:space="preserve">Two<\/w:t>/)
})

test('deleting part of a field, or a section’s last paragraph, leaves a sound file', async () => {
  const toc = await edited(TOC + P(R('After')), (f) => f.delete(0, 1))
  assert.ok(!toc.xml.includes('fldChar'))
  assert.ok(toc.xml.includes('Water 2'))
  const sect = '<w:sectPr><w:type w:val="nextPage"/></w:sectPr>'
  const s = await edited(P(R('End'), `<w:pPr>${sect}</w:pPr>`) + P(R('Next')), (f) => f.delete(0, 1))
  assert.ok(s.xml.includes(sect) && !s.xml.includes('End<'))
})

test('tables keep their look when cells, rows and columns change', async () => {
  const cell = await edited(P(R('x')) + TABLE + P(R('y')), (f) => text(f.get(1).get(0).get(1).get(0)).insert(4, 's'))
  assert.ok(cell.xml.includes('Costs') && cell.xml.includes('w:fill="ABCDEF"'))
  const row = await edited(P(R('x')) + TABLE + P(R('y')), (f) => { const t = f.get(1); const r = t.get(0).clone(); t.insert(1, [r]) })
  assert.equal(row.xml.match(/<w:tr>/g).length, 2)
  assert.equal(row.xml.match(/ABCDEF/g).length, 2)
  assert.ok(row.xml.includes('<w:tblStyle w:val="Fancy"/>'))
  const col = await edited(P(R('x')) + TABLE + P(R('y')), (f) => f.get(1).get(0).delete(1, 1))
  assert.match(col.xml, /<w:tblGrid><w:gridCol w:w="9000"\/><\/w:tblGrid>/)
})

test('tracked changes show as suggestions, and are answered in the file', async () => {
  const by = 'w:author="Sam" w:date="2026-01-05T10:00:00Z"'
  const body = P(R('Kept ') + `<w:del w:id="5" ${by}><w:r><w:rPr><w:b/></w:rPr><w:delText>gone</w:delText></w:r></w:del><w:ins w:id="6" ${by}>` + R('new') + '</w:ins>') + P(R('Next'))
  const same = await edited(body, () => {})
  assert.deepEqual(same.base.getXmlFragment('content').get(0).get(0).toDelta().map((d) => [d.insert, Object.keys(d.attributes || {}).filter((k) => /ion$/.test(k)).join()]), [['Kept ', ''], ['gone', 'deletion'], ['new', 'insertion']])
  assert.deepEqual([...same.base.getMap('suggestions').values()].map((s) => s.userId), ['name:Sam'])
  assert.deepEqual(same.left, [])
  // Accepted: the words that went are gone, and the new ones are just words.
  const yes = await edited(body, (f) => { const t = text(f.get(0)); t.delete(5, 4); t.format(5, 3, { insertion: null }) })
  assert.match(yes.xml, /<w:t[^>]*>Kept <\/w:t><\/w:r><w:r><w:t[^>]*>new<\/w:t>/)
  assert.doesNotMatch(yes.xml, /<w:(ins|del)\b/)
  // Refused: the other way round.
  const no = await edited(body, (f) => { const t = text(f.get(0)); t.delete(9, 3); t.format(5, 4, { deletion: null }) })
  assert.match(no.xml, /<w:r><w:rPr><w:b\/><\/w:rPr><w:t[^>]*>gone<\/w:t><\/w:r>/)
  assert.doesNotMatch(no.xml, /<w:(ins|del)\b|delText/)
})

test('a suggestion made here is a tracked change there, line breaks too', async () => {
  const { xml, out } = await edited(P(R('One two')) + P(R('Three')), (f, now) => {
    now.getMap('suggestions').set('s1', { userId: 'name:Ana & Co', at: Date.parse('2026-02-03T04:05:06') })
    text(f.get(0)).format(3, 4, { deletion: { id: 's1' } })
    text(f.get(0)).insert(7, ' 2', { deletion: null, insertion: { id: 's1' } })
    text(f.get(0)).insert(9, '\u200b', { insertion: { id: 's2' } })
    text(f.get(1)).insert(0, '\u200b', { insertion: { id: 's2' } })
  })
  assert.match(xml, /<w:del w:id="\d+" w:author="Ana &amp; Co" w:date="2026-02-03T04:05:06Z"><w:r><w:delText xml:space="preserve"> two<\/w:delText><\/w:r><\/w:del><w:ins /)
  assert.match(xml, /<w:p [^>]*><w:pPr><w:rPr><w:ins w:id="\d+" [^>]*\/><\/w:rPr><\/w:pPr>/)
  assert.doesNotMatch(xml, /\u200b/)
  const back = new Y.Doc()
  await openDocx(back, out)
  assert.deepEqual(flatten(back.getXmlFragment('content')).slice(0, 2).map((u) => [Object.keys(u.mark || {}).join(), u.tokens.map((t) => (t.m.ins ? '+' : t.m.del ? '-' : '') + t.key).join('')]), [['ins', 'One- -t-w-o+ +2'], ['', 'Three']])
})

test('comments in a Word file: replied to, resolved, taken away and new', async () => {
  const bytes = await exportDocx({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'The ' }, { type: 'text', text: 'shared tap', marks: [{ type: 'comment', attrs: { id: 'a' } }] }, { type: 'text', text: ' and the ' }, { type: 'text', text: 'shed', marks: [{ type: 'comment', attrs: { id: 'b' } }] }] }] }, {}, {
    review: { suggestions: {}, threads: ['a', 'b'].map((id, i) => ({ id, userId: 'name:Priya Shah', at: 1767600000000 + i * 60000, resolved: false, messages: [{ id: `${id}1`, userId: 'name:Priya Shah', text: `Which one?\nAbout ${id}`, at: 1767600000000 + i * 60000 }] })) }
  })
  const base = new Y.Doc()
  await openDocx(base, bytes)
  const threads = readThreads(base)
  assert.deepEqual(threads.map((t) => [t.quote, t.userId, t.messages.map((m) => m.text)]), [['shared tap', 'name:Priya Shah', ['Which one?\nAbout a']], ['shed', 'name:Priya Shah', ['Which one?\nAbout b']]])
  assert.equal(await saveDocx(bytes, base, base), bytes)
  const now = new Y.Doc()
  Y.applyUpdate(now, Y.encodeStateAsUpdate(base))
  reply(now, threads[0].id, { userId: 'name:Tom Reed', text: 'By the gate' })
  setResolved(now, threads[0].id, true, { userId: 'name:Tom Reed' })
  now.getMap('comments').delete(threads[1].id)
  const t = text(now.getXmlFragment('content').get(0))
  const id = addThread(now, { userId: 'name:Tom Reed', text: 'Is it?' })
  t.format(0, 3, { [`comment--${'x'.repeat(8)}`]: { id } })
  const back = new Y.Doc()
  const out = await saveDocx(bytes, base, now)
  await openDocx(back, out)
  assert.deepEqual(readThreads(back).map((x) => [x.quote, x.resolved, x.messages.map((m) => [m.userId, m.text])]), [
    ['shared tap', true, [['name:Priya Shah', 'Which one?\nAbout a'], ['name:Tom Reed', 'By the gate']]],
    ['The', false, [['name:Tom Reed', 'Is it?']]]
  ])
  const xml = await (await JSZip.loadAsync(out)).file('word/document.xml').async('string')
  for (const kind of ['RangeStart', 'RangeEnd', 'Reference']) assert.equal(xml.match(new RegExp(`<w:comment${kind}\\b`, 'g')).length, 3, 'one for each comment, and none for the one that’s gone')
})

test('a change made to the file elsewhere comes in, around what’s being typed', async () => {
  const { base, now, out } = await edited(P(R('One')) + P(R('Two')) + P(R('Three')), (f) => text(f.get(0)).insert(3, ' more'))
  const live = new Y.Doc()
  Y.applyUpdate(live, Y.encodeStateAsUpdate(base))
  text(live.getXmlFragment('content').get(2)).insert(5, '!')
  const was = Y.encodeStateVector(base)
  await updateFromDocx(base, out)
  Y.applyUpdate(live, Y.encodeStateAsUpdate(base, was))
  assert.deepEqual(live.getXmlFragment('content').toArray().slice(0, 3).map((p) => p.get(0).toString()), ['One more', 'Two', 'Three!'])
  now.destroy()
})

test('a table’s columns keep their widths, to Word and back', async () => {
  const cell = (text, wide) => ({ type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: [wide] }, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
  const json = { type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [cell('Wide', 300), cell('Narrow', 100)] }] }] }
  const bytes = await exportDocx(json, {}, { title: 'T' })
  const ydoc = new Y.Doc()
  await openDocx(ydoc, bytes)
  const [a, b] = ydoc.getXmlFragment('content').toArray().find((n) => n.nodeName === 'table').get(0).toArray().map((c) => c.getAttribute('colwidth')[0])
  assert.ok(Math.abs(a / b - 3) < 0.05, `${a} and ${b}`)
})
