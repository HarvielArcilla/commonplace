// A task open in its tab, like any file: a page of its own (task-page.js).
// What's needed is a document in the task's file, which people write
// together; the rest is a card on its board (@commonplace/tasks/where), as
// it is everywhere else tasks show. The board is its project's, or my
// inbox's; a task in a folder that isn't a project's has one to itself.

import * as Y from 'yjs'
import { createDocsEditor } from '@commonplace/docs/editor'
import { bringNotes, hashOf, notesOf } from '@commonplace/docs/notes'
import { keepCards, cardMap, ELSEWHERE } from '@commonplace/tasks/where'
import { initTasks, readCard, updateCard } from '@commonplace/tasks/model'
import { readTask, writeTask } from '@commonplace/tasks/file'
import { $, el } from './ui.js'
import { cp, state, openFile } from './state.js'
import { attachChipMenu, openChip } from './doc-chips.js'
import { setToolbar } from './toolbar.js'
import { buildPage, fillPage, asks } from './task-page.js'
import { projectCards } from './task-cards.js'

const TEXT = 'content'
const WRITTEN_MS = 600

export function mountTask (o) {
  const id = o.docId
  const v = { o, ydoc: new Y.Doc(), projectId: null, alone: false, writable: true, open: id, panel: el('article', { class: 'task-page' }), text: el('div', { class: 'task-text' }), stops: [] }
  initTasks(v.ydoc)
  v.card = (x) => readCard(v.ydoc, x)
  // Another task opens in its own tab; none, and this one closes.
  v.openCard = (x) => { if (x) openFile(x); else $('[data-action="back"]').click() }
  v.render = () => {
    const c = readCard(v.ydoc, id)
    if (!c || v.gone) return
    if (!v.built || v.built !== `${v.writable}`) { v.built = `${v.writable}`; buildPage(v, c) }
    fillPage(v, c)
    v.text.dataset.asks = asks(c)
  }
  v.toText = () => v.editor?.commands.focus('start')
  $('#desk').replaceChildren(el('div', { class: 'task-window' }, v.panel))
  setToolbar([])

  let frame = 0
  const soon = () => { if (!frame && !v.gone) frame = requestAnimationFrame(() => { frame = 0; v.render() }) }
  const placed = place(v, o, soon).then(() => {
    if (v.gone) return
    v.known = {}
    v.render()
    write(v, o)
    if (!readCard(v.ydoc, id)?.title) v.panel.querySelector('.task-name')?.focus()
  }).catch((err) => console.error('task:', err))
  window.addEventListener('commonplace:files', soon)
  const talked = (_u, origin) => { if (origin === 'main') soon() }
  o.ydoc.on('update', talked)

  return {
    focus: () => {},
    margin: false,
    noToolbar: true,
    setEditable (writable) { if (writable === v.writable) return; v.writable = writable; v.editor?.setEditable(writable); placed.then(() => v.render()) },
    notes: () => [],
    exportFormats: {},
    comments: false,
    noHistory: true,
    destroy () {
      v.keep?.()
      v.gone = true
      cancelAnimationFrame(frame)
      window.removeEventListener('commonplace:files', soon)
      o.ydoc.off('update', talked)
      v.editor?.destroy()
      for (const stop of v.stops) stop()
      v.ydoc.destroy()
    }
  }
}

// ---- the board it's on --------------------------------------------------------------

async function place (v, o, soon) {
  const { project, loose } = await cp.work('whereIsTask', o.docId)
  if (v.gone) return
  if (loose) { alone(v, o, soon); return }
  v.projectId = project
  if (project) {
    v.o = Object.assign(Object.create(o), { docId: project }) // (who's in it, and what it can link to, are the project's)
    const again = async () => { const s = await cp.work('boardOf', project).catch(() => null); if (s && !v.gone) Y.applyUpdate(v.ydoc, s, 'main') }
    await again()
    window.addEventListener('commonplace:files', again)
    v.stops.push(() => window.removeEventListener('commonplace:files', again))
  }
  const kept = projectCards(project, v.ydoc)
  v.stops.push(kept.stop)
  await kept.ready
  if (v.gone) return
  cardMap(v.ydoc).observeDeep((_e, tr) => { if (tr.origin !== 'main' && !v.taking) o.touched = true; soon() })
  v.ydoc.on('update', soon)
}

