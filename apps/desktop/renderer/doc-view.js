// The window for an open file, whatever its kind: syncing it with the
// background process, the title, who's here, the margin, sharing, history,
// export and read-only access. What's inside comes from a view:
//
//   docs-view.js    markdown and paged documents
//   sheet-view.js   spreadsheets
//   slides-view.js  presentations
//   tasks-view.js   a project's tasks and sprints
//   calendar-view.js calendars
//   whiteboard-view.js whiteboards
//   form-view.js    forms
//   code-view.js    code and plain text
//   notebook-view.js notebooks
//   paint-view.js   paintings
//   music-view.js   songs
//   solid-view.js   3D models
//   maps-view.js    maps
//   dashboard-view.js   dashboards
//   project-view.js projects
//   file-view.js    uploaded files
//
// A view is { focus, setEditable(bool), notes(), showConflicts(list),
// preview(update) -> { title, close }, exportPayload(format), exportFormats,
// exportHints, comments, destroy }.

import { hasTour, offerTour, takeTour } from './tour.js'
import { $t } from '@commonplace/words'
import { copyPath, openLocal, farRoot, farMenu } from './local-view.js'
import { shell } from './shell.js'
import * as Y from 'yjs'
import * as awarenessProtocol from 'y-protocols/awareness'
import { $, el, svg, toast, openMenu, grouped, cleanError } from './ui.js'
import { icons } from './icons.js'
import { mayOpenHere } from './orgs-view.js'
import { state, cp, statusNotes, renderNotes, can, editorRole } from './state.js'
import { kindIcon } from './icons.js'
import { barStatus } from './status-marks.js'
import { shareDialog, shareFolder } from './share.js'
import { conflictsDialog } from './conflicts.js'
import { toggleHistory, closePanel } from './history-view.js'
import { readable, readingPageDialog } from './reading-view.js'
import { attachFollow, toggleFollow, followed, onFollowChanged } from './follow.js'
import { toggleComments, newComment, attachThreads, reviewable } from './comments-view.js'
import { mountDocs, pageSetupDialog } from './docs-view.js'
import { setToolbar, fitToolbar } from './toolbar.js'
import { mountSheet } from './sheet-view.js'
import { mountTable } from './table-view.js'
import { mountSlides } from './slides-view.js'
import { mountCalendar } from './calendar-view.js'
import { mountMail } from './mail-view.js'
import { mountContacts } from './contacts-view.js'
import { mountWhiteboard } from './whiteboard-view.js'
import { mountDesign } from './design-view.js'
import { mountForm } from './form-view.js'
import { mountFile, asStored } from './file-view.js'
import { mountLocalFile } from './local-file.js'
import { mountCode } from './code-view.js'
import { mountNotebook } from './notebook-view.js'
import { mountPaint } from './paint-view.js'
import { mountDashboard } from './dashboard-view.js'
import { mountMusic } from './music-view.js'
import { mountProject, partOf } from './project-view.js'
import { mountTask } from './task-window.js'
import { mountRequests } from './requests-view.js'
import { printable } from './printable.js'
import { comeBack, keepPlace } from './left-off.js'
import { offerCatchUp, sinceMenu } from './since-view.js'
import { linkedFrom } from './linked-from.js'
import { fullButton, toggleFull, isFullKey } from './full.js'
import { drawAsk, signoffMark, signoffItems } from './signoff-view.js'
import { MAP_FILES, RAW_FILES } from '@commonplace/core/file-exts'
import { Batch } from '@commonplace/core/batch'
import { META, AUTHORS } from '@commonplace/core/container'

const { joinCall, callIn, callLabel, onCallsChanged } = shell.calls

