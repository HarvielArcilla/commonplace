// commonDrive: list and icon views, personal folders, filters and sorting.
// The sidebar of places is drive-nav.js.

import { $parts, $t, locale, within } from '@commonplace/words'
import { initLocal, drawLocal, renderLocalCrumbs, localNewMenu, copyPath, goLocal } from './local-view.js'
import { isPageFile } from './page-frame.js'
import { look, initKeys, keepPlace } from './look.js'
import { drawLong } from './long-list.js'
import { thumbnail } from './thumbs.js'
import { $, el, svg, ago, listNames, toast, openMenu, dialog, promptText, confirmAction, cleanError } from './ui.js'
import { icons, kindIcon } from './icons.js'
import { folderFront, homeEntry, asHomeEntry } from './folder-front.js'
import { aiEntry } from './ai-view.js'
import { automateEntry } from './automations-view.js'
import { cloneDialog } from './git-view.js'
import { fromAppDialog, moveInFrom } from './move-in-view.js'
import { newCodeFile } from './code-view.js'
import { chatButton, closeChat, chatOpenFor } from './chat-view.js'
import { callButton } from './calls.js'
import { state, cp, statusNotes, savePrefs, editorRole, ROLE_LABEL } from './state.js'
import { checkPerson } from './access-view.js'
import { shareDialog, shareFolder, refreshLists, setSyncMode, moveInDialog } from './share.js'
import { restoreDialog } from './recovery-view.js'
import { conflictsDialog } from './conflicts.js'
import { initNav, renderNav, isPinned, togglePin, folderIcon, goView, viewName } from './drive-nav.js'
import { VIEWS, manyOf } from './more.js'
import { statusCell } from './status-marks.js'
import { drawWork, day, dayName } from './work-view.js'
import { drawSummary } from './summary-view.js'
import { allTags, tagMarks, tagMenu, tagsDialog } from './tags-view.js'
import { projectsDialog } from './project-view.js'
import { roomTabs } from './project-rooms.js'
import { drawRequests } from './requests-view.js'

// Pages of the Drive that aren't lists of files.
const PAGES = { work: drawWork, requests: drawRequests, summary: drawSummary }

let handlers = { openDocument: async () => {}, openJoinDialog: () => {}, localOf: () => null, driveShown: () => true, showDrive: () => {} }

// A web page shows as a preview over the Drive first; everything else opens.
function openFromDrive (f) {
  // (A web page is something to see first; its code is a click away.)
  if (isPageFile(f)) look([itemOf(f)], 0); else handlers.openDocument(f.docId)
}

// A file in the list, for look.js.
const itemOf = (f) => ({
  key: f.docId,
  title: f.title || $t('Untitled'),
  file: f,
  source: { docId: f.docId },
  open: () => handlers.openDocument(f.docId),
  edit: f.kind === 'file' && isPageFile(f)
    ? [$t('Edit a copy in commonCode'), async () => {
        try { const id = await cp.uploadToCode(f.docId); if (id) handlers.openDocument(id) } catch (err) { toast(cleanError(err)) }
      }]
    : null
})
export function initDrive (h) {
  handlers = h
  initKeys({ remove: (item) => (item.remove ? item.remove() : item.file && !item.file.trashedAt ? trashFile(item.file) : null) })
  initNav({ goTo, folderStats, openDocument: (id) => handlers.openDocument(id) })
  initLocal({ openDocument: (id, opts) => handlers.openDocument(id, opts), render: renderDrive, localOf: (id) => handlers.localOf(id), seen: () => handlers.driveShown(), show: () => handlers.showDrive(), shared: (spaceId) => { goTo(spaceId); setTimeout(() => shareDialog(spaceId), 300) } })
  $('[data-action="new"]').addEventListener('click', (e) => (state.local ? localNewMenu(e.currentTarget) : openNewMenu(e.currentTarget)))
  for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => { state.prefs.mode = b.dataset.view; savePrefs(); renderDrive() })
  $('#type-filter').addEventListener('change', (e) => { state.prefs.type = e.target.value; savePrefs(); renderDrive() })
  $('#sort').addEventListener('change', (e) => { state.prefs.sort = e.target.value; savePrefs(); renderDrive() })
  $('#search').addEventListener('input', (e) => { state.query = e.target.value; renderDrive() })
  $('#search').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.target.value = ''; state.query = ''; renderDrive() } })
  $('#search').addEventListener('blur', () => renderControls())
  cp.onAddProgress((n, of) => { if (adding) toast($t('Adding {n} of {of}…', { n: n + 1, of }), null, { timeout: 60000 }) })
  // Files dragged in from the computer are copied into the folder on screen.
  const drive = $('#drive-view')
  drive.addEventListener('dragover', (e) => {
    if (!e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes(DRAG_TYPE)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    drive.classList.add('drop-files')
  })
  drive.addEventListener('dragleave', (e) => { if (!drive.contains(e.relatedTarget)) drive.classList.remove('drop-files') })
  drive.addEventListener('drop', (e) => {
    drive.classList.remove('drop-files')
    if (!e.dataTransfer.files.length || e.dataTransfer.types.includes(DRAG_TYPE)) return
    e.preventDefault()
    addFiles(e.dataTransfer.files)
  })
}

// Files from this computer, into the folder on screen: dropped here, or
// picked ('files' or 'folder'). Asked once how they should come in, when any
// of them is something an app here edits.
let adding = false
export async function addFiles (from, { together = null } = {}) {
  const folderId = state.folderId
  try {
    const paths = typeof from === 'string' ? await cp.pickToAdd(from) : cp.droppedPaths([...from])
    if (!paths?.length) return
    const { files, own, name, from: app } = await cp.lookAtFiles(paths)
    if (app) { await moveInFrom(app, paths, folderId, goTo); return }
    if (!files) { toast($t('That folder contains no files.')); return }
    const as = !own ? false : together ?? await howToAdd(files, own, name)
    if (as === null) return
    adding = files > 5
    const res = await cp.addFiles(paths, folderId, as)
    adding = false
    if (res.failed.length) { toast($t('{hasDone, select, true {Added {done, plural, one {# file} other {# files}}. } other {}}Couldn’t add {failed}{isFailedCount, select, true { and {failedCount} more} other {}}', { done: res.done ? res.done : '', hasDone: Boolean(res.done), failed: res.failed.slice(0, 3).join('; '), failedCount: res.failed.length > 3 ? res.failed.length - 3 : '', isFailedCount: res.failed.length > 3 }), null, { timeout: 9000 }); if (!res.done) return }
    const one = files === 1 ? res.first : null
    if (one && !one.whole) {
      await handlers.openDocument(one.docId, { initialContent: one.content })
      toast($t('Added{hasNote, select, true { {note}} other {}}{hasWarningText, select, true {. {warningText}} other {{hasWarnings, select, true {. Some formatting couldn’t be preserved.} other {}}}}', { note: one.note ? one.note : '', hasNote: Boolean(one.note), warningText: one.warningText ? one.warningText : '', hasWarnings: !(one.warningText) && Boolean(one.warnings), hasWarningText: Boolean(one.warningText) }))
    } else if (!res.failed.length) toast($t('Added {done, plural, one {# file} other {# files}}', { done: res.done }))
  } catch (err) { toast(cleanError(err)) } finally { adding = false }
}

async function howToAdd (files, own, name) {
  const choice = (value, label, hint) => el('label', { class: 'choice' }, el('input', { type: 'radio', name: 'as', value, checked: value === 'own' || null }), el('span', {}, el('span', {}, label), el('span', { class: 'hint' }, hint)))
  const res = await dialog({
    title: name ? $t('Add {name}', { name }) : $t('Add {files, plural, one {# file} other {# files}}', { files }),
    fields: [el('fieldset', { class: 'choices', 'aria-label': $t('Import options') },
      choice('own', $t('Convert to edit together'), own < files ? $t('Converts {own, plural, one {# file} other {# files}} to commonplace files that you can edit with others. The rest are kept as is.', { own }) : $t('Converts to commonplace files that you can edit with others.')),
      choice('whole', $t('Keep original format'), $t('Adds the {hasName, select, true {original file} other {original files}} to view, share and download. You can make an editable copy later.', { hasName: Boolean(name) })))],
    confirm: $t('Add')
  })
  return res?.action === 'confirm' ? res.data.as === 'own' : null
}

// ---- data relays ------------------------------------------------------------

const folderById = (id) => state.folders.find((f) => f.id === id) || null
// Files proper: shared folders are documents too, but show as folders.
// Files in the trash show only in the trash.
const docs = () => state.files.filter((f) => f.kind !== 'folder' && !f.trashedAt)
const trashed = () => state.files.filter((f) => f.kind !== 'folder' && f.trashedAt)
const inTrash = () => state.prefs.filter === 'trash'
// (A folder that's a project opens on its home.)
const openFolder = (f) => (f.project ? handlers.openDocument(f.project) : goTo(f.id))
const canChange = (f) => !f?.shared || editorRole(f.role)

