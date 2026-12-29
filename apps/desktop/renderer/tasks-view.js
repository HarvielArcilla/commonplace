// A project's Tasks and Sprints rooms (project-view.js): a board, a
// checklist, a table and a timeline in the one, a backlog and reports in
// the other, all of the same tasks. Opening one opens its own page
// (task-window.js). Everything edits the file's Y.Doc through
// @commonplace/tasks.

import { $t, locale } from '@commonplace/words'
import * as Y from 'yjs'
import {
  readLists, cardsIn, readCard, addCard, addList, renameList, limitList, deleteList, moveList, updateCard,
  allCards, counts, LISTS, LIST_DATA
} from '@commonplace/tasks/model'
import {
  projectKey, issueKey, numberAll, setIssueFields, epics, epicProgress, isFinished, PRIORITIES,
  readSprints, activeSprints, sprintCards, moveToSprint, addSprint, updateSprint, startSprint, nextSprint, deleteSprint, sprintTotals,
  PROJECT, SPRINTS, WORKFLOW
} from '@commonplace/tasks/issues'
import { cardMap, cardsDoc, change, keepCards, ELSEWHERE } from '@commonplace/tasks/where'
import { FIELDS, TYPES_MAP } from '@commonplace/tasks/fields'
import { VIEWS, NOTHING, isNarrowed } from '@commonplace/tasks/views'
import { addDays, dayOf, daysBetween } from '@commonplace/tasks/days'
import { META } from '@commonplace/core/container'
import { $, el, svg, openMenu, confirmAction, promptText, toast, dialog } from './ui.js'
import { openFile } from './state.js'
import { icons } from './icons.js'
import { toolButton, toolbarGroups, setToolbar } from './toolbar.js'
import { contacts } from './people.js'
import { allCardsOf, cardsOf, briefly, dueChip, epicChip, isWork, memberNames, moveChecked, picked, priorityChip, PRIORITY_MARK, some, sprintsOn, typeMark, whoChip } from './task-common.js'
import { BoardUndo } from './task-cards.js'
import { writeTask } from './task-entry.js'
import { table } from './task-table.js'
import { timelineView, reports } from './task-plans.js'
import { treeView } from './task-tree.js'
import { filterLabel, projectFilter, saveView, viewRows } from './task-views.js'
import { setupDialog, workflowDialog } from './task-setup.js'

const VIEW_KEY = 'commonplace.tasksView'
const LAYOUTS = {
  tasks: { board: $t('Board'), list: $t('Checklist'), table: $t('Table'), timeline: $t('Timeline'), tree: $t('Dependencies') },
  sprints: { backlog: $t('Backlog'), reports: $t('Reports') }
}
const GROUPS = { none: $t('No groups'), person: $t('By person'), epic: $t('By epic'), priority: $t('By priority') }
const DRAG = 'application/x-commonplace-card'

