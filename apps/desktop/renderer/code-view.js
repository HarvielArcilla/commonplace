// commonCode window: the folder a file is in down the side (like an editor's
// explorer), the file in the middle, and where you are along the bottom.
// The file's name is its title, and says what language it is. Nothing runs
// here.

import { openLocal, localRoots } from './local-view.js'
import * as Y from 'yjs'
import { createCodeEditor, createCodeViewer, languageName } from '@commonplace/code/editor'
import { SOURCE } from '@commonplace/code'
import { META } from '@commonplace/core/container'
import { $, el, toast, cleanError, dialog } from './ui.js'
import { state, cp, openFile } from './state.js'
import { setToolbar } from './toolbar.js'
import { pageFrame, isPageName } from './page-frame.js'
import { renderedPane, renderedAs } from './rendered.js'

export function mountCode (o) {
  const v = { o, writable: true, status: {} }
  v.tree = el('nav', { class: 'code-tree', 'aria-label': 'Files in this folder' })
  v.host = el('div', { class: 'code-editor' })
  v.bar = el('footer', { class: 'code-status' })
  v.main = el('div', { class: 'code-main' }, v.host, v.bar)
  v.root = el('div', { class: 'code-app' }, v.main)
  $('#desk').replaceChildren(v.root)

  const meta = o.ydoc.getMap(META)
  const name = () => meta.get('title') || 'untitled.txt'
  v.undo = new Y.UndoManager(o.ydoc.getText(SOURCE))
  v.editor = createCodeEditor({
    parent: v.host,
    ytext: o.ydoc.getText(SOURCE),
    awareness: o.awareness,
    undoManager: v.undo,
    fileName: name(),
    onState: (s) => { v.status = s; drawStatus(v, name()) }
  })
  // A web page, a diagram, or text written to be drawn (AsciiDoc, LaTeX…)
  // opens beside what it looks like. That follows edits, a moment after
  // they stop.
  v.mode = shows(name()) ? 'split' : 'code'
  let wait = 0
  const changed = () => { clearTimeout(wait); wait = setTimeout(() => { if (v.mode !== 'code') v.page?.reload() }, 700) }
  o.ydoc.getText(SOURCE).observe(changed)
  showMode(v, name())

  // Renamed (say, notes.txt to notes.md): its language follows.
  let shown = name()
  const renamed = () => {
    if (name() === shown) return
    shown = name()
    v.editor.setFileName(shown)
    drawStatus(v, shown)
    if (shows(shown) && v.mode === 'code') v.mode = 'split'
    showMode(v, shown)
  }
  meta.observe(renamed)

  const draw = () => drawTree(v)
  window.addEventListener('commonplace:files', draw)
  draw()

  return {
    focus: () => { if (v.mode !== 'page') v.editor.focus() },
    margin: { element: v.tree }, // (the folder's files are its navigator)
    setEditable (writable) { v.writable = writable; v.editor.setReadOnly(!writable); drawStatus(v, name()); drawTree(v) },
    notes: () => [],
    preview (update) {
      // An old version, read-only, in place of the live file.
      const past = new Y.Doc()
      Y.applyUpdate(past, update)
      const holder = el('div', { class: 'code-editor' })
      const viewer = createCodeViewer({ parent: holder, text: past.getText(SOURCE).toString(), fileName: past.getMap(META).get('title') || name() })
      v.host.replaceWith(holder)
      return {
        title: past.getMap(META).get('title') || '',
        close () { viewer.destroy(); holder.replaceWith(v.host) }
      }
    },
    async exportPayload () { return { payload: { text: o.ydoc.getText(SOURCE).toString(), name: name() } } },
    exportFormats: { raw: 'Save a copy of the file' },
    comments: false,
    destroy () {
      clearTimeout(wait)
      o.ydoc.getText(SOURCE).unobserve(changed)
      meta.unobserve(renamed)
      window.removeEventListener('commonplace:files', draw)
      v.editor.destroy()
      v.undo.destroy()
    }
  }
}

// What a file looks like shows beside its text, or alone, or not at all.
const MODES = [['code', 'Code'], ['split', 'Side by side'], ['page', 'Page']]
const shows = (fileName) => isPageName(fileName) || !!renderedAs(fileName)
const paneKind = (fileName) => (isPageName(fileName) ? 'page' : renderedAs(fileName))

function showMode (v, fileName) {
  if (v.page && v.pageKind !== paneKind(fileName)) { v.page.frame.remove(); v.page = null } // (renamed to another kind)
  if (!shows(fileName)) {
    setToolbar([])
    v.mode = 'code'
    v.root.dataset.mode = 'code'
    v.root.replaceChildren(v.main)
    return
  }
  const pick = (mode) => { v.mode = mode; showMode(v, fileName); if (mode !== 'page') v.editor.focus() }
  setToolbar([el('div', { class: 'seg', role: 'group', 'aria-label': 'Show' },
    ...MODES.map(([mode, label]) => el('button', { type: 'button', 'aria-pressed': String(v.mode === mode), onclick: () => pick(mode) }, label)))])
  if (v.mode !== 'code' && !v.page) {
    v.pageKind = paneKind(fileName)
    v.page = v.pageKind === 'page' ? pageFrame(v.o.docId, fileName) : renderedPane(() => v.o.ydoc.getText(SOURCE).toString(), fileName, fileName)
  } else if (v.mode !== 'code') v.page.reload()
  v.root.dataset.mode = v.mode
  v.root.replaceChildren(...(v.mode === 'code' ? [v.main] : v.mode === 'page' ? [v.page.frame] : [v.main, v.page.frame]))
}

