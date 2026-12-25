// commonNotebook window: words, code and what the code gave back, one cell
// after another. A cell of code runs in the person's own Python, R or Octave, on
// their own computer (src/run), when they ask it to and never otherwise;
// what it gives back becomes part of the notebook. Jupyter's own keys work:
// Shift+Enter runs and goes on, Escape steps out of a cell.

import { $t } from '@commonplace/words'
import * as Y from 'yjs'
import { createCodeEditor } from '@commonplace/code/editor'
import { cellsMap, cellIds, readCell, allCells, cellText, language, runsAs, addCell, deleteCell, moveCell, setType, splitCell, setOutputs, clearOutputs, NOTEBOOK } from '@commonplace/notebook/model'
import { outputsOf } from '@commonplace/notebook/outputs'
import { META } from '@commonplace/core/container'
import { $, el, svg, toast, openMenu, promptText, confirmAction, cleanError } from './ui.js'
import { icons } from './icons.js'
import { cp } from './state.js'
import { setToolbar, toolbarGroups, toolButton, labeledButton } from './toolbar.js'
import { asTheyComeNear, outputDrawer, words, still, cellName } from './notebook-outputs.js'

const NAMES = { python: $t('Python'), r: 'R', octave: $t('Octave') }
const MAX_SHARED = 4 * 1024 * 1024 // of one cell's outputs, kept for everyone

export function mountNotebook (o) {
  const v = { o, ydoc: o.ydoc, writable: true, cells: new Map(), active: null, live: new Map(), sessions: new Map(), drawn: asTheyComeNear() }
  v.list = el('article', { class: 'nb nb-live' })
  v.root = el('div', { class: 'nb-app' }, v.list)
  v.margin = el('nav', { class: 'nb-nav', 'aria-label': $t('Headings and variables') })
  $('#desk').replaceChildren(v.root)
  v.undo = new Y.UndoManager(cellsMap(o.ydoc))

  const changed = (events) => {
    let order = false
    const touched = new Set()
    for (const e of events) {
      if (e.path.length === 0) order = true
      else { touched.add(e.path[0]); if (e.path.length === 1 && e.keysChanged.has('z')) order = true }
    }
    if (order) drawCells(v)
    for (const id of touched) v.cells.get(id)?.refresh()
    drawMargin(v)
  }
  cellsMap(o.ydoc).observeDeep(changed)
  const about = () => { drawToolbar(v); for (const c of v.cells.values()) c.refresh(true) }
  o.ydoc.getMap(NOTEBOOK).observe(about)
  o.awareness.on('change', () => drawPeople(v))
  const offRun = cp.onRun((docId, said) => { if (docId === o.docId) heard(v, said) })
  v.root.addEventListener('keydown', (e) => keys(v, e), true)
  drawToolbar(v)
  drawCells(v)
  drawMargin(v)
  cp.runState(o.docId).then((list) => { for (const s of list) heard(v, s) }).catch(() => {})

  return {
    focus: () => { const id = v.active || cellIds(v.ydoc)[0]; if (id) v.cells.get(id)?.select() },
    margin: { element: v.margin },
    setEditable (writable) {
      if (v.writable === writable) return
      v.writable = writable
      v.root.classList.toggle('nb-only', !writable)
      for (const c of v.cells.values()) c.editor?.setReadOnly(!writable)
    },
    notes: () => [],
    preview (update) {
      const past = new Y.Doc()
      Y.applyUpdate(past, update)
      const done = []
      const shown = el('div', { class: 'nb-app' }, still({ lang: language(past), cells: allCells(past).map((c) => ({ ...c, source: c.text, outputs: outputsOf(c.outputs) })) }, null, done))
      v.root.replaceWith(shown)
      return { title: past.getMap(META).get('title') || '', close () { done.forEach((f) => f()); shown.replaceWith(v.root); past.destroy() } }
    },
    async exportPayload () { return { payload: {} } },
    exportFormats: { ipynb: $t('Jupyter notebook (.ipynb)') },
    exportHints: { ipynb: $t('Opens in Jupyter, Colab and VS Code') },
    comments: false,
    destroy () {
      offRun()
      cellsMap(o.ydoc).unobserveDeep(changed)
      o.ydoc.getMap(NOTEBOOK).unobserve(about)
      for (const c of v.cells.values()) c.destroy()
      v.drawn.stop()
      v.undo.destroy()
    }
  }
}

