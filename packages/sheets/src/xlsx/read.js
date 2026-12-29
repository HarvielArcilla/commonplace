// An Excel workbook as a commonSheets file: values and formulas, looks and
// number formats, widths, frozen panes, dropdowns, rules, names, and the
// charts that commonSheets can draw. What it can't show stays in the
// workbook (see save.js).

import { $t, locale } from '@commonplace/words'
import { addSheet, sheetMap, context, cellKey, CHARTS, NAMES, TABLES, DEFAULT_WIDTH } from '../model.js'
import { FUNCTION_NAMES, literal, maySpill, toStored } from '../formula.js'
import { RULES, storeRange } from '../rules.js'
import { MERGES, PICTURES, isPicture } from '../merges.js'
import { imageSize } from '@commonplace/formats/image-size'
import { attrOf, cellsOf, colNumber, kid, kids, parseXml, readCell, rowsOf, splitSheet, unesc } from './book.js'
import { MAX_CELLS } from '../convert.js'
import { shiftFormulaBy } from './refs.js'
import { Styles } from './styles.js'

// (As many as Excel has. Past PAINTED, rows with only a color aren't read:
// people color whole columns, and that's a million cells of nothing.)
const MAX_ROWS = 1048576
const PAINTED = 20000
const MAX_PICTURES = 40 * 1024 * 1024 // of them all, as text
const TOO_MUCH = $t('This file has more than {n} filled cells, which is over the spreadsheet limit.', { n: MAX_CELLS.toLocaleString(locale()) })

export const fromFile = (f) => f.replace(/_xlfn\.(?:_xlws\.)?|_xlws\./gi, '').replace(/_xlpm\./gi, '')

// What to type for a cell to hold this value (text that looks like
// something else keeps an apostrophe, so it stays text).
export function inputFor (cell) {
  if (cell.formula?.text) return `=${fromFile(cell.formula.text)}`
  const v = cell.value
  if (v == null) return ''
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  if (typeof v === 'number') return String(v)
  if (v.error) return v.error
  if (v.date) return String(Date.parse(`${v.date}${/T/.test(v.date) ? 'Z' : ''}`) / 86400000 + 25569)
  return v !== '' && (v.startsWith('=') || v.startsWith("'") || literal(v) !== v) ? `'${v}` : v
}

