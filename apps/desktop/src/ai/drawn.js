// What an AI can do with files that are drawn: presentations, whiteboards,
// designs and maps. Each is read as a line for each thing in it, with its id
// and where it is, and changed by those. (tools.js has the rest.)

import * as Y from 'yjs'
import { SLIDE_DATA, LAYOUTS, WIDTH, HEIGHT, addChart, addShape as addSlideShape, addSlide, addTable, addText, deleteElement, deleteSlide, gridOf, hideSlide, moveSlide, readSlide, setWords, slideIds, slideMap, updateElement, wordsOf } from '@commonplace/slides/model'
import { readGrid } from '@commonplace/slides/grid'
import { SHAPES, addDiagram, addShape, allShapes, deleteShapes, extent, readShape, tidy, updateShape } from '@commonplace/whiteboard/model'
import { DIAGRAM_BOXES, parseMermaid } from '@commonplace/whiteboard/diagram'
import { FRAME_SIZES, adopt, placed, removeShapes } from '@commonplace/design/model'
import { readBook } from '@commonplace/design/book'
import { TYPES as MAP_TYPES, LEAST, addItems, addLayer, cleanPoints, readItems, readLayers, removeItems, setItem, sizeOf } from '@commonplace/maps/model'
import { Refused } from '../table-words.js'

const MOST = 500 // things in one go
const MOST_SHOWN_POINTS = 40
const FILE = { type: 'string', description: 'The file’s id, from list_files or search' }
const write = { readOnlyHint: false, destructiveHint: true, openWorldHint: false }

export const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const isColor = (c) => /^#[0-9a-f]{6}$/i.test(c || '')
const short = (n) => Math.round(n * 10) / 10
const line = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '')))
const what = (list) => list.filter(([n]) => n).map(([n, word]) => `${word} ${n}`).join(', ')

// Text made into `next`, changing only what's between the first and last
// letters that differ, so what others are typing elsewhere stays.
export function writeText (ytext, next) {
  const was = ytext.toString()
  let a = 0
  while (a < was.length && a < next.length && was[a] === next[a]) a++
  let b = 0
  while (b < was.length - a && b < next.length - a && was[was.length - 1 - b] === next[next.length - 1 - b]) b++
  const change = () => { if (was.length - a - b) ytext.delete(a, was.length - a - b); if (next.length - a - b) ytext.insert(a, next.slice(a, next.length - b)) }
  ytext.doc ? ytext.doc.transact(change, 'local') : change()
}

// Only the fields it may set, checked: { name: check }. A check says what it
// becomes, or undefined when that isn't something it can be.
const isNumber = (lo, hi) => (v) => (Number.isFinite(v) && v >= lo && v <= hi ? v : undefined)
const words = (most) => (v) => (typeof v === 'string' ? v.slice(0, most) : undefined)
const color = (v) => (isColor(v) ? v.toLowerCase() : undefined)
const oneOf = (...list) => (v) => (list.includes(v) ? v : undefined)
const onOff = (v) => (typeof v === 'boolean' ? v : undefined)
function fieldsOf (given, checks, where) {
  const out = {}
  for (const [k, v] of Object.entries(given)) {
    if (!Object.hasOwn(checks, k)) throw new Refused(`${where} has no “${k}”. It has: ${Object.keys(checks).join(', ')}. Nothing was changed.`)
    if ((out[k] = checks[k](v)) === undefined) throw new Refused(`${where}: ${JSON.stringify(v)?.slice(0, 80)} isn’t something “${k}” can be. Nothing was changed.`)
  }
  return out
}
function limited (...lists) {
  const n = lists.reduce((s, l) => s + l.length, 0)
  if (!n) throw new Refused('Say what to add, update or delete.')
  if (n > MOST) throw new Refused(`Up to ${MOST} changes at a time.`)
}

// ---- presentations ------------------------------------------------------------------------

