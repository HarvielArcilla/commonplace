// commonSheets data tools: sort, filter, freeze, conditional formatting,
// dropdowns and checkboxes, and summaries. The grid (sheet-view.js) owns
// drawing and selection; these build the dialogs and menus and write
// through the sheets model.
//
// Everything here is shared with everyone who has the file, except
// filters: hiding rows for everyone would surprise people working on
// them, so a filter only changes your own view (like a "filter view").

import { $t } from '@commonplace/words'
import { setFreeze, readSheet, sheetList } from '@commonplace/sheets/model'
import { setCell, sortRange } from '@commonplace/sheets/hands'
import { addRule, deleteRule, storeRange, CONDITIONS, CHECKS, describeRule } from '@commonplace/sheets/rules'
import { summarize, changeSummary, readSummary, SUMMARY_FUNCTIONS, MOST_ROWS, MOST_VALUES } from '@commonplace/sheets/summary'
import { seek } from '@commonplace/sheets/goal'
import { isDateStyle } from '@commonplace/sheets/typed'
import { colName, a1, parseA1, literal, formatGeneral } from '@commonplace/sheets/formula'
import { el, toast, openMenu, dialog, selectField } from './ui.js'
import { FILL_COLORS, TEXT_COLORS } from './toolbar.js'

const MAX_FILTER_VALUES = 500
// Whether 5/1/2026 is in January here.
export const DAYS = { dayFirst: new Intl.DateTimeFormat().formatToParts(new Date(2000, 0, 2)).find((p) => p.type === 'day' || p.type === 'month').type === 'day' }

export const selRange = (s) => ({ r0: Math.min(s.r, s.r2), c0: Math.min(s.c, s.c2), r1: Math.max(s.r, s.r2), c1: Math.max(s.c, s.c2) })

// ---- the data region -----------------------------------------------------------

// The block of filled cells (from A1 to the last filled row and column).
export function usedRange (sheet) {
  let r1 = -1
  let c1 = -1
  for (const [r, c] of sheet.filled()) if (sheet.get(r, c)?.text !== '') { r1 = Math.max(r1, r); c1 = Math.max(c1, c) }
  return r1 < 0 ? null : { r0: 0, c0: 0, r1, c1 }
}

// Rows at the top that are headings rather than data: the frozen rows, or
// a first row of words above rows with numbers in them.
export function headerRows (sheet) {
  if (sheet.freeze.rows) return sheet.freeze.rows
  const used = usedRange(sheet)
  if (!used || used.r1 < 1) return 0
  let words = 0
  let numbers = 0
  for (let c = 0; c <= used.c1; c++) {
    const top = sheet.get(0, c)
    if (top?.text) { if (typeof top.value === 'number') return 0; words++ }
    for (let r = 1; r <= Math.min(used.r1, 20); r++) if (typeof sheet.get(r, c)?.value === 'number') numbers++
  }
  return words && (numbers || sheet.get(0, 0)?.style?.b) ? 1 : 0
}

// What a tool works on: the selection when it's more than one cell,
// otherwise the data around it, without its header rows.
export function workingRange (v, { withHeader = false } = {}) {
  const sel = selRange(v.sel)
  if (sel.r0 !== sel.r1 || sel.c0 !== sel.c1) return { ...sel, whole: false }
  const table = tableRange(v.sheet)
  if (!table) return null
  return { ...table, r0: withHeader ? 0 : headerRows(v.sheet), whole: true }
}

// The data on a sheet, without a totals row at the bottom.
export function tableRange (sheet) {
  const used = usedRange(sheet)
  return used && { ...used, r1: totalsRow(sheet, used) ? used.r1 - 1 : used.r1 }
}

// A last row that adds up the rows above it (=SUM(B2:B9)) stays where it is.
function totalsRow (sheet, used) {
  for (let c = used.c0; c <= used.c1; c++) {
    const input = sheet.get(used.r1, c)?.input
    if (typeof input === 'string' && /^=.*[A-Z]+\d+:[A-Z]+\d+/i.test(input)) return true
  }
  return false
}

// ---- sort -----------------------------------------------------------------------

