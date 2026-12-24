// commonDrive: list and icon views, personal folders, filters and sorting.
// The sidebar of places is drive-nav.js.

import { initLocal, drawLocal, renderLocalCrumbs, localNewMenu, copyPath } from './local-view.js'
import { isPageFile } from './page-frame.js'
import { look, initKeys, keepPlace } from './look.js'
import { drawLong } from './long-list.js'
import { cover, canCover } from './covers.js'
import { $, el, svg, ago, listNames, plural, toast, openMenu, dialog, promptText, confirmAction, cleanError } from './ui.js'
import { icons, kindIcon } from './icons.js'
import { newCodeFile } from './code-view.js'
import { chatButton, closeChat, chatOpenFor } from './chat-view.js'
import { callButton } from './calls.js'
import { state, cp, statusNotes, savePrefs, editorRole, ROLE_LABEL } from './state.js'
import { checkPerson } from './access-view.js'
import { shareDialog, shareFolder, refreshLists, setSyncMode, moveInDialog } from './share.js'
import { restoreDialog } from './recovery-view.js'
import { conflictsDialog } from './conflicts.js'
import { teamDrives, driveOfFolder, driveCrumb, driveBar, driveEmpty, moveNote, driveSettings } from './teams-view.js'
import { initNav, renderNav, isPinned, togglePin, folderIcon } from './drive-nav.js'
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
  title: f.title || 'Untitled',
  file: f,
  source: { docId: f.docId },
  open: () => handlers.openDocument(f.docId),
  edit: f.kind === 'file' && isPageFile(f)
    ? ['Edit a copy in commonCode', async () => {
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
  $('[data-action="join"]').addEventListener('click', () => handlers.openJoinDialog())
  for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => { state.prefs.mode = b.dataset.view; savePrefs(); renderDrive() })
  $('#type-filter').addEventListener('change', (e) => { state.prefs.type = e.target.value; savePrefs(); renderDrive() })
  $('#sort').addEventListener('change', (e) => { state.prefs.sort = e.target.value; savePrefs(); renderDrive() })
  $('#search').addEventListener('input', (e) => { state.query = e.target.value; renderDrive() })
  $('#search').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.target.value = ''; state.query = ''; renderDrive() } })
  cp.onAddProgress((n, of) => { if (adding) toast(`Adding ${n + 1} of ${of}…`, null, { timeout: 60000 }) })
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
async function addFiles (from, { together = null } = {}) {
  const folderId = state.folderId
  try {
    const paths = typeof from === 'string' ? await cp.pickToAdd(from) : cp.droppedPaths([...from])
    if (!paths?.length) return
    const { files, own, name } = await cp.lookAtFiles(paths)
    if (!files) { toast('There are no files in there.'); return }
    const as = !own ? false : together ?? await howToAdd(files, own, name)
    if (as === null) return
    adding = files > 5
    const res = await cp.addFiles(paths, folderId, as)
    adding = false
    if (res.failed.length) { toast(`${res.done ? `Added ${plural(res.done, 'file')}. ` : ''}Couldn’t add ${res.failed.slice(0, 3).join('; ')}${res.failed.length > 3 ? ` and ${res.failed.length - 3} more` : ''}`, null, { timeout: 9000 }); if (!res.done) return }
    const one = files === 1 ? res.first : null
    if (one && !one.whole) {
      await handlers.openDocument(one.docId, { initialContent: one.content })
      toast(`Added${one.note ? ` ${one.note}` : ''}${one.warningText ? `. ${one.warningText}` : one.warnings ? '. Some formatting couldn’t be carried over.' : ''}`)
    } else if (!res.failed.length) toast(`Added ${plural(res.done, 'file')}`)
  } catch (err) { toast(cleanError(err)) } finally { adding = false }
}

