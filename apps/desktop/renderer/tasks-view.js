// commonTasks window: lists of cards as a board (drag cards between lists)
// or as a checklist, and a panel for the card you open. Everything edits
// the file's Y.Doc through @commonplace/tasks/model.

import * as Y from 'yjs'
import {
  readLists, cardsIn, readCard, addList, renameList, deleteList, moveList, addCard, updateCard, deleteCard, moveCard,
  counts, LISTS, LIST_DATA, CARDS
} from '@commonplace/tasks/model'
import { $, el, openMenu, confirmAction } from './ui.js'
import { state } from './state.js'
import { toolButton, toolbarGroups, setToolbar, press } from './toolbar.js'
import { countBy, badges } from './comment-marks.js'
import { META } from '@commonplace/core/container'
import {
  projectKey, issueKey, numberAll, setIssueFields, epics, epicProgress, isFinished, TYPES, PRIORITIES, LINK_TYPES,
  readSprints, activeSprint, sprintCards, moveToSprint, addSprint, updateSprint, startSprint, completeSprint, deleteSprint, sprintTotals,
  addLink, linksOf, removeLink, blockedBy, findByKey, canMove, nextStates, setNextStates, setProjectKey,
  PROJECT, SPRINTS, LINKS, WORKFLOW
} from '@commonplace/tasks/issues'
import { toast, dialog } from './ui.js'
import { contacts, knownPerson } from './people.js'

const ICON = {
  board: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="2" y="2.5" width="3.5" height="11" rx="1"/><rect x="6.25" y="2.5" width="3.5" height="7" rx="1"/><rect x="10.5" y="2.5" width="3.5" height="9" rx="1"/></svg>',
  list: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><path d="M6 4h8M6 8h8M6 12h8"/><path d="m2 4 .8.8L4.2 3.3M2 8l.8.8 1.4-1.5M2 12l.8.8 1.4-1.5"/></svg>',
  addList: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><rect x="2" y="2.5" width="7" height="11" rx="1"/><path d="M12.5 6v5M10 8.5h5"/></svg>',
  backlog: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><rect x="2" y="2.5" width="12" height="4" rx="1"/><path d="M3 9.5h10M3 12.5h7"/></svg>',
  project: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.8M8 12.4v1.8M1.8 8h1.8M12.4 8h1.8M3.6 3.6l1.3 1.3M11.1 11.1l1.3 1.3M3.6 12.4l1.3-1.3M11.1 4.9l1.3-1.3"/></svg>',
  hideDone: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="2.5" width="11" height="11" rx="2"/><path d="m5 8 2 2 4-4"/><path d="M2 14 14 2"/></svg>',
  undo: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4 2 7l3 3"/><path d="M2.5 7H10a3.5 3.5 0 0 1 0 7H7"/></svg>',
  redo: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="m11 4 3 3-3 3"/><path d="M13.5 7H6a3.5 3.5 0 0 0 0 7h3"/></svg>'
}
const VIEW_KEY = 'commonplace.tasksView'
// How an issue's type and priority look: a small mark, never colour alone.
const TYPE_MARK = { task: ['✓', 'Task'], bug: ['●', 'Bug'], story: ['▮', 'Story'], epic: ['◆', 'Epic'] }
const PRIORITY_MARK = { highest: ['⇈', 'Highest'], high: ['↑', 'High'], medium: ['=', 'Medium'], low: ['↓', 'Low'], lowest: ['⇊', 'Lowest'] }
const DRAG = 'application/x-commonplace-card'