// Fills an empty spreadsheet from an open Book. Returns { cells, left }:
// how many cells, and what's in the workbook but isn't shown.
export async function fillFromBook (ydoc, book) {
  const styles = await Styles.of(book)
  const strings = await book.strings()
  const sheets = []
  let count = 0
  const left = { charts: 0, pictures: 0, pivots: 0 }
  for (const s of book.sheets.filter((x) => x.grid)) {
    const xml = await book.text(s.path)
    if (!xml) continue
    const { before, data, after } = splitSheet(xml)
    const cells = []
    const shared = new Map()
    const filled = [] // by a formula elsewhere: it fills them again
    let r1 = -1
    let c1 = -1
    const hidden = []
    const guarded = /<(?:\w+:)?sheetProtection\b[^>]*\bsheet\s*=\s*"(?:1|true)"/.test(after)
    // (With a password there, only the file's owner unlocks it here.)
    const secret = guarded && /<(?:\w+:)?sheetProtection\b[^>]*\b(?:password|hashValue)\s*=/.test(after)
    const open = [] // what may still be changed on a protected sheet
    for (const row of rowsOf(data)) {
      if (row.r >= MAX_ROWS) break
      if (/^(1|true)$/.test(attrOf(row.attrs, 'hidden') || '')) hidden.push(row.r)
      for (const x of cellsOf(row.inner)) {
        const cell = readCell(x, strings)
        if (guarded && open.length < 20000 && styles.open(cell.style)) { open.push([row.r, x.c]); r1 = Math.max(r1, Math.min(row.r, PAINTED)) }
        const f = cell.formula
        if (!f && filled.some((p) => row.r >= p.r0 && row.r <= p.r1 && x.c >= p.c0 && x.c <= p.c1)) cell.value = null
        if (f?.kind === 'array' && f.ref && maySpill(fromFile(f.text || ''))) filled.push(placeOf(f.ref))
        if (f?.kind === 'shared') {
          if (f.text) shared.set(f.shared, { text: f.text, r: row.r, c: x.c })
          else { const from = shared.get(f.shared); if (from) f.text = shiftFormulaBy(from.text, row.r - from.r, x.c - from.c) }
        } else if (f?.kind === 'dataTable') f.text = null
        const v = inputFor(cell)
        const look = styles.look(cell.style)
        if (v === '' && (!look?.bg || row.r >= PAINTED)) continue
        if (++count > MAX_CELLS) throw new Error(TOO_MUCH)
        cells.push([row.r, x.c, v, look, f ? cell.value : undefined])
        r1 = Math.max(r1, row.r)
        c1 = Math.max(c1, x.c)
      }
    }
    sheets.push({ s, before, after, cells, r1, c1, hidden, guarded, secret, open })
  }
  const charts = []
  let pictured = 0
  for (const x of sheets) {
    const placed = await chartsOf(book, x, left)
    charts.push(placed.filter(([, y]) => !y.src))
    // (So many bytes of them; the rest stay in the workbook.)
    x.pictures = placed.filter(([, y]) => { if (!y.src) return false; pictured += y.src.length; if (pictured > MAX_PICTURES) left.pictures++; return pictured <= MAX_PICTURES })
    for (const [, p] of x.pictures) { x.r1 = Math.max(x.r1, Math.min(p.r, PAINTED)); x.c1 = Math.max(x.c1, Math.min(p.c, 200)) }
    x.merges = [...(/<(?:\w+:)?mergeCells\b[^>]*>([\s\S]*?)<\/(?:\w+:)?mergeCells>/.exec(x.after)?.[1] || '').matchAll(/<(?:\w+:)?mergeCell\b[^>]*?\bref\s*=\s*"([^"]+)"/g)].map((m) => placeOf(m[1])).filter(Boolean)
    for (const m of x.merges) { x.r1 = Math.max(x.r1, Math.min(m.r1, PAINTED)); x.c1 = Math.max(x.c1, Math.min(m.c1, 200)) }
    x.tables = []
    for (const rel of (await book.rels(x.s.path)).values()) {
      const t = rel.type === 'table' && /<(?:\w+:)?table\b([^>]*)>/.exec(await book.text(rel.target) || '')?.[1]
      if (t) x.tables.push({ name: (attrOf(t, 'displayName') || attrOf(t, 'name') || '').toUpperCase(), at: placeOf(attrOf(t, 'ref') || ''), filtered: /filterColumn/.test(await book.text(rel.target)), headed: attrOf(t, 'headerRowCount') !== '0', totals: Number(attrOf(t, 'totalsRowCount')) > 0 })
    }
  }

  ydoc.transact(() => {
    for (const x of sheets) {
      // (Room for a chart or a rule past the last cell, too.)
      x.id = addSheet(ydoc, { name: x.s.name, rows: Math.max(100, x.r1 + 21), cols: Math.max(26, x.c1 + 5) })
    }
    if (!sheets.length) addSheet(ydoc, { name: $t('Sheet 1') })
    const ctx = context(ydoc, null)
    for (const m of (/<(?:\w+:)?definedNames>([\s\S]*?)<\/(?:\w+:)?definedNames>/.exec(book.workbook)?.[1] || '').matchAll(/<(?:\w+:)?definedName\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?definedName>/g)) {
      const name = attrOf(m[1], 'name')
      if (/^_xlnm\.|^_/.test(name) || attrOf(m[1], 'hidden') === '1' || ydoc.getMap(NAMES).has(name.toUpperCase())) continue
      ydoc.getMap(NAMES).set(name.toUpperCase(), toStored(`=${fromFile(unesc(m[2]))}`, { ...ctx, sheetId: sheets[Number(attrOf(m[1], 'localSheetId')) || 0]?.id }))
    }
    sheets.forEach((x, i) => {
      const m = sheetMap(ydoc, x.id)
      const at = ctx.sheets.find((s) => s.id === x.id)
      const here = { ...ctx, sheetId: x.id }
      const cells = m.get('cells')
      x.lasts = []
      for (const [r, c, v, s, last] of x.cells) {
        const stored = toStored(v, here)
        cells.set(cellKey(at.rows[r], at.cols[c]), s ? { v: stored, s } : { v: stored })
        if (last !== undefined && last !== null) x.lasts.push([r, c, last])
      }
      for (const t of x.tables) { const range = clip(t.at, at); if (range && t.name) ydoc.getMap(TABLES).set(t.name, { sheet: x.id, range: storeRange(at, range), headed: t.headed, totals: t.totals }) }
      const filtered = [...x.tables.filter((t) => t.filtered).map((t) => t.at), /<(?:\w+:)?filterColumn\b/.test(x.after) ? placeOf(attrOf(/<(?:\w+:)?autoFilter\b([^>]*)>/.exec(x.after)?.[1] || '', 'ref') || '') : null].filter(Boolean)
      const hidden = x.hidden.filter((r) => r < at.rows.length)
      if (hidden.length) m.set('hidden', Object.fromEntries(hidden.map((r) => [at.rows[r], filtered.some((p) => r >= p.r0 && r <= p.r1) ? 1 : 2])))
      const widths = m.get('widths')
      for (const w of (/<(?:\w+:)?cols>([\s\S]*?)<\/(?:\w+:)?cols>/.exec(x.before)?.[1] || '').matchAll(/<(?:\w+:)?col\b([^>]*?)\/?>/g)) {
        const width = attrOf(w[1], 'width')
        if (!width) continue
        const px = attrOf(w[1], 'hidden') === '1' ? 32 : widthToPx(Number(width))
        for (let c = Number(attrOf(w[1], 'min')) - 1; c < Math.min(at.cols.length, Number(attrOf(w[1], 'max'))); c++) if (px !== DEFAULT_WIDTH) widths.set(at.cols[c], px)
      }
      const pane = /<(?:\w+:)?pane\b([^>]*?)\/?>/.exec(x.before)?.[1]
      if (pane && /frozen/.test(attrOf(pane, 'state') || '')) {
        const freeze = { rows: Math.min(10, Number(attrOf(pane, 'ySplit')) || 0), cols: Math.min(5, Number(attrOf(pane, 'xSplit')) || 0) }
        if (freeze.rows || freeze.cols) m.set('freeze', freeze)
      }
      for (const p of x.merges) { const range = clip(p, at); if (range && (range.r1 > range.r0 || range.c1 > range.c0)) ydoc.getMap(MERGES).set(`${x.id}:${at.rows[range.r0]}:${at.cols[range.c0]}`, { sheet: x.id, range: storeRange(at, range), created: 0 }) }
      for (const [id, p] of x.pictures) ydoc.getMap(PICTURES).set(id, { sheet: x.id, at: { row: at.rows[Math.min(p.r, at.rows.length - 1)], col: at.cols[Math.min(p.c, at.cols.length - 1)] }, w: p.w, h: p.h, src: p.src, alt: p.alt, created: 0 })
      if (x.guarded) ydoc.getMap(RULES).set(`x${i}lock`, { sheet: x.id, kind: 'lock', range: { rows: null, cols: null }, open: boxesOf(x.open).map((p) => clip(p, at)).filter(Boolean).map((p) => storeRange(at, p)), ...(x.secret ? { owners: true } : {}), created: 0 })
      const page = pageIn(x.before, x.after)
      if (page) m.set('page', page)
      for (const [id, rule] of rulesIn(x.after, i, styles)) {
        const range = clip(rule.at, at)
        if (range) { const { at: _at, ...rest } = rule; ydoc.getMap(RULES).set(id, { sheet: x.id, ...rest, range: storeRange(at, range) }) }
      }
      for (const [id, chart] of charts[i]) {
        const on = chart.on == null ? at : ctx.sheets.find((s) => s.name.toLowerCase() === chart.on.toLowerCase())
        const range = on && on.id === x.id && clip(chart.range, on)
        if (!range) { left.charts++; continue }
        ydoc.getMap(CHARTS).set(id, { sheet: x.id, range: storeRange(on, range), type: chart.type, ...(chart.stack ? { stack: chart.stack } : {}), ...(chart.trend ? { trend: true } : {}), ...Object.fromEntries(['lines', 'second'].filter((k) => chart[k]?.length).map((k) => [k, chart[k].map((c) => on.cols[c]).filter(Boolean)])), title: chart.title, at: { row: at.rows[Math.min(chart.r, at.rows.length - 1)], col: at.cols[Math.min(chart.c, at.cols.length - 1)] }, w: chart.w, h: chart.h, created: i })
      }
    })
    // What can't be worked out here keeps the answer the file came with.
    for (const x of sheets) {
      const at = ctx.sheets.find((s) => s.id === x.id)
      const cells = sheetMap(ydoc, x.id).get('cells')
      for (const [r, c, last] of x.lasts) {
        const key = cellKey(at.rows[r], at.cols[c])
        const cur = cells.get(key)
        if (cur && !workable(cur.v, ydoc)) cells.set(key, { ...cur, last })
      }
    }
  })
  return { cells: count, left, sheets }
}

