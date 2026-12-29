// commonSheets window: the grid, formula bar, sheet tabs and formatting.
// Everything edits the file's Y.Doc through @commonplace/sheets/model, so
// edits sync like any other file's; this module only draws and listens.

import { arrive, wayTo } from './arrive.js'
import { $t, locale } from '@commonplace/words'
import * as Y from 'yjs'
import {
  readSheet, sheetList, setWidth, addSheet, renameSheet, deleteSheet, moveSheet, cellAt, SHEETS, SHEET_DATA, NAMES
} from '@commonplace/sheets/model'
import { clearRange, deleteCols, deleteRows, insertCols, insertRows, mergeCells, setCell, styleRange, typeCell, unmergeCells } from '@commonplace/sheets/hands'
import { guard, isLocked, locksOn } from '@commonplace/sheets/locks'
import { a1, colName, parseA1 } from '@commonplace/sheets/formula'
import { RULES, describeRule } from '@commonplace/sheets/rules'
import { CHARTS } from '@commonplace/sheets/charts'
import { grown, MERGES, overlap, PICTURES } from '@commonplace/sheets/merges'
import { toType } from '@commonplace/sheets/typed'
import { ROW_H, rowTop, rowAtPoint } from './sheet-rows.js'
import { namesOf, problemWith, setName } from '@commonplace/sheets/names'
import { summaryOf, writeSummary, describeSummary } from '@commonplace/sheets/summary'
import { $, el, svg, toast, openMenu, grouped, promptText, confirmAction } from './ui.js'
import { icons } from './icons.js'
import { state } from './state.js'
import { toolButton, toolbarGroups, setToolbar, insertTool, alignTool, showAlign, press, swatchMenu, TEXT_COLORS, FILL_COLORS } from './toolbar.js'
import { sortMenu, freezeMenu, filterDialog, hiddenRows, filterNote, formatRulesDialog, checksDialog, pickMenu, summaryDialog, tableRange, usedRange, selRange, DAYS } from './sheet-tools.js'
import { brush, copyRange, endBrush, pasteItems, pasteRange } from './sheet-clip.js'
import { drawFillHandle, fillBy, wireFill } from './sheet-fill.js'
import { dataMenu, showStats } from './sheet-data.js'
import { closeSuggest, wireSuggest } from './sheet-suggest.js'
import { findInSheet } from './sheet-find.js'
import { drawCharts, insertChart } from './sheet-charts.js'
import { pagesOfSheet, printDialog } from './sheet-print.js'
import { fromMenu, insertFrom, insertPicture, wireFrom } from './sheet-pictures.js'
import { META } from '@commonplace/core/container'

const FORMATS = [['', $t('Automatic')], ['number', $t('Number')], ['percent', $t('Percent')], ['currency', $t('Currency')], ['date', $t('Date')], ['text', $t('Plain text')]]
// (As wide as the longest row number.)
const headWidth = (sheet) => Math.max(46, 10 + 8 * String(sheet.rows.length).length)

// ---- the view -------------------------------------------------------------------

export function mountSheet (o) {
  const v = createGrid({ ydoc: o.ydoc, awareness: o.awareness, host: $('#desk'), readonly: false, onChange: () => o.refreshMargin() })
  v.o = o
  renderToolbar(v)
  v.onSelect = () => syncToolbar(v)
  wireFrom(v)
  return {
    focus: () => v.focus(),
    setEditable (writable) { v.setWritable(writable) },
    margin: false, // (the grid uses the width)
    find: (text) => find(v, { text }),
    sight: {
      surface: () => v.table,
      // (Its first row and column on screen, whatever fits in the window.)
      place () {
        const heads = [...v.table.tHead?.rows[0]?.cells || []]
        const c = Math.max(0, heads.findIndex((n) => n.offsetLeft + n.offsetWidth / 2 > v.scroll.scrollLeft))
        return { sheet: v.sheetId, r: rowAtPoint(v, v.scroll.scrollTop + ROW_H / 2), c }
      },
      go (p) {
        if (p.sheet !== v.sheetId && sheetList(v.ydoc).some((s) => s.id === p.sheet)) switchTo(v, p.sheet)
        const col = v.table.tHead?.rows[0]?.cells[p.c]
        if (p.r < v.sheet.rows.length) v.scroll.scrollTo({ top: p.r ? rowTop(v, p.r) : 0, left: p.c > 1 && col ? col.offsetLeft : 0, behavior: 'smooth' })
      }
    },
    notes: () => [],
    more: () => [fromMenu(v), { label: $t('Print setup…'), icon: icons.pageSetup, onSelect: () => printDialog(v) }].filter(Boolean),
    preview (update) {
      const ydoc = new Y.Doc()
      Y.applyUpdate(ydoc, update)
      v.root.hidden = true
      const host = el('div', { class: 'sheet-preview-host' })
      $('#desk').append(host)
      const past = createGrid({ ydoc, host, readonly: true, sheetId: v.sheetId })
      return { title: ydoc.getMap(META).get('title') || '', close () { past.destroy(); host.remove(); ydoc.destroy(); v.root.hidden = false } }
    },
    comments: sheetComments(v),
    exportPayload: async (format) => ({ payload: format === 'pdf' ? await pagesOfSheet(v) : { sheetId: v.sheetId } }),
    exportFormats: { xlsx: $t('Excel workbook (.xlsx)'), ods: $t('OpenDocument spreadsheet (.ods)'), csv: $t('CSV, this sheet (.csv)'), pdf: $t('PDF, this sheet') },
    exportHints: { pdf: $t('Laid out as in Print setup'), xlsx: $t('Keeps every sheet, formulas and formatting'), ods: $t('Every sheet, formulas and formatting, for LibreOffice'), csv: $t('Values only, for use in other programs') },
    destroy () { v.destroy() }
  }
}

// ---- comments -----------------------------------------------------------------

// Threads are anchored to a cell by its row and column ids, so they stay on
// it when rows or columns are inserted.
function sheetComments (v) {
  const find = (a) => {
    const sheet = a?.kind === 'cell' ? readSheet(v.ydoc, a.sheet) : null
    if (!sheet) return null
    const r = sheet.rows.indexOf(a.row)
    const c = sheet.cols.indexOf(a.col)
    return r < 0 || c < 0 ? null : { sheet, r, c }
  }
  const name = (sheet, r, c) => $t('cell {a1}{sheetListCount, plural, one {} other { in {name}}}', { a1: a1(r, c), sheetListCount: sheetList(v.ydoc).length, name: sheet.name })
  return {
    current () {
      const s = v.sheet
      if (!s) return null
      return { anchor: { kind: 'cell', sheet: v.sheetId, row: s.rows[v.sel.r2], col: s.cols[v.sel.c2] }, label: name(s, v.sel.r2, v.sel.c2) }
    },
    label (a) { const f = find(a); return f ? name(f.sheet, f.r, f.c).replace(/^c/, 'C') : null },
    reveal (a) {
      const f = find(a)
      if (!f) return
      if (f.sheet.id !== v.sheetId) switchTo(v, f.sheet.id)
      select(v, f.r, f.c)
    },
    mark (threads) {
      v.commented = new Set(threads.filter((t) => t.anchor?.kind === 'cell').map((t) => `${t.anchor.sheet}:${t.anchor.row}:${t.anchor.col}`))
      drawCommentMarks(v)
    }
  }
}