async function howToAdd (files, own, name) {
  const choice = (value, label, hint) => el('label', { class: 'choice' }, el('input', { type: 'radio', name: 'as', value, checked: value === 'own' || null }), el('span', {}, el('span', {}, label), el('span', { class: 'hint' }, hint)))
  const res = await dialog({
    title: name ? `Add ${name}` : `Add ${plural(files, 'file')}`,
    fields: [el('fieldset', { class: 'choices', 'aria-label': 'How they come in' },
      choice('own', 'To work on together', `${name ? 'It opens' : own === files ? 'They open' : `${own} of them open`} in commonplace’s own apps, to edit with other people.${own < files ? ' The rest stay as they are.' : ''}`),
      choice('whole', name ? 'As it is' : 'As they are', `The ${name ? 'file itself' : 'files themselves'}, to look at, share and download. You can still make a copy to edit together later.`))],
    confirm: 'Add'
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

const byName = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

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
    : state.folders.filter((f) => (f.parentId || null) === (state.folderId || null) && !f.teamDrive)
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
  $('#drive-view').classList.toggle('in-local-file', Boolean(state.local?.file))
  if (state.local) {
    $('#folder-rooms').hidden = true
    renderLocalCrumbs()
    renderControls()
    drawLocal()
    return
  }
  delete $('#file-list').dataset.localSig
  delete $('#file-list').dataset.localFile
  renderCrumbs()
  const project = state.prefs.filter === 'all' && state.prefs.type === 'all' && !state.query.trim() ? folderById(state.folderId)?.project : null
  $('#folder-rooms').hidden = !project
  if (project) $('#folder-rooms').replaceChildren(roomTabs(project, 'files'))
  renderControls()
  $('#me-name').textContent = state.me?.name || ''
  // True for My Drive; a team drive's files are also kept on its server.
  const onTeam = driveOfFolder(state.folderId)
  $('#me-note').textContent = onTeam
    ? `Files here are kept by ${onTeam.teamDrive.hostName}, a server your group runs, and sync with everyone in ${onTeam.name}.`
    : 'Files sync directly between computers. Nothing is stored on a server.'
  $('#me-swatch').style.setProperty('--swatch', state.me?.color)

  const list = $('#file-list')
  const page = !state.query.trim() && state.prefs.type === 'all' ? PAGES[state.prefs.filter] : null
  $('#drive-view').classList.toggle('in-page', Boolean(page))
  if (page) { page(list); return }
  list.replaceChildren()
  list.className = `ledger ledger-${state.prefs.mode}`
  const { files, folders, projects, tasks, searching } = visibleItems()

  if (inTrash()) list.append(trashBar(files))
  const team = !inTrash() && state.prefs.filter === 'all' && !state.query.trim() ? driveOfFolder(state.folderId) : null
  if (team) list.append(driveBar(team))
  if (team && state.folderId === team.id && !files.length && !folders.length) {
    list.append(driveEmpty(team))
    return
  }
  if (!team && !docs().length && !state.folders.some((f) => !f.teamDrive) && !inTrash()) {
    list.append(emptyState())
    return
  }
  if (!files.length && !folders.length && !tasks.length && !projects.length) {
    const [title, hint] = (state.query.trim()
      ? ['No matches', 'Try a different word, or clear the search.']
      : inTrash() ? ['The trash is empty', 'Files you remove from your Drive wait here, so you can bring them back.']
        : state.prefs.filter === 'starred' ? ['No starred files', 'Star a file from its menu to find it here, whatever folder it’s in.']
          : tagHere() ? ['No files with this tag', 'Tag a file from its menu to find it here.']
          : state.folderId ? ['This folder is empty', 'Drag files here from another folder, or start a new document while you’re in it.']
            : teamDrives().length && state.prefs.filter === 'all' && state.prefs.type === 'all' ? ['My Drive is empty', 'Your team drives are in the menu at the top left. What you make here is yours alone until you share it.']
            : state.prefs.type === 'mail' || state.prefs.type === 'contacts' ? null
            : state.prefs.filter === 'recent' ? ['Nothing changed lately', 'Files changed in the last 30 days show here, from every folder.']
              : ['Nothing matches these filters', 'Change the filters above to see more.']) || []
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
  return el('section', { class: 'shelf', 'aria-label': 'Projects' },
    el('div', { class: 'shelf-head' }, el('h2', {}, 'Projects'),
      all.length > few ? el('button', { type: 'button', class: 'link-button', onclick: () => { state.allProjects = !state.allProjects; renderDrive() } }, state.allProjects ? 'Show fewer' : `Show all ${all.length}`) : null),
    el('div', { class: 'shelf-cards', role: 'list' }, ...some.map((p) => projectCard(p, count.get(p.file.docId)))))
}

function projectCard ({ file: f, folder, over }, count) {
  const open = () => handlers.openDocument(f.docId)
  const { due } = f.project || {}
  const goal = (f.preview || '').split(' · ').slice(1).join(' · ')
  const late = !over && due && due < day()
  const says = over ? (f.preview || '').split(' · ')[0] : due ? `${late ? 'Was due' : 'Due'} ${dayName(due)}` : ''
  const live = f.sync.live || (folder && folderStats(folder.id).live)
  const card = el('div', {
    class: `tile project-card${over ? ' over' : ''}`,
    role: 'listitem',
    tabindex: '0',
    title: goal || null,
    'aria-label': [`Project ${f.title}`, count ? `${count.done} of ${plural(count.total, 'task')} done` : null, says].filter(Boolean).join(', '),
    onclick: (e) => { if (!e.target.closest('.tile-menu') && openable(f)) openFromDrive(f) },
    onkeydown: (e) => { if (e.key === 'Enter' && e.target === card && openable(f)) openFromDrive(f) }
  },
  el('p', { class: 'project-name' }, kindMark(f), el('span', {}, f.title || 'Untitled project'), live ? el('span', { class: 'status-mark status-live', title: 'Someone’s here now' }) : null),
  goal || f.role !== 'owner' ? el('p', { class: 'project-says' }, goal || `${f.owner?.name || 'Someone'}’s`) : null,
  el('div', { class: 'project-foot' }, el('span', {}, count ? `${count.done} of ${count.total} done` : 'No tasks yet'), says ? el('span', { class: late ? 'late' : null }, says) : null),
  el('span', { class: 'project-meter', 'aria-hidden': 'true' }, el('i', { style: `width:${count ? count.done / count.total * 100 : 0}%` })),
  el('button', { type: 'button', class: 'btn btn-quiet btn-icon tile-menu', 'aria-label': `Options for ${f.title}`, onclick: (e) => (folder ? folderMenu(e.currentTarget, folder) : fileMenu(e.currentTarget, f)) }, svg(icons.more)))
  card.item = { key: folder?.id || f.docId, title: f.title || 'Untitled', open }
  if (folder) { draggable(card, { kind: 'folder', id: folder.id }); dropTarget(card, folder.id) }
  return card
}

function trashBar (files) {
  const days = state.trashDays || 30
  return el('div', { class: 'trash-bar' },
    el('span', {}, `Files here keep syncing until they’re deleted from this computer, by hand or after ${plural(days, 'day')}. Others you shared them with keep theirs.`),
    files.length ? el('button', { type: 'button', class: 'btn btn-quiet btn-danger', onclick: emptyTrash }, 'Empty trash') : null)
}

async function emptyTrash () {
  const n = trashed().length
  if (!await confirmAction({ title: `Delete ${plural(n, 'file')} from this computer?`, body: 'They are deleted on each of your computers. Anyone you shared them with keeps theirs. This can’t be undone.', confirm: 'Delete' })) return
  await cp.emptyTrash()
  toast(`Deleted ${plural(n, 'file')}`)
}

// A star beside the title: shown when starred, offered on hover.
const star = (f) => (f.trashedAt ? null : el('button', {
  type: 'button',
  class: `star-toggle${f.starred ? ' on' : ''}`,
  'aria-pressed': String(Boolean(f.starred)),
  'aria-label': f.starred ? `Remove star from ${f.title || 'Untitled'}` : `Star ${f.title || 'Untitled'}`,
  title: f.starred ? 'Starred' : 'Star',
  onclick: (e) => { e.stopPropagation(); cp.starFile(f.docId, !f.starred) }
}, f.starred ? '★' : '☆'))

function renderCrumbs () {
  // (The chat belongs to the folder: it closes when you leave it.)
  if (chatOpenFor() && chatOpenFor() !== state.folderId) closeChat()
  const nav = $('#crumbs')
  nav.replaceChildren()
  let path = folderPath(state.folderId)
  // The first crumb is the drive: My Drive, or the team drive it's in.
  const team = path[0]?.teamDrive ? path[0] : null
  if (team) path = path.slice(1)
  const VIEW_NAMES = { recent: 'Recent', starred: 'Starred', shared: 'Shared with me', mine: 'Owned by me', trash: 'Trash', work: 'My work', requests: 'Requests', summary: 'Summary', ...(tagHere() ? { [state.prefs.filter]: `#${tagName()}` } : {}) }
  const app = state.prefs.type !== 'all' ? state.apps.find((a) => a.kind === state.prefs.type) : null
  const root = app ? (app.kind === 'mail' ? 'Mail' : app.kind === 'contacts' ? 'Contacts' : app.name) : VIEW_NAMES[state.prefs.filter] || team?.name || 'My Drive'
  const crumbs = [{ id: team?.id || null, name: root, drive: !app && !VIEW_NAMES[state.prefs.filter] }, ...(app || VIEW_NAMES[state.prefs.filter] ? [] : path), ...(inTasks() ? [{ name: 'Tasks', tasks: true }] : [])]
  crumbs.forEach((c, i) => {
    const last = i === crumbs.length - 1
    if (i > 0) nav.append(el('span', { class: 'crumb-sep', 'aria-hidden': 'true' }, '/'))
    const switcher = c.drive ? driveCrumb(team, { last }) : null
    if (switcher) {
      if (!last) dropTarget(switcher, c.id)
      nav.append(switcher)
      if (last && team) nav.append(el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': `Options for ${c.name}`, onclick: (e) => folderMenu(e.currentTarget, team) }, svg(icons.more)))
    } else if (last) {
      const title = el('h1', { class: 'crumb current' }, c.name)
      if (c.tasks) nav.append(title)
      else if (c.id) {
        const more = el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': `Options for folder ${c.name}`, onclick: (e) => folderMenu(e.currentTarget, folderById(c.id)) }, svg(icons.more))
        nav.append(title, more)
        if (c.shared) nav.append(el('button', { type: 'button', class: 'btn btn-quiet crumb-share', onclick: () => shareDialog(c.id) }, svg(icons.sharedFolder), el('span', {}, sharedNote(c).text)), chatButton(c), callButton(c.id, c.name))
      } else if (c.drive) nav.append(title, el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': `Options for ${c.name}`, onclick: (e) => myDriveMenu(e.currentTarget, c.name) }, svg(icons.more)))
      else if (tagHere()) nav.append(title, el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': `Options for the tag ${tagName()}`, onclick: (e) => tagMenu(e.currentTarget, tagName(), (to) => { state.prefs.filter = to ? `tag:${to.toLowerCase()}` : 'all'; savePrefs(); renderDrive() }) }, svg(icons.more)))
      else nav.append(title, ...(app?.kind === 'mail' ? [el('button', { type: 'button', class: 'btn btn-quiet crumb-share', onclick: () => connectMail() }, '+ Connect an account')] : [])) // (a view: Recent, Starred, an app...)
    } else {
      const b = el('button', { type: 'button', class: 'crumb', onclick: () => (c.project && !inTasks() ? openFolder(c) : goTo(c.id)) }, c.name)
      dropTarget(b, c.id)
      nav.append(b)
    }
  })
}

function renderControls () {
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === state.prefs.mode))
  const type = $('#type-filter')
  if (type.options.length !== state.apps.length + 1) {
    type.replaceChildren(el('option', { value: 'all' }, 'All types'), ...state.apps.map((a) => el('option', { value: a.kind }, a.name)))
  }
  type.value = state.prefs.type
  $('#sort').value = state.prefs.sort
}

function emptyState () {
  return el('div', { class: 'empty' },
    el('h2', {}, 'Your Drive is empty'),
    el('p', {}, 'Start something new, import a file, or paste an invite someone sent you. Files live on your computer and on your collaborators’ computers, nowhere else.'),
    el('div', { class: 'app-tiles' }, ...state.apps.map((a) => el('button', { type: 'button', class: 'app-tile', onclick: () => newDocument(a.type) },
      svg(kindIcon(a.kind)), el('span', { class: 'app-tile-name' }, a.name), el('span', { class: 'app-tile-hint' }, a.description)))),
    el('div', { class: 'bar-actions' },
      el('button', { class: 'btn', onclick: () => addFiles('files') }, 'Add files'),
      el('button', { class: 'btn', onclick: () => addFiles('folder') }, 'Add a folder'),
      el('button', { class: 'btn', onclick: () => templateGallery() }, 'Start from a template'),
      el('button', { class: 'btn btn-quiet', onclick: () => handlers.openJoinDialog() }, 'Join with invite')),
    el('p', { class: 'empty-move' }, 'Moving from another computer? ',
      el('button', { type: 'button', class: 'link-button', onclick: moveInDialog }, 'Bring your Drive here'),
      ' or ',
      el('button', { type: 'button', class: 'link-button', onclick: restoreDialog }, 'restore from a backup'), '.'))
}

// A file's kind, as its icon in the app's colour.
const kindMark = (f) => { const s = svg(kindIcon(f.kind, f.thumb?.kind)); s.classList.add(`kind-${f.kind}`); return s }

const titleOf = (f) => el('span', { class: f.kind === 'task' && f.thumb?.done ? 'finished' : null }, f.title || 'Untitled')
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
    el('span', {}, 'Name'), el('span'), el('span', {}, 'Owner'), el('span', {}, 'Last change'), el('span')))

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
  const toggle = searching || !stats.items ? el('span', { class: 'row-twist' }) : el('button', { type: 'button', class: 'row-twist', tabindex: '-1', 'aria-label': `${open ? 'Hide' : 'Show'} what’s in ${f.name}`, title: open ? 'Hide what’s inside' : 'Show what’s inside', onclick: (e) => { e.stopPropagation(); spread(f.id, !open) } })
  const row = el('div', {
    class: 'row row-folder',
    role: 'button',
    tabindex: '0',
    style: `--in:${depth}`,
    'aria-expanded': stats.items && !searching ? String(open) : null,
    title: [stats.items ? plural(stats.items, 'item') : 'Empty', f.shared ? sharedNote(f).text : null].filter(Boolean).join('\n'),
    'aria-label': `Folder ${f.name}, ${plural(stats.items, 'item')}`,
    onclick: (e) => { if (!e.target.closest('.row-menu')) openFolder(f) },
    onkeydown: (e) => { if (e.key === 'Enter' && e.target === row) { e.preventDefault(); openFolder(f) } }
  },
  el('div', { class: 'row-main' },
    el('p', { class: 'row-title' }, toggle, folderIcon(f), el('span', {}, f.name), el('span', { class: 'row-count' }, String(stats.items || '')), where ? el('span', { class: 'row-where' }, `in ${where}`) : null)),
  el('div', { class: 'row-status' }, stats.live ? el('span', { class: 'status-mark status-live', title: `${stats.live} live now` }) : null),
  el('div', { class: 'row-owner' }, f.shared && f.role !== 'owner' ? f.owner?.name || 'Someone' : 'You'),
  el('div', { class: 'row-time' }, ago(stats.lastActivityAt || f.createdAt)),
  el('div', { class: 'row-menu' },
    el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': `Options for folder ${f.name}`, onclick: (e) => folderMenu(e.currentTarget, f) }, svg(icons.more))))
  row.item = { key: f.id, title: f.name, open: () => openFolder(f), spread: stats.items && !searching ? (on) => { if (on === open) return false; spread(f.id, on); return true } : null }
  draggable(row, { kind: 'folder', id: f.id })
  dropTarget(row, f.id)
  return open ? [row, ...inside(f, depth + 1)] : [row]
}

function inside (folder, depth) {
  const folders = state.folders.filter((f) => f.parentId === folder.id && !f.teamDrive)
  const here = docs().filter((f) => f.folderId === folder.id && !f.project?.folderId && !(f.kind === 'requests' && f.org))
  const tasks = here.filter((f) => f.kind === 'task')
  const files = here.filter((f) => f.kind !== 'task')
  inOrder(files, folders)
  const left = files.length - MOST_INSIDE
  return [
    ...folders.flatMap((f) => folderRows(f, depth)),
    ...(tasks.length ? [tasksRow(tasks, depth, () => (folder.project ? openFolder(folder) : (goTo(folder.id), openTasks())))] : []),
    ...files.slice(0, MOST_INSIDE).map((f) => fileRow(f, depth)),
    ...(left > 0 ? [el('div', { class: 'row-more', style: `--in:${depth}` }, el('button', { type: 'button', class: 'link-button', onclick: () => goTo(folder.id) }, `${left.toLocaleString()} more in ${folder.name}`))] : [])
  ]
}

const twistless = () => el('span', { class: 'row-twist' })

function tasksRow (tasks, depth, open) {
  const row = el('div', { class: 'row row-folder', role: 'button', tabindex: '0', style: `--in:${depth}`, 'aria-label': plural(tasks.length, 'task'), onclick: open, onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); open() } } },
    el('div', { class: 'row-main' }, el('p', { class: 'row-title' }, twistless(), tasksIcon(), el('span', {}, 'Tasks'), el('span', { class: 'row-count' }, tasks.length.toLocaleString()))),
    el('div', { class: 'row-status' }), el('div', { class: 'row-owner' }), el('div', { class: 'row-time' }, ago(lastOf(tasks))), el('div', { class: 'row-menu' }))
  row.item = { key: `tasks ${tasks[0].folderId || ''}`, title: 'Tasks', open }
  return row
}