// ---- cells ---------------------------------------------------------------------------

function drawCells (v) {
  const ids = cellIds(v.ydoc)
  for (const [id, c] of v.cells) if (!ids.includes(id)) { c.destroy(); c.item.remove(); v.cells.delete(id); v.live.delete(id) }
  const items = ids.map((id) => { if (!v.cells.has(id)) v.cells.set(id, makeCell(v, id)); return v.cells.get(id).item })
  v.top ||= between(v, null)
  // (Moving a cell on the page would take the cursor out of it, so what's
  // already in place stays.)
  let at = v.list.firstChild
  for (const item of [v.top, ...items]) {
    if (item === at) { at = at.nextSibling; continue }
    v.list.insertBefore(item, at)
  }
  while (at) { const next = at.nextSibling; at.remove(); at = next }
  drawPeople(v)
}

// The line between two cells, where a new one is put.
function between (v, after) {
  const add = (type) => { const id = addCell(v.ydoc, { type, after: after && v.cells.has(after) ? after : null }); edit(v, id) }
  return el('div', { class: 'nb-between' },
    el('button', { type: 'button', onclick: () => add('code') }, $t('Code')),
    el('button', { type: 'button', onclick: () => add('markdown') }, $t('Text')))
}

function makeCell (v, id) {
  const c = { id, editor: null, done: [], open: false }
  const text = cellText(v.ydoc, id)
  const type = () => cellsMap(v.ydoc).get(id)?.get('type')
  const lang = () => cellsMap(v.ydoc).get(id)?.get('lang') || language(v.ydoc)
  c.run = el('button', { type: 'button', class: 'nb-run', tabindex: '-1', onclick: () => (v.running?.has(id) ? stop(v) : runCell(v, id)) })
  c.head = el('button', { type: 'button', class: 'nb-options', title: $t('This cell’s options, as written in the file'), onclick: () => options(v, id) })
  c.box = el('div', { class: 'nb-code-box' })
  c.words = el('div', { class: 'nb-words', ondblclick: () => { if (v.writable) edit(v, id) } })
  c.outs = el('div', { class: 'nb-outs' })
  const tool = (label, icon, fn) => el('button', { type: 'button', class: 'nb-tool', title: label, 'aria-label': label, tabindex: '-1', onmousedown: (e) => e.preventDefault(), onclick: fn }, svg(icon))
  c.root = el('section', { class: 'nb-cell', tabindex: '-1', 'data-cell': id, onfocusin: () => activate(v, id), onmousedown: (e) => { if (e.target === c.root) c.root.focus() } },
    c.run,
    el('div', { class: 'nb-body' }, c.head, c.box, c.words, c.outs),
    el('div', { class: 'nb-tools' },
      tool($t('Move up'), icons.up, () => { moveCell(v.ydoc, id, -1); c.root.scrollIntoView({ block: 'nearest' }) }),
      tool($t('Move down'), icons.down, () => { moveCell(v.ydoc, id, 1); c.root.scrollIntoView({ block: 'nearest' }) }),
      tool($t('More options for this cell'), icons.more, (e) => cellMenu(v, id, e.currentTarget))))
  c.item = el('div', { class: 'nb-item' }, c.root, between(v, id))

  c.mount = () => {
    if (c.editor || c.gone) return
    c.box.replaceChildren()
    c.editor = createCodeEditor({
      parent: c.box,
      ytext: text,
      awareness: v.o.awareness,
      undoManager: v.undo,
      fileName: c.named = type() === 'code' ? cellName(lang(), text.toString()) : 'cell.md',
      readOnly: !v.writable,
      cell: { empty: type() === 'code' ? '' : $t('Write here, using Markdown, with math between $ signs.'), keys: cellKeys(v, id) }
    })
  }
  c.unmount = () => { c.editor?.destroy(); c.editor = null }
  // Words are drawn unless they're being written.
  c.show = () => {
    const writing = type() === 'code' || c.open || !text.length
    c.box.hidden = !writing
    c.words.hidden = writing
    if (!writing) { c.unmount(); c.words.replaceChildren(type() === 'markdown' ? words(text.toString(), cellsMap(v.ydoc).get(id).get('pictures')) || '' : el('pre', { class: 'nb-front' }, text.toString())) } else if (!c.editor) {
      c.box.replaceChildren(el('pre', {}, text.toString() || ' '))
      v.drawn.later(c.box, c.mount)
    }
  }
  c.refresh = (all = false) => {
    if (c.type !== type() || all) {
      c.type = type()
      c.root.dataset.type = c.type
      c.unmount()
      c.show()
    } else if (c.type !== 'code' && !c.open) c.show()
    const now = readCell(v.ydoc, id)
    if (c.editor && c.type === 'code' && c.named !== cellName(lang(), now.text)) c.editor.setFileName(c.named = cellName(lang(), now.text))
    c.head.hidden = !now.head
    c.head.textContent = now.head || ''
    c.drawOutputs(now)
  }
  c.drawOutputs = (now = readCell(v.ydoc, id)) => {
    const live = v.live.get(id)
    const outputs = live?.outputs || now.outputs
    const count = live ? live.count : now.count
    const state = v.running?.has(id) ? 'running' : v.waiting?.has(id) ? 'waiting' : 'still'
    c.root.dataset.run = state
    const says = state === 'running' ? $t('Running. Click to stop.') : state === 'waiting' ? $t('Queued') : count ? $t('Run again (run {count})', { count }) : $t('Run')
    c.run.title = says
    c.run.setAttribute('aria-label', says)
    c.run.replaceChildren(el('span', { class: 'nb-count' }, state === 'still' ? count ?? '' : ''), svg(state === 'running' ? icons.stop : icons.play))
    if (c.said === outputs && c.saidSize === sizeOf(outputs)) return
    c.said = outputs
    c.saidSize = sizeOf(outputs)
    // (It keeps its height while it runs, so what's below doesn't jump.)
    c.outs.style.minHeight = state === 'running' ? `${c.outs.offsetHeight}px` : ''
    c.done.splice(0).forEach((f) => f())
    const output = outputDrawer(v.drawn.later, c.done)
    c.outs.replaceChildren(...outputsOf(outputs).map(output).filter(Boolean))
    if (state === 'running') for (const p of c.outs.querySelectorAll('.nb-out')) p.scrollTop = p.scrollHeight
  }
  c.select = () => { c.root.focus({ preventScroll: true }); c.root.scrollIntoView({ block: 'nearest' }) }
  c.destroy = () => { c.gone = true; c.done.splice(0).forEach((f) => f()); c.unmount() }
  c.refresh()
  return c
}