function drawCommentMarks (v) {
  for (const x of v.commentCells || []) x.classList.remove('has-comment')
  v.commentCells = []
  const s = v.sheet
  if (!s || !v.commented?.size) return
  for (const key of v.commented) {
    const [sheet, row, col] = key.split(':')
    if (sheet !== v.sheetId) continue
    const cell = td(v, s.rows.indexOf(row), s.cols.indexOf(col))
    if (cell && s.rows.includes(row) && s.cols.includes(col)) { cell.classList.add('has-comment'); v.commentCells.push(cell) }
  }
}

// ---- the grid -------------------------------------------------------------------

// Draws one workbook into `host`. readonly: an earlier version.
function createGrid ({ ydoc, awareness = null, host, readonly, sheetId = null, onChange = () => {} }) {
  const v = {
    ydoc,
    awareness,
    readonly,
    writable: !readonly,
    sheetId: sheetId && sheetList(ydoc).some((s) => s.id === sheetId) ? sheetId : sheetList(ydoc)[0]?.id,
    sel: { r: 0, c: 0, r2: 0, c2: 0 },
    editing: null,
    sheet: null,
    shape: '',
    drawn: new Map(), // 'r:c' -> td that currently shows something
    rows: new Map(), // row number -> its <tr>, for the rows near the screen (the others aren't there)
    marked: [],
    peers: [],
    filters: new Map(), // yours only: colId -> Set of hidden texts
    hidden: new Set(),
    onSelect: () => {},
    undo: readonly ? null : new Y.UndoManager([ydoc.getArray(SHEETS), ydoc.getMap(SHEET_DATA), ydoc.getMap(RULES), ydoc.getMap(CHARTS), ydoc.getMap(MERGES), ydoc.getMap(PICTURES), ydoc.getMap(NAMES)], { trackedOrigins: new Set([null]) })
  }
  v.fx = el('span', { class: 'fx', 'aria-hidden': 'true' }, 'fx')
  v.nameBox = el('input', { class: 'name-box', 'aria-label': $t('Selected cell'), spellcheck: 'false' })
  v.formula = el('input', { class: 'formula-input', 'aria-label': $t('Cell contents'), spellcheck: 'false', readonly: readonly || null })
  v.table = el('table', { class: 'grid', role: 'grid' })
  v.editor = el('textarea', { class: 'cell-editor', rows: '1', spellcheck: 'false', 'aria-label': $t('Edit cell'), hidden: true })
  v.scroll = el('div', { class: 'grid-scroll', tabindex: '0', 'aria-label': $t('Spreadsheet') }, v.table, v.editor)
  v.more = el('button', { type: 'button', class: 'btn btn-quiet grid-more', onclick: () => { insertRows(ydoc, v.sheetId, v.sheet.rows.length, 100) } }, $t('Add 100 more rows'))
  v.tabs = el('div', { class: 'sheet-tabs', role: 'tablist', 'aria-label': $t('Sheets') })
  v.stats = el('div', { class: 'sheet-stats' })
  v.said = el('p', { class: 'sr-only', role: 'status' })
  v.notice = el('div', { class: 'sheet-notice', role: 'status', hidden: true })
  v.root = el('div', { class: `sheet-app${readonly ? ' readonly' : ''}` },
    v.said,
    el('div', { class: 'formula-bar' }, v.nameBox, v.fx, v.formula),
    v.notice, v.scroll, el('div', { class: 'sheet-foot' }, v.tabs, v.stats))
  host.replaceChildren(v.root)

  v.focus = () => v.scroll.focus({ preventScroll: true })
  v.setWritable = (w) => {
    const next = !readonly && w
    if (next === v.writable) return
    v.writable = next
    v.formula.readOnly = !next
    render(v)
  }

  // Redraw on any change, at most once a frame.
  let frame = 0
  const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; render(v); onChange() }) }
  v.refresh = schedule
  const data = ydoc.getMap(SHEET_DATA)
  const order = ydoc.getArray(SHEETS)
  const rest = [RULES, CHARTS, MERGES, PICTURES, NAMES].map((name) => ydoc.getMap(name))
  data.observeDeep(schedule)
  order.observe(schedule)
  for (const map of rest) map.observe(schedule)
  window.addEventListener('commonplace:theme', schedule)
  // (Whatever was being done to a locked cell stops there, and says so.)
  const stopped = (e) => { const err = e.error || e.reason; if (err?.name !== 'Locked') return; e.preventDefault(); toast(err.message); schedule(); v.focus() }
  window.addEventListener('error', stopped)
  window.addEventListener('unhandledrejection', stopped)
  const onAwareness = () => drawPeers(v)
  awareness?.on('change', onAwareness)
  wire(v)
  let scrolling = 0
  v.scroll.addEventListener('scroll', () => { if (!scrolling) scrolling = requestAnimationFrame(() => { scrolling = 0; if (buildRows(v)) { drawMerges(v); paintMarks(v) } }) }, { passive: true })
  const sized = new ResizeObserver(() => { if (v.sheet && buildRows(v)) { drawMerges(v); paintMarks(v) } })
  sized.observe(v.scroll)
  v.destroy = () => {
    cancelAnimationFrame(frame)
    cancelAnimationFrame(scrolling)
    sized.disconnect()
    data.unobserveDeep(schedule)
    order.unobserve(schedule)
    for (const map of rest) map.unobserve(schedule)
    window.removeEventListener('commonplace:theme', schedule)
    window.removeEventListener('error', stopped)
    window.removeEventListener('unhandledrejection', stopped)
    awareness?.off('change', onAwareness)
    v.unwire?.()
    v.finder?.bar.remove()
    closeSuggest(v)
    v.undo?.destroy()
  }
  render(v)
  return v
}

const inSel = (s, r, c) => r >= Math.min(s.r, s.r2) && r <= Math.max(s.r, s.r2) && c >= Math.min(s.c, s.c2) && c <= Math.max(s.c, s.c2)
const range = selRange
const td = (v, r, c) => v.rows.get(r)?.cells[c + 1] || null
const rowOf = (cell) => Number(cell.parentElement.dataset.r)

function render (v) {
  if (!sheetList(v.ydoc).some((s) => s.id === v.sheetId)) { v.sheetId = sheetList(v.ydoc)[0]?.id; v.sel = { r: 0, c: 0, r2: 0, c2: 0 } }
  const sheet = readSheet(v.ydoc, v.sheetId)
  if (!sheet) return
  v.sheet = sheet
  v.locks = locksOn(v.ydoc, sheet)
  const shape = `${sheet.id}|${sheet.rows.length}|${sheet.cols.length}|${sheet.widths.join(',')}|${sheet.freeze.rows},${sheet.freeze.cols}`
  if (shape !== v.shape) { buildTable(v, sheet); v.shape = shape; v.hidden = new Set() }
  drawFilter(v)
  buildRows(v)
  for (const r of v.rows.keys()) paintRow(v, r)
  drawMerges(v)
  v.sel = clampSel(v.sel, sheet)
  drawSelection(v)
  drawTabs(v)
  drawPeers(v)
  drawCommentMarks(v)
  drawNotice(v)
  drawCharts(v)
  showStats(v)
  v.more.hidden = !v.writable
  if (!v.more.isConnected) v.scroll.append(v.more)
}

// ---- rows, as they come into view: a sheet can have hundreds of thousands ----

// Only the rows near the screen are in the table. A tall empty row stands in
// for all those above, and another for those below (where a row is:
// sheet-rows.js).

const SPARE = 30 // rows kept above and below what shows