export function mountTasks (o, { initialContent = null } = {}) {
  const v = {
    o,
    ydoc: o.ydoc,
    writable: true,
    layout: loadLayout(),
    hideDone: false,
    only: { epic: null, person: null }, // what the margin narrows the tasks to
    open: null, // card id in the panel
    undo: new Y.UndoManager([o.ydoc.getArray(LISTS), o.ydoc.getMap(LIST_DATA), o.ydoc.getMap(CARDS), o.ydoc.getMap(SPRINTS), o.ydoc.getMap(LINKS)], { trackedOrigins: new Set([null]) })
  }
  v.main = el('div', { class: 'tasks-main' })
  v.panel = el('aside', { class: 'card-panel', hidden: true, 'aria-label': 'Task' })
  v.root = el('div', { class: 'tasks-app' }, v.main, v.panel)
  v.margin = el('nav', { class: 'tasks-nav', 'aria-label': 'Sprints, epics and people' })
  $('#desk').replaceChildren(v.root)

  let frame = 0
  const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; render(v); o.refreshMargin() }) }
  const roots = [o.ydoc.getArray(LISTS), o.ydoc.getMap(LIST_DATA), o.ydoc.getMap(CARDS), o.ydoc.getMap(PROJECT), o.ydoc.getMap(SPRINTS), o.ydoc.getMap(LINKS), o.ydoc.getMap(WORKFLOW)]
  roots.forEach((r) => r.observeDeep(schedule))
  contacts().then(schedule) // (names for anyone given a task before they joined)
  // Issue numbers two people took at once: settled by whoever edits next.
  let numbering = 0
  const renumber = () => { clearTimeout(numbering); numbering = setTimeout(() => { if (v.writable && projectKey(o.ydoc)) numberAll(o.ydoc) }, 800) }
  o.ydoc.getMap(CARDS).observe(renumber)
  renumber()
  o.awareness.on('change', schedule)
  const onKey = (e) => {
    if (!v.writable || e.target.closest?.('input, textarea, select, [contenteditable]')) return
    const mod = e.metaKey || e.ctrlKey
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? v.undo.redo() : v.undo.undo() }
    if (e.key === 'Escape' && v.open) openCard(v, null)
  }
  document.addEventListener('keydown', onKey)
  v.destroy = () => {
    cancelAnimationFrame(frame)
    roots.forEach((r) => r.unobserveDeep(schedule))
    o.ydoc.getMap(CARDS).unobserve(renumber)
    clearTimeout(numbering)
    o.awareness.off('change', schedule)
    document.removeEventListener('keydown', onKey)
    v.undo.destroy()
  }
  renderToolbar(v)
  render(v)
  if (initialContent?.card && readCard(o.ydoc, initialContent.card)) openCard(v, initialContent.card)

  return {
    focus: () => {},
    margin: { element: v.margin },
    setEditable (writable) { if (writable !== v.writable) { v.writable = writable; render(v) } },
    notes () {
      const { total, done } = counts(v.ydoc)
      return [{ text: total ? `${done} of ${total} done` : 'No tasks yet' }]
    },
    preview (update) {
      const ydoc = new Y.Doc()
      Y.applyUpdate(ydoc, update)
      v.root.hidden = true
      const shown = el('div', { class: 'tasks-app' }, el('div', { class: 'tasks-main' }, board({ ...v, ydoc, writable: false, open: null, preview: true })))
      $('#desk').append(shown)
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

const loadLayout = () => { try { const l = localStorage.getItem(VIEW_KEY); return ['list', 'backlog'].includes(l) ? l : 'board' } catch { return 'board' } }

function members (v) {
  const f = state.files.find((x) => x.docId === v.o.docId)
  const list = f?.members?.length ? f.members : [{ userId: state.me.userId, name: state.me.name }]
  return list.filter((m) => m.role !== 'respondent')
}
// Everyone on the board, and anyone given a task here from your contacts
// before they joined (named as your contacts have them).
function memberNames (v) {
  const out = Object.fromEntries(members(v).map((m) => [m.userId, m.userId === state.me.userId ? state.me.name : m.name]))
  for (const c of allCardsOf(v)) {
    if (c.assignee && !out[c.assignee]) { const k = knownPerson(c.assignee); if (k) out[c.assignee] = k.name || k.person.name || 'Someone' }
  }
  return out
}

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

// Whether a card is among those the margin narrowed to.
const picked = (v, c) => (!v.only.epic || c.epic === v.only.epic || c.id === v.only.epic) &&
  (!v.only.person || (v.only.person === 'nobody' ? !c.assignee : c.assignee === v.only.person))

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

  const sprints = readSprints(ydoc).filter((s) => s.state !== 'closed')
  const toSprint = (id) => {
    v.layout = 'backlog'
    try { localStorage.setItem(VIEW_KEY, 'backlog') } catch {}
    render(v)
    v.main.querySelector(id ? `[data-sprint="${id}"]` : '.backlog-main > :last-child')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }
  const sprintRows = sprints.map((s) => {
    const t = sprintTotals(ydoc, s.id)
    return row(s.name, `${t.done}/${t.cards}`, { run: () => toSprint(s.id), title: `${s.name}${s.state === 'active' ? ' (going now)' : ''}`, extra: s.state === 'active' ? el('span', { class: 'sprint-now' }, 'now') : null })
  })
  const backlogCount = sprintCards(ydoc, null).length
  if (sprints.length) sprintRows.push(row('Backlog', String(backlogCount), { run: () => toSprint(null) }))

  const epicRows = epics(ydoc).map((e) => {
    const p = epicProgress(ydoc, e.id)
    return row(e.title || 'Untitled epic', `${p.done}/${p.total}`, { on: v.only.epic === e.id, run: () => pick('epic', e.id), title: `Show only “${e.title || 'Untitled epic'}”`, extra: bar(p.done, p.total) })
  })

  const names = memberNames(v)
  const assigned = {}
  for (const c of allCardsOf(v)) if (c.type !== 'epic' && !isFinished(ydoc, c)) assigned[c.assignee || 'nobody'] = (assigned[c.assignee || 'nobody'] || 0) + 1
  const people = Object.entries(names).sort(([a], [b]) => (a === state.me.userId ? -1 : b === state.me.userId ? 1 : 0))
  const peopleRows = people.map(([id, name]) => row(id === state.me.userId ? `${name} (you)` : name, String(assigned[id] || 0), { on: v.only.person === id, run: () => pick('person', id), title: `Show only what ${id === state.me.userId ? 'you have' : `${name} has`}` }))
  if (assigned.nobody) peopleRows.push(row('Nobody yet', String(assigned.nobody), { on: v.only.person === 'nobody', run: () => pick('person', 'nobody'), title: 'Show only unassigned tasks' }))

  const narrowed = v.only.epic || v.only.person
  v.margin.replaceChildren(...[
    narrowed ? el('div', { class: 'nav-clear' },
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => { v.only = { epic: null, person: null }; render(v) } }, 'Show every task'),
      v.only.epic && readCard(ydoc, v.only.epic) ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => openCard(v, v.only.epic) }, 'Open the epic') : null) : null,
    sprints.length ? group('Sprints', sprintRows) : null,
    group('Epics', epicRows, 'Epics group tasks toward something bigger. Make one by choosing Epic as a task’s type.'),
    group('People', peopleRows)
  ].filter(Boolean))
}

