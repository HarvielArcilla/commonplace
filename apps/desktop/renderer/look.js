// A look at a file without opening it: Space, on what's chosen in the Drive
// or under the pointer. Arrows go on to the next, Space or Escape puts it
// away, Enter opens it. And getting about the Drive's list by keyboard.
//
// Each row or card in the list has `item`: { key, title, open(), source
// ({ docId } or { rootId, rel }; none for a folder), file (the Drive's
// record), edit (another way in: [label, fn]) }.

import { $t } from '@commonplace/words'
import { undrawn, drawTo } from './long-list.js'
import * as Y from 'yjs'
import { $, el, cleanError } from './ui.js'
import { cp } from './state.js'
import { pageFrame } from './page-frame.js'

// What's shown, by kind; each gives { node, stop? } (or a promise of it).
const SHOWS = {
  image: (p) => ({ node: el('div', { class: 'look-media' }, el('img', { src: p.src, alt: p.title })) }),
  video: (p) => { const video = el('video', { src: p.src, controls: true, preload: 'metadata' }); return { node: el('div', { class: 'look-media' }, video), stop: () => { video.pause(); video.removeAttribute('src'); video.load() } } },
  audio: (p) => { const audio = el('audio', { src: p.src, controls: true, preload: 'metadata' }); return { node: el('div', { class: 'look-media' }, audio), stop: () => audio.pause() } },
  page: (p) => ({ node: pageFrame(p.id, p.title).frame }),
  async pdf (p) {
    const { mountPdf } = await import('./pdf-view.js')
    const node = el('div', { class: 'look-pdf' })
    const viewer = mountPdf({ parent: node, src: p.src, onError: () => node.replaceChildren(sorry()) })
    return { node, stop: () => viewer.destroy() }
  },
  async book (p) {
    const { mountBook } = await import('./books/book-view.js')
    const node = el('div', { class: 'file-stage-book look-book' })
    // (It measures itself, so it's made once it's in the window.)
    let book = null
    return { node, start: async () => { book = await mountBook({ parent: node, src: p.src, convert: p.convert, onError: () => node.replaceChildren(sorry()) }) }, stop: () => book?.destroy() }
  },
  async view (p) {
    const { mountViewer } = await import('./viewers.js')
    const node = el('div', { class: 'file-stage-view look-view' })
    let viewer = null
    return { node, start: () => { viewer = mountViewer(node, p.view, { ...p.source, look: true }, p.title) }, stop: () => viewer?.destroy() }
  },
  text: (p) => code(p.text, p.title),
  doc: (p) => (DOCS[p.of] || cover)(p)
}

const docOf = (p) => { const d = new Y.Doc(); Y.applyUpdate(d, p.state); return d }
async function code (text, name) {
  const { createCodeViewer } = await import('@commonplace/code/editor')
  const node = el('div', { class: 'look-code' })
  const viewer = createCodeViewer({ parent: node, text: text.slice(0, 1e6), fileName: name })
  return { node, stop: () => viewer.destroy() }
}
async function words (p) {
  const [{ mathMarkdown }, { clean }] = await Promise.all([import('./math-markdown.js'), import('./rendered.js')])
  const node = el('div', { class: 'look-page' })
  const root = node.attachShadow({ mode: 'open' })
  // (Pictures kept elsewhere aren't fetched for a look.)
  root.innerHTML = `<style>${PAGE}</style><article>${clean(mathMarkdown(p.text.replace(/^---\n[\s\S]*?\n---\n/, ''))).replace(/<img[^>]+src="(?!data:)[^>]*>/g, '')}</article>`
  root.addEventListener('click', (e) => { if (e.composedPath().some((n) => n.tagName === 'A')) e.preventDefault() })
  return { node: el('div', { class: 'look-paper' }, node) }
}
const svgShow = async (p, make) => {
  const ydoc = docOf(p)
  const g = document.createElement('canvas').getContext('2d')
  const node = el('div', { class: 'look-media look-board' })
  node.innerHTML = await make(ydoc, (faceOf) => (text, size, font, weight) => { g.font = `${weight || ''} ${size}px ${faceOf(font)}`; return g.measureText(text).width })
  ydoc.destroy()
  return { node }
}