const KNOWN = new Set(FUNCTION_NAMES)
// Whether every function and name a formula uses is one of ours.
export function workable (stored, ydoc) {
  // (Part of a table that isn't in this workbook, or another workbook's cells.)
  const bare = stored.replace(/"[^"]*"/g, '')
  for (const m of bare.matchAll(/([\w.\\]*)\[(?![^[]*\]!)/g)) if (m[1] && !ydoc.getMap(TABLES).has(m[1].toUpperCase())) return false
  if (/\[\d+\]/.test(bare)) return false
  for (const m of stored.replace(/"(?:[^"]|"")*"|\{[^}]*\}/g, ' ').replace(/[\w.\\]*\[(?:[^[\]]|\[[^\]]*\])*\]/g, ' ').matchAll(/([A-Za-z_][\w.]*)\s*(\()?/g)) {
    const n = m[1].toUpperCase()
    if (m[2] ? !KNOWN.has(n) : !/^(TRUE|FALSE)$/.test(n) && !ydoc.getMap(NAMES).has(n) && !/^[A-Z]{1,3}\d*$/.test(n)) return false
  }
  return true
}

export const widthToPx = (w) => Math.max(32, Math.min(800, Math.round(w * 7 + 5)))
export const pxToWidth = (px) => Math.round((px - 5) / 7 * 256) / 256