// Puts the rows on screen in the table and takes the rest out; true if there
// are new ones.
function buildRows (v) {
  const n = v.sheet.rows.length
  if (v.flowOf !== v.hidden || v.flowFor !== n) { v.flowOf = v.hidden; v.flowFor = n; v.flow = v.hidden.size ? v.sheet.rows.flatMap((_, r) => (v.hidden.has(r) ? [] : [r])) : null }
  const at = (i) => (v.flow ? v.flow[i] : i)
  const count = v.flow ? v.flow.length : n
  // (Frozen rows are always there, before everything else.)
  let frozen = 0
  while (frozen < count && at(frozen) < v.sheet.freeze.rows) frozen++
  const first = Math.max(frozen, Math.min(count, Math.floor(v.scroll.scrollTop / ROW_H) - SPARE))
  const last = Math.min(count - 1, Math.ceil((v.scroll.scrollTop + (v.scroll.clientHeight || 800)) / ROW_H) + SPARE)
  const want = []
  for (let i = 0; i < frozen; i++) want.push(at(i))
  for (let i = first; i <= last; i++) want.push(at(i))
  const keep = new Set(want)
  for (const r of [...v.rows.keys()]) if (!keep.has(r)) dropRow(v, r)
  let fresh = false
  let after = null
  want.forEach((r, i) => {
    if (i === frozen) after = v.above
    let tr = v.rows.get(r)
    if (!tr) { tr = buildRow(v, r); fresh = true }
    if (after ? after.nextSibling !== tr : v.body.firstChild !== tr) after ? after.after(tr) : v.body.prepend(tr)
    after = tr
  })
  const tall = (tr, rows) => { const h = `${Math.max(0, rows) * ROW_H}px`; tr.hidden = rows <= 0; if (tr.cells[0].style.height !== h) tr.cells[0].style.height = h }
  tall(v.above, first - frozen)
  tall(v.below, count - 1 - Math.max(last, first - 1))
  return fresh
}

function buildRow (v, r) {
  const tr = v.blank.cloneNode(true)
  tr.dataset.r = r
  tr.setAttribute('aria-rowindex', String(r + 2))
  tr.cells[0].dataset.r = r
  tr.cells[0].textContent = r + 1
  v.rows.set(r, tr)
  freezeRow(v, tr, r)
  paintRow(v, r)
  return tr
}

function dropRow (v, r) {
  v.rows.get(r).remove()
  v.rows.delete(r)
  for (let c = 0; c < v.sheet.cols.length; c++) v.drawn.delete(`${r}:${c}`)
}

// Scrolls no further than it takes to show a cell.
function showCell (v, r, c) {
  const { scroll: s, sheet } = v
  const { rows: fr, cols: fc } = sheet.freeze
  if (r >= fr) {
    const top = rowTop(v, r)
    if (top < s.scrollTop + ROW_H * (1 + fr)) s.scrollTop = top - ROW_H * (1 + fr)
    else if (top + ROW_H > s.scrollTop + s.clientHeight) s.scrollTop = top + ROW_H - s.clientHeight
  }
  if (c >= fc) {
    const left = sheet.widths.slice(0, c).reduce((a, w) => a + w, v.lefts[0])
    const edge = v.lefts[fc]
    if (left < s.scrollLeft + edge) s.scrollLeft = left - edge
    else if (left + sheet.widths[c] > s.scrollLeft + s.clientWidth) s.scrollLeft = Math.min(left - edge, left + sheet.widths[c] - s.clientWidth)
  }
  if (buildRows(v)) drawMerges(v)
}

// What's in a row's cells, and what no longer is.
function paintRow (v, r) {
  const { sheet } = v
  const boxes = sheet.checks.filter(({ rule, at }) => rule.check !== 'number' && r >= at.r0 && r <= at.r1)
  const merged = sheet.merges.filter((m) => r >= m.r0 && r <= m.r1)
  for (let c = 0; c < sheet.cols.length; c++) {
    // (What's in merged cells is drawn over them all: drawMerges.)
    if (merged.some((m) => c >= m.c0 && c <= m.c1)) {
      const cell = td(v, r, c)
      if (!cell.classList.contains('merged')) { paintCell(cell, null); cell.classList.add('merged'); v.drawn.set(`${r}:${c}`, cell) }
      continue
    }
    const data = sheet.get(r, c)
    // (Empty cells still show a checkbox or a dropdown.)
    const check = !data && boxes.some(({ at }) => c >= at.c0 && c <= at.c1) ? sheet.checkAt(r, c)?.rule : null
    const key = `${r}:${c}`
    if (!data && !check && !v.drawn.has(key)) continue
    const cell = td(v, r, c)
    cell.classList.remove('merged')
    paintCell(cell, data, check || data?.check)
    if (data || check) v.drawn.set(key, cell); else v.drawn.delete(key)
  }
}

// Merged cells: what their first one holds, over them all. It sits in the
// first of their rows that's in the table, so it scrolls, and stays put when
// frozen, as that does.
function drawMerges (v) {
  for (const b of v.mergeBoxes || []) { b.host.classList.remove('merge-host'); b.box.remove() }
  v.mergeBoxes = []
  if (!v.sheet.merges.length) return
  const drawn = [...v.rows.keys()].sort((a, b) => a - b)
  if (!drawn.length) return
  for (const m of v.sheet.merges) {
    const top = drawn.find((r) => r >= m.r0)
    if (top === undefined || top > m.r1) continue
    const host = td(v, top, m.c0)
    const box = el('div', { class: 'merge-box' })
    const from = rowTop(v, m.r0)
    box.style.top = `${from - rowTop(v, top)}px`
    box.style.width = `${v.sheet.widths.slice(m.c0, m.c1 + 1).reduce((a, w) => a + w, 0) - 1}px`
    box.style.height = `${rowTop(v, m.r1) + (v.hidden.has(m.r1) ? 0 : ROW_H) - from - 1}px`
    box.classList.toggle('tall', m.r1 > m.r0)
    paintCell(box, v.sheet.get(m.r0, m.c0), v.sheet.checkAt(m.r0, m.c0)?.rule)
    host.append(box)
    host.classList.add('merge-host')
    v.mergeBoxes.push({ box, host, m })
  }
}

function paintMarks (v) {
  drawSelection(v, { quiet: true })
  drawPeers(v)
  drawCommentMarks(v)
}

function clampSel (s, sheet) {
  const R = sheet.rows.length - 1
  const C = sheet.cols.length - 1
  const k = (n, max) => Math.max(0, Math.min(max, n))
  return { r: k(s.r, R), c: k(s.c, C), r2: k(s.r2, R), c2: k(s.c2, C) }
}

function buildTable (v, sheet) {
  v.chartCache?.clear()
  const colgroup = el('colgroup', {}, el('col', { style: `width:${headWidth(sheet)}px` }), ...sheet.widths.map((w) => el('col', { style: `width:${w}px` })))
  const head = el('tr', {}, el('th', { class: 'corner', 'aria-hidden': 'true' }),
    ...sheet.cols.map((_, c) => el('th', { class: 'col-head', 'data-c': String(c), scope: 'col' }, colName(c), el('span', { class: 'col-resize', 'data-c': String(c), 'aria-hidden': 'true' }))))
  const gap = () => el('tr', { class: 'grid-gap', 'aria-hidden': 'true' }, el('td', { colspan: String(sheet.cols.length + 1) }))
  v.above = gap()
  v.below = gap()
  v.body = el('tbody', {}, v.above, v.below)
  v.blank = el('tr', {}, el('th', { class: 'row-head', scope: 'row' }), ...sheet.cols.map(() => el('td')))
  v.rows.clear()
  v.drawn.clear()
  v.table.setAttribute('aria-rowcount', String(sheet.rows.length + 1))
  v.table.replaceChildren(colgroup, el('thead', {}, head), v.body)
  v.table.style.width = `${headWidth(sheet) + sheet.widths.reduce((a, b) => a + b, 0)}px`
  freezePanes(v, sheet)
}