// into: the room it's drawn in; go(room): moves to another.
export function mountTasks (o, { into, go }) {
  const v = {
    o,
    ydoc: o.ydoc,
    writable: true,
    room: 'tasks',
    layout: allCards(o.ydoc).length ? loadLayout() : 'board', // (somewhere to add the first ones)
    last: { sprints: 'backlog' }, // room -> the layout it was left in
    hideDone: false,
    group: 'none',
    only: { ...NOTHING }, // what the margin and the filter narrow the tasks to
    shown: false, // (drawn when its room is shown)
    view: null, // the saved view it began as
    undo: new BoardUndo(o.ydoc)
  }
  v.main = el('div', { class: 'tasks-main' })
  v.root = el('div', { class: 'tasks-app' }, v.main)
  v.margin = el('nav', { class: 'tasks-nav', 'aria-label': $t('Views, sprints and epics') })
  v.openCard = (id) => openFile(id)
  v.newTask = (button, list, more = () => ({})) => newTask(v, button, list, more)
  v.render = () => render(v)
  // Shows a layout, in whichever room has it.
  v.see = (layout) => { const room = layout in LAYOUTS.sprints && sprintsOn(v) ? 'sprints' : 'tasks'; v.last[room] = layout in LAYOUTS[room] ? layout : 'board'; if (room === v.room) { v.layout = v.last[room]; render(v) } else go(room) }
  v.card = (id) => readCard(o.ydoc, id)
  into.replaceChildren(v.root)

  let frame = 0
  const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (!v.shown) return; render(v); o.refreshMargin() }) }
  const roots = [o.ydoc.getArray(LISTS), o.ydoc.getMap(LIST_DATA), cardMap(o.ydoc), o.ydoc.getMap(PROJECT), o.ydoc.getMap(SPRINTS), cardsDoc(o.ydoc).getMap(ELSEWHERE), o.ydoc.getMap(WORKFLOW), o.ydoc.getMap(FIELDS), o.ydoc.getMap(TYPES_MAP), o.ydoc.getMap(VIEWS)]
  roots.forEach((r) => r.observeDeep(schedule))
  contacts().then(schedule) // (names for anyone given a task before they joined)
  // Issue numbers two people took at once: settled by whoever edits next.
  let numbering = 0
  const renumber = () => { clearTimeout(numbering); numbering = setTimeout(() => { if (v.writable && projectKey(o.ydoc)) numberAll(o.ydoc) }, 800) }
  cardMap(o.ydoc).observe(renumber)
  renumber()
  const onKey = (e) => {
    if (!v.shown || !v.writable || e.target.closest?.('input, textarea, select, [contenteditable]')) return
    const mod = e.metaKey || e.ctrlKey
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? v.undo.redo() : v.undo.undo() }
  }
  document.addEventListener('keydown', onKey)
  v.destroy = () => {
    cancelAnimationFrame(frame)
    roots.forEach((r) => r.unobserveDeep(schedule))
    cardMap(o.ydoc).unobserve(renumber)
    clearTimeout(numbering)
    document.removeEventListener('keydown', onKey)
    v.undo.destroy()
  }

  return {
    focus: () => {},
    // room: 'tasks', 'sprints', or null when neither's shown. only: what to
    // narrow the tasks to.
    show (room, { only = null } = {}) {
      v.shown = Boolean(room)
      if (!room) return
      if (room !== v.room) { v.last[v.room] = v.layout; v.room = room; v.layout = v.last[room] }
      if (only) { v.only = { ...NOTHING, ...only }; v.view = null; v.layout = 'list' }
      renderToolbar(v)
      render(v)
    },
    margin: { element: v.margin },
    setEditable (writable) { if (writable !== v.writable) { v.writable = writable; if (v.shown) render(v) } },
    notes () {
      const { total, done } = counts(v.ydoc)
      return [{ text: total ? $t('{done} of {total} done', { done, total }) : $t('No tasks yet') }]
    },
    preview (update) {
      const ydoc = new Y.Doc()
      Y.applyUpdate(ydoc, update)
      if (cardsDoc(v.ydoc) !== v.ydoc) keepCards(ydoc, cardsDoc(v.ydoc)) // (a project's tasks have histories of their own)
      v.root.hidden = true
      const shown = el('div', { class: 'tasks-app' }, el('div', { class: 'tasks-main' }, board({ ...v, known: {}, ydoc, writable: false, group: 'none', only: { ...NOTHING }, preview: true })))
      into.append(shown)
      return { title: ydoc.getMap(META).get('title') || '', close () { shown.remove(); ydoc.destroy(); v.root.hidden = false } }
    },
    async exportPayload () { return { payload: { names: memberNames(v) } } },
    exportFormats: { csv: $t('Spreadsheet (.csv)'), md: $t('Checklist (.md)'), timesheet: $t('Timesheet (.csv)') },
    exportHints: { csv: $t('One row per task, for commonSheets or Excel'), md: $t('A Markdown checklist, one section per list'), timesheet: $t('One row per time entry: who, when, how long') },
    destroy: () => v.destroy()
  }
}

const loadLayout = () => { try { const l = localStorage.getItem(VIEW_KEY); return Object.hasOwn(LAYOUTS.tasks, l) ? l : 'board' } catch { return 'board' } }

// ---- the margin: views, sprints and epics ------------------------------------------

