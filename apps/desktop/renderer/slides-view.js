// commonSlides window: the slide strip, the slide being edited, speaker
// notes, presenting and printing. Slides are 960 x 540 units, drawn scaled
// to fit; boxes move and resize by dragging, and their text is edited in
// place. Everything edits the file's Y.Doc through @commonplace/slides/model.

import { arrive, wayTo } from './arrive.js'
import { $t } from '@commonplace/words'
import * as Y from 'yjs'
import {
  slideIds, readSlide, addSlide, addText, addImage, updateElement, deleteElement, restack, copyElements, pasteElements,
  deleteSlide, moveSlide, duplicateSlide, groupElements, ungroupElements, withGroups, hideSlide, shownSlides, numberSlides, numbered, theme, slideMap, applyTheme, setTransition, gridOf, wordsOf, LAYOUTS, THEMES, TRANSITIONS, WIDTH, HEIGHT, SLIDES, SLIDE_DATA, DECK
} from '@commonplace/slides/model'
import { ENTRANCES, readEnter, setEnter, moveEnter, turnsOf } from '@commonplace/slides/builds'
import { boundsOf, lineUp, spaceOut, snapTo } from '@commonplace/slides/arrange'
import { createTextEditor } from '@commonplace/slides/editor'
import { $, el, toast, openMenu, cleanError } from './ui.js'
import { icons } from './icons.js'
import { addEmbed, detachEmbed, embedsIn, replaceEmbed, MOST_COLS, MOST_ROWS } from '@commonplace/slides/embeds'
import { embedBar, embedsMenu, pickEmbed, takeAgain, watchEmbeds } from './embed.js'
import { imageOf } from './embed-sources.js'
import { lookFor, withoutBackground } from './subject.js'
import { BOXES, embedsInHtml, picturesIn, readPicture, toBytes, toText } from './clip.js'
import { state, cp } from './state.js'
import { toolButton, toolbarGroups, setToolbar, press, swatchMenu, showValue, TEXT_COLORS, FILL_COLORS } from './toolbar.js'
import { countBy, badges } from './comment-marks.js'
import { scaled, renderSlide, renderBackdrop, boxStyle, boxArt, chartNode, showNumber } from './slide-render.js'
import { drawTable, pressCell, typeIn, stopTyping, tabCell, patchCells, cellOf, clearPicked, tableMenu, insertTable, insertChart, chartPanel, closePanel, drawPanel } from './slide-grid.js'
import { present } from './slides-present.js'
import { applyBrush, borderMenu, brush, endsOf, groupItems, pullEnd, shapeMenu, turn } from './slide-tools.js'
import { isLine } from '@commonplace/slides/shapes'
import { META } from '@commonplace/core/container'