// (One whose code is big, and read when a file of its kind is first opened.)
const later = (load) => Object.assign(() => {}, { load })
const VIEWS = { markdown: mountDocs, paged: mountDocs, sheet: mountSheet, table: mountTable, slides: mountSlides, calendar: mountCalendar, mail: mountMail, contacts: mountContacts, whiteboard: mountWhiteboard, design: mountDesign, form: mountForm, file: mountFile, code: mountCode, notebook: mountNotebook, paint: mountPaint, music: mountMusic, solid: later(() => import('./solid-view.js').then((m) => m.mountSolid)), map: later(() => import('./maps-view.js').then((m) => m.mountMaps)), dashboard: mountDashboard, project: mountProject, requests: mountRequests, task: mountTask }

const TOGETHER_MS = 40

let onClosed = () => {}
let footEnd = () => null
export function initDocView ({ onBack }) {
  onClosed = onBack
  $('[data-action="back"]').addEventListener('click', async () => { await closeDocument(); onClosed() })
  $('[data-action="share"]').addEventListener('click', () => shareOpen())
  $('[data-action="call"]').addEventListener('click', () => { if (state.open && !callIn(state.open.docId)?.mine) joinCall(state.open.docId, $('#doc-title').value || $t('Untitled')) })
  window.addEventListener('pagehide', onCallsChanged(() => { if (state.open) $('[data-action="call"]').textContent = callLabel(state.open.docId) }))
  $('[data-action="export"]').addEventListener('click', (e) => exportMenu(e.currentTarget))
  // Everything that isn't needed every minute, in one menu (each is still
  // its own button, which the shortcuts press; styles.css hides them).
  $('[data-action="more"]').append(svg(icons.more))
  $('[data-action="more"]').addEventListener('click', (e) => {
    const more = e.currentTarget
    const press = (action, label, icon) => { const b = $(`[data-action="${action}"]`); return b.hidden ? null : { label: label || b.textContent, icon, onSelect: () => (action === 'export' ? exportMenu(more) : b.click()) } }
    // What happened to it, who's in it, what its app can do, getting it out.
    openMenu(more, grouped([
      press('history', $t('History'), icons.clock),
      state.open && sinceMenu(state.open),
      state.open && !state.open.local ? { label: $t('Backlinks'), icon: icons.link, onSelect: () => linkedFrom(state.open.docId) } : null
    ], [
      press('call', null, icons.sound),
      ...(state.open ? signoffItems(state.open) : [])
    ], [
      ...(state.open?.view?.more?.() || []),
      press('page-setup', $t('Page setup…'), icons.pageSetup)
    ], [
      press('export', $t('Export…'), icons.download),
      ...(state.open?.local && !state.open.local.view && farRoot(state.open.local.rootId) ? farMenu(state.open.local.rootId, state.open.local.rel) : []),
      state.open?.local && state.open.kind === 'notebook' ? { label: $t('Open in commonCode'), hint: $t('As plain text, as stored on disk'), icon: icons.code, onSelect: () => { const { rootId, rel } = state.open.local; openLocal(rootId, rel, { asCode: true }) } } : null,
      state.open?.diskPath ? { label: $t('Copy path'), hint: $t('For use with an AI tool or a terminal'), icon: icons.link, onSelect: () => copyPath(state.open.diskPath) } : null
    ], [
      hasTour(state.open?.kind) ? { label: $t('Introduction'), icon: icons.info, onSelect: () => takeTour(state.open.kind) } : null
    ]), { align: 'end', label: $t('More') })
  })
  $('[data-action="page-setup"]').addEventListener('click', () => pageSetupDialog())
  $('[data-action="history"]').addEventListener('click', () => toggleHistory())
  $('[data-action="comments"]').addEventListener('click', () => toggleComments())
  const full = fullButton()
  footEnd = () => full
  document.addEventListener('keydown', (e) => {
    if (isFullKey(e) && state.open) { e.preventDefault(); toggleFull(); return }
    if (reviewable(state.open) && (e.metaKey || e.ctrlKey) && e.altKey && e.code === 'KeyM') { e.preventDefault(); newComment() }
  })
}

