// The Data menu of a spreadsheet: taking out rows that repeat, splitting
// text, names for places and goal seek; and the totals of what's selected.

import { $t, locale } from '@commonplace/words'
import { separatorIn } from '@commonplace/sheets/ranges'
import { removeRepeats, splitColumn } from '@commonplace/sheets/hands'
import { lockCells, lockOn, locksOn, openCells, unlock } from '@commonplace/sheets/locks'
import { deleteName, namesOf, problemWith, setName } from '@commonplace/sheets/names'
import { a1, colName, formatGeneral } from '@commonplace/sheets/formula'
import { formatValue } from '@commonplace/sheets/model'
import { goalDialog, headerRows, selRange, usedRange, workingRange } from './sheet-tools.js'
import { state } from './state.js'
import { confirmAction, dialog, el, openMenu, selectField, toast } from './ui.js'

const says = ({ r0, c0, r1, c1 }) => (r0 === r1 && c0 === c1 ? a1(r0, c0) : `${a1(r0, c0)}:${a1(r1, c1)}`)

// rules: what else is about the values in the cells (sheet-view.js).
export function dataMenu (v, anchor, go, rules = []) {
  openMenu(anchor, [
    ...rules,
    { sep: true },
    { label: $t('Remove duplicate rows…'), onSelect: () => repeatsDialog(v) },
    { label: $t('Split text into columns…'), onSelect: () => splitDialog(v) },
    { label: $t('Locked cells…'), hint: $t('Keep formulas and headings from being changed by mistake'), onSelect: () => locksDialog(v) },
    { label: $t('Named ranges…'), hint: $t('Use a name such as Costs instead of B2:B40'), onSelect: () => namesDialog(v, go) },
    { sep: true },
    { label: $t('Goal seek…'), hint: $t('Find the input a formula needs to reach a target'), onSelect: () => goalDialog(v) }
  ], { label: $t('Data') })
}

// ---- locked cells -------------------------------------------------------------------

async function locksDialog (v) {
  const sheet = v.sheet
  const sel = selRange(v.sel)
  const mine = Boolean(v.o.local) || state.files.find((f) => f.docId === v.o.docId)?.role === 'owner'
  const locks = locksOn(v.ydoc, sheet)
  const under = lockOn(locks, sel)
  const whole = (x) => !x.rule.range.rows && !x.rule.range.cols
  const row = (x) => el('li', {}, el('span', { class: 'rule-text' }, whole(x) ? (x.open.length ? $t('The whole sheet, except {ranges}', { ranges: x.open.slice(0, 4).map(says).join(', ') + (x.open.length > 4 ? '…' : '') }) : $t('The whole sheet')) : says(x.at)),
    !v.writable ? null : x.rule.owners && !mine ? el('span', { class: 'person-note' }, $t('Only the owner can unlock')) : el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: (e) => { unlock(v.ydoc, x.id); e.currentTarget.closest('li').remove() } }, $t('Unlock')))
  const what = [['cells', $t('Lock {range}', { range: says(sel) })], ['rest', $t('Lock the whole sheet except {range}', { range: says(sel) })], ['all', $t('Lock the whole sheet')]]
  if (under && whole(under) && (mine || !under.rule.owners)) what.unshift(['open', $t('Leave {range} unlocked', { range: says(sel) })])
  const res = await dialog({
    title: $t('Locked cells'),
    body: $t('Locked cells can’t be changed until someone unlocks them. This prevents mistakes. To control who can edit at all, share the file as view only.'),
    fields: [
      locks.length ? el('ul', { class: 'rule-list' }, ...locks.map(row)) : null,
      v.writable ? el('fieldset', { class: 'choices' }, el('legend', {}, $t('New lock')), ...what.map(([value, label], i) => el('label', { class: 'check' }, el('input', { type: 'radio', name: 'what', value, checked: !i || null }), label))) : null,
      v.writable && mine ? el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'owners' }), $t('Only the file’s owner can unlock')) : null
    ].filter(Boolean),
    confirm: v.writable ? $t('Lock') : null,
    cancel: $t('Close')
  })
  if (res?.action !== 'confirm') return
  const { what: how, owners } = res.data
  if (how === 'open') { openCells(v.ydoc, sheet, under.id, sel); toast($t('{range} can be changed again.', { range: says(sel) })); return }
  lockCells(v.ydoc, sheet, how === 'all' ? null : sel, { whole: how !== 'cells', owners: Boolean(owners) })
  toast(how === 'cells' ? $t('{range} is locked.', { range: says(sel) }) : $t('The sheet is locked.'))
}

