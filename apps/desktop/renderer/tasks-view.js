// A project's Tasks and Sprints rooms (project-view.js): a board, a
// checklist, a table and a timeline in the one, a backlog and reports in
// the other, all of the same tasks; and a panel for the one that's open. Everything edits the file's Y.Doc through @commonplace/tasks.

import * as Y from 'yjs'
import {
  readLists, cardsIn, readCard, addList, renameList, limitList, deleteList, moveList, updateCard,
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
import { allLabels } from '@commonplace/tasks/parts'
import { addDays, dayOf, daysBetween } from '@commonplace/tasks/days'
import { META } from '@commonplace/core/container'
import { $, el, openMenu, confirmAction, promptText, toast, dialog } from './ui.js'
import { state } from './state.js'
import { toolButton, toolbarGroups, setToolbar, press } from './toolbar.js'
import { countBy, badges } from './comment-marks.js'
import { contacts } from './people.js'
import { allCardsOf, cardsOf, chips, dueChip, epicChip, isWork, memberNames, moveChecked, picked, planned, priorityChip, PRIORITY_MARK, some, sprintsOn, typeMark, whoChip } from './task-common.js'
import { BoardUndo } from './task-cards.js'
import { writeTask } from './task-entry.js'
import { drawPanel } from './task-panel.js'
import { table } from './task-table.js'
import { timelineView, reports } from './task-plans.js'
import { treeView } from './task-tree.js'
import { filterLabel, projectFilter, saveView, viewRows } from './task-views.js'
import { setupDialog, workflowDialog } from './task-setup.js'

const ICON = {
  addList: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><rect x="2" y="2.5" width="7" height="11" rx="1"/><path d="M12.5 6v5M10 8.5h5"/></svg>',
  project: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.8M8 12.4v1.8M1.8 8h1.8M12.4 8h1.8M3.6 3.6l1.3 1.3M11.1 11.1l1.3 1.3M3.6 12.4l1.3-1.3M11.1 4.9l1.3-1.3"/></svg>',
  hideDone: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="2.5" width="11" height="11" rx="2"/><path d="m5 8 2 2 4-4"/><path d="M2 14 14 2"/></svg>',
  undo: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4 2 7l3 3"/><path d="M2.5 7H10a3.5 3.5 0 0 1 0 7H7"/></svg>',
  redo: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="m11 4 3 3-3 3"/><path d="M13.5 7H6a3.5 3.5 0 0 0 0 7h3"/></svg>'
}
const VIEW_KEY = 'commonplace.tasksView'
const LAYOUTS = {
  tasks: { board: 'Board', list: 'Checklist', table: 'Table', timeline: 'Timeline', tree: 'Tree' },
  sprints: { backlog: 'Backlog', reports: 'Reports' }
}
const GROUPS = { none: 'No groups', person: 'By person', epic: 'By epic', priority: 'By priority' }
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
    open: null, // card id in the panel
    undo: new BoardUndo(o.ydoc)
  }
  v.main = el('div', { class: 'tasks-main' })
  v.panel = el('aside', { class: 'card-panel', hidden: true, 'aria-label': 'Task' })
  v.root = el('div', { class: 'tasks-app' }, v.main, v.panel)
  v.margin = el('nav', { class: 'tasks-nav', 'aria-label': 'Sprints, epics and people' })
  v.openCard = (id) => openCard(v, id)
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
  o.awareness.on('change', schedule)
  const onKey = (e) => {
    if (!v.shown || !v.writable || e.target.closest?.('input, textarea, select, [contenteditable]')) return
    const mod = e.metaKey || e.ctrlKey
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? v.undo.redo() : v.undo.undo() }
    if (e.key === 'Escape' && v.open) openCard(v, null)
  }
  document.addEventListener('keydown', onKey)
  v.destroy = () => {
    cancelAnimationFrame(frame)
    roots.forEach((r) => r.unobserveDeep(schedule))
    cardMap(o.ydoc).unobserve(renumber)
    clearTimeout(numbering)
    o.awareness.off('change', schedule)
    document.removeEventListener('keydown', onKey)
    v.undo.destroy()
  }

  return {
    focus: () => {},
    // room: 'tasks', 'sprints', or null when neither's shown. card: one to
    // open; only: what to narrow the tasks to.
    show (room, { card = null, only = null } = {}) {
      v.shown = Boolean(room)
      if (!room) return
      if (room !== v.room) { v.last[v.room] = v.layout; v.room = room; v.layout = v.last[room] }
      if (only) { v.only = { ...NOTHING, ...only }; v.view = null; v.layout = 'list' }
      renderToolbar(v)
      render(v)
      if (card && readCard(o.ydoc, card)) openCard(v, card)
    },
    margin: { element: v.margin },
    setEditable (writable) { if (writable !== v.writable) { v.writable = writable; if (v.shown) render(v) } },
    notes () {
      const { total, done } = counts(v.ydoc)
      return [{ text: total ? `${done} of ${total} done` : 'No tasks yet' }]
    },
    preview (update) {
      const ydoc = new Y.Doc()
      Y.applyUpdate(ydoc, update)
      if (cardsDoc(v.ydoc) !== v.ydoc) keepCards(ydoc, cardsDoc(v.ydoc)) // (a project's tasks have histories of their own)
      v.root.hidden = true
      const shown = el('div', { class: 'tasks-app' }, el('div', { class: 'tasks-main' }, board({ ...v, known: {}, ydoc, writable: false, open: null, group: 'none', only: { ...NOTHING }, preview: true })))
      into.append(shown)
      return { title: ydoc.getMap(META).get('title') || '', close () { shown.remove(); ydoc.destroy(); v.root.hidden = false } }
    },
    async exportPayload () { return { payload: { names: memberNames(v) } } },
    comments: {
      current: () => { const c = v.open && readCard(v.ydoc, v.open); return c ? { anchor: { kind: 'card', id: c.id }, label: `“${c.title || 'Untitled task'}”` } : null },
      label: (a) => { const c = readCard(v.ydoc, a.id); return c ? `Task “${c.title || 'Untitled task'}”` : null },
      reveal: (a) => { if (readCard(v.ydoc, a.id)) openCard(v, a.id) },
      mark: (threads) => { v.commentCounts = countBy(threads, 'card'); badges(v.main, '.task-card[data-card]', 'data-card', v.commentCounts) }
    },
    exportFormats: { csv: 'Spreadsheet (.csv)', md: 'Checklist (.md)' },
    exportHints: { csv: 'One row per task; opens in commonSheets and Excel', md: 'A Markdown checklist, one section per list' },
    destroy: () => v.destroy()
  }
}