// (Outputs grow in place while a cell runs.)
const sizeOf = (outputs) => outputs.reduce((n, x) => n + 1 + (typeof x.text === 'string' ? x.text.length : 0), 0) + (outputs.at(-1)?.metadata ? JSON.stringify(outputs.at(-1).metadata).length : 0)

function activate (v, id) {
  if (v.active === id) return
  v.cells.get(v.active)?.root.classList.remove('active')
  const was = v.cells.get(v.active)
  v.active = id
  v.cells.get(id)?.root.classList.add('active')
  if (was?.open) settle(v, was.id)
  v.o.awareness.setLocalStateField('cell', id)
}

// Into a cell, to write in it.
function edit (v, id, at = 'end') {
  const c = v.cells.get(id)
  if (!c) return
  if (!v.writable) { c.select(); return }
  if (c.type !== 'code') { c.open = true; c.show() }
  c.mount()
  const view = c.editor.view
  view.dispatch({ selection: { anchor: at === 'start' ? 0 : view.state.doc.length } })
  view.focus()
  c.root.scrollIntoView({ block: 'nearest' })
}

// Done writing: words are drawn.
function settle (v, id) {
  const c = v.cells.get(id)
  if (!c || c.type === 'code' || !c.open) return
  c.open = false
  c.show()
}

function step (v, id, by, { into = false, at } = {}) {
  const ids = cellIds(v.ydoc)
  const next = ids[ids.indexOf(id) + by]
  if (!next) return false
  if (into) edit(v, next, at); else v.cells.get(next).select()
  return true
}

// ---- keys ----------------------------------------------------------------------------------

