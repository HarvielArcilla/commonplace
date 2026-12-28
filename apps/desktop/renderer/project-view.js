// A project's window: its rooms (project-rooms.js). Home says what it's for,
// what's next, what's changed, how it's going and where things are.
// Tasks and Sprints are its tasks (tasks-view.js); Calendar, its dates
// (project-calendar.js); Requests, what other people asked of it. Files is
// its folder, in the Drive. The plan and the tasks are in the file's Y.Doc
// (@commonplace/projects/model); everything about other files comes from the
// Drive (drive/parts/projects.js).

import { arrive } from './arrive.js'
import { $t } from '@commonplace/words'
import { daysBetween } from '@commonplace/tasks/days'
import { readProject, setPlan, PLAN, STATUSES } from '@commonplace/projects/model'
import { $, el, svg, ago, toast, openMenu, dialog, selectField, cleanError, listNames } from './ui.js'
import { icons, kindIcon } from './icons.js'
import { state, cp, openFile, can } from './state.js'
import { setToolbar } from './toolbar.js'
import { taskList, progress, dayName, day } from './work-view.js'
import { mountTasks } from './tasks-view.js'
import { projectCards } from './task-cards.js'
import { howMark } from './task-page.js'
import { mountProjectCalendar } from './project-calendar.js'
import { requestsPanel } from './requests-view.js'
import { addLine, pastePlan } from './task-entry.js'
import { roomTabs, openFiles } from './project-rooms.js'

const FEW = 8