export function sortMenu (v, anchor) {
  const col = v.sel.c2
  const go = (descending) => {
    const at = workingRange(v)
    if (!at || at.r1 <= at.r0) { toast($t('There’s no data to sort.')); return }
    const by = Math.max(at.c0, Math.min(at.c1, col))
    const moved = sortRange(v.ydoc, v.sheetId, at, by, { descending })
    if (moved === null) toast($t('This range contains merged cells. Unmerge them before sorting.'))
    else if (moved) toast($t('Sorted rows {r0}–{r1} by column {colName}', { r0: at.r0 + 1, r1: at.r1 + 1, colName: colName(by) }))
    else toast($t('Already sorted.'))
  }
  const sel = selRange(v.sel)
  openMenu(anchor, [
    { heading: sel.r0 !== sel.r1 ? $t('Sort selected rows by column {colName}', { colName: colName(col) }) : $t('Sort sheet by column {colName}', { colName: colName(col) }) },
    { label: $t('A → Z, ascending'), onSelect: () => go(false) },
    { label: $t('Z → A, descending'), onSelect: () => go(true) }
  ], { label: $t('Sort') })
}

// ---- freeze ------------------------------------------------------------------------

export function freezeMenu (v, anchor) {
  const f = v.sheet.freeze
  const r = v.sel.r2 + 1
  const c = v.sel.c2 + 1
  openMenu(anchor, [
    { heading: $t('Freeze rows') },
    { label: $t('No rows'), checked: !f.rows, onSelect: () => setFreeze(v.ydoc, v.sheetId, { rows: 0 }) },
    { label: $t('{n, plural, one {# row} other {# rows}}', { n: 1 }), checked: f.rows === 1, onSelect: () => setFreeze(v.ydoc, v.sheetId, { rows: 1 }) },
    { label: $t('{n, plural, one {# row} other {# rows}}', { n: 2 }), checked: f.rows === 2, onSelect: () => setFreeze(v.ydoc, v.sheetId, { rows: 2 }) },
    r > 2 && r <= 10 ? { label: $t('Up to row {r}', { r }), checked: f.rows === r, onSelect: () => setFreeze(v.ydoc, v.sheetId, { rows: r }) } : null,
    { heading: $t('Freeze columns') },
    { label: $t('No columns'), checked: !f.cols, onSelect: () => setFreeze(v.ydoc, v.sheetId, { cols: 0 }) },
    { label: $t('{n, plural, one {# column} other {# columns}}', { n: 1 }), checked: f.cols === 1, onSelect: () => setFreeze(v.ydoc, v.sheetId, { cols: 1 }) },
    c > 1 && c <= 5 ? { label: $t('Up to column {colName}', { colName: colName(c - 1) }), checked: f.cols === c, onSelect: () => setFreeze(v.ydoc, v.sheetId, { cols: c }) } : null
  ], { label: $t('Freeze') })
}

// ---- filter (yours only) ------------------------------------------------------------

// v.filters: Map colId -> Set of hidden texts. Returns the rows to hide.
export function hiddenRows (v) {
  // (And those the workbook came with hidden, until you ask to see them.)
  const out = new Set(v.sheet && !v.shown?.has(v.sheetId) ? v.sheet.hidden : [])
  if (!v.filters?.size || !v.sheet) return out
  const used = tableRange(v.sheet)
  if (!used) return out
  const cols = [...v.filters].map(([id, hide]) => [v.sheet.cols.indexOf(id), hide]).filter(([c]) => c >= 0)
  for (let r = headerRows(v.sheet) || 1; r <= used.r1; r++) {
    if (cols.some(([c, hide]) => hide.has(v.sheet.get(r, c)?.text ?? ''))) out.add(r)
  }
  return out
}