function drawMargin (v) {
  const ydoc = v.ydoc
  const pick = (key, value) => { v.only[key] = v.only[key] === value ? null : value; render(v) }
  const bar = (done, total) => el('span', { class: 'epic-bar', style: `--done:${total ? done / total : 0}`, 'aria-hidden': 'true' })
  const row = (label, count, { on, run, title, extra } = {}) => el('li', {},
    el('button', { type: 'button', class: 'nav-row', 'aria-pressed': on ? 'true' : null, title: title || label, onclick: run },
      el('span', { class: 'nav-row-label' }, label), count != null ? el('span', { class: 'nav-row-count' }, count) : null, extra || null))
  const group = (title, items, empty, more = null) => el('section', { class: 'nav-group' },
    el('p', { class: 'margin-heading' }, title, more),
    items.length ? el('ul', {}, ...items) : el('p', { class: 'nav-empty' }, empty))

  const sprints = sprintsOn(v) ? readSprints(ydoc).filter((s) => s.state !== 'closed') : []
  // (In the backlog, to where it is; on a board, only what's in it.)
  const toSprint = (id) => {
    if (v.room === 'tasks') { pick('sprint', id || 'none'); return }
    setLayout(v, 'backlog')
    v.main.querySelector(id ? `[data-sprint="${id}"]` : '.backlog-main > :last-child')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }
  const sprintRows = sprints.map((s) => {
    const t = sprintTotals(ydoc, s.id)
    return row(s.name, `${t.done}/${t.cards}`, { on: v.room === 'tasks' && v.only.sprint === s.id, run: () => toSprint(s.id), title: $t('{name}{isActive, select, true { (active)} other {}}', { name: s.name, isActive: s.state === 'active' }), extra: s.state === 'active' ? el('span', { class: 'sprint-now' }, $t('now')) : null })
  })
  const backlogCount = sprintCards(ydoc, null).length
  if (sprints.length) sprintRows.push(row($t('Backlog'), String(backlogCount), { on: v.room === 'tasks' && v.only.sprint === 'none', run: () => toSprint(null) }))

  const epicRows = epics(ydoc).map((e) => {
    const p = epicProgress(ydoc, e.id)
    return row(e.title || $t('Untitled epic'), `${p.done}/${p.total}`, { on: v.only.epic === e.id, run: () => pick('epic', e.id), title: $t('Show only “{title}”', { title: e.title || $t('Untitled epic') }), extra: bar(p.done, p.total) })
  })

  const views = viewRows(v)
  v.margin.replaceChildren(...[
    isNarrowed(v.only) ? el('div', { class: 'nav-clear' },
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => { v.only = { ...NOTHING }; v.view = null; render(v) } }, $t('Clear filters')),
      v.writable && !v.view ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => saveView(v) }, $t('Save as view…')) : null,
      v.only.epic && readCard(ydoc, v.only.epic) ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => v.openCard(v.only.epic) }, $t('Open the epic')) : null) : null,
    views.length ? group($t('Views'), views) : null,
    sprints.length ? group($t('Sprints'), sprintRows) : null,
    group($t('Epics'), epicRows, $t('An epic is a larger piece of work that contains tasks.'), v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon tb-plus', title: $t('New epic'), 'aria-label': $t('New epic'), onclick: () => newEpic(v) }, svg(icons.plus)) : null)
  ].filter(Boolean))
}

async function newEpic (v) {
  const title = await promptText({ title: $t('New epic'), label: $t('Name'), confirm: $t('Create'), body: $t('A larger piece of work that contains tasks.') })
  if (title) v.openCard(addCard(v.ydoc, readLists(v.ydoc)[0]?.id, title, { fields: { type: 'epic' } }))
}

// ---- drawing ---------------------------------------------------------------------

function render (v) {
  v.known = {}
  const scroll = v.main.firstChild?.scrollLeft || 0
  const top = v.main.scrollTop
  // Don't redraw under someone typing a new card's title or a list name.
  if (v.main.contains(document.activeElement) && document.activeElement.matches('input:not([type=checkbox])')) return
  const draw = { list: checklist, backlog, table, timeline: timelineView, tree: treeView, reports }[v.layout] || board
  v.main.dataset.layout = v.layout
  v.main.replaceChildren(draw(v))
  if (v.main.firstChild && v.layout !== 'timeline') v.main.firstChild.scrollLeft = scroll
  v.main.scrollTop = top
  drawMargin(v)
  syncToolbar(v)
}

// The groups a board can be split into, each with what a task dropped or
// written there becomes: [{ name, has, gives }].
function lanes (v, cards) {
  const names = memberNames(v)
  if (v.group === 'person') return [...Object.entries(names).map(([id, name]) => ({ name, has: (c) => c.assignee === id, gives: { assignee: id } })), { name: $t('No one yet'), has: (c) => !names[c.assignee], gives: { assignee: null } }].filter((l) => cards.some(l.has))
  if (v.group === 'epic') { const all = epics(v.ydoc); return [...all.map((e) => ({ name: e.title || $t('Untitled epic'), has: (c) => c.epic === e.id, gives: { epic: e.id } })), { name: $t('No epic'), has: (c) => !all.some((e) => e.id === c.epic), gives: { epic: null } }].filter((l) => cards.some(l.has)) }
  if (v.group === 'priority') return [...PRIORITIES.map((p) => ({ name: PRIORITY_MARK[p][1], has: (c) => c.priority === p, gives: { priority: p } })), { name: $t('No priority'), has: (c) => !PRIORITIES.includes(c.priority), gives: { priority: null } }].filter((l) => cards.some(l.has))
  return []
}