// Inside a cell's text.
const cellKeys = (v, id) => [
  { key: 'Shift-Enter', run: () => { runCell(v, id); goOn(v, id); return true } },
  { key: 'Mod-Enter', run: () => { runCell(v, id); if (v.cells.get(id).type !== 'code') v.cells.get(id).select(); return true } },
  { key: 'Alt-Enter', run: () => { runCell(v, id); edit(v, addCell(v.ydoc, { after: id })); return true } },
  { key: 'Ctrl-Shift--', run: (view) => { const made = splitCell(v.ydoc, id, view.state.selection.main.head); if (made) edit(v, made, 'start'); return true } },
  // (Escape closes a list of suggestions first.)
  { key: 'Escape', run: (view) => { if (view.dom.querySelector('.cm-tooltip')) return false; settle(v, id); v.cells.get(id).select(); return true } },
  { key: 'ArrowUp', run: (view) => { const s = view.state; return !view.dom.querySelector('.cm-tooltip') && s.selection.main.empty && s.doc.lineAt(s.selection.main.head).number === 1 && view.moveVertically(s.selection.main, false).head === 0 && s.selection.main.head === 0 && step(v, id, -1, { into: v.cells.get(id).type === 'code' }) } },
  { key: 'ArrowDown', run: (view) => { const s = view.state; return !view.dom.querySelector('.cm-tooltip') && s.selection.main.empty && s.selection.main.head === s.doc.length && step(v, id, 1, { into: v.cells.get(id).type === 'code', at: 'start' }) } }
]

// On to the next cell, or a new one after the last.
function goOn (v, id) {
  if (!step(v, id, 1)) edit(v, addCell(v.ydoc, { after: id }))
}

// With a cell chosen, but not being written in.
let lastD = 0
function keys (v, e) {
  const mod = e.metaKey || e.ctrlKey
  if (mod && !e.altKey && e.key.toLowerCase() === 'z') { e.preventDefault(); e.stopPropagation(); if (v.writable) v.undo[e.shiftKey ? 'redo' : 'undo'](); return }
  if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'y' && cp.platform !== 'darwin') { e.preventDefault(); e.stopPropagation(); if (v.writable) v.undo.redo(); return }
  const id = e.target.dataset?.cell
  if (!id) return
  const press = (fn) => { e.preventDefault(); fn() }
  if (e.key === 'Enter' && (e.shiftKey || mod || e.altKey)) return press(() => { runCell(v, id); if (e.shiftKey) goOn(v, id); else if (e.altKey) edit(v, addCell(v.ydoc, { after: id })) })
  if (mod || e.altKey) return
  if (e.key === 'Enter') return press(() => edit(v, id))
  if (e.key === 'ArrowUp' || e.key === 'k') return press(() => step(v, id, -1))
  if (e.key === 'ArrowDown' || e.key === 'j') return press(() => step(v, id, 1))
  if (!v.writable) return
  if (e.key === 'a') return press(() => { const ids = cellIds(v.ydoc); v.cells.get(addCell(v.ydoc, { after: ids[ids.indexOf(id) - 1] ?? null })).select() })
  if (e.key === 'b') return press(() => v.cells.get(addCell(v.ydoc, { after: id })).select())
  if (e.key === 'm') return press(() => setType(v.ydoc, id, 'markdown'))
  if (e.key === 'y') return press(() => setType(v.ydoc, id, 'code'))
  if (e.key === 'd') return press(() => { if (Date.now() - lastD < 700) { lastD = 0; remove(v, id) } else lastD = Date.now() })
}

function remove (v, id) {
  const ids = cellIds(v.ydoc)
  const next = ids[ids.indexOf(id) + 1] || ids[ids.indexOf(id) - 1]
  deleteCell(v.ydoc, id)
  if (next) v.cells.get(next).select(); else edit(v, addCell(v.ydoc))
}

function cellMenu (v, id, anchor) {
  const c = readCell(v.ydoc, id)
  if (!v.writable || !c) return
  const front = c.type === 'front'
  openMenu(anchor, [
    c.type === 'code' ? { label: $t('Convert to text'), icon: icons.markdown, onSelect: () => setType(v.ydoc, id, 'markdown') } : front ? null : { label: $t('Convert to code'), icon: icons.code, onSelect: () => setType(v.ydoc, id, 'code') },
    front ? null : { label: $t('Split at the cursor'), hint: cp.platform === 'darwin' ? '⌃⇧−' : $t('Ctrl+Shift+−'), icon: icons.pageBreak, onSelect: () => { const e = v.cells.get(id).editor; if (e) splitCell(v.ydoc, id, e.view.state.selection.main.head) } },
    c.type === 'code' ? { label: $t('Run this cell and all below'), icon: icons.playAll, onSelect: () => runAll(v, id) } : null,
    c.outputs.length ? { label: $t('Clear output'), icon: icons.rule, onSelect: () => { v.live.delete(id); setOutputs(v.ydoc, id, [], null) } } : null,
    front ? { label: $t('Edit'), icon: icons.code, onSelect: () => edit(v, id) } : null,
    front ? null : { sep: true },
    front ? null : { label: $t('Delete'), icon: icons.trash, onSelect: () => remove(v, id) }
  ].filter(Boolean), { align: 'end', label: $t('This cell') })
}

