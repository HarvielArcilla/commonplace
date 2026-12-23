// A project's window: its rooms (project-rooms.js). Home says what it's for,
// how it's going, what's next and what's in it; Work is its tasks
// (tasks-view.js); Requests, what other people asked of it. Files is its
// folder, in the Drive. The plan and the tasks are in the file's Y.Doc
// (@commonplace/projects/model); everything about other files comes from the
// Drive (drive/parts/projects.js).

import { readProject, setPlan, PLAN, STATUSES } from '@commonplace/projects/model'
import { $, el, svg, ago, toast, openMenu, dialog, selectField, cleanError, listNames, plural } from './ui.js'
import { icons, kindIcon } from './icons.js'
import { state, cp, openFile, can } from './state.js'
import { setToolbar } from './toolbar.js'
import { taskList, progress, dayName, day } from './work-view.js'
import { mountTasks } from './tasks-view.js'
import { projectCards } from './task-cards.js'
import { requestsPanel } from './requests-view.js'
import { addLine } from './task-entry.js'
import { roomTabs, openFiles } from './project-rooms.js'

const FEW = 8

export function mountProject (o, { initialContent = null } = {}) {
  const v = { o, writable: true, all: false, info: null, room: 'home' }
  const plan = o.ydoc.getMap(PLAN)
  v.goal = el('textarea', { class: 'project-goal', rows: '1', maxlength: '4000', placeholder: 'What is this for, and when is it done?', 'aria-label': 'What this project is for', oninput: () => { setPlan(o.ydoc, { goal: v.goal.value }); grow() } })
  const grow = () => { v.goal.style.height = 'auto'; v.goal.style.height = `${v.goal.scrollHeight}px` }
  v.head = el('div', { class: 'project-head' })
  v.body = el('div', { class: 'project-body' })
  const tabs = $('#doc-rooms')
  tabs.hidden = false
  const boxes = { home: el('div', { class: 'project-room' }, el('div', { class: 'project-page' }, v.goal, v.head, v.body)), work: el('div', { class: 'project-room project-work', hidden: true }), requests: el('div', { class: 'project-room queue-page', hidden: true }) }
  $('#desk').replaceChildren(el('div', { class: 'project' }, ...Object.values(boxes)))
  setToolbar([])

  const kept = projectCards(o.docId, o.ydoc)
  const tasks = mountTasks(o, { into: boxes.work })
  tasks.show(false)
  let stopRequests = null
  const drawTabs = () => tabs.replaceChildren(roomTabs(o.docId, v.room, { go: v.go }))
  // Moves to a room; what: a task or a request to open there.
  v.go = (room, what = null) => {
    if (room === 'requests') {
      const queue = state.files.find((f) => f.docId === o.docId)?.project?.queue
      if (!queue) return
      stopRequests?.()
      stopRequests = requestsPanel(boxes.requests, queue.id, { request: what })
    }
    v.room = room
    for (const [name, box] of Object.entries(boxes)) box.hidden = name !== room
    if (room !== 'work') setToolbar([])
    tasks.show(room === 'work', what)
    if (room === 'home') { grow(); refresh() }
    drawTabs()
    o.refreshMargin()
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
    if (state.open !== o || v.room !== 'home') { drawTabs(); return }
    showPlan()
    if (v.body.contains(document.activeElement) && document.activeElement.matches('input:not([type=checkbox])')) return // (typing a task)
    drawBody(v)
  }
  v.refresh = refresh
  let timer = 0
  const soon = () => { timer ||= setTimeout(() => { timer = 0; refresh() }, 250) }
  plan.observe(showPlan)
  window.addEventListener('commonplace:files', soon)
  showPlan()
  refresh()

  if (initialContent?.card) kept.ready.then(() => { if (state.open === o) v.go('work', initialContent.card) })
  else if (initialContent?.request) v.go('requests', initialContent.request)
  else if (['work', 'requests'].includes(initialContent?.room)) v.go(initialContent.room)

  return {
    focus: () => {},
    get margin () { return v.room === 'work' ? tasks.margin : false },
    get noToolbar () { return v.room !== 'work' },
    setEditable (writable) { tasks.setEditable(writable); if (writable !== v.writable) { v.writable = writable; showPlan(); if (v.info) drawBody(v) } },
    notes: () => (v.room === 'work' ? tasks.notes() : []),
    preview (update) { if (v.room !== 'work') v.go('work'); return tasks.preview(update) },
    exportPayload: tasks.exportPayload,
    exportFormats: tasks.exportFormats,
    exportHints: tasks.exportHints,
    comments: false, // (each task has its own, in its file)
    destroy () { clearTimeout(timer); tabs.hidden = true; tabs.replaceChildren(); stopRequests?.(); plan.unobserve(showPlan); window.removeEventListener('commonplace:files', soon); tasks.destroy(); kept.stop() }
  }
}