function board (v) {
  const lists = readLists(v.ydoc)
  const all = allCardsOf(v)
  // With sprints going, the board is theirs (or the one chosen's); epics
  // live in the backlog.
  const going = sprintsOn(v) ? activeSprints(v.ydoc) : []
  const chosen = sprintsOn(v) && readSprints(v.ydoc).find((s) => s.id === v.only.sprint)
  const sprint = chosen || (v.only.sprint !== 'none' && going[0]) || null
  const inPlay = (c) => isWork(c) && (v.only.sprint ? true : !going.length || going.some((s) => s.id === c.sprint))
  const shown = (c) => (!v.hideDone || !c.done) && inPlay(c) && picked(v, c)
  const columns = (lane = null) => lists.map((l) => {
    const held = cardsOf(v, l.id)
    const cards = held.filter((c) => shown(c) && (!lane || lane.has(c)))
    const now = held.filter(inPlay).length
    const column = el('section', { class: 'board-list', 'aria-label': `${l.name || $t('Untitled list')}${lane ? `, ${lane.name}` : ''}` },
      lane && !lane.first ? null : el('header', { class: 'list-head' },
        el('h2', { class: 'list-name', ondblclick: () => v.writable && renameInline(v, l) }, l.name || $t('Untitled list')),
        el('span', { class: `list-count${l.limit && now > l.limit ? ' over' : ''}`, title: l.limit ? $t('{now} of {limit} (limit)', { now, limit: l.limit }) : null }, l.limit ? `${now}/${l.limit}` : String(lane ? now : cards.length)),
        v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon', title: $t('List options'), 'aria-label': $t('Options for {name}', { name: l.name }), onclick: (e) => listMenu(v, e.currentTarget, l) }, '⋯') : null),
      el('div', { class: 'list-cards' }, ...some(v, `${l.id} ${lane?.name || ''}`, cards, (c) => cardNode(v, c))),
      v.writable ? el('button', { type: 'button', class: 'add-card', onclick: (e) => newTask(v, e.currentTarget, l.id, () => ({ ...(sprint ? { sprint: sprint.id } : {}), ...lane?.gives })) }, lane ? '+' : $t('+ Add a task')) : null)
    if (v.writable) wireDrop(v, column, l.id, lane?.gives)
    return column
  })
  const rows = lanes(v, all.filter(shown))
  if (rows[0]) rows[0].first = true
  const boardEl = rows.length
    ? el('div', { class: 'lanes' }, ...rows.map((lane) => el('section', { class: 'lane' }, el('h3', { class: 'lane-name' }, lane.name, el('span', { class: 'list-count' }, String(all.filter((c) => shown(c) && lane.has(c)).length))), el('div', { class: 'board' }, ...columns(lane)))))
    : el('div', { class: 'board' }, ...columns(),
      v.writable ? el('button', { type: 'button', class: 'add-list', onclick: () => { const id = addList(v.ydoc, $t('New list')); requestAnimationFrame(() => renameInline(v, { id, name: $t('New list') })) } }, $t('+ Add a list')) : null)
  if (!sprint) return boardEl
  const pick = going.length > 1 && !v.preview
    ? el('div', { class: 'segments', role: 'group', 'aria-label': $t('Sprint') }, ...[[null, $t('All active')], ...going.map((s) => [s.id, s.name])].map(([id, name]) => el('button', { type: 'button', 'aria-pressed': String((v.only.sprint || null) === id), onclick: () => { v.only.sprint = id; render(v) } }, name)))
    : null
  if (pick && !chosen) return el('div', { class: 'sprint-board' }, el('header', { class: 'sprint-bar' }, pick), boardEl)
  const t = sprintTotals(v.ydoc, sprint.id)
  return el('div', { class: 'sprint-board' },
    el('header', { class: 'sprint-bar' },
      pick || el('strong', {}, sprint.name),
      el('span', {}, `${sprint.start ? dateLabel(sprint.start) : ''} – ${sprint.end ? dateLabel(sprint.end) : ''}${sprint.end ? ` · ${daysLeft(sprint.end)}` : ''}`),
      el('span', {}, $t('{done} of {cards} done{hasPoints, select, true { · {donePoints} of {points} points} other {}}', { done: t.done, cards: t.cards, donePoints: t.points ? t.donePoints : '', points: t.points ? t.points : '', hasPoints: Boolean(t.points) })),
      sprint.goal ? el('em', {}, sprint.goal) : null,
      v.writable && sprint.state === 'active' ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => completeDialog(v, sprint) }, $t('Complete sprint')) : null),
    boardEl)
}

// A line to write a task in; when one's added, another opens in its place.
function newTask (v, button, listId, more) {
  const path = button.closest('section').getAttribute('aria-label')
  writeTask(v, button, { list: listId, more, after: (again) => {
    render(v)
    if (again) requestAnimationFrame(() => [...v.main.querySelectorAll('section')].find((x) => x.getAttribute('aria-label') === path)?.querySelector('.add-card')?.click())
  } })
}

const dateLabel = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(locale(), { month: 'short', day: 'numeric' })
function daysLeft (iso) {
  const days = daysBetween(dayOf(), iso)
  return days > 0 ? $t('{n, plural, one {# day} other {# days}} left', { n: days }) : days === 0 ? $t('ends today') : $t('ended {n, plural, one {# day} other {# days}} ago', { n: -days })
}