function folderPath (id) {
  const path = []
  for (let f = folderById(id); f; f = folderById(f.parentId)) path.unshift(f)
  return path
}

function descendantIds (id) {
  const out = new Set([id])
  let grew = true
  while (grew) {
    grew = false
    for (const f of state.folders) if (f.parentId && out.has(f.parentId) && !out.has(f.id)) { out.add(f.id); grew = true }
  }
  return out
}

function folderStats (id) {
  const ids = descendantIds(id)
  const files = docs().filter((f) => ids.has(f.folderId) && !f.project?.folderId)
  // (A project's tasks are in the project; loose ones show here as one thing.)
  const loose = files.some((f) => f.kind === 'task' && !f.projects?.some((p) => !p.linked))
  return {
    items: files.filter((f) => f.kind !== 'task').length + (loose ? 1 : 0) + state.folders.filter((f) => f.parentId === id).length,
    lastActivityAt: files.reduce((m, f) => Math.max(m, f.lastActivityAt || 0), 0),
    live: files.filter((f) => f.sync.live).length
  }
}

// The tag whose files are showing, in lowercase.
const tagHere = () => (state.prefs.filter.startsWith('tag:') ? state.prefs.filter.slice(4) : null)
const tagName = () => allTags().find((t) => t.name.toLowerCase() === tagHere())?.name || tagHere()

// Whether the tasks here are open (see visibleItems), and where "here" is.
const placeKey = () => `${state.prefs.filter} ${state.folderId || ''}`
const inTasks = () => state.tasksOf === placeKey()
const openTasks = () => { state.tasksOf = placeKey(); renderDrive() }

const RECENT_MS = 30 * 864e5 // Recent: changed in the last 30 days

function matchesFilters (f) {
  const { filter, type } = state.prefs
  if (filter === 'mine' && f.role !== 'owner') return false
  if (filter === 'shared' && f.role === 'owner') return false
  if (filter === 'starred' && !f.starred) return false
  if (filter === 'recent' && !(f.lastActivityAt > Date.now() - RECENT_MS)) return false
  if (tagHere() && !(f.tags || []).some((t) => t.name.toLowerCase() === tagHere())) return false
  if (type !== 'all' && f.kind !== type) return false
  return true
}

const byName = new Intl.Collator(locale(), { sensitivity: 'base', numeric: true })

function visibleItems () {
  const q = state.query.trim().toLowerCase()
  const searching = q.length > 0
  // Starred files and the trash are gathered from every folder.
  const everywhere = searching || ['starred', 'trash', 'recent', 'shared', 'mine'].includes(state.prefs.filter) || Boolean(tagHere()) || state.prefs.type !== 'all'
  const inFolder = (f) => (f.folderId || null) === (state.folderId || null)
  // (A project is its folder here, and an organization's queues are under
  // Requests, so neither is a file here as well.)
  const elsewhere = (f) => Boolean(f.project?.folderId) || (f.kind === 'requests' && f.org)
  let files = (inTrash() ? trashed() : docs()).filter((f) => (everywhere || (inFolder(f) && !elsewhere(f))) && matchesFilters(f))
  // (#word finds a tag.)
  if (searching) files = files.filter((f) => (q.startsWith('#') ? (f.tags || []).some((t) => t.name.toLowerCase().startsWith(q.slice(1))) : `${f.title} ${f.preview} ${(f.tags || []).map((t) => t.name).join(' ')}`.toLowerCase().includes(q)))
  // Tasks are files like any other, but there can be hundreds: they're one
  // row, which opens to them all. What's looked for or chosen shows each.
  const together = !searching && state.prefs.type === 'all' && !['starred', 'trash'].includes(state.prefs.filter) && !tagHere()
  const tasks = together ? files.filter((f) => f.kind === 'task') : []
  if (inTasks() && !tasks.length) state.tasksOf = null
  if (together) files = inTasks() ? tasks : files.filter((f) => f.kind !== 'task')
  let folders = inTasks() || everywhere || state.prefs.filter !== 'all' || state.prefs.type !== 'all'
    ? []
    : state.folders.filter((f) => (f.parentId || null) === (state.folderId || null))
  if (searching) folders = state.folders.filter((f) => f.name.toLowerCase().includes(q))

  inOrder(files, folders)
  if (inTrash()) files.sort((a, b) => b.trashedAt - a.trashedAt)
  // A project is neither a folder nor a file among the others: it's above them.
  const projects = []
  if (!inTrash()) {
    const seen = new Set()
    const take = (file, folder) => { if (file && !seen.has(file.docId)) { seen.add(file.docId); projects.push({ file, folder }) } }
    for (const f of folders) if (f.project) take(projectFile(f.project), f)
    for (const f of files) if (f.kind === 'project') take(f, folderById(f.project?.folderId))
    folders = folders.filter((f) => !f.project || !seen.has(f.project))
    files = files.filter((f) => !seen.has(f.docId))
  }
  return { files, folders, projects, tasks: inTasks() ? [] : tasks, searching: everywhere }
}

const projectFile = (id) => state.files.find((f) => f.docId === id && !f.trashedAt)

// As the Drive is sorted; folders always by name.
function inOrder (files, folders) {
  const by = state.prefs.sort
  const name = (a, b) => byName.compare(a.title || a.name, b.title || b.name)
  const ownerName = (f) => (f.role === 'owner' ? '' : (f.owner?.name || '￿'))
  if (by === 'name' && state.prefs.filter !== 'recent') files.sort(name)
  else if (by === 'owner' && state.prefs.filter !== 'recent') files.sort((a, b) => ownerName(a).localeCompare(ownerName(b)) || name(a, b))
  else files.sort((a, b) => (b.lastActivityAt || 0) - (a.lastActivityAt || 0))
  folders.sort(name)
}

// ---- rendering --------------------------------------------------------------

export function renderDrive () {
  const back = keepPlace()
  drawDrive()
  back()
}

function drawDrive () {
  if (state.folderId && !folderById(state.folderId)) state.folderId = null
  renderNav()
  $('#drive-view').classList.toggle('in-local', Boolean(state.local))
  $('#drive-view').classList.toggle('in-local-file', Boolean(state.local?.room))
  if (state.local) {
    renderLocalCrumbs()
    renderControls()
    drawLocal()
    return
  }
  delete $('#file-list').dataset.localSig
  renderCrumbs()
  const project = state.prefs.filter === 'all' && state.prefs.type === 'all' && !state.query.trim() ? folderById(state.folderId)?.project : null
  $('#folder-rooms').hidden = !project
  if (project) $('#folder-rooms').replaceChildren(roomTabs(project, 'files'))
  renderControls()
  $('#me-name').textContent = state.me?.name || ''
  $('#me-swatch').style.setProperty('--swatch', state.me?.color)

  const list = $('#file-list')
  const page = !state.query.trim() && state.prefs.type === 'all' ? PAGES[state.prefs.filter] : null
  $('#drive-view').classList.toggle('in-page', Boolean(page))
  if (page) { page(list); return }
  list.replaceChildren()
  list.className = `ledger ledger-${state.prefs.mode}`
  const { files, folders, projects, tasks, searching } = visibleItems()

  if (inTrash()) list.append(trashBar(files))
  const front = !searching && state.prefs.filter === 'all' && state.prefs.type === 'all' ? folderFront(folderById(state.folderId)) : null
  if (front) list.append(front)
  if (!docs().length && !state.folders.length && !inTrash()) {
    list.append(emptyState())
    return
  }
  if (!files.length && !folders.length && !tasks.length && !projects.length) {
    const [title, hint] = (state.query.trim()
      ? [$t('No matches'), $t('Try different words, or clear the search.')]
      : inTrash() ? [$t('The trash is empty'), $t('Files you remove from your Drive stay here until you delete them, so you can restore them.')]
        : state.prefs.filter === 'starred' ? [$t('No starred files'), $t('Star a file from its menu to find it here.')]
          : tagHere() ? [$t('No files with this tag'), $t('Tag a file from its menu to find it here.')]
          : state.folderId ? [$t('This folder is empty'), $t('Drag files here, or create a new one in this folder.')]
            : state.prefs.type === 'mail' || state.prefs.type === 'contacts' ? null
            : state.prefs.filter === 'recent' ? [$t('No recent changes'), $t('Files changed in the last 30 days appear here, from every folder.')]
              : [$t('No files match these filters'), $t('Change the filters above to see more.')]) || []
    if (!title) { list.append(state.prefs.type === 'contacts' ? contactsWelcome() : mailWelcome()); return }
    list.append(el('div', { class: 'empty' }, el('h2', {}, title), el('p', {}, hint)))
    return
  }
  if (projects.length) list.append(shelf(projects))
  if (!files.length && !folders.length && !tasks.length) return
  if (state.prefs.mode === 'grid') renderGrid(list, files, folders, tasks, searching)
  else renderList(list, files, folders, tasks, searching)
}