// Status, when it's due, how far along.
function drawHead (v, p) {
  const { ydoc } = v.o
  const t = v.info?.tasks
  const status = el('select', { class: 'tool-select', 'aria-label': 'Status', disabled: !v.writable || null, onchange: (e) => setPlan(ydoc, { status: e.target.value }) },
    ...Object.entries(STATUSES).map(([k, name]) => el('option', { value: k, selected: k === p.status || null }, name)))
  const late = p.due && p.due < day() && p.status !== 'done'
  v.head.replaceChildren(status,
    v.writable
      ? el('label', { class: `project-due${late ? ' late' : ''}` }, 'Due', el('input', { type: 'date', value: p.due || '', 'aria-label': 'Due', onchange: (e) => setPlan(ydoc, { due: e.target.value }) }))
      : p.due ? el('span', { class: `project-due${late ? ' late' : ''}` }, `Due ${dayName(p.due)}`) : '',
    p.doneAt ? el('span', { class: 'project-note' }, `Finished ${dayName(new Date(p.doneAt).toLocaleDateString('sv'))}`) : '',
    t?.total ? progress(t.done, t.total) : '')
}

function drawBody (v) {
  const { info, writable } = v
  if (!info) return
  const { tasks } = info
  const own = tasks.boards.find((b) => b.own)
  const lists = tasks.boards.filter((b) => !b.own)
  const rest = info.links.filter((l) => l.here)
  const given = info.links.filter((l) => !l.here && l.given)
  const without = info.links.filter((l) => !l.here && !l.given)
  const sections = []

  // Two of us made this folder a project at once.
  for (const t of writable ? info.twins : []) {
    sections.push(el('p', { class: 'project-apart' }, `This folder has another project file, “${t.title || 'Untitled'}”. Only this one counts. `,
      el('button', { type: 'button', class: 'link-button', onclick: () => act(async () => { await cp.work('mergeWork', v.o.docId, t.docId); toast('Its lists and sprints are here now') }, v) }, 'Bring its lists and sprints in here')))
  }
  if (writable && !info.folder && !info.twins.length && !state.files.find((f) => f.docId === v.o.docId)?.folderId) {
    sections.push(el('p', { class: 'project-apart' }, 'This project only links to things. ', el('button', { type: 'button', class: 'link-button', onclick: () => act(() => cp.work('giveFolder', v.o.docId), v) }, 'Give it a folder'), ', and whatever’s in the folder is in the project.'))
  }

  // What I've been given here and haven't taken.
  if (given.length) {
    const from = [...new Map(given.map((l) => [l.by, { name: l.byName || 'Someone' }])).values()]
    sections.push(el('p', { class: 'project-apart' }, `${listNames(from)} gave you ${given.length === 1 ? 'something' : `${given.length} things`} that belong${given.length === 1 ? 's' : ''} here. `,
      el('button', { type: 'button', class: 'link-button', onclick: (e) => { e.target.disabled = true; act(async () => { for (const l of given) await cp.work('takeGiven', v.o.docId, l.id) }, v) } }, given.length === 1 ? 'Get it' : 'Get them')))
  }

  // What its people can't open, of what I may share (and haven't given yet).
  const apart = writable ? info.links.filter((l) => l.here && !l.trashed && l.manage && l.cannot.some((p) => !p.given)) : []
  if (apart.length) {
    const who = [...new Map(apart.flatMap((l) => l.cannot.filter((p) => !p.given)).map((p) => [p.userId, p])).values()]
    sections.push(el('p', { class: 'project-apart' }, `${listNames(who)} can’t open ${apart.length === 1 ? `“${apart[0].title}”` : `${apart.length} of the things linked here`}. `, el('button', { type: 'button', class: 'link-button', onclick: () => giveDialog(v, apart, who) }, 'Give access…')))
  }

  // What there is to do, in the project and the task lists in it.
  const shown = v.all ? tasks.open : tasks.open.slice(0, FEW)
  const sprint = tasks.sprint
  sections.push(section('Next', tasks.open.length || null, [action('Open Work', () => v.go('work'))],
    sprint ? el('p', { class: 'page-note' }, `${sprint.name}: ${sprint.done} of ${plural(sprint.cards, 'task')} done${sprint.end ? `, ${sprint.end < day() ? 'ended' : 'ends'} ${dayName(sprint.end)}` : ''}`) : null,
    tasks.open.length ? taskList(shown, { where: lists.length > 0, who: true, changed: v.refresh, open: (t) => (t.board === v.o.docId ? v.go('work', t.id) : openFile(t.board, { card: t.id })) }) : el('p', { class: 'page-hint' }, tasks.total ? 'Everything’s done.' : 'What needs doing first?'),
    tasks.open.length > shown.length ? el('button', { type: 'button', class: 'link-button', onclick: () => { v.all = true; drawBody(v) } }, `Show all ${tasks.open.length}`) : null,
    own?.edit ? addTask(v) : null))
  const plans = [...tasks.milestones.map((m) => ({ ...m, icon: '⚑' })), ...tasks.epics.map((e) => ({ ...e, icon: '◆' }))].sort((a, b) => (a.due || '9').localeCompare(b.due || '9'))
  if (plans.length) {
    sections.push(section('Milestones and epics', null, null, el('ul', { class: 'project-links' }, ...plans.map((p) => el('li', { class: 'project-link' },
      el('span', { class: 'plan-mark', 'aria-hidden': 'true' }, p.icon), el('button', { type: 'button', class: 'work-title', onclick: () => v.go('work', p.id) }, p.title),
      p.due ? el('span', { class: `work-due${p.due < day() ? ' late' : ''}` }, dayName(p.due)) : null, p.total ? progress(p.done, p.total) : null)))))
  }
  if (info.projects.length) {
    sections.push(section('Projects in it', null, null, el('ul', { class: 'project-links' }, ...info.projects.map((p) => { const icon = svg(icons.project); icon.classList.add('kind-project'); return el('li', { class: 'project-link' }, icon, el('button', { type: 'button', class: 'work-title', onclick: () => openFile(p.docId) }, p.title || 'Untitled project'), p.due ? el('span', { class: 'work-due' }, dayName(p.due)) : null, p.status === 'active' ? null : el('span', { class: 'work-where' }, STATUSES[p.status]), p.total ? progress(p.done, p.total) : null) }))))
  }
  if (info.folder) {
    sections.push(section('Files', info.files.count || null, [action('Open Files', () => openFiles(info.folder.id))],
      info.files.count
        ? el('ul', { class: 'project-links' }, ...info.files.latest.map((id) => state.files.find((f) => f.docId === id)).filter(Boolean).map((f) => {
          const list = lists.find((b) => b.docId === f.docId)
          return fileRow(f, list?.total ? progress(list.done, list.total) : el('span', { class: 'work-where' }, `${f.lastChangedBy ? `${f.lastChangedBy}, ` : ''}${ago(f.lastChangeAt || f.addedAt)}`),
            list?.edit && writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-small', title: 'Its tasks move into this project, and the list goes to the trash', onclick: () => act(async () => { const n = await cp.work('mergeWork', v.o.docId, f.docId); toast(`Moved ${plural(n, 'task')} into the project`) }, v) }, 'Bring in') : null)
        }))
        : el('p', { class: 'page-hint' }, 'Whatever you put in this project’s folder is part of it, for everyone who has the folder.')))
  }
  if (rest.length || without.length || !info.folder) {
    sections.push(section('Kept elsewhere', null, writable ? [action('Link files…', () => pickAndLink(v))] : null,
      rest.length || without.length
        ? el('ul', { class: 'project-links' }, ...rest.map((l) => { const b = lists.find((x) => x.docId === l.id); return linkRow(v, l, b?.total ? [progress(b.done, b.total)] : []) }), without.length ? el('li', { class: 'project-link away' }, svg(icons.file), el('span', { class: 'work-title' }, notMine(v, without))) : null)
        : el('p', { class: 'page-hint' }, 'Link whatever belongs to this work. Files stay where they are, and only people who have them can open them.')))
  } else if (writable) sections.push(el('p', { class: 'page-hint page-section' }, el('button', { type: 'button', class: 'link-button', onclick: () => pickAndLink(v) }, 'Link something kept elsewhere…')))
  if (tasks.finished.length) sections.push(section('Finished lately', null, null, taskList(tasks.finished.slice(0, 5), { where: lists.length > 0, who: true, done: true, changed: v.refresh })))
  v.body.replaceChildren(...sections)
}

const section = (title, count, actions, ...content) => el('section', { class: 'page-section' },
  el('h2', {}, title, count ? el('span', { class: 'page-count' }, String(count)) : null, actions ? el('span', { class: 'page-actions' }, ...actions) : null), ...content)
const action = (label, onclick) => el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick }, label)

