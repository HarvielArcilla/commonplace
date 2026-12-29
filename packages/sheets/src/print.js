// A sheet on paper: how it's set up (kept with the sheet, the same for
// everyone), and what goes on each page. Sizes on paper are millimetres;
// in the sheet, pixels, 96 to an inch. No DOM code.
//
//   the sheet's `page`: { size, landscape, margin, fit, lines, heads, area
//                        (a range, as in rules.js), top, foot }

import { $t } from '@commonplace/words'
import { sheetList, sheetMap } from './model.js'
import { resolveRange, storeRange } from './rules.js'

export const PAPERS = { a4: ['A4', 210, 297], letter: [$t('Letter'), 215.9, 279.4], legal: [$t('Legal'), 215.9, 355.6], a3: ['A3', 297, 420], tabloid: [$t('Tabloid'), 279.4, 431.8] }
export const FITS = { width: $t('All columns on one page'), page: $t('Whole sheet on one page'), actual: $t('Actual size') }
export const ROW = 24 // a row's height
const HEADS = [44, 22] // room for row numbers and column letters
const MOST_PAGES = 1000

export function readSetup (ydoc, sheetId, { letter = false } = {}) {
  const p = sheetMap(ydoc, sheetId)?.get('page') || {}
  const words = (s) => String(s ?? '').slice(0, 200)
  const margin = Number(p.margin ?? 15)
  const sheet = sheetList(ydoc).find((s) => s.id === sheetId)
  return {
    size: Object.hasOwn(PAPERS, p.size) ? p.size : letter ? 'letter' : 'a4',
    landscape: p.landscape === true,
    margin: Number.isFinite(margin) ? Math.max(0, Math.min(50, margin)) : 15,
    fit: Object.hasOwn(FITS, p.fit) ? p.fit : 'width',
    lines: p.lines === true,
    heads: p.heads === true,
    area: p.area && sheet ? resolveRange(sheet, p.area) : null,
    top: words(p.top),
    foot: words(p.foot ?? $t('Page {page} of {pages}', { page: '{page}', pages: '{pages}' }))
  }
}
// area: a rectangle, or null for all of it.
export function changeSetup (ydoc, sheetId, { area, ...patch }) {
  const m = sheetMap(ydoc, sheetId)
  const sheet = sheetList(ydoc).find((s) => s.id === sheetId)
  if (m && sheet) m.set('page', { ...m.get('page'), ...patch, ...(area === undefined ? {} : { area: area ? storeRange(sheet, area) : null }) })
}
export function paperOf ({ size, landscape }) { const [, w, h] = PAPERS[size]; return landscape ? { w: h, h: w } : { w, h } }

// What's on each page: { scale, w, h (of the paper), heads: [w, h] (room for
// row numbers and letters), pages: [{ rows, cols }] }, rows and columns by
// number, without the hidden ones. used: the cells there's something in.
export function layOut (sheet, setup, { used, hidden = new Set() }) {
  const at = setup.area || used
  const paper = paperOf(setup)
  const px = (mm) => mm / 25.4 * 96
  const [w, h] = [px(paper.w - 2 * setup.margin), px(paper.h - 2 * setup.margin)]
  if (!at) return { ...paper, scale: 1, pages: [], heads: [0, 0] }
  const span = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i)
  const rows = span(at.r0, at.r1).filter((r) => !hidden.has(r))
  const cols = span(at.c0, at.c1)
  const wide = (list) => list.reduce((n, c) => n + sheet.widths[c], 0)
  const [hx, hy] = setup.heads ? HEADS : [0, 0]
  const [allW, allH] = [hx + wide(cols), hy + rows.length * ROW]
  const scale = setup.fit === 'actual' ? 1 : Math.min(1, w / allW, setup.fit === 'page' ? h / allH : 1)
  // As many on a page as there's room for, after the frozen ones, which come
  // again on each (unless they'd take most of it).
  const share = (list, frozen, room, sizeOf) => {
    const size = (some) => some.reduce((n, x) => n + sizeOf(x), 0)
    const again = size(frozen) < room / 2 ? frozen : []
    const out = []
    let left = -1
    for (const x of list) {
      if (sizeOf(x) > left || !out.length) { out.push(again.filter((y) => y < x)); left = room - size(out.at(-1)) }
      out.at(-1).push(x)
      left -= sizeOf(x)
    }
    return out
  }
  const down = share(rows, span(0, sheet.freeze.rows - 1).filter((r) => !hidden.has(r)), h / scale + 0.5 - hy, () => ROW)
  const across = share(cols, span(0, sheet.freeze.cols - 1), w / scale + 0.5 - hx, (c) => sheet.widths[c])
  // (Down first, then across, as other spreadsheets do.)
  return { ...paper, scale, heads: [hx, hy], pages: across.flatMap((c) => down.map((r) => ({ rows: r, cols: c }))).slice(0, MOST_PAGES) }
}

// The words at the top or foot: {page}, {pages}, {sheet}, {file} and {date}
// say what they are; | puts what follows in the middle, then on the right.
export const sayLine = (words, about) => { const parts = words.split('|').slice(0, 3).map((s) => s.replace(/\{(page|pages|sheet|file|date)\}/g, (_, k) => String(about[k] ?? '')).trim()); return parts.length === 1 ? ['', parts[0], ''] : [parts[0], parts[1] || '', parts[2] || ''] }