// ---- projects, above everything else ------------------------------------------

// One row of them, until all are asked for.
const inARow = () => Math.max(2, Math.floor(($('#file-list').clientWidth - 48 + 14) / (212 + 14)))
const OVER = new Set(['done', 'paused'])

function shelf (projects) {
  const order = ({ file, folder }) => Math.max(file.lastActivityAt || 0, folder ? folderStats(folder.id).lastActivityAt : 0)
  const all = projects.map((p) => ({ ...p, over: OVER.has(p.file.project?.status), at: order(p) })).sort((a, b) => a.over - b.over || b.at - a.at)
  const few = inARow()
  const some = state.allProjects ? all : all.slice(0, few)
  // How much of each is done, from its tasks here.
  const count = new Map()
  for (const f of state.files) {
    if (f.kind !== 'task' || f.trashedAt || f.thumb?.epic) continue
    for (const p of f.projects || []) if (!p.linked) { const c = count.get(p.id) || { done: 0, total: 0 }; c.total++; if (f.thumb?.done) c.done++; count.set(p.id, c) }
  }
  return el('section', { class: 'shelf', 'aria-label': $t('Projects') },
    el('div', { class: 'shelf-head' }, el('h2', {}, $t('Projects')),
      all.length > few ? el('button', { type: 'button', class: 'link-button', onclick: () => { state.allProjects = !state.allProjects; renderDrive() } }, state.allProjects ? $t('Show fewer') : $t('Show all {allCount}', { allCount: all.length })) : null),
    el('div', { class: 'shelf-cards', role: 'list' }, ...some.map((p) => projectCard(p, count.get(p.file.docId)))))
}

function projectCard ({ file: f, folder, over }, count) {
  const open = () => handlers.openDocument(f.docId)
  const { due } = f.project || {}
  const goal = (f.preview || '').split(' · ').slice(1).join(' · ')
  const late = !over && due && due < day()
  const says = over ? (f.preview || '').split(' · ')[0] : due ? $t('{hasLate, select, true {Overdue since} other {Due}} {dayName}', { hasLate: Boolean(late), dayName: dayName(due) }) : ''
  const live = f.sync.live || (folder && folderStats(folder.id).live)
  const card = el('div', {
    class: `tile project-card${over ? ' over' : ''}`,
    role: 'listitem',
    tabindex: '0',
    title: goal || null,
    'aria-label': [$t('Project {title}', { title: f.title }), count ? $t('{done} of {total, plural, one {# task} other {# tasks}} done', { done: count.done, total: count.total }) : null, says].filter(Boolean).join(', '),
    onclick: (e) => { if (!e.target.closest('.tile-menu') && openable(f)) openFromDrive(f) },
    onkeydown: (e) => { if (e.key === 'Enter' && e.target === card && openable(f)) openFromDrive(f) }
  },
  el('p', { class: 'project-name' }, kindMark(f), el('span', {}, f.title || $t('Untitled project')), live ? el('span', { class: 'status-mark status-live', title: $t('People are in this now') }) : null),
  goal || f.role !== 'owner' ? el('p', { class: 'project-says' }, goal || `${f.owner?.name || $t('Someone')}’s`) : null,
  el('div', { class: 'project-foot' }, el('span', {}, count ? $t('{done} of {total} done', { done: count.done, total: count.total }) : $t('No tasks yet')), says ? el('span', { class: late ? 'late' : null }, says) : null),
  el('span', { class: 'project-meter', 'aria-hidden': 'true' }, el('i', { style: `width:${count ? count.done / count.total * 100 : 0}%` })),
  el('button', { type: 'button', class: 'btn btn-quiet btn-icon tile-menu', 'aria-label': $t('Options for {title}', { title: f.title }), onclick: (e) => (folder ? folderMenu(e.currentTarget, folder) : fileMenu(e.currentTarget, f)) }, svg(icons.more)))
  card.item = { key: folder?.id || f.docId, title: f.title || $t('Untitled'), open }
  if (folder) { draggable(card, { kind: 'folder', id: folder.id }); dropTarget(card, folder.id) }
  return card
}

function trashBar (files) {
  const days = state.trashDays || 30
  return el('div', { class: 'trash-bar' },
    el('span', {}, $t('Files here keep syncing until you delete them from this computer, or automatically after {days, plural, one {# day} other {# days}}. People you shared them with keep their copies.', { days })),
    files.length ? el('button', { type: 'button', class: 'btn btn-quiet btn-danger', onclick: emptyTrash }, $t('Empty trash')) : null)
}

async function emptyTrash () {
  const n = trashed().length
  if (!await confirmAction({ title: $t('Delete {n, plural, one {# file} other {# files}} from this computer?', { n }), body: $t('They’re deleted from all of your computers. People you shared them with keep their copies. This can’t be undone.'), confirm: $t('Delete') })) return
  await cp.emptyTrash()
  toast($t('Deleted {n, plural, one {# file} other {# files}}', { n }))
}

// A star beside the title: shown when starred, offered on hover.
const star = (f) => (f.trashedAt ? null : el('button', {
  type: 'button',
  class: `star-toggle${f.starred ? ' on' : ''}`,
  'aria-pressed': String(Boolean(f.starred)),
  'aria-label': f.starred ? $t('Remove star from {title}', { title: f.title || $t('Untitled') }) : $t('Star {title}', { title: f.title || $t('Untitled') }),
  title: f.starred ? $t('Starred') : $t('Star'),
  onclick: (e) => { e.stopPropagation(); cp.starFile(f.docId, !f.starred) }
}, f.starred ? '★' : '☆'))

function renderCrumbs () {
  // (The chat belongs to the folder: it closes when you leave it.)
  if (chatOpenFor() && chatOpenFor() !== state.folderId) closeChat()
  const nav = $('#crumbs')
  nav.replaceChildren()
  const path = folderPath(state.folderId)
  const app = state.prefs.type !== 'all' ? state.apps.find((a) => a.kind === state.prefs.type) : null
  // (The chips say which part of My Drive this is.)
  const inDrive = !app && CHIPS.some(([id]) => id === state.prefs.filter)
  const root = app ? manyOf(app) : inDrive ? $t('My Drive') : tagHere() ? `#${tagName()}` : VIEWS[state.prefs.filter]?.name
  const crumbs = [{ id: null, name: root, drive: inDrive }, ...(inDrive ? path : []), ...(inTasks() ? [{ name: $t('Tasks'), tasks: true }] : [])]
  crumbs.forEach((c, i) => {
    const last = i === crumbs.length - 1
    if (i > 0) nav.append(el('span', { class: 'crumb-sep', 'aria-hidden': 'true' }, '/'))
    if (last) {
      const title = el('h1', { class: 'crumb current' }, c.name)
      if (c.tasks) nav.append(title)
      else if (c.id) {
        const more = el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Options for folder {name}', { name: c.name }), onclick: (e) => folderMenu(e.currentTarget, folderById(c.id)) }, svg(icons.more))
        nav.append(title, more)
        if (c.shared) nav.append(el('button', { type: 'button', class: 'btn btn-quiet crumb-share', onclick: () => shareDialog(c.id) }, svg(icons.sharedFolder), el('span', {}, sharedNote(c).text)), chatButton(c), callButton(c.id, c.name))
      } else if (c.drive) nav.append(title, el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Options for {name}', { name: c.name }), onclick: (e) => myDriveMenu(e.currentTarget, c.name) }, svg(icons.more)))
      else if (tagHere()) nav.append(title, el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Options for the tag {tagName}', { tagName: tagName() }), onclick: (e) => tagMenu(e.currentTarget, tagName(), (to) => { state.prefs.filter = to ? `tag:${to.toLowerCase()}` : 'all'; savePrefs(); renderDrive() }) }, svg(icons.more)))
      else nav.append(title, ...(app?.kind === 'mail' ? [el('button', { type: 'button', class: 'btn btn-quiet crumb-share', onclick: () => connectMail() }, $t('+ Connect an account'))] : [])) // (a view: Recent, Starred, an app...)
    } else {
      const b = el('button', { type: 'button', class: 'crumb', onclick: () => (c.project && !inTasks() ? openFolder(c) : goTo(c.id)) }, c.name)
      dropTarget(b, c.id)
      nav.append(b)
    }
  })
}

// Over My Drive: all of it, or part. (Other views are under Everything else.)
const CHIPS = [['all', $t('All')], ['recent', $t('Recent')], ['starred', $t('Starred')], ['shared', $t('Shared with me')]]

function renderControls () {
  const { filter, type: only } = state.prefs
  const chips = !state.local && !state.folderId && !state.query && CHIPS.some(([id]) => id === filter)
  $('#view-chips').hidden = !chips
  if (chips) $('#view-chips').replaceChildren(...CHIPS.map(([id, name]) => el('button', { type: 'button', class: 'view-chip', 'aria-pressed': String(id === filter), onclick: () => goView(id, only) }, name)))
  // (A kind of file, or a tag, can be kept in the sidebar as it's shown.)
  const pin = only !== 'all' || filter.startsWith('tag:') ? (filter === 'all' ? ['app', only] : ['view', only === 'all' ? filter : `${filter} ${only}`]) : null
  $('#keep-view').hidden = !pin || Boolean(state.local)
  if (pin) {
    const on = isPinned(...pin)
    $('#keep-view').textContent = on ? $t('In your sidebar') : $t('Add to sidebar')
    $('#keep-view').title = on ? $t('Remove from sidebar') : $t('Add “{viewName}” to the sidebar', { viewName: viewName(filter, only) })
    $('#keep-view').setAttribute('aria-pressed', String(on))
    $('#keep-view').onclick = () => { togglePin(...pin); renderControls() }
  }
  $('.drive-tools .search').hidden = !state.local && !state.query
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === state.prefs.mode))
  const type = $('#type-filter')
  if (type.options.length !== state.apps.length + 1) {
    type.replaceChildren(el('option', { value: 'all' }, $t('All types')), ...state.apps.map((a) => el('option', { value: a.kind }, manyOf(a))))
  }
  type.value = state.prefs.type
  $('#sort').value = state.prefs.sort
}

