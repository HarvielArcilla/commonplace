// On this computer: folders you add (your Desktop, Documents, a project),
// shown as they are, in the Drive's place. Nothing is copied. Markdown,
// CSV, Excel and text files open to edit in commonDocs, commonSheets and
// commonCode, saved back where they are; pictures, PDFs, video, books, mail
// and web pages are shown here; anything else opens in its own app.

import { keepPlace } from './look.js'
import { gitBar, drawChanges, drawHistory, startEntry, historyEntry } from './git-view.js'
import { $, el, svg, ago, toast, openMenu, dialog, promptText, confirmAction, cleanError } from './ui.js'
import { icons, kindIcon } from './icons.js'
import { state, cp, formatBytes } from './state.js'
import { shell, howClicked } from './shell.js'
import { fullButton } from './full.js'
import * as Y from 'yjs'
import { mountPdf } from './pdf-view.js'
import { mountLocalPdf } from './local-pdf.js'
import { mountPhoto } from './photo-view.js'
import { mountVideo } from './video-view.js'
import { mountBook } from './books/book-view.js'
import { createReader } from './mail-reader.js'
import { pageFrame } from './page-frame.js'
import { mountViewer, addSubtitles } from './viewers.js'

let hooks = { openDocument: async () => {}, render: () => {}, localOf: () => null, seen: () => false, show: () => {} }
let roots = []
let refresh = 0
let shown = null // what the viewer shows: { destroy }

export function initLocal (h) {
  hooks = h
  cp.onLocalRoots?.((list) => { roots = list; hooks.render() })
  // "Open with commonplace": in its folder, so going back shows what's beside it.
  cp.onLocalOpened(({ rootId, rel }) => { goLocal(rootId, parentOf(rel)); openLocal(rootId, rel) })
  cp.onLocalProblem?.((_docId, msg) => toast(`Couldn’t save: ${msg}`, null, { timeout: 8000 }))
  // Changed by another app (an AI, an editor) while open: it's in already;
  // what it said before is kept, to put back.
  cp.onLocalChanged?.((docId, was) => {
    const at = hooks.localOf(docId)
    if (!at || !was) return
    toast('Changed outside commonplace.', { label: 'Put back what it said', run: () => run(() => cp.localRestore(at.rootId, at.rel, was)) }, { timeout: 10000 })
  })
  cp.onLocalGone?.((docId) => { if (hooks.localOf(docId)) toast('This file was moved or deleted outside commonplace. Your changes since are only here until you close it.', null, { timeout: 10000 }) })
  loadRoots()
  // A folder you're looking at can change on disk at any time.
  setInterval(() => { if (state.local && !state.local.file && !document.hidden && hooks.seen()) drawLocal({ quiet: true }) }, 3000)
}

export async function loadRoots () {
  try { roots = await cp.localRoots() } catch { roots = [] }
  hooks.render()
}

export const localRoots = () => (shell ? shell.localRoots() : roots)

export function goLocal (rootId, rel = '', file = null, more = {}) {
  closeShown()
  state.local = rootId ? { rootId, rel, file, ...more } : null
  hooks.render()
}

function closeShown () { try { shown?.destroy?.() } catch {} shown = null }

// ---- adding folders ---------------------------------------------------------------