// Its name, then one quiet line: enough to choose by. The rest is on its page.
function cardNode (v, c) {
  const node = el('article', {
    class: `task-card${c.done ? ' done' : ''}`,
    tabindex: '0',
    draggable: v.writable ? 'true' : null,
    'data-card': c.id,
    onclick: (e) => { if (!e.target.closest('input')) v.openCard(c.id) },
    onkeydown: (e) => { if (e.key === 'Enter') v.openCard(c.id) },
    ondragstart: (e) => { e.dataTransfer.setData(DRAG, c.id); e.dataTransfer.effectAllowed = 'move'; node.classList.add('dragging') },
    ondragend: () => node.classList.remove('dragging')
  },
  el('input', { type: 'checkbox', class: 'task-check', checked: c.done || null, disabled: !v.writable || null, 'aria-label': c.done ? $t('Mark as not done') : $t('Mark as done'), onchange: (e) => updateCard(v.ydoc, c.id, { done: e.target.checked }) }),
  el('div', { class: 'task-body' },
    el('p', { class: 'task-title' }, c.title || $t('Untitled task')),
    briefly(v, c)))
  return node
}

function checklist (v) {
  return el('div', { class: 'checklist' }, ...readLists(v.ydoc).map((l) => el('section', { class: 'check-group', 'aria-label': l.name || $t('Untitled list') },
    el('h2', { class: 'list-name' }, l.name || $t('Untitled list'), el('span', { class: 'list-count' }, String(cardsOf(v, l.id).filter((c) => c.type !== 'epic').length))),
    ...some(v, l.id, cardsOf(v, l.id).filter((c) => c.type !== 'epic' && (!v.hideDone || !c.done) && picked(v, c)), (c) => cardNode(v, c)),
    v.writable ? el('button', { type: 'button', class: 'add-card', onclick: (e) => newTask(v, e.currentTarget, l.id) }, $t('+ Add a task')) : null)))
}

// Dropping a card on a list: before the card it's dropped over, or at the end.
function wireDrop (v, column, listId, gives = null) {
  column.addEventListener('dragover', (e) => {
    if (!e.dataTransfer.types.includes(DRAG)) return
    e.preventDefault()
    column.classList.add('drop-over')
    const over = cardUnder(column, e.clientY)
    column.querySelectorAll('.drop-before').forEach((n) => n.classList.remove('drop-before'))
    over?.classList.add('drop-before')
  })
  column.addEventListener('dragleave', (e) => { if (!column.contains(e.relatedTarget)) { column.classList.remove('drop-over'); column.querySelectorAll('.drop-before').forEach((n) => n.classList.remove('drop-before')) } })
  column.addEventListener('drop', (e) => {
    const id = e.dataTransfer.getData(DRAG)
    column.classList.remove('drop-over')
    if (!id) return
    e.preventDefault()
    const before = cardUnder(column, e.clientY)?.dataset.card || null
    if (before === id) return
    change(v.ydoc, () => { if (moveChecked(v, id, listId, before) && gives) ('assignee' in gives ? updateCard : setIssueFields)(v.ydoc, id, gives) })
  })
}

function cardUnder (column, y) {
  return [...column.querySelectorAll('.task-card:not(.dragging)')].find((n) => { const r = n.getBoundingClientRect(); return y < r.top + r.height / 2 }) || null
}

function renameInline (v, l) {
  const head = [...v.main.querySelectorAll('.board-list')][readLists(v.ydoc).findIndex((x) => x.id === l.id)]?.querySelector('.list-name')
  if (!head) return
  const input = el('input', { class: 'list-name-input', value: l.name, 'aria-label': $t('List name') })
  head.replaceWith(input)
  input.select()
  let finished = false
  const done = () => { if (finished) return; finished = true; const name = input.value.trim(); input.blur(); if (name) renameList(v.ydoc, l.id, name); render(v) }
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(); if (e.key === 'Escape') { input.value = ''; done() } })
  input.addEventListener('blur', () => { if (input.isConnected) done() }, { once: true })
}

function listMenu (v, anchor, l) {
  const lists = readLists(v.ydoc)
  const i = lists.findIndex((x) => x.id === l.id)
  openMenu(anchor, [
    { label: $t('Rename'), onSelect: () => renameInline(v, l) },
    { label: $t('Move left'), disabled: i === 0, onSelect: () => moveList(v.ydoc, l.id, -1) },
    { label: $t('Move right'), disabled: i === lists.length - 1, onSelect: () => moveList(v.ydoc, l.id, 1) },
    projectKey(v.ydoc) ? { label: $t('Allowed moves…'), hint: $t('The lists that tasks here can move to'), onSelect: () => workflowDialog(v, l) } : null,
    { label: l.limit ? $t('Limit: {limit} tasks…', { limit: l.limit }) : $t('Set a limit…'), hint: $t('Highlights the list when it holds more tasks than this'), onSelect: async () => { const n = await promptText({ title: $t('Task limit for “{name}”', { name: l.name }), label: $t('Limit'), value: String(l.limit || ''), placeholder: $t('Enter a number, or 0 for no limit') }); if (n) limitList(v.ydoc, l.id, n) } },
    { label: $t('Add list after'), onSelect: () => { const id = addList(v.ydoc, $t('New list'), { after: l.id }); requestAnimationFrame(() => renameInline(v, { id, name: $t('New list') })) } },
    { sep: true },
    {
      label: $t('Delete list'),
      danger: true,
      onSelect: async () => {
        const n = cardsIn(v.ydoc, l.id).length
        const other = lists.find((x) => x.id !== l.id)
        if (n && !(await confirmAction({ title: $t('Delete “{name}”?', { name: l.name }), body: other ? $t('Its {n, plural, one {# task} other {# tasks}} move to “{name}”.', { n, name: other.name }) : $t('Its {n, plural, one {# task} other {# tasks}} are deleted too.', { n }), confirm: $t('Delete list') }))) return
        deleteList(v.ydoc, l.id)
      }
    }
  ].filter(Boolean), { label: $t('List options') })
}

