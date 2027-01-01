// The Drive's sidebar: a few places you go every day, and whatever you pin.
//
//   Go to…           the box that finds anything (go.js)
//   My Drive, My work, Messages, and Requests and Mail once you have any
//   Pinned           folders, files, apps and views you keep here, in the
//                    order you drag them to
//   Shared           organizations and shared folders, a dot
//                    when someone's there
//   On this computer folders you add from this computer (local-view.js)
//   Everything else  a panel with the rest: every app, tag and view (more.js)
//
// What's pinned, which headings are folded and the width are the layout,
// kept in the Drive's index (drive.layout()), so they follow you between
// your computers. Folding the bar to icons is kept per computer.

import { $t } from '@commonplace/words'
import { $, el, svg, openMenu, promptText, toast } from './ui.js'
import { icons, kindIcon } from './icons.js'
import { state, cp, savePrefs } from './state.js'
import { openOrg } from './orgs-view.js'
import { localRoots, goLocal, addLocalFolder } from './local-view.js'
import { VIEWS, manyOf, openMore } from './more.js'
import { openGo, KEY } from './go.js'
import { unreadMessages } from './messages-view.js'
import { openFiles, openSet } from './tabs.js'

const DEFAULT = { pinned: [], folded: [], width: 232 }
const FOLD_KEY = 'commonplace.nav.folded'
const FEW_SHARED = 8

let layout = { ...DEFAULT }
let hooks = { render: () => {}, goTo: () => {}, folderStats: () => ({}) }

export function initNav (h) {
  hooks = h
  try { document.body.classList.toggle('nav-folded', localStorage.getItem(FOLD_KEY) === '1') } catch {}
  $('#nav-fold').addEventListener('click', () => {
    const folded = !document.body.classList.contains('nav-folded')
    document.body.classList.toggle('nav-folded', folded)
    try { localStorage.setItem(FOLD_KEY, folded ? '1' : '0') } catch {}
    $('#nav-fold').setAttribute('aria-label', folded ? $t('Expand sidebar') : $t('Collapse sidebar'))
  })
  wireResize()
  loadLayout()
}

// The layout from the Drive (it may have changed on another computer).
export async function loadLayout () {
  try {
    const saved = await cp.getLayout()
    layout = { ...DEFAULT, ...(saved || {}) }
  } catch { layout = { ...DEFAULT } }
  applyWidth()
  renderNav()
}

function save () {
  cp.setLayout(layout).catch(() => {})
  renderNav()
}

function applyWidth () {
  $('#drive-view').style.setProperty('--nav-w', `${Math.min(360, Math.max(180, layout.width || DEFAULT.width))}px`)
}

// ---- pins ------------------------------------------------------------------------------

export const isPinned = (type, id) => layout.pinned.some((p) => p.type === type && p.id === id)

export function togglePin (type, id) {
  layout.pinned = isPinned(type, id) ? layout.pinned.filter((p) => !(p.type === type && p.id === id)) : [...layout.pinned, { type, id }]
  save()
}

// ---- drawing ------------------------------------------------------------------------

// Where the Drive is now, to mark it in the list.
export function here () {
  if (state.local) return `local:${state.local.rootId}`
  const { filter, type } = state.prefs
  if (type !== 'all' && filter !== 'all') return `view:${filter} ${type}`
  if (type !== 'all') return `app:${type}`
  if (filter !== 'all') return `view:${filter}`
  return state.folderId ? `folder:${state.folderId}` : 'view:all'
}

const colored = (icon, kind) => { icon.classList.add(`kind-${kind}`); return icon }