// Shares what's open. A project is shared as its folder, with everything in
// it: one that isn't a shared folder yet becomes one, which moves its files,
// so the project closes first.
async function shareOpen () {
  if (!state.open) return
  const { docId } = state.open
  const folder = state.folders.find((f) => f.id === state.files.find((x) => x.docId === docId)?.project?.folderId)
  if (!folder) return shareDialog(docId)
  if (folder.shared) return shareDialog(folder.id)
  if (await shareFolder(folder, { before: closeDocument })) await openDocument(docId)
  else if (!state.open) onClosed()
}

// ---- open / close ---------------------------------------------------------------

export async function openDocument (docId, { focusTitle = false, initialContent = null, connect = false } = {}) {
  if (!await mayOpenHere(docId)) return false
  await closeDocument()
  const ydoc = new Y.Doc()
  const awareness = new awarenessProtocol.Awareness(ydoc)
  const opened = await cp.openDoc(docId, ydoc.clientID)
  Y.applyUpdate(ydoc, opened.state, 'main')
  awarenessProtocol.applyAwarenessUpdate(awareness, opened.awareness, 'main')
  const kind = opened.file.kind || 'markdown'

  // Window -> background process.
  // The first change goes at once; what follows close on it, while something
  // is dragged or typed, goes together (core/batch.js).
  const batch = new Batch()
  let timer = 0
  const flush = () => { clearTimeout(timer); timer = 0; if (batch.size) cp.sendUpdate(docId, batch.take()) }
  const later = () => { timer = 0; if (batch.size) { flush(); timer = setTimeout(later, TOGETHER_MS) } }
  // (An upload shown in its app is only to look at: nothing of it goes back.)
  const stored = opened.file.stored || null
  ydoc.on('update', (update, origin) => {
    if (origin === 'main' || stored) return
    batch.add(update)
    if (!timer) { flush(); timer = setTimeout(later, TOGETHER_MS) }
  })
  window.addEventListener('pagehide', flush)
  awareness.on('update', ({ added, updated, removed }, origin) => {
    if (origin === 'main' || stored) return
    cp.sendAwareness(docId, awarenessProtocol.encodeAwarenessUpdate(awareness, added.concat(updated, removed)))
  })
  // Background process -> window.
  const cleanup = [
    flush, () => window.removeEventListener('pagehide', flush),
    cp.onDocUpdate((id, update) => { if (id === docId && !stored) Y.applyUpdate(ydoc, update, 'main') }),
    cp.onDocAwareness((id, update) => { if (id === docId) awarenessProtocol.applyAwarenessUpdate(awareness, update, 'main') })
  ]

  // Record that this editing session belongs to me (for "written by"), but
  // only once I actually change something: opening a file is not an edit.
  // (Commenters never change the text, and may change nothing but comments.)
  let authored = ydoc.getMap(AUTHORS).has(String(ydoc.clientID))
  const mayEdit = () => editorRole(state.files.find((x) => x.docId === docId)?.role)
  ydoc.on('update', (_u, origin) => {
    if (authored || origin === 'main' || stored || !mayEdit()) return
    authored = true
    queueMicrotask(() => { if (!ydoc.isDestroyed) ydoc.getMap(AUTHORS).set(String(ydoc.clientID), { userId: state.me.userId }) })
  })
  awareness.setLocalStateField('user', { name: state.me.name, color: state.me.color, userId: state.me.userId })

  const desk = $('#desk')
  desk.className = `desk desk-${kind}`
  setToolbar([])
  // (A file on this computer, opened where it is: local-view.js.)
  const o = { docId, kind, ydoc, awareness, editor: null, paper: null, pages: 1, zoom: 1, cleanup, flush, view: null, local: opened.file.local || null, stored: stored && { ...stored, version: versionOf(opened.file) } }
  o.again = () => openDocument(docId)
  o.refreshMargin = () => { if (state.open === o) renderDocMargin() }
  state.open = o
  const mount = VIEWS[kind]?.load ? await VIEWS[kind].load() : VIEWS[kind] || mountDocs
  if (state.open !== o) return false
  o.view = mount(o, { initialContent, connect })
  if (stored) {
    o.view = asStored(o)
    if (stored.left) toast($t('This file also contains {left}, which isn’t shown here.', { left: stored.left }), null, { timeout: 7000 })
  }
  if (!o.local || !farRoot(o.local.rootId)) cp.diskPath(docId).then((p) => { if (p && state.open === o) { o.diskPath = p; renderDocMargin() } }).catch(() => {})
  $('[data-action="history"]').hidden = Boolean(o.local) || Boolean(o.view.noHistory)
  // On this computer: just the file. Sharing it means a copy in My Drive.
  $('[data-action="share"]').hidden = Boolean(o.local)
  $('[data-action="call"]').hidden = Boolean(o.local)
  $('[data-action="call"]').textContent = callLabel(docId)

  // Title lives in the shared container metadata.
  const meta = ydoc.getMap(META)
  const title = $('#doc-title')
  // Places are named plainly elsewhere; inside a file, the app it's in says
  // its name, beside the title and in the window's title.
  showBrand(kind, meta.get('title'))
  const showTitle = () => {
    if (document.activeElement !== title && !o.closePreview) title.value = meta.get('title') || ''
  }
  meta.observe(showTitle)
  cleanup.push(() => meta.unobserve(showTitle))
  showTitle()
  title.oninput = () => meta.set('title', title.value)
  title.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); o.view.focus() } }

  awareness.on('change', renderPresence)
  cleanup.push(() => o.askCard?.remove())

  $('#doc-view').dataset.kind = kind
  $('[data-action="page-setup"]').hidden = kind !== 'paged'
  $('[data-action="comments"]').hidden = !reviewable(o)
  if (o.view.comments && o.view.comments !== true && !o.local) attachThreads(o)
  offerCatchUp(o)
  attachFollow(o)
  if (!initialContent && !focusTitle) comeBack(o)
  cleanup.push(keepPlace(o))
  renderPresence()
  renderDocMargin()
  if (focusTitle) { title.focus(); title.select() } else o.view.focus()
  setTimeout(() => { if (state.open === o) offerTour(kind) }, 700) // (once it's drawn)
  return true
}

