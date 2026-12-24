// Opening a file where I left it: the page, the slide, the corner of the
// sheet. Each view can already say where it's looking and go there, for
// "follow me" (follow.js); this keeps that on this computer.

import { $ } from './ui.js'
import { followed, placeIn, goIn } from './follow.js'

const KEY = 'commonplace.at.'
const MOST = 300
// Files that are read or worked through. (A calendar opens on today, a
// project on what's to do, a book keeps its own place.)
const KINDS = new Set(['markdown', 'paged', 'sheet', 'slides', 'whiteboard', 'design', 'code', 'notebook', 'file'])

const saved = (docId) => { try { return JSON.parse(localStorage.getItem(KEY + docId)) } catch { return null } }

// Keeps where I am as I move about. Returns what stops it.
export function keepPlace (o) {
  if (!KINDS.has(o.kind)) return () => {}
  let timer = 0
  const save = () => {
    clearTimeout(timer)
    timer = 0
    try {
      const place = o.closePreview ? null : placeIn(o)
      if (place && Object.keys(place).length) localStorage.setItem(KEY + o.docId, JSON.stringify({ place, at: Date.now() }))
    } catch {} // (not shown any more, or no room to keep it)
  }
  const soon = () => { timer ||= setTimeout(save, 600) }
  const desk = $('#desk')
  for (const on of ['scroll', 'pointerup', 'keyup', 'wheel']) desk.addEventListener(on, soon, { capture: true, passive: true })
  return () => {
    clearTimeout(timer)
    for (const on of ['scroll', 'pointerup', 'keyup', 'wheel']) desk.removeEventListener(on, soon, { capture: true })
  }
}

// (o.placed: it was opened to show something in it, so it stays there.)
export function comeBack (o) {
  const was = KINDS.has(o.kind) && saved(o.docId)
  if (!was) return
  tidy()
  const desk = $('#desk')
  // (Pictures and pages take a moment to have their size, so it's gone to
  // again as they come, unless I've begun to move.)
  let mine = false
  const stop = () => { mine = true }
  for (const on of ['wheel', 'pointerdown', 'keydown']) desk.addEventListener(on, stop, { capture: true, once: true, passive: true })
  const go = () => {
    if (mine || o.placed || followed() || !desk.isConnected || $('#desk').childElementCount === 0) return
    try { goIn(o, was.place) } catch {}
  }
  requestAnimationFrame(() => requestAnimationFrame(go))
  for (const ms of [250, 900]) setTimeout(go, ms)
  setTimeout(() => {
    for (const on of ['wheel', 'pointerdown', 'keydown']) desk.removeEventListener(on, stop, { capture: true })
    if (!mine && !o.placed) cursorHere(o)
  }, 950)
}

// The cursor goes along, so the first letter typed doesn't go to the top.
function cursorHere (o) {
  const view = o.editor?.view
  if (!view || o.editor.isDestroyed || !view.state.selection.empty || view.state.selection.from > 2) return
  const box = $('#desk').getBoundingClientRect()
  const at = view.posAtCoords({ left: box.left + box.width / 2, top: box.top + box.height / 3 })
  if (at && at.pos > 2) o.editor.commands.setTextSelection(at.pos)
}

// Those not opened longest are forgotten.
function tidy () {
  const all = Object.keys(localStorage).filter((k) => k.startsWith(KEY))
  if (all.length <= MOST) return
  const old = all.map((k) => [k, saved(k.slice(KEY.length))?.at || 0]).sort((a, b) => a[1] - b[1])
  for (const [k] of old.slice(0, all.length - MOST)) localStorage.removeItem(k)
}
