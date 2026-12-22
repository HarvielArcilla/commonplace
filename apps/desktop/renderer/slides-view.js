// commonSlides window: the slide strip, the slide being edited, speaker
// notes, presenting and printing. Slides are 960 x 540 units, drawn scaled
// to fit; boxes move and resize by dragging, and their text is edited in
// place. Everything edits the file's Y.Doc through @commonplace/slides/model.

import * as Y from 'yjs'
import {
  slideIds, readSlide, addSlide, addText, addShape, addImage, updateElement, deleteElement, restack, copyElements, pasteElements,
  deleteSlide, moveSlide, duplicateSlide, theme, slideMap, applyTheme, setTransition, gridOf, LAYOUTS, THEMES, TRANSITIONS, WIDTH, HEIGHT, SLIDES, SLIDE_DATA, DECK
} from '@commonplace/slides/model'
import { ENTRANCES, readEnter, setEnter, moveEnter, turnsOf } from '@commonplace/slides/builds'
import { boundsOf, lineUp, spaceOut, snapTo } from '@commonplace/slides/arrange'
import { createTextEditor } from '@commonplace/slides/editor'
import { $, el, toast, openMenu, cleanError } from './ui.js'
import { icons } from './icons.js'
import { state, cp } from './state.js'
import { toolButton, toolbarGroups, setToolbar, press, swatchMenu, showValue, TEXT_COLORS, FILL_COLORS } from './toolbar.js'
import { countBy, badges } from './comment-marks.js'
import { scaled, renderSlide, renderBackdrop, boxStyle, boxArt, chartNode } from './slide-render.js'
import { drawTable, pressCell, typeIn, stopTyping, tabCell, patchCells, cellOf, clearPicked, tableMenu, insertTable, insertChart, chartPanel, closePanel, drawPanel } from './slide-grid.js'
import { present } from './slides-present.js'
import { META } from '@commonplace/core/container'

const SIZES = [12, 14, 16, 18, 20, 24, 28, 32, 36, 44, 54, 66, 80]
const BACKGROUNDS = [['White', '#ffffff'], ['Paper', '#fbfbf9'], ['Mist', '#eef1f6'], ['Sand', '#f3e6cf'], ['Sage', '#e3ece4'], ['Ink', '#1f2430'], ['Navy', '#1d2c4d'], ['Forest', '#1f3a2e']]
const FONTS = [['Arial', 'Arial, Helvetica, sans-serif'], ['Georgia', 'Georgia, serif'], ['Verdana', 'Verdana, sans-serif'], ['Times New Roman', '"Times New Roman", Times, serif'], ['Trebuchet MS', '"Trebuchet MS", sans-serif'], ['Courier New', '"Courier New", monospace']]
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

// ---- the view -------------------------------------------------------------------