// Frozen rows and columns stick below the column letters and beside the
// row numbers while the rest scrolls under them.
function freezePanes (v, sheet) {
  const { cols: fc } = sheet.freeze
  v.lefts = [headWidth(sheet)]
  for (let c = 0; c < fc; c++) v.lefts.push(v.lefts[c] + sheet.widths[c])
  for (let c = 0; c < fc; c++) {
    const head = v.table.tHead.rows[0].cells[c + 1]
    head.classList.add('frozen-col')
    head.style.setProperty('--left', `${v.lefts[c]}px`)
    if (c === fc - 1) head.classList.add('freeze-edge')
  }
}

function freezeRow (v, tr, r) {
  const { rows: fr, cols: fc } = v.sheet.freeze
  if (r < fr) {
    tr.classList.add('frozen-row')
    if (r === fr - 1) tr.classList.add('freeze-edge')
    for (const cell of tr.cells) cell.style.setProperty('--top', `${ROW_H * (r + 1)}px`)
  }
  for (let c = 0; c < fc; c++) {
    const cell = tr.cells[c + 1]
    cell.classList.add('frozen-col')
    if (c === fc - 1) cell.classList.add('freeze-edge')
    cell.style.setProperty('--left', `${v.lefts[c]}px`)
  }
}

// check: the validation rule on the cell, for empty cells (filled cells carry theirs).
function paintCell (cell, data, check = data?.check) {
  if (!cell) return
  const box = check?.check === 'checkbox'
  const text = box ? '' : data?.text ?? ''
  if (cell.textContent !== text) cell.textContent = text
  const s = data?.look || {}
  const kind = typeof data?.value
  const st = cell.style
  st.textAlign = s.al || (data?.value?.code ? 'center' : kind === 'number' ? 'right' : kind === 'boolean' || box ? 'center' : 'left')
  st.fontWeight = s.b ? '600' : ''
  st.fontStyle = s.i ? 'italic' : ''
  st.textDecoration = s.u ? 'underline' : ''
  st.color = s.fg || ''
  st.backgroundColor = s.bg || ''
  cell.classList.toggle('err', Boolean(data?.value?.code))
  cell.classList.toggle('checkbox', box)
  cell.classList.toggle('checked', box && data?.value === true)
  cell.classList.toggle('dropdown', check?.check === 'list')
  cell.classList.toggle('invalid', Boolean(data?.invalid))
  const tip = data?.invalid ? $t('Invalid value: {describeRule}', { describeRule: describeRule(check) }) : data?.borrowed ? $t('This is the result saved in the file. commonSheets doesn’t support this formula, so the value updates only in Excel.') : data?.from ? $t('Filled by the formula in {from}.', { from: data.from }) : data?.value?.code === '#SPILL!' ? $t('The result needs several cells, but some of them aren’t empty. Clear the cells below and to the right.') : ''
  if (cell.title !== tip) cell.title = tip
}

// Rows your filter hides, and the mark on filtered column letters.
function drawFilter (v) {
  v.hidden = hiddenRows(v)
  const heads = v.table.tHead?.rows[0].cells
  if (heads) for (let c = 0; c < v.sheet.cols.length; c++) heads[c + 1]?.classList.toggle('filtered', v.filters.has(v.sheet.cols[c]))
}

// The line above the grid: your filter, or what a summary sheet comes from.
function drawNotice (v) {
  const filter = filterNote(v, v.hidden)
  const summary = summaryOf(v.ydoc, v.sheetId)
  const away = v.sheet?.hidden.size && !v.shown?.has(v.sheetId) ? v.sheet.hidden.size : 0
  const key = `${filter}|${away}|${summary ? describeSummary(v.ydoc, v.sheetId) : ''}|${v.writable}`
  if (v.notice.dataset.key === key) return
  v.notice.dataset.key = key
  const parts = []
  if (summary) {
    parts.push(el('span', {}, describeSummary(v.ydoc, v.sheetId)))
    if (v.writable) parts.push(el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => { if (!writeSummary(v.ydoc, v.sheetId)) toast($t('The source cells for this summary no longer exist.')) } }, $t('Update groups')), el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => summaryDialog(v, null, v.sheetId) }, $t('Edit…')))
  }
  if (filter) {
    parts.push(el('span', {}, filter))
    parts.push(el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => { v.filters.clear(); v.refresh() } }, $t('Show all rows')))
  }
  if (away) {
    parts.push(el('span', {}, $t('{away} row{away2, plural, one { is} other {s are}} hidden in this file.', { away: away.toLocaleString(locale()), away2: away })))
    parts.push(el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => { (v.shown ||= new Set()).add(v.sheetId); v.refresh() } }, $t('Show')))
  }
  v.notice.replaceChildren(...parts)
  v.notice.hidden = !parts.length
}

function drawSelection (v, { quiet = false } = {}) {
  for (const x of v.marked) x.classList.remove('sel', 'focus', 'head-sel')
  v.marked = []
  const { r0, c0, r1, c1 } = v.sheet ? grown(range(v.sel), v.sheet.merges) : range(v.sel)
  for (const { box, m } of v.mergeBoxes || []) {
    if (!overlap(m, { r0, c0, r1, c1 })) continue
    box.classList.add('sel')
    if (v.sel.r2 === m.r0 && v.sel.c2 === m.c0) box.classList.add('focus')
    v.marked.push(box)
  }
  for (const [r, tr] of v.rows) {
    if (r < r0 || r > r1) continue
    for (let c = c0; c <= c1; c++) { tr.cells[c + 1].classList.add('sel'); v.marked.push(tr.cells[c + 1]) }
    tr.cells[0].classList.add('head-sel')
    v.marked.push(tr.cells[0])
  }
  for (let c = c0; c <= c1; c++) {
    const ch = v.table.tHead?.rows[0].cells[c + 1]
    if (ch) { ch.classList.add('head-sel'); v.marked.push(ch) }
  }
  const focus = td(v, v.sel.r2, v.sel.c2)
  focus?.classList.add('focus')
  drawFillHandle(v)
  if (quiet) return // (the same selection, on rows that just came into view)
  showStats(v)
  v.nameBox.value = (r0 === r1 && c0 === c1) || (v.sel.r === v.sel.r2 && v.sel.c === v.sel.c2) ? a1(v.sel.r2, v.sel.c2) : `${a1(r0, c0)}:${a1(r1, c1)}`
  const locked = Boolean(v.locks?.length) && isLocked(v.locks, v.sel.r2, v.sel.c2)
  if (v.fx.dataset.locked !== String(locked)) { v.fx.dataset.locked = String(locked); v.fx.replaceChildren(locked ? svg(icons.lock) : 'fx'); v.fx.title = locked ? $t('This cell is locked') : '' }
  v.formula.readOnly = v.readonly || !v.writable || locked
  if (document.activeElement !== v.formula) v.formula.value = toType(v.sheet?.get(v.sel.r2, v.sel.c2), DAYS)
  if (v.awareness && v.sheet) {
    v.awareness.setLocalStateField('sheet', { sheet: v.sheetId, row: v.sheet.rows[v.sel.r2], col: v.sheet.cols[v.sel.c2] })
  }
  tell(v)
  v.onSelect()
}