export async function filterDialog (v) {
  const s = v.sheet
  const c = v.sel.c2
  const colId = s.cols[c]
  const used = tableRange(s)
  if (!used) { toast($t('There’s no data to filter.')); return }
  const counts = new Map()
  for (let r = headerRows(s) || 1; r <= used.r1; r++) {
    const t = s.get(r, c)?.text ?? ''
    counts.set(t, (counts.get(t) || 0) + 1)
  }
  const values = [...counts].sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b, undefined, { numeric: true }))).slice(0, MAX_FILTER_VALUES)
  const hidden = v.filters.get(colId) || new Set()
  const boxes = values.map(([text, n]) => {
    const box = el('input', { type: 'checkbox', checked: !hidden.has(text) || null, 'data-value': text })
    return el('label', { class: 'check filter-value' }, box, el('span', {}, text === '' ? $t('(empty)') : text), el('span', { class: 'filter-count' }, String(n)))
  })
  const search = el('input', { type: 'search', placeholder: $t('Search values'), 'aria-label': $t('Search values'), autocomplete: 'off' })
  search.addEventListener('input', () => { const q = search.value.toLowerCase(); for (const b of boxes) b.hidden = !b.textContent.toLowerCase().includes(q) })
  const all = (on) => () => { for (const b of boxes) if (!b.hidden) b.querySelector('input').checked = on }
  const heading = headerRows(s) ? s.get(0, c)?.text : ''
  const res = await dialog({
    title: $t('Show rows where {hasHeading, select, true {“{heading}”} other {column {colName}}} is…', { heading, colName: !(heading) ? colName(c) : '', hasHeading: Boolean(heading) }),
    wide: true,
    fields: [
      el('p', { class: 'fineprint-plain' }, $t('Filters affect only your view. Other people still see every row.')),
      search,
      el('div', { class: 'filter-actions' },
        el('button', { type: 'button', class: 'btn btn-quiet', onclick: all(true) }, $t('Select all')),
        el('button', { type: 'button', class: 'btn btn-quiet', onclick: all(false) }, $t('Clear'))),
      el('div', { class: 'filter-list' }, ...boxes)
    ],
    confirm: $t('Filter'),
    extraActions: v.filters.has(colId) ? [{ label: $t('Remove this filter'), value: 'remove' }] : []
  })
  if (!res) return
  if (res.action === 'remove') v.filters.delete(colId)
  else if (res.action === 'confirm') {
    const hide = new Set(boxes.filter((b) => !b.querySelector('input').checked).map((b) => b.querySelector('input').dataset.value))
    if (hide.size) v.filters.set(colId, hide)
    else v.filters.delete(colId)
  }
  v.refresh()
}

// ---- conditional formatting ------------------------------------------------------------

export async function formatRulesDialog (v) {
  const sel = selRange(v.sel)
  const ruleList = () => {
    const rules = v.sheet.formats
    return rules.length
      ? el('ul', { class: 'rule-list' }, ...rules.map(({ id, rule, at }) => el('li', {},
        el('span', { class: 'rule-swatch', style: `--swatch:${rule.when === 'scale' ? `linear-gradient(90deg, ${rule.from}, ${rule.to})` : rule.style?.bg || 'transparent'}` }),
        el('span', { class: 'rule-text' }, `${a1(at.r0, at.c0)}:${a1(at.r1, at.c1)} · ${describeRule(rule)}`),
        v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: (e) => { deleteRule(v.ydoc, id); e.currentTarget.closest('li').remove() } }, $t('Remove')) : null)))
      : el('p', { class: 'fineprint-plain' }, $t('No rules on this sheet.'))
  }
  const when = selectField({ label: $t('Condition'), name: 'when', value: 'gt', options: Object.entries(CONDITIONS).map(([value, c]) => ({ value, label: c.label })) })
  const a = el('input', { name: 'a', autocomplete: 'off', 'aria-label': $t('Value') })
  const b = el('input', { name: 'b', autocomplete: 'off', 'aria-label': $t('Second value') })
  const and = el('span', { class: 'rule-and' }, $t('and'))
  const fill = selectField({ label: $t('Fill'), name: 'bg', value: FILL_COLORS[1][1], options: [{ value: '', label: $t('No fill') }, ...FILL_COLORS.map(([label, value]) => ({ value, label }))] })
  const ink = selectField({ label: $t('Text'), name: 'fg', value: '', options: [{ value: '', label: $t('Unchanged') }, ...TEXT_COLORS.map(([label, value]) => ({ value, label }))] })
  const bold = el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'bold' }), $t('Bold'))
  const styleRow = el('div', { class: 'ev-when' }, fill, ink)
  const scaleNote = el('p', { class: 'fineprint-plain' }, $t('Shades each number from light (lowest) to dark (highest).'))
  const values = el('div', { class: 'rule-values' }, a, and, b)
  const show = () => {
    const c = CONDITIONS[when.querySelector('select').value]
    values.hidden = !c.args
    b.hidden = and.hidden = c.args < 2
    styleRow.hidden = bold.hidden = when.querySelector('select').value === 'scale'
    scaleNote.hidden = !styleRow.hidden
  }
  when.querySelector('select').addEventListener('change', show)
  show()
  const res = await dialog({
    title: $t('Conditional formatting'),
    wide: true,
    fields: [
      ruleList(),
      v.writable ? el('h3', { class: 'dialog-sub' }, $t('New rule for {a1}:{a12}', { a1: a1(sel.r0, sel.c0), a12: a1(sel.r1, sel.c1) })) : null,
      ...(v.writable ? [when, values, styleRow, bold, scaleNote] : [])
    ],
    confirm: v.writable ? $t('Add rule') : $t('Done'),
    cancel: v.writable ? $t('Close') : null,
    validate: (d) => {
      if (!v.writable) return null
      const c = CONDITIONS[d.when]
      if (c.args >= 1 && !d.a.trim()) return $t('Enter a comparison value.')
      if (c.args === 2 && !d.b.trim()) return $t('Enter both values.')
      if (['gt', 'lt', 'between'].includes(d.when) && [d.a, c.args === 2 ? d.b : '0'].some((x) => !Number.isFinite(Number(x)))) return $t('Enter numbers for this comparison.')
      if (d.when !== 'scale' && !d.bg && !d.fg && !d.bold) return $t('Choose a format for matching cells.')
      return null
    }
  })
  if (res?.action !== 'confirm' || !v.writable) return
  const d = res.data
  const sheet = sheetList(v.ydoc).find((s) => s.id === v.sheetId)
  const rule = { sheet: v.sheetId, kind: 'format', range: storeRange(sheet, sel), when: d.when }
  if (d.when === 'scale') Object.assign(rule, { from: '#ffffff', to: '#7ea6e0' })
  else Object.assign(rule, { a: d.a.trim(), b: d.b.trim() || null, style: { bg: d.bg || undefined, fg: d.fg || undefined, b: d.bold || undefined } })
  addRule(v.ydoc, rule)
  toast($t('Rule added'))
}

