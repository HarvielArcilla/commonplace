// The sheet a map is drawn on, shared by routes from a file (map-view.js),
// places in a table (table-map.js) and commonMaps (maps-view.js): the world as
// a globe, opening out flat closer in (map-world.js), degrees along the edge,
// a scale, and moving about in it. That much comes with the app and needs no
// network. Streets go under it for whoever wants them (map-streets.js).

import { $t, locale } from '@commonplace/words'
import { calmly } from './arrive.js'
import { cp } from './state.js'
import { el } from './ui.js'
import { camera, lineOf, placed, spotAt, trace } from './map-lines.js'
import { EARTH, RAD, X, Y, latOf, lonOf } from './map-math.js'
import { SHOWN_FROM, zoomOf } from './map-plan.js'
import { askForStreets, streetsUnder } from './map-streets.js'
import { TOWNS_FROM, drawGrid, drawNames, drawWorld, getReady, loadTowns, loadWorld } from './map-world.js'

export * from './map-math.js'

let flights = 0
export const far = (m) => (m >= 1000 ? `${(m / 1000).toLocaleString(locale(), { maximumFractionDigits: m < 100000 ? 1 : 0 })} km` : `${Math.round(m)} m`)
const deg = (v, pos, neg) => `${Math.abs(v).toLocaleString(locale(), { maximumFractionDigits: 3 })}° ${v >= 0 ? pos : neg}`
// A round step near `about`: 1, 2 or 5 times a power of ten.
const step = (about) => { const p = 10 ** Math.floor(Math.log10(about)); return [1, 2, 5, 10].map((k) => k * p).find((s) => s >= about) }