const loadLayout = () => { try { const l = localStorage.getItem(VIEW_KEY); return Object.hasOwn(LAYOUTS.tasks, l) ? l : 'board' } catch { return 'board' } }

// Who else has which card open (for a colored outline and their name).
function peersOn (v) {
  const out = new Map()
  for (const [clientId, s] of v.o.awareness.getStates()) {
    if (clientId === v.ydoc.clientID || !s.user || !s.card) continue
    out.set(s.card, s.user)
  }
  return out
}

// ---- the margin: sprints, epics and people ----------------------------------------

function drawMargin (v) {
  const ydoc = v.ydoc
  const pick = (key, value) => { v.only[key] = v.only[key] === value ? null : value; render(v) }
  const bar = (done, total) => el('span', { class: 'epic-bar', style: `--done:${total ? done / total : 0}`, 'aria-hidden': 'true' })
  const row = (label, count, { on, run, title, extra } = {}) => el('li', {},
    el('button', { type: 'button', class: 'nav-row', 'aria-pressed': on ? 'true' : null, title: title || label, onclick: run },
      el('span', { class: 'nav-row-label' }, label), count != null ? el('span', { class: 'nav-row-count' }, count) : null, extra || null))
  const group = (title, items, empty) => el('section', { class: 'nav-group' },
    el('p', { class: 'margin-heading' }, title),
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
    return row(s.name, `${t.done}/${t.cards}`, { on: v.room === 'tasks' && v.only.sprint === s.id, run: () => toSprint(s.id), title: `${s.name}${s.state === 'active' ? ' (going now)' : ''}`, extra: s.state === 'active' ? el('span', { class: 'sprint-now' }, 'now') : null })
  })
  const backlogCount = sprintCards(ydoc, null).length
  if (sprints.length) sprintRows.push(row('Backlog', String(backlogCount), { on: v.room === 'tasks' && v.only.sprint === 'none', run: () => toSprint(null) }))

  const epicRows = epics(ydoc).map((e) => {
    const p = epicProgress(ydoc, e.id)
    return row(e.title || 'Untitled epic', `${p.done}/${p.total}`, { on: v.only.epic === e.id, run: () => pick('epic', e.id), title: `Show only “${e.title || 'Untitled epic'}”`, extra: bar(p.done, p.total) })
  })

  const who = (id) => (id === state.me.userId ? 'me' : id)
  const names = memberNames(v)
  const assigned = {}
  for (const c of allCardsOf(v)) if (isWork(c) && !isFinished(ydoc, c)) assigned[c.assignee || 'nobody'] = (assigned[c.assignee || 'nobody'] || 0) + 1
  const people = Object.entries(names).sort(([a], [b]) => (a === state.me.userId ? -1 : b === state.me.userId ? 1 : 0))
  const peopleRows = people.map(([id, name]) => row(id === state.me.userId ? `${name} (you)` : name, String(assigned[id] || 0), { on: v.only.person === who(id), run: () => pick('person', who(id)), title: `Show only what ${id === state.me.userId ? 'you have' : `${name} has`}` }))
  if (assigned.nobody) peopleRows.push(row('Nobody yet', String(assigned.nobody), { on: v.only.person === 'nobody', run: () => pick('person', 'nobody'), title: 'Show only unassigned tasks' }))

  const labelRows = allLabels(allCardsOf(v)).slice(0, 20).map((l) => row(l.name, String(l.n), { on: v.only.label === l.name.toLowerCase(), run: () => pick('label', l.name.toLowerCase()), title: `Show only what’s labelled ${l.name}` }))

  const views = viewRows(v)
  v.margin.replaceChildren(...[
    isNarrowed(v.only) ? el('div', { class: 'nav-clear' },
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => { v.only = { ...NOTHING }; v.view = null; render(v) } }, 'Show every task'),
      v.writable && !v.view ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => saveView(v) }, 'Save as a view…') : null,
      v.only.epic && readCard(ydoc, v.only.epic) ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => openCard(v, v.only.epic) }, 'Open the epic') : null) : null,
    views.length ? group('Views', views) : null,
    sprints.length ? group('Sprints', sprintRows) : null,
    planned(v) ? group('Epics', epicRows, 'Epics group tasks toward something bigger. Paste a list with tasks indented under a line, or choose Epic as a task’s type.') : null,
    group('People', peopleRows),
    labelRows.length ? group('Labels', labelRows) : null
  ].filter(Boolean))
}