const SIZES = [12, 14, 16, 18, 20, 24, 28, 32, 36, 44, 54, 66, 80]
const BACKGROUNDS = [[$t('White'), '#ffffff'], [$t('Paper'), '#fbfbf9'], [$t('Mist'), '#eef1f6'], [$t('Sand'), '#f3e6cf'], [$t('Sage'), '#e3ece4'], [$t('Ink'), '#1f2430'], [$t('Navy'), '#1d2c4d'], [$t('Forest'), '#1f3a2e']]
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
    redraw: (e) => showAs(v, e),
    sync: () => syncToolbar(v),
    fit: () => fitStage(v),
    boxes: new Map(), // element id -> { node, editor }
    thumbs: new Map(), // slide id -> { node, sig }
    undo: new Y.UndoManager([o.ydoc.getArray(SLIDES), o.ydoc.getMap(SLIDE_DATA), o.ydoc.getMap(DECK)], { trackedOrigins: new Set([null]) })
  }
  v.strip = el('div', { class: 'slide-strip', role: 'listbox', 'aria-label': $t('Slides') })
  v.canvas = el('div', { class: 'slide-canvas' })
  v.stage = el('div', { class: 'slide-stage' }, v.canvas)
  v.notes = el('textarea', { class: 'slide-notes', placeholder: $t('Speaker notes'), 'aria-label': $t('Speaker notes'), spellcheck: 'true' })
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
  const unwire = wireClipboard(v)
  o.embeds = embedsOf(v)
  watchEmbeds(o)
  v.destroy = () => {
    v.gone = true
    unwire()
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
    more: () => [embedsMenu(o)],
    setEditable (writable) {
      if (writable === v.writable) return
      v.writable = writable
      v.notes.readOnly = !writable
      if (!writable) stopTyping(v)
      for (const b of v.boxes.values()) b.editor?.setEditable(writable)
      render(v)
    },
    margin: { element: v.strip },
    find (text) { const id = slideIds(v.ydoc).find((x) => { const s = readSlide(v.ydoc, x); return [...s.elements.map(wordsOf), s.notes || ''].some((w) => w.toLowerCase().includes(text.toLowerCase())) }); if (id) goTo(v, id) },
    sight: { surface: () => v.canvas, place: () => ({ slide: v.slideId }), go: (p) => { if (slideIds(v.ydoc).includes(p.slide)) goTo(v, p.slide) } },
    notes: () => [{ text: $t('{n, plural, one {# slide} other {# slides}}', { n: slideIds(v.ydoc).length }) }],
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
      const shown = shownSlides(v.ydoc)
      const pages = el('div', { class: 'slides-print' }, ...(shown.length ? shown : slideIds(v.ydoc)).map((id) => el('div', { class: 'print-slide' }, scaled(renderSlide(v.ydoc, id), 1280 / WIDTH))))
      return {
        payload: {},
        print: () => { document.body.append(pages); document.body.classList.add('printing-slides'); return () => { pages.remove(); document.body.classList.remove('printing-slides') } }
      }
    },
    comments: {
      current () {
        const n = slideIds(v.ydoc).indexOf(v.slideId) + 1
        if (!n) return null
        return { anchor: { kind: 'slide', id: v.slideId, el: v.selected || undefined }, label: v.selected ? $t('the selected box on slide {n}', { n }) : $t('slide {n}', { n }) }
      },
      label (a) {
        const n = slideIds(v.ydoc).indexOf(a.id) + 1
        return n ? $t('Slide {n}{hasEl, select, true {, a box on it} other {}}', { n, hasEl: Boolean(a.el && readSlide(v.ydoc, a.id)?.elements.some((e) => e.id === a.el)) }) : null
      },
      reveal (a) {
        if (!slideIds(v.ydoc).includes(a.id)) return
        goTo(v, a.id)
        if (a.el && readSlide(v.ydoc, a.id)?.elements.some((e) => e.id === a.el)) { v.selected = a.el; render(v) }
      },
      mark: (threads) => { v.commentCounts = countBy(threads, 'slide'); badges(v.strip, '.slide-thumb[data-slide]', 'data-slide', v.commentCounts) }
    },
    exportFormats: { pptx: $t('PowerPoint (.pptx)'), odp: $t('OpenDocument presentation (.odp)'), pdf: 'PDF' },
    exportHints: { pptx: $t('Opens in PowerPoint, Keynote and Google Slides'), pdf: $t('One page per slide, without hidden slides') },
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
    const sig = JSON.stringify([s.hidden, s.elements.some((e) => e.field) && i, s.bg, theme(v.ydoc), s.backdrop.length, s.elements.map((e) => ({ ...e, src: e.src?.length, text: e.text?.toString(), grid: e.grid && gridOf(e, (t) => t?.toString()) }))])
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
      t.node.classList.toggle('hidden-slide', s.hidden)
      t.node.replaceChildren(el('span', { class: 'thumb-number' }, String(i + 1)), scaled(renderSlide(v.ydoc, id), 150 / WIDTH), el('span', { class: 'thumb-peers' }))
    } else {
      t.node.firstChild.textContent = String(i + 1)
    }
    t.node.setAttribute('aria-selected', String(id === v.slideId))
    t.node.setAttribute('aria-label', s.hidden ? $t('Slide {i}, hidden', { i: i + 1 }) : $t('Slide {i}', { i: i + 1 }))
    t.node.title = s.hidden ? $t('Hidden: skipped when presenting') : ''
    if (v.strip.children[i] !== t.node) v.strip.insertBefore(t.node, v.strip.children[i] || null)
  })
  const add = v.strip.querySelector('.strip-add') || el('button', { type: 'button', class: 'btn btn-quiet strip-add', onclick: (e) => layoutMenu(v, e.currentTarget) }, $t('+ New slide'))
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
      if (e.text && !e.field) {
        const host = el('div', { class: 'slide-el-text' })
        box.node.append(host)
        box.editor = createTextEditor({
          element: host,
          fragment: e.text,
          editable: v.writable,
          placeholder: e.role === 'title' ? $t('Click to add a title') : e.role === 'body' ? $t('Click to add text') : e.type === 'shape' ? '' : $t('Text'),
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
    if (e.field) showNumber(n, slideIds(v.ydoc).indexOf(s.id) + 1)
    n.dataset.valign = e.valign || 'top'
    n.dataset.shape = e.path ? '' : e.shape || ''
    if (e.type === 'table') drawTable(v, box, e)
    const art = JSON.stringify([e.src?.length, e.alt, e.crop, e.flip, e.label, ...(e.type === 'chart' ? [e, gridOf(e), t] : []), ...(e.path ? [e.path, e.w, e.h, e.fill, e.stroke, e.strokeW, e.ends] : [])])
    if (box.art !== art) {
      box.art = art
      n.querySelector(':scope > .slide-picture, :scope > .slide-outline, :scope > .slide-chart, :scope > .slide-kept')?.remove()
      const a = e.type === 'chart' ? chartNode(e, t) : boxArt(e)
      if (a) n.prepend(a)
    }
    n.classList.toggle('slide-line', e.shape === 'line')
    n.classList.toggle('selected', v.selected === e.id || v.also.has(e.id))
    const from = e.from && JSON.stringify([e.from, v.writable])
    if (box.bar !== from) { box.bar = from; n.querySelector(':scope > .embed-bar')?.remove(); if (from) n.append(embedBar(v.o, e.from)) }
    if (turns.has(e.id)) n.dataset.turn = turns.get(e.id); else delete n.dataset.turn
    n.querySelectorAll('.handle').forEach((h) => h.remove())
    if (v.selected === e.id && !v.also.size && v.writable) n.append(...handlesOf(e))
  }
  for (const [id, box] of v.boxes) if (!seen.has(id)) { box.editor?.destroy(); box.node.remove(); v.boxes.delete(id) }
  if (v.selected && !seen.has(v.selected)) v.selected = null
  drawPanel(v)
  fitStage(v)
}

// Its corners and edges, and one to turn it by; for a line, its two ends.
function handlesOf (e) {
  const handle = (h, style) => el('span', { class: `handle handle-${h}`, 'data-handle': h, style })
  if (e.shape === 'line' && !e.rot) return Object.entries(endsOf(e)).map(([k, p]) => handle(k, `left:${p.x - e.x - 5}px;top:${p.y - e.y - 5}px`))
  return [...HANDLES, ...(['table', 'chart', 'kept'].includes(e.type) ? [] : ['turn'])].map((h) => handle(h))
}

// A line while it's being pulled: as it would be, before it is.
function showAs (v, e) {
  const n = v.boxes.get(e.id).node
  Object.assign(n.style, boxStyle(e, theme(v.ydoc)))
  n.querySelector(':scope > .slide-outline')?.replaceWith(boxArt(e))
  for (const [k, p] of Object.entries(endsOf(e))) Object.assign(n.querySelector(`.handle-${k}`)?.style || {}, { left: `${p.x - e.x - 5}px`, top: `${p.y - e.y - 5}px` })
  v.boxes.get(e.id).art = null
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
  const way = wayTo(slideIds(v.ydoc), v.slideId, id)
  stopTyping(v)
  v.picked = null
  v.slideId = id
  v.selected = null
  v.also.clear()
  v.editing = null
  announce(v)
  render(v)
  arrive(v.canvas, 0, way * 14)
}

function select (v, id, { keepEditing = false, alone = false } = {}) {
  if (v.brush && id && v.writable) { const box = readSlide(v.ydoc, v.slideId).elements.find((x) => x.id === id); if (box) applyBrush(v, box) }
  // (One of a group brings the others, until it's picked again by itself.)
  if (id && !alone && !keepEditing) { const all = withGroups(readSlide(v.ydoc, v.slideId)?.elements || [], [id]); if (all.length > 1) { selectAll(v, all); return } }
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
function selectAll (v, picked) {
  const ids = withGroups(readSlide(v.ydoc, v.slideId)?.elements || [], picked)
  select(v, ids.at(-1) || null, { alone: true })
  if (ids.length > 1) { closePanel(v); v.also = new Set(ids.slice(0, -1)); drawStage(v); syncToolbar(v) }
}
const toggleSelected = (v, id) => { const now = chosen(v); const same = withGroups(readSlide(v.ydoc, v.slideId).elements, [id]); selectAll(v, now.includes(id) ? now.filter((x) => !same.includes(x)) : [...now, id]) }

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
    if (e.button === 0 && v.also.size && chosen(v).includes(id) && v.writable) { e.preventDefault(); drag(v, e, id, null, () => select(v, id, { alone: true })); return }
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
    if (['turn', 'start', 'end'].includes(handle)) {
      const box = selectedEl(v)
      const at = (ev) => toSlide(v, ev)
      if (handle === 'turn') turn(v, e, box, at); else pullEnd(v, e, box, handle, at)
      return
    }
    if (!handle) select(v, id)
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
      next = new Map([[id, { x: Math.round(x), y: Math.round(y), w: Math.round(Math.max(20, w)), h: Math.round(Math.max(isLine(el0.shape) ? 1 : 20, h)) }]])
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

// Copied boxes go on the clipboard whole, so they can be pasted in another
// presentation, in its own tab.
let pasted = { text: null, slide: null, times: 0 } // what was copied here last, and how often it's been pasted beside itself

function copyChosen (v, data) {
  const boxes = copyElements(v.ydoc, v.slideId, chosen(v))
  const held = toText(Y.encodeStateAsUpdate(boxes))
  boxes.destroy()
  data.setData(BOXES, held)
  data.setData('text/plain', chosenEls(v).map(wordsOf).filter(Boolean).join('\n'))
  pasted = { text: held, slide: v.slideId, times: 0 }
}

function pasteBoxes (v, text) {
  const boxes = new Y.Doc()
  Y.applyUpdate(boxes, toBytes(text))
  // (On the slide it came from, a little to the side each time.)
  const off = pasted.text === text && pasted.slide === v.slideId ? 16 * ++pasted.times : 0
  selectAll(v, pasteElements(v.ydoc, v.slideId, boxes, { dx: off, dy: off }))
  boxes.destroy()
}

function wireClipboard (v) {
  const mine = (e) => state.open?.view && !document.querySelector('dialog[open]') && !v.presenting && !e.target.closest?.('.slide-text, textarea, input, select, .chart-panel')
  const copy = (e) => {
    if (!mine(e) || !v.selected || String(getSelection())) return
    e.preventDefault()
    copyChosen(v, e.clipboardData)
    if (e.type === 'cut' && v.writable) removeChosen(v)
  }
  const paste = async (e) => {
    if (!mine(e) || !v.writable) return
    const data = e.clipboardData
    const [boxes, html, files] = [data.getData(BOXES), data.getData('text/html'), picturesIn(data)]
    const parts = embedsInHtml(html)
    if (!boxes && !parts.length && !files.length) return
    e.preventDefault()
    try {
      if (boxes) { pasteBoxes(v, boxes); return }
      for (const { from, src } of parts) {
        const got = await takeAgain(from)
        if (got) placeEmbed(v, got); else if (src) await placePicture(v, src, from.what)
      }
      if (!parts.length) for (const f of files) await placePicture(v, await readPicture(f), f.name === 'image.png' ? '' : f.name.replace(/\.\w+$/, ''))
    } catch (err) { toast(cleanError(err)) }
  }
  const drop = async (e) => {
    const files = v.writable ? picturesIn(e.dataTransfer) : []
    if (!files.length) return
    e.preventDefault()
    try { for (const f of files) await placePicture(v, await readPicture(f), f.name.replace(/\.\w+$/, '')) } catch (err) { toast(cleanError(err)) }
  }
  document.addEventListener('copy', copy)
  document.addEventListener('cut', copy)
  document.addEventListener('paste', paste)
  v.stage.addEventListener('dragover', (e) => { if (v.writable && e.dataTransfer.types.includes('Files')) e.preventDefault() })
  v.stage.addEventListener('drop', drop)
  return () => { document.removeEventListener('copy', copy); document.removeEventListener('cut', copy); document.removeEventListener('paste', paste) }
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
  const keys = mod && !e.altKey && { d: () => duplicateChosen(v), g: () => { const ids = chosen(v); if (e.shiftKey) ungroupElements(v.ydoc, v.slideId, ids); else if (ids.length > 1) groupElements(v.ydoc, v.slideId, ids) }, a: () => selectAll(v, readSlide(v.ydoc, v.slideId).elements.map((x) => x.id)) }[e.key.toLowerCase()]
  if (keys) { e.preventDefault(); keys(); return }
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
  openMenu(anchor, Object.entries(LAYOUTS).map(([key, l]) => ({ label: l.name, onSelect: () => newSlide(v, key) })), { label: $t('New slide') })
}

function slideMenu (v, anchor, id) {
  const ids = slideIds(v.ydoc)
  const i = ids.indexOf(id)
  openMenu(anchor, [
    { label: $t('Duplicate slide'), onSelect: () => goTo(v, duplicateSlide(v.ydoc, id)) },
    { label: $t('Move up'), disabled: i === 0, onSelect: () => moveSlide(v.ydoc, id, i - 1) },
    { label: $t('Move down'), disabled: i === ids.length - 1, onSelect: () => moveSlide(v.ydoc, id, i + 1) },
    { label: slideMap(v.ydoc, id).get('hidden') ? $t('Show when presenting') : $t('Hide when presenting'), onSelect: () => hideSlide(v.ydoc, id, !slideMap(v.ydoc, id).get('hidden')) },
    { label: numbered(v.ydoc) ? $t('Remove slide numbers') : $t('Add slide numbers'), onSelect: () => numberSlides(v.ydoc, !numbered(v.ydoc)) },
    { sep: true },
    { label: $t('Delete slide'), danger: true, disabled: ids.length <= 1, onSelect: () => deleteSlide(v.ydoc, id) }
  ], { label: $t('Slide {i}', { i: i + 1 }) })
}

function addAndSelect (v, id) {
  stopTyping(v)
  v.picked = null
  v.selected = id
  announce(v)
  render(v)
}

async function placePicture (v, src, alt) {
  const img = await imageOf(src)
  addAndSelect(v, addImage(v.ydoc, v.slideId, { src, alt, w: img.naturalWidth || 400, h: img.naturalHeight || 300 }))
}

async function insertImage (v) {
  try {
    const img = await cp.pickImage()
    if (img) await placePicture(v, img.src, img.alt)
  } catch (err) { toast(cleanError(err)) }
}

// (As PNG: PowerPoint and Impress don't all read WebP.)
async function cutOut (v, { id, src }) {
  const slide = v.slideId
  const cut = await lookFor(() => withoutBackground(src, 'image/png'))
  if (!cut) return
  v.undo.stopCapturing()
  updateElement(v.ydoc, slide, id, { src: cut })
}

// ---- things from other files (embed.js) ----------------------------------------------------------

function placeEmbed (v, { it, from, heading }) {
  if (it.form === 'table' && (it.rows.length > MOST_ROWS || it.rows[0]?.length > MOST_COLS)) toast($t('A table on a slide can have {MOSTROWS} rows and {MOSTCOLS} columns, so only the first of them were inserted.', { MOSTROWS: MOST_ROWS, MOSTCOLS: MOST_COLS }))
  addAndSelect(v, addEmbed(v.ydoc, v.slideId, it, from, { heading }))
  v.o.lookAtEmbeds()
}

async function insertEmbed (v, only = null) {
  const got = await pickEmbed(v.o.docId, { only })
  if (got && !v.gone) placeEmbed(v, got)
}

function embedsOf (v) {
  const each = (from, fn) => v.ydoc.transact(() => { for (const e of embedsIn(v.ydoc)) if (JSON.stringify(e.from) === JSON.stringify(from)) fn(e) })
  return {
    editable: () => v.writable,
    list: () => embedsIn(v.ydoc),
    replace: (from, it, next, heading) => each(from, (e) => replaceEmbed(v.ydoc, e.slide, e.id, it, next, { heading })),
    detach: (from) => each(from, (e) => detachEmbed(v.ydoc, e.slide, e.id)),
    show (from) { const e = embedsIn(v.ydoc).find((x) => JSON.stringify(x.from) === JSON.stringify(from)); if (e) { goTo(v, e.slide); select(v, e.id) } },
    refresh: () => { for (const b of v.boxes.values()) b.bar = null; if (!v.gone) drawStage(v) }
  }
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
  if (!list.length) { toast($t('Select a box first, or several with Shift.')); return }
  const place = (moves) => v.ydoc.transact(() => { for (const [id, patch] of moves) updateElement(v.ydoc, v.slideId, id, patch) })
  openMenu(anchor, [
    { heading: list.length > 1 ? $t('Align with each other') : $t('Align to slide') },
    ...[['left', $t('Left')], ['center', $t('Center')], ['right', $t('Right')], ['top', $t('Top')], ['middle', $t('Middle')], ['bottom', $t('Bottom')]].map(([side, label]) => ({ label, onSelect: () => place(lineUp(list, side)) })),
    ...(list.length > 1 ? [
      { sep: true },
      { label: $t('Distribute horizontally'), disabled: list.length < 3, hint: list.length < 3 ? $t('Select three or more') : null, onSelect: () => place(spaceOut(list, 'x')) },
      { label: $t('Distribute vertically'), disabled: list.length < 3, onSelect: () => place(spaceOut(list, 'y')) },
      { label: $t('Same width'), onSelect: () => place(new Map(list.map((x) => [x.id, { w: selectedEl(v).w }]))) },
      { label: $t('Same height'), onSelect: () => place(new Map(list.map((x) => [x.id, { h: selectedEl(v).h }]))) },
      { sep: true }
    ] : []),
    ...groupItems(v, list)
  ], { label: $t('Align') })
}

function animateMenu (v, anchor) {
  const list = chosenEls(v)
  if (!list.length) { toast($t('Select an object first to animate it.')); return }
  const ids = list.map((x) => x.id)
  const now = list.map(readEnter)
  const same = now[0] && now.every((x) => x?.how === now[0].how) ? now[0] : null
  const set = (patch) => setEnter(v.ydoc, v.slideId, ids, patch)
  const slide = readSlide(v.ydoc, v.slideId)
  const turn = turnsOf(slide).get(ids[0])
  openMenu(anchor, [
    { heading: turn ? $t('Appears on click {turn}', { turn }) : $t('Appears during the presentation') },
    { label: $t('With the slide'), checked: !now.some(Boolean), onSelect: () => set({ how: null }) },
    ...Object.entries(ENTRANCES).map(([how, label]) => ({ label, checked: same?.how === how, onSelect: () => set({ how }) })),
    ...(now.some(Boolean) ? [
      { sep: true },
      { label: $t('With previous'), checked: now.every((x) => !x || x.with), onSelect: () => set({ with: !now.every((x) => !x || x.with) }) },
      list.some((x) => x.text) && !/\.(odp|otp)$/i.test(v.o.local?.rel || '') ? { label: $t('Line by line'), checked: now.some((x) => x?.lines), onSelect: () => set({ lines: !now.some((x) => x?.lines) }) } : null,
      ids.length === 1 ? { label: $t('Move earlier'), disabled: turn === 1 && !now[0].with, onSelect: () => moveEnter(v.ydoc, v.slideId, ids[0], -1) } : null,
      ids.length === 1 ? { label: $t('Move later'), onSelect: () => moveEnter(v.ydoc, v.slideId, ids[0], 1) } : null
    ].filter(Boolean) : [])
  ], { label: $t('Animate') })
}

function renderToolbar (v) {
  const tool = toolButton
  const size = el('select', {
    class: 'tool-select tool-size',
    'data-cmd': 'size',
    'aria-label': $t('Text size'),
    onchange: (e) => textCommand(v, (c) => c.setFontSize(`${e.target.value}px`), () => ({ size: Number(e.target.value) }))
  }, ...SIZES.map((n) => el('option', { value: String(n) }, String(n))))
  const font = el('select', {
    class: 'tool-select tool-font',
    'data-cmd': 'font',
    'aria-label': $t('Font for the entire presentation'),
    title: $t('Font for the entire presentation'),
    onchange: (e) => v.ydoc.getMap(DECK).set('font', e.target.value)
  }, ...FONTS.map(([label, value]) => el('option', { value }, label)))
  setToolbar([...toolbarGroups([
    [
      tool('newSlide', $t('New slide'), icons.plus, (b) => layoutMenu(v, b)),
      tool('text', $t('Text box'), el('span', { class: 'tool-text' }, 'T'), () => addAndSelect(v, addText(v.ydoc, v.slideId, {}))),
      tool('shape', $t('Shapes and lines'), icons.shape, (b) => shapeMenu(v, b, (id) => addAndSelect(v, id))),
      tool('image', $t('Image or content from another file'), icons.image, (b) => openMenu(b, [
        { label: $t('Image from this computer…'), onSelect: () => insertImage(v) },
        { label: $t('From another file…'), hint: $t('A chart, cells, a slide, a drawing, a photo, a map or tasks'), onSelect: () => insertEmbed(v) },
        ...(selectedEl(v)?.type === 'image' ? [{ sep: true }, { label: $t('Remove background'), hint: $t('Of the selected image'), onSelect: () => cutOut(v, selectedEl(v)) }] : [])
      ], { label: $t('Insert') })),
      tool('table', $t('Table'), icons.table, (b) => { const s = selectedEl(v); if (s?.type === 'table') tableMenu(v, b, s); else insertTable(v, b, (id) => addAndSelect(v, id), () => insertEmbed(v, ['sheet', 'table'])) }),
      tool('chart', $t('Chart'), icons.chart, (b) => { const s = selectedEl(v); if (s?.type === 'chart') chartPanel(v, s.id); else insertChart(v, b, (id) => { addAndSelect(v, id); chartPanel(v, id) }, () => insertEmbed(v, ['sheet'])) })
    ],
    [
      font,
      size,
      tool('bold', $t('Bold'), el('b', {}, 'B'), () => textCommand(v, (c) => c.toggleBold(), (s) => ({ bold: !s.bold })), { key: 'Mod-B' }),
      tool('italic', $t('Italic'), el('i', {}, 'I'), () => textCommand(v, (c) => c.toggleItalic())),
      tool('underline', $t('Underline'), el('u', {}, 'U'), () => textCommand(v, (c) => c.toggleUnderline())),
      tool('color', $t('Text color'), icons.color, (b) => swatchMenu(b, $t('Text color'), TEXT_COLORS.concat([[$t('White'), '#ffffff']]), (c) => textCommand(v, (x) => x.setColor(c), () => ({ color: c })), () => textCommand(v, (x) => x.unsetColor(), () => ({ color: null })), $t('Theme color')))
    ],
    [
      tool('alignLeft', $t('Align left'), icons.alignLeft, () => textCommand(v, null, () => ({ align: 'left' }))),
      tool('alignCenter', $t('Center'), icons.alignCenter, () => textCommand(v, null, () => ({ align: 'center' }))),
      tool('alignRight', $t('Align right'), icons.alignRight, () => textCommand(v, null, () => ({ align: 'right' }))),
      tool('bullets', $t('Bulleted list'), icons.bullets, () => textCommand(v, (c) => c.toggleBulletList()))
    ],
    [
      tool('fill', $t('Fill color'), icons.highlight, (b) => {
        const s = selectedEl(v)
        if (!['shape', 'table'].includes(s?.type)) { toast($t('Select a shape or a table first.')); return }
        const set = (fill) => (s.type === 'table' ? patchCells(v, s, { fill }) : updateElement(v.ydoc, v.slideId, s.id, { fill }))
        swatchMenu(b, $t('Fill color'), FILL_COLORS.concat([[$t('Ink'), '#1f2430'], [$t('Accent'), '#284b8c']]), set, () => set(null), s.type === 'table' ? $t('Table default') : $t('No fill'))
      }),
      tool('border', $t('Border and line style'), icons.border, (b) => borderMenu(v, b, chosenEls(v), TEXT_COLORS.concat([[$t('White'), '#ffffff']])), { menu: true }),
      tool('brush', $t('Copy formatting'), icons.brush, () => brush(v, selectedEl(v), () => syncToolbar(v))),
      tool('background', $t('Slide background'), icons.pageSetup, (b) => swatchMenu(b, $t('Slide background'), BACKGROUNDS, (c) => slideMap(v.ydoc, v.slideId)?.set('bg', c))),
      tool('arrange', $t('Align, distribute and group'), icons.alignBoxes, (b) => arrangeMenu(v, b), { menu: true }),
      tool('front', $t('Bring to front'), icons.front, () => { for (const s of chosenEls(v)) restack(v.ydoc, v.slideId, s.id, true) }),
      tool('back', $t('Send to back'), icons.back, () => { for (const s of chosenEls(v).reverse()) restack(v.ydoc, v.slideId, s.id, false) })
    ],
    [
      tool('undo', $t('Undo'), icons.undo, () => { const e = editorOf(v); if (e) e.commands.undo?.(); else v.undo.undo() }, { key: 'Mod-Z' }),
      tool('redo', $t('Redo'), icons.redo, () => { const e = editorOf(v); if (e) e.commands.redo?.(); else v.undo.redo() }, { key: 'Mod-Shift-Z' })
    ],
    [
      tool('theme', $t('Theme'), icons.theme, (b) => themeMenu(v, b)),
      tool('transition', $t('Transition'), icons.transition, (b) => transitionMenu(v, b)),
      tool('animate', $t('Animate the selected object'), icons.animate, (b) => animateMenu(v, b), { menu: true })
    ]
  ]), el('span', { class: 'tool-spacer' }),
  el('button', { type: 'button', class: 'btn tool-presenter', title: $t('Presents in another window (on a second display if available), with your notes and a timer here'), onclick: () => startPresenting(v, true) }, $t('Presenter view')),
  el('button', { type: 'button', class: 'btn btn-primary tool-present', onclick: () => startPresenting(v, false) }, $t('Present'))])
  syncToolbar(v)
}

function syncToolbar (v) {
  const editor = editorOf(v)
  const sel = selectedEl(v)
  const s = sel?.type === 'table' ? cellOf(v, sel) : sel
  press('brush', v.brush)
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
  if (font && document.activeElement !== font) showValue(font, theme(v.ydoc).font, FONTS.find(([, f]) => f === theme(v.ydoc).font)?.[0] || $t('Font'))
}

// ---- themes, transitions and presenting -------------------------------------------------

function themeMenu (v, anchor) {
  const current = theme(v.ydoc).name
  openMenu(anchor, [
    { heading: $t('Theme for all slides') },
    ...Object.entries(THEMES).map(([key, t]) => ({
      label: t.name,
      checked: current === key,
      icon: `<svg viewBox="0 0 16 16" width="16" height="16"><rect x="1" y="2" width="14" height="12" rx="2" fill="${t.bg}" stroke="#8a8f9b" stroke-width=".8"/><rect x="3.5" y="5" width="7" height="2" rx=".6" fill="${t.title}"/><rect x="3.5" y="9" width="9" height="1.4" rx=".6" fill="${t.fg}"/></svg>`,
      onSelect: () => applyTheme(v.ydoc, key)
    }))
  ], { label: $t('Theme') })
}

function transitionMenu (v, anchor) {
  const current = readSlide(v.ydoc, v.slideId)?.transition || 'none'
  let all = false
  const box = el('label', { class: 'check menu-check' }, el('input', { type: 'checkbox', onchange: (e) => { all = e.target.checked } }), $t('Apply to all slides'))
  openMenu(anchor, [
    { heading: $t('Transition for this slide') },
    ...Object.entries(TRANSITIONS).map(([key, label]) => ({ label, checked: current === key, onSelect: () => setTransition(v.ydoc, all ? slideIds(v.ydoc) : [v.slideId], key) })),
    { sep: true },
    { custom: box }
  ], { label: $t('Transition') })
}

function startPresenting (v, presenter) {
  if (v.presenting) return
  present(v, { presenter, onEnd: (id) => goTo(v, id) })
}
