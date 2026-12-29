// Captions that number themselves, what points at them, and citations with
// their list of works: worked out, and in Word and OpenDocument files.

import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import * as Y from 'yjs'
import { EditorState } from '@tiptap/pm/state'
import { corrections, citeRef, targetsIn } from '@commonplace/docs/references'
import { entriesOf, numberRef } from '@commonplace/docs/entries'
import { citation, entry, cleanSource, readSources, putSource, sourcesIn } from '@commonplace/docs/sources'
import { schemaOf, toY } from '@commonplace/docs/schema'
import { exportDocx, openDocx, saveDocx } from '@commonplace/docs/docx'
import { exportOdt, openOdt } from '@commonplace/docs/odt'

const chip = (kind, ref, label = '') => ({ type: 'chip', attrs: { kind, ref, label } })
const t = (text) => ({ type: 'text', text })
const p = (...content) => ({ type: 'paragraph', content })
const docOf = (...content) => ({ type: 'doc', content })
const settled = (json, sources = [], style = 'apa') => {
  const { tr } = EditorState.create({ doc: schemaOf().nodeFromJSON(json) })
  for (const { pos, attrs } of corrections(tr.doc, sources, style)) tr.setNodeMarkup(pos, null, attrs)
  return tr.doc
}
const said = (doc) => { const out = []; doc.descendants((n) => { if (n.type.name === 'chip') out.push(n.attrs.label) }); return out }

const smith = { id: 's1', ...cleanSource({ type: 'article', title: 'On tides', authors: 'Smith, Jane Ann; Lee, Kim', year: '2020', container: 'Harbour Studies', volume: '12', issue: '3', pages: '1-9', doi: '10.1/x' }) }
const book = { id: 's2', ...cleanSource({ type: 'book', title: 'The Net Loft', authors: 'Abara, Chidi', year: '2018', publisher: 'Quay Press' }) }

test('captions count themselves, a series at a time', () => {
  const json = docOf(p(t('See '), chip('see', 'b')), p(t('Figure '), chip('number', numberRef('Figure', 'a'))), p(t('Table '), chip('number', numberRef('Table', 't'))), p(t('Figure '), chip('number', numberRef('Figure', 'b'))), { type: 'heading', attrs: { level: 1 }, content: [t('The pier'), chip('mark', 'h')] }, p(chip('see', 'h'), chip('see', 'gone', 'as it was'), chip('see', 'b', 'Figure 9')))
  const doc = settled(json)
  assert.deepEqual(said(doc), ['2', '1', '1', '2', '', 'The pier', 'as it was', 'Figure 2'])
  assert.deepEqual(targetsIn(doc).map((x) => x.words), ['Figure 1', 'Table 1', 'Figure 2', 'The pier'])
  assert.equal(corrections(doc, [], 'apa').length, 0, 'and then there is nothing to change')
})

test('citations, in each style, and the works cited', () => {
  const cites = [{ source: smith, n: 1, page: '' }, { source: book, n: 2, page: '12-14' }]
  assert.equal(citation('apa', cites), '(Smith & Lee, 2020; Abara, 2018, pp. 12-14)')
  assert.equal(citation('mla', cites), '(Smith and Lee; Abara 12-14)')
  assert.equal(citation('chicago', cites), '(Smith and Lee 2020; Abara 2018, 12-14)')
  assert.equal(citation('ieee', cites), '[1], [2, pp. 12-14]')
  assert.equal(citation('apa', [{ source: null }]), '(?)')
  assert.deepEqual(['apa', 'mla', 'chicago', 'ieee'].map((s) => entry(s, smith, 1)), [
    'Smith, J. A., & Lee, K. (2020). On tides. *Harbour Studies*, *12*(3), 1–9. https://doi.org/10.1/x',
    'Smith, Jane Ann, and Kim Lee. “On tides.” *Harbour Studies*, vol. 12, no. 3, 2020, pp. 1–9, https://doi.org/10.1/x.',
    'Smith, Jane Ann, and Kim Lee. 2020. “On tides.” *Harbour Studies* 12 (3): 1–9. https://doi.org/10.1/x.',
    '[1] J. A. Smith and K. Lee, “On tides,” *Harbour Studies*, vol. 12, no. 3, pp. 1–9, 2020, doi: 10.1/x.'
  ])
  assert.deepEqual(['apa', 'mla', 'chicago', 'ieee'].map((s) => entry(s, book, 2)), [
    'Abara, C. (2018). *The Net Loft*. Quay Press.',
    'Abara, Chidi. *The Net Loft*. Quay Press, 2018.',
    'Abara, Chidi. 2018. *The Net Loft*. Quay Press.',
    '[2] C. Abara, *The Net Loft*, Quay Press, 2018.'
  ])
  const json = docOf(p(chip('cite', citeRef(['s1']))), p(chip('cite', citeRef(['s2'], 'p; 3'))), { type: 'bibliography' })
  const works = (style) => { let list; settled(json, [book, smith], style).descendants((n) => { if (n.type.name === 'bibliography') list = entriesOf(n.attrs) }); return list.map((l) => l.slice(0, 5)) }
  assert.deepEqual(works('apa'), ['Abara', 'Smith'])
  assert.deepEqual(works('ieee'), ['[1] J', '[2] C'])
})

