// The strip of tabs, and what's on screen: the Drive or a file, or two of
// them side by side. Each file is in a frame (tab.js) that stays as it was
// while another is shown: its place, its undo, what's playing. Frames are
// placed, never moved in the page, since moving one would load it again.
//
// Kept for next time (on this computer): which files, their order, and
// what was shown. A tab from last time loads when it's first shown.

import { $t } from '@commonplace/words'
import { openGo } from './go.js'
import { openJot } from './jot.js'
import { keepTabs } from './drive-nav.js'
import { $, el, svg, openMenu, toast, cleanError } from './ui.js'
import { icons, kindIcon } from './icons.js'
import { state, cp } from './state.js'
import { dragBy } from './window-drag.js'
import { sizeOfSplit } from './tab-layout.js'
import * as layout from './tab-layout.js'

const KEY = 'commonplace.tabs'
const AWAKE = 12 // how many files stay loaded; the ones not seen longest go first
const DRIVE = 'drive'
// (Each needs its star: a page from disk is never its own origin here.)
const ALLOWED = ['fullscreen', 'autoplay', 'clipboard-read', 'clipboard-write', 'picture-in-picture'].map((x) => `${x} *`).join('; ')
const DRAG = 'application/x-commonplace-tab'

const tabs = new Map() // key -> { key, docId, local, frame, tab, opened, seen }
let at = layout.start()
let spare = null // an empty frame, ready for the next file
let hooks = { drawDrive: () => {}, moved: () => {}, followChanged: () => {} }
const waiting = new Map() // a frame's window -> what to do once it's loaded

const fileOf = (t) => state.files.find((f) => f.docId === t.docId)
const holdsOf = (name) => (/\.(jpe?g|png|webp|avif|bmp|gif)$/i.test(name) ? 'image' : /\.(mp4|m4v|mov|webm|mkv|ogv)$/i.test(name) ? 'video' : /\.pdf$/i.test(name) ? 'pdf' : /\.(mp3|wav|flac|ogg|m4a|aac|aiff?|opus)$/i.test(name) ? 'audio' : null)
const nameOf = (t) => fileOf(t)?.title || t.local?.rel.split('/').pop() || t.title || $t('Untitled')

// ---- frames ------------------------------------------------------------------------

function makeFrame () {
  const frame = el('iframe', { class: 'tab-frame off loading', src: 'tab.html', allow: ALLOWED, title: $t('File') })
  const loaded = new Promise((resolve) => { frame.told = resolve })
  $('#stage').append(frame)
  waiting.set(frame.contentWindow, frame.told)
  return { frame, loaded }
}
const readySpare = () => { spare ||= makeFrame() }

// Loads a tab's file, if it isn't yet. Resolves to its frame's `tab`.
function wake (t, options = {}) {
  t.opened ||= (async () => {
    const { frame, loaded } = spare || makeFrame()
    spare = null
    t.frame = frame
    frame.title = nameOf(t)
    const through = trying(t)
    place()
    try {
      if (t.local && !t.local.view) await cp.localOpen(t.local.rootId, t.local.rel, Boolean(t.local.asCode))
      const tab = await loaded
      t.tab = tab
      t.drag = dragBy(frame)
      if (!await (t.local?.view ? tab.openLocalFile(t.local) : tab.open(t.docId, options))) { through(); drop(t); return null }
      frame.classList.remove('loading')
      setTimeout(readySpare, 800)
      setTimeout(through, 4000)
      rest()
      return tab
    } catch (err) {
      through()
      console.error(err)
      toast(cleanError(err))
      drop(t)
      return null
    }
  })()
  return t.opened
}

// Puts the files not seen longest to sleep: closed, but still in the strip.
function rest () {
  const awake = [...tabs.values()].filter((t) => t.frame && !layout.shown(at).includes(t.key)).sort((a, b) => a.seen - b.seen)
  for (const t of awake.slice(0, Math.max(0, awake.length + layout.shown(at).length - AWAKE))) if (!t.frame.contentDocument.querySelector('[data-busy], video, audio')) unload(t)
}

