// On this computer: folders you add (your Desktop, Documents, a project),
// shown as they are, in the Drive's place. Nothing is copied. Markdown,
// CSV, Excel and text files open to edit in commonDocs, commonSheets and
// commonCode, saved back where they are; pictures, PDFs, video, books, mail
// and web pages open in a tab as they are (local-file.js).

import { $t, locale } from '@commonplace/words'
import { keepPlace } from './look.js'
import { gitBar, drawChanges, drawHistory, startEntry, historyEntry } from './git-view.js'
import { $, el, svg, ago, toast, hideToast, openMenu, dialog, promptText, confirmAction, cleanError } from './ui.js'
import { icons, kindIcon } from './icons.js'
import { state, cp, formatBytes } from './state.js'
import { shell, howClicked } from './shell.js'

let hooks = { openDocument: async () => {}, render: () => {}, localOf: () => null, seen: () => false, show: () => {} }
let roots = []
let refresh = 0

export function initLocal (h) {
  hooks = h
  cp.onLocalRoots?.((list) => { roots = list; hooks.render() })
  // "Open with commonplace": in its folder, so going back shows what's beside it.
  cp.onLocalOpened(({ rootId, rel }) => { goLocal(rootId, parentOf(rel)); openLocal(rootId, rel) })
  cp.onLocalProblem?.((_docId, msg) => toast($t('Couldn’t save: {msg}', { msg }), null, { timeout: 8000 }))
  // Changed by another app (an AI, an editor) while open: it's in already;
  // what it said before is kept, to put back.
  cp.onLocalChanged?.((docId, was) => {
    const at = hooks.localOf(docId)
    if (!at || !was) return
    toast($t('Changed outside commonplace.'), { label: $t('Restore previous content'), run: () => run(() => cp.localRestore(at.rootId, at.rel, was)) }, { timeout: 10000 })
  })
  cp.onLocalGone?.((docId) => { if (hooks.localOf(docId)) toast($t('This file was moved or deleted outside commonplace. Your recent changes are kept here only until you close it.'), null, { timeout: 10000 }) })
  cp.onFarProgress?.((p) => { if (p) toast($t('Opening {name}: {percent}%', { name: p.name, percent: Math.round(p.part * 100) }), null, { timeout: 60000 }); else hideToast() })
  loadRoots()
  // A folder you're looking at can change on disk at any time.
  setInterval(() => { if (state.local && !farRoot(state.local.rootId) && !document.hidden && hooks.seen()) drawLocal({ quiet: true }) }, 3000)
}

export async function loadRoots () {
  try { roots = await cp.localRoots() } catch { roots = [] }
  hooks.render()
}

export const localRoots = () => (shell ? shell.localRoots() : roots)

export function goLocal (rootId, rel = '', more = {}) {
  state.local = rootId ? { rootId, rel, ...more } : null
  hooks.render()
}

// ---- adding folders ---------------------------------------------------------------

export async function addLocalFolder () {
  const suggest = await cp.localSuggest().catch(() => [])
  if (!suggest.length) return pick(null)
  const res = await dialog({
    title: $t('Add a folder from this computer'),
    body: el('div', {},
      el('p', {}, $t('Shows the files in this folder on your computer. Nothing is copied, and changes are saved in the folder itself. Only this computer can see it until you share it.')),
      el('div', { class: 'local-suggest' }, ...suggest.map((s) => el('button', { type: 'button', class: 'btn', onclick: () => pick(s.path, s.name) }, svg(icons.folder), s.name)))),
    confirm: $t('Choose another folder…')
  })
  if (res?.action === 'confirm') pick(null)
}

async function pick (path, name) {
  try {
    const root = await cp.localAdd(path, name)
    if (root) { document.querySelector('dialog[open]')?.close(); goLocal(root.id, '') }
  } catch (err) { toast(cleanError(err)) }
}

// ---- the folder -------------------------------------------------------------------

