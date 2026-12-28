// Routes and places from a file (GPX, KML, GeoJSON…), drawn on a map
// (map-plate.js), with the climb underneath when the file knows it.

import { $t, locale } from '@commonplace/words'
import { el } from './ui.js'
import { cp } from './state.js'
import { mapPlate, far, EARTH } from './map-plate.js'
import { paintThings, thingsOf } from './map-paint.js'

const RAD = Math.PI / 180
const long = (ms) => { const min = Math.round(ms / 60000); return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min` }

export async function map (box, source, name, done, { cover = false } = {}) {
  const data = await cp.viewMap(source)
  const things = thingsOf(data.shapes)
  const routes = data.shapes.map((s, i) => ({ ...s, xy: things[i].xy })).filter((s) => s.kind === 'line')

  let along = null // where the pointer is on the climb, in metres
  const plate = mapPlate({ label: $t('{name}, a map', { name }), bounds: () => data.bounds, paint, plain: cover, lines: () => things.map((t) => t.xy) })

  function paint (g, c, px) {
    paintThings(plate, g, c, things, { color: c('--mark'), ends: true })
    if (along != null) {
      const at = spot(along)
      if (at) { const [a, b] = px(at); g.beginPath(); g.arc(a, b, 6, 0, 7); g.fillStyle = c('--ink'); g.fill(); g.strokeStyle = c('--paper'); g.lineWidth = 2; g.stroke() }
    }
  }

  // A point so many metres along the lines (for the climb underneath).
  const path = []
  let run = 0
  for (const l of routes) {
    l.points.forEach((p, i) => {
      if (i) { const q = l.points[i - 1]; run += Math.hypot((p[0] - q[0]) * Math.cos(p[1] * RAD), p[1] - q[1]) * EARTH / 360 }
      path.push([run, l.xy[i]])
    })
  }
  const spot = (m) => { let a = 0; let b = path.length - 1; while (a < b) { const mid = (a + b) >> 1; if (path[mid][0] < m) a = mid + 1; else b = mid } return path[a]?.[1] }

  const { distance, climb, time, profile } = data.stats
  const [places, areas] = ['place', 'area'].map((type) => things.filter((t) => t.type === type).length)
  const facts = [distance ? far(distance) : null, climb ? $t('{climb} m elevation', { climb: Math.round(climb).toLocaleString(locale()) }) : null, time ? long(time) : null, places ? $t('{n, plural, one {# place} other {# places}}', { n: places }) : null, areas ? $t('{n, plural, one {# area} other {# areas}}', { n: areas }) : null].filter(Boolean)
  const title = routes.find((x) => x.name)?.name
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
export function climbChart (profile, onAt) {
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
