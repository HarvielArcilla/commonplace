import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { exportDocx, openDocx } from '@commonplace/docs/convert'
import { yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap'
import { readPage } from '@commonplace/docs/page'
import { computeBreaks } from '@commonplace/docs/pagination'
import { pageGeometry, normalizePage } from '@commonplace/docs/page'

// 1x1 transparent PNG
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='

const sample = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1, textAlign: 'center' }, content: [{ type: 'text', text: 'Quarterly notes' }] },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Bold', marks: [{ type: 'bold' }] },
        { type: 'text', text: ' and ' },
        { type: 'text', text: 'a link', marks: [{ type: 'link', attrs: { href: 'https://example.com' } }] },
        { type: 'text', text: ' and ' },
        { type: 'text', text: 'red 14pt', marks: [{ type: 'textStyle', attrs: { color: '#b4532a', fontSize: '14pt', fontFamily: 'Arial, sans-serif' } }] },
        { type: 'text', text: ' and math ' },
        { type: 'inlineMath', attrs: { latex: 'E = mc^2' } }
      ]
    },
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'first point' }] }] }] },
    { type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'step one' }] }] }] },
    { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Name' }] }] }, { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Value' }] }] }] }] },
    { type: 'image', attrs: { src: PNG, alt: 'dot' } },
    { type: 'pageBreak' },
    { type: 'blockMath', attrs: { latex: '\\int_0^1 x\\,dx' } }
  ]
}

test('docx export then import keeps structure and page setup', async () => {
  const setup = normalizePage({ size: 'a4', orientation: 'landscape', margins: { top: 0.5, right: 0.75, bottom: 0.5, left: 0.75 }, pageNumbers: true })
  const buf = await exportDocx(sample, setup, { title: 'Quarterly notes' })
  assert.ok(buf.length > 1000)
  const ydoc = new Y.Doc()
  await openDocx(ydoc, buf)
  const page = readPage(ydoc)
  const { content } = yXmlFragmentToProsemirrorJSON(ydoc.getXmlFragment('content'))
  assert.deepEqual(content.map((n) => n.type), ['heading', 'paragraph', 'bulletList', 'orderedList', 'table', 'image', 'pageBreak', 'blockMath', 'paragraph'])
  assert.equal(content[0].attrs.textAlign, 'center')
  const words = content[1].content
  assert.deepEqual(words[0].marks, [{ type: 'bold' }].map((m) => ({ ...m, ...(words[0].marks[0].attrs ? { attrs: words[0].marks[0].attrs } : {}) })))
  assert.equal(words[2].marks.find((m) => m.type === 'link').attrs.href, 'https://example.com')
  assert.deepEqual(words[4].marks.map((m) => [m.type, m.attrs.color, m.attrs.fontSize]), [['textStyle', '#b4532a', '14pt']])
  assert.match(words.at(-1).attrs.latex, /mc\^\{2\}/)
  assert.match(content[5].attrs.src, /^data:image\/png;base64,/)
  assert.equal(page.size, 'a4')
  assert.equal(page.orientation, 'landscape')
  assert.equal(page.margins.top, 0.5)
  assert.equal(page.margins.left, 0.75)
  assert.equal(page.pageNumbers, true)
})

test('docx export keeps indents and uses the editor\'s default fonts', async () => {
  const JSZip = (await import('jszip')).default
  const doc = { type: 'doc', content: [{ type: 'paragraph', attrs: { indent: 2, firstLine: 1 }, content: [{ type: 'text', text: 'Indented' }] }, { type: 'codeBlock', content: [{ type: 'text', text: 'x = 1' }] }] }
  const xml = await (await JSZip.loadAsync(await exportDocx(doc, normalizePage({})))).file('word/document.xml').async('string')
  assert.match(xml, /<w:ind w:firstLine="720" w:left="1440"\/>/)
  assert.match(xml, /<w:pStyle w:val="Code"\/>/)
})