export function mountProject (o, { initialContent = null } = {}) {
  const v = { o, writable: true, all: false, allChanges: false, info: null, changes: [], room: 'home' }
  const plan = o.ydoc.getMap(PLAN)
  v.goal = el('textarea', { class: 'project-goal', rows: '1', maxlength: '4000', placeholder: $t('What is the goal, and when is it complete?'), 'aria-label': $t('Project goal'), oninput: () => { setPlan(o.ydoc, { goal: v.goal.value }); grow() } })
  const grow = () => { v.goal.style.height = 'auto'; v.goal.style.height = `${v.goal.scrollHeight}px` }
  v.head = el('div', { class: 'project-head' })
  v.body = el('div', { class: 'project-body' })
  const tabs = $('#doc-rooms')
  tabs.hidden = false
  const boxes = { home: el('div', { class: 'project-room' }, el('div', { class: 'project-page' }, v.goal, v.head, v.body)), tasks: el('div', { class: 'project-room project-work', hidden: true }), calendar: el('div', { class: 'project-room project-work', hidden: true }), requests: el('div', { class: 'project-room queue-page', hidden: true }) }
  $('#desk').replaceChildren(el('div', { class: 'project' }, ...Object.values(boxes)))
  setToolbar([])

  const kept = projectCards(o.docId, o.ydoc)
  const tasks = mountTasks(o, { into: boxes.tasks, go: (room) => v.go(room) })
  const calendar = mountProjectCalendar(o, { into: boxes.calendar })
  // (What's changed is since the last time, for as long as this is open.)
  const since = cp.work('look', o.docId).catch(() => null)
  let stopRequests = null
  const drawTabs = () => tabs.replaceChildren(roomTabs(o.docId, v.room, { go: v.go }))
  // Moves to a room; what: a request or a day to open there; only:
  // what to narrow its tasks to.
  v.go = (room, what = null, only = null) => {
    if (room === 'requests') {
      const queue = state.files.find((f) => f.docId === o.docId)?.project?.queue
      if (!queue) return
      stopRequests?.()
      stopRequests = requestsPanel(boxes.requests, queue.id, { request: what })
    }
    const from = v.room
    v.room = room
    const box = room === 'sprints' ? 'tasks' : room
    for (const [name, node] of Object.entries(boxes)) node.hidden = name !== box
    if (box !== 'tasks') setToolbar([])
    tasks.show(box === 'tasks' ? room : null, { only })
    calendar.show(room === 'calendar', v.go, room === 'calendar' ? what : null)
    if (room === 'home') { grow(); refresh() }
    drawTabs()
    o.refreshMargin()
    if (from !== room) arrive(boxes[box], 0, 8)
  }

  const showPlan = () => {
    const p = readProject(o.ydoc)
    if (document.activeElement !== v.goal && v.goal.value !== p.goal) v.goal.value = p.goal
    v.goal.readOnly = !v.writable
    grow()
    drawHead(v, p)
    drawTabs()
  }
  const refresh = async () => {
    v.info = await cp.work('project', o.docId).catch(() => null)
    v.changes = await cp.work('changedSince', o.docId, await since).catch(() => [])
    if (state.open !== o || v.room !== 'home') { drawTabs(); return }
    showPlan()
    if (v.body.contains(document.activeElement) && document.activeElement.matches('input:not([type=checkbox])')) return // (typing a task)
    drawBody(v)
  }
  v.refresh = refresh
  const inTasks = () => ['tasks', 'sprints'].includes(v.room)
  let timer = 0
  const soon = () => { timer ||= setTimeout(() => { timer = 0; refresh() }, 250) }
  plan.observe(showPlan)
  window.addEventListener('commonplace:files', soon)
  showPlan()
  refresh()

  const view = {
    focus: () => {},
    // Goes to a request or a room; false for anything else.
    show (to) {
      if (to.request) v.go('requests', to.request)
      else if (to.room) v.go(to.room, to.day)
      else return false
      return true
    },
    get margin () { return inTasks() ? tasks.margin : false },
    get noToolbar () { return !inTasks() },
    setEditable (writable) { tasks.setEditable(writable); calendar.setEditable(writable); if (writable !== v.writable) { v.writable = writable; showPlan(); if (v.info) drawBody(v) } },
    notes: () => (inTasks() ? tasks.notes() : []),
    preview (update) { if (v.room !== 'tasks') v.go('tasks'); return tasks.preview(update) },
    exportPayload: tasks.exportPayload,
    exportFormats: tasks.exportFormats,
    exportHints: tasks.exportHints,
    comments: false, // (each task has its own, in its file)
    destroy () { clearTimeout(timer); tabs.hidden = true; tabs.replaceChildren(); stopRequests?.(); plan.unobserve(showPlan); window.removeEventListener('commonplace:files', soon); tasks.destroy(); calendar.destroy(); kept.stop() }
  }
  if (initialContent) kept.ready.then(() => { if (state.open === o) view.show(initialContent) })
  return view
}

// Status, and when it's due.
function drawHead (v, p) {
  const { ydoc } = v.o
  const status = el('select', { class: 'tool-select', 'aria-label': $t('Status'), disabled: !v.writable || null, onchange: (e) => setPlan(ydoc, { status: e.target.value }) },
    ...Object.entries(STATUSES).map(([k, name]) => el('option', { value: k, selected: k === p.status || null }, name)))
  const late = p.due && p.due < day() && p.status !== 'done'
  v.head.replaceChildren(status,
    v.writable
      ? el('label', { class: `project-due${late ? ' late' : ''}` }, $t('Due'), el('input', { type: 'date', value: p.due || '', 'aria-label': $t('Due'), onchange: (e) => setPlan(ydoc, { due: e.target.value }) }))
      : p.due ? el('span', { class: `project-due${late ? ' late' : ''}` }, $t('Due {dayName}', { dayName: dayName(p.due) })) : '',
    p.doneAt ? el('span', { class: 'project-note' }, $t('Finished {dayName}', { dayName: dayName(new Date(p.doneAt).toLocaleDateString('sv')) })) : '')
}