const rootOf = (id) => roots.find((r) => r.id === id)
// (In a folder of my home server: that computer's name. Files there are opened and copied, not changed.)
export const farRoot = (id) => localRoots().find((r) => r.id === id)?.far || null
const parentOf = (rel) => rel.split('/').slice(0, -1).join('/')
const nameOf = (rel) => rel.split('/').pop()

const WORD = new Set(['docx', 'docm', 'dotx', 'dotm', 'odt', 'ott'])
const SLIDES = new Set(['pptx', 'pptm', 'potx', 'ppsx', 'ppsm', 'odp', 'otp'])
const LISTS = { ics: 'calendar', ical: 'calendar', ifb: 'calendar', vcf: 'contacts', vcard: 'contacts', excalidraw: 'whiteboard', drawio: 'whiteboard', dio: 'whiteboard', ipynb: 'notebook', rmd: 'notebook', qmd: 'notebook' }
const SHEETS = new Set(['csv', 'tsv', 'xlsx', 'xlsm', 'xltx', 'xltm', 'ods', 'ots'])
// What icon a file gets: the app it opens in.
function markFor (e) {
  if (e.dir) return svg(icons.folder)
  const kind = e.ext === 'md' || e.ext === 'markdown' ? 'markdown' : SHEETS.has(e.ext) ? 'sheet' : WORD.has(e.ext) ? 'paged' : SLIDES.has(e.ext) ? 'slides' : LISTS[e.ext] ? LISTS[e.ext] : e.kind === 'text' ? 'code' : e.kind === 'mail' ? 'mail' : 'file'
  const s = svg(kindIcon(kind))
  s.classList.add(`kind-${kind}`)
  return s
}