const SLIDE_BOXES = ['text', 'rect', 'round', 'ellipse', 'table', 'chart']
const CHARTS = ['column', 'bar', 'line', 'area', 'pie', 'doughnut']
const boxNote = `A box: { type (${SLIDE_BOXES.join(', ')}), x, y, w, h, text, size, color, fill, align }. A slide is ${WIDTH} wide and ${HEIGHT} high. In text, each line is a paragraph, and one starting with "- " has a bullet. A table or chart has rows: [["", "2026"], ["Tickets", 1200]], with headings first, and a chart has chart (${CHARTS.join(', ')}) and title.`
const PLACE = { x: isNumber(-WIDTH, WIDTH * 2), y: isNumber(-HEIGHT, HEIGHT * 2), w: isNumber(1, WIDTH * 2), h: isNumber(1, HEIGHT * 2) }
const LOOK = { size: isNumber(4, 300), color, fill: color, align: oneOf('left', 'center', 'right'), bold: onOff }
const cells = (v) => (Array.isArray(v) && v.length && v.length <= 60 && v.every((r) => Array.isArray(r) && r.length === v[0].length && r.length && r.length <= 20 && r.every((c) => c == null || ['string', 'number'].includes(typeof c))) ? v : undefined)
const NEW_BOX = { type: oneOf(...SLIDE_BOXES), ...PLACE, ...LOOK, text: words(20000), rows: cells, chart: oneOf(...CHARTS), title: words(300) }
const OLD_BOX = { slide: words(80), box: words(80), ...PLACE, ...LOOK, text: words(20000) }
const SLIDE = { title: words(2000), text: words(20000), notes: words(50000), background: color, hidden: onOff, at: isNumber(1, 10000) }

export function slidesText (ydoc) {
  return slideIds(ydoc).map((id, i) => {
    const s = readSlide(ydoc, id)
    return [`## Slide ${i + 1} (id ${id}${s.bg !== '#ffffff' ? `, background ${s.bg}` : ''}${s.hidden ? ', hidden' : ''})`,
      ...s.elements.map((e) => line({ box: e.id, type: e.type === 'shape' ? e.shape : e.type, role: e.role, x: short(e.x), y: short(e.y), w: short(e.w), h: short(e.h), text: e.grid ? undefined : wordsOf(e), rows: e.grid ? gridOf(e) && wordsOf(e).split('\n').map((r) => r.split('\t')) : undefined, size: e.size, color: e.color, fill: e.fill })),
      s.notes ? `Notes: ${s.notes}` : ''].filter(Boolean).join('\n')
  }).join('\n\n')
}

function addBox (ydoc, slide, b) {
  const { type, text, rows, chart, title, bold, color: ink, ...rest } = b
  const put = (id) => { updateElement(ydoc, slide, id, { ...rest, ...(ink ? { color: ink } : {}), ...(bold !== undefined ? { bold: bold || null } : {}) }); return id }
  if (type === 'chart') return put(addChart(ydoc, slide, { kind: chart || 'column', numbers: rows, title }))
  if (type === 'table') {
    const id = put(addTable(ydoc, slide, { rows: rows.length, cols: rows[0].length }))
    const g = readGrid(slideMap(ydoc, slide).get('elements').get(id).get('grid'))
    g.rows.forEach((r, i) => g.cols.forEach((c, j) => { const cell = g.cell(r, c); if (cell?.text && rows[i][j] != null) setWords(cell.text, String(rows[i][j])) }))
    return id
  }
  const id = put(type === 'text' ? addText(ydoc, slide) : addSlideShape(ydoc, slide, { shape: type }))
  if (text) setWords(slideMap(ydoc, slide).get('elements').get(id).get('text'), text)
  return id
}
const partOf = (ydoc, slide, role) => readSlide(ydoc, slide).elements.find((e) => e.role === role)
function setPart (ydoc, slide, role, text) { const e = partOf(ydoc, slide, role); if (e) setWords(slideMap(ydoc, slide).get('elements').get(e.id).get('text'), text) }

