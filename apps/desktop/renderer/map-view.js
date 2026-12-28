// Routes and places from a file (GPX, KML, GeoJSON…), drawn on a map
// (map-plate.js), with the climb underneath when the file knows it.

import { $t, locale } from '@commonplace/words'
import { el } from './ui.js'
import { cp } from './state.js'
import { mapPlate, namer, far, X, Y, EARTH } from './map-plate.js'

const RAD = Math.PI / 180
const long = (ms) => { const min = Math.round(ms / 60000); return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min` }

export async function map (box, source, name, done, { cover = false } = {}) {
  const data = await cp.viewMap(source)
  const shapes = data.shapes.map((s) => ({ ...s, xy: s.points.map(([a, b]) => [X(a), Y(b)]), inner: (s.holes || []).map((h) => h.map(([a, b]) => [X(a), Y(b)])) }))
  const [w, s, e, n] = data.bounds
  const wide = Math.max(e - w, n - s)

  let along = null // where the pointer is on the climb, in metres
  const plate = mapPlate({ label: $t('{name}, a map', { name }), bounds: () => data.bounds, paint, plain: cover, lines: () => shapes.map((s) => s.xy), land: wide > 0.5 || !data.stats.distance })

  function paint (g, c, px) {
    // Areas, then lines, then places with their names.
    const ink = c('--mark')
    for (const a of shapes) {
      if (a.kind !== 'area') continue
      g.beginPath()
      for (const ring of [a.xy, ...a.inner]) { plate.trace(g, ring); g.closePath() }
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
      for (const [color, width] of [[c('--paper'), 6], [ink, 2.5]]) { g.beginPath(); plate.trace(g, a.xy); g.strokeStyle = color; g.lineWidth = width; g.stroke() }
    }
    const lines = shapes.filter((x) => x.kind === 'line')
    if (lines.length === 1) {
      const dot = (p, fill) => { const [a, b] = px(p); g.beginPath(); g.arc(a, b, 5, 0, 7); g.fillStyle = fill; g.fill(); g.strokeStyle = ink; g.lineWidth = 2; g.stroke() }
      dot(lines[0].xy[0], c('--paper'))
      dot(lines[0].xy.at(-1), ink)
    }
    const named = namer(g, c)
    for (const p of shapes) {
      if (p.kind !== 'point') continue
      const [a, b] = px(p.xy[0])
      if (a < -20 || b < -20 || a > plate.W + 20 || b > plate.H + 20) continue
      g.beginPath(); g.arc(a, b, 4, 0, 7); g.fillStyle = ink; g.fill(); g.strokeStyle = c('--paper'); g.lineWidth = 1.5; g.stroke()
      if (p.name) named(p.name, a + 10, b)
    }
    if (along != null) {
      const at = spot(along)
      if (at) { const [a, b] = px(at); g.beginPath(); g.arc(a, b, 6, 0, 7); g.fillStyle = c('--ink'); g.fill(); g.strokeStyle = c('--paper'); g.lineWidth = 2; g.stroke() }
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

  const { distance, climb, time, profile } = data.stats
  const count = (kind, one, many) => { const c = shapes.filter((x) => x.kind === kind).length; return c ? `${c.toLocaleString(locale())} ${c === 1 ? one : many}` : null }
  const facts = [distance ? far(distance) : null, climb ? $t('{climb} m elevation', { climb: Math.round(climb).toLocaleString(locale()) }) : null, time ? long(time) : null, count('point', 'place', 'places'), count('area', 'area', 'areas')].filter(Boolean)
  const title = shapes.find((x) => x.kind === 'line' && x.name)?.name
  box.replaceChildren(cover
    ? plate.stage
    : el('div', { class: 'map' }, plate.stage,
      profile.length > 5 ? climbChart(profile, (m) => { along = m; plate.draw() }) : null,
      el('footer', { class: 'view-caption' }, title ? el('strong', {}, title) : null, ...facts.map((f) => el('span', {}, f)), data.cut ? el('span', {}, $t('This drawing is too large to show in full')) : null,
        el('span', { class: 'view-caption-gap' }), ...plate.buttons())))
  done.push(plate.stop)
  return { still: plate.still }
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
  const says = el('span', { class: 'climb-at' }, $t('{lo} to {hi} m', { lo: Math.round(lo).toLocaleString(locale()), hi: Math.round(hi).toLocaleString(locale()) }))
  const box = el('div', { class: 'climb' }, says)
  const t = document.createElement('template')
  t.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Height along the way"><polygon points="0,${H} ${line} ${W},${H}"/><polyline points="${line}" vector-effect="non-scaling-stroke"/></svg>`
  const pic = t.content.firstChild
  box.append(pic)
  pic.addEventListener('pointermove', (e) => {
    const r = pic.getBoundingClientRect()
    const m = (e.clientX - r.left) / r.width * len
    const p = profile.reduce((a, b) => (Math.abs(b[0] - m) < Math.abs(a[0] - m) ? b : a))
    says.textContent = $t('{p} m, {far} along', { p: Math.round(p[1]).toLocaleString(locale()), far: far(p[0]) })
    onAt(m)
  })
  pic.addEventListener('pointerleave', () => { says.textContent = $t('{lo} to {hi} m', { lo: Math.round(lo).toLocaleString(locale()), hi: Math.round(hi).toLocaleString(locale()) }); onAt(null) })
  return box
}