function drawBody (v) {
  const { info, writable } = v
  if (!info) return
  const { tasks } = info
  const rest = info.links.filter((l) => l.here)
  const given = info.links.filter((l) => !l.here && l.given)
  const without = info.links.filter((l) => !l.here && !l.given)
  const sections = []

  // Two of us made this folder a project at once.
  for (const t of writable ? info.twins : []) {
    sections.push(el('p', { class: 'project-apart' }, $t('This folder contains another project file, “{title}”. Only this one is used.', { title: t.title || $t('Untitled') }) + ' ',
      el('button', { type: 'button', class: 'link-button', onclick: () => act(async () => { await cp.work('mergeWork', v.o.docId, t.docId); toast($t('Its lists and sprints were moved here')) }, v) }, $t('Move its lists and sprints here'))))
  }
  if (writable && !info.folder && !info.twins.length && !state.files.find((f) => f.docId === v.o.docId)?.folderId) {
    sections.push(el('p', { class: 'project-apart' }, $t('This project only links to files. With a folder of its own, everything in that folder is part of the project.') + ' ', el('button', { type: 'button', class: 'link-button', onclick: () => act(() => cp.work('giveFolder', v.o.docId), v) }, $t('Create a folder'))))
  }

  // What I've been given here and haven't taken.
  if (given.length) {
    const from = [...new Map(given.map((l) => [l.by, { name: l.byName || $t('Someone') }])).values()]
    sections.push(el('p', { class: 'project-apart' }, $t('{listNames} gave you access to {givenCount, plural, one {something} other {{givenCount} things}} that belong{givenCount, plural, one {s} other {}} here.', { listNames: listNames(from), givenCount: given.length }) + ' ',
      el('button', { type: 'button', class: 'link-button', onclick: (e) => { e.target.disabled = true; act(async () => { for (const l of given) await cp.work('takeGiven', v.o.docId, l.id) }, v) } }, given.length === 1 ? $t('Add it') : $t('Add them'))))
  }

  // What its people can't open, of what I may share (and haven't given yet).
  const apart = writable ? info.links.filter((l) => l.here && !l.trashed && l.manage && l.cannot.some((p) => !p.given)) : []
  if (apart.length) {
    const who = [...new Map(apart.flatMap((l) => l.cannot.filter((p) => !p.given)).map((p) => [p.userId, p])).values()]
    sections.push(el('p', { class: 'project-apart' }, $t('{listNames} can’t open {apartCount, plural, one {“{title}”} other {{apartCount} of the items linked here}}.', { listNames: listNames(who), apartCount: apart.length, title: apart[0].title }) + ' ', el('button', { type: 'button', class: 'link-button', onclick: () => giveDialog(v, apart, who) }, $t('Give access…'))))
  }

  // 1. What's next, mine first.
  const isMine = (t) => t.assignee === state.me.userId
  // (What can be started before what still waits.)
  const order = (t) => (t.waits ? 2 : 0) + (isMine(t) ? 0 : 1)
  const open = [...tasks.open].sort((a, b) => order(a) - order(b))
  const shown = v.all ? open : open.slice(0, FEW)
  sections.push(section($t('Next'), open.length || null, [action($t('Open tasks'), () => v.go('tasks'))],
    open.length ? taskList(shown, { where: false, who: true, changed: v.refresh, open: (t) => openFile(t.id) }) : el('p', { class: 'page-hint' }, tasks.total ? $t('All tasks are done.') : $t('What’s the first task?')),
    open.length > shown.length ? el('button', { type: 'button', class: 'link-button', onclick: () => { v.all = true; drawBody(v) } }, $t('Show all {openCount}', { openCount: open.length })) : null,
    tasks.edit ? addTask(v) : null))

  // 2. What others did since I last looked.
  if (v.changes.length) {
    const some = v.allChanges ? v.changes : v.changes.slice(0, FEW)
    sections.push(section($t('Since your last visit'), v.changes.length, null, el('ul', { class: 'project-links' }, ...some.map((c) => changeRow(v, c))),
      v.changes.length > some.length ? el('button', { type: 'button', class: 'link-button', onclick: () => { v.allChanges = true; drawBody(v) } }, $t('Show all {changesCount}', { changesCount: v.changes.length })) : null))
  }

  // 3. How it's going.
  const going = howItsGoing(v)
  if (going) sections.push(going)

  // 4. Where things are.
  if (info.projects.length) {
    sections.push(section($t('Projects inside'), null, null, el('ul', { class: 'project-links' }, ...info.projects.map((p) => { const icon = svg(icons.project); icon.classList.add('kind-project'); return el('li', { class: 'project-link' }, icon, el('button', { type: 'button', class: 'work-title', onclick: () => openFile(p.docId) }, p.title || $t('Untitled project')), p.due ? el('span', { class: 'work-due' }, dayName(p.due)) : null, p.status === 'active' ? null : el('span', { class: 'work-where' }, STATUSES[p.status]), p.total ? progress(p.done, p.total) : null) }))))
  }
  if (info.folder) {
    sections.push(section($t('Files'), info.files.count || null, [action($t('Open files'), () => openFiles(info.folder.id))],
      info.files.count
        ? el('ul', { class: 'project-links' }, ...info.files.latest.map((id) => state.files.find((f) => f.docId === id)).filter(Boolean).map((f) => fileRow(f, el('span', { class: 'work-where' }, `${f.lastChangedBy ? `${f.lastChangedBy}, ` : ''}${ago(f.lastChangeAt || f.addedAt)}`))))
        : el('p', { class: 'page-hint' }, $t('Everything in this project’s folder is part of the project, for everyone who has the folder.'))))
  }
  if (rest.length || without.length || !info.folder) {
    sections.push(section($t('Linked from elsewhere'), null, writable ? [action($t('Link files…'), () => pickAndLink(v))] : null,
      rest.length || without.length
        ? el('ul', { class: 'project-links' }, ...rest.map((l) => linkRow(v, l)), without.length ? el('li', { class: 'project-link away' }, svg(icons.file), el('span', { class: 'work-title' }, notMine(v, without))) : null)
        : el('p', { class: 'page-hint' }, $t('Link anything related to this work. Files stay where they are, and only people with access can open them.'))))
  } else if (writable) sections.push(el('p', { class: 'page-hint page-section' }, el('button', { type: 'button', class: 'link-button', onclick: () => pickAndLink(v) }, $t('Link a file from elsewhere…'))))
  v.body.replaceChildren(...sections)
}

