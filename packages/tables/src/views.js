// Which records a view shows, in what order and in what groups.

import { $t, locale, within } from '@commonplace/words'
import { text, isEmpty, numberOf, total } from './values.js'

const WORDS = [['has', 'contains'], ['hasnt', $t('doesn’t contain')], ['is', 'is'], ['isnt', 'isn’t'], ['empty', $t('is empty')], ['full', $t('isn’t empty')]]
const NUMBERS = [['is', '='], ['isnt', '≠'], ['more', '>'], ['less', '<'], ['atleast', '≥'], ['atmost', '≤'], ['empty', $t('is empty')], ['full', $t('isn’t empty')]]
const DAYS = [['is', 'is'], ['before', $t('is before')], ['after', $t('is after')], ['within', $t('is in the next (days)')], ['past', $t('was in the last (days)')], ['empty', $t('is empty')], ['full', $t('isn’t empty')]]
const ONE = [['is', 'is'], ['isnt', 'isn’t'], ['empty', $t('is empty')], ['full', $t('isn’t empty')]]
const MANY = [['has', 'has'], ['hasnt', $t('doesn’t contain')], ['empty', $t('is empty')], ['full', $t('isn’t empty')]]
export function opsFor (f) {
  if (['number', 'rating'].includes(f.type) || (f.type === 'rollup' && f.how !== 'list')) return NUMBERS
  if (['date', 'created', 'edited'].includes(f.type)) return DAYS
  if (f.type === 'check') return [['is', $t('is checked')], ['isnt', $t('isn’t checked')]]
  if (f.type === 'choice') return ONE
  if (['choices', 'person', 'by', 'file', 'link', 'back', 'lookup'].includes(f.type)) return MANY
  return f.type === 'formula' ? [...WORDS, ...NUMBERS.slice(2, 6)] : WORDS
}
export const needsValue = (f, op) => !['empty', 'full'].includes(op) && f.type !== 'check'

const day = (offset = 0) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

// Whether a value passes { op, value }. An unfinished one lets all through.
export function passes (f, v, { op, value: want }) {
  if (op === 'empty') return isEmpty(v)
  if (op === 'full') return !isEmpty(v)
  if (f.type === 'check') return op === 'is' ? Boolean(v) : !v
  if (want == null || want === '') return true
  if (f.type === 'choice') return (v?.id === want) === (op === 'is')
  if (Array.isArray(v)) {
    const w = String(want).toLowerCase()
    const got = v.some((x) => (x.id === want) || (x.field ? text(x.field, x.value) : x.name || '').toLowerCase().includes(w))
    return got === (op === 'has' || op === 'is')
  }
  if (['date', 'created', 'edited'].includes(f.type)) {
    const d = String(v || '').slice(0, 10)
    if (!d) return false
    const w = /^today$/i.test(want) ? day() : want
    if (op === 'is') return d === w
    if (op === 'before') return d < w
    if (op === 'after') return d > w
    if (op === 'within') return d >= day() && d <= day(Number(want) || 0)
    return d <= day() && d >= day(-(Number(want) || 0))
  }
  if (['more', 'less', 'atleast', 'atmost'].includes(op) || typeof v === 'number') {
    const [a, b] = [numberOf(v), Number(want)]
    if (op === 'isnt') return a !== b
    if (a == null || !Number.isFinite(b)) return false
    return op === 'is' ? a === b : op === 'more' ? a > b : op === 'less' ? a < b : op === 'atleast' ? a >= b : op === 'atmost' ? a <= b : String(a).includes(String(want)) === (op === 'has')
  }
  const [a, b] = [text(f, v).toLowerCase(), String(want).toLowerCase()]
  return op === 'is' ? a === b : op === 'isnt' ? a !== b : op === 'hasnt' ? !a.includes(b) : a.includes(b)
}

// Empty ones last, whichever way it's sorted.
export function compare (f, a, b, down = false) {
  const [x, y] = [isEmpty(a), isEmpty(b)]
  if (x || y) return x === y ? 0 : x ? 1 : -1
  let n
  if (f.type === 'choice') n = f.options.findIndex((o) => o.id === a.id) - f.options.findIndex((o) => o.id === b.id)
  else if (typeof a === 'number' && typeof b === 'number') n = a - b
  else n = text(f, a, { plain: true }).localeCompare(text(f, b, { plain: true }), undefined, { numeric: true, sensitivity: 'base' })
  return down ? -n : n
}

