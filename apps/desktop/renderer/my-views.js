// Views of my own in My work: tasks from every project and list I have,
// narrowed and laid out how I like. Each change to one is kept as it's made.
// (Tasks come from the background process, and changes go back to it:
// drive/parts/tasks.js, everything and changeTask.)

import { matches } from '@commonplace/tasks/views'
import { PRIORITIES, isWork } from '@commonplace/tasks/issues'
import { allLabels, labelsOf } from '@commonplace/tasks/parts'
import { el, openMenu, promptText, confirmAction, toast, cleanError } from './ui.js'
import { cp, state } from './state.js'
import { filterMenu, filterLabel, peopleChoices } from './task-views.js'
import { PRIORITY_MARK, dueChip, priorityChip, some } from './task-common.js'
import { openTask, taskRow, day, dayName } from './work-view.js'

const LAYOUTS = { list: 'List', board: 'Board', table: 'Table' }
const GROUPS = { place: 'By project', due: 'By day', person: 'By person', priority: 'By priority', none: 'No groups' }
const DRAG = 'application/x-commonplace-my-task'
const TYPES = [['task', 'Task'], ['bug', 'Bug'], ['story', 'Story'], ['epic', 'Epic'], ['milestone', 'Milestone']]
const option = (value, label, on) => el('option', { value, selected: on || null }, label)
const quiet = async (fn) => { try { await fn() } catch (err) { toast(cleanError(err)) } }

let at = null // the view that's open, or null for what's mine to do
const further = {} // (how far down long lists are shown)

// The row of views above My work. Returns [the tabs, the view that's open].
export async function viewTabs (again) {
  const views = await cp.work('myViews')
  const view = views.find((x) => x.id === at) || null
  const go = (id) => { at = id; again() }
  const tab = (id, name) => el('button', { type: 'button', 'aria-pressed': String((view?.id || null) === id), onclick: () => go(id) }, name)
  const add = async () => {
    const name = await promptText({ title: 'A view of your own', label: 'Name', confirm: 'Make it', body: 'It shows tasks from every project you have, narrowed how you choose. Only you see it.' })
    if (name) quiet(async () => go(await cp.work('setMyView', { name, layout: 'list', group: 'place', only: { state: 'open' } })))
  }
  return [el('nav', { class: 'my-views', 'aria-label': 'Views' }, tab(null, 'For you'), ...views.map((x) => tab(x.id, x.name)), el('button', { type: 'button', class: 'view-add', onclick: add }, '+ New view')), view]
}

export async function drawMyView (view, again) {
  const { places, people, cards } = await cp.work('everything')
  const keep = (patch) => quiet(async () => { Object.assign(view, patch); await cp.work('setMyView', view); await again() })
  const names = { ...people, [state.me.userId]: 'You' }
  const v = { view, places, names, further, render: again, change: (c, patch) => quiet(async () => { try { await cp.work('changeTask', c.place, c.id, patch) } finally { await again() } }) }
  const shown = cards.filter((c) => (isWork(c) || view.only.type === c.type) && matches(c, view.only, { me: state.me.userId, today: day(), key: (x) => x.key, finished: (x) => x.finished, running: (x) => x.running }))
    .sort((a, b) => (a.due || '9').localeCompare(b.due || '9') || rank(a) - rank(b) || a.title.localeCompare(b.title))
  const layout = LAYOUTS[view.layout] ? view.layout : 'list'
  const filter = (e) => filterMenu(e.currentTarget, view.only, [
    ['person', 'Assigned to', peopleChoices(people)],
    ['place', 'Project', places.filter((p) => p.id).map((p) => [p.id, p.title])],
    ['label', 'Label', allLabels(cards).map((l) => [l.name.toLowerCase(), l.name])],
    ['type', 'Type', TYPES],
    ['sprint', 'Sprint', [['now', 'Any that’s running'], ['none', 'In no sprint']]]
  ], () => keep({}))
  const more = (e) => openMenu(e.currentTarget, [
    { label: 'Rename…', onSelect: async () => { const name = await promptText({ title: 'Rename this view', label: 'Name', value: view.name, confirm: 'Rename' }); if (name) keep({ name }) } },
    { sep: true },
    { label: 'Delete', danger: true, hint: 'The tasks in it stay', onSelect: async () => { if (await confirmAction({ title: `Delete the view “${view.name}”?`, body: 'The tasks in it stay where they are.', confirm: 'Delete' })) quiet(async () => { await cp.work('dropMyView', view.id); at = null; await again() }) } }
  ], { align: 'end', label: 'View' })
  return [
    el('div', { class: 'view-bar' },
      el('div', { class: 'segments', role: 'group', 'aria-label': 'Layout' }, ...Object.entries(LAYOUTS).map(([k, name]) => el('button', { type: 'button', 'aria-pressed': String(k === layout), onclick: () => keep({ layout: k }) }, name))),
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: filter }, filterLabel(view.only)),
      layout === 'list' ? el('select', { class: 'tool-select', 'aria-label': 'Group', onchange: (e) => { e.target.blur(); keep({ group: e.target.value }) } }, ...Object.entries(GROUPS).map(([k, name]) => option(k, name, k === (GROUPS[view.group] ? view.group : 'none')))) : null,
      el('input', { type: 'search', class: 'tasks-filter', placeholder: 'Find', 'aria-label': 'Show only tasks with these words', value: view.only.text, onchange: (e) => { view.only.text = e.target.value.trim(); e.target.blur(); keep({}) } }),
      el('span', { class: 'page-count' }, shown.length.toLocaleString()),
      el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': `Options for ${view.name}`, onclick: more }, '⋯')),
    shown.length ? { list, board, table }[layout](v, shown) : el('p', { class: 'page-hint' }, 'No tasks match.')
  ]
}