const fileRow = (f, ...rest) => { const icon = svg(kindIcon(f.kind, f.thumb?.kind)); icon.classList.add(`kind-${f.kind}`); return el('li', { class: 'project-link' }, icon, el('button', { type: 'button', class: 'work-title', onclick: () => openFile(f.docId) }, f.title || 'Untitled'), ...rest) }

// Something the project links that I have.
function linkRow (v, l, extra = []) {
  const f = state.files.find((x) => x.docId === l.id)
  const off = v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon link-off', 'aria-label': `Take ${l.title || 'this'} out of the project`, title: 'Take out of the project (the file stays where it is)', onclick: () => act(() => cp.work('unlinkFromProject', v.o.docId, l.id), v) }, '×') : null
  const icon = svg(l.type === 'folder' ? icons.sharedFolder : kindIcon(f?.kind, f?.thumb?.kind))
  if (l.type !== 'folder' && f) icon.classList.add(`kind-${f.kind}`)
  return el('li', { class: 'project-link' }, icon,
    el('button', { type: 'button', class: 'work-title', onclick: () => (l.type === 'folder' ? openFiles(l.id) : openFile(l.id)) }, l.title || 'Untitled'),
    l.trashed ? el('span', { class: 'work-where' }, 'in the trash') : null,
    ...extra,
    off)
}