export function renderNav () {
  const list = $('#drive-nav-list')
  if (!list) return
  const at = here()
  const item = ({ key, label, icon, onclick, extra = null }) => el('button', {
    type: 'button',
    class: 'nav-item',
    'aria-current': key === at ? 'page' : null,
    title: label,
    onclick
  }, icon, el('span', { class: 'nav-label' }, label), extra)
  const place = (id, extra = null) => item({ key: `view:${id}`, label: VIEWS[id].name, icon: svg(VIEWS[id].icon), onclick: () => goView(id), extra })
  const unread = unreadMessages()

  const sections = [section(null, null,
    el('button', { type: 'button', class: 'nav-find', title: $t('Search and commands ({KEY})', { KEY }), onclick: () => openGo() }, svg(icons.search), el('span', { class: 'nav-label' }, $t('Search…')), el('kbd', {}, KEY)),
    place('all'),
    place('work'),
    place('messages', unread ? el('span', { class: 'nav-extra nav-count' }, String(unread)) : null),
    state.files.some((f) => f.kind === 'requests' && !f.trashedAt) ? place('requests') : null,
    state.files.some((f) => f.kind === 'mail' && !f.trashedAt) ? item({ key: 'app:mail', label: $t('Mail'), icon: svg(icons.mail), onclick: () => goApp('mail') }) : null)]

  const pins = layout.pinned.map((p) => pinItem(p, item)).filter(Boolean)
  if (pins.length) sections.push(section('pinned', $t('Pinned'), ...pins))

  const top = (f) => !state.folders.find((p) => p.id === f.parentId)?.shared
  const shared = [
    ...state.orgs.filter((x) => !x.waiting).flatMap((o) => [
      item({ key: `org:${o.id}`, label: o.name, icon: svg(icons.org), onclick: () => openOrg(o.id), extra: o.requests.length ? el('span', { class: 'nav-extra', title: $t('Requests to join') }, String(o.requests.length)) : null }),
      ...state.folders.filter((f) => f.org?.id === o.id && !f.project && top(f)).sort(byName).map((f) => { const b = folderItem(f, item); b.classList.add('nav-in'); return b })
    ]),
    ...state.folders.filter((f) => f.shared && !f.org && !f.project && top(f)).sort(byName).map((f) => folderItem(f, item))
  ]
  if (shared.length) {
    const some = allShared || shared.length <= FEW_SHARED + 1 ? shared : shared.slice(0, FEW_SHARED)
    sections.push(section('shared', $t('Shared'), ...some,
      some.length < shared.length ? el('button', { type: 'button', class: 'nav-item nav-add', onclick: () => { allShared = true; renderNav() } }, el('span', { class: 'nav-label' }, $t('{sharedCount} more', { sharedCount: shared.length - some.length }))) : null))
  }

  sections.push(section('local', $t('On this computer'),
    ...localRoots().filter((r) => !r.visiting && !r.far).map((r) => item({
      key: `local:${r.id}`,
      label: r.name,
      icon: svg(icons.computer),
      onclick: () => goLocal(r.id, ''),
      extra: r.missing ? el('span', { class: 'nav-extra', title: $t('No longer at {path}', { path: r.path }) }, $t('missing')) : null
    })),
    el('button', { type: 'button', class: 'nav-item nav-add', title: $t('Add a folder from this computer'), onclick: addLocalFolder }, el('span', { class: 'nav-plus', 'aria-hidden': 'true' }, '+'), el('span', { class: 'nav-label' }, $t('Add a folder')))))

  // My home server's own folders, the ones chosen there.
  const far = localRoots().filter((r) => r.far)
  for (const device of new Set(far.map((r) => r.far.device))) {
    const its = far.filter((r) => r.far.device === device)
    const { computer, online } = its[0].far
    sections.push(section(`far:${device}`, $t('On {name}', { name: computer }), ...its.map((r) => item({
      key: `local:${r.id}`,
      label: r.name,
      icon: svg(icons.folder),
      onclick: () => goLocal(r.id, ''),
      extra: online ? null : el('span', { class: 'nav-extra', title: $t('{name} can’t be reached right now.', { name: computer }) }, $t('offline'))
    }))))
  }

  sections.push(el('div', { class: 'nav-spacer' }),
    section(null, null, el('button', { type: 'button', class: 'nav-item nav-more', 'aria-haspopup': 'dialog', title: $t('All apps, views and tags, and the trash'), onclick: (e) => openMore(e.currentTarget) }, svg(icons.grid), el('span', { class: 'nav-label' }, $t('More')))))
  list.replaceChildren(...sections)
}
let allShared = false

