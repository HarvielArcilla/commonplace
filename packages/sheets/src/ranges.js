// Changes to a whole range at once: carrying a series on, pasting, taking
// out repeated rows, splitting text into columns, and find and replace.

import { locale } from '@commonplace/words'
import { arrangeRows, cellKey, context, insertCols, insertRows, readSheet, setCell, sheetMap } from './model.js'
import { overlap } from './merges.js'
import { dateFromSerial, isError, literal, serialDate, shiftFormula, toStored, turnFormula } from './formula.js'
import { isDateStyle } from './typed.js'

const isFormula = (input) => typeof input === 'string' && input.startsWith('=') && input.length > 1
// (Typed as text, and still text when it's read.)
const asText = (v) => (literal(v) === v && !v.startsWith('=') ? v : `'${v}`)
// What a cell shows, as something to type: its answer rather than its formula.
export const answerOf = (cell) => {
  const v = cell?.value
  return v == null ? '' : isError(v) ? v.code : typeof v === 'boolean' ? String(v).toUpperCase() : typeof v === 'number' ? String(v) : asText(v)
}

// ---- series ---------------------------------------------------------------------

// The days of the week and the months, long and short, in the reader's
// language and in English.
function lists () {
  const all = []
  for (const tag of new Set([locale(), 'en'])) {
    for (const size of ['long', 'short']) {
      all.push(Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(tag, { weekday: size })))
      all.push(Array.from({ length: 12 }, (_, i) => new Date(2024, i, 1).toLocaleDateString(tag, { month: size })))
    }
  }
  return all
}
const caseOf = (like, word) => (like === like.toUpperCase() && like.length > 1 ? word.toUpperCase() : like === like.toLowerCase() ? word.toLowerCase() : word)

// The line through some numbers, one after another: k -> the kth.
function line (n) {
  const mx = (n.length - 1) / 2
  const my = n.reduce((a, b) => a + b, 0) / n.length
  const slope = n.reduce((s, y, x) => s + (x - mx) * (y - my), 0) / n.reduce((s, _, x) => s + (x - mx) ** 2, 0)
  // (0.1, 0.2 goes on as 0.3, not 0.30000000000000004.)
  return (k) => Number((my + slope * (k - mx)).toPrecision(12))
}

// How a list of cells goes on: k -> what to type in the kth, counted from the
// first (k may be less than nothing, for going the other way). cells: as
// readSheet gives them. Null: they're only repeated.
export function seriesOf (cells) {
  if (!cells.length || cells.some((c) => c == null || c.input === '' || isFormula(c.input))) return null
  const values = cells.map((c) => c.value)
  if (values.every((v) => typeof v === 'number')) {
    if (cells.every((c) => isDateStyle(c.style)) && values.every(Number.isInteger)) return days(values)
    return values.length > 1 ? ((at) => (k) => String(at(k)))(line(values)) : null
  }
  if (!values.every((v) => typeof v === 'string')) return null
  for (const list of lists()) {
    const at = values.map((v) => list.findIndex((w) => w.toLowerCase() === v.trim().toLowerCase()))
    if (at.some((i) => i < 0)) continue
    const step = at.length > 1 ? at[1] - at[0] : 1
    const wrap = (i) => ((i % list.length) + list.length) % list.length
    if (at.every((i, k) => i === wrap(at[0] + step * k))) return (k) => caseOf(values[0], list[wrap(at[0] + step * k)])
  }
  // Item 1, Item 2: the number at the end goes on. (Q4 is followed by Q1.)
  const parts = values.map((v) => /^(.*?)(\d{1,9})$/s.exec(v))
  if (parts.some((m) => !m || m[1] !== parts[0][1])) return null
  const n = parts.map((m) => Number(m[2]))
  const step = n.length > 1 ? n[1] - n[0] : 1
  if (!n.every((x, i) => x === n[0] + step * i)) return null
  const wide = parts[0][2][0] === '0' ? parts[0][2].length : 0
  const quarter = /^q$/i.test(parts[0][1]) && n.every((x) => x >= 1 && x <= 4)
  return (k) => { const x = n[0] + step * k; return `${parts[0][1]}${String(quarter ? (((x - 1) % 4) + 4) % 4 + 1 : Math.abs(x)).padStart(wide, '0')}` }
}

