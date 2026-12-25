// Copying and pasting cells. For other files and other apps, cells go on the
// clipboard as a table and a chart as a picture, each saying where it's from
// (@commonplace/core/embed), so a document here can keep up with it.

import { $t } from '@commonplace/words'
import { markOf } from '@commonplace/core/embed'
import { cellsPart, headed, stateOf, take, MOST_COLS, MOST_ROWS } from '@commonplace/sheets/embed'
import { a1 } from '@commonplace/sheets/formula'
import { clearRange, context } from '@commonplace/sheets/model'
import { copyOf, pasteCopy, roomFor } from '@commonplace/sheets/ranges'
import { typeCell } from '@commonplace/sheets/typed'
import { state } from './state.js'
import { toast } from './ui.js'
import { onlyPicture, picturesIn, readPicture } from './clip.js'
import { placePictures } from './sheet-pictures.js'
import { DAYS, selRange } from './sheet-tools.js'

const CLIP_TYPE = 'application/x-commonplace-cells'

const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch])

// (A workbook on this computer isn't in the Drive to be found again.)
function fromOf (v, { part, what }) {
  const f = state.files.find((x) => x.docId === v.o?.docId)
  return f ? ` data-from="${esc(JSON.stringify({ file: f.docId, name: f.title || $t('Untitled'), part, what, sig: markOf(stateOf(v.ydoc, part)), at: Date.now(), by: state.me.name }))}"` : ''
}

// Null for one cell, or more than makes a table to read.
export function cellsHtml (v, { r0, c0, r1, c1 }) {
  if ((r0 === r1 && c0 === c1) || r1 - r0 >= MOST_ROWS || c1 - c0 >= MOST_COLS) return null
  const p = cellsPart(v.ydoc, v.sheetId, { r0, c0, r1, c1 })
  const { rows } = take(v.ydoc, p.part)
  const head = headed(rows)
  const words = (x) => ['b', 'i', 'u'].reduce((s, k) => (x[k] ? `<${k}>${s}</${k}>` : s), esc(x.text))
  const cell = (x, tag) => `<${tag}${x.bg ? ` style="background:${esc(x.bg)}"` : ''}><p style="${x.al ? `text-align:${esc(x.al)};` : ''}">${x.fg ? `<span style="color:${esc(x.fg)}">${words(x)}</span>` : words(x)}</p></${tag}>`
  return `<table${fromOf(v, p)}><tbody>${rows.map((r, i) => `<tr>${r.map((x) => cell(x, head && i === 0 ? 'th' : 'td')).join('')}</tr>`).join('')}</tbody></table>`
}

export async function chartHtml (v, chart, blob) {
  const part = { type: 'chart', id: chart.id }
  return `<img src="${await readPicture(blob)}" width="${chart.w}" height="${chart.h}" alt="${esc(chart.title || $t('Chart'))}"${fromOf(v, { part, what: chart.title ? $t('Chart “{title}”', { title: chart.title }) : $t('Chart') })}>`
}

// ---- copy and paste --------------------------------------------------------------------

// The cells copied last in any tab, for the kinds of paste that are chosen
// from a menu: a page can only read the clipboard as something is pasted.
// { text, from, r0, c0, rows }.
const lastCopy = () => window.top.commonplaceCells || null

export function copyRange (v, e, cut) {
  const at = selRange(v.sel)
  const clip = copyOf(v.sheet, at)
  const text = clip.rows.map((row, i) => row.map((_, j) => v.sheet.get(at.r0 + i, at.c0 + j)?.text ?? '').join('\t')).join('\n')
  e.clipboardData.setData('text/plain', text)
  e.clipboardData.setData(CLIP_TYPE, JSON.stringify(clip))
  const html = cellsHtml(v, at)
  if (html) e.clipboardData.setData('text/html', html)
  e.preventDefault()
  window.top.commonplaceCells = { ...clip, text, from: at.r0 === at.r1 && at.c0 === at.c1 ? a1(at.r0, at.c0) : `${a1(at.r0, at.c0)}:${a1(at.r1, at.c1)}` }
  if (cut && v.writable) clearRange(v.ydoc, v.sheetId, at)
}

export function pasteRange (v, e) {
  if (!v.writable) return
  e.preventDefault()
  const pictures = picturesIn(e.clipboardData)
  const text = e.clipboardData.getData('text/plain').replace(/\r\n/g, '\n')
  if (pictures.length && !text && onlyPicture(e.clipboardData.getData('text/html'))) { placePictures(v, pictures); return }
  const cells = e.clipboardData.getData(CLIP_TYPE)
  if (cells) { paste(v, JSON.parse(cells)); return }
  // (Pasted without formatting, with Shift: only the text comes along.)
  if (text && lastCopy()?.text === text) { paste(v, lastCopy(), { what: 'values' }); return }
  const { r0, c0 } = selRange(v.sel)
  const rows = text.replace(/\n$/, '').split('\n').map((line) => line.split('\t'))
  const to = { r0, c0, r1: r0 + rows.length - 1, c1: c0 + rows.reduce((m, row) => Math.max(m, row.length), 1) - 1 }
  v.ydoc.transact(() => {
    roomFor(v.ydoc, v.sheetId, to)
    const ctx = context(v.ydoc, v.sheetId)
    rows.forEach((row, i) => row.forEach((x, j) => typeCell(v.ydoc, v.sheetId, r0 + i, c0 + j, x, { ctx, ...DAYS })))
  })
  v.sel = { r: to.r0, c: to.c0, r2: to.r1, c2: to.c1 }
}

function paste (v, clip, how) {
  const to = pasteCopy(v.ydoc, v.sheetId, selRange(v.sel), clip, how)
  v.sel = { r: to.r0, c: to.c0, r2: to.r1, c2: to.c1 }
}

// The kinds of paste there are, for the start of a menu; none when nothing's
// been copied.
export function pasteItems (v) {
  const clip = lastCopy()
  if (!clip) return []
  const item = (label, how) => ({ label, onSelect: () => { paste(v, clip, how); v.focus() } })
  return [
    { heading: $t('Paste {from} as', { from: clip.from }) },
    item($t('Values only'), { what: 'values' }),
    item($t('Formatting only'), { what: 'look' }),
    item($t('Rows as columns'), { turned: true }),
    { sep: true }
  ]
}

// Copies how the selected cells look, to put on the next cells selected.
export function brush (v) {
  if (v.brush) { endBrush(v); return }
  v.brush = copyOf(v.sheet, selRange(v.sel))
  v.root.classList.add('brushing')
  toast($t('Select the cells to format.'))
}
export function endBrush (v, { apply = false } = {}) {
  if (!v.brush) return
  if (apply && v.writable) pasteCopy(v.ydoc, v.sheetId, selRange(v.sel), v.brush, { what: 'look' })
  v.brush = null
  v.root.classList.remove('brushing')
  v.onSelect()
}
