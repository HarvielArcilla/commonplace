// Dashboards, in commonSheets: tiles on a grid, each a chart, a number, a
// table or words, reading spreadsheets, tables, projects and data files as
// they are now (dashboard-data.js). Setting one up is dashboard-panel.js.
//
// What a tile came to is kept in the dashboard, so people who don't have the
// file it reads see it too, as it was when somebody who does last looked.

import { $t, listed, within } from '@commonplace/words'
import * as Y from 'yjs'
import { COLUMNS, settle, stacked } from '@commonplace/dashboard/grid'
import { addTile, copyTile, deleteTile, keepShown, readShown, readTiles, updateTile, DASH, KINDS, SHOWN, TILES } from '@commonplace/dashboard/model'
import { list, runSlowly, suggest, stepName, stepOn, trend, REST } from '@commonplace/dashboard/query'
import { markOf } from '@commonplace/core/embed'
import { META } from '@commonplace/core/container'
import { $, ago, el, openMenu, svg } from './ui.js'
import { icons, kindIcon } from './icons.js'
import { state, openFile } from './state.js'
import { labeledButton, setToolbar, toolButton, toolbarGroups } from './toolbar.js'
import { Sources } from './dashboard-data.js'
import { chartTile, numberTile, tableTile, wordsTile } from './dashboard-tiles.js'
import { openTilePanel, closeTilePanel } from './dashboard-panel.js'
import { drawFilter, filterWords, sameName } from './dashboard-filters.js'
import { countBy, badges } from './comment-marks.js'
import { pageWith } from './printable.js'

const ROW = 40 // px
const GAP = 14
const NARROW = 720 // px: under this, one column

export function mountDashboard (o) {
  const v = {
    o,
    ydoc: o.ydoc,
    writable: false,
    sources: new Sources(),
    chosen: new Map(), // a column's name -> { name, op, value }: this person's own filters
    came: new Map(), // tile -> { key, state, answer, trend, away }: what each came to, last worked out
    nodes: new Map(), // tile -> its node
    undo: new Y.UndoManager([o.ydoc.getMap(TILES), o.ydoc.getMap(DASH)], { trackedOrigins: new Set([null]) }),
    picked: null,
    gone: false
  }
  v.grid = el('div', { class: 'dash-grid' })
  v.strip = el('div', { class: 'dash-filters' })
  v.empty = el('div', { class: 'empty dash-empty' })
  v.root = el('div', { class: 'dash-app' }, v.strip, v.empty, v.grid)
  $('#desk').replaceChildren(v.root)

  let frame = 0
  const soon = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(v) }) }
  v.soon = soon
  const roots = [TILES, DASH, SHOWN].map((n) => o.ydoc.getMap(n))
  for (const r of roots) r.observe(soon)
  let files = 0
  const onFiles = () => { clearTimeout(files); files = setTimeout(() => work(v), 700) }
  window.addEventListener('commonplace:files', onFiles)
  const sized = new ResizeObserver(soon)
  sized.observe(v.root)
  const themed = new MutationObserver(() => { for (const n of v.nodes.values()) n.drawn = null; soon() })
  themed.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  // (A "this month" is another month after midnight.)
  const hour = setInterval(() => { v.came.clear(); work(v) }, 3600e3)

  return {
    focus: () => v.root.focus?.(),
    margin: false,
    setEditable (writable) {
      if (writable === v.writable && v.set) return
      v.writable = writable
      v.set = true
      v.root.classList.toggle('editable', writable)
      setToolbar(writable ? toolbar(v) : [])
      if (!writable) closeTilePanel(v)
      soon()
    },
    comments: {
      current: () => (v.picked ? { anchor: { kind: 'tile', id: v.picked }, label: nameOf(readTiles(v.ydoc).find((t) => t.id === v.picked)) } : null),
      label: (a) => { const t = readTiles(v.ydoc).find((x) => x.id === a.id); return t ? nameOf(t) : null },
      reveal: (a) => v.nodes.get(a.id)?.scrollIntoView({ block: 'center', behavior: 'smooth' }),
      mark: (threads) => { v.commentCounts = countBy(threads, 'tile'); badges(v.root, '.dash-tile[data-tile]', 'data-tile', v.commentCounts) }
    },
    notes: () => { const n = readTiles(v.ydoc).length; return [{ text: $t('{n, plural, one {# tile} other {# tiles}}', { n }) }] },
    preview (update) {
      const ydoc = new Y.Doc()
      Y.applyUpdate(ydoc, update)
      const shown = el('div', { class: 'dash-app' }, el('div', { class: 'dash-grid' }))
      v.root.hidden = true
      $('#desk').append(shown)
      // (As it was set out, with what each came to now.)
      const past = { ...v, ydoc, root: shown, grid: shown.firstChild, nodes: new Map(), came: new Map(), chosen: new Map(), strip: el('div'), empty: el('div'), writable: false, still: true }
      past.soon = () => draw(past)
      draw(past)
      return { title: ydoc.getMap(META).get('title') || '', close () { shown.remove(); ydoc.destroy(); v.root.hidden = false } }
    },
    async exportPayload () {
      const page = v.root.cloneNode(true)
      return { payload: { page: await pageWith(page, 'printing-dashboard'), width: v.root.clientWidth, height: v.root.scrollHeight + 1 } }
    },
    exportFormats: { pdf: 'PDF' },
    destroy () {
      v.gone = true
      cancelAnimationFrame(frame)
      clearTimeout(files)
      clearInterval(hour)
      for (const r of roots) r.unobserve(soon)
      window.removeEventListener('commonplace:files', onFiles)
      sized.disconnect()
      themed.disconnect()
      v.undo.destroy()
    }
  }
}