// ---- drawing ---------------------------------------------------------------------

function render (v) {
  if (v.open && !readCard(v.ydoc, v.open)) openCard(v, null)
  const scroll = v.main.firstChild?.scrollLeft || 0
  const top = v.main.scrollTop
  // Don't redraw under someone typing a new card's title or a list name.
  if (v.main.contains(document.activeElement) && document.activeElement.matches('input')) return
  v.main.replaceChildren(v.layout === 'list' ? checklist(v) : v.layout === 'backlog' ? backlog(v) : board(v))
  if (v.main.firstChild) v.main.firstChild.scrollLeft = scroll
  v.main.scrollTop = top
  drawPanel(v)
  drawMargin(v)
  syncToolbar(v)
  badges(v.main, '.task-card[data-card]', 'data-card', v.commentCounts)
}

function board (v) {
  const peers = v.preview ? new Map() : peersOn(v)
  const lists = readLists(v.ydoc)
  // With a sprint going, the board is that sprint's; epics live in the backlog.
  const sprint = activeSprint(v.ydoc)
  const shown = (c) => (!v.hideDone || !c.done) && (!sprint || c.sprint === sprint.id) && c.type !== 'epic' && picked(v, c)
  const boardEl = el('div', { class: 'board' },
    ...lists.map((l) => {
      const cards = cardsIn(v.ydoc, l.id).filter(shown)
      const column = el('section', { class: 'board-list', 'aria-label': l.name || 'Untitled list' },
        el('header', { class: 'list-head' },
          el('h2', { class: 'list-name', ondblclick: () => v.writable && renameInline(v, l) }, l.name || 'Untitled list'),
          el('span', { class: 'list-count' }, String(cards.length)),
          v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon', title: 'List options', 'aria-label': `Options for ${l.name}`, onclick: (e) => listMenu(v, e.currentTarget, l) }, '⋯') : null),
        el('div', { class: 'list-cards' }, ...cards.map((c) => cardNode(v, c, peers.get(c.id)))),
        v.writable ? el('button', { type: 'button', class: 'add-card', onclick: (e) => newCardInline(v, l.id, e.currentTarget) }, '+ Add a task') : null)
      if (v.writable) wireDrop(v, column, l.id)
      return column
    }),
    v.writable ? el('button', { type: 'button', class: 'add-list', onclick: () => { const id = addList(v.ydoc, 'New list'); requestAnimationFrame(() => renameInline(v, { id, name: 'New list' })) } }, '+ Add a list') : null)
  if (!sprint) return boardEl
  const t = sprintTotals(v.ydoc, sprint.id)
  return el('div', { class: 'sprint-board' },
    el('header', { class: 'sprint-bar' },
      el('strong', {}, sprint.name),
      el('span', {}, `${sprint.start ? dateLabel(sprint.start) : ''} – ${sprint.end ? dateLabel(sprint.end) : ''}${sprint.end ? ` · ${daysLeft(sprint.end)}` : ''}`),
      el('span', {}, `${t.done} of ${t.cards} done${t.points ? ` · ${t.donePoints} of ${t.points} points` : ''}`),
      sprint.goal ? el('em', {}, sprint.goal) : null,
      v.writable ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => completeDialog(v, sprint) }, 'Complete sprint') : null),
    boardEl)
}

const dateLabel = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
function daysLeft (iso) {
  const days = Math.round((new Date(`${iso}T12:00:00`) - new Date(new Date().toDateString() + ' 12:00')) / 864e5)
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
    meta(v, c)))
  return node
}

// An issue's key and type, above its title (only on a board with issue keys).
function issueLine (v, c) {
  const key = issueKey(v.ydoc, c)
  if (!key) return null
  const [mark, label] = TYPE_MARK[c.type] || TYPE_MARK.task
  return el('p', { class: 'issue-line' },
    el('span', { class: `issue-type type-${c.type || 'task'}`, title: label, 'aria-label': label }, mark),
    el('span', { class: 'issue-key' }, key))
}

