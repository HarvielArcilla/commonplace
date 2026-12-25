// Places and routes from a file, as shapes to draw: GPX (from watches,
// phones and bike computers), KML and KMZ (Google Earth), GeoJSON and
// TopoJSON. -> { shapes, bounds: [west, south, east, north], stats }
//
//   { kind: 'line' | 'area' | 'point', name, points: [[lon, lat, ele?]] }
//
// (An area with holes gives each hole as its own ring in `holes`.)

import { $t } from '@commonplace/words'
import { DOMParser } from '@xmldom/xmldom'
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
      shapes.push({ kind: 'line', name: textOf(trk, 'name'), points: pts.map(read).filter(Boolean) })
    }
  }
  for (const rte of all(doc, 'rte')) shapes.push({ kind: 'line', name: textOf(rte, 'name'), points: all(rte, 'rtept').map(read).filter(Boolean) })
  for (const w of all(doc, 'wpt')) shapes.push({ kind: 'point', name: textOf(w, 'name'), points: [read(w)].filter(Boolean) })
  return { shapes, time: times.reduce((a, b) => a + b, 0) || null }
}

function fromKml (text) {
  const shapes = []
  const coords = (node) => (node ? node.textContent.trim().split(/\s+/).map((c) => point(...c.split(','))).filter(Boolean) : [])
  for (const mark of all(xml(text), 'Placemark')) {
    const name = textOf(mark, 'name')
    for (const n of all(mark, 'Point')) shapes.push({ kind: 'point', name, points: coords(own(n, 'coordinates')).slice(0, 1) })
    for (const n of all(mark, 'LineString')) shapes.push({ kind: 'line', name, points: coords(own(n, 'coordinates')) })
    for (const n of all(mark, 'Polygon')) {
      const ring = (b) => coords(all(b, 'coordinates')[0])
      const outer = own(n, 'outerBoundaryIs')
      if (outer) shapes.push({ kind: 'area', name, points: ring(outer), holes: [...n.childNodes].filter((c) => c.localName === 'innerBoundaryIs').map(ring) })
    }
    for (const n of all(mark, 'Track')) shapes.push({ kind: 'line', name, points: all(n, 'coord').map((c) => point(...c.textContent.trim().split(/\s+/))).filter(Boolean) })
  }
  return { shapes, time: null }
}

function fromGeoJson (data) {
  const shapes = []
  const pts = (list) => (Array.isArray(list) ? list : []).map((c) => (Array.isArray(c) ? point(c[0], c[1], c[2]) : null)).filter(Boolean)
  const walk = (g, name) => {
    if (!g || shapes.length >= MAX_SHAPES) return
    if (g.type === 'FeatureCollection') return (g.features || []).forEach((f) => walk(f, ''))
    if (g.type === 'Feature') { const p = g.properties || {}; return walk(g.geometry, String(p.name ?? p.NAME ?? p.title ?? '')) }
    if (g.type === 'GeometryCollection') return (g.geometries || []).forEach((x) => walk(x, name))
    const c = g.coordinates
    if (!Array.isArray(c)) return
    if (g.type === 'Point') shapes.push({ kind: 'point', name, points: pts([c]) })
    else if (g.type === 'MultiPoint') for (const p of c) shapes.push({ kind: 'point', name, points: pts([p]) })
    else if (g.type === 'LineString') shapes.push({ kind: 'line', name, points: pts(c) })
    else if (g.type === 'MultiLineString') for (const l of c) shapes.push({ kind: 'line', name, points: pts(l) })
    else if (g.type === 'Polygon') shapes.push({ kind: 'area', name, points: pts(c[0]), holes: c.slice(1).map(pts) })
    else if (g.type === 'MultiPolygon') for (const p of c) shapes.push({ kind: 'area', name, points: pts(p[0]), holes: p.slice(1).map(pts) })
  }
  walk(data, '')
  return { shapes, time: null }
}

const RAD = Math.PI / 180
function metres (a, b) {
  const h = Math.sin((b[1] - a[1]) * RAD / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin((b[0] - a[0]) * RAD / 2) ** 2
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)))
}

// How far the lines go, and how high: [[metres along, metres up]].
function measure (lines, time) {
  let distance = 0
  let climb = 0
  const profile = []
  for (const l of lines) {
    let low = null
    l.points.forEach((p, i) => {
      if (i) distance += metres(l.points[i - 1], p)
      if (p[2] == null) return
      profile.push([distance, p[2]])
      // (Small wobbles in a watch's height aren't hills: 3 m or more counts.)
      if (low == null || p[2] < low) low = p[2]
      else if (p[2] - low >= 3) { climb += p[2] - low; low = p[2] }
    })
  }
  const step = Math.max(1, Math.ceil(profile.length / 1200))
  return { distance, climb: profile.length ? climb : null, time, profile: profile.filter((_, i) => i % step === 0 || i === profile.length - 1) }
}

export async function readPlaces (bytes, ext) {
  let got
  const text = () => Buffer.from(bytes).toString('utf8').replace(/^\ufeff/, '')
  if (ext === 'gpx') got = fromGpx(text())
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