async function options (v, id) {
  const c = readCell(v.ydoc, id)
  if (!v.writable || !c?.head) return
  const next = await promptText({ title: $t('Cell options'), label: $t('Language and options'), value: c.head, confirm: $t('Save'), body: $t('The text between the braces in the file: the language, a name, then options such as echo=FALSE.') })
  if (!next || next === c.head) return
  const lang = /^[\w.+-]+/.exec(next)?.[0].toLowerCase()
  const map = cellsMap(v.ydoc).get(id)
  if (!lang || !map) return
  v.ydoc.transact(() => { map.set('head', next); if (lang === language(v.ydoc)) map.delete('lang'); else map.set('lang', lang) })
}

// ---- running ----------------------------------------------------------------------------

async function runCell (v, id) {
  const c = readCell(v.ydoc, id)
  if (!c) return true
  if (c.type !== 'code') { settle(v, id); return true }
  if (!c.text.trim()) return true
  try { return await cp.runCell(v.o.docId, { cellId: id, lang: runsAs(c.lang || language(v.ydoc)), code: c.text }) } catch (err) { toast(cleanError(err)); return false }
}

// (Cells that say they aren't to be run, aren't.)
const skipped = (c) => /\beval\s*=\s*F(ALSE)?\b/.test(c.head || '') || /^#\|\s*eval:\s*false/m.test(c.text)
async function runAll (v, from = null) {
  const cells = allCells(v.ydoc)
  for (const c of from ? cells.slice(cells.findIndex((x) => x.id === from)) : cells) {
    if (c.type === 'code' && !skipped(c) && !await runCell(v, c.id)) return
  }
}
const stop = (v) => cp.runStop(v.o.docId)

async function restart (v) {
  if (!v.sessions.size) return
  if (!await confirmAction({ title: $t('Restart?'), body: $t('All variables are cleared. The notebook and its saved output aren’t affected.'), confirm: $t('Restart'), danger: false })) return
  await cp.runRestart(v.o.docId)
}

function heard (v, { lang, cells = {}, running, waiting = [], variables = [], program, over }) {
  if (over) v.sessions.delete(lang); else v.sessions.set(lang, { running, waiting, variables, program })
  const all = [...v.sessions.values()]
  const before = [...(v.running || []), ...(v.waiting || [])]
  v.running = new Set(all.map((s) => s.running).filter(Boolean))
  v.waiting = new Set(all.flatMap((s) => s.waiting))
  for (const [id, said] of Object.entries(cells)) {
    v.live.set(id, said)
    if (said.running || !cellsMap(v.ydoc).has(id)) continue
    // Finished: part of the notebook now, for everyone, unless it's too much
    // to keep in every copy, or this one can't be changed.
    if (!v.writable || (!v.o.local && JSON.stringify(said.outputs).length > MAX_SHARED)) { if (v.writable) toast($t('This output is too large to save in the notebook. It’s shown here until you close the notebook.')); continue }
    setOutputs(v.ydoc, id, said.outputs, said.count)
    v.live.delete(id)
  }
  for (const id of new Set([...before, ...v.running, ...v.waiting, ...Object.keys(cells)])) v.cells.get(id)?.drawOutputs()
  drawToolbar(v)
  drawMargin(v)
}

// ---- around it ---------------------------------------------------------------------------