const clip = (p, sheet) => (p && p.r0 < sheet.rows.length && p.c0 < sheet.cols.length ? { r0: p.r0, c0: p.c0, r1: Math.min(p.r1, sheet.rows.length - 1), c1: Math.min(p.c1, sheet.cols.length - 1) } : null)

export function placeOf (ref) {
  const [a, b] = ref.replace(/\$/g, '').split(':').map((s) => /^([A-Z]+)(\d+)$/.exec(s))
  if (!a) { const m = /^([A-Z]+):([A-Z]+)$/.exec(ref.replace(/\$/g, '')); return m ? { r0: 0, r1: 1048575, c0: colNumber(m[1]), c1: colNumber(m[2]) } : null }
  const z = b || a
  return { r0: Number(a[2]) - 1, c0: colNumber(a[1]), r1: Number(z[2]) - 1, c1: colNumber(z[1]) }
}

// ---- rules ------------------------------------------------------------------------

// Validation and conditional formats, those that commonSheets has too.
// Each gets a name that says where in the file it is (x: sheet, then d or
// f, its place in the list, and which range), so it can be found again.
export function rulesIn (after, i, styles) {
  const out = []
  let n = 0
  for (const m of (/<(?:\w+:)?dataValidations\b[^>]*>([\s\S]*?)<\/(?:\w+:)?dataValidations>/.exec(after)?.[1] || '').matchAll(/<(?:\w+:)?dataValidation\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?dataValidation>)/g)) {
    const k = n++
    const type = attrOf(m[1], 'type')
    const f = (j) => unesc(new RegExp(`<(?:\\w+:)?formula${j}>([\\s\\S]*?)</`).exec(m[2] || '')?.[1] || '')
    let rule = null
    if (type === 'list' && /^"[^"]*"$/.test(f(1))) {
      const options = f(1).slice(1, -1).split(',').map((o) => o.trim()).filter(Boolean)
      rule = options.length === 2 && options.every((o) => /^(true|false)$/i.test(o)) ? { check: 'checkbox' } : { check: 'list', options }
    } else if ((type === 'decimal' || type === 'whole') && ['between', null].includes(attrOf(m[1], 'operator')) && f(1) !== '' && Number.isFinite(Number(f(1))) && Number.isFinite(Number(f(2)))) rule = { check: 'number', min: Number(f(1)), max: Number(f(2)) }
    if (rule) (attrOf(m[1], 'sqref') || '').split(/\s+/).forEach((ref, j) => out.push([`x${i}d${k}r${j}`, { kind: 'check', ...rule, at: placeOf(ref), created: 0 }]))
  }
  n = 0
  for (const m of after.matchAll(/<(?:\w+:)?conditionalFormatting\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?conditionalFormatting>/g)) {
    const refs = (attrOf(m[1], 'sqref') || '').split(/\s+/)
    for (const c of m[2].matchAll(/<(?:\w+:)?cfRule\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?cfRule>)/g)) {
      const k = n++
      const f = [...(c[2] || '').matchAll(/<(?:\w+:)?formula>([\s\S]*?)<\//g)].map((x) => unesc(x[1]))
      const value = (s) => (/^"[^"]*"$/.test(s || '') ? s.slice(1, -1) : s != null && s !== '' && Number.isFinite(Number(s)) ? Number(s) : null)
      const type = attrOf(c[1], 'type')
      const op = attrOf(c[1], 'operator')
      let rule = null
      if (type === 'cellIs' && { greaterThan: 1, lessThan: 1, equal: 1, between: 1 }[op] && value(f[0]) != null && (op !== 'between' || value(f[1]) != null)) rule = { when: { greaterThan: 'gt', lessThan: 'lt', equal: 'eq', between: 'between' }[op], a: String(value(f[0])), ...(op === 'between' ? { b: String(value(f[1])) } : {}) }
      else if (type === 'containsText' && attrOf(c[1], 'text')) rule = { when: 'contains', a: attrOf(c[1], 'text') }
      else if (type === 'colorScale' && (c[2].match(/<(?:\w+:)?cfvo\b/g) || []).length === 2 && /type="min"/.test(c[2]) && /type="max"/.test(c[2])) {
        const [from, to] = kids(kid(parseXml(`<x>${c[2].replace(/<(\/?)\w+:/g, '<$1')}</x>`).documentElement, 'colorScale'), 'color').map((x) => styles.color(x))
        if (from && to) rule = { when: 'scale', from, to }
      }
      if (!rule) continue
      if (rule.when !== 'scale') { rule.style = styles.ruleLook(Number(attrOf(c[1], 'dxfId') ?? -1)); if (!Object.keys(rule.style).length) continue }
      // (In Excel the first in line wins; here, the latest.)
      const created = -Number(attrOf(c[1], 'priority') || 0)
      refs.forEach((ref, j) => out.push([`x${i}f${k}r${j}`, { kind: 'format', ...rule, at: placeOf(ref), created }]))
    }
  }
  return out.filter(([, r]) => r.at)
}

