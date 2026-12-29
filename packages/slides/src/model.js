// commonSlides data model, on top of the file's Y.Doc. No DOM code.
//
//   ydoc.getArray('slides')     slide ids, in order
//   ydoc.getMap('slideData')    slideId -> Y.Map {
//                                 bg:       background color
//                                 elements: Y.Map elementId -> Y.Map {
//                                   type: 'text' | 'image' | 'shape' | 'table' | 'chart' |
//                                     'kept' (something else from a file, shown but
//                                     not edited: label, src)
//                                   x, y, w, h: position on a 960 x 540 slide
//                                   z: stacking order
//                                   text:  Y.XmlFragment (text boxes and shapes; rich text)
//                                   size:  base font size (points on the slide)
//                                   align: 'left' | 'center' | 'right'
//                                   valign: 'top' | 'middle' | 'bottom'
//                                   color: text color
//                                   fill, stroke: colors (shapes); shape: 'rect' | 'ellipse' | 'round',
//                                     or any other with its outline in `path` (in a box
//                                     1000 wide and high); strokeW
//                                   rot, flip: turned (degrees) and mirrored ('h', 'v')
//                                   ends:  a line's arrowheads: 'end' | 'start' | 'both'
//                                   group: boxes with the same one are selected and moved together
//                                   field: 'number': its words are the slide's number
//                                   src, alt: image data URL and description
//                                   grid:  a table's cells or a chart's numbers (grid.js)
//                                   look, parts, style: how a table is dressed (grid.js)
//                                   kind, stack, title, legend, up, numbers, ink: how a
//                                     chart is drawn (chartOf below)
//                                   enter, stress, travel, exit: what it does when
//                                     presenting (builds.js)
//                                   role: 'title' | 'body' | null (placeholder kind)
//                                 }
//                                 notes:    Y.Text (speaker notes)
//                                 hidden:   left out when presenting (optional)
//                               }
//                                 backdrop: what's behind it, by its key in the deck's `backdrops`
//                                 master:   whose boxes are behind it (in place of a backdrop)
//                                 transition: 'fade' | 'push' | 'zoom' (optional, when presenting)
//   ydoc.getMap('masters')      masterId -> Y.Map { name, bg, elements }: a slide of its
//                               own, shown behind the slides that have it. One without
//                               a background of its own has its master's.
//   ydoc.getMap('deck')         { font, fg, title, accent, theme }: the deck's theme
//
// Each element is its own map and each text its own fragment, so two
// people moving different boxes, or typing in different boxes, never
// collide; two people dragging the same box end up wherever the last move
// left it.

import { $t } from '@commonplace/words'
import { mapAt, mapsIn } from '@commonplace/core/maps'
import { newId } from '@commonplace/core/ids'
import * as Y from 'yjs'
import { idsIn, placeAt, takeOut } from '@commonplace/core/order'
import { PATHS } from './shapes.js'
import { makeGrid, readGrid, gridJson, TABLE_LOOKS } from './grid.js'

export const SLIDES = 'slides'
export const SLIDE_DATA = 'slideData'
export const DECK = 'deck'
export const MASTERS = 'masters'
export const ACTS = ['enter', 'stress', 'travel', 'exit'] // the kinds of animation (builds.js)
export const WIDTH = 960
export const HEIGHT = 540
// New decks start in Georgia; decks made before that (no font saved) keep Arial.
export const NEW_DECK_FONT = 'Georgia, serif'
export const DEFAULT_THEME = { font: 'Arial, Helvetica, sans-serif', fg: '#1f2430', accent: '#284b8c' }

export const LAYOUTS = {
  title: { name: $t('Title slide'), elements: [{ role: 'title', x: 80, y: 170, w: 800, h: 110, size: 44, align: 'center', valign: 'bottom', bold: true }, { role: 'body', x: 80, y: 295, w: 800, h: 70, size: 22, align: 'center', valign: 'top' }] },
  content: { name: $t('Title and text'), elements: [{ role: 'title', x: 60, y: 36, w: 840, h: 80, size: 34, align: 'left', valign: 'middle', bold: true }, { role: 'body', x: 60, y: 130, w: 840, h: 370, size: 22, align: 'left', valign: 'top', bullets: true }] },
  section: { name: $t('Section header'), elements: [{ role: 'title', x: 80, y: 200, w: 800, h: 140, size: 40, align: 'left', valign: 'middle', bold: true }] },
  blank: { name: $t('Blank'), elements: [] }
}

