// Dates, as people type them. A date typed whole (with its year) becomes a
// real date, shown the way it was typed; editing it later shows it that way
// again. Anything less certain ("1/5", "MAR2") stays just what was typed.

import { format as formatNumber } from 'numfmt'
import { setCell, styleRange, cellAt, context } from './model.js'
import { serialDate } from './formula.js'

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

// { n, fmt } or null. dayFirst: 5/1/2026 is in January.
export function dateOf (text, { dayFirst = false } = {}) {
  const s = String(text).trim()
  const make = (y, m, d, fmt) => {
    const date = new Date(y, m - 1, d)
    return y >= 1900 && y <= 9999 && date.getMonth() === m - 1 && date.getDate() === d ? { n: Math.round(serialDate(date)), fmt } : null
  }
  let m
  if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s))) return make(+m[1], +m[2], +m[3], 'yyyy-mm-dd')
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) {
    const two = m[1].length === 2 && m[2].length === 2 && (m[1][0] === '0' || m[2][0] === '0')
    const [day, month] = two ? ['dd', 'mm'] : ['d', 'm']
    return dayFirst ? make(+m[3], +m[2], +m[1], `${day}/${month}/yyyy`) : make(+m[3], +m[1], +m[2], `${month}/${day}/yyyy`)
  }
  const month = (name) => { const i = MONTHS.indexOf(name.slice(0, 3).toLowerCase()); return i >= 0 && new Date(2000, i, 1).toLocaleString('en', { month: 'long' }).toLowerCase().startsWith(name.toLowerCase()) ? i + 1 : 0 }
  if ((m = /^(\d{1,2}) ([a-z]{3,9}) (\d{4})$/i.exec(s))) return month(m[2]) ? make(+m[3], month(m[2]), +m[1], m[2].length > 3 ? 'd mmmm yyyy' : 'd mmm yyyy') : null
  if ((m = /^([a-z]{3,9}) (\d{1,2}), (\d{4})$/i.exec(s))) return month(m[1]) ? make(+m[3], month(m[1]), +m[2], m[1].length > 3 ? 'mmmm d, yyyy' : 'mmm d, yyyy') : null
  return null
}

// (Color and condition parts say nothing of what's shown.)
export const isDateStyle = (s) => s?.nf === 'date' || /[dy]/i.test((s?.fmt || '').replace(/\[[^\]]*\]|"[^"]*"|\\./g, ''))

// Puts what someone typed in a cell.
export function typeCell (ydoc, sheetId, r, c, text, { ctx = context(ydoc, sheetId), dayFirst = false } = {}) {
  const style = cellAt(ydoc, sheetId, r, c)?.s
  const date = style?.nf === 'text' ? null : dateOf(text, { dayFirst })
  if (!date) { setCell(ydoc, sheetId, r, c, text, ctx); return }
  ydoc.transact(() => {
    setCell(ydoc, sheetId, r, c, String(date.n - (style?.d4 ? 1462 : 0)), ctx)
    if (!isDateStyle(style)) styleRange(ydoc, sheetId, { r0: r, c0: c, r1: r, c1: c }, { nf: null, dp: null, fmt: date.fmt })
  })
}

// What to show when a cell is edited: a date as a date, not its number.
// cell: from readSheet.
export function toType (cell, { dayFirst = false } = {}) {
  const input = cell?.input ?? ''
  if (typeof cell?.value !== 'number' || !Number.isInteger(cell.value) || !/^\d+$/.test(input) || !isDateStyle(cell.style)) return input
  const n = cell.value + (cell.style.d4 ? 1462 : 0)
  // (As it's shown, if that reads back as the same day.)
  return dateOf(cell.text, { dayFirst })?.n === n ? cell.text : formatNumber('yyyy-mm-dd', n)
}