// Cells as the rectangles they make up.
function boxesOf (cells) {
  const out = []
  for (const [r, c] of cells) {
    const last = out.at(-1)
    if (last && last.r0 === r && last.r1 === r && last.c1 === c - 1) last.c1 = c; else out.push({ r0: r, r1: r, c0: c, c1: c })
  }
  const done = []
  for (const b of out) { const up = done.find((x) => x.r1 === b.r0 - 1 && x.c0 === b.c0 && x.c1 === b.c1); if (up) up.r1 = b.r0; else done.push(b) }
  return done.slice(0, 500)
}

// ---- paper ---------------------------------------------------------------------------

export const PAPER_NUMBERS = { letter: 1, tabloid: 3, legal: 5, a3: 8, a4: 9 }
// How a sheet is set up to print (print.js), or null if it isn't said.
export function pageIn (before, after) {
  const tag = (name) => new RegExp(`<(?:\\w+:)?${name}\\b([^>]*)>`).exec(after)?.[1] || ''
  const [setup, options, margins] = ['pageSetup', 'printOptions', 'pageMargins'].map(tag)
  if (!setup && !options) return null
  const on = (attrs, k) => /^(1|true)$/.test(attrOf(attrs, k) || '')
  const size = Object.entries(PAPER_NUMBERS).find(([, n]) => n === Number(attrOf(setup, 'paperSize')))?.[0]
  const fits = /<(?:\w+:)?pageSetUpPr\b[^>]*fitToPage\s*=\s*"(?:1|true)"/.test(before)
  const margin = Number(attrOf(margins, 'left'))
  return { ...(size ? { size } : {}), landscape: attrOf(setup, 'orientation') === 'landscape', fit: fits ? (attrOf(setup, 'fitToHeight') === '0' ? 'width' : 'page') : 'actual', lines: on(options, 'gridLines'), heads: on(options, 'headings'), ...(margins && Number.isFinite(margin) ? { margin: Math.round(margin * 25.4) } : {}) }
}

