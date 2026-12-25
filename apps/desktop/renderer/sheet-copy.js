// What a spreadsheet puts on the clipboard for other files and other apps:
// cells as a table and a chart as a picture, each saying where it's from
// (@commonplace/core/embed), so a document here can keep up with it.

import { $t } from '@commonplace/words'
import { markOf } from '@commonplace/core/embed'
import { cellsPart, headed, stateOf, take, MOST_COLS, MOST_ROWS } from '@commonplace/sheets/embed'
import { state } from './state.js'
import { readPicture } from './clip.js'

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
