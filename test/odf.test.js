// OpenDocument (.odt, .ods, .odp): files opened, changed and saved back
// into themselves, with everything else in them as it was.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import JSZip from 'jszip'
import { blankOdf, toPx } from '@commonplace/formats/odf'
import { exportOdt, openOdt, saveOdt, updateFromOdt } from '@commonplace/docs/odt'
import { toMarkdown } from '@commonplace/docs/markdown-out'
import { initSheets, readSheet, sheetList, setCell, styleRange, insertRows, deleteRows, setWidth, addSheet } from '@commonplace/sheets/model'
import { exportOds, openOds, saveOds, updateFromOds, fromOpenFormula, toOpenFormula } from '@commonplace/sheets/ods'
import { slidesApp } from '@commonplace/slides'
import { slideIds, readSlide, updateElement, addSlide, duplicateSlide, moveSlide, deleteElement } from '@commonplace/slides/model'
import { exportOdp, openOdp, saveOdp } from '@commonplace/slides/odp'

const t = (text, marks) => ({ type: 'text', text, ...(marks ? { marks } : {}) })
const p = (...content) => ({ type: 'paragraph', content })
const copy = (d) => { const c = new Y.Doc(); Y.applyUpdate(c, Y.encodeStateAsUpdate(d)); return c }
const part = async (bytes, path = 'content.xml') => (await JSZip.loadAsync(bytes)).file(path)?.async('string')
const opened = async (open, bytes) => { const d = new Y.Doc(); const r = await open(d, bytes); return Object.assign(d, { left: r.left }) }
const texts = (n, out = []) => { for (const k of n.toArray()) { if (k instanceof Y.XmlText) out.push(k); else if (k.toArray) texts(k, out) } return out }
const wordsAt = (doc, words) => texts(doc.getXmlFragment('content')).find((x) => x.toDelta().map((d) => d.insert).join('').includes(words))

const ODT = `<office:automatic-styles><style:style style:name="P1" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:text-align="center"/></style:style><style:style style:name="T1" style:family="text"><style:text-properties fo:font-weight="bold" fo:letter-spacing="0.05cm"/></style:style><text:list-style style:name="L1"><text:list-level-style-number text:level="1" style:num-format="1"/><text:list-level-style-bullet text:level="2" text:bullet-char="•"/></text:list-style></office:automatic-styles>
<office:body><office:text><text:sequence-decls><text:sequence-decl text:display-outline-level="0" text:name="Table"/></text:sequence-decls>
<text:h text:style-name="Heading_20_1" text:outline-level="1">Harvest</text:h>
<text:p text:style-name="P1">Kale is <text:bookmark text:name="here"/><text:span text:style-name="T1">very</text:span> good<text:s text:c="2"/>raw<office:annotation office:name="c1"><dc:creator>Sam</dc:creator><text:p>Really?</text:p></office:annotation>.</text:p>
<text:list text:style-name="L1"><text:list-item><text:p>One</text:p><text:list><text:list-item><text:p>Inner</text:p></text:list-item></text:list></text:list-item><text:list-item><text:p>Two</text:p></text:list-item></text:list>
<text:section text:name="Aside"><text:p>Page <text:page-number>4</text:page-number> of the plan</text:p></text:section>
<table:table table:name="T"><table:table-column table:number-columns-repeated="2"/><table:table-row><table:table-cell><text:p>a</text:p></table:table-cell><table:table-cell table:protected="true"><text:p>b</text:p></table:table-cell></table:table-row></table:table>
<text:p/></office:text></office:body>`
const STYLES = '<office:styles><style:style style:name="Standard" style:family="paragraph"><style:text-properties fo:font-family="Georgia" fo:font-size="11pt"/></style:style><style:style style:name="Heading_20_1" style:display-name="Heading 1" style:family="paragraph" style:parent-style-name="Standard" style:default-outline-level="1"><style:text-properties fo:font-size="20pt"/></style:style></office:styles><office:automatic-styles><style:page-layout style:name="PL"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin="2cm"/></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="PL"/></office:master-styles>'

