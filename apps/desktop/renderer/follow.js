// Seeing what someone else sees, and drawing on a file while others watch.
//
// Following: each person's presence says who they follow (`following`), and
// someone who's followed says where they are in the file (`place`) as they
// move around it. In a call, one person can lead (calls.js): the others can
// follow them from file to file.
//
// Drawing: strokes go out with my presence (`ink`) too, so they're never in
// the file. Each fades a few seconds after it's done.
//
// Where someone is, is said in the file's own terms, since windows differ:
// a view can have a `sight` with any of these, and has the plain ones below
// for the rest.
//
//   place()      what's on screen: { ... } (JSON)
//   go(place)    show that
//   surface()    the element with the same things on it for everyone (a
//                page, a slide): points are said as parts of it
//   point(x, y)  a point on screen as [u, v]; at(u, v) the way back

import { $, el, toast } from './ui.js'
import { state } from './state.js'
import { openDocument } from './doc-view.js'

const INK_MS = 4000 // how long a stroke stays
const FADE_MS = 900
const round = (n) => Math.round(n * 1e4) / 1e4

let following = null // { userId, name, color, lead }
let pen = false
let seen = null // what the one I follow last said, so it's shown once
let layer = null // the canvas strokes are drawn on
const strokes = new Map() // `client:id` -> { pts, color, done }
const listeners = new Set()

export const onFollowChanged = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
const changed = () => { for (const fn of listeners) fn() }
export const followed = () => following
export const drawing = () => pen

// ---- what's on screen ----------------------------------------------------------------------

// The part of a view that scrolls: the largest one there is.
function scroller () {
  const all = [$('.sheet'), ...$('#desk').querySelectorAll('*')].filter((n) => n.scrollHeight > n.clientHeight + 4 && n.clientHeight > 80 && /auto|scroll/.test(getComputedStyle(n).overflowY))
  return all.sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth)[0] || null
}