// ---- the backlog: sprints and what's not in one ----------------------------------

const SPRINT_DRAG = 'application/x-commonplace-issue'

function backlog (v) {
  const sprints = readSprints(v.ydoc).filter((s) => s.state !== 'closed')
  const closed = readSprints(v.ydoc).filter((s) => s.state === 'closed')
  const section = (sprint) => {
    const id = sprint?.id || null
    const cards = sprintCards(v.ydoc, id).filter((c) => (!v.hideDone || !isFinished(v.ydoc, c)) && picked(v, c))
    const t = sprintTotals(v.ydoc, id)
    const head = sprint
      ? el('header', { class: 'sprint-head', 'data-sprint': sprint.id },
        el('h2', {}, sprint.name, sprint.state === 'active' ? el('span', { class: 'sprint-now' }, $t('now')) : null),
        el('span', { class: 'sprint-dates' }, sprint.start || sprint.end ? `${sprint.start ? dateLabel(sprint.start) : '…'} – ${sprint.end ? dateLabel(sprint.end) : '…'}` : $t('No dates yet')),
        el('span', { class: 'list-count' }, $t('{cards, plural, one {# task} other {# tasks}}{hasPoints, select, true { · {points, plural, one {# point} other {# points}}} other {}}', { cards: t.cards, points: t.points ? t.points : '', hasPoints: Boolean(t.points) })),
        v.writable ? (sprint.state === 'active'
          ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => completeDialog(v, sprint) }, $t('Complete'))
          : el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => sprintDialog(v, sprint, { starting: true }) }, $t('Start'))) : null,
        v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Options for {name}', { name: sprint.name }), onclick: (e) => sprintMenu(v, e.currentTarget, sprint) }, '⋯') : null)
      : el('header', { class: 'sprint-head' }, el('h2', {}, $t('Backlog')), el('span', { class: 'list-count' }, $t('{cards, plural, one {# task} other {# tasks}}{hasPoints, select, true { · {points, plural, one {# point} other {# points}}} other {}}', { cards: t.cards, points: t.points ? t.points : '', hasPoints: Boolean(t.points) })))
    const box = el('section', { class: `sprint-section${sprint?.state === 'active' ? ' active' : ''}`, 'aria-label': sprint?.name || $t('Backlog') },
      head,
      sprint?.goal ? el('p', { class: 'sprint-goal' }, sprint.goal) : null,
      el('ol', { class: 'backlog-rows' }, ...some(v, `sprint ${id}`, cards, (c) => backlogRow(v, c))),
      !cards.length ? el('p', { class: 'fineprint-plain backlog-empty' }, sprint ? $t('Drag tasks here to plan this sprint.') : $t('The backlog is empty.')) : null,
      v.writable ? el('button', { type: 'button', class: 'add-card', onclick: (e) => newTask(v, e.currentTarget, null, () => ({ sprint: id })) }, $t('+ Add a task')) : null)
    if (v.writable) wireSprintDrop(v, box, id)
    return box
  }
  return el('div', { class: 'backlog' },
    el('div', { class: 'backlog-main' },
      ...sprints.map(section),
      v.writable ? el('button', { type: 'button', class: 'btn btn-quiet backlog-add-sprint', onclick: () => sprintDialog(v, null) }, sprints.length ? $t('+ Plan another') : $t('+ Plan a sprint')) : null,
      section(null),
      closed.length ? el('details', { class: 'sprints-closed' }, el('summary', {}, $t('{n, plural, one {# completed sprint} other {# completed sprints}}', { n: closed.length })),
        el('ul', {}, ...closed.map((s) => el('li', {}, el('strong', {}, s.name), ` · ${s.start ? dateLabel(s.start) : ''} – ${s.end ? dateLabel(s.end) : ''} · `, $t('{finished} done{hasPoints, select, true {, {points} points} other {}}', { finished: s.finished ?? 0, points: s.points || 0, hasPoints: Boolean(s.points) }))))) : null))
}

