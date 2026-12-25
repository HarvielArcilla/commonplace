// A design that's a publication: pages of one size, in order, on their own
// or facing each other, with margins and columns to line things up with, and
// master pages whose things show on every page made from them. No DOM code.
//
//   ydoc.getMap('design.book')   name -> value. It's a publication when it
//                                has a w and an h (canvas units, 96 to the
//                                inch, as everywhere in a design):
//     facing                     pages 2 and 3 side by side, and so on
//     top, bottom, inside, outside   margins (inside: by the fold)
//     cols, gutter, bleed, grid  grid: baselines this far apart (0: none)
//     first                      the number of the first page
//   on a frame that's a page:  page: its place in the order; from: its master
//   on a frame that's a master: master: its place among the masters
//   on a story frame:           fills: it's as large as the margins leave
//
// Where a page is on the canvas follows from the order, wherever it's drawn:
// nobody's computer moves pages about for the others, so two people adding
// pages at once get both, in one order, and what's on them goes along.

import { $t } from '@commonplace/words'
import { addShape, allShapes, bounds, SHAPES, updateShape } from '@commonplace/whiteboard/model'
import { between } from '@commonplace/core/fields'

export const BOOK = 'design.book'
const PER_MM = 96 / 25.4
export const mm = (n) => n * PER_MM
export const inMm = (px) => px / PER_MM
const GAP = 120 // between spreads
const ASIDE = 160 // between the masters and the pages

export const PAGE_SIZES = [['A4', 210, 297], ['A5', 148, 210], ['A3', 297, 420], [$t('Letter'), 215.9, 279.4], [$t('Half letter'), 139.7, 215.9], [$t('Tabloid'), 279.4, 431.8], [$t('Square'), 210, 210], [$t('Paperback'), 129, 198]]

const num = (v, lo, hi, or) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : or)
export function readBook (ydoc) {
  const m = ydoc.getMap(BOOK)
  if (!Number.isFinite(m.get('w')) || !Number.isFinite(m.get('h'))) return null
  const [w, h] = [num(m.get('w'), 40, 6000, 794), num(m.get('h'), 40, 6000, 1123)]
  const edge = (k, or) => num(m.get(k), 0, Math.min(w, h) * 0.45, or)
  return {
    w,
    h,
    facing: m.get('facing') === true,
    top: edge('top', mm(18)),
    bottom: edge('bottom', mm(20)),
    inside: edge('inside', mm(18)),
    outside: edge('outside', mm(15)),
    cols: Math.round(num(m.get('cols'), 1, 12, 1)),
    gutter: num(m.get('gutter'), 0, w / 4, mm(5)),
    bleed: num(m.get('bleed'), 0, mm(20), mm(3)),
    grid: num(m.get('grid'), 0, 200, 0),
    first: Math.round(num(m.get('first'), 0, 100000, 1))
  }
}
const change = (ydoc, fn) => ydoc.transact(fn)
export const setBook = (ydoc, patch) => change(ydoc, () => { const m = ydoc.getMap(BOOK); for (const [k, v] of Object.entries(patch)) if (v == null) m.delete(k); else m.set(k, v) })

const isPage = (s) => s.type === 'frame' && Number.isFinite(s.page)
const isMaster = (s) => s.type === 'frame' && Number.isFinite(s.master)
export const inBook = (s) => isPage(s) || isMaster(s)
const byKey = (k) => (a, b) => a[k] - b[k] || (a.id < b.id ? -1 : 1)
export const pagesIn = (shapes) => shapes.filter(isPage).sort(byKey('page'))
export const mastersIn = (shapes) => shapes.filter(isMaster).sort(byKey('master'))

// Which side of the fold the nth page (from 0) is on: the first is on the
// right, as in a book. A page by itself is a right-hand page.
const sideOf = (i, book) => (book.facing && i % 2 === 1 ? 'left' : 'right')
const rowOf = (i, book) => (book.facing ? Math.floor((i + 1) / 2) : i)

// What the margins leave of a page (f: where the page is), and its columns.
export function inMargins (book, f) {
  const [left, right] = f.side === 'left' ? [book.outside, book.inside] : [book.inside, book.outside]
  return { x: f.x + left, y: f.y + book.top, w: Math.max(10, book.w - left - right), h: Math.max(10, book.h - book.top - book.bottom) }
}
export function columnsOf (box, cols, gutter) {
  const w = (box.w - gutter * (cols - 1)) / cols
  return w > 4 ? Array.from({ length: cols }, (_, i) => ({ x: box.x + i * (w + gutter), y: box.y, w, h: box.h })) : [box]
}