const DOCS = {
  markdown: words,
  paged: words,
  code: (p) => code(p.text, p.title),
  sheet: (p) => ({ node: el('div', { class: 'look-sheet' }, el('table', { class: 'view-table' }, el('tbody', {}, ...p.rows.map((r, i) => el('tr', {}, el('td', { class: 'view-n' }, String(i + 1)), ...r.map((c) => el('td', { class: /^-?[\d.,]+%?$/.test(c) ? 'num' : null }, c)))))), p.more ? el('p', { class: 'file-note' }, $t('Preview of the first sheet')) : null) }),
  async slides (p) {
    const ydoc = docOf(p)
    const [{ slideIds }, { renderSlide, scaled }] = await Promise.all([import('@commonplace/slides/model'), import('./slide-render.js')])
    const node = el('div', { class: 'look-slides' })
    return { node, start: () => { const k = Math.min(1, (node.clientWidth - 96) / 960); node.append(...slideIds(ydoc).slice(0, 60).map((id) => scaled(renderSlide(ydoc, id), k))) }, stop: () => ydoc.destroy() }
  },
  whiteboard: (p) => svgShow(p, async (ydoc, measuring) => { const [{ allShapes }, { boardSvg, FONT }] = await Promise.all([import('@commonplace/whiteboard/model'), import('@commonplace/whiteboard/render')]); return boardSvg(allShapes(ydoc), { measure: measuring(() => FONT) }) }),
  design: (p) => svgShow(p, async (ydoc, measuring) => {
    const [{ readyShapes, facesIn, FACE }, { designSvg }, { facesReady, stackOf }] = await Promise.all([import('@commonplace/design/model'), import('@commonplace/design/render'), import('./typefaces.js')])
    const measure = measuring((font) => stackOf(font || FACE))
    await facesReady(facesIn(readyShapes(ydoc, undefined, measure)))
    measure.version = 1
    return designSvg(readyShapes(ydoc, undefined, measure), { measure })
  }),
  async paint (p) {
    const ydoc = docOf(p)
    const { easel } = await import('./paint-view.js')
    const node = el('div', { class: 'look-paint' })
    let shown = null
    return { node, start: () => { shown = easel({ parent: node, ydoc, writable: false }) }, stop: () => { shown?.destroy(); ydoc.destroy() } }
  },
  async map (p) {
    const ydoc = docOf(p)
    const [{ boundsOf, shownItems }, { mapPlate }, { closestTo, paintThings, thingsFrom }] = await Promise.all([import('@commonplace/maps/model'), import('./map-plate.js'), import('./map-paint.js')])
    const items = shownItems(ydoc)
    ydoc.destroy()
    if (!items.length) return cover(p)
    const things = thingsFrom(items)
    const plate = mapPlate({ label: p.title || '', bounds: () => boundsOf(items), quiet: true, closest: closestTo(() => things), lines: () => things.map((t) => t.xy), paint: (g, c) => paintThings(plate, g, c, things, { color: c('--mark') }) })
    return { node: el('div', { class: 'map look-map' }, plate.stage), stop: plate.stop }
  },
  async notebook (p) {
    const ydoc = docOf(p)
    const [{ still }, { allCells, language }, { outputsOf }] = await Promise.all([import('./notebook-outputs.js'), import('@commonplace/notebook/model'), import('@commonplace/notebook/outputs')])
    const done = []
    const node = el('div', { class: 'nb-app' }, still({ lang: language(ydoc), cells: allCells(ydoc).map((c) => ({ ...c, source: c.text, outputs: outputsOf(c.outputs) })) }, null, done))
    ydoc.destroy()
    return { node, stop: () => done.forEach((f) => f()) }
  }
}

// What has no picture of its own: its first words, as the Drive has them.
const cover = (p) => ({ node: el('div', { class: 'look-words' }, el('p', { class: 'look-kind' }, p.name || ''), el('p', {}, p.preview || $t('This file is empty.'))) })
const sorry = (text = $t('No preview is available for this type of file. Open it to view it.')) => el('p', { class: 'look-none' }, text)