export async function addLocalFolder () {
  const suggest = await cp.localSuggest().catch(() => [])
  if (!suggest.length) return pick(null)
  const res = await dialog({
    title: 'Add a folder from this computer',
    body: el('div', {},
      el('p', {}, 'It shows here as it is: nothing is copied, and what you change is saved in the folder itself. Only this computer sees it, until you share it.'),
      el('div', { class: 'local-suggest' }, ...suggest.map((s) => el('button', { type: 'button', class: 'btn', onclick: () => pick(s.path, s.name) }, svg(icons.folder), s.name)))),
    confirm: 'Choose another folder…'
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
  const { rootId, rel, file } = state.local
  const root = rootOf(rootId)
  const parts = rel ? rel.split('/') : []
  const crumbs = [{ name: root?.name || 'Folder', rel: '' }, ...parts.map((p, i) => ({ name: p, rel: parts.slice(0, i + 1).join('/') }))]
  if (file) crumbs.push({ name: nameOf(file), rel: null })
  nav.replaceChildren()
  crumbs.forEach((c, i) => {
    const last = i === crumbs.length - 1
    if (i) nav.append(el('span', { class: 'crumb-sep', 'aria-hidden': 'true' }, '/'))
    if (last) {
      nav.append(el('h1', { class: 'crumb current' }, c.name))
      if (!file) nav.append(el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': `Options for ${c.name}`, onclick: (e) => folderMenu(e.currentTarget, c.rel) }, svg(icons.more)))
      nav.append(el('span', { class: 'crumb-local', title: root?.path || '' }, 'On this computer'))
    } else {
      nav.append(el('button', { type: 'button', class: 'crumb', onclick: () => goLocal(rootId, c.rel) }, c.name))
    }
  })
}

export async function drawLocal ({ quiet = false } = {}) {
  const list = $('#file-list')
  const { rootId, rel, file } = state.local
  const root = rootOf(rootId)
  if (!root) { goLocal(null); return }
  $('#drive-view').classList.toggle('in-local-file', Boolean(file || state.local.room)) // (nothing to sort or find)
  gitBar($('#folder-rooms'), () => drawLocal())
  if (file) return drawFile(list, rootId, file)
  if (state.local.room === 'changes') return drawChanges(list, () => drawLocal(), (path) => openLocal(rootId, path, { asCode: true }))
  if (state.local.room === 'history') return drawHistory(list)
  const my = ++refresh
  let res
  try { res = await cp.localList(rootId, rel) } catch (err) {
    if (my !== refresh) return
    list.className = 'ledger ledger-list'
    list.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, root.missing ? 'This folder isn’t there' : 'This folder can’t be read'),
      el('p', {}, root.missing ? `It was at ${root.path}. If you moved it, remove it from the sidebar and add it again.` : cleanError(err)),
      el('button', { type: 'button', class: 'btn', onclick: () => removeRoot(root) }, 'Remove from the sidebar')))
    return
  }
  if (my !== refresh || state.local?.rootId !== rootId || state.local?.rel !== rel || state.local?.file || state.local?.room) return
  const sig = JSON.stringify([res.entries, state.query])
  if (quiet && sig === list.dataset.localSig) return
  list.dataset.localSig = sig
  const q = state.query.trim().toLowerCase()
  const entries = res.entries.filter((e) => !q || e.name.toLowerCase().includes(q))
  list.className = 'ledger ledger-list ledger-local' // (a list: what a folder on disk is)
  if (!entries.length) {
    list.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, q ? 'No matches' : 'This folder is empty'), el('p', {}, q ? 'Try a different word.' : 'New files and folders you make here are saved in it.')))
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
    el('div', { class: 'row-menu' }, el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': `Options for ${e.name}`, onclick: (ev) => itemMenu(ev.currentTarget, rootId, e) }, svg(icons.more))))
    row.item = { key: `${rootId}/${e.rel}`, title: e.name, source: e.dir ? null : { rootId, rel: e.rel }, open: () => open(e), remove: () => trash(rootId, e) }
    return row
  })
  const back = keepPlace()
  list.replaceChildren(
    el('div', { class: 'ledger-head', 'aria-hidden': 'true' }, el('span', {}, 'Name'), el('span'), el('span', {}, 'Size'), el('span', {}, 'Changed'), el('span')),
    ...rows,
    ...(res.truncated ? [el('p', { class: 'file-note' }, 'This folder has more than 5,000 things in it; the first 5,000 are shown.')] : []))
  back()
}

// ---- menus ------------------------------------------------------------------------