test('.odt in place: only what changed is written', async () => {
  const bytes = await blankOdf('odt', { content: ODT, styles: STYLES })
  const base = await opened(openOdt, bytes)
  assert.deepEqual(base.left, ['comments'])
  assert.equal(base.getMap('page').get('setup').size, 'a4')
  assert.equal(await saveOdt(bytes, base, copy(base)), bytes, 'nothing changed: the same file')

  const now = copy(base)
  wordsAt(now, 'Kale').insert(4, ' (red)')
  const inner = wordsAt(now, 'Inner')
  inner.format(0, 5, { italic: {} })
  const xml = await part(await saveOdt(bytes, base, now))
  const was = await part(bytes)
  assert.match(xml, /Kale \(red\) is <text:bookmark text:name="here"\/><text:span text:style-name="T1">very<\/text:span> good/, 'a bookmark and a style around words stay')
  assert.match(xml, /<dc:creator>Sam<\/dc:creator>/, 'so do comments')
  assert.match(xml, /<text:p><text:span text:style-name="cp1">Inner<\/text:span><\/text:p>/)
  for (const same of ['<text:h text:style-name="Heading_20_1" text:outline-level="1">Harvest</text:h>', '<text:section text:name="Aside"><text:p>Page <text:page-number>4</text:page-number> of the plan</text:p></text:section>', was.slice(was.indexOf('<table:table '), was.indexOf('</table:table>'))]) assert.ok(xml.includes(same), 'the rest is letter for letter what it was')
})

test('.odt in place: new things, and things put elsewhere', async () => {
  const bytes = await blankOdf('odt', { content: ODT, styles: STYLES })
  const base = await opened(openOdt, bytes)
  const now = copy(base)
  const frag = now.getXmlFragment('content')
  const list = frag.toArray().find((n) => n.nodeName === 'orderedList')
  const item = new Y.XmlElement('listItem')
  const line = new Y.XmlElement('paragraph')
  line.insert(0, [new Y.XmlText('Three')])
  item.insert(0, [line])
  list.push([item])
  const heading = frag.get(0).clone()
  frag.delete(0, 1)
  frag.insert(1, [heading])
  const saved = await saveOdt(bytes, base, now)
  const xml = await part(saved)
  assert.match(xml, /<text:list-item><text:p>Two<\/text:p><\/text:list-item><text:list-item><text:p>Three<\/text:p><\/text:list-item><\/text:list>/, 'a new item is in the list there was')
  assert.ok(xml.indexOf('sequence-decls') < xml.indexOf('Kale') && xml.indexOf('Kale') < xml.indexOf('Harvest'))
  const again = await opened(openOdt, saved)
  const caught = copy(base)
  await updateFromOdt(caught, saved)
  assert.equal(caught.getXmlFragment('content').toString(), again.getXmlFragment('content').toString(), 'an open file is brought up to date with it')
})