function emptyState () {
  return el('div', { class: 'empty' },
    el('h2', {}, $t('Your Drive is empty')),
    el('p', {}, $t('Create something new, import a file, or paste an invite you’ve received. Files are stored only on your computer and your collaborators’ computers.')),
    el('div', { class: 'app-tiles' }, ...state.apps.map((a) => el('button', { type: 'button', class: 'app-tile', onclick: () => newDocument(a.type) },
      svg(kindIcon(a.kind)), el('span', { class: 'app-tile-name' }, a.name), el('span', { class: 'app-tile-hint' }, a.description)))),
    el('div', { class: 'bar-actions' },
      el('button', { class: 'btn', onclick: () => addFiles('files') }, $t('Add files')),
      el('button', { class: 'btn', onclick: () => addFiles('folder') }, $t('Add a folder')),
      el('button', { class: 'btn', onclick: () => templateGallery() }, $t('Start from a template')),
      el('button', { class: 'btn btn-quiet', onclick: () => handlers.openJoinDialog() }, $t('Join with invite'))),
    el('p', { class: 'empty-move' }, ...$parts('Moving from another computer? {transfer} or {restore}.', {
      transfer: el('button', { type: 'button', class: 'link-button', onclick: moveInDialog }, $t('Transfer your Drive')),
      restore: el('button', { type: 'button', class: 'link-button', onclick: restoreDialog }, $t('restore from a backup'))
    })))
}

// A file's kind, as its icon in the app's colour.
const kindMark = (f) => { const s = svg(kindIcon(f.kind, f.thumb?.kind)); s.classList.add(`kind-${f.kind}`); return s }

const titleOf = (f) => el('span', { class: f.kind === 'task' && f.thumb?.done ? 'finished' : null }, f.title || $t('Untitled'))
const tasksIcon = () => kindMark({ kind: 'task' })
const lastOf = (files) => files.reduce((m, f) => Math.max(m, f.lastActivityAt || 0), 0)

// The files of a view, as many as fit (long-list.js).
function drawFiles (parent, files, make) {
  const { mode, filter, type, sort } = state.prefs
  drawLong(parent, files, { place: JSON.stringify([mode, filter, type, sort, state.query, state.folderId]), make, item: (f) => (openable(f) ? itemOf(f) : null) })
}

const openable = (f) => f.supported && !f.waitingForPeer

// ---- list view ----------------------------------------------------------------

function renderList (list, files, folders, tasks, searching) {
  list.classList.toggle('flat', searching || !folders.length) // (nothing to open in place)
  list.append(el('div', { class: 'ledger-head', 'aria-hidden': 'true' },
    el('span', {}, $t('Name')), el('span'), el('span', {}, $t('Owner')), el('span', {}, $t('Last modified')), el('span')))

  for (const f of folders) list.append(...folderRows(f, 0, searching))
  if (tasks.length) list.append(tasksRow(tasks, 0, openTasks))
  drawFiles(list, files, (f) => fileRow(f, 0, searching))
}

// Folders open in place, with what's in them below, a step further in.
const MOST_INSIDE = 100
const isSpread = (id) => (state.prefs.spread || []).includes(id)
function spread (id, on) {
  const others = (state.prefs.spread || []).filter((x) => x !== id)
  state.prefs.spread = on ? [...others, id].slice(-200) : others
  savePrefs()
  renderDrive()
}

function folderRows (f, depth, searching = false) {
  const stats = folderStats(f.id)
  const open = !searching && stats.items > 0 && isSpread(f.id)
  const where = searching && f.parentId ? folderPath(f.parentId).map((p) => p.name).join(' / ') : null
  const toggle = searching || !stats.items ? el('span', { class: 'row-twist' }) : el('button', { type: 'button', class: 'row-twist', tabindex: '-1', 'aria-label': $t('{hasOpen, select, true {Hide} other {Show}} the contents of {name}', { hasOpen: Boolean(open), name: f.name }), title: open ? $t('Hide contents') : $t('Show contents'), onclick: (e) => { e.stopPropagation(); spread(f.id, !open) } })
  const row = el('div', {
    class: 'row row-folder',
    role: 'button',
    tabindex: '0',
    style: `--in:${depth}`,
    'aria-expanded': stats.items && !searching ? String(open) : null,
    title: [stats.items ? $t('{n, plural, one {# item} other {# items}}', { n: stats.items }) : $t('Empty'), f.shared ? sharedNote(f).text : null].filter(Boolean).join('\n'),
    'aria-label': $t('Folder {name}, {items, plural, one {# item} other {# items}}', { name: f.name, items: stats.items }),
    onclick: (e) => { if (!e.target.closest('.row-menu')) openFolder(f) },
    onkeydown: (e) => { if (e.key === 'Enter' && e.target === row) { e.preventDefault(); openFolder(f) } }
  },
  el('div', { class: 'row-main' },
    el('p', { class: 'row-title' }, toggle, folderIcon(f), el('span', {}, f.name), el('span', { class: 'row-count' }, String(stats.items || '')), where ? el('span', { class: 'row-where' }, $t('in {where}', { where })) : null)),
  el('div', { class: 'row-status' }, stats.live ? el('span', { class: 'status-mark status-live', title: $t('{live} here now', { live: stats.live }) }) : null),
  el('div', { class: 'row-owner' }, f.shared && f.role !== 'owner' ? f.owner?.name || $t('Someone') : $t('You')),
  el('div', { class: 'row-time' }, ago(stats.lastActivityAt || f.createdAt)),
  el('div', { class: 'row-menu' },
    el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Options for folder {name}', { name: f.name }), onclick: (e) => folderMenu(e.currentTarget, f) }, svg(icons.more))))
  row.item = { key: f.id, title: f.name, open: () => openFolder(f), spread: stats.items && !searching ? (on) => { if (on === open) return false; spread(f.id, on); return true } : null }
  draggable(row, { kind: 'folder', id: f.id })
  dropTarget(row, f.id)
  return open ? [row, ...inside(f, depth + 1)] : [row]
}

function inside (folder, depth) {
  const folders = state.folders.filter((f) => f.parentId === folder.id)
  const here = docs().filter((f) => f.folderId === folder.id && !f.project?.folderId && !(f.kind === 'requests' && f.org))
  const tasks = here.filter((f) => f.kind === 'task')
  const files = here.filter((f) => f.kind !== 'task' && f.kind !== 'project')
  const projects = here.filter((f) => f.kind === 'project')
  inOrder(files, folders)
  // (Projects come first here too, in or out of a folder of their own.)
  const [first, others] = [folders.filter((f) => f.project), folders.filter((f) => !f.project)]
  const left = files.length - MOST_INSIDE
  return [
    ...first.flatMap((f) => folderRows(f, depth)),
    ...projects.map((f) => fileRow(f, depth)),
    ...others.flatMap((f) => folderRows(f, depth)),
    ...(tasks.length ? [tasksRow(tasks, depth, () => (folder.project ? openFolder(folder) : (goTo(folder.id), openTasks())))] : []),
    ...files.slice(0, MOST_INSIDE).map((f) => fileRow(f, depth)),
    ...(left > 0 ? [el('div', { class: 'row-more', style: `--in:${depth}` }, el('button', { type: 'button', class: 'link-button', onclick: () => goTo(folder.id) }, $t('{left} more in {name}', { left: left.toLocaleString(locale()), name: folder.name })))] : [])
  ]
}

const twistless = () => el('span', { class: 'row-twist' })

function tasksRow (tasks, depth, open) {
  const row = el('div', { class: 'row row-folder', role: 'button', tabindex: '0', style: `--in:${depth}`, 'aria-label': $t('{n, plural, one {# task} other {# tasks}}', { n: tasks.length }), onclick: open, onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); open() } } },
    el('div', { class: 'row-main' }, el('p', { class: 'row-title' }, twistless(), tasksIcon(), el('span', {}, $t('Tasks')), el('span', { class: 'row-count' }, tasks.length.toLocaleString(locale())))),
    el('div', { class: 'row-status' }), el('div', { class: 'row-owner' }), el('div', { class: 'row-time' }, ago(lastOf(tasks))), el('div', { class: 'row-menu' }))
  row.item = { key: `tasks ${tasks[0].folderId || ''}`, title: $t('Tasks'), open }
  return row
}