export function mountSlides (o) {
  const v = {
    o,
    ydoc: o.ydoc,
    writable: true,
    slideId: slideIds(o.ydoc)[0],
    selected: null, // element id
    also: new Set(), // others selected with it
    editing: null, // element id whose text is being edited
    cell: null, // the table's cell being typed in: { id, r, c, td, editor }
    picked: null, // a table's cells picked together: { id, from, to }
    panel: null, // the panel of a chart's numbers
    draw: () => drawStage(v),
    sync: () => syncToolbar(v),
    fit: () => fitStage(v),
    boxes: new Map(), // element id -> { node, editor }
    thumbs: new Map(), // slide id -> { node, sig }
    undo: new Y.UndoManager([o.ydoc.getArray(SLIDES), o.ydoc.getMap(SLIDE_DATA), o.ydoc.getMap(DECK)], { trackedOrigins: new Set([null]) })
  }
  v.strip = el('div', { class: 'slide-strip', role: 'listbox', 'aria-label': 'Slides' })
  v.canvas = el('div', { class: 'slide-canvas' })
  v.stage = el('div', { class: 'slide-stage' }, v.canvas)
  v.notes = el('textarea', { class: 'slide-notes', placeholder: 'Speaker notes', 'aria-label': 'Speaker notes', spellcheck: 'true' })
  // (The slide strip is the margin: renderDocMargin puts it there.)
  v.root = el('div', { class: 'slides-app' }, el('div', { class: 'slide-main' }, v.stage, v.notes))
  $('#desk').replaceChildren(v.root)

  let frame = 0
  const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; render(v); o.refreshMargin() }) }
  const roots = [o.ydoc.getArray(SLIDES), o.ydoc.getMap(SLIDE_DATA), o.ydoc.getMap(DECK)]
  roots.forEach((r) => r.observeDeep(schedule))
  const fit = new ResizeObserver(() => fitStage(v))
  fit.observe(v.stage)
  const onAwareness = () => drawPeers(v)
  o.awareness.on('change', onAwareness)
  const onKey = (e) => keydown(v, e)
  document.addEventListener('keydown', onKey)
  wireNotes(v)
  wireStage(v)
  v.destroy = () => {
    cancelAnimationFrame(frame)
    roots.forEach((r) => r.unobserveDeep(schedule))
    fit.disconnect()
    o.awareness.off('change', onAwareness)
    document.removeEventListener('keydown', onKey)
    v.cell?.editor.destroy()
    v.cell = null
    for (const b of v.boxes.values()) b.editor?.destroy()
    v.boxes.clear()
    v.undo.destroy()
  }
  renderToolbar(v)
  render(v)

  return {
    focus: () => {},
    setEditable (writable) {
      if (writable === v.writable) return
      v.writable = writable
      v.notes.readOnly = !writable
      if (!writable) stopTyping(v)
      for (const b of v.boxes.values()) b.editor?.setEditable(writable)
      render(v)
    },
    margin: { element: v.strip },
    sight: { surface: () => v.canvas, place: () => ({ slide: v.slideId }), go: (p) => { if (slideIds(v.ydoc).includes(p.slide)) goTo(v, p.slide) } },
    notes: () => [{ text: `${slideIds(v.ydoc).length} slide${slideIds(v.ydoc).length === 1 ? '' : 's'}` }],
    preview (update) {
      const ydoc = new Y.Doc()
      Y.applyUpdate(ydoc, update)
      v.root.hidden = true
      const list = el('div', { class: 'slides-preview' }, ...slideIds(ydoc).map((id) => scaled(renderSlide(ydoc, id), 0.5)))
      $('#desk').append(list)
      return { title: ydoc.getMap(META).get('title') || '', close () { list.remove(); ydoc.destroy(); v.root.hidden = false } }
    },
    async exportPayload (format) {
      if (format !== 'pdf') return { payload: {} }
      // PDF: one page per slide, drawn the same way as when presenting.
      const pages = el('div', { class: 'slides-print' }, ...slideIds(v.ydoc).map((id) => el('div', { class: 'print-slide' }, scaled(renderSlide(v.ydoc, id), 1280 / WIDTH))))
      return {
        payload: {},
        print: () => { document.body.append(pages); document.body.classList.add('printing-slides'); return () => { pages.remove(); document.body.classList.remove('printing-slides') } }
      }
    },
    comments: {
      current () {
        const n = slideIds(v.ydoc).indexOf(v.slideId) + 1
        if (!n) return null
        return { anchor: { kind: 'slide', id: v.slideId, el: v.selected || undefined }, label: v.selected ? `the selected box on slide ${n}` : `slide ${n}` }
      },
      label (a) {
        const n = slideIds(v.ydoc).indexOf(a.id) + 1
        return n ? `Slide ${n}${a.el && readSlide(v.ydoc, a.id)?.elements.some((e) => e.id === a.el) ? ', a box on it' : ''}` : null
      },
      reveal (a) {
        if (!slideIds(v.ydoc).includes(a.id)) return
        goTo(v, a.id)
        if (a.el && readSlide(v.ydoc, a.id)?.elements.some((e) => e.id === a.el)) { v.selected = a.el; render(v) }
      },
      mark: (threads) => { v.commentCounts = countBy(threads, 'slide'); badges(v.strip, '.slide-thumb[data-slide]', 'data-slide', v.commentCounts) }
    },
    exportFormats: { pptx: 'PowerPoint (.pptx)', odp: 'OpenDocument presentation (.odp)', pdf: 'PDF' },
    exportHints: { pptx: 'Opens in PowerPoint, Keynote and Google Slides', pdf: 'One page per slide' },
    destroy: () => v.destroy()
  }
}

// ---- drawing ---------------------------------------------------------------------

function render (v) {
  const ids = slideIds(v.ydoc)
  if (!ids.includes(v.slideId)) { v.slideId = ids[0]; v.selected = null; v.editing = null }
  drawStrip(v, ids)
  drawStage(v)
  if (document.activeElement !== v.notes) v.notes.value = slideMap(v.ydoc, v.slideId)?.get('notes')?.toString() || ''
  syncToolbar(v)
  drawPeers(v)
  badges(v.strip, '.slide-thumb[data-slide]', 'data-slide', v.commentCounts)
}

function drawStrip (v, ids) {
  const keep = new Set(ids)
  for (const [id, t] of v.thumbs) if (!keep.has(id)) { t.node.remove(); v.thumbs.delete(id) }
  ids.forEach((id, i) => {
    const s = readSlide(v.ydoc, id)
    const sig = JSON.stringify([s.bg, theme(v.ydoc), s.backdrop.length, s.elements.map((e) => ({ ...e, src: e.src?.length, text: e.text?.toString(), grid: e.grid && gridOf(e, (t) => t?.toString()) }))])
    let t = v.thumbs.get(id)
    if (!t) {
      const node = el('div', {
        class: 'slide-thumb',
        'data-slide': id,
        role: 'option',
        tabindex: '0',
        draggable: 'true',
        onclick: () => goTo(v, id),
        onkeydown: (e) => { if (e.key === 'Enter') goTo(v, id) },
        oncontextmenu: (e) => { e.preventDefault(); if (v.writable) slideMenu(v, e.currentTarget, id) },
        ondragstart: (e) => { e.dataTransfer.setData('application/x-commonplace-slide', id); e.dataTransfer.effectAllowed = 'move' },
        ondragover: (e) => { if (e.dataTransfer.types.includes('application/x-commonplace-slide')) { e.preventDefault(); node.classList.add('drop-over') } },
        ondragleave: () => node.classList.remove('drop-over'),
        ondrop: (e) => {
          node.classList.remove('drop-over')
          const from = e.dataTransfer.getData('application/x-commonplace-slide')
          if (from && from !== id && v.writable) moveSlide(v.ydoc, from, slideIds(v.ydoc).indexOf(id))
        }
      })
      t = { node, sig: null }
      v.thumbs.set(id, t)
    }
    if (t.sig !== sig) {
      t.sig = sig
      t.node.replaceChildren(el('span', { class: 'thumb-number' }, String(i + 1)), scaled(renderSlide(v.ydoc, id), 150 / WIDTH), el('span', { class: 'thumb-peers' }))
    } else {
      t.node.firstChild.textContent = String(i + 1)
    }
    t.node.setAttribute('aria-selected', String(id === v.slideId))
    t.node.setAttribute('aria-label', `Slide ${i + 1}`)
    if (v.strip.children[i] !== t.node) v.strip.insertBefore(t.node, v.strip.children[i] || null)
  })
  const add = v.strip.querySelector('.strip-add') || el('button', { type: 'button', class: 'btn btn-quiet strip-add', onclick: (e) => layoutMenu(v, e.currentTarget) }, '+ New slide')
  add.hidden = !v.writable
  v.strip.append(add)
}