function meta (v, c) {
  const bits = []
  if (c.due) {
    const today = new Date().toISOString().slice(0, 10)
    bits.push(el('span', { class: `chip due${!c.done && c.due < today ? ' late' : c.due === today ? ' today' : ''}` }, dueLabel(c.due)))
  }
  if (c.notes) bits.push(el('span', { class: 'chip', title: 'Has notes' }, '≡'))
  if (c.priority && PRIORITY_MARK[c.priority]) bits.push(el('span', { class: `chip priority p-${c.priority}`, title: `${PRIORITY_MARK[c.priority][1]} priority` }, PRIORITY_MARK[c.priority][0]))
  if (c.estimate != null) bits.push(el('span', { class: 'chip points', title: `${c.estimate} point${c.estimate === 1 ? '' : 's'}` }, String(c.estimate)))
  if (c.epic) { const e = readCard(v.ydoc, c.epic); if (e) bits.push(el('span', { class: 'chip epic', title: `Epic: ${e.title}` }, e.title.length > 18 ? `${e.title.slice(0, 17)}…` : e.title)) }
  if (blockedBy(v.ydoc, c.id).length) bits.push(el('span', { class: 'chip blocked', title: 'Waiting on another issue' }, 'Blocked'))
  if (c.assignee) {
    const name = memberNames(v)[c.assignee] || 'Someone'
    bits.push(el('span', { class: 'chip who', title: `Assigned to ${name}` }, initials(name)))
  }
  return bits.length ? el('div', { class: 'task-meta' }, ...bits) : null
}

const initials = (name) => String(name || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()

function dueLabel (iso) {
  const d = new Date(`${iso}T12:00:00`)
  const today = new Date()
  const days = Math.round((d - new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12)) / 864e5)
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days === -1) return 'Yesterday'
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' })
}

function checklist (v) {
  const peers = peersOn(v)
  return el('div', { class: 'checklist' }, ...readLists(v.ydoc).map((l) => el('section', { class: 'check-group' },
    el('h2', { class: 'list-name' }, l.name || 'Untitled list', el('span', { class: 'list-count' }, String(cardsIn(v.ydoc, l.id).length))),
    ...cardsIn(v.ydoc, l.id).filter((c) => (!v.hideDone || !c.done) && picked(v, c)).map((c) => cardNode(v, c, peers.get(c.id))),
    v.writable ? el('button', { type: 'button', class: 'add-card', onclick: (e) => newCardInline(v, l.id, e.currentTarget) }, '+ Add a task') : null)))
}

// Dropping a card on a list: before the card it's dropped over, or at the end.
function wireDrop (v, column, listId) {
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
    if (before !== id) moveChecked(v, id, listId, before)
  })
}

// Moves a card to a list if the workflow lets it go there.
function moveChecked (v, id, listId, before = null) {
  const c = readCard(v.ydoc, id)
  if (c && !canMove(v.ydoc, c.list, listId)) {
    const lists = readLists(v.ydoc)
    const name = (lid) => lists.find((l) => l.id === lid)?.name || 'that list'
    const next = nextStates(v.ydoc, c.list) || []
    toast(next.length ? `From “${name(c.list)}” it can go to ${next.map((n) => `“${name(n)}”`).join(' or ')}.` : `Nothing can follow “${name(c.list)}”.`)
    return false
  }
  moveCard(v.ydoc, id, listId, before)
  return true
}

function cardUnder (column, y) {
  return [...column.querySelectorAll('.task-card:not(.dragging)')].find((n) => { const r = n.getBoundingClientRect(); return y < r.top + r.height / 2 }) || null
}