// ---- charts ------------------------------------------------------------------------

const EMU = 9525 // to a pixel

// The pictures on a sheet, and the charts that commonSheets can draw:
// columns with lines over them, or one other kind of series, from cells side
// by side.
async function chartsOf (book, x, left) {
  const out = []
  const rels = await book.rels(x.s.path)
  for (const r of rels.values()) if (r.type === 'pivotTable') left.pivots++
  const drawing = [...rels.values()].find((r) => r.type === 'drawing')?.target
  const xml = drawing && await book.text(drawing)
  if (!xml) return out
  const links = await book.rels(drawing)
  const anchors = kids(parseXml(xml).documentElement)
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i]
    const frame = kid(a, 'graphicFrame')
    const ref = frame && kid(kid(kid(frame, 'graphic'), 'graphicData'), 'chart')
    const link = ref && links.get(Array.from(ref.attributes).find((t) => t.localName === 'id')?.value)
    const from = kid(a, 'from')
    if (!link) {
      const pic = kid(a, 'pic')
      const p = pic && from && await pictureOf(book, pic, links)
      if (p) out.push([`x${i}p${x.s.path.replace(/\W+/g, '')}`, { ...p, ...placeIn(a, from, x.before, { w: p.w, h: p.h, least: 8, most: 4000 }) }])
      else if (pic) left.pictures++
      else if (frame) left.charts++
      continue
    }
    const chart = readChart(await book.text(link.target))
    if (!chart || !from) { left.charts++; continue }
    out.push([`x${i}c${x.s.path.replace(/\W+/g, '')}`, { ...chart, ...placeIn(a, from, x.before, { w: 440, h: 280, least: 140, most: 1600 }) }])
  }
  return out
}

// Where something sits, and how big it is.
function placeIn (a, from, before, { w: w0, h: h0, least, most }) {
  const n = (box, name) => Number(kid(box, name)?.textContent) || 0
  const to = kid(a, 'to')
  const ext = kid(a, 'ext')
  // (From corner to corner, by the widths there are; rows as Excel's 20 px.)
  const w = ext ? Number(ext.getAttribute('cx')) / EMU : to ? wide(before, n(from, 'col'), n(to, 'col')) + (n(to, 'colOff') - n(from, 'colOff')) / EMU : w0
  const h = ext ? Number(ext.getAttribute('cy')) / EMU : to ? (n(to, 'row') - n(from, 'row')) * 20 + (n(to, 'rowOff') - n(from, 'rowOff')) / EMU : h0
  const fit = (v) => Math.round(Math.max(least, Math.min(most, v || least)))
  return { r: n(from, 'row'), c: n(from, 'col'), w: fit(w), h: fit(h) }
}

const PICTURE_TYPES = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif', webp: 'webp', bmp: 'bmp' }
async function pictureOf (book, pic, links) {
  const blip = Array.from(pic.getElementsByTagName('*')).find((n) => n.localName === 'blip')
  const id = blip && Array.from(blip.attributes).find((t) => t.localName === 'embed')?.value
  const target = id && links.get(id)?.target
  const type = PICTURE_TYPES[/\.(\w+)$/.exec(target || '')?.[1]?.toLowerCase()]
  const file = type && book.zip.file(target)
  if (!file) return null
  const data = await file.async('nodebuffer')
  const src = `data:image/${type};base64,${data.toString('base64')}`
  if (!isPicture(src)) return null
  const about = Array.from(pic.getElementsByTagName('*')).find((n) => n.localName === 'cNvPr')
  const natural = imageSize(data) || { width: 200, height: 150 }
  return { src, alt: (about?.getAttribute('descr') || '').slice(0, 500), w: natural.width, h: natural.height }
}