// bounds(): [west, south, east, north] to begin with. paint(g, c, px): draws
// what's on it, with the page's colors (c('--ink')) and px([x, y]) to say
// where (far off the sheet, for what's round the back of the globe). plain: a
// small one, with no degrees or scale. closest: how far in "show it all"
// goes, in pixels across the world (or a function of whether there are
// streets). lines(): what's on it, [[[x, y], …], …], if streets may go under.
// quiet: never to ask whether they may. light: in the light theme, whatever the
// app's in. press(ev, [a, b]): a press on it that
// means something else than moving the map says so with true.
export function mapPlate ({ label, bounds, paint, plain = false, closest = 2 ** 27, lines = null, quiet = false, light = false, press = () => false }) {
  const canvas = el('canvas', { class: 'map-canvas', tabindex: '0', role: 'img', 'aria-label': label })
  const stage = el('div', { class: 'map-stage' }, canvas)
  const p = { canvas, stage, W: 0, H: 0, view: null } // view: { x, y: the middle; k: px across the whole world }

  p.dark = () => !light && document.documentElement.dataset.theme === 'dark'
  let streets = null
  let globe = true // (Settings → Appearance and language → Maps)
  let cam = null // as it's looked at (map-lines.js)
  let written = [] // where there are names

  // How far it has opened out, from a globe (0) to flat (1).
  const flatAt = (k) => {
    if (!globe) return 1
    // (Not before the edge of the globe is out of sight.)
    const from = Math.max(SHOWN_FROM - 1.7, zoomOf(Math.hypot(p.W, p.H) * Math.PI * 1.15))
    const t = Math.max(0, Math.min(1, (zoomOf(k) - from) / 1.2))
    return t * t * (3 - 2 * t)
  }
  const look = () => { cam = camera(p.view, p.W, p.H, flatAt(p.view.k)); return cam }
  p.flat = () => flatAt(p.view.k) === 1
  // The furthest out: the whole globe with a margin, or the whole flat map.
  const least = (y) => (globe ? Math.min(p.W, p.H) * (plain ? 0.46 : 0.42) * 2 * Math.PI * Math.cos(latOf(y) * RAD) : p.W * 0.8)

  p.px = (at) => placed(cam || look(), at[0], at[1]) || [-9999, -9999]
  p.at = (a, b) => spotAt(look(), a, b)
  let moved = false // by hand: a window made smaller shows it all again until then
  const whole = () => {
    const [w, s, e, n] = bounds()
    const [x0, x1, y0, y1] = [X(w), X(e), Y(n), Y(s)]
    const k = Math.min((p.W - (plain ? 40 : 140)) / Math.max(x1 - x0, 1e-7), (p.H - (plain ? 40 : 120)) / Math.max(y1 - y0, 1e-7), typeof closest === 'function' ? closest(Boolean(streets)) : closest)
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, k: Math.max(k, least((y0 + y1) / 2)) }
  }
  p.home = () => { flight = 0; moved = false; p.view = whole(); p.draw() }

  // To somewhere else, in a third of a second or so: over the ground, and up
  // and down again when it's far. Anything done meanwhile ends it.
  let flight = 0
  p.fly = (to, { home = false } = {}) => {
    moved = !home
    const from = { ...p.view }
    let dx = to.x - from.x
    dx -= Math.round(dx)
    const dy = to.y - from.y
    const [k0, k1] = [Math.log2(from.k), Math.log2(to.k)]
    const screens = Math.hypot(dx, dy) * Math.min(from.k, to.k) / Math.max(1, p.W)
    if (calmly()) { p.view = to; p.draw(); return }
    const up = Math.max(0, Math.log2(screens))
    const long = 260 + Math.min(340, up * 45)
    const mine = ++flights
    flight = mine
    const began = performance.now()
    const step = (now) => {
      if (flight !== mine || stopped) return
      const t = Math.max(0, Math.min(1, (now - began) / long))
      const e = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2
      // (Zooming in, most of the way is behind it while it's still far out.)
      const over = k1 > k0 + 0.01 && !up ? (1 - 2 ** (-(k1 - k0) * e)) / (1 - 2 ** (k0 - k1)) : k1 < k0 - 0.01 && !up ? (2 ** ((k0 - k1) * e) - 1) / (2 ** (k0 - k1) - 1) : e
      const y = from.y + dy * over
      const x = from.x + dx * over
      const k = 2 ** (k0 + (k1 - k0) * e - up * 4 * e * (1 - e))
      p.view = t === 1 ? { ...to } : { x: x - Math.floor(x), y, k: Math.max(k, Math.min(least(y), from.k, to.k)) }
      p.draw()
      if (t < 1) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }
  let due = 0
  p.draw = () => { due ||= requestAnimationFrame(() => { due = 0; p.paint() }) }

  // A line ([[x, y], …]) or an outline, into the path being made on g.
  const made = new WeakMap()
  p.trace = (g, pts, closed = false) => {
    let l = made.get(pts)
    if (!l) made.set(pts, l = lineOf(pts, { closed }))
    trace(g, l, cam)
  }

  p.paint = () => {
    const { W, H, view } = p
    if (!view || !W) return
    const css = getComputedStyle(canvas)
    const c = (v) => css.getPropertyValue(v).trim()
    const g = canvas.getContext('2d')
    const r = Math.min(2, devicePixelRatio)
    g.setTransform(r, 0, 0, r, 0, 0)
    g.clearRect(0, 0, W, H)
    g.lineJoin = g.lineCap = 'round'
    look()
    const dark = p.dark()
    streets?.follow()
    if (!streets?.shown()) {
      drawWorld(g, cam, dark)
      drawGrid(g, cam, dark)
      if (!plain) {
        if (cam.flat === 1) degrees(g, c, W / view.k * 360)
        // (Clear of the names written last time, on what the map is of.)
        const taken = [...written]
        drawNames(g, cam, dark, c('--serif'), (a, b, wide) => isFree(taken, a, b, wide))
        if (zoomOf(view.k) > TOWNS_FROM) loadTowns().then((now) => now && p.draw()).catch(() => {})
      }
    }
    written = []
    paint(g, c, p.px)
    if (!plain) scale(g, c)
  }

  // Names beside points: one that would sit on another, or on a dot (dots:
  // [[x, y, how far it reaches]]), waits until you're closer.
  p.namer = (g, c, dots = []) => {
    written.push(...dots.map(([a, b, r]) => [a - r, b, r * 2]))
    g.font = `15px ${c('--serif')}`
    return (name, a, b) => {
      if (!isFree(written, a, b, g.measureText(name).width)) return
      g.strokeStyle = c('--paper'); g.lineWidth = 4; g.strokeText(name, a, b + 5)
      g.fillStyle = c('--ink'); g.fillText(name, a, b + 5)
    }
  }

  // The scale, true at the middle of the map.
  function scale (g, c) {
    const { H, view } = p
    const perPx = EARTH * Math.cos(latOf(view.y) * RAD) / view.k
    const bar = step(perPx * 70)
    const bw = bar / perPx
    g.fillStyle = c('--ink'); g.strokeStyle = c('--ink'); g.lineWidth = 1.25
    g.beginPath(); g.moveTo(24, H - 30); g.lineTo(24, H - 24); g.lineTo(24 + bw, H - 24); g.lineTo(24 + bw, H - 30); g.stroke()
    g.font = `italic 13px ${c('--serif')}`
    g.strokeStyle = c('--paper'); g.lineWidth = 4
    g.strokeText(far(bar), 24, H - 36)
    g.fillText(far(bar), 24, H - 36)
  }

  // Degrees: hairlines, named along the edge.
  function degrees (g, c, across) {
    const { W, H, view, px } = p
    const every = step(across / 6)
    g.strokeStyle = c('--rule')
    g.fillStyle = c('--ink-faint')
    g.lineWidth = 1
    g.font = `italic 12px ${c('--serif')}`
    const left = lonOf(view.x - W / 2 / view.k)
    for (let lon = Math.ceil(left / every) * every; lon < left + across; lon += every) {
      const [a] = px([X(lon), 0])
      g.beginPath(); g.moveTo(a, 0); g.lineTo(a, H); g.stroke()
      if (a > 70 && a < W - 60) g.fillText(deg(((lon + 540) % 360) - 180, 'E', 'W'), a + 5, 16)
    }
    const top = Math.min(85, latOf(view.y - H / 2 / view.k))
    const bottom = Math.max(-85, latOf(view.y + H / 2 / view.k))
    for (let lat = Math.ceil(bottom / every) * every; lat < top; lat += every) {
      const [, b] = px([0, Y(lat)])
      g.beginPath(); g.moveTo(0, b); g.lineTo(W, b); g.stroke()
      if (b > 30 && b < H - 50) g.fillText(deg(lat, 'N', 'S'), 8, b - 5)
    }
  }

  // Move and zoom: drag, wheel, or the keys. (The globe stays as large as it
  // is, turned towards a pole; Mercator would have it grow.)
  const goTo = (x, y) => {
    const { view } = p
    const next = Math.max(Y(84), Math.min(Y(-84), y))
    view.k *= (Math.cos(latOf(next) * RAD) / Math.cos(latOf(view.y) * RAD)) ** (1 - flatAt(view.k))
    view.x = x - Math.floor(x)
    view.y = next
  }
  // What's at a, b stays there.
  p.zoom = (by, a = p.W / 2, b = p.H / 2) => {
    flight = 0
    const { view } = p
    const held = p.at(a, b)
    view.k = Math.max(least(view.y), Math.min(2 ** 30, view.k * by))
    for (let i = 0; held && i < 3; i++) {
      const now = p.at(a, b)
      if (!now) break
      const dx = held[0] - now[0]
      goTo(view.x + dx - Math.round(dx), view.y + held[1] - now[1])
    }
    moved = true
    p.draw()
  }
  // Shows a place, close enough in to tell where it is.
  p.goTo = ([x, y], k = 0) => p.fly({ x: x - Math.floor(x), y, k: Math.max(p.view.k, k) })
  const move = (dx, dy) => { flight = 0; const { view } = p; goTo(view.x - dx / view.k, view.y - dy / view.k); moved = true; p.draw() }
  canvas.addEventListener('wheel', (ev) => { ev.preventDefault(); const at = canvas.getBoundingClientRect(); p.zoom(Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0018)), ev.clientX - at.left, ev.clientY - at.top) }, { passive: false })
  let held = null // where the pointer has the map by
  p.spot = (ev) => { const at = canvas.getBoundingClientRect(); return [ev.clientX - at.left, ev.clientY - at.top] }
  canvas.addEventListener('pointerdown', (ev) => {
    canvas.setPointerCapture(ev.pointerId)
    if (ev.button === 0 && press(ev, p.spot(ev))) return
    held = p.spot(ev)
    canvas.classList.add('moving')
  })
  canvas.addEventListener('pointermove', (ev) => { if (!held) return; const at = p.spot(ev); move(at[0] - held[0], at[1] - held[1]); held = at })
  for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, () => { held = null; canvas.classList.remove('moving') })
  canvas.addEventListener('keydown', (ev) => {
    const go = { ArrowLeft: () => move(60, 0), ArrowRight: () => move(-60, 0), ArrowUp: () => move(0, 60), ArrowDown: () => move(0, -60), '+': () => p.zoom(1.4), '=': () => p.zoom(1.4), '-': () => p.zoom(1 / 1.4) }[ev.key]
    if (go) { ev.preventDefault(); go() }
  })

  const fit = () => {
    const whole = !p.view || !moved
    p.W = stage.clientWidth
    p.H = stage.clientHeight
    const r = Math.min(2, devicePixelRatio)
    canvas.width = p.W * r
    canvas.height = p.H * r
    if (whole && p.W) p.home(); else p.draw()
  }
  const watch = new ResizeObserver(fit)
  watch.observe(stage)
  const theme = new MutationObserver(() => { streets?.theme(); p.draw() })
  theme.observe(document.documentElement, { attributeFilter: ['data-theme'] })
  let stopped = false
  loadWorld().then(() => { p.draw(); getReady() }).catch(() => {})
  cp.getSettings().then(({ globeMaps }) => { globe = globeMaps; if (!globe && p.W && !stopped) { if (moved) p.draw(); else p.home() } }).catch(() => {})
  const asked = lines && !plain ? askForStreets(p, () => { if (stopped) return; streets = streetsUnder(p, lines); if (p.W && typeof closest === 'function' && !moved) p.home(); else p.draw() }, { quiet }).catch(() => {}) : null
  p.stop = () => { stopped = true; streets?.stop(); watch.disconnect(); theme.disconnect(); cancelAnimationFrame(due) }
  // A picture of it as it stands, streets and all, `wide` across.
  p.picture = (wide = p.W) => {
    if (!p.W) return null
    p.paint()
    const c = el('canvas', { width: Math.round(wide), height: Math.round(wide * p.H / p.W) })
    const g = c.getContext('2d')
    g.fillStyle = getComputedStyle(canvas).getPropertyValue('--paper').trim()
    g.fillRect(0, 0, c.width, c.height)
    // (Right after it's drawn: what WebGL drew is gone by the next frame.)
    if (streets?.shown()) { g.drawImage(streets.canvas(), 0, 0, c.width, c.height); streets.sign(g, c.width, c.height, c.width / p.W) }
    g.drawImage(canvas, 0, 0, c.width, c.height)
    return c
  }
  p.still = async () => { await loadWorld().catch(() => {}); fit(); return p.picture().toDataURL('image/png') }
  // Everything there's going to be is there (or it has been long enough).
  p.settled = async (ms = 8000) => {
    const end = Date.now() + ms
    const nap = () => new Promise((resolve) => setTimeout(resolve, 60))
    await Promise.all([loadWorld().catch(() => {}), loadTowns().catch(() => {}), asked])
    fit()
    while (streets?.wanted() && !streets.idle() && Date.now() < end) await nap()
    p.paint()
  }
  p.buttons = () => [
    el('button', { type: 'button', class: 'btn btn-quiet', 'aria-label': $t('Zoom out'), onclick: () => p.fly({ ...p.view, k: Math.max(least(p.view.y), p.view.k / 1.8) }) }, '−'),
    el('button', { type: 'button', class: 'btn btn-quiet', 'aria-label': $t('Zoom in'), onclick: () => p.fly({ ...p.view, k: Math.min(2 ** 30, p.view.k * 1.8) }) }, '+'),
    el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => p.fly(whole(), { home: true }) }, $t('Fit'))
  ]
  return p
}

// Whether there's room for a name (and then there isn't any more).
function isFree (taken, a, b, wide) {
  if (taken.some((t) => a < t[0] + t[2] && a + wide > t[0] && Math.abs(b - t[1]) < 18)) return false
  taken.push([a, b, wide])
  return true
}