const plain = {
  place () {
    const s = scroller()
    return s ? { y: round((s.scrollTop + s.clientHeight / 2) / s.scrollHeight), x: s.scrollWidth > s.clientWidth + 4 ? round((s.scrollLeft + s.clientWidth / 2) / s.scrollWidth) : null } : {}
  },
  go (p) {
    const s = scroller()
    if (!s || p.y == null) return
    s.scrollTo({ top: p.y * s.scrollHeight - s.clientHeight / 2, ...(p.x == null ? {} : { left: p.x * s.scrollWidth - s.clientWidth / 2 }), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  },
  surface: () => $('#desk').firstElementChild || $('#desk'),
  point (x, y) { const r = this.surface().getBoundingClientRect(); return [round((x - r.left) / (r.width || 1)), round((y - r.top) / (r.height || 1))] },
  at (u, v) { const r = this.surface().getBoundingClientRect(); return [r.left + u * r.width, r.top + v * r.height] }
}
const sightOf = (o) => ({ ...plain, ...(o.view?.sight || {}) }) // (a file's can come once it's shown)

// ---- following -----------------------------------------------------------------------------

const others = (o) => [...o.awareness.getStates()].filter(([client, s]) => client !== o.ydoc.clientID && s.user && s.user.userId !== state.me.userId)

export function follow (who) {
  following = who
  seen = null
  const o = state.open
  if (o && !o.local) o.awareness.setLocalStateField('following', who?.userId || null)
  $('#doc-view').classList.toggle('following', Boolean(who))
  $('#doc-view').style.setProperty('--followed', who?.color || 'transparent')
  drawPill()
  if (who) takeIn()
  changed()
}

// (A person's face in the bar: press to follow, press again to stop.)
export const toggleFollow = (user) => follow(following?.userId === user.userId ? null : { userId: user.userId, name: user.name, color: user.color })

function drawPill () {
  $('#follow-pill')?.remove()
  if (following) $('#doc-view').append(el('button', { id: 'follow-pill', type: 'button', class: 'follow-pill', title: 'Stop following', onclick: () => follow(null) }, `Following ${following.name}`, el('span', { 'aria-hidden': 'true' }, '×')))
}

// Shows what the one I follow last showed.
function takeIn () {
  const o = state.open
  if (!o || !following) return
  const them = others(o).map(([, s]) => s).find((s) => s.user.userId === following.userId && s.place)
  if (!them) return
  const { place, user } = them
  if (user.color !== following.color) { following.color = user.color; $('#doc-view').style.setProperty('--followed', user.color) }
  const said = JSON.stringify({ ...place, mouse: null })
  if (said !== seen) {
    seen = said
    try { sightOf(o).go(place) } catch (err) { console.warn('follow:', err) }
  }
  drawInk()
}

// Says where I am, if someone's following. (Called often: only a change
// goes out, and no more than ten times a second.)
let waiting = 0
let mouse = null
function tell () {
  if (waiting) return
  waiting = setTimeout(() => {
    waiting = 0
    const o = state.open
    if (!o || o.local) return
    const watched = others(o).some(([, s]) => s.following === state.me.userId)
    const place = watched ? { ...sightOf(o).place(), mouse } : null
    if (JSON.stringify(o.awareness.getLocalState()?.place ?? null) !== JSON.stringify(place)) o.awareness.setLocalStateField('place', place)
  }, 100)
}

// Going my own way stops following.
const mine = (e) => { if (following && e.isTrusted && !pen && !e.target.closest?.('.follow-pill, .presence, .call-dock')) follow(null) }

// ---- drawing --------------------------------------------------------------------------------

export function setPen (on) {
  pen = on
  $('#doc-view').classList.toggle('penned', on)
  changed()
}

function wirePen (o) {
  const sight = sightOf(o)
  let line = null
  const send = () => o.awareness.setLocalStateField('ink', own.map(({ id, pts, done }) => ({ id, pts, done: Boolean(done) })))
  let own = []
  let told = 0
  layer.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    layer.setPointerCapture(e.pointerId)
    line = { id: Math.random().toString(36).slice(2, 8), pts: [sight.point(e.clientX, e.clientY)] }
    own.push(line)
    strokes.set(`me:${line.id}`, Object.assign(line, { color: state.me.color }))
    drawInk()
  })
  layer.addEventListener('pointermove', (e) => {
    if (!line || line.pts.length > 600) return
    const [x, y] = [e.clientX, e.clientY]
    const [lx, ly] = sight.at(...line.pts.at(-1))
    if (Math.hypot(x - lx, y - ly) < 3) return
    line.pts.push(sight.point(x, y))
    if (Date.now() - told > 60) { told = Date.now(); send() }
    drawInk()
  })
  const up = () => {
    if (!line) return
    const l = line
    line = null
    l.done = Date.now()
    send()
    drawInk()
    setTimeout(() => { own = own.filter((x) => x !== l); if (!o.ydoc.isDestroyed) send() }, INK_MS + FADE_MS)
  }
  layer.addEventListener('pointerup', up)
  layer.addEventListener('pointercancel', up)
  // (The page still scrolls under the pen.)
  layer.addEventListener('wheel', (e) => { const s = scroller(); if (s) s.scrollBy(e.deltaX, e.deltaY) }, { passive: true })
}

