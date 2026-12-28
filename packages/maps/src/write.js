// A map for other apps: GPX (watches, bike computers, hiking apps), KML
// (Google Earth, Google My Maps) and GeoJSON.

import { features } from './text.js'
import { COLORS, readItems, readLayers } from './model.js'

const esc = (s) => String(s).replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const tag = (name, value) => (value ? `<${name}>${esc(value)}</${name}>` : '')
const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n'

// (An area goes as the route around it: GPX has none.)
export function gpx (ydoc, title) {
  const items = readItems(ydoc)
  const at = (name, p, more = '') => `<${name} lat="${p[1]}" lon="${p[0]}">${p[2] == null ? '' : `<ele>${p[2]}</ele>`}${more}</${name}>`
  return `${HEAD}<gpx version="1.1" creator="commonplace" xmlns="http://www.topografix.com/GPX/1/1">\n<metadata>${tag('name', title)}</metadata>\n${[
    ...items.filter((i) => i.type === 'place').map((i) => at('wpt', i.points[0], tag('name', i.name) + tag('desc', i.note))),
    ...items.filter((i) => i.type !== 'place').map((i) => `<trk>${tag('name', i.name)}${tag('desc', i.note)}<trkseg>${(i.type === 'area' ? [...i.points, i.points[0]] : i.points).map((p) => at('trkpt', p)).join('')}</trkseg></trk>`)
  ].join('\n')}\n</gpx>\n`
}

export function kml (ydoc, title) {
  const items = readItems(ydoc)
  // (Its colors go blue, green, red.)
  const color = (hex, alpha) => alpha + hex.slice(5, 7) + hex.slice(3, 5) + hex.slice(1, 3)
  const list = (points) => points.map((p) => p.join(',')).join(' ')
  const ring = (points) => `<LinearRing><coordinates>${list([...points, points[0]])}</coordinates></LinearRing>`
  const mark = (i) => `<Placemark>${tag('name', i.name)}${tag('description', i.note)}<styleUrl>#c${i.color.slice(1)}</styleUrl>${
    i.type === 'place' ? `<Point><coordinates>${list(i.points)}</coordinates></Point>`
      : i.type === 'route' ? `<LineString><tessellate>1</tessellate><coordinates>${list(i.points)}</coordinates></LineString>`
        : `<Polygon><outerBoundaryIs>${ring(i.points)}</outerBoundaryIs>${i.holes.map((h) => `<innerBoundaryIs>${ring(h)}</innerBoundaryIs>`).join('')}</Polygon>`}</Placemark>`
  const styles = [...new Set(items.map((i) => i.color))].map((c) => `<Style id="c${c.slice(1)}"><IconStyle><color>${color(c, 'ff')}</color></IconStyle><LineStyle><color>${color(c, 'ff')}</color><width>3</width></LineStyle><PolyStyle><color>${color(c, '33')}</color></PolyStyle></Style>`)
  return `${HEAD}<kml xmlns="http://www.opengis.net/kml/2.2"><Document>${tag('name', title)}\n${[
    ...styles,
    ...items.filter((i) => !i.layer).map(mark),
    ...readLayers(ydoc).map((l) => `<Folder>${tag('name', l.name)}\n${items.filter((i) => i.layer === l.id).map(mark).join('\n')}\n</Folder>`)
  ].join('\n')}\n</Document></kml>\n`
}

// (With the names for colors that other apps go by.)
export const geojson = (ydoc) => JSON.stringify({
  type: 'FeatureCollection',
  features: features(ydoc).map((f) => { const { color = COLORS[0][1], ...rest } = f.properties; return { ...f, properties: { ...rest, ...(f.geometry.type === 'Point' ? { 'marker-color': color } : { stroke: color }) } } })
}, null, 1)