const nameOf = (t) => (t ? t.title || (t.kind === 'words' ? t.words.replace(/[#*_]/g, '').trim().split('\n')[0].slice(0, 60) : t.from?.part && t.from.what) || KINDS[t.kind] : null)

function toolbar (v) {
  const add = (kind) => () => { const id = addTile(v.ydoc, kind); v.picked = id; draw(v); v.nodes.get(id)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); openTilePanel(v, id) }
  return toolbarGroups([
    [toolButton('undo', $t('Undo'), icons.undo, () => v.undo.undo(), { key: 'Mod-Z' }), toolButton('redo', $t('Redo'), icons.redo, () => v.undo.redo(), { key: 'Mod-Shift-Z' })],
    [labeledButton('chart', $t('Chart'), icons.chart, add('chart')), labeledButton('number', $t('Number'), icons.math, add('number')), labeledButton('table', $t('Table'), icons.table, add('table')), labeledButton('words', $t('Text'), icons.color, add('words')), labeledButton('filter', $t('Filter'), icons.filter, add('filter'))]
  ])
}

// ---- working out ------------------------------------------------------------------------------

const rest = () => new Promise((resolve) => setTimeout(resolve))
const reads = (t) => ['chart', 'number', 'table'].includes(t.kind)
const filtersOf = (v) => [...v.chosen.values()]

// Works out every tile whose rows, question or filters are different.
let turn = 0
async function work (v) {
  const mine = v.turn = ++turn
  const over = () => v.gone || v.turn !== mine
  const tiles = readTiles(v.ydoc)
  v.sources.keep(new Set(tiles.map((t) => t.from?.file)))
  const filters = filtersOf(v)
  for (const t of tiles) {
    if (!reads(t) || !t.from) continue
    const key = JSON.stringify([t.kind, t.from.file, t.from.part, t.ask, filters])
    const was = v.came.get(t.id)
    if (was?.key === key && !v.sources.stale(t.from)) continue
    const got = await v.sources.read(t.from)
    if (over()) return
    const now = new Date()
    const next = { key, from: JSON.stringify(t.from), away: got.away || null }
    if (got.rows) {
      v.cols ||= new Map()
      const first = !v.cols.has(t.id)
      if (v.fresh === t.id) { v.fresh = null; updateTile(v.ydoc, t.id, { ask: suggest(t.kind, got.rows.cols) }); v.cols.set(t.id, got.rows.cols); return } // (drawn, and asked, again)
      v.cols.set(t.id, got.rows.cols)
      if (v.panelOpen && v.picked === t.id && (first || was?.from !== JSON.stringify(t.from))) v.panelDraw()
      if (t.kind === 'table' && !t.ask.by && !t.ask.values?.length) next.answer = list(got.rows, t.ask, { filters, now })
      else next.answer = await runSlowly(got.rows, t.ask, { filters, now, rest })
      if (t.kind === 'number') next.trend = trend(got.rows, t.ask, { filters, now })
      if (over()) return
      // For those who don't have the file. (Not what my own filters made of it.)
      if (v.writable && !filters.length) { const kept = { answer: next.answer, trend: next.trend || null }; keepShown(v.ydoc, t.id, markOf([t.kind, kept]), kept) }
    }
    v.came.set(t.id, next)
    v.soon()
    await rest()
    if (over()) return
  }
}

// ---- drawing ------------------------------------------------------------------------------------

export function draw (v) {
  if (v.gone) return
  const tiles = readTiles(v.ydoc)
  const width = v.grid.clientWidth || v.root.clientWidth - 48
  const narrow = v.root.clientWidth < NARROW
  const { places, tall } = narrow ? stacked(tiles) : settle(v.moving ? tiles.map((t) => (t.id === v.moving.id ? { ...t, ...v.moving } : t)) : tiles, v.moving?.id)
  const col = (width + GAP) / COLUMNS
  v.col = col
  v.narrow = narrow
  drawFilters(v, tiles)
  v.empty.replaceChildren(...(tiles.length ? [] : welcome(v)))
  v.empty.hidden = tiles.length > 0
  v.grid.style.height = `${tall * ROW - (tall ? GAP : 0)}px`
  for (const t of tiles) {
    const p = places.get(t.id)
    let node = v.nodes.get(t.id)
    if (!node) { node = tileNode(v, t.id); v.nodes.set(t.id, node); v.grid.append(node) }
    const size = [Math.round(p.w * col - GAP), p.h * ROW - GAP]
    Object.assign(node.style, { transform: `translate(${Math.round(p.x * col)}px, ${p.y * ROW}px)`, width: `${size[0]}px`, height: `${size[1]}px` })
    node.className = `dash-tile dt-is-${t.kind}${v.picked === t.id ? ' picked' : ''}${v.moving?.id === t.id ? ' moving' : ''}`
    fill(v, node, t, size)
  }
  for (const [id, node] of v.nodes) if (!places.has(id)) { node.remove(); v.nodes.delete(id); v.came.delete(id) }
  if (v.commentCounts) badges(v.root, '.dash-tile[data-tile]', 'data-tile', v.commentCounts)
  if (!v.moving) work(v)
}

const welcome = (v) => [
  el('h2', {}, $t('Dashboard')),
  el('p', {}, $t('Charts and figures from your spreadsheets, tables, projects and data files, always up to date.')),
  v.writable ? el('div', { class: 'bar-actions' }, el('button', { type: 'button', class: 'btn btn-primary', onclick: () => { const id = addTile(v.ydoc, 'chart'); v.picked = id; draw(v); openTilePanel(v, id) } }, $t('Add a chart'))) : null
].filter(Boolean)

// What a tile shows now: worked out here, or as it was kept.
function shownFor (v, t) {
  const came = v.came.get(t.id)
  if (came?.answer) return { ...came, live: true }
  const kept = readShown(v.ydoc, t.id)
  if (kept && (came?.away || !came)) return { answer: kept.answer, trend: kept.trend, away: came?.away, at: kept.at }
  return came || {}
}

function fill (v, node, t, [w, h]) {
  const s = reads(t) ? shownFor(v, t) : {}
  const filtered = filtersOf(v).filter((f) => v.cols?.get(t.id)?.some((c) => sameName(c.name, f.name)))
  const sig = JSON.stringify([t.kind, t.title, t.look, t.words, t.column, t.from?.file, w, h, v.writable, t.kind === 'filter' ? filtersOf(v) : filtered.length, t.kind === 'filter' ? [...(v.cols?.values() || [])].length : null, s.away, s.at])
  if (node.drawn === sig && node.answer === (s.answer || null)) return
  node.drawn = sig
  node.answer = s.answer || null
  const head = node.firstChild
  const named = t.title || (reads(t) ? autoTitle(s.answer, t) : '')
  head.replaceChildren(el('h3', {}, named), ...[
    s.away && s.answer ? el('button', { type: 'button', class: 'dt-away', title: awayWords(t, s), 'aria-label': awayWords(t, s) }, svg(icons.clock)) : null,
    el('button', { type: 'button', class: 'dt-more', 'aria-label': $t('{named}: more options', { named: named || KINDS[t.kind] }), 'aria-haspopup': 'menu', onclick: (e) => { e.stopPropagation(); tileMenu(v, t, e.currentTarget) } }, svg(icons.more))
  ].filter(Boolean))
  head.hidden = !named && !v.writable && t.kind === 'words'
  const body = node.children[1]
  const [bw, bh] = [w - 28, h - (named ? 50 : 28)]
  body.replaceChildren(inside(v, t, s, bw, bh))
}

function inside (v, t, s, width, height) {
  if (t.kind === 'words') return t.words.trim() ? wordsTile(t.words) : el('p', { class: 'dt-none' }, v.writable ? $t('Add text') : '')
  if (t.kind === 'filter') return drawFilter(v, t)
  if (!t.from) return el('p', { class: 'dt-none' }, v.writable ? $t('Choose what to show') : '')
  if (!s.answer) return el('p', { class: 'dt-none' }, !s.away ? $t('Loading…') : s.away === 'none' ? $t('From “{name}”, which you don’t have access to', { name: t.from.name || $t('a file') }) : s.away === 'gone' ? $t('No longer in “{name}”', { name: t.from.name || $t('its file') }) : s.away)
  if (t.kind === 'number') return numberTile(s.answer, s.trend)
  if (t.kind === 'table') return tableTile(s.answer)
  const col = v.cols?.get(t.id)?.find((c) => c.id === t.ask.by)
  const f = col && v.chosen.get(col.name.toLowerCase())
  return chartTile(s.answer, t.look, { width, height, onPick: s.live && col ? (i) => pick(v, col, t, s.answer, i) : null, chosen: f?.op === 'in' ? new Set(f.value) : null })
}

// A bar clicked: only the rows it's made of, everywhere there's a column
// called the same. Again: all of them.
function pick (v, col, t, a, i) {
  const key = a.keys[i]
  if (key === REST) return
  const name = col.name.toLowerCase()
  const f = a.step ? { name: col.name, op: 'between', value: [key, stepOn(stepOn(key, a.step), 'day', -1)], says: stepName(key, a.step) } : { name: col.name, op: 'in', value: [key] }
  if (JSON.stringify(v.chosen.get(name)?.value) === JSON.stringify(f.value)) v.chosen.delete(name); else v.chosen.set(name, f)
  v.soon()
}

const autoTitle = (a, t) => {
  if (!a) return t.from?.what || ''
  if (a.rows || !a.totals) return t.from?.what || ''
  const what = listed(a.totals.map((x) => x.name))
  return a.by ? $t('{what} by {by}', { what, by: within(a.by) }) : what
}
const awayWords = (t, s) => $t('Data from {ago}{isNone, select, true {. The source, “{name}”, isn’t shared with you} other {{isGone, select, true {. No longer in “{name2}”} other {}}}}', { ago: ago(s.at), name: s.away === 'none' ? t.from.name : '', name2: !(s.away === 'none') && s.away === 'gone' ? t.from.name : '', isGone: !(s.away === 'none') && s.away === 'gone', isNone: s.away === 'none' })

// The filters in use that no tile here sets, and taking them off.
function drawFilters (v, tiles) {
  const own = new Set(tiles.filter((t) => t.kind === 'filter').map((t) => t.column.toLowerCase()))
  const loose = [...v.chosen].filter(([name]) => !own.has(name))
  v.strip.hidden = !loose.length
  v.strip.replaceChildren(...loose.map(([name, f]) => el('button', { type: 'button', class: 'dash-chip', title: $t('Clear filters'), onclick: () => { v.chosen.delete(name); v.soon() } }, `${f.name}: ${filterWords(f)}`, el('span', { 'aria-hidden': 'true' }, '×'))))
}

function tileMenu (v, t, anchor) {
  const f = t.from && state.files.find((x) => x.docId === t.from.file && !x.trashedAt)
  openMenu(anchor, [
    v.writable ? { label: $t('Set up…'), icon: icons.filter, onSelect: () => { v.picked = t.id; draw(v); openTilePanel(v, t.id) } } : null,
    f ? { label: $t('Open {title}', { title: f.title || t.from.name }), icon: kindIcon(f.kind, f.thumb?.kind), onSelect: () => openFile(f.docId) } : null,
    v.writable ? { label: $t('Duplicate'), icon: icons.plus, onSelect: () => copyTile(v.ydoc, t.id) } : null,
    v.writable ? { label: $t('Delete'), danger: true, onSelect: () => { if (v.picked === t.id) { v.picked = null; closeTilePanel(v) } deleteTile(v.ydoc, t.id) } } : null
  ].filter(Boolean), { label: nameOf(t), align: 'end' })
}

// ---- moving and sizing --------------------------------------------------------------------------

function tileNode (v, id) {
  const node = el('article', { class: 'dash-tile', 'data-tile': id, tabindex: '0' }, el('header', { class: 'dt-head' }), el('div', { class: 'dt-body' }), el('span', { class: 'dt-grip', 'aria-hidden': 'true' }))
  const tile = () => readTiles(v.ydoc).find((t) => t.id === id)
  const select = () => {
    if (!v.writable || v.picked === id) return
    v.picked = id
    draw(v)
    if (v.panelOpen) openTilePanel(v, id)
  }
  node.addEventListener('pointerdown', (e) => {
    if (!v.writable || e.button !== 0 || e.target.closest('button, input, select, a')) return
    const sizing = e.target.classList.contains('dt-grip')
    if (!sizing && !e.target.closest('.dt-head') && !tileBare(e)) { select(); return }
    if (v.narrow) { select(); return }
    e.preventDefault()
    node.focus({ preventScroll: true })
    const t = tile()
    const from = { x: e.clientX, y: e.clientY }
    node.setPointerCapture(e.pointerId)
    const move = (ev) => {
      const dx = Math.round((ev.clientX - from.x) / v.col)
      const dy = Math.round((ev.clientY - from.y) / ROW)
      if (!v.moving && !dx && !dy) return
      const next = sizing ? { id, w: Math.max(2, Math.min(COLUMNS - t.x, t.w + dx)), h: Math.max(2, t.h + dy) } : { id, x: Math.max(0, Math.min(COLUMNS - t.w, t.x + dx)), y: Math.max(0, startY + dy) }
      if (JSON.stringify(next) === JSON.stringify(v.moving)) return
      v.moving = next
      v.soon()
    }
    const startY = settle(readTiles(v.ydoc)).places.get(id).y
    const up = () => {
      for (const [k, fn] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) node.removeEventListener(k, fn)
      const to = v.moving
      v.moving = null
      if (to) { const { id: _, ...patch } = to; place(v, id, patch) } else select()
      draw(v)
    }
    for (const [k, fn] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) node.addEventListener(k, fn)
  })
  node.addEventListener('dblclick', (e) => { if (v.writable && !e.target.closest('button, select, input')) { v.picked = id; draw(v); openTilePanel(v, id) } })
  // Arrows move it, with Shift they size it.
  node.addEventListener('keydown', (e) => {
    if (!v.writable || e.target !== node) return
    const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] || []
    const t = tile()
    if (dx != null) { e.preventDefault(); place(v, id, e.shiftKey ? { w: Math.max(2, Math.min(COLUMNS - t.x, t.w + dx)), h: Math.max(2, t.h + dy) } : { x: Math.max(0, Math.min(COLUMNS - t.w, t.x + dx)), y: Math.max(0, t.y + dy * (dy < 0 ? 1 : t.h)) }) }
    if (e.key === 'Enter') { v.picked = id; draw(v); openTilePanel(v, id) }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteTile(v.ydoc, id) }
  })
  return node
}
const tileBare = (e) => Boolean(e.target.closest('.dt-is-words .dt-body, .dt-is-number .dt-body')) // (nothing in them to click)

// Puts a tile somewhere, and those it moved aside where they now are, so the
// next change starts from what's seen.
function place (v, id, patch) {
  const { places } = settle(readTiles(v.ydoc).map((t) => (t.id === id ? { ...t, ...patch } : t)), id)
  v.ydoc.transact(() => { for (const [k, p] of places) updateTile(v.ydoc, k, p) })
}