const rank = (c) => (PRIORITIES.indexOf(c.priority) + 1) || 9
const asRow = (c) => ({ ...c, board: c.place, boardTitle: c.placeTitle, assigneeName: c.who, at: c.finishedAt })

function groupsOf (v, cards) {
  const [today, week] = [day(), day(7)]
  const by = {
    place: () => v.places.map((p) => [p.title, (c) => c.place === p.id]),
    person: () => [...Object.entries(v.names).map(([id, name]) => [name, (c) => c.assignee === id]), ['Nobody yet', (c) => !c.assignee]],
    priority: () => [...PRIORITIES.map((p) => [PRIORITY_MARK[p][1], (c) => c.priority === p]), ['No priority', (c) => !PRIORITIES.includes(c.priority)]],
    due: () => [['Late', (c) => c.due && c.due < today], ['Today', (c) => c.due === today], ['The next 7 days', (c) => c.due > today && c.due <= week], ['Later', (c) => c.due > week], ['No date', (c) => !c.due]]
  }[v.view.group]
  return by ? by().map(([name, has]) => [name, cards.filter(has)]).filter(([, cs]) => cs.length) : [[null, cards]]
}

function list (v, cards) {
  return el('div', {}, ...groupsOf(v, cards).map(([name, cs]) => el('section', { class: 'page-section' },
    name ? el('h2', {}, name, el('span', { class: 'page-count' }, cs.length.toLocaleString())) : null,
    el('ul', { class: 'work-list' }, ...some(v, `${v.view.id} ${name}`, cs, (c) => taskRow(asRow({ ...c, who: v.names[c.assignee] }), { who: v.view.group !== 'person', where: v.view.group !== 'place', done: c.finished, changed: v.render }))))))
}

// The columns are every project's lists, joined by name, roughly in order.
function columnsOf (v, cards) {
  const seen = new Map()
  for (const p of v.places.filter((x) => cards.some((c) => c.place === x.id))) {
    p.lists.forEach((name, i) => {
      const x = seen.get(name.toLowerCase()) || seen.set(name.toLowerCase(), { name, at: 0, n: 0 }).get(name.toLowerCase())
      x.at += p.lists.length > 1 ? i / (p.lists.length - 1) : 0
      x.n++
    })
  }
  return [...seen.values()].sort((a, b) => a.at / a.n - b.at / b.n).map((x) => x.name)
}

function board (v, cards) {
  return el('div', { class: 'board my-board' }, ...columnsOf(v, cards).map((name) => {
    const held = cards.filter((c) => c.listName.toLowerCase() === name.toLowerCase())
    const column = el('section', { class: 'board-list', 'aria-label': name },
      el('header', { class: 'list-head' }, el('h2', { class: 'list-name' }, name), el('span', { class: 'list-count' }, String(held.length))),
      el('div', { class: 'list-cards' }, ...some(v, `${v.view.id} ${name}`, held, (c) => cardNode(v, c))))
    const over = (on) => (e) => { if (e.dataTransfer.types.includes(DRAG) && (on || !column.contains(e.relatedTarget))) { e.preventDefault(); column.classList.toggle('drop-over', on) } }
    column.addEventListener('dragover', over(true))
    column.addEventListener('dragleave', over(false))
    column.addEventListener('drop', (e) => {
      const c = cards.find((x) => x.id === e.dataTransfer.getData(DRAG))
      column.classList.remove('drop-over')
      if (c && c.listName.toLowerCase() !== name.toLowerCase()) { e.preventDefault(); v.change(c, { listName: name }) }
    })
    return column
  }))
}