// Days go on by days; the same day of each month (or its last), by months.
function days (values) {
  if (values.length === 1) return (k) => String(values[0] + k)
  const d = values.map((v) => dateFromSerial(v))
  const month = d.map((x) => x.getFullYear() * 12 + x.getMonth())
  const last = (x) => new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate()
  const step = month[1] - month[0]
  const ends = d.every((x) => x.getDate() === last(x))
  if (step && month.every((m, i) => m === month[0] + step * i) && (ends || d.every((x) => x.getDate() === d[0].getDate()))) {
    return (k) => { const m = month[0] + step * k; const first = new Date(Math.floor(m / 12), m - Math.floor(m / 12) * 12, 1); first.setDate(ends ? last(first) : Math.min(d[0].getDate(), last(first))); return String(Math.round(serialDate(first))) }
  }
  const at = line(values)
  return (k) => String(Math.round(at(k)))
}

// Fills `to` (which `from` is an edge of) with what's in `from`, going on as
// a series where there is one. repeat: only repeat it.
export function fillRange (ydoc, sheetId, from, to, { repeat = false } = {}) {
  const sheet = readSheet(ydoc, sheetId)
  if (!sheet || [from, to].some((p) => sheet.merges.some((m) => overlap(m, p)))) return false
  const down = to.r0 < from.r0 || to.r1 > from.r1
  const [a0, a1, b0, b1] = down ? [from.r0, from.r1, from.c0, from.c1] : [from.c0, from.c1, from.r0, from.r1]
  const [t0, t1] = down ? [to.r0, to.r1] : [to.c0, to.c1]
  const at = (a, b) => (down ? [a, b] : [b, a])
  const n = a1 - a0 + 1
  const ctx = context(ydoc, sheetId)
  const put = putter(ydoc, sheetId, ctx)
  ydoc.transact(() => {
    for (let b = b0; b <= b1; b++) {
      const cells = Array.from({ length: n }, (_, i) => sheet.get(...at(a0 + i, b)))
      const next = repeat ? null : seriesOf(cells)
      for (let a = t0; a <= t1; a++) {
        if (a >= a0 && a <= a1) continue
        const like = a0 + ((((a - a0) % n) + n) % n)
        const cell = cells[like - a0]
        const input = next ? next(a - a0) : shiftFormula(cell?.input ?? '', ...(down ? [a - like, 0] : [0, a - like]))
        put(...at(a, b), input, cell?.style || null)
      }
    }
  })
  return true
}

// Sets both what a cell holds and how it looks.
function putter (ydoc, sheetId, ctx) {
  const sheet = ctx.sheets.find((s) => s.id === sheetId)
  const cells = sheetMap(ydoc, sheetId).get('cells')
  return (r, c, input, style) => {
    const [row, col] = [sheet.rows[r], sheet.cols[c]]
    if (!row || !col) return
    const v = toStored(String(input ?? ''), ctx)
    if (v || style) cells.set(cellKey(row, col), style ? { v, s: style } : { v })
    else cells.delete(cellKey(row, col))
  }
}

// ---- pasting ---------------------------------------------------------------------

// What's copied: { r0, c0, rows: [[{ input, answer, style }]] }.
export function copyOf (sheet, { r0, c0, r1, c1 }) {
  return { r0, c0, rows: Array.from({ length: r1 - r0 + 1 }, (_, i) => Array.from({ length: c1 - c0 + 1 }, (_, j) => { const x = sheet.get(r0 + i, c0 + j); return { input: x?.input ?? '', answer: answerOf(x), style: x?.style || null } })) }
}