// For people who hear the screen: which cell this is, and what it shows.
function tell (v) {
  clearTimeout(v.telling)
  v.telling = setTimeout(() => {
    const cell = td(v, v.sel.r2, v.sel.c2)
    const typed = String(v.formula.value)
    v.said.textContent = v.nameBox.value.includes(':') ? $t('{value} selected', { value: v.nameBox.value.replace(':', '–') }) : $t('{value}, {textContent}{hasStartsWith, select, true {, calculated} other {}}', { value: v.nameBox.value, textContent: cell?.textContent.trim() || $t('empty'), hasStartsWith: Boolean(typed.startsWith('=')) })
  }, 150)
}

// Other people's selected cells, in their color.
function drawPeers (v) {
  if (!v.awareness || !v.sheet) return
  for (const x of v.peers) { x.classList.remove('peer'); x.style.removeProperty('--peer'); x.removeAttribute('data-peer') }
  v.peers = []
  for (const [clientId, s] of v.awareness.getStates()) {
    if (clientId === v.ydoc.clientID || !s.sheet || s.sheet.sheet !== v.sheetId || !s.user || s.user.userId === state.me?.userId) continue
    const cell = td(v, v.sheet.rows.indexOf(s.sheet.row), v.sheet.cols.indexOf(s.sheet.col))
    if (!cell) continue
    cell.classList.add('peer')
    cell.style.setProperty('--peer', s.user.color)
    cell.setAttribute('data-peer', s.user.name)
    v.peers.push(cell)
  }
}

function drawTabs (v) {
  const sheets = sheetList(v.ydoc)
  const key = sheets.map((s) => `${s.id}=${s.name}`).join('|') + `#${v.sheetId}#${v.writable}`
  if (v.tabs.dataset.key === key) return
  v.tabs.dataset.key = key
  v.tabs.replaceChildren(...sheets.map((s, i) => el('button', {
    type: 'button',
    class: 'sheet-tab',
    role: 'tab',
    'aria-selected': String(s.id === v.sheetId),
    onclick: () => switchTo(v, s.id),
    ondblclick: () => v.writable && renameTab(v, s),
    oncontextmenu: (e) => { e.preventDefault(); if (v.writable) tabMenu(v, e.currentTarget, s, i, sheets.length) }
  }, s.name)), ...(v.writable ? [el('button', { type: 'button', class: 'sheet-tab add', 'aria-label': $t('Add a sheet'), title: $t('Add a sheet'), onclick: () => switchTo(v, addSheet(v.ydoc, {})) }, '+')] : []))
}

function switchTo (v, id) {
  commitEdit(v)
  const way = wayTo(sheetList(v.ydoc).map((s) => s.id), v.sheetId, id)
  v.sheetId = id
  v.sel = { r: 0, c: 0, r2: 0, c2: 0 }
  v.shape = ''
  render(v)
  v.focus()
  if (way) arrive(v.table, way * 18)
}

async function renameTab (v, s) {
  const name = await promptText({ title: $t('Rename sheet'), label: $t('Name'), value: s.name, confirm: $t('Rename') })
  if (name) renameSheet(v.ydoc, s.id, name)
}

function tabMenu (v, anchor, s, i, count) {
  openMenu(anchor, [
    { label: $t('Rename…'), onSelect: () => renameTab(v, s) },
    { label: $t('Move left'), disabled: i === 0, onSelect: () => moveSheet(v.ydoc, s.id, i - 1) },
    { label: $t('Move right'), disabled: i === count - 1, onSelect: () => moveSheet(v.ydoc, s.id, i + 1) },
    { sep: true },
    {
      label: $t('Delete sheet…'),
      danger: true,
      disabled: count <= 1,
      onSelect: async () => {
        if (await confirmAction({ title: $t('Delete “{name}”?', { name: s.name }), body: $t('Formulas on other sheets that refer to it will show #REF!. You can restore it from the version history.'), confirm: $t('Delete sheet') })) deleteSheet(v.ydoc, s.id)
      }
    }
  ], { label: s.name })
}

// ---- moving and selecting ------------------------------------------------------------

// Where Ctrl and an arrow go: the end of the filled cells, or the next filled one.
function edgeFrom (v, r, c, dr, dc) {
  const { rows, cols } = v.sheet
  const inside = (y, x) => y >= 0 && x >= 0 && y < rows.length && x < cols.length
  const has = (y, x) => inside(y, x) && Boolean(v.sheet.get(y, x)?.text) && !v.hidden.has(y)
  const used = usedRange(v.sheet) || { r1: 0, c1: 0 }
  // (Nothing's filled past the last cell, so there's no need to look there.)
  const past = (y, x) => (dr > 0 && y > used.r1) || (dc > 0 && x > used.c1) || !inside(y, x)
  let [y, x] = [r + dr, c + dc]
  if (has(r, c) && has(y, x)) { while (has(y + dr, x + dc)) { y += dr; x += dc } return [y, x] }
  while (!past(y, x) && !has(y, x)) { y += dr; x += dc }
  return has(y, x) ? [y, x] : [dr ? (dr < 0 ? 0 : rows.length - 1) : r, dc ? (dc < 0 ? 0 : cols.length - 1) : c]
}

// Shows and selects some cells, on any sheet.
function goTo (v, sheetId, { r0, c0, r1 = r0, c1 = c0 }) {
  if (sheetId !== v.sheetId) switchTo(v, sheetId)
  v.sel = clampSel({ r: r0, c: c0, r2: r1, c2: c1 }, v.sheet)
  showCell(v, v.sel.r, v.sel.c)
  drawSelection(v)
  drawPeers(v)
}
const find = (v, how) => findInSheet(v, (id, r, c) => goTo(v, id, { r0: r, c0: c }), how)

function select (v, r, c, extend = false, dr = 0) {
  const s = v.sheet
  r = Math.max(0, Math.min(s.rows.length - 1, r))
  // Moving up or down steps over rows your filter hides.
  const inside = (n) => n >= 0 && n < s.rows.length
  if (dr) while (v.hidden.has(r) && inside(r + dr)) r += dr
  c = Math.max(0, Math.min(s.cols.length - 1, c))
  // (Merged cells are picked as their first one.)
  const m = extend ? null : s.mergeAt(r, c)
  if (m) [r, c] = [m.r0, m.c0]
  v.sel = extend ? { ...v.sel, r2: r, c2: c } : { r, c, r2: r, c2: c }
  showCell(v, r, c)
  drawSelection(v)
  drawPeers(v)
}

// ---- editing --------------------------------------------------------------------------

