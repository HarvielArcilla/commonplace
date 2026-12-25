// Asking for a page: clicks, keys, the wheel, swipes, game controllers and
// page-turner remotes. From Margins (github.com/HarvielArcilla/margins, MIT).

import { $t } from '@commonplace/words'

export const ZONES = [
  { id: 'thirds', name: $t('Left: previous. Right: next. Center: menu') },
  { id: 'kindle', name: $t('Narrow left strip: previous. Elsewhere: next') },
  { id: 'halves', name: $t('Left half: previous. Right half: next') },
  { id: 'left-third', name: $t('Left quarter: previous. Elsewhere: next') },
  { id: 'all-next', name: $t('Anywhere: next') },
  { id: 'top-bottom', name: $t('Top: previous. Bottom: next') },
  { id: 'off', name: $t('Off') }
]

// What a click at x, y (each 0..1 across the page) does: 'prev', 'next' or 'menu'.
export function zoneAt (layout, x, y) {
  switch (layout) {
    case 'thirds': return x < 0.3 ? 'prev' : x > 0.7 ? 'next' : 'menu'
    case 'halves': return y < 0.12 ? 'menu' : x < 0.5 ? 'prev' : 'next'
    case 'left-third': return y < 0.12 ? 'menu' : x < 0.25 ? 'prev' : 'next'
    case 'all-next': return y < 0.15 ? 'menu' : 'next'
    case 'top-bottom': return x > 0.35 && x < 0.65 && y > 0.4 && y < 0.6 ? 'menu' : y < 0.5 ? 'prev' : 'next'
    case 'kindle': return y < 0.12 ? 'menu' : x < 0.2 ? 'prev' : 'next'
    default: return 'menu'
  }
}

// Which way a key goes, if it's one that turns pages: 1 on, -1 back. (Left and
// right are as they look, so onScreen gives them their meaning.)
export function keyTurns (e, s, onScreen) {
  const k = e.key
  if (k === 'ArrowRight' || k === 'ArrowLeft') return onScreen(k === 'ArrowRight' ? 1 : -1)
  if (k === ' ') return e.shiftKey ? -1 : 1
  if (k === 'PageDown' || (k === 'ArrowDown' && s.flow === 'paginated')) return 1
  if (k === 'PageUp' || (k === 'ArrowUp' && s.flow === 'paginated')) return -1
  if (s.keyVim && 'jlkh'.includes(k)) return 'jl'.includes(k) ? 1 : -1
  if (s.keyWasd && 'dsaw'.includes(k)) return 'ds'.includes(k) ? 1 : -1
  if (s.keyMedia && ['MediaTrackNext', 'AudioVolumeDown'].includes(k)) return 1
  if (s.keyMedia && ['MediaTrackPrevious', 'AudioVolumeUp'].includes(k)) return -1
  return 0
}

export function turnInput (b, { turn, onScreen, menu, touched }) {
  // ---- clicks ----
  const click = ({ x, y }) => {
    const r = b.el.stage.getBoundingClientRect()
    const fx = (x - r.left) / r.width
    const fy = (y - r.top) / r.height
    if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return
    touched()
    let does = zoneAt(b.s.clickZones, fx, fy)
    if (does === 'menu') { menu(); return }
    if (b.s.flow !== 'paginated') return
    if (b.s.invertZones) does = does === 'next' ? 'prev' : 'next'
    const dir = does === 'next' ? 1 : -1
    turn(b.s.clickZones === 'top-bottom' ? dir : onScreen(dir), { at: fy })
  }

  // ---- the wheel, and two fingers sideways ----
  let down = 0
  let across = 0
  let until = 0 // (one page a flick)
  const wheel = (e) => {
    if (b.s.flow !== 'paginated' || e.ctrlKey) return
    e.preventDefault()
    const now = performance.now()
    if (now < until) return
    across += e.deltaX
    if (b.s.wheelTurns) down += e.deltaY * (b.s.wheelInvert ? -1 : 1)
    const enough = e.deltaMode === 1 ? 2 : 60
    const by = b.s.swipeTurns && Math.abs(across) > enough * 1.4 ? onScreen(Math.sign(across)) : Math.abs(down) > enough ? Math.sign(down) : 0
    if (!by) return
    down = across = 0
    until = now + 380
    turn(by)
  }

  // ---- a finger ----
  let touch = null
  const fingerDown = (e) => { const t = e.changedTouches[0]; touch = { x: t.clientX, y: t.clientY, at: Date.now() } }
  const fingerUp = (e) => {
    const t = e.changedTouches[0]
    const from = touch
    touch = null
    if (!from || !b.s.swipeTurns || Date.now() - from.at > 800) return
    const dx = t.clientX - from.x
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(t.clientY - from.y) * 1.5) turn(onScreen(dx < 0 ? 1 : -1))
  }

  // ---- game controllers ----
  // (A, the right buttons, right and down go on; B, the left ones, left and
  // up go back; Start is the menu.)
  const [ON, BACK] = [[0, 5, 7, 15, 13], [1, 4, 6, 14, 12]]
  let looking = 0
  const was = new Map() // pad -> { pressed, x }
  const look = () => {
    looking = 0
    if (b.gone || !b.s.gamepad) return
    const pads = navigator.getGamepads().filter(Boolean)
    for (const p of pads) {
      const before = was.get(p.index) || { pressed: [], x: 0 }
      const pressed = p.buttons.map((x) => x.pressed)
      const now = (i) => pressed[i] && !before.pressed[i]
      const x = p.axes[0] || 0
      was.set(p.index, { pressed, x })
      if (!document.hasFocus()) continue
      if (ON.some(now)) turn(1)
      else if (BACK.some(now)) turn(-1)
      else if (now(9)) menu()
      else if (Math.abs(x) > 0.7 && Math.abs(before.x) <= 0.7) turn(onScreen(x > 0 ? 1 : -1))
    }
    if (pads.length) looking = requestAnimationFrame(look)
  }
  const plugged = () => { looking ||= requestAnimationFrame(look) }
  window.addEventListener('gamepadconnected', plugged)
  plugged()

  return {
    click,
    // Listens to a page (or the view around it).
    on (target) {
      target.addEventListener('wheel', wheel, { passive: false })
      target.addEventListener('touchstart', fingerDown, { passive: true })
      target.addEventListener('touchend', fingerUp, { passive: true })
    },
    destroy () { cancelAnimationFrame(looking); window.removeEventListener('gamepadconnected', plugged) }
  }
}