// What says that an upload is as it was.
const versionOf = (file) => (file?.upload?.ready ? `${file.upload.at}|${file.upload.size}` : '')

// A file on this computer that's shown as it is, in a tab of its own: it
// has no document behind it, and nothing of it is sent anywhere.
export async function openLocalFile (local) {
  await closeDocument()
  const info = await cp.localDescribe(local.rootId, local.rel)
  const ydoc = new Y.Doc()
  const o = { docId: `local:${local.rootId}:${local.rel}`, kind: 'file', ydoc, awareness: null, cleanup: [], flush () {}, view: null, local }
  o.refreshMargin = () => { if (state.open === o) renderDocMargin() }
  state.open = o
  $('#desk').className = 'desk desk-file'
  setToolbar([])
  for (const action of ['history', 'share', 'call', 'comments', 'page-setup']) $(`[data-action="${action}"]`).hidden = true
  $('#doc-title').value = info.name
  $('#presence').replaceChildren()
  $('#doc-view').dataset.kind = 'file'
  showBrand('file', info.name)
  o.view = mountLocalFile(o, info, () => openLocalFile(local).catch((err) => toast(cleanError(err))))
  renderDocMargin()
  return true
}

// Shows another state of this file (an old version) read-only in place of
// the live one. Returns a function that puts the live file back.
export function showPreview (update) {
  const o = state.open
  if (!o) return () => {}
  o.closePreview?.()
  const shown = o.view.preview(update)
  $('#doc-view').classList.add('previewing')
  const close = () => {
    if (o.closePreview !== close) return
    o.closePreview = null
    shown.close()
    $('#doc-view').classList.remove('previewing')
    $('#doc-title').value = o.ydoc.getMap(META).get('title') || ''
    renderDocMargin()
  }
  o.closePreview = close
  $('#doc-title').readOnly = true
  $('#doc-title').value = shown.title
  renderDocMargin()
  return close
}

