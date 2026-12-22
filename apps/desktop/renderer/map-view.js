// Routes and places from a file (GPX, KML, GeoJSON…), drawn as a plate:
// its lines and points on paper, a scale, degrees along the edge, and the
// climb underneath when the file knows it. Coastlines come with the app
// (Natural Earth, public domain) and nothing is fetched: where you went
// stays on this computer.

import { el } from './ui.js'
import { cp } from './state.js'

const RAD = Math.PI / 180
const X = (lon) => (lon + 180) / 360
const Y = (lat) => { const s = Math.sin(Math.max(-85, Math.min(85, lat)) * RAD); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) }
const lonOf = (x) => x * 360 - 180
const latOf = (y) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD
const EARTH = 40075016.7 // metres around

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

const far = (m) => (m >= 1000 ? `${(m / 1000).toLocaleString(undefined, { maximumFractionDigits: m < 100000 ? 1 : 0 })} km` : `${Math.round(m)} m`)
const long = (ms) => { const min = Math.round(ms / 60000); return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min` }
const deg = (v, pos, neg) => `${Math.abs(v).toLocaleString(undefined, { maximumFractionDigits: 3 })}° ${v >= 0 ? pos : neg}`
// A round step near `about`: 1, 2 or 5 times a power of ten.
const step = (about) => { const p = 10 ** Math.floor(Math.log10(about)); return [1, 2, 5, 10].map((k) => k * p).find((s) => s >= about) }

export async function map (box, source, name, done, { cover = false } = {}) {
  const data = await cp.viewMap(source)
  const shapes = data.shapes.map((s) => ({ ...s, xy: s.points.map(([a, b]) => [X(a), Y(b)]), inner: (s.holes || []).map((h) => h.map(([a, b]) => [X(a), Y(b)])) }))
  const [w, s, e, n] = data.bounds
  const wide = Math.max(e - w, n - s)

  const canvas = el('canvas', { class: 'map-canvas', tabindex: '0', role: 'img', 'aria-label': `${name}, a map` })
  const stage = el('div', { class: 'map-stage' }, canvas)
  let W = 0
  let H = 0
  let view = null // { x, y: the middle; k: px across the whole world }
  let along = null // where the pointer is on the climb, in metres

  const home = () => {
    const x0 = X(w); const x1 = X(e); const y0 = Y(n); const y1 = Y(s)
    const k = Math.min((W - (cover ? 40 : 140)) / Math.max(x1 - x0, 1e-7), (H - (cover ? 40 : 120)) / Math.max(y1 - y0, 1e-7), 2 ** 27)
    view = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, k: Math.max(k, W * 0.8) }
    draw()
  }
  let due = false
  const draw = () => { if (!due) { due = true; requestAnimationFrame(() => { due = false; paint() }) } }
  const px = ([x, y]) => [(x - view.x) * view.k + W / 2, (y - view.y) * view.k + H / 2]

  function trace (g, pts) {
    pts.forEach((p, i) => { const [a, b] = px(p); if (i) g.lineTo(a, b); else g.moveTo(a, b) })
  }

  function paint () {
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
    if (land && across > 1.5) {
      g.beginPath()
      for (const ring of land) { trace(g, ring); g.closePath() }
      g.fillStyle = c('--desk')
      g.fill('evenodd')
      g.strokeStyle = c('--ink-faint')
      g.lineWidth = 0.75
      g.stroke()
    }
    if (!cover) degrees(g, c, across)
    // Areas, then lines, then places with their names.
    const ink = c('--mark')
    for (const a of shapes) {
      if (a.kind !== 'area') continue
      g.beginPath()
      for (const ring of [a.xy, ...a.inner]) { trace(g, ring); g.closePath() }
      g.globalAlpha = 0.12
      g.fillStyle = ink
      g.fill('evenodd')
      g.globalAlpha = 1
      g.strokeStyle = ink
      g.lineWidth = 1.25
      g.stroke()
    }
    for (const a of shapes) {
      if (a.kind !== 'line') continue
      for (const [color, width] of [[c('--paper'), 6], [ink, 2.5]]) { g.beginPath(); trace(g, a.xy); g.strokeStyle = color; g.lineWidth = width; g.stroke() }
    }
    const lines = shapes.filter((x) => x.kind === 'line')
    if (lines.length === 1) {
      const dot = (p, fill) => { const [a, b] = px(p); g.beginPath(); g.arc(a, b, 5, 0, 7); g.fillStyle = fill; g.fill(); g.strokeStyle = ink; g.lineWidth = 2; g.stroke() }
      dot(lines[0].xy[0], c('--paper'))
      dot(lines[0].xy.at(-1), ink)
    }
    const taken = []
    g.font = `15px ${c('--serif')}`
    for (const p of shapes) {
      if (p.kind !== 'point') continue
      const [a, b] = px(p.xy[0])
      if (a < -20 || b < -20 || a > W + 20 || b > H + 20) continue
      g.beginPath(); g.arc(a, b, 4, 0, 7); g.fillStyle = ink; g.fill(); g.strokeStyle = c('--paper'); g.lineWidth = 1.5; g.stroke()
      if (!p.name) continue
      const wd = g.measureText(p.name).width
      // (A name that would sit on another waits until you're closer.)
      if (taken.some((t) => a + 10 < t[0] + t[2] && a + 10 + wd > t[0] && Math.abs(b - t[1]) < 18)) continue
      taken.push([a + 10, b, wd])
      g.strokeStyle = c('--paper'); g.lineWidth = 4; g.strokeText(p.name, a + 10, b + 5)
      g.fillStyle = c('--ink'); g.fillText(p.name, a + 10, b + 5)
    }
    if (along != null) {
      const at = spot(along)
      if (at) { const [a, b] = px(at); g.beginPath(); g.arc(a, b, 6, 0, 7); g.fillStyle = c('--ink'); g.fill(); g.strokeStyle = c('--paper'); g.lineWidth = 2; g.stroke() }
    }
    if (cover) return
    // The scale, true at the middle of the map.
    const perPx = EARTH * Math.cos(latOf(view.y) * RAD) / view.k
    const bar = step(perPx * 70)
    const bw = bar / perPx
    g.fillStyle = c('--ink'); g.strokeStyle = c('--ink'); g.lineWidth = 1.25
    g.beginPath(); g.moveTo(24, H - 30); g.lineTo(24, H - 24); g.lineTo(24 + bw, H - 24); g.lineTo(24 + bw, H - 30); g.stroke()
    g.font = `italic 13px ${c('--serif')}`
    g.fillText(far(bar), 24, H - 36)
  }

  // Degrees: hairlines, named along the edge.
  function degrees (g, c, across) {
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

  // A point so many metres along the lines (for the climb underneath).
  const path = []
  let run = 0
  for (const l of shapes.filter((x) => x.kind === 'line')) {
    l.points.forEach((p, i) => {
      if (i) { const q = l.points[i - 1]; run += Math.hypot((p[0] - q[0]) * Math.cos(p[1] * RAD), p[1] - q[1]) * EARTH / 360 }
      path.push([run, l.xy[i]])
    })
  }
  const spot = (m) => { let a = 0; let b = path.length - 1; while (a < b) { const mid = (a + b) >> 1; if (path[mid][0] < m) a = mid + 1; else b = mid } return path[a]?.[1] }

  // Move and zoom: drag, wheel, or the keys.
  const zoom = (by, x = W / 2, y = H / 2) => {
    const k = Math.max(W * 0.8, Math.min(2 ** 30, view.k * by))
    view.x += (x - W / 2) * (1 / view.k - 1 / k)
    view.y += (y - H / 2) * (1 / view.k - 1 / k)
    view.k = k
    draw()
  }
  const move = (dx, dy) => { view.x -= dx / view.k; view.y = Math.max(0, Math.min(1, view.y - dy / view.k)); draw() }
  canvas.addEventListener('wheel', (ev) => { ev.preventDefault(); const at = canvas.getBoundingClientRect(); zoom(Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0018)), ev.clientX - at.left, ev.clientY - at.top) }, { passive: false })
  canvas.addEventListener('pointerdown', (ev) => { canvas.setPointerCapture(ev.pointerId); canvas.classList.add('moving') })
  canvas.addEventListener('pointermove', (ev) => { if (canvas.hasPointerCapture(ev.pointerId)) move(ev.movementX, ev.movementY) })
  for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, () => canvas.classList.remove('moving'))
  canvas.addEventListener('keydown', (ev) => {
    const go = { ArrowLeft: () => move(60, 0), ArrowRight: () => move(-60, 0), ArrowUp: () => move(0, 60), ArrowDown: () => move(0, -60), '+': () => zoom(1.4), '=': () => zoom(1.4), '-': () => zoom(1 / 1.4) }[ev.key]
    if (go) { ev.preventDefault(); go() }
  })

  const { distance, climb, time, profile } = data.stats
  const count = (kind, one, many) => { const c = shapes.filter((x) => x.kind === kind).length; return c ? `${c.toLocaleString()} ${c === 1 ? one : many}` : null }
  const facts = [distance ? far(distance) : null, climb ? `${Math.round(climb).toLocaleString()} m up` : null, time ? long(time) : null, count('point', 'place', 'places'), count('area', 'area', 'areas')].filter(Boolean)
  const title = shapes.find((x) => x.kind === 'line' && x.name)?.name
  const plate = el('div', { class: 'map' }, stage,
    profile.length > 5 ? climbChart(profile, (m) => { along = m; draw() }) : null,
    el('footer', { class: 'view-caption' }, title ? el('strong', {}, title) : null, ...facts.map((f) => el('span', {}, f)), data.cut ? el('span', {}, 'Too much to show all of it') : null,
      el('span', { class: 'view-caption-gap' }),
      el('button', { type: 'button', class: 'btn btn-quiet', 'aria-label': 'Zoom out', onclick: () => zoom(1 / 1.6) }, '−'),
      el('button', { type: 'button', class: 'btn btn-quiet', 'aria-label': 'Zoom in', onclick: () => zoom(1.6) }, '+'),
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: home }, 'Show it all')))
  box.replaceChildren(cover ? stage : plate)

  const fit = () => {
    const first = !W
    W = stage.clientWidth
    H = stage.clientHeight
    const r = Math.min(2, devicePixelRatio)
    canvas.width = W * r
    canvas.height = H * r
    if (first && W) home(); else draw()
  }
  const watch = new ResizeObserver(fit)
  watch.observe(stage)
  const theme = new MutationObserver(draw)
  theme.observe(document.documentElement, { attributeFilter: ['data-theme'] })
  if (wide > 0.5 || !distance) coast().then(draw).catch(() => {})
  done.push(() => { watch.disconnect(); theme.disconnect() })
  // (A picture of it as it stands, for a cover.)
  return { async still () { if (wide > 0.5 || !distance) await coast().catch(() => {}); fit(); paint(); return canvas.toDataURL('image/png') } }
}

// The climb: height along the way; point at it to see where on the map.
function climbChart (profile, onAt) {
  const [W, H] = [1000, 90]
  const heights = profile.map((p) => p[1])
  const lo = Math.min(...heights)
  const hi = Math.max(...heights)
  const len = profile.at(-1)[0] || 1
  const at = ([m, h]) => `${(m / len * W).toFixed(1)},${(H - 6 - (h - lo) / Math.max(hi - lo, 10) * (H - 16)).toFixed(1)}`
  const line = profile.map(at).join(' ')
  const says = el('span', { class: 'climb-at' }, `${Math.round(lo).toLocaleString()} to ${Math.round(hi).toLocaleString()} m`)
  const box = el('div', { class: 'climb' }, says)
  const t = document.createElement('template')
  t.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Height along the way"><polygon points="0,${H} ${line} ${W},${H}"/><polyline points="${line}" vector-effect="non-scaling-stroke"/></svg>`
  const pic = t.content.firstChild
  box.append(pic)
  pic.addEventListener('pointermove', (e) => {
    const r = pic.getBoundingClientRect()
    const m = (e.clientX - r.left) / r.width * len
    const p = profile.reduce((a, b) => (Math.abs(b[0] - m) < Math.abs(a[0] - m) ? b : a))
    says.textContent = `${Math.round(p[1]).toLocaleString()} m, ${far(p[0])} along`
    onAt(m)
  })
  pic.addEventListener('pointerleave', () => { says.textContent = `${Math.round(lo).toLocaleString()} to ${Math.round(hi).toLocaleString()} m`; onAt(null) })
  return box
}