async function unload (t) {
  const { frame, tab, drag } = t
  Object.assign(t, { frame: null, tab: null, drag: null, opened: null })
  drag?.stop()
  try { await tab?.close() } catch (err) { console.warn('tab:', err) }
  frame?.remove()
}

// ---- opening and closing ------------------------------------------------------------

export const isOpen = (docId) => tabs.has(docId)
export const localOf = (docId) => tabs.get(docId)?.local || null
export const driveShown = () => layout.shown(at).includes(DRIVE)

// how: 'behind' leaves what's shown, 'beside' puts it next to it. Resolves
// to the frame's `tab`, or null.
// passing: it's being looked at in passing, so the next one that is takes its
// place, unless something was done in it or it's in front when that's opened.
export async function openTab (docId, { local = null, how = null, title = null, passing = false, ...options } = {}) {
  let t = tabs.get(docId)
  const isNew = !t
  const passed = isNew && passing && !how && [...tabs.values()].find((x) => x.passing && x.key !== layout.focused(at) && !x.tab?.touched())
  if (isNew) tabs.set(docId, t = { key: docId, docId, local, title, frame: null, tab: null, opened: null, seen: Date.now() })
  at = layout.open(at, docId, how)
  t.passing = isNew && passing && !how
  if (passed) drop(passed)
  const was = t.opened
  const opened = how === 'behind' && isNew && !options.initialContent ? null : wake(t, options)
  arranged()
  const tab = await opened
  if (was && tab && options.initialContent) await tab.show(options.initialContent)
  return tab
}

export async function closeTab (key = layout.focused(at)) {
  const t = tabs.get(key)
  if (!t) return
  drop(t)
}

function drop (t) {
  if (!tabs.delete(t.key)) return
  if (!t.local) at.closed = [...at.closed.filter((x) => x !== t.key), t.key].slice(-20)
  at = layout.close(at, t.key)
  unload(t)
  arranged()
}

// The last one closed, back.
export function reopen () {
  const key = at.closed.pop()
  if (key && state.files.some((f) => f.docId === key && !f.trashedAt)) openTab(key)
  else if (at.closed.length) reopen()
}

export const showDrive = () => show(DRIVE)
export function show (key, how = null) {
  at = layout.open(at, key, how)
  arranged()
}
export function step (by) { show(layout.next(at, by)) }
export function showNth (n) { const key = n > at.order.length ? at.order.at(-1) : at.order[n - 1]; if (key) show(key) }

// Two at once: with what was shown before this, or the Drive.
export function toggleSplit () {
  at = at.right ? layout.join(at) : layout.split(at)
  arranged()
}

// ---- drawing ------------------------------------------------------------------------

let known = '' // what was last on screen
function arranged () {
  const here = layout.shown(at)
  for (const key of here) { const t = tabs.get(key); if (t) { t.seen = Date.now(); if (!t.opened) wake(t) } }
  place()
  draw()
  save()
  const now = tabs.get(layout.focused(at))
  state.open = now ? { docId: now.docId, local: now.local } : null
  document.title = now ? $t('{nameOf} · commonplace', { nameOf: nameOf(now) }) : 'commonplace'
  const says = JSON.stringify([here, at.focus])
  if (says === known) return
  const before = known ? JSON.parse(known)[0] : []
  known = says
  for (const t of tabs.values()) {
    if (!here.includes(t.key)) { if (t.tab?.followed?.()) t.tab.follow(null); if (t.tab?.drawing?.()) t.tab.setPen(false) } else if (!before.includes(t.key) && t.stale) { t.stale = false; t.tab?.changed() }
  }
  cp.docsShown([...tabs.values()].filter((t) => here.includes(t.key)).map((t) => t.docId))
  if (here.includes(DRIVE) && !before.includes(DRIVE)) hooks.drawDrive()
  now?.tab?.focus()
  hooks.moved()
}