export function initSlides (ydoc) {
  ydoc.transact(() => {
    ydoc.getMap(DECK).set('font', NEW_DECK_FONT)
    addSlide(ydoc, { layout: 'title' })
  })
}

// Adds a slide from a layout, after `after` (or at the end). Returns its id.
export function addSlide (ydoc, { layout = 'content', after = null, bg } = {}) {
  const id = newId()
  ydoc.transact(() => {
    const slide = new Y.Map()
    ydoc.getMap(SLIDE_DATA).set(id, slide)
    // (On the same background as the one it follows.)
    const like = after && slideMap(ydoc, after)
    for (const k of ['backdrop', 'master']) if (like?.get(k)) slide.set(k, like.get(k))
    if (bg || !like?.get('master')) slide.set('bg', bg || '#ffffff')
    slide.set('elements', new Y.Map())
    slide.set('notes', new Y.Text())
    for (const spec of LAYOUTS[layout]?.elements || []) addText(ydoc, id, spec)
    if (after && numberOn(ydoc, after)) addNumber(ydoc, id)
    const order = ydoc.getArray(SLIDES)
    const at = after ? order.toArray().indexOf(after) + 1 : order.length
    order.insert(at > 0 ? at : order.length, [id])
  })
  return id
}

// (Or a master: everything that's done to a slide's boxes can be done to its.)
export const slideMap = (ydoc, id) => ydoc.getMap(SLIDE_DATA).get(id) || ydoc.getMap(MASTERS).get(id) || null

export function slideIds (ydoc) {
  const data = ydoc.getMap(SLIDE_DATA)
  return idsIn(ydoc.getArray(SLIDES)).filter((id) => data.has(id))
}

// A text box (or a placeholder from a layout). `bold` makes the box's base
// text bold (titles); runs can still be formatted on their own.
export function addText (ydoc, slideId, { role = null, x = 280, y = 220, w = 400, h = 80, size = 20, align = 'left', valign = 'top', bold = false, bullets = false, text = '', field } = {}) {
  const frag = new Y.XmlFragment()
  return addElement(ydoc, slideId, { type: 'text', role, x, y, w, h, size, align, valign, bold: bold || undefined, field, text: frag }, () => {
    const p = new Y.XmlElement('paragraph')
    const t = new Y.XmlText()
    p.insert(0, [t])
    if (bullets) {
      const item = new Y.XmlElement('listItem')
      const list = new Y.XmlElement('bulletList')
      item.insert(0, [p])
      list.insert(0, [item])
      frag.insert(0, [list])
    } else {
      frag.insert(0, [p])
    }
    if (text) t.insert(0, text)
  })
}

// (In the middle, unless it says where.)
export function addShape (ydoc, slideId, { shape = 'rect', w = 300, h = 200, x = (WIDTH - w) / 2, y = (HEIGHT - h) / 2, fill = '#d6e4fb', stroke = null } = {}) {
  return addElement(ydoc, slideId, { type: 'shape', shape, path: PATHS[shape], x, y, w, h, fill, stroke, size: 20, align: 'center', valign: 'middle', text: new Y.XmlFragment() })
}

export function addLine (ydoc, slideId, { shape = 'line', ends, h = 1 } = {}) {
  return addElement(ydoc, slideId, { type: 'shape', shape, path: PATHS[shape], ends, x: 330, y: Math.round((HEIGHT - h) / 2), w: 300, h, stroke: theme(ydoc).fg, strokeW: 2 })
}

// ---- slide numbers -------------------------------------------------------------------

export const numbered = (ydoc) => slideIds(ydoc).some((id) => numberOn(ydoc, id))
const numberOn = (ydoc, id) => mapsIn(slideMap(ydoc, id)?.get('elements')).find(([, m]) => m.get('field') === 'number')?.[0]

