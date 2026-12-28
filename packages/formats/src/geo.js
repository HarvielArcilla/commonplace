// Places and routes from a file, as shapes to draw: GPX, TCX and FIT (from
// watches, phones and bike computers), KML and KMZ (Google Earth and My
// Maps), GeoJSON and TopoJSON (core/file-exts.js lists them). -> { shapes, bounds: [west, south, east, north], stats }
//
//   { kind: 'line' | 'area' | 'point', name, note, color (as #rrggbb, or
//     none), points: [[lon, lat, ele?]] }
//
// (An area with holes gives each hole as its own ring in `holes`.)

import { $t } from '@commonplace/words'
import { DOMParser } from '@xmldom/xmldom'
import { isFit, readFit } from './fit.js'
import { measure } from './geo-measure.js'
import { openZip } from './zip.js'
import { feature } from 'topojson-client'

const MAX_POINTS = 500000
const MAX_SHAPES = 20000

const xml = (text) => new DOMParser({ onError: () => {} }).parseFromString(text, 'text/xml')
const all = (node, name) => [...node.getElementsByTagNameNS('*', name)]
const own = (node, name) => [...node.childNodes].find((n) => n.nodeType === 1 && n.localName === name)
const textOf = (node, name) => own(node, name)?.textContent.trim() || ''
const num = (v) => { const n = Number(v); return v === '' || v == null || !Number.isFinite(n) ? null : n }

function point (lon, lat, ele) {
  const x = num(lon)
  const y = num(lat)
  if (x == null || y == null || Math.abs(y) > 90 || Math.abs(x) > 540) return null
  const e = num(ele)
  return e == null ? [x, y] : [x, y, e]
}

function fromGpx (text) {
  const doc = xml(text)
  const shapes = []
  const times = []
  const read = (n) => point(n.getAttribute('lon'), n.getAttribute('lat'), textOf(n, 'ele'))
  for (const trk of all(doc, 'trk')) {
    for (const seg of all(trk, 'trkseg')) {
      const pts = all(seg, 'trkpt')
      const span = [pts[0], pts[pts.length - 1]].map((p) => Date.parse(p ? textOf(p, 'time') : ''))
      if (span[1] > span[0]) times.push(span[1] - span[0])
      shapes.push({ kind: 'line', name: textOf(trk, 'name'), note: textOf(trk, 'desc'), points: pts.map(read).filter(Boolean) })
    }
  }
  for (const rte of all(doc, 'rte')) shapes.push({ kind: 'line', name: textOf(rte, 'name'), note: textOf(rte, 'desc'), points: all(rte, 'rtept').map(read).filter(Boolean) })
  for (const w of all(doc, 'wpt')) shapes.push({ kind: 'point', name: textOf(w, 'name'), note: textOf(w, 'desc') || textOf(w, 'cmt'), points: [read(w)].filter(Boolean) })
  return { shapes, time: times.reduce((a, b) => a + b, 0) || null }
}

// Garmin Training Center's: rides that were taken, in laps, and courses to
// follow, with their turns.
function fromTcx (text) {
  const doc = xml(text)
  const shapes = []
  let time = 0
  const place = (n) => { const p = own(n, 'Position'); return p ? point(textOf(p, 'LongitudeDegrees'), textOf(p, 'LatitudeDegrees'), textOf(n, 'AltitudeMeters')) : null }
  for (const one of [...all(doc, 'Activity'), ...all(doc, 'Course')]) {
    const pts = all(one, 'Trackpoint')
    const [began, ended] = [pts[0], pts.at(-1)].map((p) => Date.parse(p ? textOf(p, 'Time') : ''))
    if (ended > began) time += ended - began
    shapes.push({ kind: 'line', name: textOf(one, 'Name') || one.getAttribute('Sport') || '', note: textOf(one, 'Notes'), points: pts.map(place).filter(Boolean) })
    for (const n of all(one, 'CoursePoint')) shapes.push({ kind: 'point', name: textOf(n, 'Name'), note: textOf(n, 'Notes'), points: [place(n)].filter(Boolean) })
  }
  return { shapes, time: time || null }
}

function fromFit (bytes) {
  if (!isFit(bytes)) throw new Error($t('This map couldn’t be read. It may be damaged.'))
  const { points, name, turns, time } = readFit(bytes)
  return { shapes: [{ kind: 'line', name, note: '', points }, ...turns.map((t) => ({ kind: 'point', name: t.name, note: '', points: [t.point] }))], time }
}