// Puts what's shown where it goes, and the rest out of sight.
function place () {
  const [left, right] = [at.left, at.right]
  const box = (node, key) => {
    if (!node) return
    const side = !key ? null : key === left ? 'left' : key === right ? 'right' : null
    node.classList.toggle('off', !side)
    node.dataset.side = side || ''
    node.inert = !side
  }
  box($('#drive-view'), DRIVE)
  for (const t of tabs.values()) {
    box(t.frame, t.key)
    t.drag?.draw()
    const shown = Boolean(t.frame) && (t.key === left || t.key === right)
    if (t.local || shown === Boolean(t.shown)) continue
    t.shown = shown
    cp.seeing(t.docId, shown) // (what I've seen of it: drive/parts/since.js)
    if (shown) t.tab?.backAgain()
  }
  if (spare) box(spare.frame, null)
  $('#stage').classList.toggle('split', Boolean(right))
  document.body.classList.toggle('two', Boolean(right)) // (a row of tabs over each)
  document.body.style.setProperty('--split', String(at.ratio))
  document.body.classList.toggle('nav-narrow', Boolean(right)) // (the Drive's sidebar, as icons)
}

// A class for as long as its animation takes.
let settled = false // (nothing moves while last time's tabs are put back)
async function briefly (node, name) {
  node.classList.add(name)
  await new Promise((resolve) => setTimeout(resolve, 200))
  if (name !== 'leave') node.classList.remove(name)
}
// Names too long for their tab fade out at the end.
function fitNames () { for (const n of drawn.values()) { const name = n.querySelector('.tab-name'); n.classList.toggle('cut', name.scrollWidth > name.clientWidth + 1) } }

const drawn = new Map() // key -> its place in the strip, kept while it's there: one may be being dragged
const strips = () => ({ left: $('#tabs'), right: $('#tabs-right') })
function draw () {
  // (With only the Drive there's nothing to switch between.)
  const alone = !tabs.size
  if (alone !== document.body.classList.contains('one-tab')) {
    document.body.classList.toggle('one-tab', alone)
    if (settled) briefly(document.body, alone ? 'strip-out' : 'strip-in')
  }
  const here = layout.shown(at)
  const focused = layout.focused(at)
  const keys = [DRIVE, ...at.order]
  for (const [key, node] of drawn) if (!keys.includes(key)) { drawn.delete(key); if (settled) briefly(node, 'leave').then(() => node.remove()); else node.remove() }
  for (const side of ['left', 'right']) drawSide(strips()[side], at.right || side === 'left' ? layout.along(at, side) : [], here, focused)
  drawn.get(focused)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  requestAnimationFrame(fitNames)
  const both = $('#split')
  both.setAttribute('aria-pressed', String(Boolean(at.right)))
  both.title = at.right ? $t('Show one tab') : $t('Split view')
  both.setAttribute('aria-label', both.title)
}

function drawSide (strip, keys, here, focused) {
  const staying = () => [...strip.children].filter((n) => !n.classList.contains('leave'))
  keys.forEach((key, i) => {
    const isNew = !drawn.has(key)
    if (isNew) drawn.set(key, makeTab(key))
    const node = drawn.get(key)
    const there = staying()[i]
    if (there !== node) strip.insertBefore(node, there || null)
    if (isNew && settled && tabs.size > 1) briefly(node, 'enter')
    const t = tabs.get(key)
    if (t) nameTab(node, t)
    node.classList.toggle('shown', here.includes(key))
    node.tabIndex = key === focused ? 0 : -1
    node.setAttribute('aria-selected', String(key === focused))
  })
}