function checkBox (b, where) {
  const out = fieldsOf(b, NEW_BOX, where)
  if (!out.type) throw new Refused(`${where} needs a type. Nothing was changed.`)
  if (['table', 'chart'].includes(out.type) && !out.rows) throw new Refused(`${where} needs rows. Nothing was changed.`)
  return out
}

const changeSlides = {
  name: 'change_slides',
  description: 'Adds, changes, moves and deletes slides of a presentation, and the boxes on them. Read the file first for the ids and where everything is.',
  input: {
    file: FILE,
    add: { type: 'array', items: { type: 'object' }, description: `New slides: [{ layout (${Object.keys(LAYOUTS).join(', ')}), title, text, notes, background, at (its number), boxes }]. ${boxNote}` },
    update: { type: 'array', items: { type: 'object' }, description: 'Slides to change: [{ slide (its id), title, text, notes, background, hidden, at }]' },
    delete: { type: 'array', items: { type: 'string' }, description: 'Slides to delete, by id' },
    add_boxes: { type: 'array', items: { type: 'object' }, description: 'New boxes on slides that are there: as in add, each with slide (its id)' },
    update_boxes: { type: 'array', items: { type: 'object' }, description: 'Boxes to change: [{ slide, box (its id), x, y, w, h, text, size, color, fill, align, bold }]' },
    delete_boxes: { type: 'array', items: { type: 'object' }, description: 'Boxes to delete: [{ slide, box }]' }
  },
  needs: ['file'],
  hints: write,
  run (ctx, { file, add = [], update = [], delete: gone = [], add_boxes: boxes = [], update_boxes: changed = [], delete_boxes: goneBoxes = [] }) {
    const f = ctx.file(file, 'change')
    if (f.kind !== 'slides') throw new Refused('That isn’t a presentation.')
    limited(add, update, gone, boxes, changed, goneBoxes)
    const { ydoc } = ctx.doc(f.docId)
    const here = new Set(slideIds(ydoc))
    const isHere = (id) => { if (!here.has(id)) throw new Refused(`There’s no slide ${id}. Nothing was changed.`); return id }
    const isBox = (slide, id) => { if (!slideMap(ydoc, isHere(slide)).get('elements').has(id)) throw new Refused(`There’s no box ${id} on slide ${slide}. Nothing was changed.`); return id }
    // (All of it checked before any of it's done.)
    const adding = add.map(({ layout = 'content', boxes: on = [], ...s }, i) => {
      if (!LAYOUTS[layout]) throw new Refused(`There’s no layout “${layout}”. Nothing was changed.`)
      return { layout, on: on.map((b, j) => checkBox(b, `Box ${j + 1} of slide ${i + 1}`)), ...fieldsOf(s, SLIDE, `Slide ${i + 1}`) }
    })
    const updating = update.map(({ slide, ...s }) => [isHere(slide), fieldsOf(s, SLIDE, `Slide ${slide}`)])
    gone.forEach(isHere)
    if (gone.length >= here.size + add.length) throw new Refused('A presentation has at least one slide. Nothing was changed.')
    const onSlides = boxes.map(({ slide, ...b }, i) => [isHere(slide), checkBox(b, `Box ${i + 1}`)])
    const boxChanges = changed.map((b) => { isBox(b.slide, b.box); const { slide, box, ...rest } = fieldsOf(b, OLD_BOX, `Box ${b.box}`); return [slide, box, rest] })
    goneBoxes.forEach((b) => isBox(b.slide, b.box))
    const about = (id, { title, text, notes, background, hidden, at }) => {
      if (title !== undefined) setPart(ydoc, id, 'title', title)
      if (text !== undefined) setPart(ydoc, id, 'body', text)
      if (notes !== undefined) writeText(slideMap(ydoc, id).get('notes'), notes)
      if (background) ydoc.getMap(SLIDE_DATA).get(id).set('bg', background)
      if (hidden !== undefined) hideSlide(ydoc, id, hidden)
      if (at !== undefined) moveSlide(ydoc, id, Math.min(slideIds(ydoc).length, at) - 1)
    }
    const made = []
    const says = [what([[add.length, 'added'], [update.length, 'changed'], [gone.length, 'deleted']].map(([n, w]) => [n && count(n, 'slide'), w])), what([[boxes.length, 'added'], [changed.length, 'changed'], [goneBoxes.length, 'deleted']].map(([n, w]) => [n && `${n} ${n === 1 ? 'box' : 'boxes'}`, w]))].filter(Boolean).join(', ')
    ctx.changing(f, says[0].toUpperCase() + says.slice(1), () => ydoc.transact(() => {
      for (const { layout, on, ...s } of adding) { const id = addSlide(ydoc, { layout }); about(id, s); const its = on.map((b) => addBox(ydoc, id, b)); made.push(`slide ${id}${its.length ? ` with boxes ${its.join(', ')}` : ''}`) }
      for (const [id, s] of updating) about(id, s)
      for (const [slide, b] of onSlides) made.push(`box ${addBox(ydoc, slide, b)}`)
      for (const [slide, box, { text, bold, ...rest }] of boxChanges) {
        updateElement(ydoc, slide, box, { ...rest, ...(bold !== undefined ? { bold: bold || null } : {}) })
        const frag = slideMap(ydoc, slide).get('elements').get(box).get('text')
        if (text !== undefined && frag) setWords(frag, text)
      }
      for (const { slide, box } of goneBoxes) deleteElement(ydoc, slide, box)
      for (const id of gone) deleteSlide(ydoc, id)
    }, 'local'), { at: () => { const slide = [...updating.map(([id]) => id), ...onSlides.map(([id]) => id), ...boxChanges.map(([id]) => id)].at(-1) || slideIds(ydoc).at(-1); return { slides: { slide, el: boxChanges.at(-1)?.[1] || null } } } })
    return `Done: ${says}.${made.length ? ` New: ${made.join('; ')}.` : ''}`
  }
}