test('.odt: a new file says what the document does', async () => {
  const json = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [t('Plan')] },
      { type: 'paragraph', attrs: { textAlign: 'center' }, content: [t('Bold', [{ type: 'bold' }]), t(' and '), t('red', [{ type: 'italic' }, { type: 'textStyle', attrs: { color: '#c00000' } }]), t(' '), t('link', [{ type: 'link', attrs: { href: 'https://example.com' } }])] },
      { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('Tomatoes')), { type: 'orderedList', content: [{ type: 'listItem', content: [p(t('Roma'))] }] }] }] },
      { type: 'pageBreak' },
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p(t('Kale'))] }, { type: 'tableCell', content: [p(t('4'))] }] }] },
      { type: 'blockMath', attrs: { latex: '\\frac{a}{b}' } },
      p(t('a  b\tc'), { type: 'footnote', attrs: { text: 'A note' } })
    ]
  }
  const bytes = await exportOdt(json, { size: 'a4', orientation: 'landscape', margins: { top: 1, right: 0.5, bottom: 1, left: 0.5 }, header: '', footer: 'Page {page}' }, { title: 'Plan' })
  const zip = await JSZip.loadAsync(bytes)
  assert.equal(Object.keys(zip.files)[0], 'mimetype', 'the kind of file comes first, so other apps know it')
  assert.match(await part(bytes, 'META-INF/manifest.xml'), /Formula 1\/content\.xml/)
  const d = await opened(openOdt, bytes)
  const { size, orientation, margins, footer } = d.getMap('page').get('setup')
  assert.deepEqual({ size, orientation, margins, footer }, { size: 'a4', orientation: 'landscape', margins: { top: 1, right: 0.5, bottom: 1, left: 0.5 }, footer: 'Page {page}' })
  const md = toMarkdown(d.getXmlFragment('content'))
  for (const said of ['## Plan', '**Bold** and *', '[link](https://example.com)', '- Tomatoes', '1. Roma', '| Kale', '\\frac{a}{b}', 'A note']) assert.ok(md.includes(said), `${said} in ${md}`)
  assert.match(d.getXmlFragment('content').toString(), /<pagebreak>|<pageBreak>/i)
})

test('files of another kind are refused in plain words', async () => {
  await assert.rejects(openOdt(new Y.Doc(), Buffer.from('not a zip')), /isn’t an OpenDocument text file/)
  await assert.rejects(openOdt(new Y.Doc(), await blankOdf('ods', { content: '<office:body><office:spreadsheet/></office:body>' })), /isn’t an OpenDocument text file/)
  assert.equal(Math.round(toPx('2.54cm')), 96)
  assert.equal(Math.round(toPx('72pt')), 96)
})

const ODS = `<office:automatic-styles><number:date-style style:name="N1"><number:day/><number:text>.</number:text><number:month number:style="long"/><number:text>.</number:text><number:year number:style="long"/></number:date-style><style:style style:name="ce1" style:family="table-cell" style:data-style-name="N1"><style:table-cell-properties fo:border="1pt solid #000000"/></style:style></office:automatic-styles>
<office:body><office:spreadsheet><table:table table:name="Crops"><table:table-column table:number-columns-repeated="1024"/>
<table:table-row><table:table-cell office:value-type="string"><text:p>Item</text:p><office:annotation><text:p>Hi</text:p></office:annotation></table:table-cell><table:table-cell table:number-columns-repeated="3" office:value-type="float" office:value="7"><text:p>7</text:p></table:table-cell><table:table-cell table:style-name="ce1" office:value-type="date" office:date-value="2026-05-01"><text:p>1.05.2026</text:p></table:table-cell><table:table-cell table:number-columns-repeated="1019"/></table:table-row>
<table:table-row table:number-rows-repeated="4"><table:table-cell office:value-type="float" office:value="2"><text:p>2</text:p></table:table-cell><table:table-cell table:number-columns-repeated="1023"/></table:table-row>
<table:table-row><table:table-cell table:formula="of:=SUM([.A2:.A5])" office:value-type="float" office:value="8"><text:p>8</text:p></table:table-cell><table:table-cell table:number-columns-repeated="1023"/></table:table-row>
<table:table-row table:number-rows-repeated="1048570"><table:table-cell table:number-columns-repeated="1024"/></table:table-row></table:table>
<table:named-expressions><table:named-range table:name="Total" table:base-cell-address="$Crops.$A$1" table:cell-range-address="$Crops.$A$6"/></table:named-expressions></office:spreadsheet></office:body>`
const count = (xml, what) => [...xml.matchAll(new RegExp(`<table:table-${what}\\b[^>]*>`, 'g'))].reduce((n, m) => n + Number(/repeated="(\d+)"/.exec(m[0])?.[1] || 1), 0)

