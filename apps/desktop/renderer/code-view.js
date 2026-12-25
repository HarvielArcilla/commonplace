// commonCode window: the folder a file is in down the side (like an editor's
// explorer), the file in the middle, and where you are along the bottom.
// The file's name is its title, and says what language it is. Nothing runs
// here.

import { $t } from '@commonplace/words'
import { openLocal, localRoots } from './local-view.js'
import { git } from './git-view.js'
import { shell } from './shell.js'
import * as Y from 'yjs'
import { createCodeEditor, createCodeViewer, languageName } from '@commonplace/code/editor'
import { SOURCE } from '@commonplace/code'
import { META } from '@commonplace/core/container'
import { $, el, toast, cleanError, dialog } from './ui.js'
import { state, cp, openFile, editorRole } from './state.js'
import { setToolbar, labeledButton, toolButton, sep } from './toolbar.js'
import { pageFrame, isPageName } from './page-frame.js'
import { renderedPane, renderedAs } from './rendered.js'
import { typesetPane } from './typeset-pane.js'
import { icons } from './icons.js'

export function mountCode (o) {
  const v = { o, writable: true, status: {} }
  v.tree = el('nav', { class: 'code-tree', 'aria-label': $t('Files in this folder') })
  v.host = el('div', { class: 'code-editor' })
  v.bar = el('footer', { class: 'code-status' })
  v.main = el('div', { class: 'code-main' }, v.host, v.bar)
  v.root = el('div', { class: 'code-app' }, v.main)
  $('#desk').replaceChildren(v.root)

  // LaTeX: pages, made and kept up with, whichever way it's shown.
  v.typeset = () => { if (v.pageKind !== 'latex') return; if (v.mode === 'code') { v.mode = 'split'; showMode(v, name()) } v.page.typeset() }
  v.host.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && renderedAs(name()) === 'latex') { e.preventDefault(); e.stopPropagation(); v.typeset() } }, true)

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

  // In a folder kept with Git: marks beside the lines changed since the last
  // commit, and the branch along the bottom.
  const lookAtGit = async () => {
    const at = dirOf(o.local.rel)
    const s = await git('state', o.local.rootId, at).catch(() => null)
    if (state.open !== o) return
    v.git = s
    if (s) v.editor.since(await git('lastCommitted', o.local.rootId, at, o.local.rel.split('/').pop()).catch(() => null))
    drawStatus(v, name())
    drawTree(v)
  }
  if (o.local) {
    lookAtGit()
    const soon = () => { if (!document.hidden) lookAtGit() }
    window.addEventListener('focus', soon)
    const off = cp.onLocalSaved?.((docId) => { if (docId === o.docId) soon() })
    o.cleanup.push(() => { window.removeEventListener('focus', soon); off?.() })
  }

  const draw = () => drawTree(v)
  window.addEventListener('commonplace:files', draw)
  draw()

  return {
    focus: () => { if (v.mode !== 'page') v.editor.focus() },
    goTo: (line) => v.editor.goTo(line),
    find: (text) => v.editor.find(text),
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
    exportFormats: { raw: $t('Save a copy of the file') },
    comments: false,
    destroy () {
      clearTimeout(wait)
      o.ydoc.getText(SOURCE).unobserve(changed)
      meta.unobserve(renamed)
      window.removeEventListener('commonplace:files', draw)
      v.page?.destroy?.()
      v.editor.destroy()
      v.undo.destroy()
    }
  }
}

const dirOf = (rel) => rel.split('/').slice(0, -1).join('/')

// What a file looks like shows beside its text, or alone, or not at all.
const MODES = [['code', $t('Code')], ['split', $t('Side by side')], ['page', $t('Page')]]
const shows = (fileName) => isPageName(fileName) || !!renderedAs(fileName)
const paneKind = (fileName) => (isPageName(fileName) ? 'page' : renderedAs(fileName))

function showMode (v, fileName) {
  if (v.page && v.pageKind !== paneKind(fileName)) { v.page.destroy?.(); v.page.frame.remove(); v.page = null } // (renamed to another kind)
  if (!shows(fileName)) {
    setToolbar([])
    v.mode = v.shownMode = 'code'
    v.root.dataset.mode = 'code'
    v.root.replaceChildren(v.main)
    return
  }
  const pick = (mode) => { v.mode = mode; showMode(v, fileName); if (mode !== 'page') v.editor.focus() }
  v.pageKind = paneKind(fileName)
  const latex = v.pageKind === 'latex'
  setToolbar([el('div', { class: 'seg', role: 'group', 'aria-label': $t('Show') },
    ...MODES.map(([mode, label]) => el('button', { type: 'button', 'aria-pressed': String(v.mode === mode), onclick: () => pick(mode) }, label))),
  ...(latex ? [sep(), labeledButton('typeset', v.setting?.busy ? $t('Typesetting…') : $t('Typeset'), icons.pageSetup, () => v.typeset()), v.setting?.on ? toolButton('to-page', $t('Show this line in the PDF'), icons.highlight, () => { if (v.mode === 'code') pick('split'); v.page.show(v.status.line || 1) }) : null] : [])])
  if (v.mode !== 'code' && !v.page) {
    v.page = latex ? typesetPane({ docId: v.o.docId, name: fileName, getText: () => v.o.ydoc.getText(SOURCE).toString(), goTo: (at) => goTo(v, fileName, at), onState: (s) => { v.setting = s; showMode(v, fileName) } }) : v.pageKind === 'page' ? pageFrame(v.o.docId, fileName) : renderedPane(() => v.o.ydoc.getText(SOURCE).toString(), fileName, fileName)
  } else if (v.mode !== 'code' && v.shownMode !== v.mode) v.page.reload()
  if (v.shownMode === v.mode) return
  v.shownMode = v.mode
  v.root.dataset.mode = v.mode
  v.root.replaceChildren(...(v.mode === 'code' ? [v.main] : v.mode === 'page' ? [v.page.frame] : [v.main, v.page.frame]))
}