function drawToolbar (v) {
  const lang = runsAs(language(v.ydoc))
  const s = v.sessions.get(lang)
  const busy = Boolean(v.running?.size || v.waiting?.size)
  v.root.toggleAttribute('data-busy', v.sessions.size > 0) // (its variables would go if its tab slept)
  const key = `${lang} ${busy} ${s?.program?.version} ${v.sessions.size}`
  if (v.toolbar === key) return
  v.toolbar = key
  const here = () => v.active || cellIds(v.ydoc)[0]
  const add = (type) => edit(v, addCell(v.ydoc, { type, after: v.active || undefined }))
  setToolbar([
    ...toolbarGroups([
      [busy ? labeledButton('stop', $t('Stop'), icons.stop, () => stop(v)) : labeledButton('run', $t('Run'), icons.play, () => { const id = here(); if (id) { runCell(v, id); goOn(v, id) } }),
        toolButton('run-all', $t('Run all'), icons.playAll, () => runAll(v)),
        v.sessions.size ? toolButton('restart', $t('Restart'), icons.restart, () => restart(v)) : null].filter(Boolean),
      [labeledButton('add-code', $t('Code'), icons.plus, () => add('code')), labeledButton('add-words', $t('Text'), icons.plus, () => add('markdown'))],
      [toolButton('undo', $t('Undo'), icons.undo, () => v.undo.undo(), { key: 'Mod-Z' }), toolButton('redo', $t('Redo'), icons.redo, () => v.undo.redo(), { key: 'Mod-Shift-Z' })]
    ]),
    el('span', { class: 'tool-spacer' }),
    el('button', { type: 'button', class: 'tool tool-labeled', title: $t('Kernel'), onclick: (e) => programMenu(v, e.currentTarget) }, `${NAMES[lang] || lang}${s?.program?.version ? ` ${s.program.version}` : ''}`)
  ])
}

async function programMenu (v, anchor) {
  const lang = runsAs(language(v.ydoc))
  const speak = (l) => ({ label: NAMES[l], checked: lang === l, onSelect: () => v.ydoc.getMap(NOTEBOOK).set('lang', l) })
  const s = v.sessions.get(lang)
  const list = s ? await cp.runPrograms(v.o.docId, lang).catch(() => []) : []
  openMenu(anchor, [
    ...Object.keys(NAMES).map(speak),
    ...(list.length ? [{ sep: true }, ...list.map((p) => ({ label: `${NAMES[lang]} ${p.version}`, hint: p.own ? $t('{file} (next to this notebook)', { file: p.file }) : p.file, checked: p.file === s.program?.file, onSelect: async () => { await cp.runChoose(v.o.docId, lang, p.file); toast($t('The next cell runs in {NAMES} {version}, in a new session.', { NAMES: NAMES[lang], version: p.version })) } }))] : []),
    { sep: true },
    { label: $t('Clear all output'), icon: icons.rule, onSelect: () => { v.live.clear(); clearOutputs(v.ydoc) } }
  ], { align: 'end', label: $t('Kernel') })
}

// Down the side: its headings, then what the cells have made.
function drawMargin (v) {
  const heads = []
  for (const c of allCells(v.ydoc)) if (c.type === 'markdown') for (const m of c.text.replace(/^(```|~~~)[\s\S]*?^\1/gm, '').matchAll(/^(#{1,3})\s+(.+?)\s*(?:\{[^}]*\})?#*$/gm)) heads.push({ id: c.id, level: m[1].length - 1, text: m[2].replace(/[*_`$]|\[([^\]]*)\]\([^)]*\)/g, '$1') })
  const made = [...v.sessions.values()].flatMap((s) => s.variables)
  const key = JSON.stringify([heads, made])
  if (v.sideKey === key) return
  v.sideKey = key
  v.margin.replaceChildren(...[
    heads.length ? el('ul', { class: 'outline' }, ...heads.map((h) => el('li', { class: `outline-item level-${h.level}` }, el('button', { type: 'button', title: h.text, onclick: () => v.cells.get(h.id)?.root.scrollIntoView({ block: 'start', behavior: 'smooth' }) }, h.text)))) : null,
    made.length ? el('p', { class: 'margin-heading' }, $t('Variables')) : null,
    made.length ? el('dl', { class: 'nb-made' }, ...made.map(([name, type, says]) => el('div', { title: `${name}: ${type}${says ? `, ${says}` : ''}` }, el('dt', {}, name), el('dd', {}, says || type)))) : null,
    !heads.length && !made.length ? el('p', { class: 'outline-empty' }, $t('Headings and variables are listed here.')) : null
  ].filter(Boolean))
}

// Who else is in which cell.
function drawPeople (v) {
  const there = new Map()
  for (const [client, s] of v.o.awareness.getStates()) if (client !== v.ydoc.clientID && s.cell && s.user) there.set(s.cell, s.user)
  for (const [id, c] of v.cells) {
    const who = there.get(id)
    c.root.classList.toggle('nb-here', Boolean(who))
    if (who) c.root.style.setProperty('--who', who.color); else c.root.style.removeProperty('--who')
  }
}