test('.ods in place: one cell among many that repeat', async () => {
  const bytes = await blankOdf('ods', { content: ODS })
  const base = await opened(openOds, bytes)
  const id = sheetList(base)[0].id
  const s = readSheet(base, id)
  assert.equal(s.get(0, 2).value, 7)
  assert.equal(s.get(0, 4).text, '1.05.2026')
  assert.equal(s.get(5, 0).value, 8)
  assert.equal(await saveOds(bytes, base, copy(base)), bytes)

  const now = copy(base)
  setCell(now, id, 0, 2, '9')
  setCell(now, id, 2, 0, '10')
  const xml = await part(await saveOds(bytes, base, now))
  assert.match(xml, /<table:table-cell office:value-type="float" office:value="7"><text:p>7<\/text:p><\/table:table-cell><table:table-cell office:value-type="float" office:value="9"><text:p>9<\/text:p><\/table:table-cell><table:table-cell office:value-type="float" office:value="7">/)
  assert.match(xml, /<office:annotation>/)
  assert.match(xml, /formula="of:=SUM\(\[\.A2:\.A5\]\)"[^>]*office:value="16"|office:value="16"[^>]*formula="of:=SUM\(\[\.A2:\.A5\]\)"/, 'and what’s worked out from it')
  assert.equal(count(xml, 'row'), 1048576, 'a sheet is still as long as it was')
})

test('.ods in place: rows that move take what points at them along', async () => {
  const bytes = await blankOdf('ods', { content: ODS })
  const base = await opened(openOds, bytes)
  const id = sheetList(base)[0].id
  const now = copy(base)
  insertRows(now, id, 2, 2)
  deleteRows(now, id, 0, 1)
  setWidth(now, id, 1, 200)
  addSheet(now, { name: 'More' })
  const saved = await saveOds(bytes, base, now)
  const xml = await part(saved)
  assert.match(xml, /of:=SUM\(\[\.A1:\.A6\]\)/)
  assert.match(xml, /cell-range-address="\$Crops\.\$A\$7"/)
  assert.equal(count(xml.slice(0, xml.indexOf('</table:table>')), 'row'), 1048576)
  const again = await opened(openOds, saved)
  assert.deepEqual(sheetList(again).map((x) => x.name), ['Crops', 'More'])
  assert.equal(readSheet(again, sheetList(again)[0].id).get(6, 0).value, 8)
  await updateFromOds(base, saved)
  assert.equal(readSheet(base, id).get(6, 0).input, '=SUM(A1:A6)')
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
  styleRange(a, id, { r0: 1, c0: 1, r1: 1, c1: 1 }, { nf: 'currency', dp: 2 })
  const b = await opened(openOds, await exportOds(a))
  const s = readSheet(b, sheetList(b)[0].id)
  assert.equal(s.get(0, 0).text, 'Item')
  assert.deepEqual(s.get(0, 0).style, { b: true, bg: '#ffeecc', al: 'center' })
  assert.equal(s.get(1, 1).value, 3.5)
  assert.equal(s.get(1, 1).text, '$3.50')
  assert.equal(s.get(2, 1).value, true)
  assert.equal(s.get(3, 1).input, '=B2*2')
  assert.equal(s.get(3, 1).value, 7)
  assert.equal(s.get(4, 0).text, '=not a formula', 'text that looks like a formula stays text')
})