function makeTab (key) {
  const close = () => { const t = tabs.get(key); if (t) drop(t) }
  const node = el('div', {
    class: `tab${key === DRIVE ? ' tab-drive' : ''}`,
    role: 'tab',
    'data-tab': key,
    draggable: 'true',
    onclick: (e) => { if (!e.target.closest('.tab-close')) show(key, e.shiftKey ? 'beside' : null) },
    onauxclick: (e) => { if (e.button === 1) close() },
    onkeydown: (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(key) }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { step(e.key === 'ArrowRight' ? 1 : -1); drawn.get(layout.focused(at))?.focus() }
      if (e.key === 'Delete') close()
    },
    oncontextmenu: (e) => { e.preventDefault(); tabMenu(node, key) },
    ondragstart: (e) => { e.dataTransfer.setData(DRAG, key); e.dataTransfer.effectAllowed = 'move'; setTimeout(() => document.body.classList.add('tab-dragging')) },
    ondragend: () => { document.body.classList.remove('tab-dragging'); $('#stage').removeAttribute('data-drop'); clearMark() }
  }, el('span', { class: 'tab-icon' }, key === DRIVE ? svg(icons.folder) : null), el('span', { class: 'tab-name' }, $t('Drive')),
  key === DRIVE ? null : el('button', { type: 'button', class: 'tab-close', tabindex: '-1', title: $t('Close'), onclick: close }, '×'))
  return node
}

function nameTab (node, t) {
  const f = fileOf(t)
  const name = nameOf(t)
  const looks = JSON.stringify([name, f?.kind, f?.thumb?.kind])
  if (node.dataset.looks === looks) return
  node.dataset.looks = looks
  const icon = svg(t.local?.view ? kindIcon('file', holdsOf(name)) : t.local ? icons.computer : kindIcon(f?.kind, f?.thumb?.kind))
  if (f?.kind) icon.classList.add(`kind-${f.kind}`)
  node.querySelector('.tab-icon').replaceChildren(icon)
  node.querySelector('.tab-name').textContent = name
  node.querySelector('.tab-close').setAttribute('aria-label', $t('Close {name}', { name }))
  node.title = t.local ? t.local.rel : name
}

function tabMenu (anchor, key) {
  const t = tabs.get(key)
  const others = at.order.filter((k) => k !== key)
  const after = at.order.slice(at.order.indexOf(key) + 1)
  const all = (keys) => () => keys.forEach((k) => tabs.get(k) && drop(tabs.get(k)))
  openMenu(anchor, [
    at.right
      ? { label: layout.sideOf(at, key) === 'left' ? $t('Move to the right') : $t('Move to the left'), onSelect: () => { at = layout.put(at, key, layout.sideOf(at, key) === 'left' ? 'right' : 'left'); arranged() } }
      : { label: $t('Open in split view'), hint: $t('Next to the current tab'), disabled: key === layout.focused(at), onSelect: () => show(key, 'beside') },
    at.right ? { label: $t('Show one tab'), onSelect: toggleSplit } : null,
    openFiles().length > 1 ? { label: $t('Save tabs as a group…'), hint: $t('In the sidebar, so you can reopen them together'), onSelect: () => keepTabs() } : null,
    t ? { sep: true } : null,
    t ? { label: $t('Close'), onSelect: () => drop(t) } : null,
    others.length ? { label: t ? $t('Close other tabs') : $t('Close all tabs'), onSelect: all(others) } : null,
    t && after.length ? { label: $t('Close tabs to the right'), onSelect: all(after) } : null
  ], { label: $t('Tab') })
}

// ---- moving tabs about ----------------------------------------------------------------

