// How the streets are drawn: paper, ink and a little green and blue, so that
// what's from the file stands out on them. The tiles have OpenMapTiles'
// layers (openmaptiles.org/schema).

import { language } from '@commonplace/words'

const LIGHT = { paper: '#faf8f3', built: '#f3f0e8', wood: '#dfe8d6', grass: '#e9eedd', park: '#dde9d3', sand: '#f3ecd6', ice: '#eef4f6', water: '#c9dbe3', shore: '#9fb8c4', stream: '#b3ccd8', house: '#e8e3d8', edge: '#d9d2c3', road: '#ffffff', main: '#fbeecb', mainEdge: '#dfc98f', path: '#b09b7c', rail: '#bdb6aa', border: '#a59c8d', ink: '#3b3833', soft: '#7a7367', sea: '#5b8398', halo: '#fdfcf9' }
const DARK = { paper: '#1d1c1a', built: '#232220', wood: '#222a22', grass: '#242922', park: '#233026', sand: '#2a2720', ice: '#2a2f32', water: '#16252d', shore: '#34505e', stream: '#254250', house: '#2b2926', edge: '#141312', road: '#3a3733', main: '#544a33', mainEdge: '#141312', path: '#7d6f58', rail: '#4b4741', border: '#6f685d', ink: '#d9d4c9', soft: '#9b9488', sea: '#6f9bb0', halo: '#1a1917' }

export const colors = (dark) => (dark ? DARK : LIGHT)

const SERIF = '"Source Serif 4 Variable"'
// (A weight or a slant is read from the first name, which needn't exist.)
const font = (how) => [how ? `"Map ${how}",${SERIF}` : SERIF]
const by = (...stops) => ['interpolate', ['exponential', 1.5], ['zoom'], ...stops]
const is = (...classes) => ['in', ['get', 'class'], ['literal', classes]]
const line = { 'line-cap': 'round', 'line-join': 'round' }

export function mapStyle (dark) {
  const c = colors(dark)
  const name = ['coalesce', ['get', `name:${language().tag.split('-')[0]}`], ['get', 'name:latin'], ['get', 'name']]
  const layer = (id, type, from, paint, more = {}) => ({ id, type, source: 'streets', 'source-layer': from, paint, ...more })
  const fill = (id, from, color, more) => layer(id, 'fill', from, { 'fill-color': color, 'fill-antialias': false }, more)
  const words = (id, from, { size, color = c.ink, how = '', layout = {}, ...more }) => layer(id, 'symbol', from, { 'text-color': color, 'text-halo-color': c.halo, 'text-halo-width': 1.4 },
    { layout: { 'text-field': name, 'text-font': font(how), 'text-size': size, 'text-max-width': 8, 'text-padding': 6, ...layout }, ...more })
  const roads = (id, filter, color, edge, wide, minzoom) => [
    layer(`${id}-edge`, 'line', 'transportation', { 'line-color': edge, 'line-width': by(...wide.map((v, i) => (i % 2 ? v + Math.min(2, 0.6 + v * 0.12) : v))) }, { filter, layout: line, minzoom }),
    layer(id, 'line', 'transportation', { 'line-color': color, 'line-width': by(...wide) }, { filter, layout: line, minzoom })
  ]
  const small = roads('small', is('minor', 'service'), c.road, c.edge, [12, 0.5, 14, 2, 16, 7, 20, 40], 12)
  const middle = roads('middle', is('secondary', 'tertiary'), c.road, c.edge, [9, 0.4, 12, 1.6, 14, 4, 16, 10, 20, 52], 9)
  const large = roads('large', is('motorway', 'trunk', 'primary'), c.main, c.mainEdge, [5, 0.5, 9, 1.4, 12, 3, 14, 6, 16, 13, 20, 60], 5)

  return {
    version: 8,
    sources: { streets: { type: 'vector', tiles: ['cptile://{z}/{x}/{y}'], minzoom: 0, maxzoom: 14 } },
    layers: [
      { id: 'paper', type: 'background', paint: { 'background-color': c.paper } },
      fill('built', 'landuse', c.built, { filter: is('residential', 'suburb', 'neighbourhood', 'commercial', 'industrial', 'retail') }),
      fill('grass', 'landcover', c.grass, { filter: is('grass', 'farmland') }),
      fill('wood', 'landcover', c.wood, { filter: is('wood') }),
      fill('sand', 'landcover', c.sand, { filter: is('sand') }),
      fill('ice', 'landcover', c.ice, { filter: is('ice') }),
      fill('park', 'park', c.park, { minzoom: 8 }),
      fill('water', 'water', c.water, { filter: ['!=', ['get', 'brunnel'], 'tunnel'] }),
      layer('stream', 'line', 'waterway', { 'line-color': c.stream, 'line-width': by(8, 0.5, 13, 1.4, 20, 10) }, { layout: line, filter: ['!=', ['get', 'brunnel'], 'tunnel'] }),
      fill('house', 'building', c.house, { minzoom: 13.5 }),
      layer('path', 'line', 'transportation', { 'line-color': c.path, 'line-width': by(12, 0.7, 15, 1.4, 20, 5), 'line-dasharray': [2, 1.6] }, { filter: is('path', 'track'), minzoom: 12 }),
      small[0], middle[0], large[0], small[1], middle[1], large[1],
      layer('rail', 'line', 'transportation', { 'line-color': c.rail, 'line-width': by(9, 0.5, 14, 1.2, 20, 5) }, { filter: is('rail', 'transit'), minzoom: 9 }),
      layer('border', 'line', 'boundary', { 'line-color': c.border, 'line-width': by(4, 0.7, 10, 1.8), 'line-dasharray': [3, 2] }, { filter: ['all', ['<=', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]] }),
      words('street-name', 'transportation_name', { size: by(13, 11, 18, 15), color: c.soft, minzoom: 13, layout: { 'symbol-placement': 'line' } }),
      words('stream-name', 'waterway', { size: 12, color: c.sea, how: 'italic', minzoom: 12, layout: { 'symbol-placement': 'line' } }),
      words('water-name', 'water_name', { size: 13, color: c.sea, how: 'italic' }),
      words('park-name', 'park', { size: 12, color: c.soft, how: 'italic', minzoom: 12, filter: ['has', 'rank'] }),
      words('peak', 'mountain_peak', { size: 12, color: c.soft, minzoom: 10, layout: { 'text-field': ['concat', '▲ ', name, ['case', ['has', 'ele'], ['concat', '\n', ['to-string', ['round', ['get', 'ele']]], ' m'], '']] } }),
      words('hamlet', 'place', { size: by(12, 12, 16, 16), color: c.soft, how: 'italic', minzoom: 11, filter: is('suburb', 'quarter', 'neighbourhood', 'hamlet', 'isolated_dwelling') }),
      words('village', 'place', { size: by(10, 12, 15, 18), minzoom: 9, filter: is('village') }),
      words('town', 'place', { size: by(7, 12, 14, 20), minzoom: 7, filter: is('town') }),
      words('region', 'place', { size: 13, color: c.soft, how: 'italic', minzoom: 5, maxzoom: 9, filter: is('state', 'province') }),
      words('city', 'place', { size: by(5, 13, 13, 26), how: 'semibold', maxzoom: 15, filter: is('city'), layout: { 'symbol-sort-key': ['get', 'rank'] } }),
      words('country', 'place', { size: by(5, 15, 8, 22), how: 'semibold', maxzoom: 8, filter: is('country') })
    ]
  }
}