function folderMenu (anchor, rel) {
  const { rootId } = state.local
  const root = rootOf(rootId)
  openMenu(anchor, [
    { label: 'New folder…', icon: icons.folder, onSelect: () => newFolder(rootId, rel) },
    { label: 'New document (.md)…', icon: kindIcon('markdown'), onSelect: () => newFile(rootId, rel, 'Untitled.md') },
    { label: 'New text file…', icon: kindIcon('code'), onSelect: () => newFile(rootId, rel, 'untitled.txt') },
    { sep: true },
    startEntry(state.local, () => drawLocal()),
    { label: 'Show in its folder', onSelect: () => cp.localReveal(rootId, rel) },
    rel ? null : { label: 'Share this folder…', icon: icons.sharedFolder, hint: 'Its files stay here, and sync with the people you invite', onSelect: () => shareRoot(root) },
    rel ? null : root.visiting ? { label: 'Keep in the sidebar', onSelect: () => pick(root.path) } : { label: 'Remove from the sidebar', onSelect: () => removeRoot(root) }
  ].filter(Boolean), { label: 'Folder' })
}

export function localNewMenu (anchor) { folderMenu(anchor, state.local.rel) }

function itemMenu (anchor, rootId, e) {
  openMenu(anchor, [
    { label: 'Open', onSelect: () => (e.dir ? goLocal(rootId, e.rel) : openLocal(rootId, e.rel)) },
    e.dir || e.risky ? null : { label: 'Open in another app', onSelect: () => run(() => cp.localOpenElsewhere(rootId, e.rel)) },
    { label: 'Show in its folder', onSelect: () => cp.localReveal(rootId, e.rel) },
    { label: 'Copy path', hint: 'To tell an AI or a terminal where it is', onSelect: () => copyPath(cp.localPath(rootId, e.rel)) },
    e.dir ? null : { label: 'Make a copy in My Drive', hint: 'To share it and work on it together', onSelect: () => toDrive(rootId, e.rel) },
    { sep: true },
    e.dir ? null : historyEntry(state.local, e.rel, () => drawLocal()),
    { label: 'Rename…', onSelect: () => rename(rootId, e) },
    e.dir ? null : { label: 'Earlier versions…', hint: 'Saved here before each change made in commonplace', onSelect: () => historyDialog(rootId, e.rel) },
    { label: 'Move to the Trash', danger: true, onSelect: () => trash(rootId, e) }
  ].filter(Boolean), { label: e.name })
}

export async function copyPath (where) {
  const p = await Promise.resolve(where).catch(() => null)
  if (!p) return toast('This isn’t on disk yet. Keep its folder as files on this computer to give it a path.', null, { timeout: 8000 })
  await cp.copyText(p)
  toast(`Copied ${p}`)
}

const run = async (fn, ok) => { try { const r = await fn(); if (ok) ok(r) } catch (err) { toast(cleanError(err)) } }

async function newFolder (rootId, rel) {
  const name = await promptText({ title: 'New folder', label: 'Name', value: 'New folder', confirm: 'Make it' })
  if (name) run(() => cp.localNewFolder(rootId, rel, name), () => drawLocal())
}

async function newFile (rootId, rel, suggested) {
  const name = await promptText({ title: 'New file', label: 'Name', value: suggested, confirm: 'Make it', body: 'The end of the name says what it is: .md opens in commonDocs, .csv in commonSheets, anything else as text in commonCode.' })
  if (name) run(() => cp.localNewFile(rootId, rel, name), (r) => openLocal(rootId, r))
}

async function rename (rootId, e) {
  const name = await promptText({ title: `Rename ${e.dir ? 'folder' : 'file'}`, label: 'Name', value: e.name, confirm: 'Rename' })
  if (name && name !== e.name) run(() => cp.localRename(rootId, e.rel, name), () => drawLocal())
}

async function trash (rootId, e) {
  if (!await confirmAction({ title: `Move “${e.name}” to the Trash?`, body: 'It goes to this computer’s Trash, where you can put it back.', confirm: 'Move to Trash' })) return
  run(() => cp.localTrash(rootId, e.rel), () => { toast(`Moved ${e.name} to the Trash`); drawLocal() })
}

