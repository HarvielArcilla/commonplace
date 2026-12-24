// Narrowing tasks down, and keeping that as a view (@commonplace/tasks/views):
// the Filter menu, and the views in a project's margin. My own views, across
// projects, are in my-views.js.

import { VIEWS, NOTHING, readViews, setView } from '@commonplace/tasks/views'
import { readSprints, epics, PRIORITIES } from '@commonplace/tasks/issues'
import { allLabels } from '@commonplace/tasks/parts'
import { el, openMenu, promptText, toast } from './ui.js'
import { state } from './state.js'
import { allCardsOf, memberNames, planned, typesOf, sprintsOn, PRIORITY_MARK } from './task-common.js'

const DUE = [['late', 'Late'], ['today', 'Today'], ['week', 'The next 7 days'], ['none', 'No date']]
const URGENT = [['urgent', 'High or highest'], ...PRIORITIES.map((p) => [p, PRIORITY_MARK[p][1]])]
const option = (value, label, on) => el('option', { value, selected: on || null }, label)

// Me first, as whoever's looking, so a shared view of “You” is everyone's own.
export const peopleChoices = (names) => [['me', 'You'], ['nobody', 'Nobody yet'], ...Object.entries(names).filter(([id]) => id !== state.me.userId)]

// fields: [[key of `only`, name, [[value, label]]]]. changed(): after each.
export function filterMenu (anchor, only, fields, changed, { save = null } = {}) {
  const rows = [['due', 'Due', DUE], ['priority', 'Priority', URGENT], ['state', 'Done', [['open', 'Not done'], ['done', 'Done']]]]
  const all = [...fields, ...rows].filter(([, , choices]) => choices.length)
  const set = (key, value) => { only[key] = value || null; changed() }
  const selects = all.map(([key, name, choices]) => el('label', { class: 'filter-row' }, el('span', {}, name),
    el('select', { class: 'tool-select', onchange: (e) => set(key, e.target.value) }, option('', 'Any'), ...choices.map(([value, label]) => option(value, label, only[key] === value)))))
  openMenu(anchor, [
    { custom: el('div', { class: 'filter-rows' }, ...selects) },
    { sep: true },
    { label: 'Show every task', onSelect: () => { Object.assign(only, NOTHING); changed() } },
    save ? { label: 'Save as a view…', hint: 'For everyone in the project', onSelect: save } : null
  ], { label: 'Filter' })
}

export const howMany = (only) => Object.keys(NOTHING).filter((k) => k !== 'text' && only[k]).length
export const filterLabel = (only) => { const n = howMany(only); return n ? `Filters: ${n}` : 'Filter' }

export const projectFilter = (v, anchor) => filterMenu(anchor, v.only, [
  ['person', 'Assigned to', peopleChoices(memberNames(v))],
  ['label', 'Label', allLabels(allCardsOf(v)).map((l) => [l.name.toLowerCase(), l.name])],
  ['type', 'Kind', planned(v) ? typesOf(v.ydoc).map((t) => [t.id, t.name]) : []],
  ['epic', 'Epic', epics(v.ydoc).map((e) => [e.id, e.title || 'Untitled epic'])],
  ['sprint', 'Sprint', sprintsOn(v) && readSprints(v.ydoc).length ? [['now', 'Any that’s running'], ['none', 'In no sprint'], ...readSprints(v.ydoc).filter((s) => s.state !== 'closed').map((s) => [s.id, s.name])] : []]
], v.render, { save: v.writable ? () => saveView(v) : null })

// ---- a project's views ----------------------------------------------------------------

const asShown = (v) => ({ only: v.only, layout: v.layout, group: v.group, hideDone: v.hideDone })
const same = (a, b) => a.layout === b.layout && a.group === b.group && a.hideDone === b.hideDone && Object.keys(NOTHING).every((k) => (a.only[k] || null) === (b.only[k] || null))

export async function saveView (v, view = null) {
  const name = await promptText({ title: view ? 'Rename this view' : 'Save as a view', label: 'Name', value: view?.name || '', confirm: view ? 'Rename' : 'Save', body: view ? null : `Everyone in the project gets it.${v.only.person === 'me' ? ' “You” is whoever’s looking.' : ''}` })
  if (!name) return
  try { v.view = setView(v.ydoc.getMap(VIEWS), view ? { ...view, name } : { ...asShown(v), name }) } catch (err) { toast(err.message) }
  v.render()
}

// Shows one, as it was saved.
export function openView (v, view) {
  Object.assign(v, { view: view.id, only: { ...view.only }, group: view.group, hideDone: view.hideDone })
  v.see(view.layout)
}

// Rows for the margin: [li].
export function viewRows (v) {
  const map = v.ydoc.getMap(VIEWS)
  return readViews(map).map((view) => {
    const on = v.view === view.id
    const changed = on && !same(view, asShown(v))
    const more = (e) => openMenu(e.currentTarget, [
      changed ? { label: 'Save the changes', onSelect: () => setView(map, { ...view, ...asShown(v) }) } : null,
      changed ? { label: 'Put it back as it was', onSelect: () => openView(v, view) } : null,
      { label: 'Rename…', onSelect: () => saveView(v, view) },
      { sep: true },
      { label: 'Delete', danger: true, hint: 'The tasks in it stay', onSelect: () => { map.delete(view.id); v.view = null; toast(`Deleted the view “${view.name}”`, { label: 'Undo', run: () => setView(map, view) }) } }
    ], { align: 'end', label: 'View' })
    return el('li', { class: 'view-row' },
      el('button', { type: 'button', class: 'nav-row', 'aria-pressed': on ? 'true' : null, title: view.name, onclick: () => openView(v, view) }, el('span', { class: 'nav-row-label' }, view.name), changed ? el('span', { class: 'nav-row-count', title: 'Not as it was saved', 'aria-label': 'Not as it was saved' }, '•') : null),
      on && v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': `Options for ${view.name}`, onclick: more }, '⋯') : null)
  })
}

