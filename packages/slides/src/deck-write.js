// Writing an imported deck (.pptx, .odp) into a presentation: slides of
// elements, each text a rich-text fragment the slide editor uses.
//
// A slide is { bg, elements, notes }; an element is a text box, shape or
// picture in slide pixels ({ type, x, y, w, h, ... }), and a text's
// paragraphs are [{ bullet: null|'bullet'|'number', align, runs: [{ text,
// bold, italic, underline, color, size, br }] }].

import * as Y from 'yjs'
import { SLIDES, SLIDE_DATA, DECK } from './model.js'

const newId = () => Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 6)

// Replaces what's in the presentation.
export function writeDeck (ydoc, { slides, font, fg }) {
  ydoc.transact(() => {
    const order = ydoc.getArray(SLIDES)
    if (order.length) order.delete(0, order.length)
    const data = ydoc.getMap(SLIDE_DATA)
    for (const key of [...data.keys()]) data.delete(key)
    const deck = ydoc.getMap(DECK)
    deck.set('font', font)
    deck.set('fg', fg)
    deck.delete('title')
    for (const s of slides) {
      const id = newId()
      const slide = new Y.Map()
      data.set(id, slide)
      slide.set('bg', s.bg)
      const elements = new Y.Map()
      slide.set('elements', elements)
      const notes = new Y.Text()
      slide.set('notes', notes)
      if (s.notes) notes.insert(0, s.notes)
      s.elements.forEach((e, z) => {
        const m = new Y.Map()
        elements.set(newId(), m)
        const { paragraphs, ...props } = e
        for (const [key, value] of Object.entries({ ...props, z: z + 1 })) if (value != null) m.set(key, value)
        if (paragraphs) m.set('text', fragment(paragraphs))
      })
      order.push([id])
    }
  })
}

// Paragraphs as the Y.XmlFragment the slide text editor uses: paragraphs,
// bullet and numbered lists, and bold/italic/underline/textStyle marks.
function fragment (paragraphs) {
  const frag = new Y.XmlFragment()
  let list = null
  let kind = null
  let blocks = 0
  let items = 0
  for (const p of paragraphs) {
    const para = new Y.XmlElement('paragraph')
    const nodes = []
    let text = null
    let length = 0 // (a type that isn't in a document yet can't be asked)
    for (const r of p.runs) {
      if (r.br) { nodes.push(new Y.XmlElement('hardBreak')); text = null; continue }
      if (!text) { text = new Y.XmlText(); nodes.push(text); length = 0 }
      const marks = {}
      if (r.bold) marks.bold = {}
      if (r.italic) marks.italic = {}
      if (r.underline) marks.underline = {}
      if (r.color || r.size) marks.textStyle = { color: r.color || null, fontSize: r.size ? `${Math.round(r.size)}px` : null }
      text.insert(length, r.text, marks)
      length += r.text.length
    }
    para.insert(0, nodes)
    if (p.bullet) {
      const next = p.bullet === 'number' ? 'orderedList' : 'bulletList'
      if (!list || kind !== next) { kind = next; list = new Y.XmlElement(kind); frag.insert(blocks++, [list]); items = 0 }
      const item = new Y.XmlElement('listItem')
      item.insert(0, [para])
      list.insert(items++, [item])
    } else {
      list = null
      frag.insert(blocks++, [para])
    }
  }
  if (!blocks) frag.insert(0, [new Y.XmlElement('paragraph')])
  return frag
}