function fileRow (f, depth, searching = false) {
  const ownerName = f.role === 'owner' ? 'You' : (f.owner?.name || '—')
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
    el('p', { class: 'row-title' }, twistless(), kindMark(f), titleOf(f), tagMarks(f), star(f), where ? el('span', { class: 'row-where' }, `in ${where}`) : null)),
  statusCell(f),
  el('div', { class: 'row-owner' }, ownerName),
  el('div', { class: 'row-time', title: f.trashedAt ? `Moved to the trash ${ago(f.trashedAt)}` : f.lastChangedBy ? `Changed by ${f.lastChangedBy}` : null },
    ago(f.trashedAt || f.lastChangeAt || f.addedAt)),
  el('div', { class: 'row-menu' },
    el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': `Options for ${f.title}`, onclick: (e) => fileMenu(e.currentTarget, f) }, svg(icons.more))))
  if (openable(f)) row.item = itemOf(f)
  draggable(row, { kind: 'file', id: f.docId })
  return row
}

// ---- icon view ------------------------------------------------------------------

// Each file a card: its picture, then its name and a line of detail, all
// inside the card.
function renderGrid (list, files, folders, tasks, searching) {
  // Folders first, as a short row of their own; then the files.
  const folderGrid = el('div', { class: 'tiles tiles-folders', role: 'list', 'aria-label': 'Folders' })
  const grid = el('div', { class: 'tiles', role: 'list', 'aria-label': 'Files' })
  if (folders.length || tasks.length) list.append(folderGrid)
  list.append(grid)

  for (const f of folders) {
    const stats = folderStats(f.id)
    const tile = el('div', {
      class: 'tile tile-folder',
      role: 'listitem',
      tabindex: '0',
      'aria-label': `Folder ${f.name}, ${plural(stats.items, 'item')}`,
      onclick: (e) => { if (!e.target.closest('.tile-menu')) openFolder(f) },
      onkeydown: (e) => { if (e.key === 'Enter' && e.target === tile) openFolder(f) }
    },
    el('div', { class: 'tile-meta' },
      el('p', { class: 'tile-title' }, folderIcon(f), el('span', {}, f.name)),
      el('p', { class: 'tile-detail' }, el('span', {}, stats.items ? plural(stats.items, 'item') : 'Empty'), f.shared ? el('span', {}, sharedNote(f).text) : null,
        stats.live ? el('span', { class: 'status-mark status-live', title: `${stats.live} live now` }) : null)),
    el('button', { type: 'button', class: 'btn btn-quiet btn-icon tile-menu', 'aria-label': `Options for folder ${f.name}`, onclick: (e) => folderMenu(e.currentTarget, f) }, svg(icons.more)))
    tile.item = { key: f.id, title: f.name, open: () => openFolder(f) }
    draggable(tile, { kind: 'folder', id: f.id })
    dropTarget(tile, f.id)
    folderGrid.append(tile)
  }

  if (tasks.length) {
    const tile = el('div', { class: 'tile tile-folder', role: 'listitem', tabindex: '0', 'aria-label': plural(tasks.length, 'task'), onclick: openTasks, onkeydown: (e) => { if (e.key === 'Enter') openTasks() } },
      el('div', { class: 'tile-meta' }, el('p', { class: 'tile-title' }, tasksIcon(), el('span', {}, 'Tasks')), el('p', { class: 'tile-detail' }, el('span', {}, plural(tasks.length, 'file')))))
    tile.item = { key: 'tasks', title: 'Tasks', open: openTasks }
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
        el('span', { class: 'tile-when' }, searching && f.folderId ? `in ${folderById(f.folderId)?.name}` : ago(f.trashedAt || f.lastChangeAt || f.addedAt)),
        statusCell(f, { cls: 'tile-status' }))),
    el('button', { type: 'button', class: 'btn btn-quiet btn-icon tile-menu', 'aria-label': `Options for ${f.title}`, onclick: (e) => fileMenu(e.currentTarget, f) }, svg(icons.more)))
    if (openable(f)) tile.item = itemOf(f)
    draggable(tile, { kind: 'file', id: f.docId })
    return tile
  })
}