const ODP = `<office:automatic-styles><style:style style:name="dp1" style:family="drawing-page"><style:drawing-page-properties draw:fill="solid" draw:fill-color="#fbfbf9"/></style:style><style:style style:name="gr1" style:family="graphic"><style:graphic-properties draw:fill="solid" draw:fill-color="#3366cc" draw:stroke="none" draw:shadow="visible"/></style:style><style:style style:name="T1" style:family="text"><style:text-properties fo:font-size="24pt" fo:font-style="italic"/></style:style></office:automatic-styles>
<office:body><office:presentation><draw:page draw:name="page1" draw:style-name="dp1" draw:master-page-name="Default"><draw:frame draw:id="a" svg:x="2cm" svg:y="1cm" svg:width="20cm" svg:height="3cm"><draw:text-box><text:p><text:span text:style-name="T1">Hello there</text:span></text:p></draw:text-box></draw:frame><draw:custom-shape draw:id="b" draw:style-name="gr1" svg:x="5cm" svg:y="6cm" svg:width="4cm" svg:height="4cm"><text:p/><draw:enhanced-geometry svg:viewBox="0 0 21600 21600" draw:type="my-arrow" draw:modifiers="10800" draw:enhanced-path="M 0 0 L ?f0 0 21600 $0 0 21600 Z N"><draw:equation draw:name="f0" draw:formula="$0 *3/2"/></draw:enhanced-geometry></draw:custom-shape><draw:frame svg:x="1cm" svg:y="11cm" svg:width="8cm" svg:height="4cm"><table:table><table:table-column/><table:table-row><table:table-cell><text:p>Tea</text:p></table:table-cell></table:table-row></table:table></draw:frame><anim:par><anim:par smil:targetElement="b"/><anim:par smil:targetElement="a"/></anim:par></draw:page><draw:page draw:name="page2" draw:master-page-name="Default"/></office:presentation></office:body>`
const ODPSTYLES = '<office:automatic-styles><style:page-layout style:name="PM"><style:page-layout-properties fo:page-width="28cm" fo:page-height="15.75cm"/></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Default" style:page-layout-name="PM"/></office:master-styles>'

test('.odp in place: a box moved, words changed, slides put in another order', async () => {
  const bytes = await blankOdf('odp', { content: ODP, styles: ODPSTYLES })
  const base = await opened(openOdp, bytes)
  assert.deepEqual(base.left, ['tables', 'animations'])
  assert.equal(await saveOdp(bytes, base, copy(base)), bytes)
  const [one] = slideIds(base)
  const boxes = readSlide(base, one).elements
  assert.equal(boxes[1].path, 'M0 0L750 0L1000 500L0 1000Z', 'a shape’s formulas are worked out')
  assert.equal(boxes[2].rows[0][0], 'Tea')

  const now = copy(base)
  updateElement(now, one, boxes[1].id, { x: boxes[1].x + 96, fill: '#ff0000' })
  texts(readSlide(now, one).elements[0].text)[0].insert(5, ' you')
  const xml = await part(await saveOdp(bytes, base, now))
  assert.match(xml, /<text:span text:style-name="T1">Hello you there<\/text:span>/)
  assert.match(xml, /draw:id="b" draw:style-name="cp1" svg:x="7\.8cm" svg:y="6cm"/)
  assert.match(xml, /style:name="cp1"[^>]*><style:graphic-properties[^>]*draw:fill-color="#ff0000"[^>]*draw:shadow="visible"/)

  const more = copy(base)
  duplicateSlide(more, one)
  const made = addSlide(more, { layout: 'title' })
  moveSlide(more, made, 0)
  deleteElement(more, one, boxes[1].id)
  const saved = await saveOdp(bytes, base, more)
  const again = await opened(openOdp, saved)
  assert.deepEqual(slideIds(again).map((id) => readSlide(again, id).elements.length), [2, 2, 3, 0])
  const pages = (await part(saved)).split('<draw:page ')
  assert.doesNotMatch(pages[2], /targetElement="b"/, 'what moved a box goes with it')
  assert.match(pages[2], /targetElement="a"/)
})

test('.odp: slides, their boxes and text, and notes', async () => {
  const a = new Y.Doc()
  slidesApp.templates[1].build(a)
  const b = await opened(openOdp, await exportOdp(a, { title: 'Deck' }))
  assert.equal(slideIds(b).length, slideIds(a).length)
  const boxes = (doc) => [...doc.getMap('slideData').get(doc.getArray('slides').get(1)).get('elements').values()]
    .map((e) => [e.get('type'), e.get('x'), e.get('y'), e.get('w'), e.get('h'), e.get('size'), e.get('text')?.toString().replace(/<[^>]+>/g, '')])
    .sort((x, y) => x[2] - y[2])
  assert.deepEqual(boxes(b), boxes(a))
})