function fileRow (f, depth, searching = false) {
  const ownerName = f.role === 'owner' ? $t('You') : (f.owner?.name || '—')
  const where = searching && f.folderId ? folderPath(f.folderId).map((p) => p.name).join(' / ') : null
  const row = el('div', {
    class: `row${f.trashedAt ? ' row-trashed' : ''}`,
    role: 'button',
    tabindex: '0',
    style: `--in:${depth}`,
    'aria-disabled': openable(f) ? null : 'true',
    title: statusNotes(f).map((n) => n.text).join('\n'),
    'aria-label': `${f.title}, ${f.appName || 'file'}. ${statusNotes(f).map((n) => n.text).join('. ')}`,
    onclick: (e) => { if (!e.target.closest('.row-menu, .status-warn') && openable(f)) openFromDrive(f) },
    onkeydown: (e) => { if (e.key === 'Enter' && openable(f) && e.target === row) { e.preventDefault(); openFromDrive(f) } }
  },
  el('div', { class: 'row-main' },
    el('p', { class: 'row-title' }, twistless(), kindMark(f), titleOf(f), tagMarks(f), star(f), where ? el('span', { class: 'row-where' }, $t('in {where}', { where })) : null)),
  statusCell(f),
  el('div', { class: 'row-owner' }, ownerName),
  el('div', { class: 'row-time', title: f.trashedAt ? $t('Moved to the trash {ago}', { ago: ago(f.trashedAt) }) : f.lastChangedBy ? $t('Changed by {lastChangedBy}', { lastChangedBy: f.lastChangedBy }) : null },
    ago(f.trashedAt || f.lastChangeAt || f.addedAt)),
  el('div', { class: 'row-menu' },
    el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Options for {title}', { title: f.title }), onclick: (e) => fileMenu(e.currentTarget, f) }, svg(icons.more))))
  if (openable(f)) row.item = itemOf(f)
  draggable(row, { kind: 'file', id: f.docId })
  return row
}

// ---- icon view ------------------------------------------------------------------

// Each file a card: its picture, then its name and a line of detail, all
// inside the card.
function renderGrid (list, files, folders, tasks, searching) {
  // Folders first, as a short row of their own; then the files.
  const folderGrid = el('div', { class: 'tiles tiles-folders', role: 'list', 'aria-label': $t('Folders') })
  const grid = el('div', { class: 'tiles', role: 'list', 'aria-label': $t('Files') })
  if (folders.length || tasks.length) list.append(folderGrid)
  list.append(grid)

  for (const f of folders) {
    const stats = folderStats(f.id)
    const tile = el('div', {
      class: 'tile tile-folder',
      role: 'listitem',
      tabindex: '0',
      'aria-label': $t('Folder {name}, {items, plural, one {# item} other {# items}}', { name: f.name, items: stats.items }),
      onclick: (e) => { if (!e.target.closest('.tile-menu')) openFolder(f) },
      onkeydown: (e) => { if (e.key === 'Enter' && e.target === tile) openFolder(f) }
    },
    el('div', { class: 'tile-meta' },
      el('p', { class: 'tile-title' }, folderIcon(f), el('span', {}, f.name)),
      el('p', { class: 'tile-detail' }, el('span', {}, stats.items ? $t('{n, plural, one {# item} other {# items}}', { n: stats.items }) : $t('Empty')), f.shared ? el('span', {}, sharedNote(f).text) : null,
        stats.live ? el('span', { class: 'status-mark status-live', title: $t('{live} here now', { live: stats.live }) }) : null)),
    el('button', { type: 'button', class: 'btn btn-quiet btn-icon tile-menu', 'aria-label': $t('Options for folder {name}', { name: f.name }), onclick: (e) => folderMenu(e.currentTarget, f) }, svg(icons.more)))
    tile.item = { key: f.id, title: f.name, open: () => openFolder(f) }
    draggable(tile, { kind: 'folder', id: f.id })
    dropTarget(tile, f.id)
    folderGrid.append(tile)
  }

  if (tasks.length) {
    const tile = el('div', { class: 'tile tile-folder', role: 'listitem', tabindex: '0', 'aria-label': $t('{n, plural, one {# task} other {# tasks}}', { n: tasks.length }), onclick: openTasks, onkeydown: (e) => { if (e.key === 'Enter') openTasks() } },
      el('div', { class: 'tile-meta' }, el('p', { class: 'tile-title' }, tasksIcon(), el('span', {}, $t('Tasks'))), el('p', { class: 'tile-detail' }, el('span', {}, $t('{n, plural, one {# file} other {# files}}', { n: tasks.length })))))
    tile.item = { key: 'tasks', title: $t('Tasks'), open: openTasks }
    folderGrid.append(tile)
  }

  drawFiles(grid, files, (f) => {
    const tile = el('div', {
      class: `tile volume kind-${f.kind}${openable(f) ? '' : ' tile-disabled'}`,
      role: 'listitem',
      tabindex: '0',
      'aria-label': `${f.title}, ${f.appName || 'file'}. ${statusNotes(f).map((n) => n.text).join('. ')}`,
      onclick: (e) => { if (!e.target.closest('.tile-menu, .status-warn') && openable(f)) openFromDrive(f) },
      onkeydown: (e) => { if (e.key === 'Enter' && openable(f) && e.target === tile) openFromDrive(f) }
    },
    thumbnail(f),
    el('div', { class: 'tile-meta' },
      el('p', { class: 'tile-title' }, titleOf(f), star(f)),
      el('div', { class: 'tile-detail' },
        kindMark(f),
        el('span', { class: 'tile-when' }, searching && f.folderId ? $t('in {name}', { name: folderById(f.folderId)?.name }) : ago(f.trashedAt || f.lastChangeAt || f.addedAt)),
        statusCell(f, { cls: 'tile-status' }))),
    el('button', { type: 'button', class: 'btn btn-quiet btn-icon tile-menu', 'aria-label': $t('Options for {title}', { title: f.title }), onclick: (e) => fileMenu(e.currentTarget, f) }, svg(icons.more)))
    if (openable(f)) tile.item = itemOf(f)
    draggable(tile, { kind: 'file', id: f.docId })
    return tile
  })
}

// ---- drag and drop -----------------------------------------------------------

const DRAG_TYPE = 'application/x-commonplace-item'

function draggable (node, item) {
  node.draggable = true
  node.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(item))
    e.dataTransfer.effectAllowed = 'move'
    node.classList.add('dragging')
  })
  node.addEventListener('dragend', () => node.classList.remove('dragging'))
}