// Something somebody did: "Tom finished SL-5 Pick the photographs".
const DID = { new: 'added', done: 'finished', changed: 'changed' }
function changeRow (v, c) {
  const kind = state.files.find((f) => f.docId === c.docId)?.kind
  const icon = svg(kindIcon(kind))
  icon.classList.add(`kind-${kind}`)
  return el('li', { class: 'project-link' }, icon,
    el('button', { type: 'button', class: 'work-title', onclick: () => openFile(c.docId) }, el('span', { class: 'change-by' }, `${c.by || $t('Someone')} ${DID[c.what]} `), c.key ? el('span', { class: 'issue-key' }, `${c.key} `) : null, c.title),
    el('span', { class: 'work-where' }, ago(c.at)))
}

// How much is done, what's late, the next milestone and the days left, and
// how each sprint, milestone and epic is going.
function howItsGoing (v) {
  const { tasks, due, status } = v.info
  const late = tasks.open.filter((t) => t.due && t.due < day()).length
  const next = tasks.milestones.find((m) => m.due >= day())
  const left = due && status !== 'done' ? daysBetween(day(), due) : null
  const figure = (name, value, { run = null, bad = false } = {}) => el(run ? 'button' : 'div', { ...(run ? { type: 'button', onclick: run } : {}), class: `figure${bad ? ' late' : ''}` }, el('span', { class: 'figure-name' }, name), el('span', { class: 'figure-value' }, value))
  const figures = [
    tasks.total ? figure($t('Done'), $t('{n} of {total}', { n: tasks.done, total: tasks.total })) : null,
    tasks.total ? figure($t('Overdue'), late ? $t('{n, plural, one {# task} other {# tasks}}', { n: late }) : $t('None'), late ? { bad: true, run: () => v.go('tasks', null, { due: 'late' }) } : {}) : null,
    next ? figure($t('Next milestone'), `${next.title}, ${dayName(next.due)}`, { run: () => openFile(next.id) }) : null,
    left == null ? null : figure($t('Deadline'), left > 0 ? $t('{n, plural, one {# day} other {# days}} left', { n: left }) : left ? $t('{n, plural, one {# day} other {# days}} ago', { n: -left }) : $t('Today'), { bad: left < 0 })
  ].filter(Boolean)
  const plans = [...tasks.milestones.map((m) => ({ ...m, icon: '⚑' })), ...tasks.epics.map((e) => ({ ...e, icon: '◆' }))].sort((a, b) => (a.due || '9').localeCompare(b.due || '9'))
  if (!figures.length && !plans.length) return null
  const write = async (e) => { e.currentTarget.disabled = true; try { openFile(await cp.projectUpdate(v.o.docId)) } catch (err) { toast(cleanError(err)) } finally { v.refresh() } }
  return section($t('Status update'), null, v.writable ? [action($t('Write an update'), write)] : null,
    figures.length ? el('div', { class: 'figures' }, ...figures) : null,
    tasks.sprints.length || plans.length ? el('ul', { class: 'project-links' },
      ...tasks.sprints.map((s) => el('li', { class: 'project-link' }, el('span', { class: 'plan-mark', 'aria-hidden': 'true' }, '↻'), el('button', { type: 'button', class: 'work-title', onclick: () => v.go('sprints') }, s.name),
        s.end ? el('span', { class: `work-due${s.end < day() ? ' late' : ''}` }, dayName(s.end)) : null, progress(s.done, s.cards))),
      ...plans.map((p) => el('li', { class: 'project-link' },
        el('span', { class: 'plan-mark', 'aria-hidden': 'true' }, p.icon), el('button', { type: 'button', class: 'work-title', onclick: () => openFile(p.id) }, p.title),
        p.how ? howMark(p.how) : null,
        p.due ? el('span', { class: `work-due${p.due < day() ? ' late' : ''}` }, dayName(p.due)) : null, p.total ? progress(p.done, p.total) : null))) : null)
}