// Puts its number on every slide, bottom right (but not on a title slide in
// front), or takes them all off.
export function numberSlides (ydoc, on) {
  ydoc.transact(() => {
    slideIds(ydoc).forEach((id, i) => {
      const have = numberOn(ydoc, id)
      if (!on && have) deleteElement(ydoc, id, have)
      else if (on && !have && !(i === 0 && isTitleSlide(ydoc, id))) addNumber(ydoc, id)
    })
  })
}
const isTitleSlide = (ydoc, id) => mapsIn(slideMap(ydoc, id)?.get('elements')).some(([, m]) => m.get('role') === 'title' && m.get('align') === 'center')
const addNumber = (ydoc, id) => addText(ydoc, id, { x: 850, y: 498, w: 80, h: 30, size: 13, align: 'right', valign: 'middle', text: '#', field: 'number' })

// ---- boxes that belong together ------------------------------------------------------------

export function groupElements (ydoc, slideId, ids) {
  const group = newId()
  ydoc.transact(() => { for (const id of ids) updateElement(ydoc, slideId, id, { group }) })
}
export const ungroupElements = (ydoc, slideId, ids) => ydoc.transact(() => { for (const id of ids) updateElement(ydoc, slideId, id, { group: null }) })
// Some boxes with the rest of their groups.
export function withGroups (elements, ids) {
  const groups = new Set(elements.filter((e) => e.group && ids.includes(e.id)).map((e) => e.group))
  return groups.size ? [...new Set([...elements.filter((e) => groups.has(e.group) && !ids.includes(e.id)).map((e) => e.id), ...ids])] : ids
}

export function hideSlide (ydoc, id, on) {
  const slide = slideMap(ydoc, id)
  if (on) slide?.set('hidden', true)
  else slide?.delete('hidden')
}
// The slides that are shown when presenting.
export const shownSlides = (ydoc) => slideIds(ydoc).filter((id) => slideMap(ydoc, id).get('hidden') !== true)

export function addImage (ydoc, slideId, { src, alt = '', w, h }) {
  // Fit large images onto the slide, keeping their shape.
  const scale = Math.min(1, (WIDTH * 0.8) / w, (HEIGHT * 0.8) / h)
  const width = Math.round(w * scale)
  const height = Math.round(h * scale)
  return addElement(ydoc, slideId, { type: 'image', src, alt, x: Math.round((WIDTH - width) / 2), y: Math.round((HEIGHT - height) / 2), w: width, h: height })
}

// A table of empty cells, the first row its heading.
export function addTable (ydoc, slideId, { rows = 4, cols = 3, look = 'heading' } = {}) {
  const t = theme(ydoc)
  const lines = (n, size) => Array.from({ length: n }, () => ({ id: newId(), size }))
  const [down, across] = [lines(rows, 40), lines(cols, 720 / cols)]
  const cells = {}
  for (const r of down) for (const c of across) cells[`${r.id}:${c.id}`] = { size: 18, valign: 'middle' }
  const h = Math.min(400, rows * 40)
  return addElement(ydoc, slideId, { type: 'table', x: 120, y: Math.max(130, Math.round((HEIGHT - h) / 2)), w: 720, h, style: TABLE_LOOKS[look].style, look: TABLE_LOOKS[look].look(t), parts: look === 'heading' ? { first: true, rows: true } : { first: true }, grid: makeGrid({ rows: down, cols: across, cells }) })
}

// A chart, with numbers to start from: [['', 'Sales'], ['North', 4], …].
export const FIRST_NUMBERS = [['', $t('Series 1'), $t('Series 2')], [$t('First'), 4, 2], [$t('Second'), 3, 5], [$t('Third'), 6, 4], [$t('Fourth'), 5, 7]]
export function addChart (ydoc, slideId, { kind = 'column', numbers = FIRST_NUMBERS, title = null } = {}) {
  const rows = numbers.map(() => ({ id: newId() }))
  const cols = numbers[0].map(() => ({ id: newId() }))
  const cells = {}
  numbers.forEach((line, i) => line.forEach((v, j) => { if (v !== '' && v != null) cells[`${rows[i].id}:${cols[j].id}`] = v }))
  return addElement(ydoc, slideId, { type: 'chart', kind, title: title || undefined, legend: true, x: 180, y: 130, w: 600, h: 340, grid: makeGrid({ rows, cols, cells }) })
}

