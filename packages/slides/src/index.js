// commonSlides app descriptor: what commonDrive needs to create, preview,
// merge and restore presentations. The editor lives in the desktop app.

import { $t } from '@commonplace/words'
import * as Y from 'yjs'
import { embedsIn } from './embeds.js'
import { initSlides, preview, thumbnail, slideIds, readSlide, wordsOf, gridOf, slideMap, SLIDES, SLIDE_DATA, DECK } from './model.js'
import { makeGrid } from './grid.js'
import { slideTemplates } from './templates.js'
import { chosenVersions } from '@commonplace/core/container'

// Conflict units: every element on every slide. An
// element's signature covers where it is, how it looks and its text.
function units (ydoc) {
  const out = new Map()
  for (const slideId of slideIds(ydoc)) {
    for (const el of readSlide(ydoc, slideId).elements) {
      const { text, id, grid, ...props } = el
      const words = wordsOf(el)
      const cells = grid ? gridOf(el) : undefined
      out.set(`${slideId}|${id}`, { kind: 'element', sig: JSON.stringify({ ...props, words, cells }), text: words || describe(el), props, words, cells, prev: null })
    }
  }
  return out
}

const describe = (el) => (el.type === 'image' ? $t('Image{hasAlt, select, true {: {alt}} other {}}', { alt: el.alt ? el.alt : '', hasAlt: Boolean(el.alt) }) : ['table', 'chart', 'kept'].includes(el.type) ? el.label || $t('Empty {type}', { type: el.type }) : el.type === 'shape' ? `${el.shape || 'rect'} shape` : $t('Empty text box'))
const placeOf = (ydoc, key) => { const n = slideIds(ydoc).indexOf(key.split('|')[0]); return n < 0 ? '' : `slide ${n + 1}` }
const snapshotUnit = (u) => (u?.props ? JSON.stringify({ props: u.props, words: u.words, cells: u.cells }) : null)

// The owner's decision: one version's element (position, look and text),
// or 'both' (each version's text, one after the other, in one box).
function resolve (ydoc, rec, choice) {
  if (choice === 'current') return
  const present = chosenVersions(rec, choice)
  const [slideId, elId] = rec.unit.split('|')
  const elements = slideMap(ydoc, slideId)?.get('elements')
  if (!elements) return
  if (!present.length) { elements.delete(elId); return }
  const { props, words, cells } = JSON.parse(present[0].snapshot)
  const el = new Y.Map()
  elements.set(elId, el)
  for (const [k, v] of Object.entries(props)) el.set(k, v)
  // (Two versions of a table can't be one after the other: the first stays.)
  if (cells) {
    const paras = (t) => String(t || '').split('\n').map((w) => ({ bullet: null, level: 0, tokens: [...w].map((key) => ({ key, m: {} })) }))
    el.set('grid', makeGrid({ ...cells, cells: Object.fromEntries(Object.entries(cells.cells).map(([k, v]) => [k, typeof v === 'object' ? { ...v, text: undefined, paras: paras(v.text) } : v])) }))
  } else if (!['image', 'kept'].includes(props.type)) {
    const frag = new Y.XmlFragment()
    el.set('text', frag)
    const text = choice === 'both' ? present.map((v) => JSON.parse(v.snapshot).words).join('\n') : words
    for (const line of String(text || '').split('\n')) {
      const p = new Y.XmlElement('paragraph')
      p.insert(0, [new Y.XmlText(line)])
      frag.push([p])
    }
  }
}

export const slidesApp = {
  type: 'slides',
  kind: 'slides',
  name: $t('Presentation'),
  description: $t('Slides with text, shapes and images. Exports .pptx and PDF.'),
  schemaVersion: 1,
  exports: ['pptx', 'odp', 'pdf'],
  initContent (ydoc) { initSlides(ydoc) },
  preview,
  words: (ydoc) => slideIds(ydoc).flatMap((id) => { const s = readSlide(ydoc, id); return [...s.elements.map(wordsOf), s.notes || ''] }).filter(Boolean).join('\n'),
  linksTo: (ydoc) => embedsIn(ydoc).map((e) => e.from.file),
  thumbnail,
  units,
  resolve,
  snapshotUnit,
  placeOf,
  templates: slideTemplates,
  history: { roots: [{ name: SLIDES, type: 'array' }, { name: SLIDE_DATA, type: 'map' }, { name: DECK, type: 'map' }] }
}

export default slidesApp