// Shared: a shared folder kept as files right here, so the files stay
// where they are and now sync. It moves to Shared folders.
async function shareRoot (root) {
  const ok = await confirmAction({
    title: `Share “${root.name}”?`,
    body: 'It becomes a shared folder, kept as files right here: the files stay where they are, and people you invite get them too. Changes made here or in commonplace sync both ways. Its documents and spreadsheets stay plain files (.md, .csv) others can edit.',
    confirm: 'Share it',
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
  toast(`${root.name} is no longer in the sidebar. Its files are where they were.`)
  goLocal(null)
}

function toDrive (rootId, rel) {
  run(() => cp.localToDrive(rootId, rel), (r) => { if (r?.docId) { toast('Copied into My Drive. The file here stays as it is.'); goLocal(null); hooks.openDocument(r.docId, { initialContent: r.content }) } })
}

async function historyDialog (rootId, rel) {
  let list = []
  try { list = await cp.localHistory(rootId, rel) } catch (err) { return toast(cleanError(err)) }
  const pickIt = el('select', { name: 'version', class: 'tool-select' }, ...list.map((h) => el('option', { value: h.id }, `${new Date(h.at).toLocaleString()} · ${formatBytes(h.size)}`)))
  const res = await dialog({
    title: `Earlier versions of ${nameOf(rel)}`,
    body: list.length
      ? 'Each time it’s saved from commonplace, the version before is kept here, on this computer (the last 20). Putting one back keeps what’s there now, too.'
      : 'None yet. Each time it’s saved from commonplace, the version before is kept here, on this computer.',
    fields: list.length ? [el('label', { class: 'field' }, 'Version', pickIt)] : [],
    confirm: list.length ? 'Put this one back' : 'OK',
    cancel: list.length ? 'Cancel' : null
  })
  if (res?.action === 'confirm' && list.length) run(() => cp.localRestore(rootId, rel, res.data.version), () => toast('Put back. What was there is in earlier versions too.'))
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
      if (left) toast(`This file also has ${left}, which can’t be edited here. They stay in it as they are.`, null, { timeout: 7000 })
    } catch (err) { toast(cleanError(err)) }
    return
  }
  closeShown()
  state.local = { rootId, rel: parentOf(rel), file: rel }
  hooks.show()
  hooks.render()
}

