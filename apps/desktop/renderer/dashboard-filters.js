// Filters on a dashboard: each person's own, for as long as it's open. One
// counts in every tile whose rows have a column of its name.

import { STEPS } from '@commonplace/dashboard/query'
import { el } from './ui.js'
import { pickList } from './pick-list.js'

export const sameName = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase()

const LATELY = [['', 'All time'], ['last:7', 'The last 7 days'], ['last:30', 'The last 30 days'], ['last:90', 'The last 90 days'], ['last:365', 'The last year'], ['this:month', 'This month'], ['this:quarter', 'This quarter'], ['this:year', 'This year'], ['between', 'From… to…']]

export function filterWords (f) {
  if (f.says) return f.says
  if (f.op === 'in') return f.value.map((x) => x || 'none').join(', ')
  if (f.op === 'between') return `${f.value[0] || '…'} to ${f.value[1] || '…'}`
  return f.op === 'this' ? `this ${STEPS[f.value].toLowerCase()}` : `the last ${f.value} days`
}

// The columns there are to filter by, over every tile: Map(name -> { name, kind }).
export function filterable (v) {
  const out = new Map()
  for (const cols of v.cols?.values() || []) for (const c of cols) if (c.kind !== 'number' && !out.has(c.name.toLowerCase())) out.set(c.name.toLowerCase(), c)
  return out
}

// Everything a column says, in the files the tiles read, the commonest first.
async function choices (v, name) {
  const count = new Map() // in small letters -> { name, n }
  const seen = new Set()
  for (const [, known] of v.sources.files) {
    for (const part of known.parts.values()) {
      const rows = await Promise.resolve(part).catch(() => null)
      const i = rows?.cols.findIndex((c) => sameName(c.name, name)) ?? -1
      if (i < 0 || seen.has(rows)) continue
      seen.add(rows)
      for (const r of rows.rows) for (const x of Array.isArray(r[i]) ? r[i] : [r[i]]) { const s = x == null ? '' : String(x); const k = s.toLowerCase(); const c = count.get(k); if (c) c.n++; else count.set(k, { name: s, n: 1 }) }
    }
  }
  return [...count.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))
}

// A filter tile.
export function drawFilter (v, t) {
  if (!t.column) return el('p', { class: 'dt-none' }, v.writable ? 'Choose a column' : '')
  const name = t.column.toLowerCase()
  const f = v.chosen.get(name)
  const set = (next) => { if (next) v.chosen.set(name, { name: t.column, ...next }); else v.chosen.delete(name); v.soon() }
  if (filterable(v).get(name)?.kind === 'date') {
    const now = !f ? '' : f.op === 'between' ? 'between' : `${f.op}:${f.value}`
    const between = f?.op === 'between' ? f.value : null
    const day = (i, label) => el('input', { type: 'date', value: between[i] || '', 'aria-label': label, onchange: (e) => set({ op: 'between', value: between.map((x, k) => (k === i ? e.target.value : x)) }) })
    return el('div', { class: 'dt-filter' },
      el('select', { 'aria-label': t.column, onchange: (e) => { const [op, value] = e.target.value.split(':'); set(!op ? null : op === 'between' ? { op, value: ['', ''] } : { op, value: op === 'last' ? Number(value) : value }) } }, ...LATELY.map(([value, label]) => el('option', { value, selected: value === now ? '' : null }, label))),
      between ? el('div', { class: 'dt-days' }, day(0, 'From'), day(1, 'To')) : null)
  }
  const button = el('button', {
    type: 'button',
    class: 'dt-choose',
    'aria-haspopup': 'listbox',
    onclick: async () => {
      const all = await choices(v, t.column)
      const some = new Set(f?.op === 'in' ? f.value.map((x) => x.toLowerCase()) : [])
      pickList(button, {
        items: all.map((c) => ({ id: c.name, name: c.name || `No ${t.column.toLowerCase()}`, note: c.n.toLocaleString() })),
        chosen: all.filter((c) => some.has(c.name.toLowerCase())).map((c) => c.name),
        many: true,
        onPick (id, on) {
          const k = id.toLowerCase()
          if (on) some.add(k); else some.delete(k)
          set(some.size ? { op: 'in', value: all.filter((c) => some.has(c.name.toLowerCase())).map((c) => c.name) } : null)
        }
      })
    }
  }, f ? filterWords(f) : 'All')
  return el('div', { class: 'dt-filter' }, button)
}