// Miniature of the first page. Paged docs show as a sheet; markdown as a ruled card.
function thumbnail (f) {
  const text = f.preview || ''
  if (f.waitingForPeer) return el('div', { class: 'thumb thumb-waiting', 'aria-hidden': 'true' }, el('span', {}, 'Not here yet'))
  if (f.kind === 'paged') {
    return el('div', { class: 'thumb thumb-paged', 'aria-hidden': 'true' },
      el('div', { class: 'thumb-sheet' }, el('p', {}, text.slice(0, 380) || ' ')))
  }
  if (f.kind === 'sheet') {
    const grid = f.thumb?.grid || []
    return el('div', { class: 'thumb thumb-grid', 'aria-hidden': 'true' },
      el('table', {}, el('tbody', {}, ...Array.from({ length: 6 }, (_, r) => el('tr', {}, ...Array.from({ length: 4 }, (_, c) => el('td', {}, grid[r]?.[c] || '')))))))
  }
  if (f.kind === 'slides') {
    const t = f.thumb
    const k = 168 / 960
    return el('div', { class: 'thumb thumb-slides', 'aria-hidden': 'true' },
      el('div', { class: 'thumb-slide', style: `background:${t?.bg || '#fff'};font-family:${t?.font || 'inherit'}` },
        ...(t?.boxes || []).map((b) => el('div', {
          class: `thumb-box thumb-box-${b.type}`,
          style: `left:${b.x * k}px;top:${b.y * k}px;width:${b.w * k}px;height:${b.h * k}px;font-size:${Math.max(4, b.size * k)}px;text-align:${b.align};${b.bold ? 'font-weight:700;' : ''}${b.fill ? `background:${b.fill};` : ''}`
        }, b.text))),
      t?.count > 1 ? el('span', { class: 'thumb-count-badge' }, `${t.count} slides`) : null)
  }
  if (f.kind === 'project') {
    const lists = f.thumb?.lists || []
    return el('div', { class: 'thumb thumb-tasks', 'aria-hidden': 'true' }, ...lists.slice(0, 3).map((l) => el('div', { class: 'tt-list' },
      el('span', { class: 'tt-name' }, l.name),
      ...l.cards.slice(0, 3).map((c) => el('span', { class: `tt-card${c.done ? ' done' : ''}` }, c.title || ' ')))))
  }
  if (f.kind === 'calendar') {
    const t = f.thumb
    if (!t) return el('div', { class: 'thumb thumb-cal', 'aria-hidden': 'true' })
    const cells = [...Array(t.startsOn).fill(null), ...Array.from({ length: t.days }, (_, i) => i + 1)]
    return el('div', { class: 'thumb thumb-cal', 'aria-hidden': 'true' },
      el('span', { class: 'tc-month' }, new Date(t.year, t.month, 1).toLocaleDateString(undefined, { month: 'long' })),
      el('div', { class: 'tc-grid' }, ...cells.map((d) => el('span', { class: `tc-day${d === t.today ? ' today' : ''}${d && t.busy[d] ? ' busy' : ''}`, style: d && t.busy[d] ? `--ev:${t.busy[d]}` : null }, d ? String(d) : ''))))
  }
  if (f.kind === 'whiteboard' || f.kind === 'design') return boardThumb(f.thumb?.shapes || [])
  if (f.kind === 'paint' && f.thumb?.image) return el('div', { class: 'thumb thumb-image', 'aria-hidden': 'true' }, el('img', { src: f.thumb.image, alt: '' }))
  if (f.kind === 'file') {
    const t = f.thumb
    if (t?.image) return el('div', { class: 'thumb thumb-image', 'aria-hidden': 'true' }, el('img', { src: t.image, alt: '' }))
    const box = el('div', { class: `thumb thumb-file${t?.risky ? ' risky' : ''}`, 'aria-hidden': 'true' }, svg(kindIcon('file', t?.kind)), el('span', { class: 'tfile-ext' }, (t?.ext || 'file').slice(0, 7)))
    if (canCover(t?.ext) && f.upload?.ready) cover(box, f)
    return box
  }
  if (f.kind === 'form') {
    const t = f.thumb || { questions: [] }
    return el('div', { class: 'thumb thumb-form', 'aria-hidden': 'true' },
      el('div', { class: 'tf-sheet' }, ...t.questions.slice(0, 3).map((q) => el('div', { class: 'tf-q' },
        el('span', { class: 'tf-title' }, q.title),
        ...(q.options.length ? q.options.slice(0, 2).map((o) => el('span', { class: 'tf-opt' }, o)) : [el('span', { class: 'tf-line' })])))),
      t.responses ? el('span', { class: 'thumb-count-badge' }, `${t.responses} answer${t.responses === 1 ? '' : 's'}`) : null)
  }
  return el('div', { class: 'thumb thumb-markdown', 'aria-hidden': 'true' }, el('p', {}, text.slice(0, 300) || ' '))
}