// The slide being edited: one box per element, each kept across redraws so
// text editors (and the cursor in them) survive other people's changes.
function drawStage (v) {
  const s = readSlide(v.ydoc, v.slideId)
  if (!s) return
  const t = theme(v.ydoc)
  Object.assign(v.canvas.style, { background: s.bg, fontFamily: t.font, color: t.fg })
  v.canvas.dataset.slide = s.id
  if (v.behind !== s.backdrop) {
    v.behind = s.backdrop
    v.canvas.querySelector('.slide-backdrop')?.remove()
    if (s.backdrop.length) v.canvas.prepend(renderBackdrop(s, t))
  }
  const seen = new Set()
  for (const id of v.also) if (!s.elements.some((e) => e.id === id)) v.also.delete(id)
  const turns = turnsOf(s)
  for (const e of s.elements) {
    seen.add(e.id)
    let box = v.boxes.get(e.id)
    if (box && box.slide !== s.id) { box.editor?.destroy(); box.node.remove(); v.boxes.delete(e.id); box = null }
    if (!box) {
      box = { slide: s.id, node: el('div', { class: `slide-el slide-${e.type}${['table', 'chart'].includes(e.type) ? '-box' : ''}`, 'data-id': e.id }), editor: null }
      if (e.text) {
        const host = el('div', { class: 'slide-el-text' })
        box.node.append(host)
        box.editor = createTextEditor({
          element: host,
          fragment: e.text,
          editable: v.writable,
          placeholder: e.role === 'title' ? 'Click to add a title' : e.role === 'body' ? 'Click to add text' : e.type === 'shape' ? '' : 'Text',
          onUpdate: () => syncToolbar(v),
          onFocus: () => { v.editing = e.id; select(v, e.id, { keepEditing: true }) },
          onBlur: () => { if (v.editing === e.id) v.editing = null; syncToolbar(v) }
        })
      }
      v.canvas.append(box.node)
      v.boxes.set(e.id, box)
    }
    const n = box.node
    Object.assign(n.style, boxStyle(e, t))
    n.dataset.valign = e.valign || 'top'
    n.dataset.shape = e.path ? '' : e.shape || ''
    if (e.type === 'table') drawTable(v, box, e)
    const art = JSON.stringify([e.src?.length, e.alt, e.crop, e.flip, e.label, ...(e.type === 'chart' ? [e, gridOf(e), t] : []), ...(e.path ? [e.path, e.w, e.h, e.fill, e.stroke] : [])])
    if (box.art !== art) {
      box.art = art
      n.querySelector(':scope > .slide-picture, :scope > .slide-outline, :scope > .slide-chart, :scope > .slide-kept')?.remove()
      const a = e.type === 'chart' ? chartNode(e, t) : boxArt(e)
      if (a) n.prepend(a)
    }
    n.classList.toggle('selected', v.selected === e.id || v.also.has(e.id))
    if (turns.has(e.id)) n.dataset.turn = turns.get(e.id); else delete n.dataset.turn
    n.querySelectorAll('.handle').forEach((h) => h.remove())
    if (v.selected === e.id && !v.also.size && v.writable) for (const h of HANDLES) n.append(el('span', { class: `handle handle-${h}`, 'data-handle': h }))
  }
  for (const [id, box] of v.boxes) if (!seen.has(id)) { box.editor?.destroy(); box.node.remove(); v.boxes.delete(id) }
  if (v.selected && !seen.has(v.selected)) v.selected = null
  drawPanel(v)
  fitStage(v)
}

function fitStage (v) {
  const room = v.stage.getBoundingClientRect()
  const k = Math.max(0.2, Math.min((room.width - 48) / WIDTH, (room.height - 32) / HEIGHT))
  v.scale = k
  v.canvas.style.transform = `scale(${k})`
  v.canvas.style.left = `${Math.max(24, (room.width - WIDTH * k) / 2)}px`
  v.canvas.style.top = `${Math.max(16, (room.height - HEIGHT * k) / 2)}px`
}

// Who is on which slide, and which box they've selected.
function drawPeers (v) {
  for (const t of v.thumbs.values()) t.node.querySelector('.thumb-peers')?.replaceChildren()
  for (const b of v.boxes.values()) { b.node.classList.remove('peer'); b.node.style.removeProperty('--peer'); b.node.removeAttribute('data-peer') }
  for (const [clientId, s] of v.o.awareness.getStates()) {
    if (clientId === v.ydoc.clientID || !s.slides || !s.user || s.user.userId === state.me?.userId) continue
    v.thumbs.get(s.slides.slide)?.node.querySelector('.thumb-peers')?.append(el('span', { class: 'thumb-peer', style: `--c:${s.user.color}`, title: s.user.name }))
    const box = s.slides.slide === v.slideId && s.slides.el && v.boxes.get(s.slides.el)
    if (box) { box.node.classList.add('peer'); box.node.style.setProperty('--peer', s.user.color); box.node.setAttribute('data-peer', s.user.name) }
  }
}

function announce (v) {
  v.o.awareness.setLocalStateField('slides', { slide: v.slideId, el: v.selected })
}