const section = (title, count, actions, ...content) => el('section', { class: 'page-section' },
  el('h2', {}, title, count ? el('span', { class: 'page-count' }, String(count)) : null, actions ? el('span', { class: 'page-actions' }, ...actions) : null), ...content)
const action = (label, onclick) => el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick }, label)

const fileRow = (f, ...rest) => { const icon = svg(kindIcon(f.kind, f.thumb?.kind)); icon.classList.add(`kind-${f.kind}`); return el('li', { class: 'project-link' }, icon, el('button', { type: 'button', class: 'work-title', onclick: () => openFile(f.docId) }, f.title || $t('Untitled')), ...rest) }

// Something the project links that I have.
function linkRow (v, l, extra = []) {
  const f = state.files.find((x) => x.docId === l.id)
  const off = v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon link-off', 'aria-label': $t('Remove {title} from the project', { title: l.title || $t('this') }), title: $t('Remove from the project (the file isn’t moved)'), onclick: () => act(() => cp.work('unlinkFromProject', v.o.docId, l.id), v) }, '×') : null
  const icon = svg(l.type === 'folder' ? icons.sharedFolder : kindIcon(f?.kind, f?.thumb?.kind))
  if (l.type !== 'folder' && f) icon.classList.add(`kind-${f.kind}`)
  return el('li', { class: 'project-link' }, icon,
    el('button', { type: 'button', class: 'work-title', onclick: () => (l.type === 'folder' ? openFiles(l.id) : openFile(l.id)) }, l.title || $t('Untitled')),
    l.trashed ? el('span', { class: 'work-where' }, $t('in the trash')) : null,
    ...extra,
    off)
}