// A whiteboard in miniature (the model has already scaled it to 160 x 100).
function boardThumb (shapes) {
  const ns = 'http://www.w3.org/2000/svg'
  const svgNode = document.createElementNS(ns, 'svg')
  svgNode.setAttribute('viewBox', '-6 -6 172 112')
  const add = (tag, attrs) => { const n = document.createElementNS(ns, tag); for (const [k, val] of Object.entries(attrs)) n.setAttribute(k, val); svgNode.append(n) }
  for (const s of shapes) {
    const color = s.color || '#8a8f9b'
    if (s.type === 'pen' && s.points?.length > 2) add('polyline', { points: s.points.map((n, i) => n + (i % 2 ? s.y : s.x)).join(' '), fill: 'none', stroke: color, 'stroke-width': 1.2 })
    else if (s.type === 'arrow' || s.type === 'line') add('line', { x1: s.x, y1: s.y, x2: s.x + s.w, y2: s.y + s.h, stroke: color, 'stroke-width': 1.2 })
    else if (s.type === 'ellipse') add('ellipse', { cx: s.x + s.w / 2, cy: s.y + s.h / 2, rx: Math.abs(s.w / 2), ry: Math.abs(s.h / 2), fill: color, stroke: '#1f2430', 'stroke-width': 0.6 })
    else if (s.type === 'text') add('rect', { x: s.x, y: s.y + s.h * 0.3, width: s.w * 0.7, height: Math.max(1.5, s.h * 0.25), fill: color, opacity: 0.5 })
    else add('rect', { x: s.x, y: s.y, width: s.w, height: s.h, rx: 1, fill: color, ...(s.type === 'rect' ? { stroke: '#1f2430', 'stroke-width': 0.6 } : {}) })
  }
  return el('div', { class: 'thumb thumb-board', 'aria-hidden': 'true' }, svgNode)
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

function openNewMenu (anchor) {
  openMenu(anchor, [
    ...state.apps.map((a) => ({ label: a.name, title: a.description, icon: kindIcon(a.kind), onSelect: () => newDocument(a.type) })),
    { sep: true },
    { label: 'From a template…', icon: icons.template, onSelect: () => templateGallery() },
    { sep: true },
    { label: 'Folder', title: 'Just for organizing your Drive', icon: icons.folder, onSelect: newFolder },
    { label: 'Shared folder', title: 'Everyone in it gets what’s inside', icon: icons.sharedFolder, onSelect: newSharedFolder },
    { sep: true },
    { label: 'Add files…', title: 'Word, Excel, PowerPoint, PDFs, pictures, Jira and Trello exports, anything', icon: icons.import, onSelect: () => addFiles('files') },
    { label: 'Add a folder…', title: 'Copies of everything in it. To work on the files where they are, use On this computer', icon: icons.upload, onSelect: () => addFiles('folder') }
  ], { align: 'end', label: 'Create' })
}

// Mail, before any mailbox: what it is, and one button to connect one.
function mailWelcome () {
  return el('div', { class: 'empty mail-welcome' },
    el('h2', {}, 'Connect your email'),
    el('p', {}, 'commonplace reads the email account you already have (Gmail, iCloud, Fastmail and any other that offers IMAP), and shares it with whoever you choose, like a team inbox. Your password stays on this computer.'),
    el('button', { type: 'button', class: 'btn btn-primary', onclick: () => connectMail() }, 'Connect an account'),
    el('p', { class: 'file-note' }, 'Have old mail saved as .eml, .mbox or Outlook .msg files? Add them: they open here, read-only.'))
}

// Contacts, before any address book: one to start, or one from a .vcf.
function contactsWelcome () {
  return el('div', { class: 'empty mail-welcome' },
    el('h2', {}, 'Your contacts'),
    el('p', {}, 'An address book you share like any file: with your team, your family, or no one. Mail shows who people are, invites go to them, and projects can give them work.'),
    el('div', { class: 'welcome-actions' },
      el('button', { type: 'button', class: 'btn btn-primary', onclick: () => newDocument('contacts') }, 'Start an address book'),
      el('button', { type: 'button', class: 'btn', onclick: () => addFiles('files', { together: true }) }, 'Add a .vcf file')),
    el('p', { class: 'file-note' }, 'Export your contacts as a .vcf from Apple Contacts, Google Contacts, Outlook or your phone, then import it here.'))
}

// A mailbox in My Drive, opened straight to signing in.
export async function connectMail () {
  try {
    const docId = await cp.createFile('mail', 'Mail', state.prefs.type === 'mail' ? null : state.folderId)
    await handlers.openDocument(docId, { connect: true })
  } catch (err) { toast(cleanError(err)) }
}

async function newDocument (type) {
  const app = state.apps.find((a) => a.type === type)
  if (app?.kind === 'code') return newCodeFile(state.folderId) // named first: the name says the language
  if (app?.kind === 'mail') return connectMail()
  if (app?.kind === 'project') return newProject()
  const title = { paged: 'Untitled document', sheet: 'Untitled spreadsheet', slides: 'Untitled presentation', task: '', requests: 'Requests', calendar: 'Untitled calendar', mail: 'Untitled mailbox', contacts: 'Contacts', whiteboard: 'Untitled whiteboard', design: 'Untitled design', form: 'Untitled form', notebook: 'Untitled notebook', paint: 'Untitled painting' }[app?.kind] || 'Untitled notes'
  const docId = await cp.createFile(type, title, app?.kind === 'contacts' && state.prefs.type === 'contacts' ? null : state.folderId)
  await handlers.openDocument(docId, { focusTitle: app?.kind !== 'contacts' })
}

async function newProject () {
  const here = folderById(state.folderId)
  const name = await promptText({ title: 'New project', label: 'Name', placeholder: 'Spring launch', confirm: 'Create project', body: here?.shared ? `It’s a folder in “${here.name}”, so the same people have it.` : 'It’s a folder: whatever you put in it is part of the project. Share it when you’re ready.' })
  if (!name) return
  try { await handlers.openDocument(await cp.work('createProject', name, state.folderId)) } catch (err) { toast(cleanError(err)) }
}

// In a folder's menu: making it a project, or an ordinary folder again.
const projectEntry = (f) => (f.project
  ? { label: 'Stop being a project…', disabled: !canChange(f), onSelect: async () => {
      if (await confirmAction({ title: `Make “${f.name}” an ordinary folder?`, body: `Everything in the folder stays, and its tasks become files in it. Its goal, lists and sprints go to your trash${f.shared ? ', for everyone in it' : ''}.`, confirm: 'Make it a folder' })) { try { await cp.work('stopProject', f.id) } catch (err) { toast(cleanError(err)) } }
    } }
  : { label: 'Make this a project', hint: 'With a goal, tasks and a timeline beside its files', icon: icons.project, disabled: !canChange(f), onSelect: async () => { try { await handlers.openDocument(await cp.work('makeProject', f.id)) } catch (err) { toast(cleanError(err)) } } })

// ---- templates and copies ----------------------------------------------------------

async function templateGallery () {
  let list
  try { list = await cp.listTemplates() } catch (err) { toast(cleanError(err)); return }
  const d = el('dialog', { class: 'dialog dialog-wide templates' })
  const pick = async (t) => {
    d.close()
    try {
      const docId = await cp.createFromTemplate(t.id, state.folderId)
      await handlers.openDocument(docId, { focusTitle: true })
    } catch (err) { toast(cleanError(err)) }
  }
  const card = (t) => el('div', { class: 'template' },
    el('button', { type: 'button', class: 'template-pick', onclick: () => pick(t), 'aria-label': `${t.name}: ${t.description}` },
      thumbnail({ kind: t.kind, thumb: t.thumb, preview: t.preview }),
      el('span', { class: 'template-name' }, t.name),
      el('span', { class: 'template-desc' }, t.description || t.appName)),
    t.mine ? el('button', { type: 'button', class: 'link-button template-remove', onclick: async () => { if (await confirmAction({ title: `Delete the template “${t.name}”?`, body: 'Files made from it stay as they are.', confirm: 'Delete' })) { await cp.removeTemplate(t.id); d.close(); templateGallery() } } }, 'Delete') : null)
  const groups = []
  const mine = list.filter((t) => t.mine)
  if (mine.length) groups.push(['Your templates', mine])
  for (const app of state.apps) {
    const items = list.filter((t) => !t.mine && t.type === app.type)
    if (items.length) groups.push([app.name, items])
  }
  d.append(el('form', { method: 'dialog' },
    el('h2', {}, 'Start from a template'),
    el('p', { class: 'fineprint-plain' }, 'Templates are part of commonplace and work offline. Save any file of yours as a template from its menu in commonDrive.'),
    el('div', { class: 'template-groups' }, ...groups.map(([name, items]) => el('section', {},
      el('h3', {}, name),
      el('div', { class: 'template-grid' }, ...items.map(card))))),
    el('div', { class: 'dialog-actions' }, el('button', { class: 'btn btn-quiet', value: 'cancel' }, 'Cancel'))))
  document.body.append(d)
  d.addEventListener('close', () => d.remove())
  d.showModal()
}

async function copyFile (f) {
  try {
    await cp.copyFile(f.docId)
    toast(`Made “Copy of ${f.title || 'Untitled'}”`)
  } catch (err) { toast(cleanError(err)) }
}

async function saveTemplate (f) {
  const name = await promptText({ title: 'Save as template', label: 'Template name', value: f.title, confirm: 'Save template', body: 'The content is saved on this computer, without the people, comments or history. Your templates appear under New → From a template.' })
  if (!name) return
  try { await cp.saveAsTemplate(f.docId, name, ''); toast(`Saved the template “${name}”`) } catch (err) { toast(cleanError(err)) }
}

async function newFolder () {
  const name = await promptText({ title: 'New folder', label: 'Name', confirm: 'Create folder', body: 'Folders organize your own Drive. They aren’t shared with anyone.' })
  if (name) await cp.createFolder(name, state.folderId)
}

function folderMenu (anchor, f) {
  if (f.teamDrive) return teamDriveMenu(anchor, f)
  if (f.shared) return sharedFolderMenu(anchor, f)
  openMenu(anchor, [
    { label: 'Open', onSelect: () => goTo(f.id) },
    { label: 'Share…', icon: icons.share, onSelect: () => shareFolder(f) },
    { label: 'Rename…', onSelect: async () => { const name = await promptText({ title: 'Rename folder', label: 'Name', value: f.name, confirm: 'Rename' }); if (name) cp.renameFolder(f.id, name) } },
    { label: 'Move to…', onSelect: () => moveDialog({ kind: 'folder', id: f.id, name: f.name, current: f.parentId }) },
    projectEntry(f),
    pinEntry('folder', f.id),
    { sep: true },
    {
      label: 'Delete folder…',
      danger: true,
      onSelect: async () => {
        const parent = folderById(f.parentId)?.name || 'commonDrive'
        if (await confirmAction({ title: `Delete “${f.name}”?`, body: `Only the folder is deleted. Everything inside it moves to ${parent}.`, confirm: 'Delete folder' })) {
          if (state.folderId === f.id) state.folderId = f.parentId || null
          await cp.deleteFolder(f.id)
        }
      }
    }
  ], { label: `Folder ${f.name}` })
}

// Open: kept as real files on this computer (docs/MODEL.md).
// Real files on this computer, for a terminal, Git and other apps: in an
// empty folder, or one with files already in it, which join the space.
async function keepAsFiles (spaceId) {
  try {
    let res = await cp.keepAsFiles(spaceId)
    if (res?.notEmpty) {
      const where = spaceId ? state.folders.find((x) => x.id === spaceId)?.name || 'the shared folder' : 'My Drive'
      const ok = await confirmAction({
        title: 'Bring its files in too?',
        body: `That folder already has ${plural(res.count, 'thing')} in it. They stay where they are and join ${where}${spaceId ? ', so everyone in it gets them' : ''}. A file with the same name as one in ${where} is kept: the other comes in as “name (2)”.`,
        confirm: 'Bring them in',
        danger: false
      })
      if (!ok) return
      res = await cp.keepAsFiles(spaceId, { root: res.root, adopt: true })
    }
    if (res?.root) toast(`Kept as files in ${res.root}`)
  } catch (err) { toast(cleanError(err)) }
}

function openItems (spaceId, open) {
  if (open?.at) {
    return [
      { label: 'Show the files', onSelect: () => cp.revealOpenFolder(spaceId) },
      { label: 'Stop keeping as files', onSelect: async () => { await cp.stopKeepingAsFiles(spaceId); toast('Sealed on this computer again. The files already there stay; delete them if you like.') } }
    ].filter(Boolean)
  }
  return [
    open?.allowed
      ? { label: 'Keep as files on this computer…', hint: 'In an empty folder, or one whose files join it', onSelect: () => keepAsFiles(spaceId) }
      : { label: 'Keep as files on this computer…', hint: 'Whoever shares this keeps it Sealed', disabled: true },
    open?.manage && spaceId
      ? { label: open.allowed ? 'Keep Sealed for everyone' : 'Let people keep it as files', hint: open.allowed ? 'Only commonplace opens it, on every computer' : 'Each person can then choose, on each computer', onSelect: () => cp.allowOpen(spaceId, !open.allowed).catch((err) => toast(cleanError(err))) }
      : null
  ].filter(Boolean)
}

async function myDriveMenu (anchor, name) {
  const mine = (await cp.openFolders()).find((x) => x.spaceId === null)
  openMenu(anchor, openItems(null, { allowed: true, at: mine?.root || null }), { label: name })
}

const pinEntry = (type, id) => ({ label: isPinned(type, id) ? 'Remove from the sidebar' : 'Pin to the sidebar', onSelect: () => togglePin(type, id) })

function sharedFolderMenu (anchor, f) {
  openMenu(anchor, [
    { label: 'Open', onSelect: () => goTo(f.id) },
    projectEntry(f),
    { label: 'Link to a project…', onSelect: () => projectsDialog(f.id, f.name) },
    pinEntry('folder', f.id),
    { label: 'Share…', icon: icons.share, onSelect: () => shareDialog(f.id) },
    canChange(f) ? { label: 'Rename…', onSelect: async () => { const name = await promptText({ title: 'Rename shared folder', label: 'Name', value: f.name, confirm: 'Rename', body: 'Everyone in the folder sees the new name.' }); if (name) cp.renameFolder(f.id, name) } } : null,
    { label: 'Move to…', onSelect: () => moveDialog({ kind: 'folder', id: f.id, name: f.name, current: f.parentId }) },
    f.removed ? { label: `Bring back ${plural(f.removed, 'file')} you removed`, onSelect: async () => { await cp.restoreRemoved(f.id); toast('They’ll come back from the folder') } } : null,
    ...openItems(f.id, f.open),
    // (An organization's folder stays with whoever it's given to.)
    ...(f.org ? [] : [{ sep: true }, {
      label: 'Remove from my Drive…',
      danger: true,
      onSelect: async () => {
        const mine = docs().filter((x) => x.folderId === f.id && x.role === 'owner').length
        const body = [
          'The folder leaves your Drive; everyone else keeps it.',
          mine ? `Your ${plural(mine, 'file')} in it come out of it first, so people who had ${mine === 1 ? 'it' : 'them'} only through the folder lose access.` : null,
          'Other files you got through it that you never opened leave too.'
        ].filter(Boolean).join(' ')
        if (await confirmAction({ title: `Remove “${f.name}” from your Drive?`, body, confirm: 'Remove' })) {
          if (state.folderId === f.id) state.folderId = f.parentId || null
          await cp.removeFile(f.id)
        }
      }
    }])
  ].filter(Boolean), { label: `Shared folder ${f.name}` })
}

function teamDriveMenu (anchor, d) {
  openMenu(anchor, [
    { label: 'People…', icon: icons.share, onSelect: () => shareDialog(d.id) },
    d.teamDrive.admin ? { label: 'Drive settings…', onSelect: () => driveSettings(d) } : null,
    { sep: true },
    {
      label: 'Hide from this computer…',
      danger: true,
      onSelect: async () => {
        const body = `${d.name} leaves your Drive here; you stay in it, and your files in it stay there for everyone. To leave the drive for good, ask one of its admins to remove you.`
        if (await confirmAction({ title: `Hide “${d.name}”?`, body, confirm: 'Hide' })) {
          if (driveOfFolder(state.folderId)?.id === d.id) state.folderId = null
          await cp.removeFile(d.id)
        }
      }
    }
  ].filter(Boolean), { label: `Team drive ${d.name}` })
}

function sharedNote (f) {
  if (!f.shared) return null
  const others = (f.people || 1) - 1
  return { text: others ? `Shared with ${others === 1 ? '1 person' : `${others} people`}` : 'Shared folder, just you so far' }
}

async function newSharedFolder () {
  const name = await promptText({ title: 'New shared folder', label: 'Name', confirm: 'Create folder', body: 'Invite people to it, and they get everything inside: what you put there, and what the others do.' })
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
      { label: 'Open', disabled: !openable, onSelect: () => handlers.openDocument(f.docId) },
      { label: 'Put back', onSelect: async () => { await cp.untrashFile(f.docId); toast(`Put “${f.title}” back`) } },
      { sep: true },
      {
        label: 'Delete from this computer…',
        danger: true,
        onSelect: async () => {
          const body = f.role === 'owner'
            ? 'This deletes your copy, on each of your computers. Anyone you shared it with keeps theirs. This can’t be undone.'
            : `Shared by ${f.owner?.name || 'someone'}. This deletes your copy only, on each of your computers.`
          if (await confirmAction({ title: `Delete “${f.title}”?`, body, confirm: 'Delete' })) { await cp.removeFile(f.docId); toast('Deleted') }
        }
      }
    ], { label: f.title })
    return
  }
  openMenu(anchor, [
    { label: 'Open', disabled: !openable, onSelect: () => handlers.openDocument(f.docId) },
    { label: 'Share\u2026', icon: icons.invite, disabled: f.waitingForPeer, onSelect: () => shareDialog(f.docId) },
    f.waitingForPeer && f.owner?.userId && f.owner.userId !== state.me.userId ? { label: `Check it’s really ${f.owner.name || 'its owner'}…`, onSelect: () => checkPerson({ userId: f.owner.userId, name: f.owner.name || 'its owner' }, () => {}) } : null,
    { label: 'Sync in the background', hint: f.syncMode === 'open' ? 'Off: syncs only while the file is open' : 'On: syncs whenever commonplace is running', checked: f.syncMode !== 'open', onSelect: () => setSyncMode(f.docId, f.syncMode === 'open' ? 'always' : 'open') },
    { label: 'Move to…', icon: icons.folder, onSelect: () => moveDialog({ kind: 'file', id: f.docId, name: f.title, current: f.folderId }) },
    { label: 'Copy path', hint: 'Where it is on disk, to tell an AI or a terminal', onSelect: () => copyPath(cp.diskPath(f.docId)) },
    f.conflicts?.length ? { label: f.role === 'owner' ? 'Review conflicts\u2026' : 'See conflicts\u2026', onSelect: () => conflictsDialog(f.docId) } : null,
    { label: 'Make a copy', disabled: !openable || f.kind === 'file', onSelect: () => copyFile(f) },
    { label: 'Save as template…', disabled: !openable || f.kind === 'file', onSelect: () => saveTemplate(f) },
    { label: f.starred ? 'Remove star' : 'Add star', onSelect: () => cp.starFile(f.docId, !f.starred) },
    { label: 'Tags…', icon: icons.tag, disabled: !openable, onSelect: () => tagsDialog(f.docId) },
    { label: 'Projects…', icon: icons.project, hint: f.projects?.length ? `Part of ${listNames(f.projects.map((p) => ({ name: p.title })))}` : null, disabled: !openable, onSelect: () => projectsDialog(f.docId, f.title) },
    pinEntry('file', f.docId),
    { label: 'Details', onSelect: () => detailsDialog(f) },
    { sep: true },
    { label: 'Move to the trash', danger: true, onSelect: () => trashFile(f) }
  ], { label: f.title })
}