function startEdit (v, initial = null) {
  if (!v.writable) return
  const { r2: r, c2: c } = v.sel
  guard(v.ydoc, v.sheetId, { r0: r, c0: c, r1: r, c1: c })
  if (!td(v, r, c)) { showCell(v, r, c); paintMarks(v) } // (scrolled away from)
  const cell = td(v, r, c)
  if (!cell) return
  const current = toType(v.sheet.get(r, c), DAYS)
  v.editing = { r, c, original: current }
  const box = (v.mergeBoxes.find(({ m }) => m.r0 === r && m.c0 === c)?.box || cell).getBoundingClientRect()
  const outer = v.scroll.getBoundingClientRect()
  Object.assign(v.editor.style, {
    left: `${box.left - outer.left + v.scroll.scrollLeft}px`,
    top: `${box.top - outer.top + v.scroll.scrollTop}px`,
    minWidth: `${box.width}px`,
    height: `${box.height}px`
  })
  v.editor.value = initial ?? current
  v.editor.hidden = false
  v.editor.focus()
  v.editor.setSelectionRange(v.editor.value.length, v.editor.value.length)
  v.formula.value = v.editor.value
}

function commitEdit (v, move = null) {
  const e = v.editing
  if (!e) return
  v.editing = null
  closeSuggest(v)
  const value = v.editor.value
  v.editor.hidden = true
  if (value !== e.original) typeCell(v.ydoc, v.sheetId, e.r, e.c, value, DAYS)
  if (move) select(v, e.r + move[0], e.c + move[1], false, move[0])
  v.focus()
}

function cancelEdit (v) {
  if (!v.editing) return
  v.editing = null
  closeSuggest(v)
  v.editor.hidden = true
  drawSelection(v)
  v.focus()
}

// While typing a formula, clicking a cell puts its reference in.
function pointingAt (v) {
  const box = document.activeElement === v.formula ? v.formula : v.editing ? v.editor : null
  return box && box.value.startsWith('=') && /[=(,+\-*/^&<>:]\s*$/.test(box.value.slice(0, box.selectionStart)) ? box : null
}

function insertRef (box, ref) {
  const at = box.selectionStart
  box.value = box.value.slice(0, at) + ref + box.value.slice(box.selectionEnd)
  box.setSelectionRange(at + ref.length, at + ref.length)
  box.focus()
}

// ---- events -----------------------------------------------------------------------------

function wire (v) {
  const { scroll, table, editor, formula } = v
  let dragging = false

  table.addEventListener('mousedown', (e) => {
    const cell = e.target.closest('td')
    const colHead = e.target.closest('.col-head')
    const rowHead = e.target.closest('.row-head')
    if (e.target.classList.contains('col-resize')) { startResize(v, e, Number(e.target.dataset.c)); return }
    if (e.button !== 0) return
    if (cell) {
      const r = rowOf(cell)
      const c = cell.cellIndex - 1
      const box = pointingAt(v)
      if (box) { e.preventDefault(); insertRef(box, a1(r, c)); return }
      commitEdit(v)
      select(v, r, c, e.shiftKey)
      e.preventDefault()
      v.focus()
      if (!e.shiftKey && v.writable && cell.classList.contains('checkbox')) { toggleCheck(v, r, c); return }
      if (!e.shiftKey && cell.classList.contains('dropdown') && e.clientX > cell.getBoundingClientRect().right - 20) { openPick(v, r, c); return }
      dragging = true
    } else if (colHead) {
      commitEdit(v)
      const c = Number(colHead.dataset.c)
      v.sel = e.shiftKey ? { ...v.sel, r: 0, r2: v.sheet.rows.length - 1, c2: c } : { r: 0, c, r2: v.sheet.rows.length - 1, c2: c }
      drawSelection(v)
      v.focus()
    } else if (rowHead) {
      commitEdit(v)
      const r = Number(rowHead.dataset.r)
      v.sel = e.shiftKey ? { ...v.sel, c: 0, c2: v.sheet.cols.length - 1, r2: r } : { r, c: 0, r2: r, c2: v.sheet.cols.length - 1 }
      drawSelection(v)
      v.focus()
    }
  })
  table.addEventListener('mouseover', (e) => {
    if (!dragging) return
    const cell = e.target.closest('td')
    if (cell) select(v, rowOf(cell), cell.cellIndex - 1, true)
  })
  const stopDrag = () => { dragging = false; endBrush(v, { apply: true }) }
  wireFill(v, (e) => { const cell = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('td'); return cell && table.contains(cell) && cell.parentElement.dataset.r ? { r: rowOf(cell), c: cell.cellIndex - 1 } : null })
  wireSuggest(v, editor, formula)
  window.addEventListener('mouseup', stopDrag)
  table.addEventListener('dblclick', (e) => {
    const cell = e.target.closest('td')
    if (!cell || cell.classList.contains('checkbox')) return
    if (cell.classList.contains('dropdown')) openPick(v, v.sel.r2, v.sel.c2)
    else startEdit(v)
  })
  table.addEventListener('contextmenu', (e) => {
    const target = e.target.closest('td, .col-head, .row-head')
    if (!target || !v.writable) return
    e.preventDefault()
    if (target.tagName === 'TD' && !inSel(v.sel, rowOf(target), target.cellIndex - 1)) select(v, rowOf(target), target.cellIndex - 1)
    linesMenu(v, target)
  })

  scroll.addEventListener('keydown', (e) => {
    if (e.target !== scroll) return
    const mod = e.metaKey || e.ctrlKey
    const { r2, c2 } = v.sel
    const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }
    if (moves[e.key]) {
      e.preventDefault()
      const [dr, dc] = moves[e.key]
      if (mod) select(v, ...edgeFrom(v, r2, c2, dr, dc), e.shiftKey)
      else if (e.altKey && dr > 0 && v.sheet.checkAt(r2, c2)?.rule.check === 'list') openPick(v, r2, c2)
      else {
        // (Out of merged cells on the far side.)
        const m = v.sheet.mergeAt(r2, c2)
        select(v, dr > 0 && m ? m.r1 + 1 : r2 + dr, dc > 0 && m ? m.c1 + 1 : c2 + dc, e.shiftKey, dr)
      }
    } else if (e.key === 'Tab') { e.preventDefault(); select(v, r2, e.shiftKey ? c2 - 1 : (v.sheet.mergeAt(r2, c2)?.c1 ?? c2) + 1) } else if (e.key === ' ' && v.writable && td(v, r2, c2)?.classList.contains('checkbox')) { e.preventDefault(); toggleCheck(v, r2, c2) } else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); startEdit(v) } else if ((e.key === 'Delete' || e.key === 'Backspace') && v.writable) { e.preventDefault(); clearRange(v.ydoc, v.sheetId, range(v.sel)) } else if (mod && e.key.toLowerCase() === 'z' && v.undo) { e.preventDefault(); e.shiftKey ? v.undo.redo() : v.undo.undo() } else if (mod && e.key.toLowerCase() === 'y' && v.undo) { e.preventDefault(); v.undo.redo() } else if (mod && ['b', 'i', 'u'].includes(e.key.toLowerCase()) && v.writable) { e.preventDefault(); toggleStyle(v, e.key.toLowerCase()) } else if (mod && !e.altKey && ['d', 'r'].includes(e.key.toLowerCase()) && v.writable) { e.preventDefault(); fillBy(v, e.key.toLowerCase() === 'd' ? 'down' : 'right') } else if (mod && e.key === ';' && v.writable) { e.preventDefault(); typeCell(v.ydoc, v.sheetId, r2, c2, new Date().toLocaleDateString('sv')) } else if (e.key === 'Escape' && v.brush) endBrush(v); else if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); v.sel = { r: 0, c: 0, r2: v.sheet.rows.length - 1, c2: v.sheet.cols.length - 1 }; drawSelection(v) } else if (e.key.length === 1 && !mod && !e.altKey && v.writable) { e.preventDefault(); startEdit(v, e.key) }
  })

  editor.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.altKey) { e.preventDefault(); commitEdit(v, [1, 0]) } else if (e.key === 'Tab') { e.preventDefault(); commitEdit(v, [0, e.shiftKey ? -1 : 1]) } else if (e.key === 'Escape') { e.preventDefault(); cancelEdit(v) }
  })
  editor.addEventListener('input', () => { formula.value = editor.value; editor.style.height = 'auto'; editor.style.height = `${Math.max(ROW_H, editor.scrollHeight)}px` })
  editor.addEventListener('blur', () => { setTimeout(() => { if (v.editing && document.activeElement !== editor && document.activeElement !== formula) commitEdit(v) }, 0) })

  // The formula bar edits the selected cell too.
  formula.addEventListener('focus', () => { if (v.writable && !v.editing && !formula.readOnly) v.editing = { r: v.sel.r2, c: v.sel.c2, original: formula.value, inBar: true } })
  formula.addEventListener('input', () => { if (!v.editor.hidden) v.editor.value = formula.value })
  formula.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); v.editor.value = formula.value; commitEdit(v, [1, 0]) } else if (e.key === 'Escape') { e.preventDefault(); cancelEdit(v) }
  })
  formula.addEventListener('blur', () => { setTimeout(() => { if (v.editing?.inBar && document.activeElement !== formula) { v.editor.value = formula.value; commitEdit(v) } }, 0) })

  // Go to a cell by typing where it is (B12, or A1:C4) or its name. A new
  // name is given to what's selected.
  v.nameBox.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    const typed = v.nameBox.value.trim()
    const [p, q] = typed.split(':').map(parseA1)
    const named = namesOf(v.ydoc).find((n) => n.name === typed.toUpperCase())
    if (named?.sheetId) goTo(v, named.sheetId, named)
    else if (p) goTo(v, v.sheetId, { r0: p.r, c0: p.c, r1: (q || p).r, c1: (q || p).c })
    else {
      if (typed && v.writable) toast(problemWith(typed) || (setName(v.ydoc, typed, v.sheetId, range(v.sel)) ? $t('The selection is now named {name}.', { name: typed.toUpperCase() }) : ''))
      drawSelection(v)
    }
    v.focus()
  })

  // (Anywhere in the file, not only in the cells.)
  const onFind = (e) => {
    if (v.readonly || !(e.metaKey || e.ctrlKey) || e.altKey || document.querySelector('dialog[open]')) return
    const k = e.key.toLowerCase()
    if ((k !== 'f' || e.shiftKey) && k !== 'h') return
    e.preventDefault()
    commitEdit(v)
    find(v, { replacing: k === 'h' })
  }
  document.addEventListener('keydown', onFind, true)

  const onCopy = (e) => { if (document.activeElement === scroll) copyRange(v, e, false) }
  const onCut = (e) => { if (document.activeElement === scroll) copyRange(v, e, true) }
  const onPaste = (e) => { if (document.activeElement === scroll) pasteRange(v, e) }
  document.addEventListener('copy', onCopy)
  document.addEventListener('cut', onCut)
  document.addEventListener('paste', onPaste)
  v.unwire = () => {
    window.removeEventListener('mouseup', stopDrag)
    document.removeEventListener('keydown', onFind, true)
    document.removeEventListener('copy', onCopy)
    document.removeEventListener('cut', onCut)
    document.removeEventListener('paste', onPaste)
  }
}