const PAGE = `
article { max-width: 42rem; margin: 0 auto; padding: 56px 64px 80px; font: 16.5px/1.62 var(--serif); color: var(--ink); overflow-wrap: anywhere; }
article > :first-child { margin-top: 0; } h1, h2, h3, h4 { font-family: var(--serif); font-weight: 600; line-height: 1.250; margin: 1.3em 0 .4em; } h1 { font: 400 2.1rem/1.15 var(--display); }
a { color: var(--accent); } pre, code { font: 13px/1.5 var(--mono); } pre { overflow: auto; background: var(--desk); padding: 10px 14px; } blockquote { margin-left: 0; padding-left: 1em; border-left: 2px solid var(--rule); color: var(--ink-soft); }
table { border-collapse: collapse; font: 14px/1.4 var(--ui); } th, td { border-bottom: 1px solid var(--rule); padding: 5px 12px 5px 0; text-align: left; } img { max-width: 100%; } .katex-html { display: none; }`

let now = null // { d, items, at, ... } while one is up

export function look (items, at) {
  now?.d.close()
  const v = now = { items, at, stop: null, turn: 0 }
  v.title = el('h2', {})
  v.where = el('span', { class: 'look-where' })
  v.more = el('span', {})
  v.stage = el('div', { class: 'look-stage' })
  const open = () => { v.d.close(); v.items[v.at].open() }
  v.d = el('dialog', { class: 'page-preview look', 'aria-label': $t('File preview'), onkeydown: (e) => {
    const typing = e.target.closest('input, textarea, video, audio')
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (e.key === ' ' && !typing && e.target.tagName !== 'BUTTON') { e.preventDefault(); v.d.close() } else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); open() } else if (by && !typing && !e.target.closest('[role=tablist], [role=grid]')) { e.preventDefault(); step(v, by) }
  } },
  el('header', { class: 'page-preview-head' }, v.title, el('span', { class: 'spacer' }), v.where, v.more, el('button', { type: 'button', class: 'btn btn-primary', onclick: open }, $t('Open')), el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => v.d.close() }, $t('Close'))), v.stage)
  v.d.addEventListener('close', () => { v.turn++; v.stop?.(); v.d.remove(); if (now === v) now = null; focusItem(v.items[v.at].key) })
  v.d.addEventListener('click', (e) => { if (e.target === v.d) v.d.close() })
  document.body.append(v.d)
  v.d.showModal()
  v.stage.tabIndex = -1
  v.stage.focus()
  show(v)
}

function step (v, by) {
  if (!v.items[v.at + by]) return
  v.at += by
  show(v)
}

async function show (v) {
  const item = v.items[v.at]
  const mine = ++v.turn
  v.title.textContent = item.title || $t('Untitled')
  v.where.textContent = v.items.length > 1 ? $t('{at} of {itemsCount}', { at: v.at + 1, itemsCount: v.items.length }) : ''
  v.more.replaceChildren(...(item.edit ? [el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => { v.d.close(); item.edit[1]() } }, item.edit[0])] : []))
  // (What was there stays until the next is ready, unless that takes a while.)
  const slow = setTimeout(() => { if (mine === v.turn) { v.stop?.(); v.stop = null; v.stage.replaceChildren(el('p', { class: 'look-none' }, $t('Loading…'))) } }, 400)
  let made
  try {
    const p = { title: item.title, source: item.source, ...await cp.peek(item.source) }
    made = SHOWS[p.kind] ? await SHOWS[p.kind](p) : { node: sorry(p.why) }
  } catch (err) { made = { node: sorry(cleanError(err)) } }
  clearTimeout(slow)
  if (mine !== v.turn) { made.stop?.(); return }
  v.stop?.()
  v.stop = made.stop || null
  v.stage.replaceChildren(made.node)
  v.stage.scrollTop = 0
  try { await made.start?.() } catch (err) { v.stage.replaceChildren(sorry(cleanError(err))) }
}