// ---- selecting, moving, resizing ----------------------------------------------------------

function goTo (v, id) {
  if (v.slideId === id) return
  stopTyping(v)
  v.picked = null
  v.slideId = id
  v.selected = null
  v.also.clear()
  v.editing = null
  announce(v)
  render(v)
}

function select (v, id, { keepEditing = false } = {}) {
  if (!keepEditing && v.editing && v.editing !== id) { v.boxes.get(v.editing)?.editor?.commands.blur(); v.editing = null }
  if (v.selected === id && !v.also.size) { syncToolbar(v); return }
  v.also.clear()
  stopTyping(v)
  v.picked = null
  if (v.panel && v.panel.id !== id) closePanel(v)
  v.selected = id
  announce(v)
  drawStage(v)
  syncToolbar(v)
}

// Everything selected: the box with the handles, and any others with it.
const chosen = (v) => (v.selected ? [v.selected, ...v.also] : [])
const chosenEls = (v) => { const ids = new Set(chosen(v)); return ids.size ? readSlide(v.ydoc, v.slideId)?.elements.filter((x) => ids.has(x.id)) || [] : [] }

// Several at once (the last one is what the toolbar shows).
function selectAll (v, ids) {
  select(v, ids.at(-1) || null)
  if (ids.length > 1) { closePanel(v); v.also = new Set(ids.slice(0, -1)); drawStage(v); syncToolbar(v) }
}
const toggleSelected = (v, id) => { const now = chosen(v); selectAll(v, now.includes(id) ? now.filter((x) => x !== id) : [...now, id]) }

// Slide coordinates of a pointer event.
const toSlide = (v, e) => {
  const r = v.canvas.getBoundingClientRect()
  return { x: (e.clientX - r.left) / v.scale, y: (e.clientY - r.top) / v.scale }
}

function wireStage (v) {
  v.stage.addEventListener('pointerdown', (e) => {
    const node = e.target.closest('.slide-el')
    if (!node) { if (e.button === 0) lasso(v, e); return }
    const id = node.dataset.id
    if (e.button === 0 && (e.shiftKey || e.metaKey || e.ctrlKey) && v.editing !== id && !v.cell) { e.preventDefault(); toggleSelected(v, id); return }
    // One of several: they all move; a click without moving picks just it.
    if (e.button === 0 && v.also.size && chosen(v).includes(id) && v.writable) { e.preventDefault(); drag(v, e, id, null, () => select(v, id)); return }
    const handle = e.target.dataset.handle
    if (v.selected === id && !handle && v.writable && node.classList.contains('slide-table-box') && e.button === 0 && pressCell(v, e, id)) return
    if (e.button !== 0) { if (v.selected !== id) select(v, id); return }
    const editingThis = v.editing === id && e.target.closest('.slide-text')
    if (editingThis) return // placing the cursor in the text
    if (!v.writable) return
    // A box that's already selected: a click in its text starts editing.
    if (v.selected === id && !handle && e.target.closest('.slide-text') && e.detail < 2) {
      v.boxes.get(id)?.editor?.commands.focus()
      return
    }
    e.preventDefault()
    select(v, id)
    drag(v, e, id, handle || null)
  })
  v.stage.addEventListener('dblclick', (e) => {
    const node = e.target.closest('.slide-el')
    if (!node || !v.writable) return
    const id = node.dataset.id
    v.boxes.get(id)?.editor?.commands.focus('end')
    if (node.classList.contains('slide-chart-box')) chartPanel(v, id)
    const td = e.target.closest('td[data-cell]')
    if (td && !v.cell) typeIn(v, id, ...td.dataset.cell.split(':'))
  })
  v.stage.addEventListener('contextmenu', (e) => {
    const s = v.writable && selectedEl(v)
    if (s?.type !== 'table') return
    e.preventDefault()
    const td = e.target.closest('td[data-cell]')
    if (td && !v.picked) typeIn(v, s.id, ...td.dataset.cell.split(':'))
    tableMenu(v, td || v.boxes.get(s.id).node, s)
  })
}