function cardNode (v, c) {
  const who = v.names[c.assignee]
  const node = el('article', {
    class: `task-card${c.finished ? ' done' : ''}`,
    tabindex: '0',
    draggable: c.edit ? 'true' : null,
    onclick: (e) => { if (!e.target.closest('input')) openTask(asRow(c)) },
    onkeydown: (e) => { if (e.key === 'Enter') openTask(asRow(c)) },
    ondragstart: (e) => { e.dataTransfer.setData(DRAG, c.id); e.dataTransfer.effectAllowed = 'move'; node.classList.add('dragging') },
    ondragend: () => node.classList.remove('dragging')
  },
  el('input', { type: 'checkbox', class: 'task-check', checked: c.finished || null, disabled: !c.edit || null, 'aria-label': `Done: ${c.title}`, onchange: () => quiet(async () => { await cp.work('setTaskDone', c.place, c.id, !c.finished); await v.render() }) }),
  el('div', { class: 'task-body' },
    el('p', { class: 'issue-line' }, el('span', { class: 'issue-key' }, [c.placeTitle, c.key].filter(Boolean).join(', '))),
    el('p', { class: 'task-title' }, c.title || 'Untitled task'),
    el('div', { class: 'task-meta' }, ...[dueChip(c), priorityChip(c), ...labelsOf(c).map((l) => el('span', { class: 'chip label' }, l)), c.waits ? el('span', { class: 'chip blocked', title: 'Waiting on another task' }, 'Blocked') : null, who ? el('span', { class: 'chip who' }, who) : null].filter(Boolean))))
  return node
}

function table (v, cards) {
  const cell = (c, attrs, ...options) => el('select', { class: 'cell-select', disabled: !c.edit || null, ...attrs }, ...options)
  const columns = [
    { id: 'title', name: 'Task', by: (c) => (c.title || '').toLowerCase(), cell: (c) => el('button', { type: 'button', class: 'cell-title', onclick: () => openTask(asRow(c)) }, c.key ? el('span', { class: 'issue-key' }, `${c.key} `) : null, el('span', {}, c.title || 'Untitled task')) },
    { id: 'place', name: 'Project', by: (c) => c.placeTitle, cell: (c) => c.placeTitle },
    { id: 'list', name: 'List', by: (c) => c.listName, cell: (c) => cell(c, { 'aria-label': 'List', onchange: (e) => { const listName = e.target.value; e.target.blur(); v.change(c, { listName }) } }, ...(v.places.find((p) => p.id === c.place)?.lists || []).map((l) => option(l, l, l === c.listName))) },
    { id: 'who', name: 'Assigned to', by: (c) => v.names[c.assignee] || '￿', cell: (c) => v.names[c.assignee] || '' },
    { id: 'priority', name: 'Priority', by: rank, cell: (c) => cell(c, { 'aria-label': 'Priority', onchange: (e) => { const priority = e.target.value || null; e.target.blur(); v.change(c, { priority }) } }, option('', '–'), ...PRIORITIES.map((p) => option(p, PRIORITY_MARK[p][1], p === c.priority))) },
    { id: 'due', name: 'Due', by: (c) => c.due || '9', cell: (c) => el('span', { class: !c.finished && c.due && c.due < day() ? 'late' : null }, c.due ? dayName(c.due) : '') },
    { id: 'sprint', name: 'Sprint', by: (c) => c.sprintName || '￿', cell: (c) => c.sprintName || '' },
    { id: 'labels', name: 'Labels', by: (c) => labelsOf(c).join() || '￿', cell: (c) => labelsOf(c).map((l) => el('span', { class: 'chip label' }, l)) }
  ]
  const sort = (further.sort ||= { id: 'due', down: false })
  const by = columns.find((c) => c.id === sort.id)
  const sorted = [...cards].sort((a, b) => { const [x, y] = [by.by(a), by.by(b)]; return (x < y ? -1 : x > y ? 1 : 0) * (sort.down ? -1 : 1) })
  const rows = some(v, `${v.view.id} table`, sorted, (c) => el('tr', { class: c.finished ? 'done' : null }, ...columns.map((col) => el('td', { class: `col-${col.id}` }, ...[col.cell(c)].flat()))))
  const left = rows.at(-1)?.tagName === 'BUTTON' ? rows.pop() : null
  return el('div', { class: 'task-table my-table' }, el('table', {},
    el('thead', {}, el('tr', {}, ...columns.map((c) => el('th', { 'aria-sort': c === by ? (sort.down ? 'descending' : 'ascending') : null }, el('button', { type: 'button', onclick: () => { further.sort = { id: c.id, down: c === by && !sort.down }; v.render() } }, c.name, c === by ? (sort.down ? ' ↓' : ' ↑') : ''))))),
    el('tbody', {}, ...rows)), left)
}
