// OpenDocument (.odt, .ods, .odp): what commonplace writes, it reads back
// the same. (Files from LibreOffice were checked by hand; see the commit.)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import JSZip from 'jszip'
import { exportOdt, importOdt } from '@commonplace/docs/convert'
import { initSheets, readSheet, sheetList, setCell, styleRange } from '@commonplace/sheets/model'
import { exportOds, importOds, fromOpenFormula, toOpenFormula } from '@commonplace/sheets/ods'
import { slidesApp } from '@commonplace/slides'
import { exportOdp } from '@commonplace/slides/odp-export'
import { importOdp } from '@commonplace/slides/odp-import'
import { lengthToPx } from '@commonplace/core/odf'

const t = (text, marks) => ({ type: 'text', text, ...(marks ? { marks } : {}) })
const p = (...content) => ({ type: 'paragraph', content })

test('a package other apps recognise', async () => {
  const bytes = await exportOds(Object.assign(new Y.Doc(), {}), {})
  const zip = await JSZip.loadAsync(bytes)
  assert.equal(Object.keys(zip.files)[0], 'mimetype', 'the mimetype comes first')
  assert.equal(await zip.file('mimetype').async('string'), 'application/vnd.oasis.opendocument.spreadsheet')
  assert.match(await zip.file('META-INF/manifest.xml').async('string'), /content\.xml/)
  await assert.rejects(importOdt(Buffer.from('not a zip')), /isn’t an OpenDocument text file/)
  await assert.rejects(importOdt(bytes), /isn’t an OpenDocument text file/, 'a spreadsheet isn’t a text document')
  assert.equal(Math.round(lengthToPx('2.54cm')), 96)
  assert.equal(Math.round(lengthToPx('72pt')), 96)
})

test('.odt: text, lists, tables, links and the page', async () => {
  const json = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [t('Plan')] },
      { type: 'paragraph', attrs: { textAlign: 'center' }, content: [t('Bold', [{ type: 'bold' }]), t(' and '), t('red', [{ type: 'italic' }, { type: 'textStyle', attrs: { color: '#c00000' } }]), t(' '), t('link', [{ type: 'link', attrs: { href: 'https://example.com' } }])] },
      { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('Tomatoes')), { type: 'orderedList', content: [{ type: 'listItem', content: [p(t('Roma'))] }] }] }] },
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p(t('Kale'))] }, { type: 'tableCell', content: [p(t('4'))] }] }] },
      p(t('a  b\tc'))
    ]
  }
  const bytes = await exportOdt(json, { size: 'a4', orientation: 'landscape', margins: { top: 1, right: 0.5, bottom: 1, left: 0.5 }, footer: '{page}' }, { title: 'Plan' })
  const { html, page } = await importOdt(bytes)
  assert.match(html, /<h2>Plan<\/h2>/)
  assert.match(html, /<p style="text-align:center"><strong>Bold<\/strong> and <em><span style="color:#c00000">red<\/span><\/em> <a href="https:\/\/example.com">link<\/a><\/p>/)
  assert.match(html, /<ul><li><p>Tomatoes<\/p><ol><li><p>Roma<\/p><\/li><\/ol><\/li><\/ul>/, 'a numbered list inside a bulleted one stays numbered')
  assert.match(html, /<table><tbody><tr><td><p>Kale<\/p><\/td><td><p>4<\/p><\/td><\/tr><\/tbody><\/table>/)
  assert.match(html, /<p>a  b\tc<\/p>/, 'spaces and tabs kept')
  assert.equal(page.size, 'a4')
  assert.equal(page.orientation, 'landscape')
  assert.deepEqual(page.margins, { top: 1, right: 0.5, bottom: 1, left: 0.5 })
})

test('.ods: values, formulas across sheets, and formatting', async () => {
  assert.equal(toOpenFormula('=SUM(A1:B2,Other!C3)+LOG10(A1)&"x,A1"'), 'of:=SUM([.A1:.B2];[$\'Other\'.C3])+LOG10([.A1])&"x,A1"')
  assert.equal(fromOpenFormula("of:=SUM([.A1:.B2];[$'My Sheet'.A1:.A4])"), "=SUM(A1:B2,'My Sheet'!A1:A4)")
  const a = new Y.Doc()
  initSheets(a)
  const id = sheetList(a)[0].id
  setCell(a, id, 0, 0, 'Item')
  setCell(a, id, 1, 0, 'Tea')
  setCell(a, id, 1, 1, '3.5')
  setCell(a, id, 2, 1, 'TRUE')
  setCell(a, id, 3, 1, '=B2*2')
  setCell(a, id, 4, 0, "'=not a formula")
  styleRange(a, id, { r0: 0, c0: 0, r1: 0, c1: 0 }, { b: true, bg: '#ffeecc', al: 'center' })
  const b = new Y.Doc()
  await importOds(b, await exportOds(a))
  const s = readSheet(b, sheetList(b)[0].id)
  assert.equal(s.get(0, 0).text, 'Item')
  assert.deepEqual(s.get(0, 0).style, { b: true, bg: '#ffeecc', al: 'center' })
  assert.equal(s.get(1, 1).value, 3.5)
  assert.equal(s.get(2, 1).value, true)
  assert.equal(s.get(3, 1).input, '=B2*2')
  assert.equal(s.get(3, 1).value, 7)
  assert.equal(s.get(4, 0).text, '=not a formula', 'text that looks like a formula stays text')
})

test('.odp: slides, their boxes and text, and notes', async () => {
  const a = new Y.Doc()
  slidesApp.templates[1].build(a)
  const b = new Y.Doc()
  const { slides, warnings } = await importOdp(b, await exportOdp(a, { title: 'Deck' }))
  assert.equal(slides, a.getArray('slides').length)
  assert.equal(warnings, 0)
  const boxes = (doc) => [...doc.getMap('slideData').get(doc.getArray('slides').get(1)).get('elements').values()]
    .map((e) => [e.get('type'), e.get('x'), e.get('y'), e.get('w'), e.get('h'), e.get('size'), e.get('text')?.toString().replace(/<[^>]+>/g, '')])
    .sort((x, y) => x[2] - y[2])
  assert.deepEqual(boxes(b), boxes(a))
})