function drawStatus (v, fileName) {
  const s = v.status
  v.bar.replaceChildren(...[
    v.writable ? null : el('span', { class: 'code-ro' }, 'Read-only'),
    el('span', {}, `Ln ${s.line || 1}, Col ${s.col || 1}${s.selected ? ` (${s.selected} selected)` : ''}`),
    el('span', {}, v.editor ? v.editor.indent() : ''),
    el('span', {}, 'UTF-8'),
    el('span', {}, languageName(fileName))
  ].filter(Boolean))
}

// The files next to this one, folders first, then by name.
function drawTree (v) {
  if (v.o.local) return drawLocalTree(v)
  const me = state.files.find((f) => f.docId === v.o.docId)
  const folderId = me?.folderId || null
  const folder = folderId ? state.folders.find((f) => f.id === folderId) : null
  const subfolders = state.folders.filter((f) => (f.parentId || null) === folderId)
  const files = state.files.filter((f) => (f.folderId || null) === folderId && !f.trashedAt && f.kind !== 'folder').sort((a, b) => (a.title || '').localeCompare(b.title || '', undefined, { numeric: true }))
  const canAdd = !folder?.shared || ['owner', 'manager', 'editor'].includes(folder?.role)
  v.tree.replaceChildren(
    el('div', { class: 'code-tree-head' },
      el('span', {}, folder?.name || 'My Drive'),
      canAdd ? el('button', { type: 'button', class: 'icon-btn', title: 'New file here', 'aria-label': 'New file here', onclick: () => newCodeFile(folderId) }, '+') : null),
    el('ul', {},
      ...subfolders.map((f) => el('li', { class: 'code-tree-folder' }, el('span', {}, `▸ ${f.name}`))),
      ...files.map((f) => el('li', {},
        el('button', {
          type: 'button',
          class: `code-tree-file${f.docId === v.o.docId ? ' current' : ''}${f.kind === 'file' ? ' upload' : ''}`,
          title: f.kind === 'file' ? `${f.title} (uploaded file)` : f.title,
          onclick: () => { if (f.docId !== v.o.docId) openFile(f.docId) }
        }, el('span', { class: 'code-tree-ext' }, badge(f)), el('span', { class: 'code-tree-name' }, f.title || 'Untitled')))))
  )
}

// A file on this computer: the files beside it in its folder.
async function drawLocalTree (v) {
  const { rootId, rel } = v.o.local
  const dir = rel.split('/').slice(0, -1).join('/')
  let entries = []
  try { entries = (await cp.localList(rootId, dir)).entries } catch {}
  v.tree.replaceChildren(
    el('div', { class: 'code-tree-head' }, el('span', {}, dir.split('/').pop() || localRoots().find((r) => r.id === rootId)?.name || 'Folder')),
    el('ul', {},
      ...entries.filter((e) => e.dir).map((e) => el('li', { class: 'code-tree-folder' }, el('span', {}, `▸ ${e.name}`))),
      ...entries.filter((e) => !e.dir).map((e) => el('li', {},
        el('button', {
          type: 'button',
          class: `code-tree-file${e.rel === rel ? ' current' : ''}`,
          title: e.name,
          onclick: () => { if (e.rel !== rel) openLocal(rootId, e.rel, { asCode: true }) }
        }, el('span', { class: 'code-tree-ext' }, (/\.([^.]+)$/.exec(e.name)?.[1] || 'txt').slice(0, 4)), el('span', { class: 'code-tree-name' }, e.name))))))
}

function badge (f) {
  if (f.kind !== 'code') return f.kind === 'file' ? (f.upload?.ext || 'file').slice(0, 4) : (f.kind || '').slice(0, 4)
  const ext = /\.([^.]+)$/.exec(f.title || '')?.[1]
  return (ext || 'txt').slice(0, 4)
}

// Asks for a name (with its extension) and makes the file.
export async function newCodeFile (folderId = null) {
  const res = await dialog({
    title: 'New file',
    body: el('p', {}, 'Name it with its extension (main.py, notes.md, Dockerfile): that says what language it is.'),
    fields: [el('input', { name: 'name', type: 'text', placeholder: 'untitled.txt', autofocus: true, spellcheck: false })],
    confirm: 'Create'
  })
  if (res?.action !== 'confirm') return
  try {
    const docId = await cp.createFile('code', String(res.data.name || '').trim() || 'untitled.txt', folderId)
    openFile(docId)
  } catch (err) { toast(cleanError(err)) }
}