function newCardInline (v, listId, button) {
  const input = el('input', { class: 'new-card-input', placeholder: 'What needs doing?', 'aria-label': 'New task' })
  button.replaceWith(input)
  input.focus()
  let done = false
  const commit = (again) => {
    if (done) return // Enter, then the blur it causes
    done = true
    const title = input.value.trim()
    input.blur()
    if (title) { const sprint = v.layout === 'board' ? activeSprint(v.ydoc) : null; addCard(v.ydoc, listId, title, { fields: sprint ? { sprint: sprint.id } : {} }) }
    render(v)
    if (title && again) requestAnimationFrame(() => [...v.main.querySelectorAll('.board-list, .check-group')][readLists(v.ydoc).findIndex((l) => l.id === listId)]?.querySelector('.add-card')?.click())
  }
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); commit(true) }
    if (e.key === 'Escape') { input.value = ''; commit(false) }
  })
  input.addEventListener('blur', () => { if (input.isConnected) commit(false) }, { once: true })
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
        el('span', { class: 'list-count' }, `${t.cards} issue${t.cards === 1 ? '' : 's'}${t.points ? ` · ${t.points} point${t.points === 1 ? '' : 's'}` : ''}`),
        v.writable ? (sprint.state === 'active'
          ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => completeDialog(v, sprint) }, 'Complete')
          : el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => sprintDialog(v, sprint, { starting: true }) }, 'Start')) : null,
        v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': `Options for ${sprint.name}`, onclick: (e) => sprintMenu(v, e.currentTarget, sprint) }, '⋯') : null)
      : el('header', { class: 'sprint-head' }, el('h2', {}, 'Backlog'), el('span', { class: 'list-count' }, `${t.cards} issue${t.cards === 1 ? '' : 's'}${t.points ? ` · ${t.points} point${t.points === 1 ? '' : 's'}` : ''}`))
    const box = el('section', { class: `sprint-section${sprint?.state === 'active' ? ' active' : ''}`, 'aria-label': sprint?.name || 'Backlog' },
      head,
      sprint?.goal ? el('p', { class: 'sprint-goal' }, sprint.goal) : null,
      el('ol', { class: 'backlog-rows' }, ...cards.map((c) => backlogRow(v, c))),
      !cards.length ? el('p', { class: 'fineprint-plain backlog-empty' }, sprint ? 'Drag issues here to plan this sprint.' : 'Nothing waiting.') : null,
      v.writable ? el('button', { type: 'button', class: 'add-card', onclick: (e) => newBacklogInline(v, id, e.currentTarget) }, '+ Add an issue') : null)
    if (v.writable) wireSprintDrop(v, box, id)
    return box
  }
  return el('div', { class: 'backlog' },
    el('div', { class: 'backlog-main' },
      ...sprints.map(section),
      v.writable ? el('button', { type: 'button', class: 'btn btn-quiet backlog-add-sprint', onclick: () => sprintDialog(v, null) }, '+ Plan a sprint') : null,
      section(null),
      closed.length ? el('details', { class: 'sprints-closed' }, el('summary', {}, `${closed.length} completed sprint${closed.length === 1 ? '' : 's'}`),
        el('ul', {}, ...closed.map((s) => el('li', {}, el('strong', {}, s.name), ` · ${s.start ? dateLabel(s.start) : ''} – ${s.end ? dateLabel(s.end) : ''} · ${s.finished ?? 0} done${s.points ? `, ${s.points} points` : ''}`)))) : null))
}

function backlogRow (v, c) {
  const lists = readLists(v.ydoc)
  const list = lists.find((l) => l.id === c.list) || lists[0]
  const [mark, label] = TYPE_MARK[c.type] || TYPE_MARK.task
  const names = memberNames(v)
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
  el('span', { class: `issue-type type-${c.type || 'task'}`, title: label, 'aria-label': label }, mark),
  el('span', { class: 'issue-key' }, issueKey(v.ydoc, c) || ''),
  el('span', { class: 'backlog-title' }, c.title || 'Untitled task'),
  c.epic && readCard(v.ydoc, c.epic) ? el('span', { class: 'chip epic' }, readCard(v.ydoc, c.epic).title) : null,
  el('span', { class: 'chip state' }, list?.name || ''),
  c.priority ? el('span', { class: `chip priority p-${c.priority}`, title: `${PRIORITY_MARK[c.priority][1]} priority` }, PRIORITY_MARK[c.priority][0]) : null,
  c.assignee ? el('span', { class: 'chip who', title: `Assigned to ${names[c.assignee] || 'someone'}` }, initials(names[c.assignee])) : null,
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

function newBacklogInline (v, sprintId, button) {
  const input = el('input', { class: 'new-card-input', placeholder: 'What needs doing?', 'aria-label': 'New issue' })
  button.replaceWith(input)
  input.focus()
  let done = false
  const commit = (again) => {
    if (done) return
    done = true
    const title = input.value.trim()
    input.blur()
    if (title) addCard(v.ydoc, readLists(v.ydoc)[0]?.id, title, { fields: { sprint: sprintId } })
    render(v)
    if (title && again) requestAnimationFrame(() => [...v.main.querySelectorAll('.sprint-section')].find((s) => s.getAttribute('aria-label') === (readSprints(v.ydoc).find((x) => x.id === sprintId)?.name || 'Backlog'))?.querySelector('.add-card')?.click())
  }
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); commit(true) }
    if (e.key === 'Escape') { input.value = ''; commit(false) }
  })
  input.addEventListener('blur', () => { if (input.isConnected) commit(false) }, { once: true })
}

function sprintMenu (v, anchor, sprint) {
  openMenu(anchor, [
    { label: 'Edit…', onSelect: () => sprintDialog(v, sprint) },
    { sep: true },
    { label: 'Delete sprint', danger: true, hint: 'Its issues go back to the backlog', onSelect: () => deleteSprint(v.ydoc, sprint.id) }
  ], { label: 'Sprint options' })
}