// A board of one: the card follows the file, and the file the card.
function alone (v, o, soon) {
  const id = o.docId
  v.alone = true
  const cards = new Y.Doc()
  keepCards(v.ydoc, cards)
  const read = () => cards.transact(() => {
    const task = readTask(o.ydoc)
    let c = cardMap(v.ydoc).get(id)
    if (!c) cardMap(v.ydoc).set(id, c = new Y.Map())
    for (const [k, x] of Object.entries(task)) if (JSON.stringify(c.get(k)) !== JSON.stringify(x)) c.set(k, x)
    for (const k of [...c.keys()]) if (!(k in task)) c.delete(k)
  }, 'file')
  read()
  // (What it links to, wherever that is.)
  const around = async () => {
    const all = await cp.work('tasksAround', id).catch(() => null)
    if (!all || v.gone) return
    const map = cards.getMap(ELSEWHERE)
    if (JSON.stringify(map.toJSON()) === JSON.stringify(all)) return
    cards.transact(() => { for (const x of [...map.keys()]) if (!all[x]) map.delete(x); for (const [x, t] of Object.entries(all)) map.set(x, t) }, 'file')
  }
  around()
  window.addEventListener('commonplace:files', around)
  cards.on('update', (_u, origin) => { if (origin !== 'file') { const c = readCard(v.ydoc, id); if (c) writeTask(o.ydoc, c, null); o.touched = true; setTimeout(around, 200) } soon() })
  const heard = (_u, origin) => { if (origin === 'main') read() }
  o.ydoc.on('update', heard)
  v.stops.push(() => { window.removeEventListener('commonplace:files', around); o.ydoc.off('update', heard); cards.destroy() })
}

// ---- what's needed ---------------------------------------------------------------------

// The document, and the notes that say the same everywhere else. `noted` is
// which notes the document has: any others were written somewhere else (a
// list pasted in, an AI, the file on disk), and are brought in.
function write (v, o) {
  const id = o.docId
  const text = o.ydoc.getXmlFragment(TEXT)
  const card = () => readCard(v.ydoc, id)
  if (!v.writable && !text.length) { const notes = card()?.notes; if (notes) v.text.append(el('p', { class: 'task-notes' }, notes)); return }

  // (Not something done here, so it doesn't keep the tab: tabs.js.)
  const takeIn = () => { v.taking = true; try { bringIn() } finally { v.taking = false } }
  const bringIn = () => {
    const c = card()
    if (!c || !v.writable || hashOf(c.notes || '') === (c.noted ?? hashOf(''))) return
    // (Only one of us, or it'd be put in twice.)
    const others = [...o.awareness.getStates()].filter(([, s]) => s.user).map(([n]) => n)
    if (Math.min(o.ydoc.clientID, ...others) !== o.ydoc.clientID) return
    bringNotes(o.ydoc, c.notes || '', id)
    updateCard(v.ydoc, id, { noted: hashOf(c.notes || '') })
  }
  takeIn()

  const box = el('div', { class: 'editor' })
  v.text.append(box)
  let timer = 0
  v.keep = () => {
    if (!timer) return
    clearTimeout(timer)
    timer = 0
    const notes = notesOf(o.ydoc)
    const c = card()
    if (c && notes !== (c.notes || '')) updateCard(v.ydoc, id, { notes, noted: hashOf(notes) })
  }
  v.editor = o.editor = createDocsEditor({
    kind: 'markdown',
    element: box,
    ydoc: o.ydoc,
    awareness: o.awareness,
    user: state.me,
    editable: v.writable,
    onUpdate: () => { v.text.classList.toggle('empty', v.editor ? v.editor.isEmpty : !text.length) },
    onOpenLink: (href) => cp.openLink(href),
    onOpenChip: (attrs, target) => openChip(o, attrs, target),
    getMaxImageWidth: () => 640
  })
  v.text.classList.toggle('empty', v.editor.isEmpty)
  attachChipMenu(o)
  // (Whoever's typing says so; what arrives from others was said by them.)
  const typed = (_u, origin) => { if (origin === 'main' || !v.writable || v.taking) return; if (v.editor?.isFocused) o.touched = true; clearTimeout(timer); timer = setTimeout(v.keep, WRITTEN_MS) }
  text.observeDeep((_e, tr) => typed(null, tr.origin))
  cardMap(v.ydoc).observeDeep(() => queueMicrotask(() => { if (!v.gone && !timer) takeIn() }))
}