function toggleCheck (v, r, c) {
  setCell(v.ydoc, v.sheetId, r, c, v.sheet.get(r, c)?.value === true ? 'FALSE' : 'TRUE')
}

function openPick (v, r, c) {
  const rule = v.sheet.checkAt(r, c)?.rule
  const cell = td(v, r, c)
  if (!rule || !cell) return
  if (!v.writable) return
  pickMenu(v, cell, r, c, rule, (value) => { setCell(v.ydoc, v.sheetId, r, c, value); v.focus() })
}

function startResize (v, e, c) {
  if (!v.writable) return
  e.preventDefault()
  const col = v.table.querySelector('colgroup').children[c + 1]
  const start = e.clientX
  const width = v.sheet.widths[c]
  const move = (ev) => { col.style.width = `${Math.max(32, width + ev.clientX - start)}px` }
  const up = (ev) => {
    window.removeEventListener('mousemove', move)
    window.removeEventListener('mouseup', up)
    setWidth(v.ydoc, v.sheetId, c, width + ev.clientX - start)
  }
  window.addEventListener('mousemove', move)
  window.addEventListener('mouseup', up)
}

function linesMenu (v, anchor) {
  const { r0, c0, r1, c1 } = range(v.sel)
  const nr = r1 - r0 + 1
  const nc = c1 - c0 + 1
  openMenu(anchor, [
    ...pasteItems(v),
    { label: $t('Insert {n, plural, one {row} other {# rows}} above', { n: nr }), onSelect: () => insertRows(v.ydoc, v.sheetId, r0, nr) },
    { label: $t('Insert {n, plural, one {row} other {# rows}} below', { n: nr }), onSelect: () => insertRows(v.ydoc, v.sheetId, r1 + 1, nr) },
    { label: $t('Insert {n, plural, one {column} other {# columns}} left', { n: nc }), onSelect: () => insertCols(v.ydoc, v.sheetId, c0, nc) },
    { label: $t('Insert {n, plural, one {column} other {# columns}} right', { n: nc }), onSelect: () => insertCols(v.ydoc, v.sheetId, c1 + 1, nc) },
    { sep: true },
    { label: $t('Delete {n, plural, one {row} other {# rows}}', { n: nr }), danger: true, disabled: nr >= v.sheet.rows.length, onSelect: () => deleteRows(v.ydoc, v.sheetId, r0, nr) },
    { label: $t('Delete {n, plural, one {column} other {# columns}}', { n: nc }), danger: true, disabled: nc >= v.sheet.cols.length, onSelect: () => deleteCols(v.ydoc, v.sheetId, c0, nc) },
    { sep: true },
    { label: $t('Freeze rows and columns…'), icon: icons.freeze, onSelect: () => freezeMenu(v, anchor) },
    ...mergeItems(v),
    { label: $t('Clear contents'), onSelect: () => clearRange(v.ydoc, v.sheetId, range(v.sel)) }
  ], { label: $t('Rows and columns') })
}

// Merging the selected cells, or taking merged ones apart.
function mergeItems (v) {
  const at = range(v.sel)
  const merged = v.sheet.merges.some((m) => overlap(m, at))
  const many = at.r1 > at.r0 || at.c1 > at.c0
  return [
    many ? { label: $t('Merge cells'), onSelect: () => merge(v, at) } : null,
    merged ? { label: $t('Unmerge'), onSelect: () => unmergeCells(v.ydoc, v.sheet, at) } : null,
    many || merged ? { sep: true } : null
  ].filter(Boolean)
}
async function merge (v, rect) {
  const at = grown(rect, v.sheet.merges)
  const others = []
  for (const [r, c] of v.sheet.filled()) if (r >= at.r0 && r <= at.r1 && c >= at.c0 && c <= at.c1 && !(r === at.r0 && c === at.c0) && v.sheet.get(r, c)?.text) others.push([r, c])
  if (others.length && !(await confirmAction({ title: $t('Merge these cells?'), body: $t('Only the content of {a1} is kept. {othersCount, plural, one {The content of the other cell is deleted} other {The content of the other {othersCount} is deleted}}.', { a1: a1(at.r0, at.c0), othersCount: others.length }), confirm: $t('Merge') }))) return
  v.ydoc.transact(() => {
    for (const [r, c] of others) clearRange(v.ydoc, v.sheetId, { r0: r, c0: c, r1: r, c1: c })
    mergeCells(v.ydoc, v.sheet, at)
  })
  v.sel = { r: at.r0, c: at.c0, r2: at.r0, c2: at.c0 }
  v.focus()
}