// ---- drawing ---------------------------------------------------------------------

function render (v) {
  v.known = {}
  if (v.open && !readCard(v.ydoc, v.open)) openCard(v, null)
  const scroll = v.main.firstChild?.scrollLeft || 0
  const top = v.main.scrollTop
  // Don't redraw under someone typing a new card's title or a list name.
  if (v.main.contains(document.activeElement) && document.activeElement.matches('input:not([type=checkbox])')) return
  const draw = { list: checklist, backlog, table, timeline: timelineView, tree: treeView, reports }[v.layout] || board
  v.main.dataset.layout = v.layout
  v.main.replaceChildren(draw(v))
  if (v.main.firstChild && v.layout !== 'timeline') v.main.firstChild.scrollLeft = scroll
  v.main.scrollTop = top
  drawPanel(v)
  drawMargin(v)
  syncToolbar(v)
  badges(v.main, '.task-card[data-card]', 'data-card', v.commentCounts)
}

// The groups a board can be split into, each with what a task dropped or
// written there becomes: [{ name, has, gives }].
function lanes (v, cards) {
  const names = memberNames(v)
  if (v.group === 'person') return [...Object.entries(names).map(([id, name]) => ({ name, has: (c) => c.assignee === id, gives: { assignee: id } })), { name: 'Nobody yet', has: (c) => !names[c.assignee], gives: { assignee: null } }].filter((l) => cards.some(l.has))
  if (v.group === 'epic') { const all = epics(v.ydoc); return [...all.map((e) => ({ name: e.title || 'Untitled epic', has: (c) => c.epic === e.id, gives: { epic: e.id } })), { name: 'In no epic', has: (c) => !all.some((e) => e.id === c.epic), gives: { epic: null } }].filter((l) => cards.some(l.has)) }
  if (v.group === 'priority') return [...PRIORITIES.map((p) => ({ name: PRIORITY_MARK[p][1], has: (c) => c.priority === p, gives: { priority: p } })), { name: 'No priority', has: (c) => !PRIORITIES.includes(c.priority), gives: { priority: null } }].filter((l) => cards.some(l.has))
  return []
}

