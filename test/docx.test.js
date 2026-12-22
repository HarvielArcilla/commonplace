// Word files saved in place: what's edited changes, and nothing else does.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import * as Y from 'yjs'
import { openDocx, saveDocx, updateFromDocx } from '@commonplace/docs/docx'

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
  now.transact(() => change(frag))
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

test('what isn’t shown is said, and stays; tracked changes read as accepted', async () => {
  const body = P(R('Kept ') + '<w:del w:id="5" w:author="Sam"><w:r><w:delText>gone</w:delText></w:r></w:del><w:ins w:id="6" w:author="Sam">' + R('new') + '</w:ins>')
  const { left, xml, base } = await edited(body, (f) => text(f.get(0)).insert(0, 'I '))
  assert.equal(base.getXmlFragment('content').get(0).get(0).toString(), 'Kept new')
  assert.match(left.join(), /tracked changes/)
  assert.ok(xml.includes('<w:delText>gone</w:delText>') && xml.includes('w:id="6"'))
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