// What's linked that I don't have: how much, and who to ask.
function notMine (v, links) {
  const ask = [...new Map(links.filter((l) => l.by && l.by !== state.me.userId).map((l) => [l.by, { name: l.byName }])).values()]
  return $t('{linksCount, plural, one {One item is} other {{linksCount} items are}} linked here that you don’t have access to.{hasAskCount, select, true { Ask {listNames}.} other {}}', { linksCount: links.length, listNames: ask.length ? listNames(ask) : '', hasAskCount: Boolean(ask.length) })
}

async function act (fn, v) {
  try { await fn() } catch (err) { toast(cleanError(err)) }
  await v.refresh()
}

async function giveDialog (v, links, who) {
  const boxes = links.map((l) => el('label', { class: 'check' }, el('input', { type: 'checkbox', name: l.id }), l.title || $t('Untitled')))
  const all = el('button', { type: 'button', class: 'link-button', onclick: () => { for (const b of boxes) b.firstElementChild.checked = true } }, $t('Select all'))
  const res = await dialog({
    title: $t('Give {listNames} access', { listNames: listNames(who) }),
    body: $t('Choose what to share. They get access when they accept it in this project.'),
    fields: [...boxes, links.length > 2 ? all : null, selectField({ label: $t('Access level'), name: '__role', value: 'viewer', options: [{ value: 'viewer', label: $t('View') }, { value: 'commenter', label: $t('Comment') }, { value: 'editor', label: $t('Edit') }] })].filter(Boolean),
    confirm: $t('Give access'),
    validate: (d) => (links.some((l) => d[l.id]) ? null : $t('Select at least one.'))
  })
  if (!res) return
  act(async () => {
    const r = await cp.work('giveLinked', v.o.docId, links.filter((l) => res.data[l.id]).map((l) => l.id), res.data.__role)
    toast(r.not.length ? $t('Couldn’t give access to {map}: {why}', { map: r.not.map((n) => `“${n.title}”`).join(', '), why: r.not[0].why }) : $t('{listNames} can now accept it in the project', { listNames: listNames(who) }), null, { timeout: r.not.length ? 8000 : null })
  }, v)
}

function addTask (v) {
  const input = el('input', { class: 'project-add', placeholder: $t('Add a task'), 'aria-label': $t('Add a task'), maxlength: '500', title: $t('You can include #label, @person, !high or a day, or paste a list'), onpaste: (e) => pastePlan({ o: v.o, ydoc: v.o.ydoc }, e) && setTimeout(() => v.refresh(), 120) })
  return el('form', { class: 'project-add-row', onsubmit: (e) => { e.preventDefault(); if (!addLine({ o: v.o, ydoc: v.o.ydoc }, input.value)) return; input.value = ''; input.blur(); setTimeout(async () => { await v.refresh(); v.body.querySelector('.project-add')?.focus() }, 120) } }, input)
}

async function pickAndLink (v) {
  const taken = new Set([v.o.docId, ...v.info.links.map((l) => l.id)])
  const ids = await pickFiles({ title: $t('Link files and folders'), confirm: $t('Link'), taken })
  if (ids?.length) act(() => cp.work('linkToProject', v.o.docId, ids), v)
}

// ---- used elsewhere too -------------------------------------------------------------