// What's linked that I don't have: how much, and who to ask.
function notMine (v, links) {
  const ask = [...new Map(links.filter((l) => l.by && l.by !== state.me.userId).map((l) => [l.by, { name: l.byName }])).values()]
  return `${links.length === 1 ? 'Something is' : `${links.length} things are`} linked here that you don’t have.${ask.length ? ` Ask ${listNames(ask)}.` : ''}`
}

async function act (fn, v) {
  try { await fn() } catch (err) { toast(cleanError(err)) }
  await v.refresh()
}

async function giveDialog (v, links, who) {
  const boxes = links.map((l) => el('label', { class: 'check' }, el('input', { type: 'checkbox', name: l.id }), l.title || 'Untitled'))
  const all = el('button', { type: 'button', class: 'link-button', onclick: () => { for (const b of boxes) b.firstElementChild.checked = true } }, 'Choose all')
  const res = await dialog({
    title: `Give ${listNames(who)} access`,
    body: 'Choose what they get. It waits for them in this project, and they’re in once they take it.',
    fields: [...boxes, links.length > 2 ? all : null, selectField({ label: 'They can', name: '__role', value: 'viewer', options: [{ value: 'viewer', label: 'View' }, { value: 'commenter', label: 'Comment' }, { value: 'editor', label: 'Edit' }] })].filter(Boolean),
    confirm: 'Give access',
    validate: (d) => (links.some((l) => d[l.id]) ? null : 'Choose at least one.')
  })
  if (!res) return
  act(async () => {
    const r = await cp.work('giveLinked', v.o.docId, links.filter((l) => res.data[l.id]).map((l) => l.id), res.data.__role)
    toast(r.not.length ? `Couldn’t give ${r.not.map((n) => `“${n.title}”`).join(', ')}: ${r.not[0].why}` : `Waiting for ${listNames(who)} in the project`, null, { timeout: r.not.length ? 8000 : null })
  }, v)
}