function board (v) {
  const peers = v.preview ? new Map() : peersOn(v)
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
    const column = el('section', { class: 'board-list', 'aria-label': `${l.name || 'Untitled list'}${lane ? `, ${lane.name}` : ''}` },
      lane && !lane.first ? null : el('header', { class: 'list-head' },
        el('h2', { class: 'list-name', ondblclick: () => v.writable && renameInline(v, l) }, l.name || 'Untitled list'),
        el('span', { class: `list-count${l.limit && now > l.limit ? ' over' : ''}`, title: l.limit ? `${now} of ${l.limit} at most` : null }, l.limit ? `${now}/${l.limit}` : String(lane ? now : cards.length)),
        v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon', title: 'List options', 'aria-label': `Options for ${l.name}`, onclick: (e) => listMenu(v, e.currentTarget, l) }, '⋯') : null),
      el('div', { class: 'list-cards' }, ...some(v, `${l.id} ${lane?.name || ''}`, cards, (c) => cardNode(v, c, peers.get(c.id)))),
      v.writable ? el('button', { type: 'button', class: 'add-card', onclick: (e) => newTask(v, e.currentTarget, l.id, () => ({ ...(sprint ? { sprint: sprint.id } : {}), ...lane?.gives })) }, lane ? '+' : '+ Add a task') : null)
    if (v.writable) wireDrop(v, column, l.id, lane?.gives)
    return column
  })
  const rows = lanes(v, all.filter(shown))
  if (rows[0]) rows[0].first = true
  const boardEl = rows.length
    ? el('div', { class: 'lanes' }, ...rows.map((lane) => el('section', { class: 'lane' }, el('h3', { class: 'lane-name' }, lane.name, el('span', { class: 'list-count' }, String(all.filter((c) => shown(c) && lane.has(c)).length))), el('div', { class: 'board' }, ...columns(lane)))))
    : el('div', { class: 'board' }, ...columns(),
      v.writable ? el('button', { type: 'button', class: 'add-list', onclick: () => { const id = addList(v.ydoc, 'New list'); requestAnimationFrame(() => renameInline(v, { id, name: 'New list' })) } }, '+ Add a list') : null)
  if (!sprint) return boardEl
  const pick = going.length > 1 && !v.preview
    ? el('div', { class: 'segments', role: 'group', 'aria-label': 'Sprint' }, ...[[null, 'All running'], ...going.map((s) => [s.id, s.name])].map(([id, name]) => el('button', { type: 'button', 'aria-pressed': String((v.only.sprint || null) === id), onclick: () => { v.only.sprint = id; render(v) } }, name)))
    : null
  if (pick && !chosen) return el('div', { class: 'sprint-board' }, el('header', { class: 'sprint-bar' }, pick), boardEl)
  const t = sprintTotals(v.ydoc, sprint.id)
  return el('div', { class: 'sprint-board' },
    el('header', { class: 'sprint-bar' },
      pick || el('strong', {}, sprint.name),
      el('span', {}, `${sprint.start ? dateLabel(sprint.start) : ''} – ${sprint.end ? dateLabel(sprint.end) : ''}${sprint.end ? ` · ${daysLeft(sprint.end)}` : ''}`),
      el('span', {}, `${t.done} of ${t.cards} done${t.points ? ` · ${t.donePoints} of ${t.points} points` : ''}`),
      sprint.goal ? el('em', {}, sprint.goal) : null,
      v.writable && sprint.state === 'active' ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => completeDialog(v, sprint) }, 'Complete sprint') : null),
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