function dropTarget (node, folderId) {
  node.addEventListener('dragover', (e) => {
    if (!e.dataTransfer.types.includes(DRAG_TYPE)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    node.classList.add('drop-over')
  })
  node.addEventListener('dragleave', () => node.classList.remove('drop-over'))
  node.addEventListener('drop', async (e) => {
    node.classList.remove('drop-over')
    const raw = e.dataTransfer.getData(DRAG_TYPE)
    if (!raw) return
    e.preventDefault()
    const item = JSON.parse(raw)
    if (item.id !== folderId) moveTo(item, folderId)
  })
}

// ---- commands -----------------------------------------------------------------

export function goTo (folderId) {
  state.local = null
  state.tasksOf = null
  state.folderId = folderId || null
  state.query = ''
  $('#search').value = ''
  renderDrive()
}

// Everything with these words in its name, from every folder.
export function findHere (q) {
  state.local = null
  Object.assign(state.prefs, { filter: 'all', type: 'all' })
  state.query = $('#search').value = q
  renderDrive()
}

// What can be done here, by name (go.js).
export const doings = () => [
  ...state.apps.map((a) => ({ name: $t('New {name}', { name: within(a.name) }), icon: kindIcon(a.kind), words: 'create make start', run: () => newDocument(a.type) })),
  ...state.apps.flatMap((a) => a.starts.map((s) => ({ name: $t('New {name}', { name: within(s.name) }), icon: kindIcon(a.kind), words: 'create make start pages', run: () => fromTemplate(s.template) }))),
  { name: $t('New folder'), icon: icons.folder, words: 'create make', run: newFolder },
  { name: $t('New shared folder'), icon: icons.sharedFolder, words: 'create make team', run: newSharedFolder },
  { name: $t('Start from a template'), icon: icons.template, run: () => templateGallery() },
  { name: $t('Add files'), icon: icons.import, words: 'upload import open', run: () => addFiles('files') },
  { name: $t('Add a folder'), icon: icons.upload, words: 'upload import', run: () => addFiles('folder') },
  { name: $t('Clone a Git repository'), icon: icons.branch, words: 'clone github gitlab code', run: () => cloneDialog((id) => goLocal(id)) },
  { name: $t('Import from another app'), icon: icons.inbox, words: 'import notion obsidian google drive takeout vault migrate', run: () => fromAppDialog(state.folderId, goTo) },
  { name: $t('Join with an invite'), icon: icons.link, words: 'paste link', run: () => handlers.openJoinDialog() }
]

const OFTEN = new Set(['markdown', 'paged', 'sheet', 'slides', 'table', 'project', 'task', 'whiteboard'])
// (What an app also makes, set up another way: a design that's a publication.)
const startEntry = (a, s) => ({ label: s.name, title: s.description, icon: kindIcon(a.kind), onSelect: () => fromTemplate(s.template) })
const kindEntry = (a) => ({ label: a.name, title: a.description, icon: kindIcon(a.kind), onSelect: () => newDocument(a.type) })

function openNewMenu (anchor) {
  openMenu(anchor, [
    ...state.apps.filter((a) => OFTEN.has(a.kind)).map(kindEntry),
    { label: $t('More types…'), icon: icons.more, onSelect: () => openMenu(anchor, state.apps.filter((a) => !OFTEN.has(a.kind)).flatMap((a) => [kindEntry(a), ...a.starts.map((s) => startEntry(a, s))]), { align: 'end', label: $t('Create') }) },
    { label: $t('From a template…'), icon: icons.template, onSelect: () => templateGallery() },
    { sep: true },
    { label: $t('Folder'), title: $t('Organizes your own Drive'), icon: icons.folder, onSelect: newFolder },
    { label: $t('Shared folder'), title: $t('Everyone in it gets its contents'), icon: icons.sharedFolder, onSelect: newSharedFolder },
    { sep: true },
    { label: $t('Add files…'), title: $t('Word, Excel, PowerPoint, PDFs, images, Jira and Trello exports and more'), icon: icons.import, onSelect: () => addFiles('files') },
    { label: $t('Add a folder…'), title: $t('Copies its contents. To work with files in their current location, use On this computer'), icon: icons.upload, onSelect: () => addFiles('folder') },
    { label: $t('Import from another app…'), title: $t('Notion, Obsidian and Google Drive, with links preserved'), icon: icons.inbox, onSelect: () => fromAppDialog(state.folderId, goTo) },
    { label: $t('Join with an invite…'), title: $t('Paste a link you’ve received'), icon: icons.link, onSelect: () => handlers.openJoinDialog() }
  ], { align: 'end', label: $t('Create') })
}

// Mail, before any mailbox: what it is, and one button to connect one.
function mailWelcome () {
  return el('div', { class: 'empty mail-welcome' },
    el('h2', {}, $t('Connect your email')),
    el('p', {}, $t('commonMail connects to an email account you already have (Gmail, iCloud, Fastmail or any other provider that offers IMAP), and lets you share it with others, like a team inbox. Your password stays on this computer.')),
    el('button', { type: 'button', class: 'btn btn-primary', onclick: () => connectMail() }, $t('Connect an account')),
    el('p', { class: 'file-note' }, $t('Do you have old mail saved as .eml, .mbox or Outlook .msg files? Add them to open them here, read-only.')))
}

// Contacts, before any address book: one to start, or one from a .vcf.
function contactsWelcome () {
  return el('div', { class: 'empty mail-welcome' },
    el('h2', {}, $t('Your contacts')),
    el('p', {}, $t('An address book you can share like any file. commonMail uses it to identify senders, you can invite its contacts, and projects can assign them work.')),
    el('div', { class: 'welcome-actions' },
      el('button', { type: 'button', class: 'btn btn-primary', onclick: () => newDocument('contacts') }, $t('Create an address book')),
      el('button', { type: 'button', class: 'btn', onclick: () => addFiles('files', { together: true }) }, $t('Add a .vcf file'))),
    el('p', { class: 'file-note' }, $t('Export your contacts as a .vcf from Apple Contacts, Google Contacts, Outlook or your phone, then import it here.')))
}

// A mailbox in My Drive, opened straight to signing in.
export async function connectMail () {
  try {
    const docId = await cp.createFile('mail', $t('Mail'), state.prefs.type === 'mail' ? null : state.folderId)
    await handlers.openDocument(docId, { connect: true })
  } catch (err) { toast(cleanError(err)) }
}

async function newDocument (type) {
  const app = state.apps.find((a) => a.type === type)
  if (app?.kind === 'code') return newCodeFile(state.folderId) // named first: the name says the language
  if (app?.kind === 'mail') return connectMail()
  if (app?.kind === 'project') return newProject()
  const title = { paged: $t('Untitled document'), sheet: $t('Untitled spreadsheet'), slides: $t('Untitled presentation'), table: $t('Untitled table'), task: '', requests: $t('Requests'), calendar: $t('Untitled calendar'), mail: $t('Untitled mailbox'), contacts: $t('Contacts'), whiteboard: $t('Untitled whiteboard'), design: $t('Untitled design'), form: $t('Untitled form'), notebook: $t('Untitled notebook'), paint: $t('Untitled painting'), music: $t('Untitled song'), solid: $t('Untitled model'), dashboard: $t('Untitled dashboard') }[app?.kind] || $t('Untitled notes')
  const docId = await cp.createFile(type, title, app?.kind === 'contacts' && state.prefs.type === 'contacts' ? null : state.folderId)
  await handlers.openDocument(docId, { focusTitle: app?.kind !== 'contacts' })
}

async function newProject () {
  const here = folderById(state.folderId)
  const name = await promptText({ title: $t('New project'), label: $t('Name'), placeholder: $t('Spring launch'), confirm: $t('Create project'), body: here?.shared ? $t('Creates a folder in “{name}”, shared with the same people.', { name: here.name }) : $t('Creates a folder. Everything you put in it is part of the project. Share it when you’re ready.') })
  if (!name) return
  try { await handlers.openDocument(await cp.work('createProject', name, state.folderId)) } catch (err) { toast(cleanError(err)) }
}

// In a folder's menu: making it a project, or an ordinary folder again.
const projectEntry = (f) => (f.project
  ? { label: $t('Convert to folder…'), disabled: !canChange(f), onSelect: async () => {
      if (await confirmAction({ title: $t('Convert “{name}” to an ordinary folder?', { name: f.name }), body: $t('Everything in the folder stays, and its tasks become files in it. Its goal, lists and sprints move to your trash{hasShared, select, true {, for everyone in it} other {}}.', { hasShared: Boolean(f.shared) }), confirm: $t('Convert') })) { try { await cp.work('stopProject', f.id) } catch (err) { toast(cleanError(err)) } }
    } }
  : { label: $t('Convert to project'), hint: $t('Adds a goal, tasks and a timeline alongside its files'), icon: icons.project, disabled: !canChange(f), onSelect: async () => { try { await handlers.openDocument(await cp.work('makeProject', f.id)) } catch (err) { toast(cleanError(err)) } } })

async function fromTemplate (id) {
  try { await handlers.openDocument(await cp.createFromTemplate(id, state.folderId), { focusTitle: true }) } catch (err) { toast(cleanError(err)) }
}

// ---- templates and copies ----------------------------------------------------------

async function templateGallery () {
  let list
  try { list = await cp.listTemplates() } catch (err) { toast(cleanError(err)); return }
  const d = el('dialog', { class: 'dialog dialog-wide templates' })
  const pick = async (t) => {
    d.close()
    await fromTemplate(t.id)
  }
  const card = (t) => el('div', { class: 'template' },
    el('button', { type: 'button', class: 'template-pick', onclick: () => pick(t), 'aria-label': `${t.name}: ${t.description}` },
      thumbnail({ kind: t.kind, thumb: t.thumb, preview: t.preview }),
      el('span', { class: 'template-name' }, t.name),
      el('span', { class: 'template-desc' }, t.description || t.appName)),
    t.mine ? el('button', { type: 'button', class: 'link-button template-remove', onclick: async () => { if (await confirmAction({ title: $t('Delete the template “{name}”?', { name: t.name }), body: $t('Files created from it aren’t affected.'), confirm: $t('Delete') })) { await cp.removeTemplate(t.id); d.close(); templateGallery() } } }, $t('Delete')) : null)
  const groups = []
  const mine = list.filter((t) => t.mine)
  if (mine.length) groups.push([$t('Your templates'), mine])
  for (const app of state.apps) {
    const items = list.filter((t) => !t.mine && t.type === app.type)
    if (items.length) groups.push([app.name, items])
  }
  d.append(el('form', { method: 'dialog' },
    el('h2', {}, $t('Start from a template')),
    el('p', { class: 'fineprint-plain' }, $t('Templates are included with commonplace and work offline. To save one of your files as a template, use its menu in commonDrive.')),
    el('div', { class: 'template-groups' }, ...groups.map(([name, items]) => el('section', {},
      el('h3', {}, name),
      el('div', { class: 'template-grid' }, ...items.map(card))))),
    el('div', { class: 'dialog-actions' }, el('button', { class: 'btn btn-quiet', value: 'cancel' }, $t('Cancel')))))
  document.body.append(d)
  d.addEventListener('close', () => d.remove())
  d.showModal()
}

async function copyFile (f) {
  try {
    await cp.copyFile(f.docId)
    toast($t('Created “Copy of {title}”', { title: f.title || $t('Untitled') }))
  } catch (err) { toast(cleanError(err)) }
}

async function saveTemplate (f) {
  const name = await promptText({ title: $t('Save as template'), label: $t('Template name'), value: f.title, confirm: $t('Save template'), body: $t('Saves the content on this computer, without people, comments or history. Your templates appear under New → From a template.') })
  if (!name) return
  try { await cp.saveAsTemplate(f.docId, name, ''); toast($t('Template “{name}” saved', { name })) } catch (err) { toast(cleanError(err)) }
}

async function newFolder () {
  const name = await promptText({ title: $t('New folder'), label: $t('Name'), confirm: $t('Create folder'), body: $t('Folders organize your own Drive. They aren’t shared.') })
  if (name) await cp.createFolder(name, state.folderId)
}

function folderMenu (anchor, f) {
  if (f.shared) return sharedFolderMenu(anchor, f)
  openMenu(anchor, [
    { label: $t('Open'), onSelect: () => goTo(f.id) },
    { label: $t('Share…'), icon: icons.share, onSelect: () => shareFolder(f) },
    { label: $t('Rename…'), onSelect: async () => { const name = await promptText({ title: $t('Rename folder'), label: $t('Name'), value: f.name, confirm: $t('Rename') }); if (name) cp.renameFolder(f.id, name) } },
    { label: $t('Move to…'), onSelect: () => moveDialog({ kind: 'folder', id: f.id, name: f.name, current: f.parentId }) },
    projectEntry(f),
    homeEntry(f),
    aiEntry({ folderId: f.id }, f.name),
    automateEntry('folder', f),
    pinEntry('folder', f.id),
    { sep: true },
    {
      label: $t('Delete folder…'),
      danger: true,
      onSelect: async () => {
        const parent = folderById(f.parentId)?.name || 'commonDrive'
        if (await confirmAction({ title: $t('Delete “{name}”?', { name: f.name }), body: $t('Only the folder is deleted. Its contents move to {parent}.', { parent }), confirm: $t('Delete folder') })) {
          if (state.folderId === f.id) state.folderId = f.parentId || null
          await cp.deleteFolder(f.id)
        }
      }
    }
  ], { label: $t('Folder {name}', { name: f.name }) })
}

// Open: kept as real files on this computer (docs/MODEL.md).
// Real files on this computer, for a terminal, Git and other apps: in an
// empty folder, or one with files already in it, which join the space.
async function keepAsFiles (spaceId) {
  try {
    let res = await cp.keepAsFiles(spaceId)
    if (res?.notEmpty) {
      const where = spaceId ? state.folders.find((x) => x.id === spaceId)?.name || $t('the shared folder') : $t('My Drive')
      const ok = await confirmAction({
        title: $t('Import its files too?'),
        body: $t('This folder already contains {count, plural, one {# item} other {# items}}. They stay where they are and are added to {where}{hasSpaceId, select, true {, so everyone in it gets them} other {}}. If a file has the same name as one in {where}, both are kept, and the new one is named “name (2)”.', { count: res.count, where, hasSpaceId: Boolean(spaceId) }),
        confirm: $t('Import'),
        danger: false
      })
      if (!ok) return
      res = await cp.keepAsFiles(spaceId, { root: res.root, adopt: true })
    }
    if (res?.root) toast($t('Stored as files in {root}', { root: res.root }))
  } catch (err) { toast(cleanError(err)) }
}

function openItems (spaceId, open) {
  if (open?.at) {
    return [
      { label: $t('Show files'), onSelect: () => cp.revealOpenFolder(spaceId) },
      { label: $t('Stop storing as files'), onSelect: async () => { await cp.stopKeepingAsFiles(spaceId); toast($t('This folder is sealed on this computer again. The existing files stay on disk until you delete them.')) } }
    ].filter(Boolean)
  }
  return [
    open?.allowed
      ? { label: $t('Store as files on this computer…'), hint: $t('Choose an empty folder, or one whose files you want to add'), onSelect: () => keepAsFiles(spaceId) }
      : { label: $t('Store as files on this computer…'), hint: $t('The owner requires this folder to stay sealed'), disabled: true },
    open?.manage && spaceId
      ? { label: open.allowed ? $t('Require sealed storage for everyone') : $t('Allow storing as files'), hint: open.allowed ? $t('Its files can be opened only in commonplace, on every computer') : $t('Each person can then choose, on each of their computers'), onSelect: () => cp.allowOpen(spaceId, !open.allowed).catch((err) => toast(cleanError(err))) }
      : null
  ].filter(Boolean)
}

async function myDriveMenu (anchor, name) {
  const mine = (await cp.openFolders()).find((x) => x.spaceId === null)
  openMenu(anchor, openItems(null, { allowed: true, at: mine?.root || null }), { label: name })
}

const pinEntry = (type, id) => ({ label: isPinned(type, id) ? $t('Remove from the sidebar') : $t('Pin to the sidebar'), onSelect: () => togglePin(type, id) })

function sharedFolderMenu (anchor, f) {
  openMenu(anchor, [
    { label: $t('Open'), onSelect: () => goTo(f.id) },
    projectEntry(f),
    homeEntry(f),
    aiEntry({ folderId: f.id }, f.name),
    automateEntry('folder', f),
    { label: $t('Link to a project…'), onSelect: () => projectsDialog(f.id, f.name) },
    pinEntry('folder', f.id),
    { label: $t('Share…'), icon: icons.share, onSelect: () => shareDialog(f.id) },
    canChange(f) ? { label: $t('Rename…'), onSelect: async () => { const name = await promptText({ title: $t('Rename shared folder'), label: $t('Name'), value: f.name, confirm: $t('Rename'), body: $t('Everyone in the folder sees the new name.') }); if (name) cp.renameFolder(f.id, name) } } : null,
    { label: $t('Move to…'), onSelect: () => moveDialog({ kind: 'folder', id: f.id, name: f.name, current: f.parentId }) },
    f.removed ? { label: $t('Restore {removed, plural, one {# file} other {# files}} you removed', { removed: f.removed }), onSelect: async () => { await cp.restoreRemoved(f.id); toast($t('They’ll be restored from the folder')) } } : null,
    ...openItems(f.id, f.open),
    // (An organization's folder stays with whoever it's given to.)
    ...(f.org ? [] : [{ sep: true }, {
      label: $t('Remove from my Drive…'),
      danger: true,
      onSelect: async () => {
        const mine = docs().filter((x) => x.folderId === f.id && x.role === 'owner').length
        const body = [
          'The folder leaves your Drive; everyone else keeps it.',
          mine ? $t('Before you leave, your {mine, plural, one {# file is} other {# files are}} moved out of the folder. People who could open {mine, plural, one {it} other {them}} only through the folder lose access.', { mine }) : null,
          $t('Files you received through it and never opened are removed too.')
        ].filter(Boolean).join(' ')
        if (await confirmAction({ title: $t('Remove “{name}” from your Drive?', { name: f.name }), body, confirm: $t('Remove') })) {
          if (state.folderId === f.id) state.folderId = f.parentId || null
          await cp.removeFile(f.id)
        }
      }
    }])
  ].filter(Boolean), { label: $t('Shared folder {name}', { name: f.name }) })
}

function sharedNote (f) {
  if (!f.shared) return null
  const others = (f.people || 1) - 1
  return { text: others ? $t('Shared with {others, plural, one {1 person} other {{others} people}}', { others }) : $t('Shared folder, not shared with anyone yet') }
}

async function newSharedFolder () {
  const name = await promptText({ title: $t('New shared folder'), label: $t('Name'), confirm: $t('Create folder'), body: $t('People you invite get everything in it, including files that you or others add later.') })
  if (!name) return
  try {
    const id = await cp.createSharedFolder(name, state.folderId)
    await refreshLists()
    shareDialog(id)
  } catch (err) { toast(cleanError(err)) }
}

function fileMenu (anchor, f) {
  const openable = f.supported && !f.waitingForPeer
  if (f.trashedAt) {
    openMenu(anchor, [
      { label: $t('Open'), disabled: !openable, onSelect: () => handlers.openDocument(f.docId) },
      { label: $t('Restore'), onSelect: async () => { await cp.untrashFile(f.docId); toast($t('Restore “{title}”', { title: f.title })) } },
      { sep: true },
      {
        label: $t('Delete from this computer…'),
        danger: true,
        onSelect: async () => {
          const body = f.role === 'owner'
            ? $t('This deletes your copy from all of your computers. People you shared it with keep their copies. This can’t be undone.')
            : $t('Shared by {name}. This deletes only your copy, from all of your computers.', { name: f.owner?.name || $t('someone') })
          if (await confirmAction({ title: $t('Delete “{title}”?', { title: f.title }), body, confirm: $t('Delete') })) { await cp.removeFile(f.docId); toast($t('Deleted')) }
        }
      }
    ], { label: f.title })
    return
  }
  openMenu(anchor, [
    { label: $t('Open'), disabled: !openable, onSelect: () => handlers.openDocument(f.docId) },
    { label: $t('Share…'), icon: icons.invite, disabled: f.waitingForPeer, onSelect: () => shareDialog(f.docId) },
    f.waitingForPeer && f.owner?.userId && f.owner.userId !== state.me.userId ? { label: $t('Verify {name}’s identity…', { name: f.owner.name || $t('its owner') }), onSelect: () => checkPerson({ userId: f.owner.userId, name: f.owner.name || $t('its owner') }, () => {}) } : null,
    { label: $t('Sync in the background'), hint: f.syncMode === 'open' ? $t('Off: syncs only while the file is open') : $t('On: syncs whenever commonplace is running'), checked: f.syncMode !== 'open', onSelect: () => setSyncMode(f.docId, f.syncMode === 'open' ? 'always' : 'open') },
    { label: $t('Move to…'), icon: icons.folder, onSelect: () => moveDialog({ kind: 'file', id: f.docId, name: f.title, current: f.folderId }) },
    { label: $t('Copy path'), hint: $t('Its location on disk, for an AI tool or a terminal'), onSelect: () => copyPath(cp.diskPath(f.docId)) },
    f.kind === 'mail' ? null : aiEntry({ docId: f.docId }, f.title),
    f.kind === 'mail' || !openable ? null : automateEntry(f.kind, f),
    f.conflicts?.length ? { label: f.role === 'owner' ? $t('Review conflicts…') : $t('View conflicts…'), onSelect: () => conflictsDialog(f.docId) } : null,
    { label: $t('Make a copy'), disabled: !openable || f.kind === 'file', onSelect: () => copyFile(f) },
    { label: $t('Save as template…'), disabled: !openable || f.kind === 'file', onSelect: () => saveTemplate(f) },
    { label: f.starred ? $t('Remove star') : $t('Add star'), onSelect: () => cp.starFile(f.docId, !f.starred) },
    { label: $t('Tags…'), icon: icons.tag, disabled: !openable, onSelect: () => tagsDialog(f.docId) },
    { label: $t('Projects…'), icon: icons.project, hint: f.projects?.length ? $t('Part of {listNames}', { listNames: listNames(f.projects.map((p) => ({ name: p.title }))) }) : null, disabled: !openable, onSelect: () => projectsDialog(f.docId, f.title) },
    asHomeEntry(f),
    pinEntry('file', f.docId),
    { label: $t('Details'), onSelect: () => detailsDialog(f) },
    { sep: true },
    { label: $t('Move to the trash'), danger: true, onSelect: () => trashFile(f) }
  ], { label: f.title })
}

export async function trashFile (f) {
  // (A task goes from its project, for everyone, as it does on the board.)
  const from = f.kind === 'task' && f.projects?.some((p) => !p.linked) ? f.folderId : null
  if (from) await cp.moveFile(f.docId, null)
  await cp.trashFile(f.docId)
  toast($t('Moved “{title}” to the trash', { title: f.title || $t('Untitled') }), { label: $t('Undo'), run: async () => { await cp.untrashFile(f.docId); if (from) await cp.moveFile(f.docId, from) } })
}

function detailsDialog (f) {
  const rows = [
    [$t('Type'), f.appName || $t('Unknown')],
    [$t('Owner'), f.role === 'owner' ? $t('You') : (f.owner?.name || $t('Unknown'))],
    [$t('Stored by'), [f.role === 'owner' ? $t('You, and the people you share it with') : $t('Everyone who has it'), ...f.kept.map((k) => $t('{name} ({isFull, select, true {a full copy} other {an encrypted copy}}{hasOnline, select, true {} other {, offline now}})', { name: k.name, isFull: k.how === 'full', hasOnline: Boolean(k.online) }))].join('; ')],
    [$t('Your access'), ROLE_LABEL[f.role] || (f.access.removed ? $t('Removed') : $t('Not confirmed yet'))],
    [$t('Contributors'), f.contributors.length ? listNames(f.contributors) : $t('No one yet')],
    [$t('Folder'), folderPath(f.folderId).map((p) => p.name).join(' / ') || $t('Top level')],
    [$t('Last modified'), [ago(f.lastChangeAt || f.addedAt), f.lastChangedBy ? $t('by {name}', { name: f.lastChangedBy }) : null].filter(Boolean).join(' ') || '—'],
    [$t('Sync'), statusNotes(f).map((n) => n.text).join('. ')]
  ]
  dialog({ title: f.title || $t('Untitled'), body: el('dl', { class: 'details' }, rows.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])), confirm: $t('Done'), cancel: null })
}