// A place in the text TeX named: here, or in another of its files.
function goTo (v, fileName, { file, line }) {
  if (!file) { if (v.mode === 'page') { v.mode = 'split'; showMode(v, fileName) } v.editor.goTo(line); return }
  if (!v.o.local) { toast($t('This is in {file}.', { file })); return }
  const { rootId, rel } = v.o.local
  const at = []
  for (const p of [...rel.split('/').slice(0, -1), ...file.split('/')]) if (p === '..') at.pop(); else if (p !== '.') at.push(p)
  openLocal(rootId, at.join('/'), { asCode: true, line })
}

function drawStatus (v, fileName) {
  const s = v.status
  v.bar.replaceChildren(...[
    v.writable ? null : el('span', { class: 'code-ro' }, $t('Read-only')),
    v.git ? el('button', { type: 'button', class: 'code-branch', title: $t('View changes in this folder'), onclick: () => shell?.goLocal(v.o.local.rootId, dirOf(v.o.local.rel), { room: 'changes', pick: v.git.within ? `${v.git.within}/${v.o.local.rel.split('/').pop()}` : v.o.local.rel.split('/').pop() }) }, $t('{branch}{hasChangesCount, select, true {, {changesCount} changed} other {}}', { branch: v.git.branch || $t('No branch'), changesCount: v.git.changes.length ? v.git.changes.length : '', hasChangesCount: Boolean(v.git.changes.length) })) : null,
    el('span', {}, $t('Ln {line}, Col {col}{hasSelected, select, true { ({selected} selected)} other {}}', { line: s.line || 1, col: s.col || 1, selected: s.selected ? s.selected : '', hasSelected: Boolean(s.selected) })),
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
  const canAdd = !folder?.shared || editorRole(folder?.role)
  v.tree.replaceChildren(
    el('div', { class: 'code-tree-head' },
      el('span', {}, folder?.name || $t('My Drive')),
      canAdd ? el('button', { type: 'button', class: 'icon-btn', title: $t('New file here'), 'aria-label': $t('New file here'), onclick: () => newCodeFile(folderId) }, '+') : null),
    el('ul', {},
      ...subfolders.map((f) => el('li', { class: 'code-tree-folder' }, el('span', {}, `▸ ${f.name}`))),
      ...files.map((f) => el('li', {},
        el('button', {
          type: 'button',
          class: `code-tree-file${f.docId === v.o.docId ? ' current' : ''}${f.kind === 'file' ? ' upload' : ''}`,
          title: f.kind === 'file' ? $t('{title} (uploaded file)', { title: f.title }) : f.title,
          onclick: () => { if (f.docId !== v.o.docId) openFile(f.docId) }
        }, el('span', { class: 'code-tree-ext' }, badge(f)), el('span', { class: 'code-tree-name' }, f.title || $t('Untitled'))))))
  )
}

// A file on this computer: the files beside it in its folder.
async function drawLocalTree (v) {
  const { rootId, rel } = v.o.local
  const dir = rel.split('/').slice(0, -1).join('/')
  let entries = []
  try { entries = (await cp.localList(rootId, dir)).entries } catch {}
  const changed = new Map((v.git?.changes || []).map((c) => [c.path, c.what]))
  const markOf = (e) => { const what = changed.get([v.git?.within, e.name].filter(Boolean).join('/')); return what ? el('span', { class: `git-kind ${what}` }, { new: 'A', changed: 'M', renamed: 'R', conflict: '!' }[what] || '') : null }
  v.tree.replaceChildren(
    el('div', { class: 'code-tree-head' }, el('span', {}, dir.split('/').pop() || localRoots().find((r) => r.id === rootId)?.name || $t('Folder'))),
    el('ul', {},
      ...entries.filter((e) => e.dir).map((e) => el('li', { class: 'code-tree-folder' }, el('span', {}, `▸ ${e.name}`))),
      ...entries.filter((e) => !e.dir).map((e) => el('li', {},
        el('button', {
          type: 'button',
          class: `code-tree-file${e.rel === rel ? ' current' : ''}`,
          title: e.name,
          onclick: () => { if (e.rel !== rel) openLocal(rootId, e.rel, { asCode: true }) }
        }, el('span', { class: 'code-tree-ext' }, (/\.([^.]+)$/.exec(e.name)?.[1] || 'txt').slice(0, 4)), el('span', { class: 'code-tree-name' }, e.name), markOf(e))))))
}

function badge (f) {
  if (f.kind !== 'code') return f.kind === 'file' ? (f.upload?.ext || 'file').slice(0, 4) : (f.kind || '').slice(0, 4)
  const ext = /\.([^.]+)$/.exec(f.title || '')?.[1]
  return (ext || 'txt').slice(0, 4)
}

// Asks for a name (with its extension) and makes the file.
export async function newCodeFile (folderId = null) {
  const res = await dialog({
    title: $t('New file'),
    body: el('p', {}, $t('Include the extension (main.py, notes.md, Dockerfile). It determines the language.')),
    fields: [el('input', { name: 'name', type: 'text', placeholder: 'untitled.txt', autofocus: true, spellcheck: false })],
    confirm: $t('Create')
  })
  if (res?.action !== 'confirm') return
  try {
    const docId = await cp.createFile('code', String(res.data.name || '').trim() || 'untitled.txt', folderId)
    openFile(docId)
  } catch (err) { toast(cleanError(err)) }
}