function addTask (v) {
  const input = el('input', { class: 'project-add', placeholder: 'Add a task', 'aria-label': 'Add a task', maxlength: '500', title: 'You can write #label, @person, !high or a day in it' })
  return el('form', { class: 'project-add-row', onsubmit: (e) => { e.preventDefault(); if (!addLine({ o: v.o, ydoc: v.o.ydoc }, input.value)) return; input.value = ''; input.blur(); setTimeout(async () => { await v.refresh(); v.body.querySelector('.project-add')?.focus() }, 120) } }, input)
}

async function pickAndLink (v) {
  const taken = new Set([v.o.docId, ...v.info.links.map((l) => l.id)])
  const ids = await pickFiles({ title: 'Link files and folders', confirm: 'Link', taken })
  if (ids?.length) act(() => cp.work('linkToProject', v.o.docId, ids), v)
}

// ---- used elsewhere too -------------------------------------------------------------

// Choose files (and shared folders) by name. Resolves to their ids, or null.
export async function pickFiles ({ title, confirm, taken = new Set() }) {
  const all = [
    ...state.folders.filter((f) => f.shared).map((f) => ({ id: f.id, title: f.name, icon: svg(icons.sharedFolder) })),
    ...state.files.filter((f) => f.kind !== 'folder' && !f.trashedAt && f.supported && !f.waitingForPeer).map((f) => { const icon = svg(kindIcon(f.kind, f.thumb?.kind)); icon.classList.add(`kind-${f.kind}`); return { id: f.docId, title: f.title || 'Untitled', icon } })
  ].filter((x) => !taken.has(x.id))
  const chosen = new Set()
  const search = el('input', { type: 'search', placeholder: 'Search by name', 'aria-label': 'Search by name', autocomplete: 'off', oninput: () => draw() })
  const list = el('ul', { class: 'pick-list' })
  function draw () {
    const q = search.value.trim().toLowerCase()
    const some = all.filter((x) => x.title.toLowerCase().includes(q)).sort((a, b) => chosen.has(b.id) - chosen.has(a.id)).slice(0, 60)
    list.replaceChildren(...(some.length ? some.map((x) => el('li', {}, el('label', { class: 'pick-row' }, el('input', { type: 'checkbox', checked: chosen.has(x.id) || null, onchange: (e) => (e.target.checked ? chosen.add(x.id) : chosen.delete(x.id)) }), x.icon, el('span', {}, x.title)))) : [el('li', { class: 'page-hint' }, all.length ? 'Nothing by that name.' : 'There’s nothing to link yet.')]))
  }
  draw()
  const res = await dialog({ title, fields: [search, list], confirm })
  return res ? [...chosen] : null
}

// From a file's menu: which of your projects it's part of.
export async function projectsDialog (docId, title) {
  const projects = state.files.filter((f) => f.kind === 'project' && !f.trashedAt && f.docId !== docId && can(f, 'edit'))
  const now = new Set((state.files.find((f) => f.docId === docId)?.projects || []).filter((p) => p.linked).map((p) => p.id))
  const other = el('input', { name: '__new', maxlength: '200', autocomplete: 'off', placeholder: 'A new project’s name' })
  const res = await dialog({
    title: `Link “${title || 'Untitled'}” to a project`,
    body: 'It stays where it is, and nobody gets access to it by this. (To put it in a project for everyone there, move it to the project’s folder.)',
    fields: [...projects.map((p) => el('label', { class: 'check' }, el('input', { type: 'checkbox', name: p.docId, checked: now.has(p.docId) || null }), p.title || 'Untitled project')), el('label', { class: 'field' }, projects.length ? 'Or start one' : 'Start a project', other)],
    confirm: 'Done'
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
  return el('button', { type: 'button', class: 'part-of', title: `Part of ${listNames(projects.map((p) => ({ name: p.title })))}`, onclick: (e) => (projects.length === 1 ? openFile(projects[0].id) : openMenu(e.currentTarget, projects.map((p) => ({ label: p.title, icon: icons.project, onSelect: () => openFile(p.id) })), { label: plural(projects.length, 'project') })) },
    `Part of ${projects.length === 1 ? projects[0].title : plural(projects.length, 'project')}`)
}