// Shown in the Drive's place, with what you can do with it.
async function drawFile (list, rootId, rel) {
  let info
  try { info = await cp.localDescribe(rootId, rel) } catch (err) { list.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, 'This file isn’t there'), el('p', {}, cleanError(err)))); return }
  // (A database is changed while it's shown, and keeps itself up to date.)
  const same = `${rootId}/${rel}/${info.view === 'database' ? '' : info.mtime}`
  if (list.dataset.localFile === same && shown) return
  closeShown()
  list.dataset.localFile = same
  list.dataset.localSig = ''
  list.className = 'ledger local-stage'
  const actions = el('div', { class: 'local-actions' },
    info.codeEditable ? el('button', { type: 'button', class: 'btn btn-primary', onclick: () => openLocal(rootId, rel, { asCode: true }) }, 'Open in commonCode') : null,
    el('button', { type: 'button', class: 'tool', title: 'More to do with it', 'aria-label': 'More', 'aria-haspopup': 'menu', onclick: (e) => openMenu(e.currentTarget, [
      info.risky ? null : { label: 'Open in another app', icon: icons.share, onSelect: () => run(() => cp.localOpenElsewhere(rootId, rel)) },
      { label: 'Show in its folder', icon: icons.folder, onSelect: () => cp.localReveal(rootId, rel) },
      { label: 'Make a copy in My Drive', icon: icons.drive, onSelect: () => toDrive(rootId, rel) }
    ].filter(Boolean), { align: 'end', label: 'More' }) }, svg(icons.more)))
  const stage = el('div', { class: 'file-stage local-file' })
  const bar = el('footer', { class: 'doc-foot local-bar' }, el('span', { class: 'foot-facts' }, `${formatBytes(info.size)} · changed ${ago(info.mtime)}`), actions, fullButton(() => list))
  list.replaceChildren(stage, bar)
  const v = info.viewer
  const target = `local:${rootId}:${rel}`
  if (v === 'image' && PHOTOS.has(info.ext)) localPhoto({ bar, stage, info, target, rootId, rel })
  else if (v === 'image') stage.append(el('div', { class: 'file-stage-media' }, el('img', { src: info.src, alt: info.name })))
  else if (v === 'video') localVideo({ bar, stage, info, target, rootId, rel })
  else if (v === 'audio') stage.append(el('div', { class: 'file-stage-media audio' }, el('p', { class: 'file-audio-name' }, info.name), el('audio', { src: info.src, controls: true, preload: 'metadata' })))
  else if (v === 'page') stage.append(el('div', { class: 'file-stage-page' }, pageFrame(info.id, info.name).frame))
  else if (v === 'pdf') {
    // (An Illustrator file shows by the PDF in it; changing that would lose the rest.)
    if (info.ext === 'pdf') shown = mountLocalPdf({ bar: actions, stage, info, target, near: () => pdfsNear(rootId, rel), made: (at) => goLocal(rootId, parentOf(at), at) })
    else {
      const holder = el('div', { class: 'file-stage-pdf' })
      stage.append(holder)
      const viewer = mountPdf({ parent: holder, src: info.src, onError: () => holder.replaceChildren(el('p', { class: 'file-note' }, 'This PDF couldn’t be shown. Open it in another app.')) })
      shown = { destroy: () => viewer.destroy?.() }
    }
  } else if (v === 'book') {
    const holder = el('div', { class: 'file-stage-book' })
    stage.append(holder)
    const book = await mountBook({ parent: holder, src: info.src, convert: info.convert, onError: () => holder.replaceChildren(el('p', { class: 'file-note' }, 'This book couldn’t be opened.')) })
    shown = { destroy: () => book?.destroy?.() }
  } else if (v === 'view') {
    const holder = el('div', { class: 'file-stage-view' })
    stage.append(holder)
    shown = mountViewer(holder, info.view, { rootId, rel }, info.name)
  } else if (v === 'mail') {
    const reader = createReader({ docId: null, empty: 'No messages in this file.', saveAttachment: (m, i) => cp.localMailAttachment(rootId, rel, m.id, i) })
    reader.items.replaceChildren(el('li', { class: 'mail-none' }, 'Reading the messages…'))
    stage.append(el('div', { class: 'file-stage-mail' }, reader.root))
    cp.localMail(rootId, rel).then((msgs) => reader.show(msgs)).catch((err) => reader.items.replaceChildren(el('li', { class: 'mail-none' }, cleanError(err))))
  } else {
    stage.append(el('div', { class: 'empty' },
      el('h2', {}, info.risky ? 'This file can run programs' : 'This kind of file opens in its own app'),
      el('p', {}, info.risky ? 'commonplace never opens these. Open it from its folder only if you trust where it came from.' : 'Open it in the app your computer uses for it, or make a copy in My Drive to share it.')))
  }
}

const PHOTOS = new Set(['jpg', 'jpeg', 'png', 'webp', 'avif', 'bmp'])
const WRITES = new Set(['jpg', 'jpeg', 'png', 'webp'])