// Pastes it, as often as it fits in what's selected. what: 'all', 'values'
// (answers, keeping how the cells there look), 'look' (only how they look).
// Returns the rectangle it went to.
export function pasteCopy (ydoc, sheetId, at, clip, { what = 'all', turned = false } = {}) {
  const rows = turned ? clip.rows[0].map((_, j) => clip.rows.map((row) => row[j])) : clip.rows
  const [h, w] = [rows.length, rows[0].length]
  const times = (have, size) => (have % size ? 1 : have / size)
  const [down, across] = [times(at.r1 - at.r0 + 1, h), times(at.c1 - at.c0 + 1, w)]
  const to = { r0: at.r0, c0: at.c0, r1: at.r0 + h * down - 1, c1: at.c0 + w * across - 1 }
  ydoc.transact(() => {
    roomFor(ydoc, sheetId, to)
    const ctx = context(ydoc, sheetId)
    const put = putter(ydoc, sheetId, ctx)
    const sheet = ctx.sheets.find((s) => s.id === sheetId)
    const cells = sheetMap(ydoc, sheetId).get('cells')
    for (let r = to.r0; r <= to.r1; r++) {
      for (let c = to.c0; c <= to.c1; c++) {
        const [i, j] = [(r - to.r0) % h, (c - to.c0) % w]
        const x = rows[i][j]
        const there = cells.get(cellKey(sheet.rows[r], sheet.cols[c]))
        if (what === 'values') put(r, c, x.answer, there?.s || null)
        else if (what === 'look') { if (there || x.style) { const v = there?.v ?? ''; if (v || x.style) cells.set(cellKey(sheet.rows[r], sheet.cols[c]), x.style ? { v, s: x.style } : { v }); else cells.delete(cellKey(sheet.rows[r], sheet.cols[c])) } } else {
          // Formulas move with the paste, as they would in any spreadsheet.
          put(r, c, turned ? turnFormula(x.input, [clip.r0 + j, clip.c0 + i], [r, c]) : shiftFormula(x.input, r - clip.r0 - i, c - clip.c0 - j), x.style)
        }
      }
    }
  })
  return to
}

// Adds the rows and columns it takes for a rectangle to fit.
export function roomFor (ydoc, sheetId, { r1, c1 }) {
  const { rows, cols } = context(ydoc, sheetId).sheets.find((s) => s.id === sheetId)
  if (r1 >= rows.length) insertRows(ydoc, sheetId, rows.length, r1 - rows.length + 1)
  if (c1 >= cols.length) insertCols(ydoc, sheetId, cols.length, c1 - cols.length + 1)
}

// ---- rows that repeat ----------------------------------------------------------------

// Takes out rows that say the same as one above them in `cols` (all of them
// if it's not given) and closes the gaps. Returns how many went, or null if
// there are merged cells in the way.
export function removeRepeats (ydoc, sheetId, rect, { cols = null, headed = false } = {}) {
  const sheet = readSheet(ydoc, sheetId)
  if (!sheet) return 0
  if (sheet.merges.some((m) => overlap(m, rect))) return null
  const from = rect.r0 + (headed ? 1 : 0)
  const over = cols || Array.from({ length: rect.c1 - rect.c0 + 1 }, (_, i) => rect.c0 + i)
  const seen = new Set()
  const keep = []
  for (let r = from; r <= rect.r1; r++) {
    const says = over.map((c) => { const v = sheet.get(r, c)?.value ?? ''; return typeof v === 'string' ? v.trim().toLowerCase() : isError(v) ? v.code : v })
    const key = JSON.stringify(says)
    // (Empty rows aren't repeats of each other.)
    if (says.some((v) => v !== '') && seen.has(key)) continue
    seen.add(key)
    keep.push(r)
  }
  const gone = rect.r1 - from + 1 - keep.length
  if (gone) arrangeRows(ydoc, sheetId, { ...rect, r0: from }, keep)
  return gone
}