const clearMark = () => document.querySelectorAll('.drop-before').forEach((n) => n.classList.remove('drop-before'))
function wireStrip () {
  const has = (e) => e.dataTransfer.types.includes(DRAG)
  for (const [side, strip] of Object.entries(strips())) {
    const under = (e) => [...strip.querySelectorAll('.tab:not(.tab-drive)')].find((n) => { const r = n.getBoundingClientRect(); return e.clientX < r.left + r.width / 2 })
    strip.addEventListener('dragover', (e) => {
      if (!has(e)) return
      e.preventDefault()
      clearMark()
      under(e)?.classList.add('drop-before')
    })
    strip.addEventListener('dragleave', clearMark)
    strip.addEventListener('drop', (e) => {
      if (!has(e)) return
      e.preventDefault()
      at = layout.move(at, e.dataTransfer.getData(DRAG), under(e)?.dataset.tab || null, side)
      arranged()
    })
    new ResizeObserver(fitNames).observe(strip)
    // (An ordinary wheel goes along the strip when there are more than fit.)
    strip.addEventListener('wheel', (e) => { if (!e.deltaX && !e.ctrlKey) strip.scrollLeft += e.deltaY }, { passive: true })
  }
  // Onto a side of what's shown: beside it there.
  const stage = $('#stage')
  const side = (e) => { const r = stage.getBoundingClientRect(); return e.clientX < r.left + r.width / 2 ? 'left' : 'right' }
  stage.addEventListener('dragover', (e) => { if (has(e)) { e.preventDefault(); stage.dataset.drop = side(e) } })
  stage.addEventListener('dragleave', (e) => { if (!stage.contains(e.relatedTarget)) stage.removeAttribute('data-drop') })
  stage.addEventListener('drop', (e) => {
    if (!has(e)) return
    e.preventDefault()
    at = layout.put(at, e.dataTransfer.getData(DRAG), side(e))
    stage.removeAttribute('data-drop')
    arranged()
  })
  // The line between two: dragged, or moved with the arrows.
  const line = $('#divider')
  const to = (ratio) => { at = { ...at, ratio: sizeOfSplit(ratio) }; document.body.style.setProperty('--split', String(at.ratio)) }
  line.addEventListener('pointerdown', (e) => {
    e.preventDefault() // (or it selects text on the way)
    line.setPointerCapture(e.pointerId)
    document.body.classList.add('splitting')
    const move = (m) => { const r = stage.getBoundingClientRect(); to((m.clientX - r.left) / r.width) }
    line.addEventListener('pointermove', move)
    line.addEventListener('lostpointercapture', () => { line.removeEventListener('pointermove', move); document.body.classList.remove('splitting'); save() }, { once: true })
  })
  line.addEventListener('dblclick', () => { to(0.5); save() })
  line.addEventListener('keydown', (e) => { const by = { ArrowLeft: -0.05, ArrowRight: 0.05 }[e.key]; if (by) { to(at.ratio + by); save() } })
  $('#split').addEventListener('click', toggleSplit)
  $('#drive-view').addEventListener('pointerdown', () => focus(DRIVE), true)
}

function focus (key) {
  if (layout.focused(at) === key || !layout.shown(at).includes(key)) return
  at = { ...at, focus: at.right === key ? 'right' : 'left' }
  arranged()
}

// ---- next time --------------------------------------------------------------------------

let restored = false
function save () {
  if (!restored) return
  const open = at.order.map((k) => tabs.get(k)).filter(Boolean).map(({ docId, local }) => ({ docId, local }))
  try { localStorage.setItem(KEY, JSON.stringify({ open, left: at.left, right: at.right, over: at.over, focus: at.focus, ratio: at.ratio })) } catch {}
}

// Files being opened now, noted where it outlasts the window: one that made
// it stop answering would do so every time commonplace started.
const TRYING = 'commonplace.trying'
const tries = new Map()
const noteTries = () => { try { localStorage.setItem(TRYING, JSON.stringify([...tries])) } catch {} }
window.addEventListener('pagehide', () => { tries.clear(); noteTries() }) // (closed on purpose)
function trying (t) {
  tries.set(t.docId, nameOf(t))
  noteTries()
  return () => { if (tries.delete(t.docId)) noteTries() }
}

// The tabs from last time, once the files are known. calm: none of them is
// opened until it's clicked (the window stopped, and is here again).
export function restoreTabs ({ calm = false } = {}) {
  let stopped = new Map()
  try { stopped = new Map(JSON.parse(localStorage.getItem(TRYING)) || []) } catch {}
  noteTries()
  let was = null
  try { was = JSON.parse(localStorage.getItem(KEY)) } catch {}
  restored = true
  if (Array.isArray(was?.open)) {
    for (const { docId, local } of was.open) {
      if (typeof docId !== 'string' || stopped.has(docId) || (!local && !state.files.some((f) => f.docId === docId && !f.trashedAt))) continue
      tabs.set(docId, { key: docId, docId, local: local || null, title: null, frame: null, tab: null, opened: null, seen: 0 })
    }
    at = layout.from(calm ? { ...was, left: null, right: null, over: null } : was, [...tabs.keys()])
  }
  for (const [docId, name] of stopped) toast($t('commonplace stopped while “{name}” was opening, so it wasn’t reopened.', { name }), state.files.some((f) => f.docId === docId) ? { label: $t('Open'), run: () => openTab(docId) } : undefined, { timeout: 20000 })
  arranged()
  setTimeout(() => { settled = true }, 400)
  setTimeout(readySpare, 1200)
}

