// The sheet a map is drawn on, shared by routes from a file (map-view.js) and
// places in a table (table-map.js): coastlines (Natural Earth, public domain),
// degrees along the edge, a scale, and moving about in it. That much comes
// with the app and needs no network. Streets go under it for whoever wants
// them (map-streets.js).

import { $t, locale } from '@commonplace/words'
import { el } from './ui.js'
import { EARTH, RAD, X, Y, latOf, lonOf } from './map-math.js'
import { askForStreets, streetsUnder } from './map-streets.js'

export * from './map-math.js'

// A coast that crosses the date line, kept in one piece (and drawn again
// a world to each side, so neither edge of the map is missing it).
function unrolled (ring) {
  let off = 0
  const out = ring.map(([lon, lat], i) => {
    if (i) { const d = lon - ring[i - 1][0]; if (d > 180) off -= 1; else if (d < -180) off += 1 }
    return [X(lon) + off, Y(lat)]
  })
  // (Antarctica goes all the way around: closed along the bottom.)
  if (off) out.push([out.at(-1)[0], 1], [out[0][0], 1])
  return out.some((p) => p[0] < 0 || p[0] > 1) ? [-1, 0, 1].map((by) => out.map(([x, y]) => [x + by, y])) : [out]
}

let land = null
async function coast () {
  if (!land) {
    const [{ feature }, topo] = await Promise.all([import('topojson-client'), import('world-atlas/land-50m.json')])
    const data = topo.default || topo
    land = feature(data, data.objects.land).features.flatMap((f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates))
      .flat().flatMap(unrolled)
  }
  return land
}

export const far = (m) => (m >= 1000 ? `${(m / 1000).toLocaleString(locale(), { maximumFractionDigits: m < 100000 ? 1 : 0 })} km` : `${Math.round(m)} m`)
const deg = (v, pos, neg) => `${Math.abs(v).toLocaleString(locale(), { maximumFractionDigits: 3 })}° ${v >= 0 ? pos : neg}`
// A round step near `about`: 1, 2 or 5 times a power of ten.
const step = (about) => { const p = 10 ** Math.floor(Math.log10(about)); return [1, 2, 5, 10].map((k) => k * p).find((s) => s >= about) }