async function moveDialog ({ kind, id, name, current }) {
  const blocked = kind === 'folder' ? descendantIds(id) : new Set()
  const options = [{ id: '', label: $t('My Drive'), depth: 0 }]
  const walk = (parentId, depth) => {
    for (const f of state.folders.filter((x) => (x.parentId || null) === parentId).sort((a, b) => a.name.localeCompare(b.name))) {
      if (blocked.has(f.id)) continue
      options.push({ id: f.id, label: f.name, depth })
      walk(f.id, depth + 1)
    }
  }
  walk(null, 1)
  const list = el('fieldset', { class: 'folder-picker' }, el('legend', { class: 'sr-only' }, $t('Destination')),
    ...options.map((o) => el('label', { class: 'folder-option', style: `padding-left:${8 + o.depth * 18}px` },
      el('input', { type: 'radio', name: 'target', value: o.id, checked: (o.id || null) === (current || null) || null }),
      svg(folderIcon(folderById(o.id))), el('span', {}, o.label))))
  const res = await dialog({ title: $t('Move “{name}”', { name }), fields: [list], confirm: $t('Move here') })
  if (res?.action !== 'confirm') return
  moveTo({ kind, id }, res.data.target || null)
}

// Moving into a shared folder shares; moving out of one unshares.
async function moveTo ({ kind, id }, target) {
  const dest = folderById(target)
  const item = kind === 'file' ? state.files.find((f) => f.docId === id) : folderById(id)
  const from = folderById(kind === 'file' ? item?.folderId : item?.parentId)
  if ((from?.id || null) === (target || null)) return
  // (A file already in a shared folder belongs to it: anyone who can edit
  // there moves it.)
  const mine = kind === 'folder' || item?.role === 'owner' || Boolean(item?.inSpace)
  if (dest?.shared && mine) {
    const ok = await confirmAction({ title: $t('Share with everyone in “{name}”?', { name: dest.name }), body: $t('Everyone in the folder gets “{title}”, with their role in that folder. The file then belongs to the folder, and stays there if you leave.{hasShared, select, true { People in “{name}” who aren’t in “{name2}” lose access.} other {}}', { title: item?.title || item?.name, name: (from?.shared) ? from.name : '', name2: (from?.shared) ? dest.name : '', hasShared: Boolean(from?.shared) }), confirm: $t('Move and share'), danger: false })
    if (!ok) return
  } else if (from?.shared && mine && !dest?.shared) {
    const ok = await confirmAction({ title: $t('Remove from “{name}”?', { name: from.name }), body: kind === 'folder' ? $t('People in its current folder lose access. People you shared it with directly keep it.') : $t('It moves to your Drive, and people in the folder lose access. You can share it separately again.'), confirm: $t('Move'), danger: false })
    if (!ok) return
  }
  try {
    const res = kind === 'file' ? await cp.moveFile(id, target) : await cp.moveFolder(id, target)
    if (res === false) toast($t('A folder can’t be moved into itself.'))
    else toast(res?.localOnly ? res.message : $t('Moved to {name}', { name: dest?.name || $t('My Drive') }))
  } catch (err) { toast(cleanError(err)) }
}