// The records of a view: { fields (shown, in order), rows, groups }.
// groups: [{ key, name, option, rows }] when it's grouped, or null.
export function look (r, tableId, view, { query = '' } = {}) {
  const t = r.table(tableId)
  const hidden = new Set(view.hidden || [])
  const fields = t.fields.filter((f, i) => i === 0 || !hidden.has(f.id))
  const filters = (view.filters?.list || []).map((x) => ({ ...x, f: r.field(tableId, x.field) })).filter((x) => x.f)
  const test = (rec, x) => passes(x.f, r.value(tableId, rec, x.f), x)
  const q = query.trim().toLowerCase()
  let rows = r.records(tableId).filter((rec) => (!filters.length || (view.filters.any ? filters.some((x) => test(rec, x)) : filters.every((x) => test(rec, x)))) &&
    (!q || t.fields.some((f) => text(f, r.value(tableId, rec, f)).toLowerCase().includes(q))))
  const sorts = (view.sorts || []).map((s) => ({ ...s, f: r.field(tableId, s.field) })).filter((s) => s.f)
  if (sorts.length) rows = [...rows].sort((a, b) => { for (const s of sorts) { const n = compare(s.f, r.value(tableId, a, s.f), r.value(tableId, b, s.f), s.down); if (n) return n } return 0 })
  const by = view.group && r.field(tableId, view.group)
  return { fields, rows, by: by || null, groups: by ? groupsOf(r, tableId, rows, by, view.type === 'board') : null }
}

// By a list's options in their order (all of them, on a board), or by each
// different value; a record with several is under each.
function groupsOf (r, tableId, rows, f, all) {
  const out = new Map()
  if (['choice', 'choices'].includes(f.type)) for (const o of f.options || []) out.set(o.id, { key: o.id, name: o.name, option: o, rows: [] })
  const none = { key: '', name: f.type === 'check' ? $t('Unchecked') : $t('No {name}', { name: within(f.name) }), rows: [] }
  for (const rec of rows) {
    const v = r.value(tableId, rec, f)
    const keys = isEmpty(v) ? [] : Array.isArray(v) ? v.map((x) => [x.id || x.name || text(x.field, x.value), x.name || text(x.field, x.value)]) : v.id ? [[v.id, v.name]] : f.type === 'check' ? [['true', $t('Checked')]] : f.type === 'place' ? [[text(f, v), text(f, v)]] : [[String(v), text(f, v)]]
    if (!keys.length) none.rows.push(rec)
    for (const [key, name] of keys) { if (!out.has(key)) out.set(key, { key, name, rows: [], value: v }); out.get(key).rows.push(rec) }
  }
  let list = [...out.values()]
  if (!['choice', 'choices'].includes(f.type)) list.sort((a, b) => String(a.key).localeCompare(String(b.key), undefined, { numeric: true }))
  if (!all) list = list.filter((g) => g.rows.length)
  return none.rows.length || all ? [...list, none] : list
}

// What a column adds up to at the foot of a grid.
export const TOTALS = { count: $t('Count'), filled: $t('Filled'), empty: $t('Empty'), sum: $t('Sum'), average: $t('Average'), min: $t('Lowest'), max: $t('Highest'), checked: $t('Checked') }
export const totalsFor = (f) => (f.type === 'check' ? ['checked', 'empty'] : ['number', 'rating', 'formula', 'rollup'].includes(f.type) ? ['sum', 'average', 'min', 'max', 'filled', 'empty'] : ['date', 'created', 'edited'].includes(f.type) ? ['min', 'max', 'filled', 'empty'] : ['count', 'filled', 'empty'])
export function totalOf (r, tableId, rows, f, how) {
  const all = rows.map((rec) => r.value(tableId, rec, f))
  if (how === 'count') return rows.length.toLocaleString(locale())
  if (how === 'filled' || how === 'checked') return all.filter((v) => !isEmpty(v)).length.toLocaleString(locale())
  if (how === 'empty') return all.filter(isEmpty).length.toLocaleString(locale())
  const days = all.filter((v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)).sort()
  if (days.length && ['min', 'max'].includes(how)) return text({ type: 'date' }, how === 'min' ? days[0] : days.at(-1))
  const n = total(all.map(numberOf).filter((x) => x != null), how)
  return n == null ? '' : text(f, n)
}
