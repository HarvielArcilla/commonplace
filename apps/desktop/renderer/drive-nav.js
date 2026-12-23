// The Drive's sidebar: where you are, and the places you go.
//
//   Views          My Drive, Recent, Starred, Shared with me (and Owned by
//                  me, if you turn it on), My work, Requests (once there
//                  are any) and Summary
//   Pinned         folders and files you pin, in the order you drag them to
//   Projects       the ones that are going
//   Tags           each tag in use (tags-view.js)
//   Shared folders the shared folders you're in, a dot when someone's there
//   Team drives    the drives your groups' servers keep
//   Apps           one per kind of file, in its colour: shows only that kind
//   On this computer  folders you add from this computer, shown as they are
//                  (local-view.js); this computer's own, not the layout's
//   Trash          at the bottom, with Activity
//
// What's shown, what's pinned and the width are the layout, kept in the
// Drive's index (drive.layout()), so they follow you between your
// computers. Folding it to icons is kept per computer, as a window thing.

import { $, el, svg, plural, openMenu, dialog } from './ui.js'
import { icons, kindIcon } from './icons.js'
import { state, cp, savePrefs } from './state.js'
import { openOrg } from './orgs-view.js'
import { allTags, tagMenu } from './tags-view.js'
import { localRoots, goLocal, addLocalFolder } from './local-view.js'

// (Everything shown to start with; v says which defaults a saved layout
// was made under, so a new default reaches layouts saved before it.)
const DEFAULT = { v: 2, hidden: [], pinned: [], width: 232 }
const FOLD_KEY = 'commonplace.nav.folded'
const SECTIONS = [['views', 'Views'], ['mine', 'Owned by me'], ['pinned', 'Pinned'], ['projects', 'Projects'], ['shared', 'Shared folders'], ['orgs', 'Organizations'], ['teams', 'Team drives'], ['tags', 'Tags'], ['local', 'On this computer'], ['apps', 'Apps']]

let layout = { ...DEFAULT }
let hooks = { render: () => {}, goTo: () => {}, folderStats: () => ({}) }

export function initNav (h) {
  hooks = h
  try { document.body.classList.toggle('nav-folded', localStorage.getItem(FOLD_KEY) === '1') } catch {}
  $('#nav-fold').addEventListener('click', () => {
    const folded = !document.body.classList.contains('nav-folded')
    document.body.classList.toggle('nav-folded', folded)
    try { localStorage.setItem(FOLD_KEY, folded ? '1' : '0') } catch {}
    $('#nav-fold').setAttribute('aria-label', folded ? 'Unfold the sidebar' : 'Fold the sidebar')
  })
  wireResize()
  loadLayout()
}