// A heading folds what's under it away.
function section (key, title, ...items) {
  const folded = Boolean(key) && layout.folded.includes(key)
  return el('div', { class: 'nav-section' },
    title ? el('button', { type: 'button', class: 'nav-heading', 'aria-expanded': String(!folded), onclick: () => { layout.folded = folded ? layout.folded.filter((k) => k !== key) : [...layout.folded, key]; save() } }, title) : null,
    ...(folded ? [] : items.filter(Boolean)))
}

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })

// (A folder that's a project looks like one, and opens on its home.)
export function folderIcon (f) {
  const icon = svg(f?.project ? icons.project : f?.shared ? icons.sharedFolder : icons.folder)
  if (f?.project) icon.classList.add('kind-project')
  return icon
}

function folderItem (f, item) {
  const live = hooks.folderStats(f.id)?.live
  return item({
    key: `folder:${f.id}`,
    label: f.name,
    icon: folderIcon(f),
    onclick: () => (f.project ? hooks.openDocument(f.project) : goFolder(f.id)),
    extra: live ? el('span', { class: 'status-mark status-live', title: $t('{n, plural, one {# file} other {# files}} open', { n: live }) }) : null
  })
}

// A pinned folder or file, draggable to reorder. One that's gone (deleted,
// or not on this computer) is left out, and kept in case it comes back.
function pinItem (p, item) {
  let b
  if (p.type === 'app') {
    const a = state.apps.find((x) => x.kind === p.id)
    if (!a) return null
    b = item({ key: `app:${a.kind}`, label: manyOf(a), icon: colored(svg(kindIcon(a.kind)), a.kind), onclick: () => goApp(a.kind) })
  } else if (p.type === 'tabs') {
    b = item({ key: `tabs:${p.id}`, label: p.name, icon: svg(icons.tabs), onclick: () => openKept(p), extra: el('span', { class: 'nav-extra' }, String(p.files.length)) })
  } else if (p.type === 'view') {
    const [filter, type = 'all'] = p.id.split(' ')
    b = item({ key: `view:${p.id}`, label: p.name || viewName(filter, type), icon: svg(VIEWS[filter]?.icon || icons.tag), onclick: () => goView(filter, type) })
  } else if (p.type === 'folder') {
    const f = state.folders.find((x) => x.id === p.id)
    if (!f) return null
    b = folderItem(f, item)
  } else {
    const f = state.files.find((x) => x.docId === p.id && !x.trashedAt)
    if (!f) return null
    b = item({ key: `file:${f.docId}`, label: f.title || $t('Untitled'), icon: colored(svg(kindIcon(f.kind, f.thumb?.kind)), f.kind), onclick: () => hooks.openDocument(f.docId) })
  }
  b.draggable = true
  b.addEventListener('dragstart', (e) => { e.dataTransfer.setData('application/x-commonplace-pin', JSON.stringify(p)); e.dataTransfer.effectAllowed = 'move' })
  b.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('application/x-commonplace-pin')) { e.preventDefault(); b.classList.add('nav-drop') } })
  b.addEventListener('dragleave', () => b.classList.remove('nav-drop'))
  b.addEventListener('drop', (e) => {
    b.classList.remove('nav-drop')
    let moved
    try { moved = JSON.parse(e.dataTransfer.getData('application/x-commonplace-pin')) } catch { return }
    e.preventDefault()
    const rest = layout.pinned.filter((x) => !(x.type === moved.type && x.id === moved.id))
    const at = rest.findIndex((x) => x.type === p.type && x.id === p.id)
    rest.splice(at < 0 ? rest.length : at, 0, moved)
    layout.pinned = rest
    save()
  })
  b.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    openMenu(b, [
      p.type === 'view' || p.type === 'tabs' ? { label: $t('Rename…'), onSelect: () => renamePin(p) } : null,
      p.type === 'tabs' && openFiles().length ? { label: $t('Replace with the tabs open now'), onSelect: () => { layout.pinned = layout.pinned.map((x) => (x.id === p.id ? { ...x, files: openFiles().slice(0, MOST_TABS) } : x)); save() } } : null,
      { label: $t('Remove from the sidebar'), onSelect: () => togglePin(p.type, p.id) }], { label: $t('Pinned') })
  })
  return b
}