const along = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v))
// What a chart shows, for sheets' chart-draw.js: the data, and how.
export function chartOf (e) {
  const g = readGrid(e.grid)
  const [names, ...points] = g.rows
  const [labels, ...all] = g.cols
  const say = (v) => (v == null ? '' : String(v))
  return {
    labels: points.map((r) => say(g.cell(r, labels))),
    series: all.map((c, i) => { const { color, line, second } = g.about(c); return { name: say(g.cell(names, c)) || $t('Series {i}', { i: i + 1 }), color, line, second, values: points.map((r) => { const v = g.cell(r, c); return typeof v === 'number' ? v : null }) } }),
    colors: points.map((r) => g.about(r).color),
    ...(e.kind === 'scatter' && points.some((r) => along(g.cell(r, labels)) != null) ? { x: points.map((r) => along(g.cell(r, labels))) } : {})
  }
}

function addElement (ydoc, slideId, props, after) {
  const slide = slideMap(ydoc, slideId)
  if (!slide) return null
  const id = newId()
  ydoc.transact(() => {
    const el = new Y.Map()
    const elements = slide.get('elements')
    elements.set(id, el)
    const z = Math.max(0, ...[...elements.values()].map((e) => e.get?.('z') || 0)) + 1
    for (const [k, v] of Object.entries({ ...props, z })) if (v !== undefined) el.set(k, v)
    after?.()
  })
  return id
}

export function updateElement (ydoc, slideId, elId, patch) {
  const el = slideMap(ydoc, slideId)?.get('elements').get(elId)
  if (!el) return
  ydoc.transact(() => { for (const [k, v] of Object.entries(patch)) (v == null ? el.delete(k) : el.set(k, v)) })
}

export function deleteElement (ydoc, slideId, elId) {
  slideMap(ydoc, slideId)?.get('elements').delete(elId)
}

// Copies of boxes, for another slide or another presentation: kept in a
// document of their own, so they last as long as they're wanted.
export function copyElements (ydoc, slideId, ids) {
  const from = slideMap(ydoc, slideId)?.get('elements')
  const held = new Y.Doc()
  const list = held.getArray('boxes')
  held.transact(() => { for (const id of ids) if (from?.has(id)) list.push([from.get(id).clone()]) })
  return held
}

export function pasteElements (ydoc, slideId, held, { dx = 0, dy = 0 } = {}) {
  const to = slideMap(ydoc, slideId)?.get('elements')
  if (!to) return []
  const made = []
  ydoc.transact(() => {
    let z = Math.max(0, ...[...to.values()].map((e) => e.get('z') || 0))
    const turn = Math.max(0, ...[...to.values()].flatMap((e) => ACTS.map((k) => e.get(k)?.n || 0)))
    const groups = new Map()
    // (In the order they were stacked.)
    for (const e of held.getArray('boxes').toArray().sort((a, b) => (a.get('z') || 0) - (b.get('z') || 0))) {
      const id = newId()
      to.set(id, e.clone())
      const m = to.get(id)
      m.set('z', ++z)
      // (Its animation comes after the ones already there.)
      for (const k of ACTS) if (m.get(k)) m.set(k, { ...m.get(k), n: turn + (m.get(k).n || 0) })
      // (A copy of a group is a group of its own.)
      const group = m.get('group')
      if (group) { if (!groups.has(group)) groups.set(group, newId()); m.set('group', groups.get(group)) }
      if (dx) m.set('x', m.get('x') + dx)
      if (dy) m.set('y', m.get('y') + dy)
      made.push(id)
    }
  })
  return made
}

// Front or back of the stack.
export function restack (ydoc, slideId, elId, toFront) {
  const elements = slideMap(ydoc, slideId)?.get('elements')
  if (!elements?.has(elId)) return
  const zs = [...elements.values()].map((e) => e.get('z') || 0)
  elements.get(elId).set('z', toFront ? Math.max(...zs) + 1 : Math.min(...zs) - 1)
}