// ---- what frames ask, and what they're told ----------------------------------------------

const byWindow = (win) => [...tabs.values()].find((t) => t.frame?.contentWindow === win)

export function initTabs (h) {
  hooks = { ...hooks, ...h }
  window.shell = {
    state,
    calls: h.calls,
    asked: h.asked,
    openLocal: h.openLocal,
    localRoots: h.localRoots,
    goLocal: h.goLocal,
    go: () => openGo(),
    ready: (win) => { waiting.get(win)?.(win.tab); waiting.delete(win) },
    focused: (win) => { const t = byWindow(win); if (t) focus(t.key) },
    closed: (win) => { const t = byWindow(win); if (t) drop(t) },
    shows: (win) => { const t = byWindow(win); return Boolean(t && layout.shown(at).includes(t.key)) },
    followChanged: (win) => { if (byWindow(win)?.key === layout.focused(at)) hooks.followChanged() }
  }
  wireStrip()
  draw()
  place()
  cp.onTabKey((what, n) => ({ close: () => closeTab(), next: () => step(1), before: () => step(-1), reopen, split: toggleSplit, go: () => openGo(), jot: () => openJot({ open: openTab }), nth: () => showNth(n) })[what]?.())
}

// The files changed: the names here, and the tabs on screen. The others
// hear of it when they're next shown.
export function filesChanged () {
  for (const t of [...tabs.values()]) {
    if (!t.local && !fileOf(t) && t.opened) drop(t)
    else if (layout.shown(at).includes(t.key)) t.tab?.changed()
    else t.stale = true
  }
  draw()
}
// ---- sets of tabs -------------------------------------------------------------------------
// The files open now can be kept as a set in the sidebar, and come back
// together. (Files on this computer only stay out: a set follows you.)

export const openFiles = () => at.order.filter((k) => tabs.get(k) && !tabs.get(k).local)

// These in place of what's open. Returns how to put that back.
export function openSet (ids) {
  const here = ids.filter((id) => tabs.has(id) || state.files.some((f) => f.docId === id && !f.trashedAt))
  if (!here.length) return null
  const before = openFiles()
  const [was, closed] = [layout.focused(at), at.closed]
  for (const t of [...tabs.values()]) if (!t.local && !here.includes(t.key)) drop(t)
  at.closed = closed // (put away, not closed one by one)
  for (const id of here) if (!tabs.has(id)) tabs.set(id, { key: id, docId: id, local: null, title: null, frame: null, tab: null, opened: null, seen: 0 })
  at = { ...at, order: [...here, ...at.order.filter((k) => !here.includes(k))] }
  show(here[0])
  return () => { openSet(before); if (tabs.has(was)) show(was) }
}

// (The one that's ready for the next file too.)
export const eachTab = (fn) => { for (const t of tabs.values()) if (t.tab) fn(t.tab); spare?.loaded.then((tab) => tab && fn(tab)).catch(() => {}) }

// The file in front, for calls (follow.js).
const front = () => tabs.get(layout.focused(at))?.tab || null
export const followed = () => front()?.followed() || null
export const follow = (who) => front()?.follow(who)
export const setPen = (on) => front()?.setPen(on)
export const drawing = () => Boolean(front()?.drawing())
const listeners = new Set()
export const onFollowChanged = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
export const tellFollowers = () => { for (const fn of listeners) fn() }

// Follows someone who's leading a call, to the file they're in.
export async function followTo (who, docId) {
  if (docId && state.open?.docId !== docId) {
    if (!state.files.some((f) => f.docId === docId)) { toast($t('{name} is in a file you don’t have access to.', { name: who.name })); return }
    if (!await openTab(docId)) return
  }
  follow({ ...who, lead: true })
}