// Dragging over the empty slide selects what it touches.
function lasso (v, e) {
  const keep = e.shiftKey ? chosen(v) : []
  if (!keep.length) select(v, null)
  const from = toSlide(v, e)
  const box = el('div', { class: 'slide-lasso', hidden: true })
  v.canvas.append(box)
  const move = (ev) => {
    const to = toSlide(v, ev)
    const r = { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y) }
    if (box.hidden && r.w + r.h < 4) return
    box.hidden = false
    Object.assign(box.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` })
    const hit = readSlide(v.ydoc, v.slideId).elements.filter((x) => x.x < r.x + r.w && x.x + x.w > r.x && x.y < r.y + r.h && x.y + x.h > r.y).map((x) => x.id)
    const ids = [...new Set([...keep, ...hit])]
    if (ids.join() !== chosen(v).join()) { selectAll(v, ids); v.canvas.append(box) }
  }
  const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); box.remove() }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

// Moves what's selected (no handle) or resizes a box; it's saved once, on
// release. Edges and middles hold on to those nearby (not with Alt).
// still: what a click without moving does.
function drag (v, e, id, handle, still = null) {
  const s = readSlide(v.ydoc, v.slideId)
  const el0 = s.elements.find((x) => x.id === id)
  if (!el0) return
  const moving = handle ? [el0] : s.elements.filter((x) => chosen(v).includes(x.id))
  const others = s.elements.filter((x) => !moving.includes(x))
  const all = boundsOf(moving)
  const start = toSlide(v, e)
  const keepRatio = el0.type === 'image'
  const guides = el('div', { class: 'slide-guides', 'aria-hidden': 'true' })
  v.canvas.append(guides)
  let next = null
  const move = (ev) => {
    const p = toSlide(v, ev)
    let dx = p.x - start.x
    let dy = p.y - start.y
    let lines = []
    const near = ev.altKey ? 0 : 6 / v.scale
    if (!next && Math.hypot(dx, dy) * v.scale < 3) return
    if (!handle) {
      if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0 }
      const held = snapTo({ ...all, x: all.x + dx, y: all.y + dy }, others, near)
      dx += held.dx
      dy += held.dy
      lines = held.lines
      next = new Map(moving.map((m) => [m.id, { x: Math.round(m.x + dx), y: Math.round(m.y + dy), w: m.w, h: m.h }]))
    } else {
      // (The edge being pulled holds on, as a box with no width.)
      const edge = snapTo({ x: handle.includes('w') ? el0.x + dx : el0.x + el0.w + dx, y: handle.includes('n') ? el0.y + dy : el0.y + el0.h + dy, w: 0, h: 0 }, others, el0.rot ? 0 : near)
      if (/[ew]/.test(handle)) dx += edge.dx
      if (/[ns]/.test(handle)) dy += edge.dy
      lines = edge.lines.filter((l) => (l.axis === 'x' ? /[ew]/ : /[ns]/).test(handle))
      let { x, y, w, h } = el0
      if (handle.includes('e')) w = el0.w + dx
      if (handle.includes('s')) h = el0.h + dy
      if (handle.includes('w')) { w = el0.w - dx; x = el0.x + dx }
      if (handle.includes('n')) { h = el0.h - dy; y = el0.y + dy }
      if (keepRatio && handle.length === 2) { const k = el0.h / el0.w; h = w * k; if (handle.includes('n')) y = el0.y + el0.h - h; lines = lines.filter((l) => l.axis === 'x') }
      next = new Map([[id, { x: Math.round(x), y: Math.round(y), w: Math.round(Math.max(20, w)), h: Math.round(Math.max(20, h)) }]])
    }
    for (const [mid, n] of next) Object.assign(v.boxes.get(mid)?.node.style || {}, { left: `${n.x}px`, top: `${n.y}px`, width: `${n.w}px`, height: `${n.h}px` })
    guides.replaceChildren(...lines.map((l) => el('i', { style: l.axis === 'x' ? `left:${l.at}px;top:${l.from}px;height:${l.to - l.from}px;width:${1 / v.scale}px` : `top:${l.at}px;left:${l.from}px;width:${l.to - l.from}px;height:${1 / v.scale}px` })))
  }
  const up = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    guides.remove()
    if (!next) { still?.(); return }
    v.ydoc.transact(() => {
      for (const m of moving) { const n = next.get(m.id); if (['x', 'y', 'w', 'h'].some((k) => n[k] !== m[k])) updateElement(v.ydoc, v.slideId, m.id, n) }
    })
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

// ---- copies ---------------------------------------------------------------------------------

let held = null // { boxes, slide, times }: what was last copied, for any presentation

function copyChosen (v, cut) {
  if (!v.selected) return
  held?.boxes.destroy()
  held = { boxes: copyElements(v.ydoc, v.slideId, chosen(v)), slide: v.slideId, times: 0 }
  if (cut && v.writable) removeChosen(v)
}

function pasteHeld (v) {
  if (!held || !v.writable) return
  // (On the slide it came from, a little to the side each time.)
  const off = held.slide === v.slideId ? 16 * ++held.times : 0
  selectAll(v, pasteElements(v.ydoc, v.slideId, held.boxes, { dx: off, dy: off }))
}

function duplicateChosen (v) {
  if (!v.selected || !v.writable) return
  const boxes = copyElements(v.ydoc, v.slideId, chosen(v))
  selectAll(v, pasteElements(v.ydoc, v.slideId, boxes, { dx: 16, dy: 16 }))
  boxes.destroy()
}

const removeChosen = (v) => { const ids = chosen(v); v.ydoc.transact(() => { for (const id of ids) deleteElement(v.ydoc, v.slideId, id) }) }

function keydown (v, e) {
  if (state.open?.view == null || $('#doc-view').hidden || document.querySelector('dialog[open]') || v.presenting) return
  const inText = e.target.closest?.('.slide-text, textarea, input, select')
  const mod = e.metaKey || e.ctrlKey
  if (v.cell && inText && !e.target.closest('.chart-panel')) {
    if (e.key === 'Tab') { e.preventDefault(); tabCell(v, e.shiftKey) }
    if (e.key === 'Escape') { e.preventDefault(); stopTyping(v); syncToolbar(v) }
    return
  }
  if (inText) {
    if (e.key === 'Escape' && v.editing) { v.boxes.get(v.editing)?.editor?.commands.blur(); v.editing = null; e.preventDefault() }
    return
  }
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? v.undo.redo() : v.undo.undo(); return }
  const keys = mod && !e.altKey && { c: () => copyChosen(v), x: () => copyChosen(v, true), v: held && (() => pasteHeld(v)), d: () => duplicateChosen(v), a: () => selectAll(v, readSlide(v.ydoc, v.slideId).elements.map((x) => x.id)) }[e.key.toLowerCase()]
  if (keys && !(e.key.toLowerCase() === 'c' && String(getSelection()))) { e.preventDefault(); keys(); return }
  if (!v.selected) {
    const ids = slideIds(v.ydoc)
    const i = ids.indexOf(v.slideId)
    if (e.key === 'ArrowDown' || e.key === 'PageDown') { e.preventDefault(); goTo(v, ids[Math.min(ids.length - 1, i + 1)]) }
    if (e.key === 'ArrowUp' || e.key === 'PageUp') { e.preventDefault(); goTo(v, ids[Math.max(0, i - 1)]) }
    return
  }
  if (!v.writable) return
  const s = readSlide(v.ydoc, v.slideId).elements.find((x) => x.id === v.selected)
  if (!s) return
  const nudge = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key]
  if (nudge) {
    e.preventDefault()
    const step = e.shiftKey ? 10 : 1
    v.ydoc.transact(() => { for (const x of chosenEls(v)) updateElement(v.ydoc, v.slideId, x.id, { x: x.x + nudge[0] * step, y: x.y + nudge[1] * step }) })
  } else if ((e.key === 'Delete' || e.key === 'Backspace') && v.picked) {
    e.preventDefault()
    clearPicked(v, s)
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault()
    removeChosen(v)
  } else if (e.key === 'Escape') {
    select(v, null)
  } else if (e.key === 'Enter' && s.type === 'chart') {
    e.preventDefault()
    chartPanel(v, s.id)
  } else if (e.key === 'Enter' && s.type === 'table') {
    e.preventDefault()
    typeIn(v, s.id, s.grid.get('rows').get(0), s.grid.get('cols').get(0))
  } else if (e.key === 'Enter' && s.text) {
    e.preventDefault()
    v.boxes.get(s.id)?.editor?.commands.focus('end')
  }
}

// ---- notes ------------------------------------------------------------------------------

// Speaker notes are plain text: keep the Y.Text in step with the textarea by
// replacing only the part that changed.
function wireNotes (v) {
  v.notes.addEventListener('input', () => {
    const text = slideMap(v.ydoc, v.slideId)?.get('notes')
    if (!text) return
    const before = text.toString()
    const after = v.notes.value
    let start = 0
    while (start < before.length && start < after.length && before[start] === after[start]) start++
    let end = 0
    while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++
    v.ydoc.transact(() => {
      if (before.length - start - end > 0) text.delete(start, before.length - start - end)
      if (after.length - start - end > 0) text.insert(start, after.slice(start, after.length - end))
    })
  })
}

// ---- commands ---------------------------------------------------------------------------

function newSlide (v, layout) {
  const id = addSlide(v.ydoc, { layout, after: v.slideId, bg: readSlide(v.ydoc, v.slideId)?.bg })
  goTo(v, id)
}

function layoutMenu (v, anchor) {
  openMenu(anchor, Object.entries(LAYOUTS).map(([key, l]) => ({ label: l.name, onSelect: () => newSlide(v, key) })), { label: 'New slide' })
}

function slideMenu (v, anchor, id) {
  const ids = slideIds(v.ydoc)
  const i = ids.indexOf(id)
  openMenu(anchor, [
    { label: 'Duplicate slide', onSelect: () => goTo(v, duplicateSlide(v.ydoc, id)) },
    { label: 'Move up', disabled: i === 0, onSelect: () => moveSlide(v.ydoc, id, i - 1) },
    { label: 'Move down', disabled: i === ids.length - 1, onSelect: () => moveSlide(v.ydoc, id, i + 1) },
    { sep: true },
    { label: 'Delete slide', danger: true, disabled: ids.length <= 1, onSelect: () => deleteSlide(v.ydoc, id) }
  ], { label: `Slide ${i + 1}` })
}

function addAndSelect (v, id) {
  stopTyping(v)
  v.picked = null
  v.selected = id
  announce(v)
  render(v)
}

async function insertImage (v) {
  try {
    const img = await cp.pickImage()
    if (!img) return
    const size = await new Promise((resolve) => {
      const probe = new Image()
      probe.onload = () => resolve({ w: probe.naturalWidth, h: probe.naturalHeight })
      probe.onerror = () => resolve({ w: 400, h: 300 })
      probe.src = img.src
    })
    addAndSelect(v, addImage(v.ydoc, v.slideId, { src: img.src, alt: img.alt, ...size }))
  } catch (err) { toast(cleanError(err)) }
}

// Text formatting goes to the box being edited, or to the whole selected
// box (its base size, color and alignment) when none is.
const editorOf = (v) => v.cell?.editor || (v.editing ? v.boxes.get(v.editing)?.editor : null)
const selectedEl = (v) => (v.selected ? readSlide(v.ydoc, v.slideId)?.elements.find((x) => x.id === v.selected) : null)

function textCommand (v, run, boxPatch) {
  const editor = editorOf(v)
  if (editor && run) { run(editor.chain().focus()).run(); return }
  const sel = selectedEl(v)
  if (sel?.type === 'table' && boxPatch) patchCells(v, sel, boxPatch(cellOf(v, sel)))
  else if (sel && boxPatch) { const patch = boxPatch(sel); v.ydoc.transact(() => { for (const x of chosenEls(v)) if (x.type !== 'table') updateElement(v.ydoc, v.slideId, x.id, patch) }) }
}

// ---- lining up, and arriving --------------------------------------------------------------------

function arrangeMenu (v, anchor) {
  const list = chosenEls(v)
  if (!list.length) { toast('Select a box first, or several with Shift.'); return }
  const place = (moves) => v.ydoc.transact(() => { for (const [id, patch] of moves) updateElement(v.ydoc, v.slideId, id, patch) })
  openMenu(anchor, [
    { heading: list.length > 1 ? 'Line up with each other' : 'Place on the slide' },
    ...[['left', 'Left'], ['center', 'Center'], ['right', 'Right'], ['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']].map(([side, label]) => ({ label, onSelect: () => place(lineUp(list, side)) })),
    ...(list.length > 1 ? [
      { sep: true },
      { label: 'Space out across', disabled: list.length < 3, hint: list.length < 3 ? 'Takes three or more' : null, onSelect: () => place(spaceOut(list, 'x')) },
      { label: 'Space out down', disabled: list.length < 3, onSelect: () => place(spaceOut(list, 'y')) },
      { label: 'Same width', onSelect: () => place(new Map(list.map((x) => [x.id, { w: selectedEl(v).w }]))) },
      { label: 'Same height', onSelect: () => place(new Map(list.map((x) => [x.id, { h: selectedEl(v).h }]))) }
    ] : [])
  ], { label: 'Line up' })
}

function animateMenu (v, anchor) {
  const list = chosenEls(v)
  if (!list.length) { toast('Select a box first, to say how it arrives.'); return }
  const ids = list.map((x) => x.id)
  const now = list.map(readEnter)
  const same = now[0] && now.every((x) => x?.how === now[0].how) ? now[0] : null
  const set = (patch) => setEnter(v.ydoc, v.slideId, ids, patch)
  const slide = readSlide(v.ydoc, v.slideId)
  const turn = turnsOf(slide).get(ids[0])
  openMenu(anchor, [
    { heading: turn ? `Arrives on click ${turn}` : 'Arrives when presenting' },
    { label: 'With the slide', checked: !now.some(Boolean), onSelect: () => set({ how: null }) },
    ...Object.entries(ENTRANCES).map(([how, label]) => ({ label, checked: same?.how === how, onSelect: () => set({ how }) })),
    ...(now.some(Boolean) ? [
      { sep: true },
      { label: 'Together with the one before', checked: now.every((x) => !x || x.with), onSelect: () => set({ with: !now.every((x) => !x || x.with) }) },
      list.some((x) => x.text) && !/\.(odp|otp)$/i.test(v.o.local?.rel || '') ? { label: 'Line by line', checked: now.some((x) => x?.lines), onSelect: () => set({ lines: !now.some((x) => x?.lines) }) } : null,
      ids.length === 1 ? { label: 'Earlier', disabled: turn === 1 && !now[0].with, onSelect: () => moveEnter(v.ydoc, v.slideId, ids[0], -1) } : null,
      ids.length === 1 ? { label: 'Later', onSelect: () => moveEnter(v.ydoc, v.slideId, ids[0], 1) } : null
    ].filter(Boolean) : [])
  ], { label: 'Animate' })
}

function renderToolbar (v) {
  const tool = toolButton
  const size = el('select', {
    class: 'tool-select tool-size',
    'data-cmd': 'size',
    'aria-label': 'Text size',
    onchange: (e) => textCommand(v, (c) => c.setFontSize(`${e.target.value}px`), () => ({ size: Number(e.target.value) }))
  }, ...SIZES.map((n) => el('option', { value: String(n) }, String(n))))
  const font = el('select', {
    class: 'tool-select tool-font',
    'data-cmd': 'font',
    'aria-label': 'Font for the whole presentation',
    title: 'Font for the whole presentation',
    onchange: (e) => v.ydoc.getMap(DECK).set('font', e.target.value)
  }, ...FONTS.map(([label, value]) => el('option', { value }, label)))
  setToolbar([...toolbarGroups([
    [
      tool('newSlide', 'New slide', icons.plus, (b) => layoutMenu(v, b)),
      tool('text', 'Text box', el('span', { class: 'tool-text' }, 'T'), () => addAndSelect(v, addText(v.ydoc, v.slideId, {}))),
      tool('shape', 'Shape', icons.shape, (b) => openMenu(b, [
        { label: 'Rectangle', onSelect: () => addAndSelect(v, addShape(v.ydoc, v.slideId, { shape: 'rect' })) },
        { label: 'Rounded rectangle', onSelect: () => addAndSelect(v, addShape(v.ydoc, v.slideId, { shape: 'round' })) },
        { label: 'Ellipse', onSelect: () => addAndSelect(v, addShape(v.ydoc, v.slideId, { shape: 'ellipse' })) }
      ], { label: 'Shape' })),
      tool('image', 'Image', icons.image, () => insertImage(v)),
      tool('table', 'Table', icons.table, (b) => { const s = selectedEl(v); if (s?.type === 'table') tableMenu(v, b, s); else insertTable(v, b, (id) => addAndSelect(v, id)) }),
      tool('chart', 'Chart', icons.chart, (b) => { const s = selectedEl(v); if (s?.type === 'chart') chartPanel(v, s.id); else insertChart(v, b, (id) => { addAndSelect(v, id); chartPanel(v, id) }) })
    ],
    [
      font,
      size,
      tool('bold', 'Bold', el('b', {}, 'B'), () => textCommand(v, (c) => c.toggleBold(), (s) => ({ bold: !s.bold })), { key: 'Mod-B' }),
      tool('italic', 'Italic', el('i', {}, 'I'), () => textCommand(v, (c) => c.toggleItalic())),
      tool('underline', 'Underline', el('u', {}, 'U'), () => textCommand(v, (c) => c.toggleUnderline())),
      tool('color', 'Text color', icons.color, (b) => swatchMenu(b, 'Text color', TEXT_COLORS.concat([['White', '#ffffff']]), (c) => textCommand(v, (x) => x.setColor(c), () => ({ color: c })), () => textCommand(v, (x) => x.unsetColor(), () => ({ color: null })), 'Theme color'))
    ],
    [
      tool('alignLeft', 'Align left', icons.alignLeft, () => textCommand(v, null, () => ({ align: 'left' }))),
      tool('alignCenter', 'Center', icons.alignCenter, () => textCommand(v, null, () => ({ align: 'center' }))),
      tool('alignRight', 'Align right', icons.alignRight, () => textCommand(v, null, () => ({ align: 'right' }))),
      tool('bullets', 'Bulleted list', icons.bullets, () => textCommand(v, (c) => c.toggleBulletList()))
    ],
    [
      tool('fill', 'Fill color', icons.highlight, (b) => {
        const s = selectedEl(v)
        if (!['shape', 'table'].includes(s?.type)) { toast('Select a shape or a table first.'); return }
        const set = (fill) => (s.type === 'table' ? patchCells(v, s, { fill }) : updateElement(v.ydoc, v.slideId, s.id, { fill }))
        swatchMenu(b, 'Fill color', FILL_COLORS.concat([['Ink', '#1f2430'], ['Accent', '#284b8c']]), set, () => set(null), s.type === 'table' ? 'As the table has it' : 'No fill')
      }),
      tool('background', 'Slide background', icons.pageSetup, (b) => swatchMenu(b, 'Slide background', BACKGROUNDS, (c) => slideMap(v.ydoc, v.slideId)?.set('bg', c))),
      tool('arrange', 'Line up and space out', icons.alignBoxes, (b) => arrangeMenu(v, b), { menu: true }),
      tool('front', 'Bring to front', icons.front, () => { for (const s of chosenEls(v)) restack(v.ydoc, v.slideId, s.id, true) }),
      tool('back', 'Send to back', icons.back, () => { for (const s of chosenEls(v).reverse()) restack(v.ydoc, v.slideId, s.id, false) })
    ],
    [
      tool('undo', 'Undo', icons.undo, () => { const e = editorOf(v); if (e) e.commands.undo?.(); else v.undo.undo() }, { key: 'Mod-Z' }),
      tool('redo', 'Redo', icons.redo, () => { const e = editorOf(v); if (e) e.commands.redo?.(); else v.undo.redo() }, { key: 'Mod-Shift-Z' })
    ],
    [
      tool('theme', 'Theme', icons.theme, (b) => themeMenu(v, b)),
      tool('transition', 'Transition', icons.transition, (b) => transitionMenu(v, b)),
      tool('animate', 'Animate the selected box', icons.animate, (b) => animateMenu(v, b), { menu: true })
    ]
  ]), el('span', { class: 'tool-spacer' }),
  el('button', { type: 'button', class: 'btn tool-presenter', title: 'Show the slides in another window (on a second display, if there is one), with your notes and a timer here', onclick: () => startPresenting(v, true) }, 'Presenter view'),
  el('button', { type: 'button', class: 'btn btn-primary tool-present', onclick: () => startPresenting(v, false) }, 'Present')])
  syncToolbar(v)
}

function syncToolbar (v) {
  const editor = editorOf(v)
  const sel = selectedEl(v)
  const s = sel?.type === 'table' ? cellOf(v, sel) : sel
  press('bold', editor ? editor.isActive('bold') : s?.bold)
  press('italic', editor?.isActive('italic'))
  press('underline', editor?.isActive('underline'))
  press('bullets', editor?.isActive('bulletList'))
  for (const a of ['left', 'center', 'right']) press(`align${a[0].toUpperCase()}${a.slice(1)}`, s && (s.align || 'left') === a)
  const size = document.querySelector('[data-cmd="size"]')
  if (size && document.activeElement !== size) {
    const fromText = editor?.getAttributes('textStyle').fontSize
    const value = fromText ? String(parseFloat(fromText)) : String(s?.size || 20)
    showValue(size, value, value)
  }
  const font = document.querySelector('[data-cmd="font"]')
  if (font && document.activeElement !== font) showValue(font, theme(v.ydoc).font, FONTS.find(([, f]) => f === theme(v.ydoc).font)?.[0] || 'Font')
}

// ---- themes, transitions and presenting -------------------------------------------------

function themeMenu (v, anchor) {
  const current = theme(v.ydoc).name
  openMenu(anchor, [
    { heading: 'Theme for every slide' },
    ...Object.entries(THEMES).map(([key, t]) => ({
      label: t.name,
      checked: current === key,
      icon: `<svg viewBox="0 0 16 16" width="16" height="16"><rect x="1" y="2" width="14" height="12" rx="2" fill="${t.bg}" stroke="#8a8f9b" stroke-width=".8"/><rect x="3.5" y="5" width="7" height="2" rx=".6" fill="${t.title}"/><rect x="3.5" y="9" width="9" height="1.4" rx=".6" fill="${t.fg}"/></svg>`,
      onSelect: () => applyTheme(v.ydoc, key)
    }))
  ], { label: 'Theme' })
}

function transitionMenu (v, anchor) {
  const current = readSlide(v.ydoc, v.slideId)?.transition || 'none'
  let all = false
  const box = el('label', { class: 'check menu-check' }, el('input', { type: 'checkbox', onchange: (e) => { all = e.target.checked } }), 'Apply to every slide')
  openMenu(anchor, [
    { heading: 'How this slide arrives' },
    ...Object.entries(TRANSITIONS).map(([key, label]) => ({ label, checked: current === key, onSelect: () => setTransition(v.ydoc, all ? slideIds(v.ydoc) : [v.slideId], key) })),
    { sep: true },
    { custom: box }
  ], { label: 'Transition' })
}

function startPresenting (v, presenter) {
  if (v.presenting) return
  present(v, { presenter, onEnd: (id) => goTo(v, id) })
}