export function deleteSlide (ydoc, id) {
  if (slideIds(ydoc).length <= 1) return false
  ydoc.transact(() => {
    takeOut(ydoc.getArray(SLIDES), id)
    ydoc.getMap(SLIDE_DATA).delete(id)
  })
  return true
}

export function moveSlide (ydoc, id, to) {
  const from = slideIds(ydoc).indexOf(id)
  if (from >= 0 && from !== to) placeAt(ydoc.getArray(SLIDES), id, to)
}

export function duplicateSlide (ydoc, id) {
  const src = slideMap(ydoc, id)
  if (!src) return null
  const copy = newId()
  ydoc.transact(() => {
    ydoc.getMap(SLIDE_DATA).set(copy, src.clone())
    const order = ydoc.getArray(SLIDES)
    order.insert(order.toArray().indexOf(id) + 1, [copy])
  })
  return copy
}

export function theme (ydoc) {
  const deck = ydoc.getMap(DECK)
  const fg = deck.get('fg') || DEFAULT_THEME.fg
  return { font: deck.get('font') || DEFAULT_THEME.font, fg, title: deck.get('title') || fg, accent: deck.get('accent') || DEFAULT_THEME.accent, name: deck.get('theme') || null }
}

// Ready-made looks: a font, text and title colors, and a background for
// every slide. Boxes with their own colors keep them.
export const THEMES = {
  paper: { name: $t('Paper'), font: 'Georgia, serif', fg: '#1f2430', title: '#284b8c', bg: '#fbfbf9' },
  plain: { name: $t('Plain'), font: 'Arial, Helvetica, sans-serif', fg: '#1f2430', title: '#1f2430', bg: '#ffffff' },
  sage: { name: $t('Sage'), font: 'Georgia, serif', fg: '#22312a', title: '#2f6b4f', bg: '#e3ece4' },
  sand: { name: $t('Sand'), font: '"Times New Roman", Times, serif', fg: '#3b2f22', title: '#b4532a', bg: '#f3e6cf' },
  ink: { name: $t('Ink'), font: 'Georgia, serif', fg: '#e6e7ea', title: '#8fb0ec', bg: '#1f2430' },
  navy: { name: $t('Navy'), font: 'Verdana, sans-serif', fg: '#f3f4f7', title: '#f3c969', bg: '#1d2c4d' }
}

export function applyTheme (ydoc, key) {
  const t = THEMES[key]
  if (!t) return
  ydoc.transact(() => {
    const deck = ydoc.getMap(DECK)
    deck.set('theme', key)
    deck.set('font', t.font)
    deck.set('fg', t.fg)
    deck.set('title', t.title)
    for (const { id } of masters(ydoc)) slideMap(ydoc, id).set('bg', t.bg)
    for (const id of slideIds(ydoc)) { const s = slideMap(ydoc, id); if (masterOf(ydoc, id)) s.delete('bg'); else s.set('bg', t.bg) }
  })
}

// ---- masters: what's behind many slides, kept once --------------------------------------------

export const masters = (ydoc) => mapsIn(ydoc.getMap(MASTERS)).map(([id, m]) => ({ id, name: m.get('name') || $t('Master') }))
export const isMaster = (ydoc, id) => ydoc.getMap(MASTERS).has(id)
// A slide's master, or null.
export const masterOf = (ydoc, id) => { const m = ydoc.getMap(SLIDE_DATA).get(id)?.get('master'); return m && isMaster(ydoc, m) ? m : null }
export const slidesOn = (ydoc, masterId) => slideIds(ydoc).filter((id) => masterOf(ydoc, id) === masterId)