export async function trashFile (f) {
  // (A task goes from its project, for everyone, as it does on the board.)
  const from = f.kind === 'task' && f.projects?.some((p) => !p.linked) ? f.folderId : null
  if (from) await cp.moveFile(f.docId, null)
  await cp.trashFile(f.docId)
  toast(`Moved “${f.title || 'Untitled'}” to the trash`, { label: 'Undo', run: async () => { await cp.untrashFile(f.docId); if (from) await cp.moveFile(f.docId, from) } })
}

function detailsDialog (f) {
  const rows = [
    ['Type', f.appName || 'Unknown'],
    ['Owner', f.role === 'owner' ? 'You' : (f.owner?.name || 'Unknown')],
    ['Drive', f.drive ? f.drive.name : 'My Drive'],
    ['Hosted by', f.drive ? `${f.drive.hostName}${f.drive.online ? '' : ' (offline now)'}` : f.role === 'owner' ? 'You, and the people you share it with' : 'The people who have it'],
    ['Your access', ROLE_LABEL[f.role] || (f.access.removed ? 'Removed' : 'Not yet confirmed')],
    ['Written by', f.contributors.length ? listNames(f.contributors) : 'Nobody yet'],
    ['Folder', folderPath(f.folderId).filter((p) => !p.teamDrive).map((p) => p.name).join(' / ') || 'Top level'],
    ['Last change', [ago(f.lastChangeAt || f.addedAt), f.lastChangedBy ? `by ${f.lastChangedBy}` : null].filter(Boolean).join(' ') || '—'],
    ['Sync', statusNotes(f).map((n) => n.text).join('. ')]
  ]
  dialog({ title: f.title || 'Untitled', body: el('dl', { class: 'details' }, rows.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])), confirm: 'Done', cancel: null })
}