// A new sprint, or one's name, goal and dates; starting it, too.
async function sprintDialog (v, sprint, { starting = false } = {}) {
  const today = new Date().toISOString().slice(0, 10)
  const start = sprint?.start || (starting ? today : '')
  const end = sprint?.end || (starting ? new Date(Date.parse(`${start}T12:00:00Z`) + 13 * 864e5).toISOString().slice(0, 10) : '')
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

async function completeDialog (v, sprint) {
  const t = sprintTotals(v.ydoc, sprint.id)
  const open = t.cards - t.done
  const next = readSprints(v.ydoc).filter((s) => s.state === 'future')
  const select = el('select', { name: 'to' }, el('option', { value: '' }, 'The backlog'), ...next.map((s) => el('option', { value: s.id }, s.name)), el('option', { value: '__new' }, 'A new sprint'))
  const res = await dialog({
    title: `Complete ${sprint.name}`,
    body: `${t.done} of ${t.cards} issue${t.cards === 1 ? '' : 's'} done${t.points ? ` (${t.donePoints} of ${t.points} points)` : ''}.`,
    fields: open ? [el('label', { class: 'field' }, el('span', {}, `The ${open} that aren’t done move to`), select)] : [],
    confirm: 'Complete sprint'
  })
  if (!res) return
  let to = res.data.to || null
  if (to === '__new') to = addSprint(v.ydoc)
  completeSprint(v.ydoc, sprint.id, { moveTo: to })
  toast(open ? `${sprint.name} completed; ${open} moved on` : `${sprint.name} completed`)
}

// Which lists a card in this one may move to.
async function workflowDialog (v, l) {
  const lists = readLists(v.ydoc).filter((x) => x.id !== l.id)
  const now = nextStates(v.ydoc, l.id)
  const any = el('input', { type: 'checkbox', name: '__any', checked: !now ? '' : null })
  const boxes = lists.map((x) => el('label', { class: 'check' }, el('input', { type: 'checkbox', name: x.id, checked: !now || now.includes(x.id) ? '' : null }), ` ${x.name}`))
  const res = await dialog({
    title: `What can follow “${l.name}”`,
    body: 'A task in this list can be moved to the lists you tick. This is the board’s workflow: it keeps issues going through review, say, before they’re done.',
    fields: [el('label', { class: 'check' }, any, ' Any list'), el('div', { class: 'workflow-boxes' }, ...boxes)],
    confirm: 'Save'
  })
  if (!res) return
  setNextStates(v.ydoc, l.id, res.data.__any ? null : lists.filter((x) => res.data[x.id]).map((x) => x.id))
}

// Gives a board issue keys (and with them sprints and a backlog), or changes
// the key.
async function keysDialog (v) {
  const key = projectKey(v.ydoc)
  const res = await dialog({
    title: key ? 'Issue keys and sprints' : 'Use issue keys and sprints',
    body: key ? null : 'Each task gets a key, like WEB-142, and can have a type, a priority, points, an epic and links to other issues; a Backlog plans sprints. Nothing on the board changes.',
    fields: [el('label', { class: 'field' }, el('span', {}, 'Key'), el('input', { name: 'key', value: key || '', placeholder: 'WEB', maxlength: '10', autocapitalize: 'characters', spellcheck: 'false' }))],
    confirm: key ? 'Save' : 'Use them',
    extraActions: key ? [{ label: 'Stop using them', value: 'off', danger: true }] : [],
    validate: (d) => (/^[A-Za-z][A-Za-z0-9]{0,9}$/.test(d.key.trim()) ? null : 'A key is a letter, then up to nine letters or digits.')
  })
  if (!res) return
  try { setProjectKey(v.ydoc, res.action === 'off' ? '' : res.data.key) } catch (err) { toast(err.message) }
}

// Links this issue to another: find it by key or title.
async function linkDialog (v, cardId) {
  const others = allCardsOf(v).filter((c) => c.id !== cardId)
  const type = el('select', { name: 'type' }, ...Object.entries(LINK_TYPES).map(([k, [label]]) => el('option', { value: k }, label)))
  const pick = el('input', { name: 'to', list: 'link-targets', placeholder: 'A key or title', autocomplete: 'off' })
  const options = el('datalist', { id: 'link-targets' }, ...others.map((c) => el('option', { value: issueKey(v.ydoc, c) ? `${issueKey(v.ydoc, c)} ${c.title}` : c.title })))
  const res = await dialog({
    title: 'Link to another issue',
    fields: [el('div', { class: 'field-row' }, el('label', { class: 'field' }, el('span', {}, 'This issue'), type), el('label', { class: 'field link-target' }, el('span', {}, 'Issue'), pick, options))],
    confirm: 'Link',
    validate: (d) => (findTarget(v, others, d.to) ? null : 'There’s no issue like that on this board.')
  })
  if (!res) return
  try { addLink(v.ydoc, cardId, findTarget(v, others, res.data.to).id, res.data.type) } catch (err) { toast(err.message) }
}

const allCardsOf = (v) => readLists(v.ydoc).flatMap((l) => cardsIn(v.ydoc, l.id))
function findTarget (v, others, text) {
  const t = String(text || '').trim()
  if (!t) return null
  const byKey = findByKey(v.ydoc, t.split(/\s+/)[0])
  if (byKey && others.some((c) => c.id === byKey.id)) return byKey
  return others.find((c) => (c.title || '').toLowerCase() === t.toLowerCase()) || others.find((c) => (c.title || '').toLowerCase().includes(t.toLowerCase())) || null
}

// ---- the card panel ---------------------------------------------------------------

function openCard (v, id) {
  v.open = id
  v.o.awareness.setLocalStateField('card', id)
  render(v)
  if (id) requestAnimationFrame(() => { const t = v.panel.querySelector('.panel-title'); if (t && !t.value) t.focus() })
}

function drawPanel (v, force = false) {
  const c = v.open && readCard(v.ydoc, v.open)
  v.panel.hidden = !c
  if (!c) { v.panel.replaceChildren(); v.panelFor = null; return }
  const ro = !v.writable || null
  if (v.panelFor !== c.id || force) {
    v.panelFor = c.id
    const patch = (p) => updateCard(v.ydoc, c.id, p)
    v.panel.replaceChildren(
      el('div', { class: 'panel-head' },
        el('h2', { class: 'panel-key' }, 'Task'),
        el('button', { type: 'button', class: 'btn btn-quiet btn-icon', title: 'Close', 'aria-label': 'Close', onclick: () => openCard(v, null) }, '×')),
      el('div', { class: 'card-fields' },
        el('textarea', { class: 'panel-title', rows: '2', placeholder: 'Task', 'aria-label': 'Task', readOnly: ro, oninput: (e) => patch({ title: e.target.value.replace(/\n/g, ' ') }) }),
        el('label', { class: 'check' }, el('input', { type: 'checkbox', class: 'panel-done', disabled: ro, onchange: (e) => patch({ done: e.target.checked }) }), 'Done'),
        el('label', { class: 'field' }, 'List', el('select', { class: 'panel-list', disabled: ro, onchange: (e) => { if (!moveChecked(v, c.id, e.target.value, null)) drawPanel(v, true) } })),
        el('div', { class: 'issue-fields' },
          el('label', { class: 'field' }, 'Type', el('select', { class: 'panel-type', disabled: ro, onchange: (e) => setIssueFields(v.ydoc, c.id, { type: e.target.value }) }, ...TYPES.map((t) => el('option', { value: t }, TYPE_MARK[t][1])))),
          el('label', { class: 'field' }, 'Priority', el('select', { class: 'panel-priority', disabled: ro, onchange: (e) => setIssueFields(v.ydoc, c.id, { priority: e.target.value || null }) }, el('option', { value: '' }, 'None'), ...PRIORITIES.map((p) => el('option', { value: p }, `${PRIORITY_MARK[p][0]} ${PRIORITY_MARK[p][1]}`)))),
          el('label', { class: 'field' }, 'Points', el('input', { type: 'number', min: '0', step: '0.5', class: 'panel-points', readOnly: ro, onchange: (e) => setIssueFields(v.ydoc, c.id, { estimate: e.target.value }) })),
          el('label', { class: 'field' }, 'Sprint', el('select', { class: 'panel-sprint', disabled: ro, onchange: (e) => moveToSprint(v.ydoc, c.id, e.target.value || null) })),
          el('label', { class: 'field' }, 'Epic', el('select', { class: 'panel-epic', disabled: ro, onchange: (e) => setIssueFields(v.ydoc, c.id, { epic: e.target.value || null }) }))),
        el('div', { class: 'field panel-links-box' }, 'Links', el('ul', { class: 'panel-links' }),
          v.writable ? el('button', { type: 'button', class: 'link-button', onclick: () => linkDialog(v, c.id) }, '+ Link to another issue') : null),
        el('label', { class: 'field' }, 'Due', el('input', { type: 'date', class: 'panel-due', readOnly: ro, onchange: (e) => patch({ due: e.target.value || null }) })),
        el('label', { class: 'field' }, 'Assigned to', el('select', { class: 'panel-who', disabled: ro, onchange: (e) => assign(v, e.target.value || null, patch) })),
        el('label', { class: 'field' }, 'Notes', el('textarea', { class: 'panel-notes', rows: '6', readOnly: ro, placeholder: 'Details, links, steps…', oninput: (e) => patch({ notes: e.target.value }) })),
        v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-danger panel-delete', onclick: () => { deleteCard(v.ydoc, c.id); openCard(v, null) } }, 'Delete task') : null,
        el('p', { class: 'fineprint-plain' }, `Added ${new Date(c.created || Date.now()).toLocaleDateString()}`)))
  }
  const set = (sel, value) => { const n = v.panel.querySelector(sel); if (n && document.activeElement !== n) n.value = value ?? '' }
  set('.panel-title', c.title)
  set('.panel-notes', c.notes)
  set('.panel-due', c.due)
  v.panel.querySelector('.panel-done').checked = Boolean(c.done)
  const listSel = v.panel.querySelector('.panel-list')
  listSel.replaceChildren(...readLists(v.ydoc).map((l) => el('option', { value: l.id, selected: l.id === c.list || null }, l.name || 'Untitled list')))
  const key = issueKey(v.ydoc, c)
  v.panel.querySelector('.panel-key').textContent = key ? `${(TYPE_MARK[c.type] || TYPE_MARK.task)[1]} ${key}` : 'Task'
  v.panel.querySelector('.issue-fields').hidden = !projectKey(v.ydoc) && !readSprints(v.ydoc).length
  v.panel.querySelector('.panel-type').value = c.type || 'task'
  v.panel.querySelector('.panel-priority').value = c.priority || ''
  set('.panel-points', c.estimate ?? '')
  const sprintSel = v.panel.querySelector('.panel-sprint')
  sprintSel.replaceChildren(el('option', { value: '' }, 'Backlog'), ...readSprints(v.ydoc).filter((s) => s.state !== 'closed' || s.id === c.sprint).map((s) => el('option', { value: s.id, selected: s.id === c.sprint || null }, s.state === 'active' ? `${s.name} (now)` : s.name)))
  const epicSel = v.panel.querySelector('.panel-epic')
  epicSel.replaceChildren(el('option', { value: '' }, 'None'), ...epics(v.ydoc).filter((e) => e.id !== c.id).map((e) => el('option', { value: e.id, selected: e.id === c.epic || null }, `${issueKey(v.ydoc, e) ? `${issueKey(v.ydoc, e)} ` : ''}${e.title || 'Untitled epic'}`)))
  epicSel.closest('label').hidden = c.type === 'epic'
  const links = linksOf(v.ydoc, c.id)
  const linkList = v.panel.querySelector('.panel-links')
  linkList.replaceChildren(...links.map((l) => {
    const other = readCard(v.ydoc, l.other)
    return el('li', {},
      el('span', { class: 'link-label' }, l.label), ' ',
      el('button', { type: 'button', class: 'link-button', onclick: () => openCard(v, other.id) }, `${issueKey(v.ydoc, other) ? `${issueKey(v.ydoc, other)} ` : ''}${other.title || 'Untitled task'}`),
      isFinished(v.ydoc, other) ? el('span', { class: 'fineprint-plain' }, ' (done)') : null,
      v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': 'Remove link', onclick: () => removeLink(v.ydoc, l.id) }, '×') : null)
  }))
  if (c.type === 'epic') {
    const p = epicProgress(v.ydoc, c.id)
    linkList.append(el('li', { class: 'fineprint-plain' }, p.total ? `${p.done} of ${p.total} issues in this epic done` : 'No issues in this epic yet'))
  }
  const who = v.panel.querySelector('.panel-who')
  const fill = (list) => {
    const names = memberNames(v)
    // Your contacts who are on commonplace, and not on this board yet.
    const more = list.filter((k) => k.person && !names[k.person.userId] && k.person.userId !== state.me.userId)
    const seen = new Set()
    const extra = more.filter((k) => !seen.has(k.person.userId) && seen.add(k.person.userId))
    who.replaceChildren(el('option', { value: '' }, 'Nobody'),
      ...Object.entries(names).map(([id, name]) => el('option', { value: id, selected: id === c.assignee || null }, id === state.me.userId ? `${name} (you)` : name)),
      extra.length ? el('optgroup', { label: 'From your contacts' }, ...extra.map((k) => el('option', { value: k.person.userId, selected: k.person.userId === c.assignee || null }, k.name || k.person.name || 'Someone'))) : '')
  }
  fill([])
  contacts().then((list) => { if (who.isConnected && document.activeElement !== who) fill(list) })
}

// Giving a task to someone from your contacts who isn't on the board yet:
// it's theirs, and they see it once you share the board with them.
function assign (v, userId, patch) {
  patch({ assignee: userId })
  if (!userId || members(v).some((m) => m.userId === userId)) return
  const k = knownPerson(userId)
  toast(`${k?.name || 'They'} can’t see this board yet.`, { label: 'Share it', run: async () => (await import('./share.js')).shareDialog(v.o.docId) }, { timeout: 8000 })
}

// ---- toolbar ---------------------------------------------------------------------

function renderToolbar (v) {
  const setLayout = (layout) => { v.layout = layout; try { localStorage.setItem(VIEW_KEY, layout) } catch {} render(v) }
  setToolbar(toolbarGroups([
    [toolButton('board', 'Board', ICON.board, () => setLayout('board')), toolButton('backlog', 'Backlog and sprints', ICON.backlog, () => setLayout('backlog')), toolButton('list', 'Checklist', ICON.list, () => setLayout('list'))],
    [toolButton('addList', 'Add a list', ICON.addList, () => { setLayout('board'); const id = addList(v.ydoc, 'New list'); requestAnimationFrame(() => renameInline(v, { id, name: 'New list' })) }),
      toolButton('hideDone', 'Hide done tasks', ICON.hideDone, () => { v.hideDone = !v.hideDone; render(v) }),
      toolButton('project', 'Issue keys, sprints and workflow', ICON.project, () => keysDialog(v))],
    [toolButton('undo', 'Undo', ICON.undo, () => v.undo.undo(), { key: 'Mod-Z' }), toolButton('redo', 'Redo', ICON.redo, () => v.undo.redo(), { key: 'Mod-Shift-Z' })]
  ]))
}

function syncToolbar (v) {
  press('board', v.layout === 'board')
  press('list', v.layout === 'list')
  press('backlog', v.layout === 'backlog')
  press('project', Boolean(projectKey(v.ydoc)))
  press('hideDone', v.hideDone)
}