// ---- the list, by keyboard -----------------------------------------------------------

const all = () => [...$('#file-list').querySelectorAll('.row, .tile')].filter((n) => n.item)
const byKey = (key) => all().find((n) => n.item.key === key)
function focusItem (key) { byKey(key)?.focus() }

// The list is drawn again whenever something changes: what was chosen stays
// chosen. Call before drawing; call what it gives after.
export function keepPlace () {
  const at = document.activeElement
  const key = at?.item?.key
  return () => { if (key && !at.isConnected && (document.activeElement === document.body || !document.activeElement)) byKey(key)?.focus({ preventScroll: true }) }
}

let typed = ''
let typedAt = 0
// remove(item): Delete on one. all() and clear() select everything there is
// and nothing; each says whether it did.
export function initKeys ({ remove, all: pickAll, clear }) {
  document.addEventListener('keydown', (e) => {
    if ($('#drive-view').hidden || document.querySelector('dialog[open], .menu') || e.target.closest?.('input, textarea, select, [contenteditable=true]') || e.altKey) return
    const list = all()
    const on = e.target.item ? e.target : null
    const mod = e.metaKey || e.ctrlKey
    if (e.key === ' ' && !mod && (on || e.target === document.body || e.target.closest?.('#file-list'))) {
      const n = on || list.find((x) => x.matches(':hover'))
      if (!n) return
      e.preventDefault()
      e.stopPropagation()
      if (!n.item.source) { n.item.open(); return }
      const items = [...list.map((x) => x.item), ...undrawn()].filter((x) => x.source)
      look(items, items.indexOf(n.item))
      return
    }
    if (on && (e.key === 'Backspace' || e.key === 'Delete') && (mod || e.key === 'Delete')) { e.preventDefault(); remove(on.item); return }
    if (mod && e.key.toLowerCase() === 'a' && !e.shiftKey && pickAll()) { e.preventDefault(); return }
    if (e.key === 'Escape' && clear()) { e.preventDefault(); return }
    if (mod) return
    // A folder in the list opens in place with →, and closes with ←.
    if (on?.item.spread && (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && on.item.spread(e.key === 'ArrowRight')) { e.preventDefault(); return }
    if (/^Arrow/.test(e.key) && (on || e.target === document.body)) {
      const to = on ? beside(list, on, e.key) : list[0]
      if (to) { e.preventDefault(); to.focus(); to.scrollIntoView({ block: 'nearest' }) }
      return
    }
    // Its first letters go to it.
    if (e.key.length === 1 && /\S/.test(e.key) && (on || e.target === document.body)) {
      typed = Date.now() - typedAt < 800 ? typed + e.key : e.key
      typedAt = Date.now()
      const q = typed.toLowerCase()
      const from = on ? list.indexOf(on) + (typed.length === 1 ? 1 : 0) : 0
      const fits = (x) => (x.title || '').toLowerCase().startsWith(q)
      let to = list.slice(from).find((n) => fits(n.item))
      if (!to && drawTo(fits)) to = all().slice(from).find((n) => fits(n.item))
      to ||= list.slice(0, from).find((n) => fits(n.item))
      if (to) { e.preventDefault(); to.focus(); to.scrollIntoView({ block: 'nearest' }) }
    }
  }, true)
}

// The one next to it on screen, that way.
function beside (list, on, key) {
  const i = list.indexOf(on)
  if (key === 'ArrowLeft' || key === 'ArrowRight') return on.classList.contains('tile') ? list[i + (key === 'ArrowRight' ? 1 : -1)] : null
  if (on.classList.contains('row')) return list[i + (key === 'ArrowDown' ? 1 : -1)]
  const a = on.getBoundingClientRect()
  const down = key === 'ArrowDown'
  let best = null
  for (const n of list) {
    const b = n.getBoundingClientRect()
    if (down ? b.top < a.bottom - 4 : b.bottom > a.top + 4) continue
    const off = Math.abs(b.top - a.top) * 10 + Math.abs(b.left - a.left)
    if (!best || off < best.off) best = { n, off }
  }
  return best?.n
}