test('pagination: blocks move whole, paragraphs split by line, with widow and orphan control', () => {
  const geo = pageGeometry({ size: 'letter', margins: { top: 1, right: 1, bottom: 1, left: 1 } })
  assert.equal(geo.contentHeight, 864) // 11in - 2in, at 96 px per inch
  const stride = geo.height + geo.gap
  const lines = (top, n, h = 24) => Array.from({ length: n }, (_, i) => ({ top: top + i * h, bottom: top + (i + 1) * h }))

  // An image that doesn't fit moves to the next page whole.
  let r = computeBreaks([{ top: 0, bottom: 800 }, { top: 810, bottom: 1000 }], geo)
  assert.equal(r.pages, 2)
  assert.deepEqual(r.breaks, [{ unit: 1, height: stride - 810 }])

  // A long paragraph splits at the first line that doesn't fit.
  r = computeBreaks([{ top: 0, bottom: 700 }, { top: 710, bottom: 710 + 20 * 24, lines: lines(710, 20) }], geo)
  // lines 0..5 fit (710 + 6*24 = 854 <= 864); line 6 starts the next page
  assert.deepEqual(r.breaks, [{ unit: 1, line: 6, height: stride - (710 + 6 * 24) }])
  assert.equal(r.pages, 2)

  // Orphan: only one line would stay behind, so the whole paragraph moves.
  r = computeBreaks([{ top: 0, bottom: 830 }, { top: 840, bottom: 840 + 5 * 24, lines: lines(840, 5) }], geo)
  assert.deepEqual(r.breaks, [{ unit: 1, height: stride - 840 }])

  // Widow: only the last line would move, so the last two move together.
  r = computeBreaks([{ top: 0, bottom: 700 }, { top: 744, bottom: 744 + 6 * 24, lines: lines(744, 6) }], geo)
  // natural fit is lines 0..4 (744+5*24=864); line 5 alone would be a widow
  assert.deepEqual(r.breaks, [{ unit: 1, line: 4, height: stride - (744 + 4 * 24) }])

  // A manual page break starts a new page.
  r = computeBreaks([{ top: 0, bottom: 40 }, { top: 50, bottom: 50, forced: true }, { top: 60, bottom: 90 }], geo)
  assert.deepEqual(r.breaks, [{ unit: 2, height: stride - 60 }])
  assert.equal(r.pages, 2)

  // Results never depend on spacers, so recomputing is stable.
  const units = [{ top: 0, bottom: 700 }, { top: 710, bottom: 710 + 40 * 24, lines: lines(710, 40) }]
  assert.deepEqual(computeBreaks(units, geo), computeBreaks(units, geo))
})

test('docx export: footnotes, contents, headers and footers', async () => {
  const JSZip = (await import('jszip')).default
  const doc = {
    type: 'doc',
    content: [
      { type: 'tableOfContents' },
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Soil' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Compost helps.' }, { type: 'footnote', attrs: { text: 'Six months at least.' } }] },
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Mulch' }] }
    ]
  }
  const zip = await JSZip.loadAsync(await exportDocx(doc, normalizePage({ header: 'Garden notes', footer: 'Page {page} of {pages}' }), { title: 'Garden' }))
  const body = await zip.file('word/document.xml').async('string')
  assert.match(body, /Contents/)
  assert.match(body, /<w:footnoteReference w:id="1"\/>/)
  assert.match(await zip.file('word/footnotes.xml').async('string'), /Six months at least\./)
  const files = Object.keys(zip.files)
  const header = await zip.file(files.find((f) => /word\/header\d*\.xml/.test(f))).async('string')
  const footer = await zip.file(files.find((f) => /word\/footer\d*\.xml/.test(f))).async('string')
  assert.match(header, /Garden notes/)
  assert.match(footer, /PAGE/)
  assert.match(footer, /NUMPAGES/)
})

test('page setup: old files keep their page numbers; lines fill in', async () => {
  const { fillPageLine } = await import('@commonplace/docs/page')
  assert.equal(normalizePage({ pageNumbers: false }).footer, '')
  assert.equal(normalizePage({ pageNumbers: true }).footer, '{page}')
  assert.equal(normalizePage({}).footer, '{page}')
  assert.equal(fillPageLine('Page {page} of {pages} · {title}', { page: 2, pages: 5, title: 'Plan' }), 'Page 2 of 5 · Plan')
})