// The family name of the app a kind of file opens in.
const BRANDS = { markdown: 'commonDocs', paged: 'commonDocs', sheet: 'commonSheets', table: 'commonTables', slides: 'commonSlides', requests: 'commonProjects', task: 'commonProjects', calendar: 'commonCalendar', mail: 'commonMail', contacts: 'commonContacts', whiteboard: 'commonBoard', design: 'commonDesign', form: 'commonForms', code: 'commonCode', notebook: 'commonNotebook', paint: 'commonPaint', music: 'commonMusic', solid: 'commonSolids', map: 'commonMaps', dashboard: 'commonSheets', project: 'commonProjects' }
function appBrand (kind, title = '') {
  if (BRANDS[kind]) return BRANDS[kind]
  const ext = String(title).toLowerCase().split('.').pop()
  if (['epub', 'mobi', 'azw3', 'azw', 'prc', 'fb2'].includes(ext)) return 'commonBooks'
  if (MAP_FILES.includes(ext)) return 'commonMaps'
  if (ext === 'vcf' || ext === 'vcard') return 'commonContacts'
  if (ext === 'eml' || ext === 'mbox' || ext === 'emlx' || ext === 'msg' || ext === 'pst' || ext === 'ost') return 'commonMail'
  if (ext === 'html' || ext === 'htm' || ext === 'xhtml') return 'commonCode'
  if (['jpg', 'jpeg', 'png', 'webp', 'avif', 'bmp', 'gif', ...RAW_FILES].includes(ext)) return 'commonPhotos'
  if (['mp4', 'm4v', 'mov', 'webm', 'mkv', 'ogv'].includes(ext)) return 'commonVideo'
  return 'commonDrive'
}

function showBrand (kind, title) {
  const brand = appBrand(kind, title)
  const mark = svg(kindIcon(kind, HOLDS_OF[brand]))
  mark.classList.add(`kind-${kind}`)
  $('#doc-app').replaceChildren(mark, el('span', {}, brand))
  $('#doc-app').title = brand
  document.documentElement.toggleAttribute('data-studio', STUDIO.has(brand))
}

// What an upload that opens in each of these holds, for its icon.
const HOLDS_OF = { commonMaps: 'map', commonPhotos: 'image', commonVideo: 'video', commonBooks: 'book', commonContacts: 'contacts', commonMail: 'mail', commonCode: 'webpage' }
// The apps for pictures, drawings and film have a look of their own: dark
// and without color round the picture, so its own colors read true.
const STUDIO = new Set(['commonPhotos', 'commonVideo', 'commonPaint', 'commonDesign', 'commonMusic', 'commonSolids'])

export async function closeDocument () {
  const o = state.open
  if (!o) return
  o.closePreview?.()
  closePanel()
  state.open = null
  o.awareness?.setLocalState(null) // tells everyone my cursor left
  o.cleanup.forEach((fn) => fn())
  o.view?.destroy()
  o.awareness?.destroy()
  o.ydoc.destroy()
  if (!o.local?.view) await cp.closeDoc(o.docId)
  $('#desk').replaceChildren()
  for (const id of ['doc-own', 'foot-facts', 'foot-view']) $(`#${id}`).replaceChildren()
  setToolbar([])
}

// ---- export ----------------------------------------------------------------------

function exportMenu (anchor) {
  const o = state.open
  if (!o) return
  openMenu(anchor, [
    ...Object.entries(o.view.exportFormats || {}).map(([fmt, label]) => ({ label, hint: o.view.exportHints?.[fmt], icon: icons.download, onSelect: () => exportAs(fmt) })),
    readable(state.files.find((f) => f.docId === o.docId)) ? { label: $t('Web page…'), hint: $t('For people without commonplace, with an optional password'), icon: icons.link, onSelect: () => readingPageDialog() } : null
  ].filter(Boolean), { align: 'end', label: $t('Export') })
}