const dateLabel = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
function daysLeft (iso) {
  const days = daysBetween(dayOf(), iso)
  return days > 1 ? `${days} days left` : days === 1 ? '1 day left' : days === 0 ? 'ends today' : `ended ${-days} day${days === -1 ? '' : 's'} ago`
}

function cardNode (v, c, peer) {
  const node = el('article', {
    class: `task-card${c.done ? ' done' : ''}${v.open === c.id ? ' open' : ''}${peer ? ' peer' : ''}`,
    style: peer ? `--peer:${peer.color}` : null,
    'data-peer': peer?.name || null,
    tabindex: '0',
    draggable: v.writable ? 'true' : null,
    'data-card': c.id,
    onclick: (e) => { if (!e.target.closest('input')) openCard(v, c.id) },
    onkeydown: (e) => { if (e.key === 'Enter') openCard(v, c.id) },
    ondragstart: (e) => { e.dataTransfer.setData(DRAG, c.id); e.dataTransfer.effectAllowed = 'move'; node.classList.add('dragging') },
    ondragend: () => node.classList.remove('dragging')
  },
  el('input', { type: 'checkbox', class: 'task-check', checked: c.done || null, disabled: !v.writable || null, 'aria-label': c.done ? 'Mark not done' : 'Mark done', onchange: (e) => updateCard(v.ydoc, c.id, { done: e.target.checked }) }),
  el('div', { class: 'task-body' },
    issueLine(v, c),
    el('p', { class: 'task-title' }, c.title || 'Untitled task'),
    chips(v, c)))
  return node
}

// An issue's key and type, above its title (only on a board with issue keys).
function issueLine (v, c) {
  const key = issueKey(v.ydoc, c)
  if (!key) return null
  return el('p', { class: 'issue-line' },
    typeMark(v.ydoc, c),
    el('span', { class: 'issue-key' }, key))
}

