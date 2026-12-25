// What a view of a table shows: its filters, order, groups and columns, from
// the toolbar. Everyone sees a view the same way; someone who can only look
// changes just what they see.

import { $t, within } from '@commonplace/words'
import { VIEW_TYPES, addView, deleteView, readViews } from '@commonplace/tables/model'
import { opsFor, needsValue } from '@commonplace/tables/views'
import { el, svg, openMenu, promptText, toast, cleanError } from './ui.js'
import { icons } from './icons.js'

const pickOf = (label, options, value, onchange) => el('select', { class: 'tl-select', 'aria-label': label, onchange: (e) => onchange(e.target.value) }, ...options.map(([id, name]) => el('option', { value: id, selected: String(id) === String(value ?? '') || null }, name)))
// A box in a menu that keeps its keys to itself (but not Escape).
const held = (...rows) => el('div', { class: 'tl-box', onkeydown: (e) => { if (e.key !== 'Escape') e.stopPropagation() } }, ...rows)
const cross = (label, onclick) => el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': label, title: label, onclick }, svg(icons.trash))

export function filterMenu (v, anchor, start = null) {
  const box = held()
  const fields = v.table.fields
  let list = (v.view.filters?.list || []).map((x) => ({ ...x }))
  let any = v.view.filters?.any || false
  const fresh = (f = fields[0]) => ({ field: f.id, op: opsFor(f)[0][0], value: '' })
  if (start) list.push(fresh(start))
  const save = () => v.patchView({ filters: list.length ? { any, list } : null })
  const value = (x, f) => {
    const set = (to) => { x.value = to; save() }
    if (!needsValue(f, x.op)) return el('span', {})
    if (['choice', 'choices'].includes(f.type)) return pickOf($t('Value'), [['', '…'], ...(f.options || []).map((o) => [o.id, o.name])], x.value, set)
    if (f.type === 'person') return pickOf($t('Value'), [['', '…'], ...v.people().map((p) => [p.id, p.name])], x.value, set)
    const day = ['date', 'created', 'edited'].includes(f.type) && !['within', 'past'].includes(x.op)
    let wait = 0
    return el('input', { type: day ? 'date' : 'text', class: 'tl-input', 'aria-label': $t('Value'), value: x.value || '', oninput: (e) => { clearTimeout(wait); const to = e.target.value; wait = setTimeout(() => set(to), 200) } })
  }
  const draw = () => box.replaceChildren(...list.map((x, i) => {
    const f = fields.find((y) => y.id === x.field) || fields[0]
    return el('div', { class: 'tl-row' },
      i === 0 ? el('span', { class: 'tl-word' }, $t('Where')) : i === 1 ? pickOf($t('Match'), [['all', 'and'], ['any', 'or']], any ? 'any' : 'all', (to) => { any = to === 'any'; save(); draw() }) : el('span', { class: 'tl-word' }, any ? $t('or') : $t('and')),
      pickOf($t('Column'), fields.map((y) => [y.id, y.name]), f.id, (id) => { list[i] = fresh(fields.find((y) => y.id === id)); save(); draw() }),
      pickOf($t('Test'), opsFor(f), x.op, (op) => { x.op = op; save(); draw() }),
      value(x, f),
      cross($t('Remove this filter'), () => { list = list.filter((y) => y !== x); save(); draw() }))
  }), list.length ? '' : el('p', { class: 'tl-none' }, $t('No filters. Add one to show only some records.')),
  el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => { list.push(fresh()); draw() } }, $t('Add a filter')))
  if (!list.length) list.push(fresh())
  draw()
  openMenu(anchor, [{ custom: box }], { label: $t('Filter') })
}

export function sortMenu (v, anchor) {
  const box = held()
  const fields = v.table.fields
  let list = (v.view.sorts || []).map((x) => ({ ...x }))
  const save = () => v.patchView({ sorts: list.length ? list : null })
  const draw = () => box.replaceChildren(...list.map((x, i) => el('div', { class: 'tl-row' },
    el('span', { class: 'tl-word' }, i ? $t('then by') : $t('By')),
    pickOf($t('Column'), fields.map((f) => [f.id, f.name]), x.field, (id) => { x.field = id; save() }),
    pickOf($t('Direction'), [['up', $t('A to Z, lowest first')], ['down', $t('Z to A, highest first')]], x.down ? 'down' : 'up', (to) => { x.down = to === 'down'; save() }),
    cross($t('Remove'), () => { list = list.filter((y) => y !== x); save(); draw() }))),
  list.length ? '' : el('p', { class: 'tl-none' }, $t('Manual order. Drag a record by its number to move it.')),
  el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => { const f = fields.find((y) => !list.some((x) => x.field === y.id)) || fields[0]; list.push({ field: f.id, down: false }); save(); draw() } }, list.length ? $t('Then by…') : $t('Sort by a column')))
  draw()
  openMenu(anchor, [{ custom: box }], { label: $t('Sort') })
}