// ---- dropdowns, checkboxes and number ranges ------------------------------------------

export async function checksDialog (v) {
  const sel = selRange(v.sel)
  const existing = v.sheet.checkAt(sel.r0, sel.c0)
  const kind = selectField({ label: $t('Allow'), name: 'check', value: existing?.rule.check || 'list', options: Object.entries(CHECKS).map(([value, label]) => ({ value, label })) })
  const options = el('textarea', { name: 'options', rows: '5', placeholder: $t('One option per line'), 'aria-label': $t('Options') }, (existing?.rule.options || []).join('\n'))
  const optionsField = el('label', { class: 'field' }, $t('Options'), options)
  const min = el('input', { name: 'min', inputmode: 'decimal', value: existing?.rule.min ?? '', 'aria-label': $t('Minimum') })
  const max = el('input', { name: 'max', inputmode: 'decimal', value: existing?.rule.max ?? '', 'aria-label': $t('Maximum') })
  const numbers = el('div', { class: 'rule-values' }, min, el('span', { class: 'rule-and' }, $t('to')), max)
  const show = () => {
    const k = kind.querySelector('select').value
    optionsField.hidden = k !== 'list'
    numbers.hidden = k !== 'number'
  }
  kind.querySelector('select').addEventListener('change', show)
  show()
  const res = await dialog({
    title: $t('Allowed values for {a1}:{a12}', { a1: a1(sel.r0, sel.c0), a12: a1(sel.r1, sel.c1) }),
    fields: [
      kind, optionsField, numbers,
      el('p', { class: 'fineprint-plain' }, $t('Values that don’t match are flagged for everyone. They aren’t blocked, because each copy of the file accepts edits independently.'))
    ],
    confirm: $t('Save'),
    extraActions: existing ? [{ label: $t('Remove'), value: 'remove', danger: true }] : [],
    validate: (d) => {
      if (d.check === 'list' && !d.options.split('\n').some((x) => x.trim())) return $t('Add at least one option.')
      if (d.check === 'number' && [d.min, d.max].some((x) => x.trim() && !Number.isFinite(Number(x)))) return $t('Enter numbers for the range.')
      if (d.check === 'number' && !d.min.trim() && !d.max.trim()) return $t('Enter a minimum or maximum.')
      return null
    }
  })
  if (!res) return
  const sheet = sheetList(v.ydoc).find((s) => s.id === v.sheetId)
  v.ydoc.transact(() => {
    // A new rule replaces older ones that sit wholly inside it.
    for (const x of v.sheet.checks) if (x.at.r0 >= sel.r0 && x.at.r1 <= sel.r1 && x.at.c0 >= sel.c0 && x.at.c1 <= sel.c1) deleteRule(v.ydoc, x.id)
    if (res.action === 'remove') { if (existing) deleteRule(v.ydoc, existing.id); return }
    const d = res.data
    const rule = { sheet: v.sheetId, kind: 'check', range: storeRange(sheet, sel), check: d.check }
    if (d.check === 'list') rule.options = d.options.split('\n')
    if (d.check === 'number') Object.assign(rule, { min: d.min.trim() || null, max: d.max.trim() || null })
    addRule(v.ydoc, rule)
  })
}