// The layout from the Drive (it may have changed on another computer).
export async function loadLayout () {
  try {
    const saved = await cp.getLayout()
    layout = { ...DEFAULT, ...(saved || {}) }
    if (saved && saved.v !== DEFAULT.v) layout = { ...layout, v: DEFAULT.v, hidden: [] }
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

const shown = (key) => !layout.hidden.includes(key)

// Where the Drive is now, to mark it in the list.
function here () {
  if (state.local) return `local:${state.local.rootId}`
  if (state.prefs.type !== 'all') return `app:${state.prefs.type}`
  if (state.prefs.filter !== 'all') return `view:${state.prefs.filter}`
  return state.folderId ? `folder:${state.folderId}` : 'view:all'
}

export function renderNav () {
  const list = $('#drive-nav-list')
  if (!list) return
  const at = here()
  const item = ({ key, label, icon, onclick, extra = null, cls = '', drop = null }) => {
    const b = el('button', {
      type: 'button',
      class: `nav-item ${cls}`.trim(),
      'aria-current': key === at ? 'page' : null,
      title: label,
      onclick
    }, icon, el('span', { class: 'nav-label' }, label), extra)
    if (drop) drop(b)
    return b
  }
  const view = (filter, label, icon) => item({ key: `view:${filter}`, label, icon: svg(icon), onclick: () => goView(filter) })
  const sections = []

  if (shown('views')) {
    sections.push(section(null, null,
      view('all', 'My Drive', icons.folder),
      view('recent', 'Recent', icons.clock),
      view('starred', 'Starred', icons.star),
      view('shared', 'Shared with me', icons.sharedFolder),
      shown('mine') ? view('mine', 'Owned by me', icons.person) : null,
      view('work', 'My work', icons.work),
      state.files.some((f) => f.kind === 'requests' && !f.trashedAt) ? view('requests', 'Requests', icons.inbox) : null,
      view('summary', 'Summary', icons.chart),
      // Mail: your mailboxes, or (with none yet) the way to connect one.
      item({ key: 'app:mail', label: 'Mail', icon: svg(icons.mail), onclick: () => goApp('mail') }),
      item({ key: 'app:contacts', label: 'Contacts', icon: svg(icons.contacts), onclick: () => goApp('contacts') })))
  }

  if (shown('pinned')) {
    const pins = layout.pinned.map((p) => pinItem(p, item)).filter(Boolean)
    sections.push(section('pinned', 'Pinned', ...(pins.length ? pins : [el('p', { class: 'nav-hint' }, 'Pin a folder or file from its menu to keep it here.')])))
  }

  const projects = state.files.filter((f) => f.project && f.project.status !== 'done' && !f.trashedAt && !f.projects?.some((p) => !p.linked)).sort((a, b) => byTitle(a, b))
  if (shown('projects') && projects.length) {
    sections.push(section('projects', 'Projects', ...projects.map((f) => { const icon = svg(icons.project); icon.classList.add('kind-project'); return item({ key: `file:${f.docId}`, label: f.title || 'Untitled project', icon, onclick: () => hooks.openDocument(f.docId) }) })))
  }

  const shared = state.folders.filter((f) => f.shared && !f.teamDrive && !f.org && !f.project && !state.folders.find((p) => p.id === f.parentId)?.shared).sort(byName)
  if (shown('shared') && shared.length) {
    sections.push(section('shared', 'Shared folders', ...shared.map((f) => folderItem(f, item))))
  }

  if (shown('orgs')) {
    for (const o of state.orgs.filter((x) => !x.waiting)) {
      sections.push(section('orgs', o.name,
        ...state.folders.filter((f) => f.org?.id === o.id && !f.project && !state.folders.find((p) => p.id === f.parentId)?.shared).sort(byName).map((f) => folderItem(f, item)),
        item({ key: `org:${o.id}`, label: 'People and groups', icon: svg(icons.person), onclick: () => openOrg(o.id), extra: o.requests.length ? el('span', { class: 'nav-extra', title: 'Asking to join' }, String(o.requests.length)) : null })))
    }
  }

  const teams = state.folders.filter((f) => f.teamDrive).sort(byName)
  if (shown('teams') && teams.length) {
    sections.push(section('teams', 'Team drives', ...teams.map((f) => item({
      key: `folder:${f.id}`, label: f.name, icon: svg(icons.server), onclick: () => goFolder(f.id),
      extra: f.teamDrive.online ? null : el('span', { class: 'nav-extra', title: `${f.teamDrive.hostName} is offline` }, 'offline')
    }))))
  }

  const tags = shown('tags') ? allTags() : []
  if (tags.length) {
    sections.push(section('tags', 'Tags', ...tags.map((t) => {
      const b = view(`tag:${t.name.toLowerCase()}`, t.name, icons.tag)
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); tagMenu(b, t.name, (to) => { if (state.prefs.filter === `tag:${t.name.toLowerCase()}`) goView(to ? `tag:${to.toLowerCase()}` : 'all') }) })
      return b
    })))
  }

  if (shown('local')) {
    sections.push(section('local', 'On this computer',
      ...localRoots().filter((r) => !r.visiting).map((r) => item({
        key: `local:${r.id}`,
        label: r.name,
        icon: svg(icons.computer || icons.folder),
        onclick: () => goLocal(r.id, ''),
        extra: r.missing ? el('span', { class: 'nav-extra', title: `Not at ${r.path} any more` }, 'missing') : null
      })),
      el('button', { type: 'button', class: 'nav-item nav-add', title: 'Add a folder from this computer', onclick: addLocalFolder }, el('span', { class: 'nav-plus', 'aria-hidden': 'true' }, '+'), el('span', { class: 'nav-label' }, 'Add a folder'))))
  }

  if (shown('apps')) {
    sections.push(section('apps', 'Apps', ...state.apps.map((a) => {
      const icon = svg(kindIcon(a.kind))
      icon.classList.add(`kind-${a.kind}`)
      return item({ key: `app:${a.kind}`, label: a.name, icon, onclick: () => goApp(a.kind) })
    })))
  }

  sections.push(el('div', { class: 'nav-spacer' }))
  sections.push(section(null,
    item({ key: 'view:trash', label: 'Trash', icon: svg(icons.trash), onclick: () => goView('trash') }),
    el('button', { type: 'button', class: 'nav-item nav-customize', onclick: customize }, svg(icons.settings), el('span', { class: 'nav-label' }, 'Customize sidebar'))))

  list.replaceChildren(...sections)
}

function section (key, title, ...items) {
  return el('div', { class: 'nav-section', 'data-section': key || null },
    title ? el('p', { class: 'nav-heading' }, title) : null,
    ...items.filter(Boolean))
}

const byTitle = (a, b) => (a.title || '').localeCompare(b.title || '', undefined, { sensitivity: 'base', numeric: true })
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
    extra: live ? el('span', { class: 'status-mark status-live', title: `${plural(live, 'file')} open now` }) : null
  })
}

// A pinned folder or file, draggable to reorder. One that's gone (deleted,
// or not on this computer) is left out, and kept in case it comes back.
function pinItem (p, item) {
  let b
  if (p.type === 'folder') {
    const f = state.folders.find((x) => x.id === p.id)
    if (!f) return null
    b = folderItem(f, item)
  } else {
    const f = state.files.find((x) => x.docId === p.id && !x.trashedAt)
    if (!f) return null
    const icon = svg(kindIcon(f.kind, f.thumb?.kind))
    icon.classList.add(`kind-${f.kind}`)
    b = item({ key: `file:${f.docId}`, label: f.title || 'Untitled', icon, onclick: () => hooks.openDocument(f.docId) })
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
    openMenu(b, [{ label: 'Remove from the sidebar', onSelect: () => togglePin(p.type, p.id) }], { label: 'Pinned' })
  })
  return b
}

// ---- going places -------------------------------------------------------------

function goView (filter) {
  state.local = null
  state.prefs.filter = filter
  state.prefs.type = 'all'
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

// ---- customizing -------------------------------------------------------------------

async function customize () {
  const boxes = SECTIONS.map(([key, label]) => el('label', { class: 'check-row' },
    el('input', { type: 'checkbox', name: key, checked: shown(key) ? '' : null }), el('span', {}, label)))
  const res = await dialog({
    title: 'Customize the sidebar',
    body: el('p', {}, 'Choose what it shows. Pin folders and files from their ⋯ menu, and drag pinned ones to reorder them. This follows you to your other computers.'),
    fields: boxes,
    confirm: 'Done'
  })
  if (!res) return
  layout.hidden = SECTIONS.map(([key]) => key).filter((key) => !res.data[key])
  save()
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