// ---- views kept in the sidebar ----------------------------------------------------
// A filter with a kind of file ("Starred" and "Presentations"), or a tag.

export function viewName (filter, type = 'all') {
  const app = type !== 'all' && state.apps.find((a) => a.kind === type)
  return [
    filter === 'all' ? null : VIEWS[filter]?.name || (filter.startsWith('tag:') ? `#${filter.slice(4)}` : ''),
    app ? manyOf(app) : null
  ].filter(Boolean).join(', ')
}

async function renamePin (p) {
  const name = await promptText({ title: p.type === 'tabs' ? $t('Rename group') : $t('Rename view'), label: $t('Name'), value: p.name || viewName(...p.id.split(' ')), confirm: $t('Rename') })
  if (!name) return
  layout.pinned = layout.pinned.map((x) => (x.type === p.type && x.id === p.id ? { ...x, name } : x))
  save()
}

// ---- sets of tabs (tabs.js) -------------------------------------------------------

const MOST_TABS = 30
export const tabSets = () => layout.pinned.filter((p) => p.type === 'tabs')

export async function keepTabs () {
  const files = openFiles().slice(0, MOST_TABS)
  const name = await promptText({ title: $t('Save these {filesCount} tabs', { filesCount: files.length }), label: $t('Name'), placeholder: $t('Launch week'), confirm: $t('Save'), body: $t('Saves these tabs as a group in your sidebar, so you can reopen them together.') })
  if (!name) return
  layout.pinned = [...layout.pinned, { type: 'tabs', id: Math.random().toString(36).slice(2, 10), name, files }]
  save()
  toast($t('“{name}” added to your sidebar', { name }))
}

export function openKept (p) {
  const back = openSet(p.files)
  if (!back) { toast($t('None of these files are in your Drive anymore.')); return }
  toast($t('Opened “{name}”', { name: p.name }), { label: $t('Reopen previous tabs'), run: back })
}

// ---- going places -------------------------------------------------------------

export function goView (filter, type = 'all') {
  state.local = null
  state.prefs.filter = filter
  state.prefs.type = type
  savePrefs()
  hooks.goTo(null)
}

export function goFolder (id) {
  state.local = null
  state.prefs.filter = 'all'
  state.prefs.type = 'all'
  savePrefs()
  hooks.goTo(id)
}

export function goApp (kind) {
  state.local = null
  state.prefs.filter = 'all'
  state.prefs.type = kind
  savePrefs()
  hooks.goTo(null)
}

// ---- width ---------------------------------------------------------------------------

function wireResize () {
  const handle = $('#nav-resize')
  let start = null
  handle.addEventListener('pointerdown', (e) => {
    start = { x: e.clientX, w: layout.width || DEFAULT.width }
    handle.setPointerCapture(e.pointerId)
  })
  handle.addEventListener('pointermove', (e) => {
    if (!start) return
    layout.width = Math.round(Math.min(360, Math.max(180, start.w + e.clientX - start.x)))
    applyWidth()
  })
  handle.addEventListener('pointerup', () => { if (start) { start = null; cp.setLayout(layout).catch(() => {}) } })
  handle.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowLeft' ? -16 : e.key === 'ArrowRight' ? 16 : 0
    if (!d) return
    layout.width = Math.min(360, Math.max(180, (layout.width || DEFAULT.width) + d))
    applyWidth()
    cp.setLayout(layout).catch(() => {})
  })
}