function wide (before, a, b) {
  const list = [...(/<(?:\w+:)?cols>([\s\S]*?)<\/(?:\w+:)?cols>/.exec(before)?.[1] || '').matchAll(/<(?:\w+:)?col\b([^>]*?)\/?>/g)].map((m) => [Number(attrOf(m[1], 'min')) - 1, Number(attrOf(m[1], 'max')) - 1, Number(attrOf(m[1], 'width'))])
  let px = 0
  for (let c = a; c < b; c++) px += widthToPx(list.find(([x, y]) => c >= x && c <= y)?.[2] || 8.43)
  return px
}

function readChart (xml) {
  const chart = xml && kid(parseXml(xml).documentElement, 'chart')
  const area = kid(chart, 'plotArea')
  const plots = kids(area).filter((n) => /Chart$/.test(n.localName))
  if (!plots.length || plots.length > 4) return null
  // (Columns first, whatever order they're in.)
  plots.sort((a, b) => Number(b.localName === 'barChart') - Number(a.localName === 'barChart'))
  const kind = plots[0].localName
  if (plots.length > 1 && !(['barChart', 'lineChart', 'areaChart'].includes(kind) && plots.slice(1).every((p) => p.localName === 'lineChart' || p.localName === kind) && kid(plots[0], 'barDir')?.getAttribute('val') !== 'bar')) return null
  const axisOf = (p) => kid(p, 'axId')?.getAttribute('val')
  const type = kind === 'barChart' ? (kid(plots[0], 'barDir')?.getAttribute('val') === 'bar' ? 'bar' : 'column') : { lineChart: 'line', areaChart: 'area', pieChart: 'pie', doughnutChart: 'ring', scatterChart: 'scatter' }[kind]
  if (!type) return null
  const stack = { stacked: 'stack', percentStacked: 'full' }[kid(plots[0], 'grouping')?.getAttribute('val')]
  const refOf = (box) => { const f = kid(kid(box, 'numRef') || kid(box, 'strRef'), 'f')?.textContent; const m = f && /^(?:('(?:[^']|'')+'|[^!]+)!)?([^!]+)$/.exec(f); return m ? { on: m[1]?.replace(/^'|'$/g, '').replace(/''/g, "'") ?? null, ...placeOf(m[2]) } : null }
  const dots = type === 'scatter'
  const series = plots.flatMap((p) => kids(p, 'ser').map((s) => ({ name: refOf(kid(s, 'tx')), cat: refOf(kid(s, dots ? 'xVal' : 'cat')), val: refOf(kid(s, dots ? 'yVal' : 'val')), line: p !== plots[0] && p.localName === 'lineChart' && kind !== 'lineChart', second: axisOf(p) !== axisOf(plots[0]), trend: Boolean(kid(s, 'trendline')) })))
  if (!series.length || series.some((s) => !s.val || s.val.c0 !== s.val.c1)) return null // (series down columns, as ours are)
  const all = series.flatMap((s) => [s.name, s.cat, s.val]).filter(Boolean)
  if (new Set(all.map((p) => p.on)).size > 1) return null
  const range = { r0: Math.min(...all.map((p) => p.r0)), c0: Math.min(...all.map((p) => p.c0)), r1: Math.max(...all.map((p) => p.r1)), c1: Math.max(...all.map((p) => p.c1)) }
  // (Side by side with nothing between, or it'd draw more than is there.)
  if (range.c1 - range.c0 + 1 !== new Set(all.map((p) => p.c0)).size) return null
  const words = kid(chart, 'title') ? Array.from(kid(chart, 'title').getElementsByTagName('*')).filter((n) => n.localName === 't').map((n) => n.textContent).join('') : ''
  // (A scatter's first column is how far along; more than one can't be.)
  if (dots && (series.some((s) => !s.cat || s.cat.c0 !== range.c0))) return null
  return { type, ...(stack ? { stack } : {}), ...(series.some((s) => s.trend) ? { trend: true } : {}), lines: series.filter((s) => s.line).map((s) => s.val.c0), second: series.filter((s) => s.second).map((s) => s.val.c0), title: words.slice(0, 120), on: series[0].val.on, range }
}