async function exportAs (format) {
  const o = state.open
  let unprint = null
  try {
    o.flush()
    const made = await o.view.exportPayload(format)
    if (!made) return // (asked how, and changed their mind)
    const { payload, note, print } = made
    if (print) unprint = print()
    const saved = await cp.exportFile(o.docId, format, print ? { ...payload, page: await printable() } : payload)
    if (saved) toast(note ? $t('Saved {saved}, {note}', { saved, note }) : $t('Saved {saved}', { saved }))
  } catch (err) {
    toast($t('Export failed: {cleanError}', { cleanError: cleanError(err) }))
  } finally {
    unprint?.()
  }
}

// ---- presence and margin ------------------------------------------------------------

function renderPresence () {
  const box = $('#presence')
  box.replaceChildren()
  if (!state.open?.awareness) return
  const seen = new Set([state.me.userId])
  for (const [clientId, s] of state.open.awareness.getStates()) {
    if (clientId === state.open.ydoc.clientID || !s.user || seen.has(s.user.userId)) continue
    seen.add(s.user.userId)
    const initials = (s.user.name || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()
    const on = followed()?.userId === s.user.userId
    box.append(el('button', { type: 'button', class: 'avatar', style: `--c:${s.user.color}`, 'aria-pressed': String(on), title: on ? $t('Stop following {name}', { name: s.user.name }) : $t('{name} is viewing this file. Click to follow.', { name: s.user.name }), onclick: () => toggleFollow(s.user) }, initials))
  }
}

onFollowChanged(renderPresence)

// Viewers (and people who were removed) get a read-only file.
function applyAccess () {
  const o = state.open
  if (!o?.view) return
  const file = state.files.find((f) => f.docId === o.docId)
  // Not after my access ended, nor as a guest while the owner is away.
  // (A file on this computer is mine to change; its name changes from its folder.)
  const writable = o.local ? !farRoot(o.local.rootId) : !o.stored && can(file, 'edit')
  o.view.setEditable(writable)
  $('#doc-title').readOnly = !writable || Boolean(o.closePreview) || Boolean(o.local)
  $('[data-action="comments"]').hidden = !reviewable(o) || file?.role === 'respondent'
  const bar = writable && !o.view.noToolbar
  if ($('#toolbar').hidden === bar) { $('#toolbar').hidden = !bar; if (bar) fitToolbar() }
  $('#doc-view').classList.toggle('read-only', !writable)
  // (Nothing to export, or its owner has turned that off for viewers.)
  $('[data-action="export"]').hidden = Boolean(o.local) || file?.mayTake === false || !(Object.keys(o.view.exportFormats || {}).length || readable(file))
}

// The margin is each kind of file's navigator: how you get around inside
// it (a document's outline, a deck's slides...). A view says what goes there
// with `margin`: an element to show, or false for none (a spreadsheet uses
// the width instead). How the file is syncing is in the top bar, for every
// kind of file; a few facts about it, and how it's looked at (zoom, pages,
// full screen), along the foot. A view adds its own to either: own() at the
// top, foot() at the bottom.
export function renderDocMargin () {
  const o = state.open
  if (!o?.view) return
  const file = state.files.find((f) => f.docId === o.docId)
  // (A new version came in, or this computer's copy went.)
  if (o.stored && file && !o.leaving && versionOf(file) !== o.stored.version) { o.leaving = true; o.again().catch((err) => toast(cleanError(err))); return }
  applyAccess()
  const conflicts = file?.conflicts || []
  const notes = file ? statusNotes(file, { detailed: true }) : []
  if (o.closePreview) notes.unshift({ text: $t('You’re viewing an earlier version. Nothing changes unless you restore it.'), cls: 'warn' })
  if (conflicts.length) notes.push({ text: file.role === 'owner' ? $t('Conflicts to review') : $t('Conflicts pending'), cls: 'warn', action: { label: file.role === 'owner' ? $t('Review conflicts') : $t('View conflicts'), run: () => conflictsDialog(o.docId) } })
  if (file?.requests?.length) notes.push({ text: $t('Requests to join'), cls: 'warn', action: { label: $t('Review requests'), run: () => shareDialog(o.docId) } })
  const path = pathTo(o, file)
  $('#doc-path').replaceChildren(...drawPath(path))
  $('#doc-part-of').replaceChildren(...[path.some((p) => file?.projects?.some((x) => x.folderId === p.id)) ? null : partOf(file)].filter(Boolean))
  hold($('#doc-own'), o.closePreview ? [] : o.view.own?.() || [])
  $('#foot-facts').replaceChildren(...renderNotes(o.closePreview ? [] : o.view.notes?.() || []))
  hold($('#foot-view'), [...(o.closePreview ? [] : o.view.foot?.() || []), footEnd()].filter(Boolean))
  if (!o.local) drawAsk(o)
  $('#doc-status').replaceChildren(...(o.local
    ? [localStatus(farRoot(o.local.rootId))]
    : file ? [signoffMark(file), barStatus(file, notes)].filter(Boolean) : []),
  // On disk (here, or in a space kept as files): its path, a click away.
  ...(o.diskPath ? [el('button', { type: 'button', class: 'btn btn-quiet copy-path', title: $t('{diskPath}\nCopy this path for an AI tool or a terminal', { diskPath: o.diskPath }), onclick: () => copyPath(o.diskPath) }, $t('Copy path'))] : []))

  const margin = o.view.margin
  $('#doc-view').dataset.margin = margin === false ? 'none' : margin?.element ? 'nav' : 'facts'
  if (margin === false) { $('#doc-margin').replaceChildren(); o.view.showConflicts?.(conflicts); return }
  $('#doc-margin').replaceChildren(el('div', { class: 'margin-inner' }, margin?.element ? el('div', { class: 'margin-nav' }, margin.element) : null))
  o.view.showConflicts?.(conflicts)
}

// (Only when they aren't the ones there: one may have the focus.)
const hold = (box, nodes) => { if (nodes.length !== box.childNodes.length || nodes.some((n, i) => n !== box.childNodes[i])) box.replaceChildren(...nodes) }

const localStatus = (far) => el('span', { class: 'local-status', title: far ? $t('Opened from your home server. To change it, make a copy in My Drive.') : $t('Saved in place, moments after each change') }, svg(icons.computer), far ? $t('On {name}', { name: far.computer }) : $t('On this computer'))

// The folders it's in, the outermost first: [{ id, name, go }].
function pathTo (o, file) {
  if (o.local) {
    const { rootId, rel } = o.local
    const parts = rel.split('/').slice(0, -1)
    const go = (n) => () => shell.goLocal(rootId, parts.slice(0, n).join('/'))
    return [{ name: shell.localRoots?.().find((r) => r.id === rootId)?.name || $t('This computer'), go: go(0) }, ...parts.map((name, i) => ({ name, go: go(i + 1) }))]
  }
  const path = []
  for (let f = state.folders.find((x) => x.id === file?.folderId); f && path.length < 20; f = state.folders.find((x) => x.id === f.parentId)) path.unshift({ id: f.id, name: f.name })
  if (!path[0] || !state.folders.find((f) => f.id === path[0].id)?.shared) path.unshift({ id: null, name: $t('My Drive') })
  return path.map((p) => ({ ...p, go: () => window.dispatchEvent(new CustomEvent('commonplace:goto', { detail: { folderId: p.id } })) }))
}

// (A long one shows its ends; the rest is a menu.)
function drawPath (path) {
  const step = (p) => el('button', { type: 'button', class: 'path-step', title: $t('Go to {name}', { name: p.name }), onclick: p.go }, p.name)
  const steps = path.length > 3
    ? [step(path[0]), el('button', { type: 'button', class: 'path-step', 'aria-label': $t('Parent folders'), onclick: (e) => openMenu(e.currentTarget, path.slice(1, -1).map((p) => ({ label: p.name, icon: icons.folder, onSelect: p.go }))) }, '…'), step(path.at(-1))]
    : path.map(step)
  return steps.flatMap((n) => [n, el('span', { class: 'crumb-sep', 'aria-hidden': 'true' }, '/')])
}