// ---- formatting -----------------------------------------------------------------------

const focusStyle = (v) => cellAt(v.ydoc, v.sheetId, v.sel.r2, v.sel.c2)?.s || {}

function toggleStyle (v, key) {
  styleRange(v.ydoc, v.sheetId, range(v.sel), { [key]: !focusStyle(v)[key] })
}

function renderToolbar (v) {
  // Back to the grid afterwards, except for buttons that open a menu.
  const tool = (id, label, icon, run, { menu = false, ...opts } = {}) => toolButton(id, label, icon, (b) => { run(b); if (!menu) v.focus() }, opts)
  const style = (patch) => styleRange(v.ydoc, v.sheetId, range(v.sel), patch)
  const format = el('select', {
    class: 'tool-select',
    'data-cmd': 'format',
    'aria-label': $t('Number format'),
    onchange: (e) => { style({ nf: e.target.value || null }); v.focus() }
  }, ...FORMATS.map(([value, label]) => el('option', { value }, label)))
  const decimals = (d) => () => {
    const s = focusStyle(v)
    const value = v.sheet.get(v.sel.r2, v.sel.c2)?.value
    const current = s.dp ?? (s.nf === 'percent' ? 0 : s.nf ? 2 : (typeof value === 'number' ? (String(value).split('.')[1] || '').length : 0))
    style({ dp: Math.max(0, Math.min(10, current + d)), nf: s.nf || 'number' })
  }
  setToolbar([...toolbarGroups([
    [
      tool('undo', $t('Undo'), icons.undo, () => v.undo.undo(), { key: 'Mod-Z' }),
      tool('redo', $t('Redo'), icons.redo, () => v.undo.redo(), { key: 'Mod-Shift-Z' }),
      tool('brush', $t('Copy formatting'), icons.brush, () => { brush(v); syncToolbar(v) })
    ],
    [
      tool('bold', $t('Bold'), el('b', {}, 'B'), () => toggleStyle(v, 'b'), { key: 'Mod-B' }),
      tool('italic', $t('Italic'), el('i', {}, 'I'), () => toggleStyle(v, 'i'), { key: 'Mod-I' }),
      tool('underline', $t('Underline'), el('u', {}, 'U'), () => toggleStyle(v, 'u'), { key: 'Mod-U' }),
      tool('color', $t('Text color'), icons.color, (b) => swatchMenu(b, $t('Text color'), TEXT_COLORS, (c) => style({ fg: c }), () => style({ fg: null }), $t('Default color')), { menu: true }),
      tool('fill', $t('Fill color'), icons.highlight, (b) => swatchMenu(b, $t('Fill color'), FILL_COLORS, (c) => style({ bg: c }), () => style({ bg: null }), $t('No fill')), { menu: true })
    ],
    [
      alignTool((al) => style({ al })),
      format,
      tool('fewer', $t('Decrease decimal places'), el('span', { class: 'tool-text' }, '.0'), decimals(-1)),
      tool('more', $t('Increase decimal places'), el('span', { class: 'tool-text' }, '.00'), decimals(1))
    ],
    [
      tool('merge', $t('Merge or unmerge the selected cells'), icons.merge, () => { const at = range(v.sel); if (v.sheet.merges.some((m) => overlap(m, at))) unmergeCells(v.ydoc, v.sheet, at); else if (at.r1 > at.r0 || at.c1 > at.c0) merge(v, at); else toast($t('Select the cells to merge first.')) }),
      tool('lines', $t('Rows and columns'), icons.table, (b) => linesMenu(v, b), { menu: true }),
      tool('sum', $t('Sum and other totals'), el('span', { class: 'tool-text' }, 'Σ'), (b) => openMenu(b, [
        { heading: $t('Below the selected cells') },
        ...[['SUM', $t('Sum')], ['AVERAGE', $t('Average')], ['COUNT', $t('Count')], ['MIN', $t('Minimum')], ['MAX', $t('Maximum')]].map(([fn, label]) => ({ label, onSelect: () => autoSum(v, fn) }))
      ], { label: $t('Calculate') }), { menu: true })
    ],
    [
      tool('sort', $t('Sort'), icons.sort, (b) => sortMenu(v, b), { menu: true }),
      tool('filter', $t('Filter this column (only for you)'), icons.filter, () => filterDialog(v), { menu: true }),
      tool('data', $t('Data tools and rules'), icons.data, (b) => dataMenu(v, b, (id, at) => { goTo(v, id, at); v.focus() }, [
        { label: $t('Conditional formatting…'), hint: $t('Colors cells by their values'), icon: icons.condition, onSelect: () => formatRulesDialog(v) },
        { label: $t('Data validation…'), hint: $t('Dropdown, checkbox or allowed numbers'), icon: icons.dropdown, onSelect: () => checksDialog(v) }
      ]), { menu: true }),
      tool('find', $t('Find and replace'), icons.search, () => find(v, { replacing: true }), { key: 'Mod-F', menu: true })
    ],
    [
      insertTool(() => grouped([
        { label: $t('Chart'), icon: icons.chart, onSelect: () => insertChart(v, chartRange(v), usedRange(v.sheet)) },
        { label: $t('Pivot table…'), icon: icons.summary, onSelect: () => summaryDialog(v, (id) => { switchTo(v, id); if (/\.[ct]sv$/i.test(v.o.local?.rel || '')) toast($t('A .csv file contains only one sheet, so this sheet won’t be included. Export as Excel to keep it.')) }) }
      ], [
        { label: $t('Image from this computer…'), icon: icons.image, onSelect: () => insertPicture(v) },
        { label: $t('From another file…'), hint: $t('A chart, a slide, a drawing, a photo or a map'), icon: icons.file, onSelect: () => insertFrom(v) }
      ]))
    ]
  ])])
  syncToolbar(v)
}

// The cells a new chart draws: the selection, or all the data on the sheet.
function chartRange (v) {
  const sel = selRange(v.sel)
  return sel.r0 !== sel.r1 || sel.c0 !== sel.c1 ? sel : tableRange(v.sheet)
}

// Puts =SUM(...) (or another) of the selection in the cell just below it.
function autoSum (v, fn = 'SUM') {
  const { r0, c0, r1, c1 } = range(v.sel)
  if (r0 === r1 && c0 === c1) { toast($t('Select cells first, then choose Σ.')); return }
  const target = r1 + 1
  if (target >= v.sheet.rows.length) insertRows(v.ydoc, v.sheetId, v.sheet.rows.length, 1)
  for (let c = c0; c <= c1; c++) setCell(v.ydoc, v.sheetId, target, c, `=${fn}(${a1(r0, c)}:${a1(r1, c)})`)
}

function syncToolbar (v) {
  if (!v.sheet) return
  const s = focusStyle(v)
  press('brush', v.brush)
  press('bold', s.b)
  press('italic', s.i)
  press('underline', s.u)
  showAlign(s.al)
  const format = document.querySelector('[data-cmd="format"]')
  if (format && document.activeElement !== format) format.value = s.nf || ''
}