// The menu under a dropdown cell.
export function pickMenu (v, anchor, r, c, rule, apply) {
  openMenu(anchor, [
    ...(rule.options || []).map((o) => ({ label: o, checked: v.sheet.get(r, c)?.text === o, onSelect: () => apply(o) })),
    { sep: true },
    { label: $t('Clear'), onSelect: () => apply('') }
  ], { label: $t('Options') })
}

// ---- summaries -----------------------------------------------------------------------

// sheetId: a summary to ask another way, rather than a new one.
export async function summaryDialog (v, onMade, sheetId = null) {
  const old = sheetId && readSummary(v.ydoc, sheetId)
  const at = sheetId ? old?.at : workingRange(v, { withHeader: true })
  if (sheetId && !at) { toast($t('The source cells no longer exist.')); return }
  if (!at || at.r1 <= at.r0) { toast($t('Select a table with a header row to summarize.')); return }
  const sheet = old?.src || readSheet(v.ydoc, v.sheetId)
  const header = old ? old.def.header : headerRows(sheet) > 0 || !at.whole
  const name = (c) => (header && sheet.get(at.r0, c)?.text) || $t('Column {colName}', { colName: colName(c) })
  // What's in each column, from its first rows.
  const cols = []
  for (let c = at.c0; c <= at.c1; c++) {
    let numbers = false
    let dates = false
    for (let r = at.r0 + 1; r <= Math.min(at.r1, at.r0 + 40); r++) {
      const cell = sheet.get(r, c)
      if (typeof cell?.value === 'number') { if (isDateStyle(cell.style)) dates = true; else numbers = true } else if (/^\d{4}-\d{2}-\d{2}$/.test(cell?.text || '')) dates = true
    }
    cols.push({ c, numbers, dates })
  }
  // (Dates can be gathered by the month or the year.)
  const parts = cols.flatMap(({ c, dates }) => (dates
    ? [[`${c}|month`, $t('{name} (by month)', { name: name(c) })], [`${c}|year`, $t('{name} (by year)', { name: name(c) })], [`${c}|`, $t('{name} (by day)', { name: name(c) })]]
    : [[`${c}|`, name(c)]])).map(([value, label]) => ({ value, label }))
  const none = { value: '', label: '—' }
  const key = (x) => (x ? `${x.col}|${x.by || ''}` : '')
  const was = old?.def || { rows: [{ col: cols[0].c, by: cols[0].dates ? 'month' : null }], across: null, only: null, values: [{ col: (cols.find((x) => x.numbers) || cols.at(-1)).c, fn: cols.some((x) => x.numbers) ? 'sum' : 'count' }] }
  const pick = (label, field, value, options) => el('select', { name: field, 'aria-label': label }, ...options.map((o) => el('option', { value: o.value, selected: o.value === value || null }, o.label)))
  const fns = Object.entries(SUMMARY_FUNCTIONS).map(([value, label]) => ({ value, label }))
  const each = (n, make) => Array.from({ length: n }, (_, i) => make(i))
  const said = el('select', { name: 'onlyText', 'aria-label': $t('Value') })
  const only = pick($t('Filter rows'), 'only', was.only ? String(was.only.col) : '', [{ value: '', label: $t('All rows') }, ...cols.map(({ c }) => ({ value: String(c), label: $t('Only where {name} is', { name: name(c) }) }))])
  const fill = () => {
    said.hidden = only.value === ''
    if (said.hidden) { said.replaceChildren(); return }
    const found = new Set()
    for (let r = at.r0 + (header ? 1 : 0); r <= at.r1 && found.size < MAX_FILTER_VALUES; r++) { const t = sheet.get(r, Number(only.value))?.text; if (t) found.add(t) }
    said.replaceChildren(...[...found].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((t) => el('option', { value: t, selected: t === was.only?.text || null }, t)))
  }
  only.addEventListener('change', fill)
  fill()
  const res = await dialog({
    title: $t('{hasOld, select, true {Summary to update} other {Summarize}} {a1}:{a12}', { hasOld: Boolean(old), a1: a1(at.r0, at.c0), a12: a1(at.r1, at.c1) }),
    fields: [
      el('fieldset', { class: 'pivot-part' }, el('legend', {}, $t('Group by')), ...each(MOST_ROWS, (i) => pick(i ? $t('Then by, row {i}', { i: i + 1 }) : $t('Group by'), `row${i}`, key(was.rows[i]), i ? [none, ...parts] : parts))),
      el('fieldset', { class: 'pivot-part' }, el('legend', {}, $t('Columns')), pick($t('Columns'), 'across', key(was.across), [none, ...parts])),
      el('fieldset', { class: 'pivot-part pivot-values' }, el('legend', {}, $t('Calculate')), ...each(MOST_VALUES - 1, (i) => el('div', {}, pick($t('Value for {i}', { i: i + 1 }), `fn${i}`, was.values[i]?.fn || '', i ? [none, ...fns] : fns), pick($t('Of {i}', { i: i + 1 }), `of${i}`, String((was.values[i] || was.values[0]).col), cols.map(({ c }) => ({ value: String(c), label: name(c) })))))),
      el('fieldset', { class: 'pivot-part' }, el('legend', {}, $t('From')), only, said),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'header', checked: header || null }), $t('First row contains headers')),
      el('p', { class: 'fineprint-plain' }, old ? $t('The contents of this sheet are replaced.') : $t('The summary is created on a new sheet, using formulas that update with the data. Choose Update groups there when new groups appear.'))
    ],
    confirm: old ? $t('Change') : $t('Summarize')
  })
  if (res?.action !== 'confirm') return
  const d = res.data
  const part = (x) => { if (!x) return null; const [c, by] = x.split('|'); return { col: Number(c), by: by || null } }
  const rows = each(MOST_ROWS, (i) => part(d[`row${i}`])).filter(Boolean)
  const def = {
    header: d.header,
    rows: rows.filter((x, i) => rows.findIndex((y) => key(y) === key(x)) === i),
    across: part(d.across),
    values: each(MOST_VALUES - 1, (i) => d[`fn${i}`] && { col: Number(d[`of${i}`]), fn: d[`fn${i}`] }).filter(Boolean),
    only: d.only === '' ? null : { col: Number(d.only), text: d.onlyText || '' }
  }
  if (old) { changeSummary(v.ydoc, sheetId, def); return }
  const id = summarize(v.ydoc, v.sheetId, at, def)
  if (id) onMade(id)
}

