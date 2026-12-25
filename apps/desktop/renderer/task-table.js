// Tasks as a table: sorted by any column, changed in place, or many at once.

import { $t, locale } from '@commonplace/words'
import { readLists, updateCard, deleteCard } from '@commonplace/tasks/model'
import { change } from '@commonplace/tasks/where'
import { issueKey, readSprints, setIssueFields, moveToSprint, epics, isFinished, PRIORITIES } from '@commonplace/tasks/issues'
import { readFields, fieldKey, showValue } from '@commonplace/tasks/fields'
import { labelsOf, cleanLabels } from '@commonplace/tasks/parts'
import { el, promptText, toast } from './ui.js'
import { dayOf } from '@commonplace/tasks/days'
import { allCardsOf, typeMark, typeOf, memberNames, picked, moveChecked, planned, sprintsOn, PRIORITY_MARK, dayName } from './task-common.js'

const option = (value, label, on = false) => el('option', { value, selected: on || null }, label)

export function table (v) {
  const { ydoc } = v
  const lists = readLists(ydoc)
  const names = memberNames(v)
  const sprints = readSprints(ydoc)
  const epicNames = new Map(epics(ydoc).map((e) => [e.id, e.title || $t('Untitled epic')]))
  const ro = !v.writable || null
  const plan = planned(v)
  const quiet = (attrs, ...options) => el('select', { class: 'cell-select', disabled: ro, ...attrs }, ...options)
  const people = Object.entries(names)
  // What each column shows, and what it sorts by.
  const columns = [
    plan ? { id: 'key', name: $t('Key'), by: (c) => c.num || 0, cell: (c) => el('span', { class: 'issue-key' }, issueKey(ydoc, c) || '') } : null,
    { id: 'title', name: $t('Task'), by: (c) => (c.title || '').toLowerCase(), cell: (c) => el('button', { type: 'button', class: 'cell-title', onclick: () => v.openCard(c.id) }, plan ? typeMark(ydoc, c) : null, el('span', {}, c.title || $t('Untitled task'))) },
    plan ? { id: 'type', name: $t('Type'), by: (c) => typeOf(ydoc, c).name, cell: (c) => typeOf(ydoc, c).name } : null,
    { id: 'list', name: $t('List'), by: (c) => lists.findIndex((l) => l.id === c.list), cell: (c) => quiet({ 'aria-label': $t('List'), onchange: (e) => { if (!moveChecked(v, c.id, e.target.value)) v.render() } }, ...lists.map((l) => option(l.id, l.name, l.id === c.list))) },
    { id: 'who', name: $t('Assigned to'), by: (c) => names[c.assignee] || '￿', cell: (c) => quiet({ 'aria-label': $t('Assigned to'), onchange: (e) => updateCard(ydoc, c.id, { assignee: e.target.value || null }) }, option('', '–'), ...people.map(([id, n]) => option(id, n, id === c.assignee))) },
    { id: 'priority', name: $t('Priority'), by: (c) => (PRIORITIES.indexOf(c.priority) + 1) || 9, cell: (c) => quiet({ 'aria-label': $t('Priority'), onchange: (e) => setIssueFields(ydoc, c.id, { priority: e.target.value }) }, option('', '–'), ...PRIORITIES.map((p) => option(p, PRIORITY_MARK[p][1], p === c.priority))) },
    { id: 'due', name: $t('Due'), by: (c) => c.due || '9', cell: (c) => el('span', { class: !isFinished(ydoc, c) && c.due && c.due < dayOf() ? 'late' : null }, c.due ? dayName(c.due) : '') },
    plan ? { id: 'points', name: $t('Points'), by: (c) => c.estimate ?? -1, cell: (c) => c.estimate ?? '' } : null,
    plan && sprintsOn(v) ? { id: 'sprint', name: $t('Sprint'), by: (c) => sprints.findIndex((s) => s.id === c.sprint), cell: (c) => sprints.find((s) => s.id === c.sprint)?.name || '' } : null,
    plan ? { id: 'epic', name: $t('Epic'), by: (c) => epicNames.get(c.epic) || '￿', cell: (c) => epicNames.get(c.epic) || '' } : null,
    { id: 'labels', name: $t('Labels'), by: (c) => labelsOf(c).join(), cell: (c) => labelsOf(c).map((l) => el('span', { class: 'chip label' }, l)) },
    ...readFields(ydoc).map((f) => ({ id: f.id, name: f.name, by: (c) => c[fieldKey(f.id)] ?? '￿', cell: (c) => showValue(f, c[fieldKey(f.id)]) }))
  ].filter(Boolean)

  const sort = (v.sort ||= { id: 'due', down: false })
  const by = columns.find((c) => c.id === sort.id) || columns[1]
  const cards = allCardsOf(v).filter((c) => (!v.hideDone || !isFinished(ydoc, c)) && picked(v, c)).sort((a, b) => {
    const [x, y] = [by.by(a), by.by(b)]
    return (x < y ? -1 : x > y ? 1 : 0) * (sort.down ? -1 : 1) || (a.num || 0) - (b.num || 0)
  })
  v.chosen ||= new Set()
  for (const id of v.chosen) if (!cards.some((c) => c.id === id)) v.chosen.delete(id)
  const choose = (id, on) => { if (on) v.chosen.add(id); else v.chosen.delete(id); v.render() }

  const left = cards.length - 200 - (v.further?.table || 0)
  return el('section', { class: 'task-table', 'aria-label': $t('Table') },
    v.chosen.size ? bulk(v, { lists, people, sprints: plan && sprintsOn(v) ? sprints : [], epicNames }) : null,
    cards.length
      ? el('table', {},
        el('thead', {}, el('tr', {}, v.writable ? el('th', { class: 'cell-tick' }, el('input', { type: 'checkbox', 'aria-label': $t('Select all'), checked: v.chosen.size === cards.length || null, onchange: (e) => { v.chosen = new Set(e.target.checked ? cards.map((c) => c.id) : []); v.render() } })) : null,
          ...columns.map((c) => el('th', { 'aria-sort': c === by ? (sort.down ? 'descending' : 'ascending') : null }, el('button', { type: 'button', onclick: () => { v.sort = { id: c.id, down: c === by && !sort.down }; v.render() } }, c.name, c === by ? (sort.down ? ' ↓' : ' ↑') : ''))))),
        el('tbody', {}, ...cards.slice(0, 200 + (v.further?.table || 0)).map((c) => el('tr', { class: [isFinished(ydoc, c) ? 'done' : '', v.chosen.has(c.id) ? 'chosen' : ''].join(' ').trim() || null, 'data-card': c.id },
          v.writable ? el('td', { class: 'cell-tick' }, el('input', { type: 'checkbox', 'aria-label': $t('Select {title}', { title: c.title }), checked: v.chosen.has(c.id) || null, onchange: (e) => choose(c.id, e.target.checked) })) : null,
          ...columns.map((col) => el('td', { class: `col-${col.id}` }, ...[col.cell(c)].flat()))))))
      : el('p', { class: 'page-hint' }, allCardsOf(v).length ? $t('No tasks match.') : $t('No tasks yet.')),
    left > 0 ? el('button', { type: 'button', class: 'add-card', onclick: () => { (v.further ||= {}).table = (v.further.table || 0) + 500; v.render() } }, $t('Show more ({left} left)', { left: left.toLocaleString(locale()) })) : null,
    v.writable ? el('button', { type: 'button', class: 'add-card', onclick: (e) => v.newTask(e.currentTarget, null) }, $t('+ Add a task')) : null)
}