// Strokes as others have them now.
function takeInk (o) {
  const now = new Set()
  for (const [client, s] of o.awareness.getStates()) {
    if (client === o.ydoc.clientID || !Array.isArray(s.ink)) continue
    for (const x of s.ink.slice(0, 40)) {
      if (!x || !Array.isArray(x.pts)) continue
      const key = `${client}:${x.id}`
      now.add(key)
      const have = strokes.get(key)
      const pts = x.pts.slice(0, 700).filter((p) => Array.isArray(p) && p.every(Number.isFinite))
      strokes.set(key, { pts, color: /^#\w{6}$/.test(s.user?.color) ? s.user.color : '#2f6b55', done: x.done ? have?.done || Date.now() : null })
    }
  }
  // (One whose drawer went away still fades.)
  for (const [key, s] of strokes) if (!key.startsWith('me:') && !now.has(key)) s.done ||= Date.now()
}

let frame = 0
function drawInk () { if (!frame) frame = requestAnimationFrame(paint) }
function paint () {
  frame = 0
  const o = state.open
  if (!o || !layer?.isConnected) return
  const box = layer.getBoundingClientRect()
  const dpr = window.devicePixelRatio || 1
  const [w, h] = [Math.round(box.width * dpr), Math.round(box.height * dpr)]
  if (layer.width !== w || layer.height !== h) { layer.width = w; layer.height = h }
  const ctx = layer.getContext('2d')
  ctx.setTransform(dpr, 0, 0, dpr, -box.left * dpr, -box.top * dpr)
  ctx.clearRect(box.left, box.top, box.width, box.height)
  ctx.lineCap = ctx.lineJoin = 'round'
  const sight = sightOf(o)
  let more = false
  for (const [key, s] of strokes) {
    const age = s.done ? Date.now() - s.done - INK_MS : 0
    if (age > FADE_MS) { strokes.delete(key); continue }
    if (s.done) more = true
    ctx.globalAlpha = age > 0 ? 1 - age / FADE_MS : 1
    ctx.strokeStyle = s.color
    ctx.lineWidth = 3.5
    ctx.beginPath()
    const pts = s.pts.map((p) => sight.at(...p))
    pts.forEach(([x, y], i) => { if (!i) ctx.moveTo(x, y); else { const [px, py] = pts[i - 1]; ctx.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2) } })
    if (pts.length === 1) ctx.arc(pts[0][0], pts[0][1], 0.5, 0, 7); else ctx.lineTo(...pts.at(-1))
    ctx.stroke()
  }
  ctx.globalAlpha = 1
  // Where the one I follow is pointing.
  const lead = following && others(o).map(([, s]) => s).find((s) => s.user.userId === following.userId && s.place?.mouse)
  if (lead) {
    const [x, y] = sight.at(...lead.place.mouse)
    ctx.fillStyle = lead.user.color
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    for (const [dx, dy] of [[0, 0], [0, 16], [4.2, 12.2], [10.8, 11.6]]) ctx.lineTo(x + dx, y + dy)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }
  if (more) setTimeout(drawInk, 40)
}

// ---- wiring per open document ----------------------------------------------------------------

export function attachFollow (o) {
  if (o.local) return
  layer = el('canvas', { class: 'ink-layer', 'aria-hidden': 'true' })
  $('.sheet').after(layer)
  const own = layer
  wirePen(o)
  if (following) o.awareness.setLocalStateField('following', following.userId)
  const onState = () => {
    takeInk(o)
    if (following && !following.lead && !others(o).some(([, s]) => s.user.userId === following.userId)) { const { name } = following; follow(null); toast(`${name} left the file.`) }
    takeIn()
    tell()
    drawInk()
  }
  const sheet = $('.sheet')
  const move = (e) => { const s = sightOf(o); mouse = s.point(e.clientX, e.clientY); tell() }
  const scrolled = () => { tell(); drawInk() }
  o.awareness.on('change', onState)
  sheet.addEventListener('scroll', scrolled, true)
  sheet.addEventListener('pointermove', move)
  sheet.addEventListener('pointerup', tell)
  sheet.addEventListener('keyup', tell)
  sheet.addEventListener('wheel', mine, { passive: true })
  sheet.addEventListener('wheel', scrolled, { passive: true })
  sheet.addEventListener('pointerdown', mine)
  sheet.addEventListener('keydown', mine)
  drawPill()
  o.cleanup.push(() => {
    o.awareness.off('change', onState)
    for (const [name, fn, capture] of [['scroll', scrolled, true], ['pointermove', move], ['pointerup', tell], ['keyup', tell], ['wheel', mine], ['wheel', scrolled], ['pointerdown', mine], ['keydown', mine]]) sheet.removeEventListener(name, fn, capture)
    own.remove()
    strokes.clear()
    mouse = null
    if (pen) setPen(false)
    if (following && !following.lead) follow(null)
  })
}

// Follows someone who's leading a call, to the file they're in.
export async function followTo (who, docId) {
  if (docId && state.open?.docId !== docId) {
    if (!state.files.some((f) => f.docId === docId)) { toast(`${who.name} is in a file you don’t have.`); return }
    following = { ...who, lead: true }
    await openDocument(docId)
  }
  follow({ ...who, lead: true })
}