// ---- one column into several -----------------------------------------------------------

export const SEPARATORS = [',', ';', '\t', ' ', '|', '-', '/']
// What most likely separates the parts of some texts: what's in most of
// them, as often in each.
export function separatorIn (texts) {
  const some = texts.filter(Boolean)
  const score = (s) => { const n = some.map((t) => t.split(s).length - 1); const with_ = n.filter(Boolean).length; return with_ < some.length / 2 ? 0 : with_ / some.length + (new Set(n).size === 1 ? 1 : 0) }
  return SEPARATORS.map((s) => [s, score(s)]).sort((a, b) => b[1] - a[1]).find(([, n]) => n)?.[0] || ','
}

// The parts of one text. ("Quoted, together" stays together.)
export function partsOf (text, separator) {
  const out = ['']
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"' && (quoted || out.at(-1).trim() === '')) { if (quoted && text[i + 1] === '"') out[out.length - 1] += text[i++]; else quoted = !quoted } else if (!quoted && text.startsWith(separator, i)) { out.push(''); i += separator.length - 1 } else out[out.length - 1] += text[i]
  }
  // (Several spaces are one.)
  return (separator === ' ' ? out.filter((x) => x !== '') : out).map((x) => x.trim())
}

// Splits the cells of a column into it and the ones to its right. Returns
// { cols, over }: how many columns, and how many cells there already hold
// something else. only: just say.
export function splitColumn (ydoc, sheetId, { r0, r1, c0 }, separator, { only = false } = {}) {
  const sheet = readSheet(ydoc, sheetId)
  if (!sheet || !separator) return { cols: 0, over: 0 }
  const rows = []
  for (let r = r0; r <= r1; r++) { const text = sheet.get(r, c0)?.text; if (text) rows.push([r, partsOf(text, separator)]) }
  const cols = rows.reduce((m, [, p]) => Math.max(m, p.length), 0)
  const over = rows.reduce((n, [r, p]) => n + p.slice(1).filter((_, i) => sheet.get(r, c0 + 1 + i)?.input).length, 0)
  if (only || cols < 2) return { cols, over }
  ydoc.transact(() => {
    roomFor(ydoc, sheetId, { r1, c1: c0 + cols - 1 })
    const ctx = context(ydoc, sheetId)
    for (const [r, parts] of rows) parts.forEach((p, i) => setCell(ydoc, sheetId, r, c0 + i, p.startsWith('=') ? `'${p}` : p, ctx))
  })
  return { cols, over }
}

// ---- find and replace ----------------------------------------------------------------------

const literally = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const pattern = (what, { matchCase, whole }) => new RegExp(whole ? `^${literally(what)}$` : literally(what), matchCase ? 'gu' : 'giu')

// Cells that say something, by rows: [[r, c]]. formulas: look in what's
// typed rather than what shows.
export function findCells (sheet, what, { formulas = false, ...how } = {}) {
  if (!what) return []
  const at = pattern(what, how)
  const says = (x) => String((formulas ? x?.input : x?.text) ?? '')
  return [...sheet.filled()].filter(([r, c]) => says(sheet.get(r, c)).search(at) >= 0).sort((a, b) => a[0] - b[0] || a[1] - b[1])
}

// Replaces it in those cells, in what's typed there (a formula stays one).
// Returns how many changed.
export function replaceCells (ydoc, sheetId, cells, what, by, how = {}) {
  const sheet = readSheet(ydoc, sheetId)
  if (!sheet || !what) return 0
  const at = pattern(what, how)
  const ctx = context(ydoc, sheetId)
  let n = 0
  ydoc.transact(() => {
    for (const [r, c] of cells) {
      const was = sheet.get(r, c)?.input ?? ''
      const is = was.replace(at, () => by)
      if (is !== was) { setCell(ydoc, sheetId, r, c, is, ctx); n++ }
    }
  })
  return n
}