// A picture, with commonPhotos beside it when it's asked for. The edits are
// only here until they're saved, into the picture or as another.
function localPhoto ({ bar, stage, info, target, rootId, rel }) {
  const holder = el('div', { class: 'file-stage-photo' })
  stage.append(holder)
  const still = () => holder.replaceChildren(el('div', { class: 'file-stage-media' }, el('img', { src: info.src, alt: info.name })))
  const photo = mountPhoto({
    parent: holder,
    src: info.src,
    o: { docId: target, ydoc: new Y.Doc() },
    name: info.name,
    writable: () => true,
    near: async () => (await cp.localList(rootId, parentOf(rel))).entries.filter((e) => !e.dir && e.rel !== rel).map((e) => ({ source: e.rel, id: `local:${rootId}:${e.rel}`, name: e.name })),
    srcOf: async (source) => (await cp.localDescribe(rootId, source))?.src || null,
    local: { inPlace: WRITES.has(info.ext), saved: (where, at) => { delete $('#file-list').dataset.localFile; goLocal(rootId, parentOf(rel), where === 'file' ? rel : at) } },
    onMode: () => draw(),
    onError: still
  })
  const brush = el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => paintOn().catch((err) => toast(cleanError(err))) }, 'Paint on it')
  const own = el('span', { class: 'foot-view' })
  const draw = () => own.replaceChildren(...photo.foot, brush, ...photo.own)
  bar.querySelector('.local-actions').prepend(own)
  bar.classList.add('studio')
  draw()
  shown = { destroy: () => photo.destroy() }

  // Painted on (commonPaint), here until it's saved.
  async function paintOn () {
    // (With the edits made so far, saved or not.)
    const blob = await photo.picture()
    const src = URL.createObjectURL(blob)
    const img = await createImageBitmap(blob)
    const { easel, startFrom } = await import('./paint-view.js')
    if (!holder.isConnected) return
    const ydoc = new Y.Doc()
    startFrom(ydoc, { src, w: img.width, h: img.height })
    photo.destroy()
    own.remove()
    const type = info.ext === 'png' ? 'image/png' : info.ext === 'webp' ? 'image/webp' : 'image/jpeg'
    const save = async (where) => {
      try {
        const base = info.name.replace(/\.[^.]+$/, '')
        const at = await cp.savePhoto(target, `${base} (painted).${type === 'image/jpeg' ? 'jpg' : type.slice(6)}`, await paint.picture(type), where)
        if (!at) return
        toast(where === 'file' ? 'Saved. How it was is in its earlier versions.' : `Saved ${at.split('/').pop()}`)
        delete $('#file-list').dataset.localFile
        goLocal(rootId, parentOf(rel), where === 'file' ? rel : at)
      } catch (err) { toast(cleanError(err)) }
    }
    const paint = easel({ parent: holder, ydoc, actions: [
      WRITES.has(info.ext) ? el('button', { type: 'button', class: 'btn btn-primary', onclick: () => save('file') }, 'Save') : null,
      el('button', { type: 'button', class: 'btn', onclick: () => save('beside') }, 'Save as a new picture')
    ].filter(Boolean) })
    shown = { destroy: () => { paint.destroy(); ydoc.destroy(); URL.revokeObjectURL(src) } }
  }
}

// A video, with commonVideo around it when it's asked for; like a picture's,
// its edits are only here until they're saved.
const REELS = new Set(['mp4', 'm4v', 'mov', 'webm', 'mkv'])
function localVideo ({ bar, stage, info, target, rootId, rel }) {
  const holder = el('div', { class: 'file-stage-photo' })
  stage.append(holder)
  const video = mountVideo({
    parent: holder,
    src: info.src,
    o: { docId: target, ydoc: new Y.Doc() },
    name: info.name,
    writable: () => true,
    near: async () => (await cp.localList(rootId, parentOf(rel))).entries.filter((e) => !e.dir && e.rel !== rel).map((e) => ({ source: e.rel, name: e.name, kind: { video: 'video', audio: 'sound', image: 'picture' }[e.kind] })),
    srcOf: async (source) => (await cp.localDescribe(rootId, source))?.src || null,
    subtitles: (el) => addSubtitles(el, { rootId, rel }),
    local: { inPlace: REELS.has(info.ext), saved: (where, at) => { delete $('#file-list').dataset.localFile; goLocal(rootId, parentOf(rel), where === 'file' ? rel : at) } },
    onMode: () => draw()
  })
  const own = el('span', { class: 'foot-view' })
  const draw = () => own.replaceChildren(...video.own)
  bar.querySelector('.local-actions').prepend(own)
  bar.classList.add('studio')
  draw()
  shown = { destroy: () => video.destroy() }
}

async function pdfsNear (rootId, rel) {
  const { entries } = await cp.localList(rootId, parentOf(rel)).catch(() => ({ entries: [] }))
  return entries.filter((e) => e.ext === 'pdf' && e.rel !== rel).map((e) => ({ docId: `local:${rootId}:${e.rel}`, title: e.name }))
}