function checklist (v) {
  const peers = peersOn(v)
  return el('div', { class: 'checklist' }, ...readLists(v.ydoc).map((l) => el('section', { class: 'check-group', 'aria-label': l.name || 'Untitled list' },
    el('h2', { class: 'list-name' }, l.name || 'Untitled list', el('span', { class: 'list-count' }, String(cardsOf(v, l.id).length))),
    ...some(v, l.id, cardsOf(v, l.id).filter((c) => (!v.hideDone || !c.done) && picked(v, c)), (c) => cardNode(v, c, peers.get(c.id))),
    v.writable ? el('button', { type: 'button', class: 'add-card', onclick: (e) => newTask(v, e.currentTarget, l.id) }, '+ Add a task') : null)))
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
  const input = el('input', { class: 'list-name-input', value: l.name, 'aria-label': 'List name' })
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
    { label: 'Rename', onSelect: () => renameInline(v, l) },
    { label: 'Move left', disabled: i === 0, onSelect: () => moveList(v.ydoc, l.id, -1) },
    { label: 'Move right', disabled: i === lists.length - 1, onSelect: () => moveList(v.ydoc, l.id, 1) },
    projectKey(v.ydoc) ? { label: 'What can follow…', hint: 'The lists a task here may move to', onSelect: () => workflowDialog(v, l) } : null,
    { label: l.limit ? `At most ${l.limit} at once…` : 'Set a limit…', hint: 'Marked when more than this many are here at once', onSelect: async () => { const n = await promptText({ title: `How many tasks “${l.name}” should hold`, label: 'At most', value: String(l.limit || ''), placeholder: 'A number, or 0 for no limit' }); if (n) limitList(v.ydoc, l.id, n) } },
    { label: 'Add a list after', onSelect: () => { const id = addList(v.ydoc, 'New list', { after: l.id }); requestAnimationFrame(() => renameInline(v, { id, name: 'New list' })) } },
    { sep: true },
    {
      label: 'Delete list',
      danger: true,
      onSelect: async () => {
        const n = cardsIn(v.ydoc, l.id).length
        const other = lists.find((x) => x.id !== l.id)
        if (n && !(await confirmAction({ title: `Delete “${l.name}”?`, body: other ? `Its ${n} task${n === 1 ? '' : 's'} move to “${other.name}”.` : `Its ${n} task${n === 1 ? '' : 's'} are deleted too.`, confirm: 'Delete list' }))) return
        deleteList(v.ydoc, l.id)
      }
    }
  ].filter(Boolean), { label: 'List options' })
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
        el('h2', {}, sprint.name, sprint.state === 'active' ? el('span', { class: 'sprint-now' }, 'now') : null),
        el('span', { class: 'sprint-dates' }, sprint.start || sprint.end ? `${sprint.start ? dateLabel(sprint.start) : '…'} – ${sprint.end ? dateLabel(sprint.end) : '…'}` : 'No dates yet'),
        el('span', { class: 'list-count' }, `${t.cards} task${t.cards === 1 ? '' : 's'}${t.points ? ` · ${t.points} point${t.points === 1 ? '' : 's'}` : ''}`),
        v.writable ? (sprint.state === 'active'
          ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => completeDialog(v, sprint) }, 'Complete')
          : el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => sprintDialog(v, sprint, { starting: true }) }, 'Start')) : null,
        v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': `Options for ${sprint.name}`, onclick: (e) => sprintMenu(v, e.currentTarget, sprint) }, '⋯') : null)
      : el('header', { class: 'sprint-head' }, el('h2', {}, 'Backlog'), el('span', { class: 'list-count' }, `${t.cards} task${t.cards === 1 ? '' : 's'}${t.points ? ` · ${t.points} point${t.points === 1 ? '' : 's'}` : ''}`))
    const box = el('section', { class: `sprint-section${sprint?.state === 'active' ? ' active' : ''}`, 'aria-label': sprint?.name || 'Backlog' },
      head,
      sprint?.goal ? el('p', { class: 'sprint-goal' }, sprint.goal) : null,
      el('ol', { class: 'backlog-rows' }, ...some(v, `sprint ${id}`, cards, (c) => backlogRow(v, c))),
      !cards.length ? el('p', { class: 'fineprint-plain backlog-empty' }, sprint ? 'Drag tasks here to plan this sprint.' : 'Nothing waiting.') : null,
      v.writable ? el('button', { type: 'button', class: 'add-card', onclick: (e) => newTask(v, e.currentTarget, null, () => ({ sprint: id })) }, '+ Add a task') : null)
    if (v.writable) wireSprintDrop(v, box, id)
    return box
  }
  return el('div', { class: 'backlog' },
    el('div', { class: 'backlog-main' },
      ...sprints.map(section),
      v.writable ? el('button', { type: 'button', class: 'btn btn-quiet backlog-add-sprint', onclick: () => sprintDialog(v, null) }, sprints.length ? '+ Plan another' : '+ Plan a sprint') : null,
      section(null),
      closed.length ? el('details', { class: 'sprints-closed' }, el('summary', {}, `${closed.length} completed sprint${closed.length === 1 ? '' : 's'}`),
        el('ul', {}, ...closed.map((s) => el('li', {}, el('strong', {}, s.name), ` · ${s.start ? dateLabel(s.start) : ''} – ${s.end ? dateLabel(s.end) : ''} · ${s.finished ?? 0} done${s.points ? `, ${s.points} points` : ''}`)))) : null))
}