// ---- goal seek -----------------------------------------------------------------------

export async function goalDialog (v) {
  const { r2: r, c2: c } = v.sel
  const here = v.sheet.get(r, c)
  const field = (label, name, value) => el('label', { class: 'field' }, label, el('input', { name, value, autocomplete: 'off', spellcheck: 'false' }))
  const cell = (text) => { const p = parseA1(text.trim()); return p && p.r < v.sheet.rows.length && p.c < v.sheet.cols.length ? { sheet: v.sheetId, ...p } : null }
  let found = null
  const res = await dialog({
    title: $t('Goal seek'),
    body: $t('Finds the input value a formula needs to reach a target.'),
    fields: [
      field($t('Formula cell'), 'goal', here?.input?.startsWith?.('=') ? a1(r, c) : ''),
      field($t('Target value'), 'target', ''),
      field($t('Input cell'), 'change', '')
    ],
    confirm: $t('Find'),
    validate: (d) => {
      const [goal, change] = [cell(d.goal), cell(d.change)]
      if (!goal || !change) return $t('Enter both cells, such as B4.')
      if (!v.sheet.get(goal.r, goal.c)?.input?.startsWith?.('=')) return $t('{goal} doesn’t contain a formula.', { goal: d.goal.toUpperCase() })
      if (v.sheet.get(change.r, change.c)?.input?.startsWith?.('=')) return $t('{change} contains a formula. Choose a cell with a number.', { change: d.change.toUpperCase() })
      const target = literal(d.target)
      if (typeof target !== 'number') return $t('Enter a number as the target.')
      try { found = { change, ...seek(v.ydoc, goal, change, target) }; return null } catch (err) { return err.message }
    }
  })
  if (res?.action !== 'confirm') return
  setCell(v.ydoc, v.sheetId, found.change.r, found.change.c, String(found.value))
  toast($t('{a1} was set to {formatGeneral}. Choose Undo to restore it.', { a1: a1(found.change.r, found.change.c), formatGeneral: formatGeneral(found.value) }))
}

export const filterNote = (v, hidden) => {
  if (!v.filters?.size) return null
  const used = tableRange(v.sheet)
  const total = used ? used.r1 + 1 - (headerRows(v.sheet) || 1) : 0
  return $t('Filtered (only for you): {total, plural, one {# row} other {# rows}} of {total2} rows shown', { total: total - hidden.size, total2: total })
}