// A new one that looks like what's behind a slide now, for it and the
// slides with the same behind them.
export function makeMaster (ydoc, slideId) {
  const id = newId()
  const { bg, backdrop } = readSlide(ydoc, slideId)
  const same = (x) => { const s = readSlide(ydoc, x); return s.bg === bg && behindOf(s) === behindOf({ backdrop }) }
  const on = slideIds(ydoc).filter(same)
  ydoc.transact(() => {
    const m = new Y.Map()
    ydoc.getMap(MASTERS).set(id, m)
    m.set('name', $t('Master {n}', { n: masters(ydoc).length }))
    m.set('bg', bg)
    m.set('elements', new Y.Map())
    backdrop.forEach(({ id: _id, words, text, z: _z, ...e }) => addElement(ydoc, id, { ...e, text: text ? text.clone() : e.type === 'image' ? undefined : wordsIn(words || '') }))
    setMaster(ydoc, on, id)
  })
  return id
}
const wordsIn = (words) => { const f = new Y.XmlFragment(); f.insert(0, words.split('\n').map((w) => { const p = new Y.XmlElement('paragraph'); if (w) p.insert(0, [new Y.XmlText(w)]); return p })); return f }

// (null: nothing behind them any more.)
export function setMaster (ydoc, ids, masterId) {
  ydoc.transact(() => {
    for (const id of ids) {
      const slide = ydoc.getMap(SLIDE_DATA).get(id)
      if (!slide) continue
      const { bg } = readSlide(ydoc, id)
      slide.delete('backdrop')
      if (masterId) { slide.set('master', masterId); slide.delete('bg') } else { slide.delete('master'); slide.set('bg', bg) }
    }
  })
}

export function deleteMaster (ydoc, id) {
  ydoc.transact(() => { setMaster(ydoc, slidesOn(ydoc, id), null); ydoc.getMap(MASTERS).delete(id) })
}

// What's behind a slide as one line, to tell whether it's changed.
export const behindOf = (s) => (s.backdrop.length ? JSON.stringify(s.backdrop.map(({ text, grid, ...e }) => [e, text?.toString(), grid && gridJson(grid, (t) => t?.toString())])) : '')

// How a slide arrives when presenting.
export const TRANSITIONS = { none: $t('None'), fade: $t('Fade'), push: $t('Push'), zoom: $t('Zoom') }

export function setTransition (ydoc, ids, kind) {
  ydoc.transact(() => {
    for (const id of ids) {
      const slide = slideMap(ydoc, id)
      if (!slide) continue
      if (!kind || kind === 'none') slide.delete('transition')
      else if (TRANSITIONS[kind]) slide.set('transition', kind)
    }
  })
}

// ---- reading -------------------------------------------------------------------

// Boxes as plain objects, in stacking order.
const boxesOf = (slide) => mapsIn(slide.get('elements')).map(([elId, m]) => {
  const props = {}
  for (const [k, v] of m.entries()) if (!(v instanceof Y.AbstractType)) props[k] = v
  return { id: elId, ...props, text: m.get('text') || null, ...(m.has('grid') ? { grid: m.get('grid') } : {}) }
}).sort((a, b) => (a.z || 0) - (b.z || 0))

// Plain objects for one slide.
export function readSlide (ydoc, id) {
  const slide = mapAt(ydoc.getMap(SLIDE_DATA), id) || mapAt(ydoc.getMap(MASTERS), id)
  if (!slide) return null
  const master = mapAt(ydoc.getMap(MASTERS), slide.get('master'))
  return { id, bg: slide.get('bg') || master?.get('bg') || '#ffffff', elements: boxesOf(slide), notes: slide.get('notes')?.toString() || '', transition: slide.get('transition') || 'none', hidden: slide.get('hidden') === true, master: master ? slide.get('master') : null, masterName: master?.get('name') || '', backdrop: master ? boxesOf(master) : ydoc.getMap(DECK).get('backdrops')?.[slide.get('backdrop')] || [] }
}

// Text of a rich-text fragment, one line per paragraph.
export function plainText (frag) {
  if (!frag) return ''
  const lines = []
  const walk = (node) => {
    if (node instanceof Y.XmlText) return node.toString().replace(/<[^>]+>/g, '')
    if (node instanceof Y.XmlElement && ['paragraph', 'heading'].includes(node.nodeName)) { lines.push(node.toArray().map(walk).join('')); return '' }
    node.toArray?.().forEach(walk)
    return ''
  }
  frag.toArray().forEach(walk)
  return lines.join('\n')
}

