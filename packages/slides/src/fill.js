// A presentation filled from a file read as slides ({ slides, font, fg }),
// or brought up to date with a newer version of it.

import * as Y from 'yjs'
import { SLIDES, SLIDE_DATA, DECK, MASTERS } from './model.js'
import { makeGrid } from './grid.js'
import { newText, changeText, readText, keyOf } from './text.js'

const PROPS = ['type', 'role', 'x', 'y', 'w', 'h', 'z', 'rot', 'flip', 'shape', 'path', 'fill', 'stroke', 'strokeW', 'ends', 'field', 'size', 'align', 'valign', 'color', 'bold', 'src', 'alt', 'crop', 'label', 'style', 'look', 'parts', 'kind', 'stack', 'title', 'legend', 'up', 'numbers', 'ink', 'enter', 'stress', 'travel', 'exit']
const same = (a, b) => (a ?? null) === (b ?? null) || JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

// Makes a presentation say what a file says, changing only what's
// different: a new one is filled, an open one brought up to date.
export function fill (ydoc, d) {
  const set = (map, key, value) => { if (same(map.get(key), value)) return; if (value == null) map.delete(key); else map.set(key, value) }
  ydoc.transact(() => {
    const order = ydoc.getArray(SLIDES)
    const data = ydoc.getMap(SLIDE_DATA)
    const deck = ydoc.getMap(DECK)
    set(deck, 'font', d.font)
    set(deck, 'fg', d.fg)
    set(deck, 'accent', d.accent)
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
      set(slide, 'master', null)
      set(slide, 'hidden', s.hidden ? true : null)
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
        if (e.grid) { if (m.has('grid')) fillGrid(ydoc, m.get('grid'), e.grid); else m.set('grid', makeGrid(e.grid)) } else if (m.has('grid')) m.delete('grid')
        if (!e.paras || e.node.noText) { if (m.has('text')) m.delete('text'); continue }
        const text = m.get('text')
        if (!text) m.set('text', newText(e.paras))
        else update(ydoc, text, e.paras)
      }
    }
    const want = d.slides.map((s) => s.id)
    if (!same(order.toArray(), want)) { order.delete(0, order.length); order.insert(0, want) }
    for (const id of [...data.keys()]) if (!want.includes(id)) data.delete(id)
    ydoc.getMap(MASTERS).clear()
  }, 'local')
}

function update (ydoc, text, paras) {
  if (readText(text).map(keyOf).join('\n') !== readText(scratch(paras)).map(keyOf).join('\n')) changeText(ydoc, text, paras)
}

// A table's cells or a chart's numbers, brought up to date in place.
function fillGrid (ydoc, m, g) {
  const about = m.get('about')
  const cells = m.get('cells')
  const lines = new Map()
  for (const kind of ['rows', 'cols']) {
    const ids = g[kind].map((x) => x.id)
    const list = m.get(kind)
    if (!same(list.toArray(), ids)) { list.delete(0, list.length); list.insert(0, ids) }
    for (const { id, ...more } of g[kind]) { lines.set(id, more); if (!same(about.get(id) || {}, more)) about.set(id, more) }
  }
  for (const id of [...about.keys()]) if (!lines.has(id)) about.delete(id)
  for (const k of [...cells.keys()]) if (g.cells[k] == null) cells.delete(k)
  const fresh = makeGrid({ rows: [], cols: [], cells: Object.fromEntries(Object.entries(g.cells).filter(([k, v]) => v != null && typeof v === 'object' && !(cells.get(k) instanceof Y.Map))) })
  new Y.Doc().getMap('x').set('g', fresh)
  for (const [k, v] of Object.entries(g.cells)) {
    if (v == null) continue
    const have = cells.get(k)
    if (typeof v !== 'object') { if (have !== v) cells.set(k, v); continue }
    if (!(have instanceof Y.Map)) { cells.set(k, fresh.get('cells').get(k).clone()); continue }
    const { paras, node: _node, ...props } = v
    for (const p of [...have.keys()]) if (p !== 'text' && props[p] == null) have.delete(p)
    for (const [p, x] of Object.entries(props)) if (x != null && !same(have.get(p), x)) have.set(p, x)
    update(ydoc, have.get('text'), paras)
  }
}

const scratch = (paras) => { const t = newText(paras); new Y.Doc().getMap('x').set('t', t); return t }