export function groupMenu (v, anchor) {
  const { view, table: t } = v
  openMenu(anchor, [
    view.type === 'board' ? null : { label: view.type === 'map' ? $t('No color') : $t('No groups'), checked: !view.group, onSelect: () => v.patchView({ group: null }) },
    ...t.fields.filter((f) => view.type === 'map' ? ['choice', 'choices'].includes(f.type) : view.type === 'board' ? ['choice', 'person', 'check', 'link', 'rating'].includes(f.type) : f.type !== 'note').map((f) => ({ label: f.name, checked: view.group === f.id, onSelect: () => v.patchView({ group: f.id }) }))
  ].filter(Boolean), { label: $t('Group') })
}

export function columnsMenu (v, anchor) {
  const hidden = new Set(v.view.hidden || [])
  const box = held(...v.table.fields.slice(1).map((f) => el('label', { class: 'check-row' }, el('input', { type: 'checkbox', checked: !hidden.has(f.id) || null, onchange: (e) => { if (e.target.checked) hidden.delete(f.id); else hidden.add(f.id); v.patchView({ hidden: hidden.size ? [...hidden] : null }) } }), f.name)))
  openMenu(anchor, [{ custom: box }], { label: $t('Columns') })
}

export function dateMenu (v, anchor) {
  openMenu(anchor, v.table.fields.filter((f) => ['date', 'created', 'edited'].includes(f.type)).map((f) => ({ label: f.name, checked: v.view.date === f.id, onSelect: () => v.patchView({ date: f.id }) })), { label: $t('Date column') })
}

export function placeMenu (v, anchor) {
  openMenu(anchor, v.table.fields.filter((f) => f.type === 'place').map((f) => ({ label: f.name, checked: v.view.place === f.id, onSelect: () => v.patchView({ place: f.id }) })), { label: $t('Place column') })
}

// ---- views -------------------------------------------------------------------------

export const VIEW_ICON = { grid: icons.table, board: icons.tasks, calendar: icons.calendar, gallery: icons.grid, map: icons.pin }

// What a new view needs to begin with: a board something to go by, a
// calendar a date. Says so when the table hasn't got one.
export function addViewMenu (v, anchor) {
  const { ydoc, table: t } = v
  const by = t.fields.find((f) => f.type === 'choice') || t.fields.find((f) => ['person', 'check', 'rating'].includes(f.type))
  const day = t.fields.find((f) => f.type === 'date') || t.fields.find((f) => f.type === 'created')
  const place = t.fields.find((f) => f.type === 'place')
  const add = (type, more = {}) => () => { v.goView(addView(ydoc, t.id, { type, ...more })) }
  openMenu(anchor, [
    { label: $t('Grid'), hint: $t('Rows and columns'), icon: VIEW_ICON.grid, onSelect: add('grid') },
    { label: $t('Board'), hint: by ? $t('Columns grouped by {name}', { name: within(by.name) }) : $t('Requires a single-select column'), icon: VIEW_ICON.board, disabled: !by, onSelect: add('board', { group: by?.id }) },
    { label: $t('Calendar'), hint: day ? $t('By {name}', { name: within(day.name) }) : $t('Requires a date column'), icon: VIEW_ICON.calendar, disabled: !day, onSelect: add('calendar', { date: day?.id }) },
    { label: $t('Gallery'), hint: $t('A card for each record'), icon: VIEW_ICON.gallery, onSelect: add('gallery') },
    { label: $t('Map'), hint: place ? $t('By {name}', { name: within(place.name) }) : $t('Requires a place column'), icon: VIEW_ICON.map, disabled: !place, onSelect: add('map', { place: place?.id, group: by?.type === 'choice' ? by.id : undefined }) }
  ], { label: $t('New view') })
}

export function viewMenu (v, anchor, view) {
  const { ydoc, table: t } = v
  openMenu(anchor, [
    { label: $t('Rename…'), onSelect: async () => { const name = await promptText({ title: $t('Rename view'), label: $t('Name'), value: view.name, confirm: $t('Rename') }); if (name) v.patchView({ name }, view.id) } },
    { label: $t('Duplicate'), onSelect: () => { const { id, order, ...rest } = view; v.goView(addView(ydoc, t.id, { ...rest, name: $t('{name} copy', { name: view.name }) })) } },
    { sep: true },
    { label: $t('Delete'), hint: $t('Its records aren’t deleted'), danger: true, disabled: readViews(ydoc, t.id).length < 2, onSelect: () => { try { deleteView(ydoc, t.id, view.id); toast($t('View “{name}” deleted', { name: view.name }), { label: $t('Undo'), run: () => v.undo.undo() }) } catch (err) { toast(cleanError(err)) } } }
  ], { align: 'end', label: `${view.name}, ${VIEW_TYPES[view.type]}` })
}