test('headers in three places, a first page of its own, and columns, in Word and OpenDocument files', async () => {
  const { exportOdt, openOdt } = await import('@commonplace/docs/odt')
  const { exportDocx, openDocx } = await import('@commonplace/docs/docx')
  const { readPage, pagePlaces, lineOn } = await import('@commonplace/docs/page')
  const json = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }] }
  const setup = normalizePage({ header: 'Garden\t{title}\tDraft', footer: '\t\tPage {page} of {pages}', first: { header: '', footer: 'Kept by Maya' }, columns: 2 })
  for (const [write, open] of [[exportDocx, openDocx], [exportOdt, openOdt]]) {
    const doc = new Y.Doc()
    await open(doc, await write(json, setup, { title: 'Plan' }))
    const back = readPage(doc)
    for (const k of ['header', 'footer', 'first', 'columns']) assert.deepEqual(back[k], setup[k], `${write.name}: ${k}`)
    // And without them again.
    const plain = new Y.Doc()
    await open(plain, await write(json, normalizePage({ header: 'Just this' }), {}))
    assert.deepEqual([readPage(plain).header, readPage(plain).first, readPage(plain).columns], ['Just this', null, 1])
  }
  assert.deepEqual(pagePlaces('Just this'), { left: '', center: 'Just this', right: '' })
  assert.equal(lineOn(setup, 'footer', 1), 'Kept by Maya')
  assert.equal(lineOn(setup, 'header', 2), setup.header)
})

test('footnotes: a line and its notes fit on a page together, or go on together', async () => {
  const { footOf, FOOT_RULE } = await import('@commonplace/docs/pagination')
  const geo = { contentHeight: 1000, height: 1200, gap: 50 }
  const lines = (from, n, notes = {}) => Array.from({ length: n }, (_, i) => ({ top: from + i * 20, bottom: from + (i + 1) * 20, ...(notes[i] ? { foot: notes[i] } : {}) }))
  const para = (from, n, notes) => ({ top: from, bottom: from + n * 20, lines: lines(from, n, notes) })
  // Fifty lines fill a page with no notes; one that brings a note leaves room for it.
  assert.equal(computeBreaks([para(0, 50)], geo).pages, 1)
  const one = computeBreaks([para(0, 50, { 3: 44 })], geo)
  assert.deepEqual([one.pages, one.breaks[0].line], [2, 47]) // (1000 - 60) / 20
  // A note that doesn't fit takes its line along.
  const late = computeBreaks([para(0, 50, { 47: 100 })], geo)
  assert.equal(late.breaks[0].line, 47)
  const foot = footOf([{ y: 47 * 20 + 10, tall: 100, unit: 0, line: 47 }], late.breaks, geo)
  assert.deepEqual([...foot.keys()], [1])
  assert.equal(foot.get(1).tall, 100 + FOOT_RULE)
  // Whatever the notes: nothing sits under them, and no line is lost.
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let round = 0; round < 300; round++) {
    const units = []
    let y = 0
    while (units.length < 40) {
      const n = 1 + Math.floor(random() * 12)
      const notes = Object.fromEntries(Array.from({ length: n }, (_, i) => [i, random() < 0.15 ? 15 + Math.floor(random() * 60) : 0]))
      units.push(random() < 0.2 ? { top: y, bottom: y + n * 20, foot: notes[0] || undefined } : para(y, n, notes))
      y += n * 20 + 10
    }
    const { breaks } = computeBreaks(units, geo)
    const all = units.flatMap((u, unit) => (u.lines && u.lines.length > 1 ? u.lines.map((l, line) => ({ ...l, unit, line })) : [{ ...u, foot: u.foot ?? u.lines?.[0]?.foot, unit, line: 0 }]))
    const shift = (l) => breaks.filter((b) => b.unit < l.unit || (b.unit === l.unit && (b.line == null || b.line <= l.line))).reduce((s, b) => s + b.height, 0)
    const pages = footOf(all.filter((l) => l.foot).map((l) => ({ y: l.top + 1, tall: l.foot, unit: l.unit, line: l.line })), breaks, geo)
    for (const l of all) {
      const page = Math.floor((l.top + shift(l) + 1) / 1250)
      assert.ok(l.bottom + shift(l) <= page * 1250 + 1000 - (pages.get(page)?.tall || 0) + 1, `round ${round}`)
    }
  }
})