async function repeatsDialog (v) {
  const at = workingRange(v, { withHeader: true })
  if (!at || at.r1 <= at.r0) { toast($t('Select the rows to check first.')); return }
  const headed = headerRows(v.sheet) > 0 && at.r0 === 0
  const cols = Array.from({ length: at.c1 - at.c0 + 1 }, (_, i) => at.c0 + i)
  const boxes = cols.map((c) => el('label', { class: 'check' }, el('input', { type: 'checkbox', name: `c${c}`, checked: true }), (headed && v.sheet.get(at.r0, c)?.text) || $t('Column {colName}', { colName: colName(c) })))
  const res = await dialog({
    title: $t('Remove duplicate rows in {range}', { range: says(at) }),
    body: $t('A row is removed if an earlier row has the same values in the selected columns. Capitalization is ignored.'),
    fields: [
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'headed', checked: headed || null }), $t('First row contains headers')),
      el('fieldset', { class: 'pivot-part' }, el('legend', {}, $t('Columns to compare')), el('div', { class: 'column-checks' }, ...boxes))
    ],
    confirm: $t('Remove duplicates'),
    validate: (d) => (cols.some((c) => d[`c${c}`]) ? null : $t('Select at least one column.'))
  })
  if (res?.action !== 'confirm') return
  const n = removeRepeats(v.ydoc, v.sheetId, at, { headed: res.data.headed, cols: cols.filter((c) => res.data[`c${c}`]) })
  toast(n === null ? $t('This range contains merged cells. Unmerge them first.') : n ? $t('{n, plural, one {# duplicate row} other {# duplicate rows}} removed', { n }) : $t('No duplicate rows found.'))
}

async function splitDialog (v) {
  const sel = selRange(v.sel)
  const end = usedRange(v.sheet)?.r1 ?? 0
  const at = { r0: sel.r0 === sel.r1 ? headerRows(v.sheet) : sel.r0, r1: Math.min(end, sel.r0 === sel.r1 ? end : sel.r1), c0: sel.c0 }
  const texts = []
  for (let r = at.r0; r <= at.r1 && texts.length < 200; r++) { const t = v.sheet.get(r, at.c0)?.text; if (t) texts.push(t) }
  if (!texts.length) { toast($t('Select a column that contains text.')); return }
  const names = [[',', $t('Comma')], [';', $t('Semicolon')], [' ', $t('character|Space')], ['\t', $t('Tab')], ['|', $t('Vertical bar')], ['-', $t('Hyphen')], ['/', $t('Slash')], ['own', $t('Other…')]]
  const by = selectField({ label: $t('Separator'), name: 'by', value: separatorIn(texts), options: names.map(([value, label]) => ({ value, label })) })
  const own = el('input', { name: 'own', maxlength: '20', autocomplete: 'off', 'aria-label': $t('Other separator') })
  const said = el('p', { class: 'fineprint-plain', 'aria-live': 'polite' })
  const pick = by.querySelector('select')
  const separator = () => (pick.value === 'own' ? own.value : pick.value)
  const show = () => {
    own.hidden = pick.value !== 'own'
    const { cols } = splitColumn(v.ydoc, v.sheetId, at, separator(), { only: true })
    said.textContent = cols > 1 ? $t('Fills {cols, plural, one {# column} other {# columns}}: {names}.', { cols, names: `${colName(at.c0)}–${colName(at.c0 + cols - 1)}` }) : $t('The text doesn’t contain this separator.')
  }
  pick.addEventListener('change', show)
  own.addEventListener('input', show)
  show()
  const res = await dialog({
    title: $t('Split column {colName} into columns', { colName: colName(at.c0) }),
    fields: [by, own, said],
    confirm: $t('Split'),
    validate: () => (splitColumn(v.ydoc, v.sheetId, at, separator(), { only: true }).cols > 1 ? null : $t('The text doesn’t contain this separator.'))
  })
  if (res?.action !== 'confirm') return
  const { over } = splitColumn(v.ydoc, v.sheetId, at, separator(), { only: true })
  if (over && !(await confirmAction({ title: $t('Replace existing values?'), body: $t('{over, plural, one {# cell} other {# cells}} to the right already contain values, which will be replaced.', { over }), confirm: $t('Replace') }))) return
  splitColumn(v.ydoc, v.sheetId, at, separator())
}