// An outline as slides: each "# heading" begins one.
export function slidesFrom (ydoc, outline) {
  const parts = String(outline || '').split(/^# /m).map((p) => p.trim()).filter(Boolean)
  if (!parts.length) return
  const [first] = slideIds(ydoc)
  parts.slice(0, 200).forEach((p, i) => {
    const [title, ...rest] = p.split('\n')
    const id = i ? addSlide(ydoc, { layout: rest.join('').trim() ? 'content' : 'section' }) : first
    setPart(ydoc, id, 'title', title.trim())
    setPart(ydoc, id, 'body', rest.join('\n').trim())
  })
}

// ---- whiteboards and designs --------------------------------------------------------------

const ON_BOARD = ['sticky', 'rect', 'ellipse', 'text', 'connector', ...Object.keys(DIAGRAM_BOXES).filter((t) => t !== 'icon')]
const IN_DESIGN = ['frame', 'rect', 'ellipse', 'polygon', 'text', 'line']
const FAR = isNumber(-1e6, 1e6)
const LONG = isNumber(1, 20000)
const SHAPE = {
  x: FAR, y: FAR, w: LONG, h: LONG, text: words(20000), name: words(200), color, size: isNumber(4, 1000), turn: isNumber(-360, 360)
}
const DRESS = { stroke: color, strokeWidth: isNumber(0, 200), radius: isNumber(0, 2000), opacity: isNumber(0, 100), weight: isNumber(100, 900), align: oneOf('left', 'center', 'right') }
const shapeKind = (f) => { if (!['whiteboard', 'design'].includes(f.kind)) throw new Refused('That isn’t a whiteboard or a design.'); return f.kind }

export function shapesText (ydoc, kind) {
  const all = kind === 'design' ? placed(ydoc) : allShapes(ydoc)
  if (!all.length) return ''
  const by = new Map(all.map((s) => [s.id, s]))
  return all.map((s) => {
    const on = s.parent && by.get(s.parent)
    return line({ id: s.id, type: s.type, name: s.name, on: on ? on.id : undefined, x: s.type === 'connector' ? undefined : short(s.x - (on?.x || 0)), y: s.type === 'connector' ? undefined : short(s.y - (on?.y || 0)), w: s.type === 'connector' ? undefined : short(s.w), h: s.type === 'connector' ? undefined : short(s.h), text: s.text, from: s.from, to: s.to, color: s.color, size: s.text ? s.size : undefined, turn: s.turn || undefined, locked: s.locked || undefined })
  }).join('\n')
}

const changeShapes = {
  name: 'change_shapes',
  description: 'Adds, changes and deletes shapes on a whiteboard or a design. Read the file first for the ids and where everything is. On a whiteboard, `diagram` adds a whole flowchart, laid out, which is better than placing boxes one by one.',
  input: {
    file: FILE,
    add: { type: 'array', items: { type: 'object' }, description: `New shapes: [{ type, x, y, w, h, text, color, size, name, turn, key }]. On a whiteboard: ${ON_BOARD.join(', ')}; a connector has from and to instead of a place. In a design: ${IN_DESIGN.join(', ')}, with stroke, strokeWidth, radius, opacity, weight and align; on: a frame, and then x and y are from its corner. key is a name of your own for a new shape, for from, to and on.` },
    update: { type: 'array', items: { type: 'object' }, description: 'Shapes to change: [{ id, and what to change }]' },
    delete: { type: 'array', items: { type: 'string' }, description: 'Ids' },
    diagram: { type: 'string', description: 'For a whiteboard: a Mermaid flowchart, starting with "flowchart TD" or "flowchart LR"' },
    arrange: { type: 'string', enum: ['down', 'right'], description: 'For a whiteboard: lays out the shapes joined by connectors in this direction afterward' }
  },
  needs: ['file'],
  hints: write,
  run (ctx, { file, add = [], update = [], delete: gone = [], diagram, arrange }) {
    const f = ctx.file(file, 'change')
    const design = shapeKind(f) === 'design'
    const { ydoc } = ctx.doc(f.docId)
    if (!diagram && !arrange) limited(add, update, gone)
    if ((diagram || arrange) && design) throw new Refused('Diagrams are for whiteboards.')
    const book = design && readBook(ydoc)
    if (book && (add.length || gone.length)) throw new Refused('In a publication, you can change what’s there but not add or delete. Nothing was changed.')
    let flow = null
    if (diagram) { try { flow = parseMermaid(diagram) } catch (err) { throw new Refused(err.message) } }
    const types = design ? IN_DESIGN : ON_BOARD
    const checks = design ? { ...SHAPE, ...DRESS } : SHAPE
    const all = new Map((design ? placed(ydoc) : allShapes(ydoc)).map((s) => [s.id, s]))
    const keys = new Set(add.map((s) => s.key).filter(Boolean))
    const known = (id, where) => { if (id != null && !all.has(id) && !keys.has(id)) throw new Refused(`${where}: there’s no shape ${id}. Nothing was changed.`); return id ?? null }
    const adding = add.map(({ type, key, from, to, on, ...rest }, i) => {
      const where = `Shape ${i + 1}`
      if (!types.includes(type)) throw new Refused(`${where}: “${type}” isn’t a type here. It can be ${types.join(', ')}. Nothing was changed.`)
      if (on != null && !design) throw new Refused(`${where}: only shapes in a design are on frames. Nothing was changed.`)
      if (type === 'connector' && !(from != null && to != null)) throw new Refused(`${where} needs from and to. Nothing was changed.`)
      return { type, key, from: known(from, where), to: known(to, where), on: known(on, where), fields: fieldsOf(rest, checks, where) }
    })
    const updating = update.map(({ id, ...rest }) => {
      const s = all.get(id)
      if (!s) throw new Refused(`There’s no shape ${id}. Nothing was changed.`)
      if (s.locked) throw new Refused(`Shape ${id} is locked. Nothing was changed.`)
      const fields = fieldsOf(rest, checks, `Shape ${id}`)
      if (book && ['x', 'y', 'w', 'h'].some((k) => k in fields)) throw new Refused('In a publication, shapes can’t be moved from here. Nothing was changed.')
      const frame = all.get(s.parent)
      if (frame) { if ('x' in fields) fields.x += frame.x; if ('y' in fields) fields.y += frame.y }
      return [id, fields]
    })
    for (const id of gone) if (!all.has(id) || all.get(id).locked) throw new Refused(`${all.has(id) ? `Shape ${id} is locked` : `There’s no shape ${id}`}. Nothing was changed.`)
    const says = [flow && `added a diagram of ${count(flow.nodes.length, 'box').replace(/boxs$/, 'boxes')}`, what([[add.length, 'added'], [update.length, 'changed'], [gone.length, 'deleted']].map(([n, w]) => [n && count(n, 'shape'), w])), arrange && 'arranged them'].filter(Boolean).join(', ')
    const ids = new Map()
    const made = []
    ctx.changing(f, says[0].toUpperCase() + says.slice(1), () => ydoc.transact(() => {
      const at = (id) => ids.get(id) || id
      // (Frames first, and connectors last, so what they need is there.)
      const turn = (s) => (s.type === 'frame' ? 0 : s.type === 'connector' ? 2 : 1)
      for (const s of [...adding].sort((a, b) => turn(a) - turn(b))) {
        const frame = s.on && readShape(ydoc, at(s.on))
        const { x = 0, y = 0, ...fields } = s.fields
        const [w, h] = s.type === 'frame' ? FRAME_SIZES[1][1][0].slice(1) : []
        const id = addShape(ydoc, { type: s.type, ...(w ? { w, h, name: 'Frame', color: '#ffffff' } : {}), ...(s.type === 'polygon' ? { w: 160, h: 160, sides: 5, star: 0, color: '#3b6fd8' } : {}), ...fields, ...(s.type === 'connector' ? { from: at(s.from), to: at(s.to), route: 'elbow' } : { x: x + (frame?.x || 0), y: y + (frame?.y || 0) }), ...(frame ? { parent: frame.id } : {}) })
        if (s.key) ids.set(s.key, id)
        made.push(id)
      }
      for (const [id, { text, ...fields }] of updating) {
        updateShape(ydoc, id, fields)
        const was = ydoc.getMap(SHAPES).get(id).get('text')
        if (text !== undefined && was instanceof Y.Text) writeText(was, text)
      }
      if (gone.length) (design ? removeShapes : deleteShapes)(ydoc, gone)
      if (flow) { const b = extent(allShapes(ydoc)); made.push(...addDiagram(ydoc, flow, b ? { x: b.x, y: b.y + b.h + 120 } : {})) }
      if (arrange) { const boxes = new Set(allShapes(ydoc).filter((s) => s.type === 'connector').flatMap((c) => [c.from, c.to]).filter(Boolean)); tidy(ydoc, [...boxes], { direction: arrange }) }
      if (design && !book) adopt(ydoc, [...made, ...updating.filter(([, x]) => 'x' in x || 'y' in x).map(([id]) => id)].filter((id) => readShape(ydoc, id)?.type !== 'frame'))
    }, 'local'), { at: () => ({ board: { at: null, sel: [...made, ...updating.map(([id]) => id)].slice(-20) } }) })
    return `Done: ${says}.${made.length ? ` New ids, frames first: ${made.join(', ')}` : ''}`
  }
}
export const drawFrom = (ydoc, mermaid) => { if (String(mermaid || '').trim()) { try { addDiagram(ydoc, parseMermaid(mermaid)) } catch (err) { throw new Refused(err.message) } } }

// ---- maps ---------------------------------------------------------------------------------

export function mapText (ydoc) {
  const layers = new Map(readLayers(ydoc).map((l) => [l.id, l.name]))
  return [`Layers: ${[...layers.values()].join(', ') || 'none'}`, 'Points are [longitude, latitude].', ...readItems(ydoc).map((i) => {
    const every = Math.ceil(i.points.length / MOST_SHOWN_POINTS)
    const size = sizeOf(i)
    return line({ id: i.id, type: i.type, name: i.name, note: i.note, color: i.color, layer: layers.get(i.layer), meters: i.type === 'route' ? Math.round(size) : undefined, square_meters: i.type === 'area' ? Math.round(size) : undefined, points: i.points.filter((_, n) => n % every === 0 || n === i.points.length - 1).map((p) => p.slice(0, 2)), of: every > 1 ? `${i.points.length} points` : undefined })
  })].join('\n')
}

const ITEM = { type: oneOf(...MAP_TYPES), name: words(300), note: words(20000), color, layer: words(200), points: (v) => { const p = cleanPoints(v); return p.length && p.length === v.length ? p : undefined } }
const changeMap = {
  name: 'change_map',
  description: 'Adds, changes and deletes places, routes and areas on a map. A place has one point, a route two or more, an area three or more.',
  input: {
    file: FILE,
    add: { type: 'array', items: { type: 'object' }, description: 'New ones: [{ type (place, route, area), points: [[longitude, latitude], …], name, note, color, layer (by name; a new one is made) }]' },
    update: { type: 'array', items: { type: 'object' }, description: 'Ones to change: [{ id, name, note, color, layer, points }]' },
    delete: { type: 'array', items: { type: 'string' }, description: 'Ids' }
  },
  needs: ['file'],
  hints: write,
  run (ctx, { file, add = [], update = [], delete: gone = [] }) {
    const f = ctx.file(file, 'change')
    if (f.kind !== 'map') throw new Refused('That isn’t a map.')
    limited(add, update, gone)
    const { ydoc } = ctx.doc(f.docId)
    const all = new Map(readItems(ydoc).map((i) => [i.id, i]))
    const adding = add.map((x, i) => {
      const it = fieldsOf(x, ITEM, `Item ${i + 1}`)
      if (!it.type || !(it.points?.length >= LEAST[it.type])) throw new Refused(`Item ${i + 1} needs a type and enough points: ${LEAST[it.type] || 1} or more, each [longitude, latitude]. Nothing was changed.`)
      return it
    })
    const updating = update.map(({ id, ...x }) => {
      if (!all.has(id)) throw new Refused(`There’s nothing on the map with the id ${id}. Nothing was changed.`)
      const { type: _, ...checks } = ITEM
      const it = fieldsOf(x, checks, `Item ${id}`)
      if (it.points && it.points.length < LEAST[all.get(id).type]) throw new Refused(`Item ${id} needs more points. Nothing was changed.`)
      return [id, it]
    })
    for (const id of gone) if (!all.has(id)) throw new Refused(`There’s nothing on the map with the id ${id}. Nothing was changed.`)
    const says = what([[add.length, 'added'], [update.length, 'changed'], [gone.length, 'deleted']].map(([n, w]) => [n && count(n, 'item'), w]))
    let ids = []
    ctx.changing(f, says[0].toUpperCase() + says.slice(1), () => ydoc.transact(() => {
      const layer = (name) => (name ? readLayers(ydoc).find((l) => l.name.toLowerCase() === name.toLowerCase())?.id || addLayer(ydoc, name) : null)
      ids = addItems(ydoc, adding.map((i) => ({ ...i, layer: layer(i.layer) })))
      for (const [id, it] of updating) setItem(ydoc, id, 'layer' in it ? { ...it, layer: layer(it.layer) } : it)
      removeItems(ydoc, gone)
    }, 'local'))
    return `Done: ${says}.${ids.length ? ` New ids: ${ids.join(', ')}` : ''}`
  }
}

export const DRAWN = [changeSlides, changeShapes, changeMap]
export const drawnText = { slides: slidesText, whiteboard: shapesText, design: shapesText, map: mapText }
export const CHANGE_WITH = { sheet: ['set_cells', 'a spreadsheet'], table: ['change_records', 'a table'], project: ['change_tasks', 'a project'], slides: ['change_slides', 'a presentation'], whiteboard: ['change_shapes', 'a whiteboard'], design: ['change_shapes', 'a design'], map: ['change_map', 'a map'] }