test('sources from BibTeX and RIS', () => {
  const [a, b] = sourcesIn(`@comment{x} @article{k, author = {Garc{\\'\\i}a, Ana and Kim Lee}, title = "The {Big} \\& Small", journal={J}, year = 2021, pages={1--9}, number = {4}}
    @book{two, author={M{\\"u}ller, J.}, title={B}, year={1999}, publisher={P}}`)
  assert.deepEqual([a.authors, a.title, a.container, a.year, a.pages, a.issue, a.type], ['García, Ana; Lee, Kim', 'The Big & Small', 'J', '2021', '1–9', '4', 'article'])
  assert.deepEqual([b.authors, b.type, b.publisher], ['Müller, J.', 'book', 'P'])
  const [r] = sourcesIn('TY  - JOUR\nAU  - Doe, Pat\nAU  - Roe, Sam\nTI  - T\nJO  - J\nPY  - 2015/03/01\nSP  - 3\nEP  - 8\nER  - \n')
  assert.deepEqual([r.authors, r.year, r.pages], ['Doe, Pat; Roe, Sam', '2015', '3–8'])
  assert.deepEqual(sourcesIn('nothing @here {'), [])
  const d = new Y.Doc()
  putSource(d, { title: 'x'.repeat(9999), type: 'constructor', extra: 1 })
  assert.deepEqual([readSources(d)[0].title.length, readSources(d)[0].type, 'extra' in readSources(d)[0]], [600, 'article', false])
})

const json = settled(docOf(p(t('Figure '), chip('number', numberRef('Figure', 'abc123')), t('. Boats')), p(t('Figure '), chip('number', numberRef('Figure', 'def456')), t('. Nets')), p(t('As in Figure '), chip('see', 'def456'), t(' and '), chip('cite', citeRef(['s1']))), { type: 'bibliography' }), [smith]).toJSON()
const chipsOf = (d) => { const out = []; const walk = (n) => { if (n.nodeName === 'chip') out.push([n.getAttribute('kind'), n.getAttribute('label')]); n.toArray?.().forEach((c) => c instanceof Y.XmlText || walk(c)) }; d.getXmlFragment('content').toArray().forEach(walk); return out }

test('in Word files, as fields Word keeps right itself', async () => {
  const bytes = await exportDocx(json, {})
  const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml').async('string')
  assert.equal(xml.match(/SEQ Figure \\\* ARABIC/g).length, 2)
  assert.match(xml, /w:name="_Refdef456"/)
  assert.match(xml, / REF _Refdef456 \\h /)
  assert.match(xml, /<w:i\/>[\s\S]*Harbour Studies/)
  const base = new Y.Doc()
  await openDocx(base, bytes)
  assert.deepEqual(chipsOf(base), [['number', '1'], ['number', '2'], ['see', '2']])
  // A caption put in before the others: they're counted again in the same file.
  const now = new Y.Doc()
  Y.applyUpdate(now, Y.encodeStateAsUpdate(base))
  now.getXmlFragment('content').insert(0, toY([p(t('Figure '), chip('number', numberRef('Figure', 'new1'), '1'))]))
  const bump = (n) => { if (n.nodeName === 'chip') n.setAttribute('label', String(Number(n.getAttribute('label')) + 1)); n.toArray?.().forEach((c) => c instanceof Y.XmlText || bump(c)) }
  now.getXmlFragment('content').toArray().slice(1).forEach(bump)
  const again = new Y.Doc()
  await openDocx(again, await saveDocx(bytes, base, now))
  assert.deepEqual(chipsOf(again), [['number', '1'], ['number', '2'], ['number', '3'], ['see', '3']])
})

test('in OpenDocument files', async () => {
  const bytes = await exportOdt(json, {})
  const d = new Y.Doc()
  await openOdt(d, bytes)
  assert.deepEqual(chipsOf(d), [['number', '1'], ['number', '2'], ['see', '2']])
})