// go(sheetId, rect): selects a place.
async function namesDialog (v, go) {
  const sel = selRange(v.sel)
  let to = null
  const list = el('ul', { class: 'rule-list' })
  const draw = () => {
    const all = namesOf(v.ydoc)
    list.replaceChildren(...(all.length
      ? all.map((n) => el('li', {}, el('span', { class: 'rule-text' }, el('strong', {}, n.name), ` ${n.says}`),
        n.sheetId ? el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: (e) => { to = n; e.currentTarget.closest('dialog').close() } }, $t('Go to')) : null,
        v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-small', 'aria-label': $t('Delete {name}', { name: n.name }), onclick: () => { deleteName(v.ydoc, n.name); draw() } }, $t('Delete')) : null))
      : [el('li', { class: 'fineprint-plain' }, $t('No named ranges yet.'))]))
  }
  draw()
  const res = await dialog({
    title: $t('Named ranges'),
    wide: true,
    fields: [list, v.writable ? el('label', { class: 'field' }, $t('Name for {range}', { range: says(sel) }), el('input', { name: 'name', maxlength: '100', autocomplete: 'off', spellcheck: 'false' })) : null],
    confirm: v.writable ? $t('Add name') : $t('Done'),
    cancel: v.writable ? $t('Close') : null,
    validate: (d) => (v.writable ? problemWith(d.name) : null)
  })
  if (to) go(to.sheetId, to)
  else if (res?.action === 'confirm' && v.writable && setName(v.ydoc, res.data.name, v.sheetId, sel)) toast($t('{range} is now named {name}.', { range: says(sel), name: res.data.name.trim().toUpperCase() }))
}

// The sum, average and count of the selected numbers, beside the sheet tabs.
export function showStats (v) {
  const { r0, c0, r1, c1 } = selRange(v.sel)
  v.stats.replaceChildren()
  if ((r0 === r1 && c0 === c1) || v.sheet.rows.length < 1) return
  let [n, sum, filled, min, max] = [0, 0, 0, Infinity, -Infinity]
  let style = null
  const add = (cell) => {
    if (cell?.value == null || cell.value === '') return
    filled++
    if (typeof cell.value !== 'number') return
    n++; sum += cell.value; min = Math.min(min, cell.value); max = Math.max(max, cell.value); style ??= cell.style
  }
  // (Whole rows and columns are mostly empty: only what's filled is read.)
  if ((r1 - r0 + 1) * (c1 - c0 + 1) > 20000) { for (const [r, c] of v.sheet.filled()) if (r >= r0 && r <= r1 && c >= c0 && c <= c1 && !v.hidden.has(r)) add(v.sheet.get(r, c)) } else for (let r = r0; r <= r1; r++) if (!v.hidden.has(r)) for (let c = c0; c <= c1; c++) add(v.sheet.get(r, c))
  if (filled < 2) return
  const show = (x) => (['currency', 'percent'].includes(style?.nf) ? formatValue(x, style) : Number(formatGeneral(x)).toLocaleString(locale(), { maximumFractionDigits: 4 }))
  const part = (label, value) => el('span', {}, `${label} `, el('b', {}, value))
  v.stats.append(...(n > 1 ? [part($t('Sum'), show(sum)), part($t('Average'), show(sum / n)), part($t('Minimum'), show(min)), part($t('Maximum'), show(max))] : []), part($t('Count'), filled.toLocaleString(locale())))
}