async function moveDialog ({ kind, id, name, current }) {
  const blocked = kind === 'folder' ? descendantIds(id) : new Set()
  const options = [{ id: '', label: teamDrives().length ? 'My Drive' : 'commonDrive', depth: 0 }]
  const walk = (parentId, depth) => {
    for (const f of state.folders.filter((x) => (x.parentId || null) === parentId && !x.teamDrive).sort((a, b) => a.name.localeCompare(b.name))) {
      if (blocked.has(f.id)) continue
      options.push({ id: f.id, label: f.name, depth })
      walk(f.id, depth + 1)
    }
  }
  walk(null, 1)
  // Each team drive, with its folders.
  for (const d of teamDrives()) {
    if (blocked.has(d.id)) continue
    options.push({ id: d.id, label: d.name, depth: 0, drive: true })
    walk(d.id, 1)
  }
  const list = el('fieldset', { class: 'folder-picker' }, el('legend', { class: 'sr-only' }, 'Destination'),
    ...options.map((o) => el('label', { class: 'folder-option', style: `padding-left:${8 + o.depth * 18}px` },
      el('input', { type: 'radio', name: 'target', value: o.id, checked: (o.id || null) === (current || null) || null }),
      svg(o.drive ? icons.drive : folderIcon(folderById(o.id))), el('span', {}, o.label))))
  const res = await dialog({ title: `Move “${name}”`, fields: [list], confirm: 'Move here' })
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
  const across = moveNote(item, driveOfFolder(from?.id || null), driveOfFolder(target))
  if (across?.refuse) { toast(across.refuse); return }
  if (across) {
    if (!await confirmAction({ title: across.title, body: across.body, confirm: across.confirm, danger: false })) return
  } else if (dest?.shared && mine) {
    const ok = await confirmAction({ title: `Share with everyone in “${dest.name}”?`, body: `Everyone in the folder gets “${item?.title || item?.name}”, with their role there, and it belongs to the folder from now on: it stays if you leave.${from?.shared ? ` People in “${from.name}” who aren’t in “${dest.name}” stop getting it.` : ''}`, confirm: 'Move and share', danger: false })
    if (!ok) return
  } else if (from?.shared && mine && !dest?.shared) {
    const ok = await confirmAction({ title: `Take it out of “${from.name}”?`, body: kind === 'folder' ? 'People in the folder it’s in stop getting it. People you shared it with yourself keep it.' : 'It goes to your Drive, and people in the folder stop getting it. You can share it on its own again.', confirm: 'Move', danger: false })
    if (!ok) return
  }
  try {
    const res = kind === 'file' ? await cp.moveFile(id, target) : await cp.moveFolder(id, target)
    if (res === false) toast('A folder can’t go inside itself.')
    else toast(res?.localOnly ? res.message : `Moved to ${dest?.name || (teamDrives().length ? 'My Drive' : 'commonDrive')}`)
  } catch (err) { toast(cleanError(err)) }
}
