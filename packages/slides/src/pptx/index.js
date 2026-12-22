// PowerPoint files (.pptx, .pptm, .potx, .ppsx), opened as a presentation
// and saved back into the same file.

import * as Y from 'yjs'
import { SLIDES, SLIDE_DATA, DECK } from '../model.js'
import { Deck, MAX_PPTX_BYTES } from './read.js'
import { newText, changeText, readText, keyOf } from './text.js'
import { savePptx } from './save.js'
import { blankPptx } from './blank.js'

export { savePptx, MAX_PPTX_BYTES }

const PROPS = ['type', 'role', 'x', 'y', 'w', 'h', 'z', 'rot', 'flip', 'shape', 'path', 'fill', 'stroke', 'strokeW', 'size', 'align', 'valign', 'color', 'bold', 'src', 'alt', 'crop', 'label', 'rows']
const same = (a, b) => (a ?? null) === (b ?? null) || JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

// Makes a presentation say what a file says, changing only what's
// different: a new one is filled, an open one brought up to date.
function fill (ydoc, d) {
  const set = (map, key, value) => { if (same(map.get(key), value)) return; if (value == null) map.delete(key); else map.set(key, value) }
  ydoc.transact(() => {
    const order = ydoc.getArray(SLIDES)
    const data = ydoc.getMap(SLIDE_DATA)
    const deck = ydoc.getMap(DECK)
    set(deck, 'font', d.font)
    set(deck, 'fg', d.fg)
    const backdrops = {}
    for (const s of d.slides) if (s.backdrop) backdrops[s.backdrop.key] = s.backdrop.list
    set(deck, 'backdrops', Object.keys(backdrops).length ? backdrops : null)
    for (const s of d.slides) {
      let slide = data.get(s.id)
      if (!slide) {
        slide = new Y.Map()
        data.set(s.id, slide)
        slide.set('elements', new Y.Map())
        slide.set('notes', new Y.Text(s.notes))
      }
      set(slide, 'bg', s.bg)
      set(slide, 'backdrop', s.backdrop?.key)
      set(slide, 'transition', s.transition === 'none' ? null : s.transition)
      const notes = slide.get('notes')
      if (notes.toString() !== s.notes) { notes.delete(0, notes.length); notes.insert(0, s.notes) }
      const els = slide.get('elements')
      const ids = new Set(s.elements.map((e) => e.id))
      for (const id of [...els.keys()]) if (!ids.has(id)) els.delete(id)
      for (const e of s.elements) {
        let m = els.get(e.id)
        if (!m) els.set(e.id, m = new Y.Map())
        for (const k of PROPS) set(m, k, e[k])
        if (!e.paras || e.node.noText) { if (m.has('text')) m.delete('text'); continue }
        const text = m.get('text')
        if (!text) m.set('text', newText(e.paras))
        else if (readText(text).map(keyOf).join('\n') !== readText(scratch(e.paras)).map(keyOf).join('\n')) changeText(ydoc, text, e.paras)
      }
    }
    const want = d.slides.map((s) => s.id)
    if (!same(order.toArray(), want)) { order.delete(0, order.length); order.insert(0, want) }
    for (const id of [...data.keys()]) if (!want.includes(id)) data.delete(id)
  }, 'local')
}

const scratch = (paras) => { const t = newText(paras); new Y.Doc().getMap('x').set('t', t); return t }

// Fills an empty presentation from a file. Returns { slides, left }: what
// has been left out of sight, in words.
export async function openPptx (ydoc, bytes) {
  const d = await Deck.open(bytes)
  fill(ydoc, d)
  return { slides: d.slides.length, left: [...d.left] }
}

export async function updateFromPptx (ydoc, bytes) { fill(ydoc, await Deck.open(bytes)) }

// A presentation as a new PowerPoint file: its changes from an empty one.
export async function exportPptx (ydoc, { title = '' } = {}) {
  const bytes = await blankPptx(ydoc, title)
  const base = new Y.Doc()
  await openPptx(base, bytes)
  return savePptx(bytes, base, ydoc)
}