// What a table or a chart says, a line for each row.
export function gridText (e) {
  const g = readGrid(e.grid)
  return g ? g.rows.map((r) => g.cols.map((c) => { const v = g.cell(r, c); return v == null ? '' : typeof v === 'object' ? plainText(v.text) : String(v) }).join('\t').trimEnd()).join('\n') : ''
}
export const wordsOf = (e) => (e.text ? plainText(e.text) : e.grid ? [e.title, gridText(e)].filter(Boolean).join('\n') : '')
export const gridOf = (e, wordsIn = plainText) => gridJson(e.grid, wordsIn)

// Paragraphs as runs, for export: [{ bullet, runs: [{ text, bold, italic, underline, color, size }] }].
export function paragraphs (frag) {
  const out = []
  const walk = (node, bullet) => {
    if (node instanceof Y.XmlElement && ['paragraph', 'heading'].includes(node.nodeName)) {
      const runs = []
      for (const child of node.toArray()) {
        if (!(child instanceof Y.XmlText)) continue
        for (const d of child.toDelta()) {
          if (typeof d.insert !== 'string') continue
          const a = d.attributes || {}
          runs.push({ text: d.insert, bold: Boolean(a.bold), italic: Boolean(a.italic), underline: Boolean(a.underline), color: a.textStyle?.color || null, size: a.textStyle?.fontSize ? parseFloat(a.textStyle.fontSize) : null })
        }
      }
      out.push({ bullet, runs })
      return
    }
    const isList = node instanceof Y.XmlElement && (node.nodeName === 'bulletList' || node.nodeName === 'orderedList')
    node.toArray?.().forEach((c) => walk(c, isList ? (node.nodeName === 'orderedList' ? 'number' : 'bullet') : bullet))
  }
  frag?.toArray().forEach((n) => walk(n, null))
  return out
}

export function preview (ydoc) {
  return slideIds(ydoc).slice(0, 3).map((id) => (readSlide(ydoc, id)?.elements || []).map(wordsOf).join(' ')).join(' · ').replace(/\s+/g, ' ').trim().slice(0, 200)
}

// The first slide in brief, for the Drive thumbnail.
export function thumbnail (ydoc) {
  const [first] = slideIds(ydoc)
  const s = first && readSlide(ydoc, first)
  if (!s) return null
  return {
    bg: s.bg,
    font: theme(ydoc).font,
    count: slideIds(ydoc).length,
    boxes: s.elements.slice(0, 8).map((e) => ({ type: e.type, x: e.x, y: e.y, w: e.w, h: e.h, fill: e.fill || null, text: wordsOf(e).slice(0, 80), size: e.size || 20, align: e.align || 'left', bold: Boolean(e.bold) }))
  }
}

// Puts plain words in a box in place of its own, a paragraph a line. A line
// that starts with "- " has a bullet; in a box that's a list, they all do.
export function setWords (frag, text) {
  const list = frag.toArray()[0]?.nodeName
  const always = list === 'bulletList' || list === 'orderedList' ? list : null
  const nodes = []
  const words = (line) => { const p = new Y.XmlElement('paragraph'); if (line) p.insert(0, [new Y.XmlText(line)]); return p }
  for (const line of String(text).split('\n')) {
    const bullet = /^\s*[-•*] /.test(line)
    if (!bullet && !always) { nodes.push(words(line)); continue }
    const kind = always || 'bulletList'
    let into = nodes.at(-1)
    if (into?.kind !== kind) nodes.push(into = { kind, items: [] })
    into.items.push(words(bullet ? line.replace(/^\s*[-•*] /, '') : line))
  }
  const doc = () => {
    if (frag.length) frag.delete(0, frag.length)
    frag.insert(0, nodes.map((n) => {
      if (!n.kind) return n
      const all = new Y.XmlElement(n.kind)
      all.insert(0, n.items.map((p) => { const item = new Y.XmlElement('listItem'); item.insert(0, [p]); return item }))
      return all
    }))
  }
  frag.doc ? frag.doc.transact(doc) : doc()
}