function backlogRow (v, c) {
  const lists = readLists(v.ydoc)
  const list = lists.find((l) => l.id === c.list) || lists[0]
  const row = el('li', {
    class: `backlog-row${isFinished(v.ydoc, c) ? ' done' : ''}`,
    tabindex: '0',
    draggable: v.writable ? 'true' : null,
    'data-card': c.id,
    onclick: () => v.openCard(c.id),
    onkeydown: (e) => { if (e.key === 'Enter') v.openCard(c.id) },
    ondragstart: (e) => { e.dataTransfer.setData(SPRINT_DRAG, c.id); e.dataTransfer.effectAllowed = 'move'; row.classList.add('dragging') },
    ondragend: () => row.classList.remove('dragging')
  },
  typeMark(v.ydoc, c) || el('span', { class: 'issue-type' }), // (in line with those that have one)
  el('span', { class: 'issue-key' }, issueKey(v.ydoc, c) || ''),
  el('span', { class: 'backlog-title' }, c.title || $t('Untitled task')),
  epicChip(v, c),
  dueChip(c),
  el('span', { class: 'chip state' }, list?.name || ''),
  priorityChip(c),
  whoChip(v, c),
  el('span', { class: 'chip points' }, c.estimate != null ? String(c.estimate) : '–'))
  return row
}

function wireSprintDrop (v, box, sprintId) {
  box.addEventListener('dragover', (e) => {
    if (!e.dataTransfer.types.includes(SPRINT_DRAG)) return
    e.preventDefault()
    box.classList.add('drop-over')
  })
  box.addEventListener('dragleave', (e) => { if (!box.contains(e.relatedTarget)) box.classList.remove('drop-over') })
  box.addEventListener('drop', (e) => {
    box.classList.remove('drop-over')
    const id = e.dataTransfer.getData(SPRINT_DRAG)
    if (!id) return
    e.preventDefault()
    const before = [...box.querySelectorAll('.backlog-row:not(.dragging)')].find((n) => { const r = n.getBoundingClientRect(); return e.clientY < r.top + r.height / 2 })?.dataset.card || null
    if (before !== id) moveToSprint(v.ydoc, id, sprintId, before)
  })
}

function sprintMenu (v, anchor, sprint) {
  openMenu(anchor, [
    { label: $t('Edit…'), onSelect: () => sprintDialog(v, sprint) },
    { sep: true },
    { label: $t('Delete sprint'), danger: true, hint: $t('Its tasks move back to the backlog'), onSelect: () => deleteSprint(v.ydoc, sprint.id) }
  ], { label: $t('Sprint options') })
}

// A new sprint, or one's name, goal and dates; starting it, too.
async function sprintDialog (v, sprint, { starting = false } = {}) {
  const start = sprint?.start || (starting ? dayOf() : '')
  const end = sprint?.end || (starting ? addDays(start, 13) : '')
  const field = (label, input) => el('label', { class: 'field' }, el('span', {}, label), input)
  const res = await dialog({
    title: starting ? $t('Start {name}', { name: sprint.name }) : sprint ? $t('Edit sprint') : $t('Plan a sprint'),
    fields: [
      field($t('Name'), el('input', { name: 'name', value: sprint?.name || '', placeholder: $t('Named automatically if left empty') })),
      field($t('Goal'), el('input', { name: 'goal', value: sprint?.goal || '', placeholder: $t('Sprint goal') })),
      el('div', { class: 'field-row' }, field($t('Starts'), el('input', { type: 'date', name: 'start', value: start })), field($t('Ends'), el('input', { type: 'date', name: 'end', value: end })))
    ],
    confirm: starting ? $t('Start sprint') : sprint ? $t('Save') : $t('Plan sprint'),
    validate: (d) => (d.start && d.end && d.end < d.start ? $t('The end date must be after the start date.') : starting && (!d.start || !d.end) ? $t('An active sprint needs dates.') : null)
  })
  if (!res) return
  const { name, goal, start: s, end: e } = res.data
  try {
    const id = sprint?.id || addSprint(v.ydoc, { name: name.trim() || null, goal, start: s, end: e })
    if (sprint) updateSprint(v.ydoc, id, { name, goal, start: s, end: e })
    if (starting) startSprint(v.ydoc, id, { start: s, end: e })
  } catch (err) { toast(err.message) }
}