// Changing every chosen task at once.
function bulk (v, { lists, people, sprints, epicNames }) {
  const each = (fn) => { change(v.ydoc, () => { for (const id of v.chosen) fn(id) }); v.render() }
  const pick = (label, options, run) => el('select', { class: 'tool-select', 'aria-label': label, onchange: (e) => run(e.target.value) }, el('option', { value: '__', selected: '' }, label), ...options)
  return el('div', { class: 'bulk-bar', role: 'group', 'aria-label': $t('Edit selected tasks') },
    el('strong', {}, $t('{n, plural, one {# task} other {# tasks}} chosen', { n: v.chosen.size })),
    pick($t('Move to…'), lists.map((l) => option(l.id, l.name)), (x) => each((id) => moveChecked(v, id, x))),
    pick($t('Assign to…'), [option('', $t('Unassigned')), ...people.map(([id, n]) => option(id, n))], (x) => each((id) => updateCard(v.ydoc, id, { assignee: x || null }))),
    pick($t('Priority…'), [option('', $t('None')), ...PRIORITIES.map((p) => option(p, PRIORITY_MARK[p][1]))], (x) => each((id) => setIssueFields(v.ydoc, id, { priority: x }))),
    sprints.length ? pick($t('Sprint…'), [option('', $t('Backlog')), ...sprints.filter((s) => s.state !== 'closed').map((s) => option(s.id, s.name))], (x) => each((id) => moveToSprint(v.ydoc, id, x || null))) : null,
    epicNames.size ? pick($t('Epic…'), [option('', $t('None')), ...[...epicNames].map(([id, n]) => option(id, n))], (x) => each((id) => setIssueFields(v.ydoc, id, { epic: x }))) : null,
    el('input', { type: 'date', class: 'tool-select', 'aria-label': $t('Due'), title: $t('Due'), onchange: (e) => { const due = e.target.value; e.target.blur(); each((id) => updateCard(v.ydoc, id, { due: due || null })) } }),
    el('button', { type: 'button', class: 'btn btn-quiet', onclick: async () => { const l = await promptText({ title: $t('Add a label'), label: $t('Label'), confirm: $t('Add') }); if (l) each((id) => updateCard(v.ydoc, id, { labels: cleanLabels([...labelsOf(v.card(id)), l]) })) } }, $t('Label…')),
    el('button', { type: 'button', class: 'btn btn-quiet btn-danger', onclick: () => { const n = v.chosen.size; each((id) => deleteCard(v.ydoc, id)); v.chosen.clear(); v.render(); toast($t('Deleted {n, plural, one {# task} other {# tasks}}', { n }), { label: $t('Undo'), run: () => v.undo.undo() }) } }, $t('Delete')),
    el('span', { class: 'spacer' }),
    el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => { v.chosen.clear(); v.render() } }, $t('Clear')))
}

