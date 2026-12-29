// Boxes on a slide that come from another file (@commonplace/core/embed):
// a chart or a table from a spreadsheet is a chart or a table here, drawn in
// the deck's look; anything else is a picture. `from`, on the box, says
// where it's from. No DOM code.

import { newId } from '@commonplace/core/ids'
import * as Y from 'yjs'
import { addImage, addTable, plainText, slideIds, slideMap, theme, HEIGHT, WIDTH } from './model.js'
import { makeGrid, TABLE_LOOKS } from './grid.js'

export const MOST_ROWS = 24 // that can be read on a slide
export const MOST_COLS = 12


function chartProps ({ type, stack, title, labels: names, series, x }) {
  const labels = x || names // (a scatter's say how far along)
  const rows = [null, ...labels].map(() => ({ id: newId() }))
  const cols = [{ id: newId() }, ...series.map((s) => ({ id: newId(), ...(s.fmt ? { fmt: s.fmt } : {}), ...(s.line ? { line: true } : {}), ...(s.second ? { second: true } : {}) }))]
  const cells = {}
  const put = (r, c, v) => { if (v !== '' && v != null) cells[`${rows[r].id}:${cols[c].id}`] = v }
  series.forEach((s, j) => { put(0, j + 1, s.name); s.values.forEach((v, i) => put(i + 1, j + 1, v)) })
  labels.forEach((l, i) => put(i + 1, 0, l))
  return { type: 'chart', kind: type, stack: stack || undefined, title: title || undefined, legend: series.length > 1 || type === 'pie' || type === 'ring', grid: makeGrid({ rows, cols, cells }) }
}

function tableProps (ydoc, { rows, widths }, heading) {
  const lines = rows.slice(0, MOST_ROWS)
  const wide = widths.slice(0, MOST_COLS)
  const size = Math.max(9, Math.min(18, Math.floor(400 / lines.length / 2)))
  const down = lines.map(() => ({ id: newId(), size: Math.round(size * 1.9) }))
  const across = wide.map((w) => ({ id: newId(), size: w }))
  const cells = {}
  lines.forEach((r, i) => r.slice(0, MOST_COLS).forEach((x, j) => {
    cells[`${down[i].id}:${across[j].id}`] = {
      size,
      valign: 'middle',
      align: x.al || undefined,
      bold: x.b && !(heading && i === 0) ? true : undefined,
      color: heading && i === 0 ? undefined : x.fg,
      fill: heading && i === 0 ? undefined : x.bg,
      paras: [{ bullet: null, level: 0, tokens: [...x.text].map((key) => ({ key, m: { ...(x.i ? { italic: true } : {}), ...(x.u ? { underline: true } : {}) } })) }]
    }
  }))
  const look = TABLE_LOOKS.heading
  return { type: 'table', h: Math.min(430, lines.length * Math.round(size * 1.9)), style: look.style, look: look.look(theme(ydoc)), parts: heading ? { first: true, rows: true } : { rows: true }, grid: makeGrid({ rows: down, cols: across, cells }) }
}

// Adds what was taken (`form`: 'chart', 'table' or 'picture') to a slide.
// Returns the box's id.
export function addEmbed (ydoc, slideId, it, from, { heading = false } = {}) {
  let id
  ydoc.transact(() => {
    if (it.form === 'picture') id = addImage(ydoc, slideId, { src: it.src, alt: it.alt, w: it.w, h: it.h })
    else {
      id = addTable(ydoc, slideId, { rows: 1, cols: 1 })
      const e = slideMap(ydoc, slideId).get('elements').get(id)
      for (const k of ['style', 'look', 'parts', 'grid']) e.delete(k)
      const props = it.form === 'chart' ? { ...chartProps(it), w: 640, h: Math.round(Math.min(400, 640 * it.h / it.w)) } : tableProps(ydoc, it, heading)
      if (it.form === 'table') props.w = Math.min(840, Math.max(320, it.widths.slice(0, MOST_COLS).reduce((n, x) => n + x, 0) * 1.3))
      for (const [k, v] of Object.entries({ ...props, x: Math.round((WIDTH - props.w) / 2), y: Math.round(Math.max(20, (HEIGHT - props.h) / 2 + 20)) })) if (v !== undefined) e.set(k, v)
    }
    const all = slideMap(ydoc, slideId).get('elements')
    const e = all.get(id)
    e.set('from', from)
    // Into the room the slide's layout keeps for its text, if that's empty.
    const [bodyId, body] = [...all].find(([, x]) => x.get('role') === 'body' && x.get('h') >= 200 && !plainText(x.get('text')).trim()) || []
    if (body) {
      const [x, y, w, h] = ['x', 'y', 'w', 'h'].map((k) => body.get(k))
      const k = Math.min(w / e.get('w'), h / e.get('h'), it.form === 'table' ? 1 : 9)
      const [ew, eh] = it.form === 'chart' ? [w, h] : [Math.round(e.get('w') * k), Math.round(e.get('h') * k)]
      for (const [key, v] of Object.entries({ x: Math.round(x + (w - ew) / 2), y: it.form === 'table' ? y : Math.round(y + (h - eh) / 2), w: ew, h: eh })) e.set(key, v)
      all.delete(bodyId)
    }
  })
  return id
}

// Brings one up to date. Its place and size stay, and a chart's colors; a
// table that's grown or shrunk is taller or shorter for it.
export function replaceEmbed (ydoc, slideId, elId, it, from, { heading = false } = {}) {
  const e = slideMap(ydoc, slideId)?.get('elements').get(elId)
  if (!e?.get('from')) return false
  ydoc.transact(() => {
    if (it.form === 'picture') {
      e.set('src', it.src)
      e.set('h', Math.round(e.get('w') * it.h / it.w))
    } else {
      const colors = it.form === 'chart' ? linesOf(e.get('grid')) : []
      const { h, legend: _legend, look: _look, style: _style, ...props } = it.form === 'chart' ? chartProps(it) : tableProps(ydoc, it, heading)
      const before = e.get('grid')?.get('rows').length
      for (const [k, v] of Object.entries(props)) if (v === undefined) e.delete(k); else e.set(k, v)
      if (it.form === 'chart') { if (!it.title) e.delete('title'); if (!it.stack) e.delete('stack'); recolor(e.get('grid'), colors) } else if (props.grid.get('rows').length !== before) e.set('h', h)
    }
    e.set('from', from)
  })
  return true
}

const linesOf = (grid) => (grid ? grid.get('cols').toArray().map((id) => grid.get('about').get(id) || {}) : [])
function recolor (grid, was) {
  grid.get('cols').toArray().forEach((id, i) => {
    const { color, line, second } = was[i] || {}
    if (color || line || second) grid.get('about').set(id, { ...grid.get('about').get(id), ...(color ? { color } : {}), ...(line ? { line } : {}), ...(second ? { second } : {}) })
  })
}

export function detachEmbed (ydoc, slideId, elId) { slideMap(ydoc, slideId)?.get('elements').get(elId)?.delete('from') }

// Every one in the deck: [{ from, slide, id }].
export const embedsIn = (ydoc) => slideIds(ydoc).flatMap((slide) => [...slideMap(ydoc, slide).get('elements')].filter(([, e]) => e instanceof Y.Map && e.get('from')).map(([id, e]) => ({ from: e.get('from'), slide, id })))