// Ending a sprint starts the next one with what's left, unless it's told
// otherwise: nobody has to have planned it.
async function completeDialog (v, sprint) {
  const t = sprintTotals(v.ydoc, sprint.id)
  const open = t.cards - t.done
  const planned = readSprints(v.ydoc).filter((s) => s.state === 'future')
  const others = activeSprints(v.ydoc).filter((s) => s.id !== sprint.id)
  const select = el('select', { name: 'to' }, ...planned.map((s) => el('option', { value: s.id }, s.name)), el('option', { value: 'new' }, $t('A new sprint')), ...others.map((s) => el('option', { value: s.id }, $t('{name} (active)', { name: s.name }))), el('option', { value: '' }, $t('The backlog')))
  const start = el('input', { type: 'checkbox', name: 'start', checked: true })
  const startRow = el('label', { class: 'check' }, start, $t('Start it today'))
  select.addEventListener('change', () => { startRow.hidden = !select.value || others.some((s) => s.id === select.value) })
  const res = await dialog({
    title: $t('Complete {name}', { name: sprint.name }),
    body: $t('{done} of {cards, plural, one {# task} other {# tasks}} done{hasPoints, select, true { ({donePoints} of {points} points)} other {}}.', { done: t.done, cards: t.cards, donePoints: t.points ? t.donePoints : '', points: t.points ? t.points : '', hasPoints: Boolean(t.points) }),
    fields: [el('label', { class: 'field' }, el('span', {}, open ? $t('Move the {open} that {open, plural, one {isn’t} other {aren’t}} done {open, plural, one {moves} other {move}} to', { open }) : $t('Next')), select), startRow],
    confirm: $t('Complete sprint')
  })
  if (!res) return
  const { next } = nextSprint(v.ydoc, sprint.id, { to: select.value || null, start: start.checked && !startRow.hidden })
  if (v.only.sprint === sprint.id) v.only.sprint = null
  const name = readSprints(v.ydoc).find((s) => s.id === next)?.name
  toast(open ? $t('{name} completed. {n, plural, one {# task} other {# tasks}} moved to {to}.', { name: sprint.name, n: open, to: name || $t('the backlog') }) : $t('{name} completed', { name: sprint.name }))
}

// ---- toolbar ---------------------------------------------------------------------

function setLayout (v, layout) {
  v.layout = layout
  if (v.room === 'tasks') try { localStorage.setItem(VIEW_KEY, layout) } catch {}
  render(v)
  for (let n = v.main; n; n = n.parentElement) if (n.scrollTop || n.scrollLeft) n.scrollTo(0, 0) // (each starts at its start)
}

function renderToolbar (v) {
  const segments = el('div', { class: 'segments tasks-layouts', role: 'group', 'aria-label': $t('View') }, ...Object.entries(LAYOUTS[v.room]).map(([k, name]) => el('button', { type: 'button', 'data-layout': k, onclick: () => setLayout(v, k) }, name)))
  const filter = el('input', { type: 'search', class: 'tasks-filter', placeholder: $t('Find'), 'aria-label': $t('Show only tasks with these words'), value: v.only.text, oninput: (e) => { v.only.text = e.target.value.trim(); render(v) }, onkeydown: (e) => { if (e.key === 'Escape') { e.target.value = ''; v.only.text = ''; render(v) } } })
  const group = el('select', { class: 'tool-select tasks-group', 'aria-label': $t('Group the board'), onchange: (e) => { v.group = e.target.value; render(v) } }, ...Object.entries(GROUPS).map(([k, name]) => el('option', { value: k, selected: k === v.group || null }, name)))
  setToolbar(toolbarGroups([
    [segments], [el('button', { type: 'button', class: 'btn btn-quiet tasks-narrow', onclick: (e) => projectFilter(v, e.currentTarget) }, $t('Filter')), filter, group],
    [toolButton('more', $t('More'), icons.more, (b) => moreMenu(v, b))]
  ]))
}

function moreMenu (v, anchor) {
  openMenu(anchor, [
    { label: $t('Hide done tasks'), checked: v.hideDone, onSelect: () => { v.hideDone = !v.hideDone; render(v) } },
    v.writable && v.room === 'tasks' ? { label: $t('Add a list'), onSelect: () => { setLayout(v, 'board'); const id = addList(v.ydoc, $t('New list')); requestAnimationFrame(() => renameInline(v, { id, name: $t('New list') })) } } : null,
    v.writable ? { label: $t('Numbers, fields and types…'), onSelect: () => setupDialog(v) } : null,
    v.writable ? { sep: true } : null,
    v.writable ? { label: $t('Undo'), hint: $t('Ctrl or ⌘ Z'), onSelect: () => v.undo.undo() } : null,
    v.writable ? { label: $t('Redo'), onSelect: () => v.undo.redo() } : null
  ].filter(Boolean), { align: 'end', label: $t('More') })
}

function syncToolbar (v) {
  for (const b of document.querySelectorAll('.tasks-layouts [data-layout]')) b.setAttribute('aria-pressed', String(b.dataset.layout === v.layout))
  const group = $('.tasks-group')
  if (group) { group.hidden = v.layout !== 'board'; group.value = v.group }
  const narrow = $('.tasks-narrow')
  if (narrow) narrow.textContent = filterLabel(v.only)
  const words = $('#toolbar .tasks-filter')
  if (words && words !== document.activeElement) words.value = v.only.text
}