function backlogRow (v, c) {
  const lists = readLists(v.ydoc)
  const list = lists.find((l) => l.id === c.list) || lists[0]
  const row = el('li', {
    class: `backlog-row${isFinished(v.ydoc, c) ? ' done' : ''}${v.open === c.id ? ' open' : ''}`,
    tabindex: '0',
    draggable: v.writable ? 'true' : null,
    'data-card': c.id,
    onclick: () => openCard(v, c.id),
    onkeydown: (e) => { if (e.key === 'Enter') openCard(v, c.id) },
    ondragstart: (e) => { e.dataTransfer.setData(SPRINT_DRAG, c.id); e.dataTransfer.effectAllowed = 'move'; row.classList.add('dragging') },
    ondragend: () => row.classList.remove('dragging')
  },
  typeMark(v.ydoc, c) || el('span', { class: 'issue-type' }), // (in line with those that have one)
  el('span', { class: 'issue-key' }, issueKey(v.ydoc, c) || ''),
  el('span', { class: 'backlog-title' }, c.title || 'Untitled task'),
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
    { label: 'Edit…', onSelect: () => sprintDialog(v, sprint) },
    { sep: true },
    { label: 'Delete sprint', danger: true, hint: 'Its tasks go back to the backlog', onSelect: () => deleteSprint(v.ydoc, sprint.id) }
  ], { label: 'Sprint options' })
}