export function renderLocalCrumbs () {
  const nav = $('#crumbs')
  const { rootId, rel } = state.local
  const root = rootOf(rootId)
  const parts = rel ? rel.split('/') : []
  const crumbs = [{ name: root?.name || $t('Folder'), rel: '' }, ...parts.map((p, i) => ({ name: p, rel: parts.slice(0, i + 1).join('/') }))]
  nav.replaceChildren()
  crumbs.forEach((c, i) => {
    const last = i === crumbs.length - 1
    if (i) nav.append(el('span', { class: 'crumb-sep', 'aria-hidden': 'true' }, '/'))
    if (last) {
      nav.append(el('h1', { class: 'crumb current' }, c.name))
      nav.append(el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Options for {name}', { name: c.name }), onclick: (e) => folderMenu(e.currentTarget, c.rel) }, svg(icons.more)))
      nav.append(el('span', { class: 'crumb-local', title: root?.far ? '' : root?.path || '' }, root?.far ? $t('On {name}', { name: root.far.computer }) : $t('On this computer')))
    } else {
      nav.append(el('button', { type: 'button', class: 'crumb', onclick: () => goLocal(rootId, c.rel) }, c.name))
    }
  })
}

export async function drawLocal ({ quiet = false } = {}) {
  const list = $('#file-list')
  const { rootId, rel } = state.local
  const root = rootOf(rootId)
  if (!root) { goLocal(null); return }
  $('#drive-view').classList.toggle('in-local-file', Boolean(state.local.room)) // (nothing to sort or find)
  if (root.far) $('#folder-rooms').hidden = true; else gitBar($('#folder-rooms'), () => drawLocal())
  if (state.local.room === 'changes') return drawChanges(list, () => drawLocal(), (path) => openLocal(rootId, path, { asCode: true }))
  if (state.local.room === 'history') return drawHistory(list)
  const my = ++refresh
  let res
  try { res = await cp.localList(rootId, rel) } catch (err) {
    if (my !== refresh) return
    list.className = 'ledger ledger-list'
    if (root.far) {
      list.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, $t('This folder can’t be opened right now')), el('p', {}, cleanError(err)), el('button', { type: 'button', class: 'btn', onclick: () => drawLocal() }, $t('Try again'))))
      return
    }
    list.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, root.missing ? $t('Folder not found') : $t('This folder can’t be read')),
      el('p', {}, root.missing ? $t('Its last location was {path}. If you moved it, remove it from the sidebar and add it again.', { path: root.path }) : cleanError(err)),
      el('button', { type: 'button', class: 'btn', onclick: () => removeRoot(root) }, $t('Remove from the sidebar'))))
    return
  }
  if (my !== refresh || state.local?.rootId !== rootId || state.local?.rel !== rel || state.local?.room) return
  const sig = JSON.stringify([res.entries, state.query])
  if (quiet && sig === list.dataset.localSig) return
  list.dataset.localSig = sig
  const q = state.query.trim().toLowerCase()
  const entries = res.entries.filter((e) => !q || e.name.toLowerCase().includes(q))
  list.className = 'ledger ledger-list ledger-local' // (a list: what a folder on disk is)
  if (!entries.length) {
    list.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, q ? $t('No matches') : $t('This folder is empty')), el('p', {}, q ? $t('Try different words.') : root.far ? '' : $t('New files and folders you create here are saved in this folder.'))))
    return
  }
  const open = (e) => (e.dir ? goLocal(rootId, e.rel) : openLocal(rootId, e.rel))
  const rows = entries.map((e) => {
    const row = el('div', {
      class: `row${e.dir ? ' row-folder' : ''}`,
      role: 'button',
      tabindex: '0',
      title: e.dir ? e.name : `${e.name}\n${formatBytes(e.size)}`,
      onclick: (ev) => { if (!ev.target.closest('.row-menu')) open(e) },
      onkeydown: (ev) => { if (ev.key === 'Enter' && ev.target === row) { ev.preventDefault(); open(e) } }
    },
    el('div', { class: 'row-main' }, el('p', { class: 'row-title' }, markFor(e), el('span', {}, e.name))),
    el('div', { class: 'row-status' }),
    el('div', { class: 'row-owner' }, e.dir ? '' : formatBytes(e.size)),
    el('div', { class: 'row-time' }, ago(e.mtime)),
    el('div', { class: 'row-menu' }, el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Options for {name}', { name: e.name }), onclick: (ev) => itemMenu(ev.currentTarget, rootId, e) }, svg(icons.more))))
    row.item = { key: `${rootId}/${e.rel}`, title: e.name, source: e.dir || root.far ? null : { rootId, rel: e.rel }, open: () => open(e), remove: root.far ? null : () => trash(rootId, e) }
    return row
  })
  const back = keepPlace()
  list.replaceChildren(
    el('div', { class: 'ledger-head', 'aria-hidden': 'true' }, el('span', {}, $t('Name')), el('span'), el('span', {}, $t('Size')), el('span', {}, $t('Changed')), el('span')),
    ...rows,
    ...(res.truncated ? [el('p', { class: 'file-note' }, $t('This folder contains more than 5,000 items. The first 5,000 are shown.'))] : []))
  back()
}

// ---- menus ------------------------------------------------------------------------

function folderMenu (anchor, rel) {
  const { rootId } = state.local
  const root = rootOf(rootId)
  if (root.far) { openMenu(anchor, [{ label: $t('Refresh'), onSelect: () => drawLocal() }], { label: $t('Folder') }); return }
  openMenu(anchor, [
    { label: $t('New folder…'), icon: icons.folder, onSelect: () => newFolder(rootId, rel) },
    { label: $t('New document (.md)…'), icon: kindIcon('markdown'), onSelect: () => newFile(rootId, rel, 'Untitled.md') },
    { label: $t('New text file…'), icon: kindIcon('code'), onSelect: () => newFile(rootId, rel, 'untitled.txt') },
    { sep: true },
    startEntry(state.local, () => drawLocal()),
    { label: $t('Show in folder'), onSelect: () => cp.localReveal(rootId, rel) },
    rel ? null : { label: $t('Share this folder…'), icon: icons.sharedFolder, hint: $t('Its files stay here and sync with the people you invite'), onSelect: () => shareRoot(root) },
    rel ? null : root.visiting ? { label: $t('Add to sidebar'), onSelect: () => pick(root.path) } : { label: $t('Remove from the sidebar'), onSelect: () => removeRoot(root) }
  ].filter(Boolean), { label: $t('Folder') })
}

export function localNewMenu (anchor) { folderMenu(anchor, state.local.rel) }

function itemMenu (anchor, rootId, e) {
  if (farRoot(rootId)) {
    openMenu(anchor, [
      { label: $t('Open'), onSelect: () => (e.dir ? goLocal(rootId, e.rel) : openLocal(rootId, e.rel)) },
      ...(e.dir ? [] : farMenu(rootId, e.rel))
    ], { label: e.name })
    return
  }
  openMenu(anchor, [
    { label: $t('Open'), onSelect: () => (e.dir ? goLocal(rootId, e.rel) : openLocal(rootId, e.rel)) },
    e.dir || e.risky ? null : { label: $t('Open in another app'), onSelect: () => run(() => cp.localOpenElsewhere(rootId, e.rel)) },
    { label: $t('Show in folder'), onSelect: () => cp.localReveal(rootId, e.rel) },
    { label: $t('Copy path'), hint: $t('For use with an AI tool or a terminal'), onSelect: () => copyPath(cp.localPath(rootId, e.rel)) },
    e.dir ? null : { label: $t('Make a copy in My Drive'), hint: $t('To share it and edit it together'), onSelect: () => toDrive(rootId, e.rel) },
    { sep: true },
    e.dir ? null : historyEntry(state.local, e.rel, () => drawLocal()),
    { label: $t('Rename…'), onSelect: () => rename(rootId, e) },
    e.dir ? null : { label: $t('Earlier versions…'), hint: $t('Saved before each change made in commonplace'), onSelect: () => historyDialog(rootId, e.rel) },
    { label: $t('Move to the Trash'), danger: true, onSelect: () => trash(rootId, e) }
  ].filter(Boolean), { label: e.name })
}

// What can be done with a file on my home server, besides opening it.
export const farMenu = (rootId, rel) => [
  { label: $t('Save a copy…'), icon: icons.download, onSelect: () => run(() => cp.farSave(rootId, rel), (name) => name && toast($t('Saved {name}', { name }))) },
  { label: $t('Make a copy in My Drive'), hint: $t('To change it or share it'), icon: icons.drive, onSelect: () => toDrive(rootId, rel) }
]

export async function copyPath (where) {
  const p = await Promise.resolve(where).catch(() => null)
  if (!p) return toast($t('This file isn’t on disk yet. Keep its folder as files on this computer to give it a path.'), null, { timeout: 8000 })
  await cp.copyText(p)
  toast($t('{p} copied', { p }))
}

const run = async (fn, ok) => { try { const r = await fn(); if (ok) ok(r) } catch (err) { toast(cleanError(err)) } }

async function newFolder (rootId, rel) {
  const name = await promptText({ title: $t('New folder'), label: $t('Name'), value: $t('New folder'), confirm: $t('Create') })
  if (name) run(() => cp.localNewFolder(rootId, rel, name), () => drawLocal())
}

async function newFile (rootId, rel, suggested) {
  const name = await promptText({ title: $t('New file'), label: $t('Name'), value: suggested, confirm: $t('Create'), body: $t('Include the extension: .md opens in commonDocs, .csv in commonSheets, and other text files in commonCode.') })
  if (name) run(() => cp.localNewFile(rootId, rel, name), (r) => openLocal(rootId, r))
}

async function rename (rootId, e) {
  const name = await promptText({ title: $t('Rename {hasDir, select, true {folder} other {file}}', { hasDir: Boolean(e.dir) }), label: $t('Name'), value: e.name, confirm: $t('Rename') })
  if (name && name !== e.name) run(() => cp.localRename(rootId, e.rel, name), () => drawLocal())
}

async function trash (rootId, e) {
  if (!await confirmAction({ title: $t('Move “{name}” to the Trash?', { name: e.name }), body: $t('It moves to this computer’s Trash, where you can restore it.'), confirm: $t('Move to Trash') })) return
  run(() => cp.localTrash(rootId, e.rel), () => { toast($t('{name} moved to the Trash', { name: e.name })); drawLocal() })
}

// Shared: a shared folder kept as files right here, so the files stay
// where they are and now sync. It moves to Shared folders.
async function shareRoot (root) {
  const ok = await confirmAction({
    title: $t('Share “{name}”?', { name: root.name }),
    body: $t('This becomes a shared folder, kept as files in its current location, and the people you invite receive the files too. Changes made here or in commonplace sync both ways. Documents and spreadsheets stay plain files (.md, .csv) that others can edit.'),
    confirm: $t('Share'),
    danger: false
  })
  if (!ok) return
  try {
    const spaceId = await cp.localShare(root.id)
    state.local = null
    hooks.shared?.(spaceId)
  } catch (err) { toast(cleanError(err)) }
}

async function removeRoot (root) {
  if (!root) return
  await cp.localRemove(root.id)
  toast($t('{name} was removed from the sidebar. Its files weren’t changed.', { name: root.name }))
  goLocal(null)
}

function toDrive (rootId, rel) {
  if (farRoot(rootId)) { run(() => cp.localToDrive(rootId, rel), () => toast($t('Copied to My Drive. The original file isn’t changed.'))); return }
  run(() => cp.localToDrive(rootId, rel), (r) => { if (r?.docId) { toast($t('Copied to My Drive. The original file isn’t changed.')); goLocal(null); hooks.openDocument(r.docId, { initialContent: r.content }) } })
}

async function historyDialog (rootId, rel) {
  let list = []
  try { list = await cp.localHistory(rootId, rel) } catch (err) { return toast(cleanError(err)) }
  const pickIt = el('select', { name: 'version', class: 'tool-select' }, ...list.map((h) => el('option', { value: h.id }, `${new Date(h.at).toLocaleString(locale())} · ${formatBytes(h.size)}`)))
  const res = await dialog({
    title: $t('Earlier versions of {nameOf}', { nameOf: nameOf(rel) }),
    body: list.length
      ? $t('Each time you save from commonplace, the previous version is kept on this computer (the last 20). Restoring one also keeps the current version.')
      : $t('No earlier versions. Each time you save from commonplace, the previous version is kept on this computer.'),
    fields: list.length ? [el('label', { class: 'field' }, $t('Version'), pickIt)] : [],
    confirm: list.length ? $t('Restore this version') : 'OK',
    cancel: list.length ? $t('Cancel') : null
  })
  if (res?.action === 'confirm' && list.length) run(() => cp.localRestore(rootId, rel, res.data.version), () => toast($t('Restored. The version it replaced is also in the earlier versions.')))
}

// ---- opening a file ---------------------------------------------------------------

// (From inside a file's tab too: the shell opens it. line: where in it.)
export async function openLocal (rootId, rel, { asCode = false, line = null } = {}) {
  if (shell) return shell.openLocal(rootId, rel, { asCode, line }, howClicked())
  let info
  try { info = await cp.localDescribe(rootId, rel, asCode) } catch (err) { return toast(cleanError(err)) }
  if (info.docId) {
    try {
      const { left } = await cp.localOpen(rootId, rel, asCode)
      const tab = await hooks.openDocument(info.docId, { local: { rootId, rel, asCode } })
      if (line) tab?.goToLine(line)
      if (left) toast($t('This file also contains {left}, which can’t be edited here. They’re preserved in the file.', { left }), null, { timeout: 7000 })
    } catch (err) { toast(cleanError(err)) }
    return
  }
  // What isn't one of ours to edit is shown in a tab as it is (local-file.js).
  await hooks.openDocument(`local:${rootId}:${rel}`, { local: { rootId, rel, view: true } })
}