// The shapes with every page where it goes and what's on it along with it.
// Pages say what they are: no (their number), side, spread (what's on them is
// cut to), and `under`: their master's things, in place on the page.
export function paged (shapes, book) {
  if (!book) return shapes
  const pages = pagesIn(shapes)
  const masters = mastersIn(shapes)
  const under = new Map()
  for (const s of shapes) if (s.parent) { if (!under.has(s.parent)) under.set(s.parent, []); under.get(s.parent).push(s) }
  const at = new Map() // id -> what's different about it
  const carry = (id, dx, dy, deep = 0) => {
    if (deep > 40) return
    for (const c of under.get(id) || []) {
      if (at.has(c.id)) continue
      at.set(c.id, dx || dy ? { x: c.x + dx, y: c.y + dy } : {})
      carry(c.id, dx, dy, deep + 1)
    }
  }
  const put = (f, more) => {
    at.set(f.id, { w: book.w, h: book.h, parent: null, turn: 0, flow: '', locked: true, ...more })
    carry(f.id, more.x - f.x, more.y - f.y)
  }
  const { bleed } = book
  masters.forEach((f, j) => {
    const [x, y] = [-(book.w + ASIDE), j * (book.h + GAP)]
    put(f, { x, y, side: 'right', name: f.name || $t('Master'), spread: { x: x - bleed, y: y - bleed, w: book.w + bleed * 2, h: book.h + bleed * 2 } })
  })
  pages.forEach((f, i) => {
    const side = sideOf(i, book)
    const x = book.facing && side === 'right' ? book.w : 0
    const y = rowOf(i, book) * (book.h + GAP)
    const pair = book.facing && (side === 'left' ? pages[i + 1] : pages[i - 1])
    const [sx, sw] = pair ? [0, book.w * 2] : [x, book.w]
    put(f, { x, y, side, no: book.first + i, name: $t('Page {first}', { first: book.first + i }), spread: { x: sx - bleed, y: y - bleed, w: sw + bleed * 2, h: book.h + bleed * 2 }, mate: pair?.id || null })
  })
  const now = (s) => { const d = at.get(s.id); return d ? { ...s, ...d } : s }
  const out = shapes.map((s) => {
    const n = now(s)
    if (s.type !== 'story' || !s.fills || s.turn) return n
    const home = at.get(s.parent)
    return home?.side ? { ...n, ...inMargins(book, home), cols: book.cols, gutter: book.gutter } : n
  })
  // (What a master holds, as it shows on a page made from it.)
  const byId = new Map(out.map((s) => [s.id, s]))
  const things = new Map(masters.map((f) => { const list = []; const walk = (id, deep) => { if (deep < 40) for (const c of under.get(id) || []) { list.push(byId.get(c.id)); walk(c.id, deep + 1) } }; walk(f.id, 0); return [f.id, list.filter((c) => c.type !== 'story' && !c.hidden)] }))
  return out.map((s) => {
    const list = isPage(s) && things.get(s.from)
    if (!list?.length) return s
    const m = byId.get(s.from)
    return { ...s, under: list.map((c) => onPage(c, m, s)) }
  })
}

const MIRRORED = { left: 'right', right: 'left' }
function onPage (c, master, page) {
  const [dx, dy] = [page.x - master.x, page.y - master.y]
  if (page.side !== 'left') return { ...c, x: c.x + dx, y: c.y + dy }
  // On a left-hand page everything's on the other side of the fold: outside
  // stays outside. (Moved, not turned over: words still read.)
  const b = c.type === 'pen' ? bounds(c) : c
  const x = page.x + page.w - (b.x - master.x) - b.w
  return { ...c, x: c.x + x - b.x, y: c.y + dy, align: MIRRORED[c.align || (c.type === 'text' ? 'left' : 'center')] || c.align }
}

// ---- changes -----------------------------------------------------------------------------

// Makes a design a publication, with a master and a first page.
export function makeBook (ydoc, settings) {
  let page
  change(ydoc, () => {
    setBook(ydoc, settings)
    const from = addMaster(ydoc, $t('Master A'))
    page = addPage(ydoc, { from })
  })
  return page
}

export function addMaster (ydoc, name = null) {
  const list = mastersIn(allShapes(ydoc))
  const book = readBook(ydoc)
  return addShape(ydoc, { type: 'frame', x: -(book.w + ASIDE), y: 0, w: book.w, h: book.h, color: '#ffffff', name: name || $t('Master {fromCharCode}', { fromCharCode: String.fromCharCode(65 + (list.length % 26)) }), master: (list.at(-1)?.master ?? 0) + 1 })
}

// The order of what's put at a place among pages (all numbered again when
// there's no room left there).
function placeAt (ydoc, rest, i) {
  const at = between(rest[i - 1]?.page, rest[i]?.page)
  if (at != null) return at
  rest.forEach((p, n) => updateShape(ydoc, p.id, { page: n < i ? n : n + 1 }))
  return i
}

// A page after another (or at the end), from the same master as it.
export function addPage (ydoc, { after = null, from } = {}) {
  const list = pagesIn(allShapes(ydoc))
  const i = after ? list.findIndex((p) => p.id === after) : list.length - 1
  const prev = list[i]
  const book = readBook(ydoc)
  return addShape(ydoc, {
    type: 'frame', x: prev?.x || 0, y: prev?.y || 0, w: book.w, h: book.h, color: '#ffffff', name: $t('Page'),
    page: placeAt(ydoc, list, i + 1), from: from === undefined ? prev?.from || mastersIn(allShapes(ydoc))[0]?.id || null : from
  })
}
// before: the page it's put before, or null for the end.
export function movePage (ydoc, id, before = null) {
  const rest = pagesIn(allShapes(ydoc)).filter((p) => p.id !== id)
  const i = before ? rest.findIndex((p) => p.id === before) : rest.length
  if (i >= 0) change(ydoc, () => updateShape(ydoc, id, { page: placeAt(ydoc, rest, i) }))
}
export const setMaster = (ydoc, id, from) => change(ydoc, () => { const m = ydoc.getMap(SHAPES).get(id); if (from) m?.set('from', from); else m?.delete('from') })