// A new sprint, or one's name, goal and dates; starting it, too.
async function sprintDialog (v, sprint, { starting = false } = {}) {
  const start = sprint?.start || (starting ? dayOf() : '')
  const end = sprint?.end || (starting ? addDays(start, 13) : '')
  const field = (label, input) => el('label', { class: 'field' }, el('span', {}, label), input)
  const res = await dialog({
    title: starting ? `Start ${sprint.name}` : sprint ? 'Edit sprint' : 'Plan a sprint',
    fields: [
      field('Name', el('input', { name: 'name', value: sprint?.name || '', placeholder: 'Named for you if left empty' })),
      field('Goal', el('input', { name: 'goal', value: sprint?.goal || '', placeholder: 'What this sprint is for' })),
      el('div', { class: 'field-row' }, field('Starts', el('input', { type: 'date', name: 'start', value: start })), field('Ends', el('input', { type: 'date', name: 'end', value: end })))
    ],
    confirm: starting ? 'Start sprint' : sprint ? 'Save' : 'Plan sprint',
    validate: (d) => (d.start && d.end && d.end < d.start ? 'A sprint ends after it starts.' : starting && (!d.start || !d.end) ? 'A sprint that’s going needs dates.' : null)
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
  const select = el('select', { name: 'to' }, ...planned.map((s) => el('option', { value: s.id }, s.name)), el('option', { value: 'new' }, 'A new sprint'), ...others.map((s) => el('option', { value: s.id }, `${s.name} (going now)`)), el('option', { value: '' }, 'The backlog'))
  const start = el('input', { type: 'checkbox', name: 'start', checked: true })
  const startRow = el('label', { class: 'check' }, start, 'Start it today')
  select.addEventListener('change', () => { startRow.hidden = !select.value || others.some((s) => s.id === select.value) })
  const res = await dialog({
    title: `Complete ${sprint.name}`,
    body: `${t.done} of ${t.cards} task${t.cards === 1 ? '' : 's'} done${t.points ? ` (${t.donePoints} of ${t.points} points)` : ''}.`,
    fields: [el('label', { class: 'field' }, el('span', {}, open ? `The ${open} that ${open === 1 ? 'isn’t' : 'aren’t'} done ${open === 1 ? 'moves' : 'move'} to` : 'Next'), select), startRow],
    confirm: 'Complete sprint'
  })
  if (!res) return
  const { next } = nextSprint(v.ydoc, sprint.id, { to: select.value || null, start: start.checked && !startRow.hidden })
  if (v.only.sprint === sprint.id) v.only.sprint = null
  const name = readSprints(v.ydoc).find((s) => s.id === next)?.name
  toast(open ? `${sprint.name} completed; ${open} moved to ${name || 'the backlog'}` : `${sprint.name} completed`)
}

// ---- the card panel ---------------------------------------------------------------

function openCard (v, id) {
  v.open = id
  v.o.awareness.setLocalStateField('card', id)
  render(v)
  if (id) requestAnimationFrame(() => { const t = v.panel.querySelector('.panel-title'); if (t && !t.value) t.focus() })
}

// ---- toolbar ---------------------------------------------------------------------

function setLayout (v, layout) {
  v.layout = layout
  if (v.room === 'tasks') try { localStorage.setItem(VIEW_KEY, layout) } catch {}
  render(v)
  for (let n = v.main; n; n = n.parentElement) if (n.scrollTop || n.scrollLeft) n.scrollTo(0, 0) // (each starts at its start)
}

function renderToolbar (v) {
  const segments = el('div', { class: 'segments tasks-layouts', role: 'group', 'aria-label': 'View' }, ...Object.entries(LAYOUTS[v.room]).map(([k, name]) => el('button', { type: 'button', 'data-layout': k, onclick: () => setLayout(v, k) }, name)))
  const filter = el('input', { type: 'search', class: 'tasks-filter', placeholder: 'Find', 'aria-label': 'Show only tasks with these words', value: v.only.text, oninput: (e) => { v.only.text = e.target.value.trim(); render(v) }, onkeydown: (e) => { if (e.key === 'Escape') { e.target.value = ''; v.only.text = ''; render(v) } } })
  const group = el('select', { class: 'tool-select tasks-group', 'aria-label': 'Group the board', onchange: (e) => { v.group = e.target.value; render(v) } }, ...Object.entries(GROUPS).map(([k, name]) => el('option', { value: k, selected: k === v.group || null }, name)))
  setToolbar(toolbarGroups([
    [segments], [el('button', { type: 'button', class: 'btn btn-quiet tasks-narrow', onclick: (e) => projectFilter(v, e.currentTarget) }, 'Filter'), filter, group],
    [toolButton('hideDone', 'Hide done tasks', ICON.hideDone, () => { v.hideDone = !v.hideDone; render(v) }),
      v.room !== 'tasks' ? null : toolButton('addList', 'Add a list', ICON.addList, () => { setLayout(v, 'board'); const id = addList(v.ydoc, 'New list'); requestAnimationFrame(() => renameInline(v, { id, name: 'New list' })) }),
      toolButton('project', 'Numbers, fields and types', ICON.project, () => setupDialog(v))].filter(Boolean),
    [toolButton('undo', 'Undo', ICON.undo, () => v.undo.undo(), { key: 'Mod-Z' }), toolButton('redo', 'Redo', ICON.redo, () => v.undo.redo(), { key: 'Mod-Shift-Z' })]
  ]))
}

function syncToolbar (v) {
  for (const b of document.querySelectorAll('.tasks-layouts [data-layout]')) b.setAttribute('aria-pressed', String(b.dataset.layout === v.layout))
  const group = $('.tasks-group')
  if (group) { group.hidden = v.layout !== 'board'; group.value = v.group }
  const narrow = $('.tasks-narrow')
  if (narrow) narrow.textContent = filterLabel(v.only)
  const words = $('#toolbar .tasks-filter')
  if (words && words !== document.activeElement) words.value = v.only.text
  press('hideDone', v.hideDone)
}