function fromKml (text) {
  const shapes = []
  const coords = (node) => (node ? node.textContent.trim().split(/\s+/).map((c) => point(...c.split(','))).filter(Boolean) : [])
  const doc = xml(text)
  // (Colors are in styles, by name; and go blue, green, red.)
  const colorIn = (style, what) => { const m = /^\s*[0-9a-f]{2}([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})\s*$/i.exec((all(style, what)[0] && textOf(all(style, what)[0], 'color')) || ''); return m ? `#${m[3]}${m[2]}${m[1]}`.toLowerCase() : null }
  const styles = new Map(all(doc, 'Style').map((n) => [n.getAttribute('id'), n]))
  for (const n of all(doc, 'StyleMap')) { const url = all(n, 'styleUrl')[0]?.textContent.trim().replace(/^.*#/, ''); if (styles.has(url)) styles.set(n.getAttribute('id'), styles.get(url)) }
  for (const mark of all(doc, 'Placemark')) {
    const style = own(mark, 'Style') || styles.get(textOf(mark, 'styleUrl').replace(/^.*#/, ''))
    const said = (what) => ({ name: textOf(mark, 'name'), note: textOf(mark, 'description').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''), color: style ? colorIn(style, what) : null })
    for (const n of all(mark, 'Point')) shapes.push({ kind: 'point', ...said('IconStyle'), points: coords(own(n, 'coordinates')).slice(0, 1) })
    for (const n of all(mark, 'LineString')) shapes.push({ kind: 'line', ...said('LineStyle'), points: coords(own(n, 'coordinates')) })
    for (const n of all(mark, 'Polygon')) {
      const ring = (b) => coords(all(b, 'coordinates')[0])
      const outer = own(n, 'outerBoundaryIs')
      if (outer) shapes.push({ kind: 'area', ...said('LineStyle'), points: ring(outer), holes: [...n.childNodes].filter((c) => c.localName === 'innerBoundaryIs').map(ring) })
    }
    for (const n of all(mark, 'Track')) shapes.push({ kind: 'line', ...said('LineStyle'), points: all(n, 'coord').map((c) => point(...c.textContent.trim().split(/\s+/))).filter(Boolean) })
  }
  return { shapes, time: null }
}

function fromGeoJson (data) {
  const shapes = []
  const pts = (list) => (Array.isArray(list) ? list : []).map((c) => (Array.isArray(c) ? point(c[0], c[1], c[2]) : null)).filter(Boolean)
  const walk = (g, said) => {
    if (!g || shapes.length >= MAX_SHAPES) return
    if (g.type === 'FeatureCollection') return (g.features || []).forEach((f) => walk(f, {}))
    if (g.type === 'Feature') { const p = g.properties || {}; return walk(g.geometry, { name: String(p.name ?? p.NAME ?? p.title ?? p.location?.name ?? ''), note: String(p.description ?? p.desc ?? ''), color: [p.stroke, p['marker-color'], p.color].find((c) => /^#[0-9a-f]{6}$/i.test(c)) || null }) }
    if (g.type === 'GeometryCollection') return (g.geometries || []).forEach((x) => walk(x, said))
    const c = g.coordinates
    if (!Array.isArray(c)) return
    if (g.type === 'Point') shapes.push({ kind: 'point', ...said, points: pts([c]) })
    else if (g.type === 'MultiPoint') for (const p of c) shapes.push({ kind: 'point', ...said, points: pts([p]) })
    else if (g.type === 'LineString') shapes.push({ kind: 'line', ...said, points: pts(c) })
    else if (g.type === 'MultiLineString') for (const l of c) shapes.push({ kind: 'line', ...said, points: pts(l) })
    else if (g.type === 'Polygon') shapes.push({ kind: 'area', ...said, points: pts(c[0]), holes: c.slice(1).map(pts) })
    else if (g.type === 'MultiPolygon') for (const p of c) shapes.push({ kind: 'area', ...said, points: pts(p[0]), holes: p.slice(1).map(pts) })
  }
  walk(data, {})
  return { shapes, time: null }
}

export async function readPlaces (bytes, ext) {
  let got
  const text = () => Buffer.from(bytes).toString('utf8').replace(/^\ufeff/, '')
  if (ext === 'gpx') got = fromGpx(text())
  else if (ext === 'tcx') got = fromTcx(text())
  else if (ext === 'fit') got = fromFit(bytes)
  else if (ext === 'kml') got = fromKml(text())
  else if (ext === 'kmz') {
    const zip = await openZip(bytes, { max: 512 * 1024 * 1024 }).catch((err) => { throw err.said ? err : new Error($t('This map couldn’t be read. It may be damaged.')) })
    const f = zip.file('doc.kml') || Object.values(zip.files).find((x) => /\.kml$/i.test(x.name))
    if (!f) throw new Error($t('This file contains no map.'))
    got = fromKml(await f.async('string'))
  } else {
    let data
    try { data = JSON.parse(text()) } catch { throw new Error($t('This map couldn’t be read. It may be damaged.')) }
    if (data?.type === 'Topology') data = { type: 'FeatureCollection', features: Object.values(data.objects || {}).flatMap((o) => { const f = feature(data, o); return f.features || [f] }) }
    got = fromGeoJson(data)
  }
  let left = MAX_POINTS
  const shapes = []
  for (const s of got.shapes) {
    if (!s.points.length || (s.kind !== 'point' && s.points.length < 2) || (left -= s.points.length) < 0 || shapes.length >= MAX_SHAPES) continue
    shapes.push(s)
  }
  if (!shapes.length) throw new Error($t('This file contains no places or routes.'))
  const bounds = [Infinity, Infinity, -Infinity, -Infinity]
  for (const s of shapes) for (const [x, y] of s.points) { bounds[0] = Math.min(bounds[0], x); bounds[1] = Math.min(bounds[1], y); bounds[2] = Math.max(bounds[2], x); bounds[3] = Math.max(bounds[3], y) }
  return { shapes, bounds, stats: measure(shapes.filter((s) => s.kind === 'line'), got.time), cut: shapes.length < got.shapes.filter((s) => s.points.length).length }
}