// bounds(): [west, south, east, north] to begin with. paint(g, c, px): draws
// what's on it, with the page's colors (c('--ink')) and px([x, y]) to say
// where. plain: a small one, with no degrees or scale. land: whether there's
// any point in coastlines. closest: how far in "show it all" goes, in pixels
// across the world (or a function of whether there are streets). lines(): what's
// on it, [[[x, y], …], …], if streets may go under.
export function mapPlate ({ label, bounds, paint, plain = false, land: wantsLand = true, closest = 2 ** 27, lines = null }) {
  const canvas = el('canvas', { class: 'map-canvas', tabindex: '0', role: 'img', 'aria-label': label })
  const stage = el('div', { class: 'map-stage' }, canvas)
  const p = { canvas, stage, W: 0, H: 0, view: null } // view: { x, y: the middle; k: px across the whole world }

  let streets = null

  p.px = ([x, y]) => [(x - p.view.x) * p.view.k + p.W / 2, (y - p.view.y) * p.view.k + p.H / 2]
  let moved = false // by hand: a window made smaller shows it all again until then
  p.home = () => {
    moved = false
    const [w, s, e, n] = bounds()
    const [x0, x1, y0, y1] = [X(w), X(e), Y(n), Y(s)]
    const k = Math.min((p.W - (plain ? 40 : 140)) / Math.max(x1 - x0, 1e-7), (p.H - (plain ? 40 : 120)) / Math.max(y1 - y0, 1e-7), typeof closest === 'function' ? closest(Boolean(streets)) : closest)
    p.view = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, k: Math.max(k, p.W * 0.8) }
    p.draw()
  }
  let due = 0
  p.draw = () => { due ||= requestAnimationFrame(() => { due = 0; p.paint() }) }

  p.trace = (g, pts) => pts.forEach((pt, i) => { const [a, b] = p.px(pt); if (i) g.lineTo(a, b); else g.moveTo(a, b) })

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
    // The coast, unless we're too close in for it to be true.
    const across = W / view.k * 360
    streets?.follow()
    const on = streets?.shown()
    if (across > 1.5 && !land && !plain) coast().then(p.draw).catch(() => {})
    if (land && across > 1.5 && !on) {
      g.beginPath()
      for (const ring of land) { p.trace(g, ring); g.closePath() }
      g.fillStyle = c('--desk')
      g.fill('evenodd')
      g.strokeStyle = c('--ink-faint')
      g.lineWidth = 0.75
      g.stroke()
    }
    if (!plain && !on) degrees(g, c, across)
    paint(g, c, p.px)
    if (!plain) scale(g, c)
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
      if (a > 70 && a < W - 60) g.fillText(deg(lon, 'E', 'W'), a + 5, 16)
    }
    const top = Math.min(85, latOf(view.y - H / 2 / view.k))
    const bottom = Math.max(-85, latOf(view.y + H / 2 / view.k))
    for (let lat = Math.ceil(bottom / every) * every; lat < top; lat += every) {
      const [, b] = px([0, Y(lat)])
      g.beginPath(); g.moveTo(0, b); g.lineTo(W, b); g.stroke()
      if (b > 30 && b < H - 50) g.fillText(deg(lat, 'N', 'S'), 8, b - 5)
    }
  }

  // Move and zoom: drag, wheel, or the keys.
  p.zoom = (by, x = p.W / 2, y = p.H / 2) => {
    const { W, H, view } = p
    const k = Math.max(W * 0.8, Math.min(2 ** 30, view.k * by))
    view.x += (x - W / 2) * (1 / view.k - 1 / k)
    view.y += (y - H / 2) * (1 / view.k - 1 / k)
    view.k = k
    moved = true
    p.draw()
  }
  const move = (dx, dy) => { const { view } = p; view.x -= dx / view.k; view.y = Math.max(0, Math.min(1, view.y - dy / view.k)); moved = true; p.draw() }
  canvas.addEventListener('wheel', (ev) => { ev.preventDefault(); const at = canvas.getBoundingClientRect(); p.zoom(Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0018)), ev.clientX - at.left, ev.clientY - at.top) }, { passive: false })
  canvas.addEventListener('pointerdown', (ev) => { canvas.setPointerCapture(ev.pointerId); canvas.classList.add('moving') })
  canvas.addEventListener('pointermove', (ev) => { if (canvas.hasPointerCapture(ev.pointerId)) move(ev.movementX, ev.movementY) })
  for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, () => canvas.classList.remove('moving'))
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
  if (wantsLand) coast().then(p.draw).catch(() => {})
  let stopped = false
  if (lines && !plain) askForStreets(p, () => { if (stopped) return; streets = streetsUnder(p, lines); if (p.W && typeof closest === 'function') p.home(); else p.draw() }).catch(() => {})
  p.stop = () => { stopped = true; streets?.stop(); watch.disconnect(); theme.disconnect(); cancelAnimationFrame(due) }
  // (A picture of it as it stands.)
  p.still = async () => { if (wantsLand) await coast().catch(() => {}); fit(); p.paint(); return canvas.toDataURL('image/png') }
  p.buttons = () => [
    el('button', { type: 'button', class: 'btn btn-quiet', 'aria-label': $t('Zoom out'), onclick: () => p.zoom(1 / 1.6) }, '−'),
    el('button', { type: 'button', class: 'btn btn-quiet', 'aria-label': $t('Zoom in'), onclick: () => p.zoom(1.6) }, '+'),
    el('button', { type: 'button', class: 'btn btn-quiet', onclick: p.home }, $t('Contain'))
  ]
  return p
}

// Names beside points: one that would sit on another, or on a dot (dots:
// [[x, y, how far it reaches]]), waits until you're closer.
export function namer (g, c, dots = []) {
  const taken = dots.map(([a, b, r]) => [a - r, b, r * 2])
  g.font = `15px ${c('--serif')}`
  return (name, a, b) => {
    const wide = g.measureText(name).width
    if (taken.some((t) => a < t[0] + t[2] && a + wide > t[0] && Math.abs(b - t[1]) < 18)) return
    taken.push([a, b, wide])
    g.strokeStyle = c('--paper'); g.lineWidth = 4; g.strokeText(name, a, b + 5)
    g.fillStyle = c('--ink'); g.fillText(name, a, b + 5)
  }
}