// Choose files (and shared folders) by name. Resolves to their ids, or null.
export async function pickFiles ({ title, confirm, taken = new Set() }) {
  const all = [
    ...state.folders.filter((f) => f.shared).map((f) => ({ id: f.id, title: f.name, icon: svg(icons.sharedFolder) })),
    ...state.files.filter((f) => f.kind !== 'folder' && !f.trashedAt && f.supported && !f.waitingForPeer).map((f) => { const icon = svg(kindIcon(f.kind, f.thumb?.kind)); icon.classList.add(`kind-${f.kind}`); return { id: f.docId, title: f.title || $t('Untitled'), icon, task: f.kind === 'task' } })
  ].filter((x) => !taken.has(x.id))
  const chosen = new Set()
  const search = el('input', { type: 'search', placeholder: $t('Search by name'), 'aria-label': $t('Search by name'), autocomplete: 'off', oninput: () => draw() })
  const list = el('ul', { class: 'pick-list' })
  function draw () {
    const q = search.value.trim().toLowerCase()
    const some = all.filter((x) => (q ? x.title.toLowerCase().includes(q) : !x.task || chosen.has(x.id))).sort((a, b) => chosen.has(b.id) - chosen.has(a.id)).slice(0, 60)
    list.replaceChildren(...(some.length ? some.map((x) => el('li', {}, el('label', { class: 'pick-row' }, el('input', { type: 'checkbox', checked: chosen.has(x.id) || null, onchange: (e) => (e.target.checked ? chosen.add(x.id) : chosen.delete(x.id)) }), x.icon, el('span', {}, x.title)))) : [el('li', { class: 'page-hint' }, all.length ? $t('No results.') : $t('There’s nothing to link yet.'))]))
  }
  draw()
  const res = await dialog({ title, fields: [search, list], confirm })
  return res ? [...chosen] : null
}

// From a file's menu: which of your projects it's part of.
export async function projectsDialog (docId, title) {
  const projects = state.files.filter((f) => f.kind === 'project' && !f.trashedAt && f.docId !== docId && can(f, 'edit'))
  const now = new Set((state.files.find((f) => f.docId === docId)?.projects || []).filter((p) => p.linked).map((p) => p.id))
  const other = el('input', { name: '__new', maxlength: '200', autocomplete: 'off', placeholder: $t('New project name') })
  const res = await dialog({
    title: $t('Link “{title}” to a project', { title: title || $t('Untitled') }),
    body: $t('The file isn’t moved, and this doesn’t give anyone access. To share it with everyone in a project, move it to the project’s folder.'),
    fields: [...projects.map((p) => el('label', { class: 'check' }, el('input', { type: 'checkbox', name: p.docId, checked: now.has(p.docId) || null }), p.title || $t('Untitled project'))), el('label', { class: 'field' }, projects.length ? $t('Or create a new one') : $t('Create project'), other)],
    confirm: $t('Done')
  })
  if (!res) return
  try {
    const { __new: name, ...on } = res.data
    if (name.trim()) { const id = await cp.work('createProject', name.trim(), null); await cp.work('linkToProject', id, [docId]) }
    for (const p of projects) if (on[p.docId] !== now.has(p.docId)) await cp.work(on[p.docId] ? 'linkToProject' : 'unlinkFromProject', p.docId, on[p.docId] ? [docId] : docId)
  } catch (err) { toast(cleanError(err)) }
}

// In the bar of an open file: the projects it's part of.
export function partOf (file) {
  const projects = file?.projects || []
  if (!projects.length) return null
  return el('button', { type: 'button', class: 'part-of', title: $t('Part of {listNames}', { listNames: listNames(projects.map((p) => ({ name: p.title }))) }), onclick: (e) => (projects.length === 1 ? openFile(projects[0].id) : openMenu(e.currentTarget, projects.map((p) => ({ label: p.title, icon: icons.project, onSelect: () => openFile(p.id) })), { label: $t('{n, plural, one {# project} other {# projects}}', { n: projects.length }) })) },
    $t('Part of {projectsCount, plural, one {{title}} other {{projectsCount, plural, one {# project} other {# projects}}}}', { projectsCount: projects.length, title: projects[0].title }))
}
