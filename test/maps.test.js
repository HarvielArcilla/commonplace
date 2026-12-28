// commonMaps (packages/maps): places, routes and areas merge, go to GeoJSON
// on disk and back, and to other apps' formats and back.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { readPlaces } from '@commonplace/formats/geo'
import { areaOf, lengthOf } from '@commonplace/formats/geo-measure'
import { addItem, addLayer, ITEMS, LAYERS, putInPlaces, readItems, readLayers, removeItems, removeLayer, setItem, setLayer, thumbnail } from '@commonplace/maps/model'
import { readText, writeText } from '@commonplace/maps/text'
import { geojson, gpx, kml } from '@commonplace/maps/write'

const RING = [[8.5, 47.3], [8.6, 47.3], [8.6, 47.4], [8.5, 47.4]]
function full () {
  const ydoc = new Y.Doc()
  const layer = addLayer(ydoc, 'Day 1')
  const place = addItem(ydoc, { type: 'place', points: [[8.54, 47.378]], name: 'Station & café', note: 'Meet at <9>', color: '#b3372f', layer })
  const route = addItem(ydoc, { type: 'route', points: [[8.54, 47.378, 408], [8.55, 47.38, 450], [8.56, 47.39, 600]], name: 'Walk' })
  const area = addItem(ydoc, { type: 'area', points: RING, holes: [[[8.53, 47.33], [8.55, 47.33], [8.55, 47.35]]], name: 'Woods' })
  return { ydoc, layer, place, route, area }
}
const both = (a, b) => { Y.applyUpdate(a, Y.encodeStateAsUpdate(b)); Y.applyUpdate(b, Y.encodeStateAsUpdate(a)) }

test('Two people change different things about one route: both stay', () => {
  const { ydoc, route, place } = full()
  const other = new Y.Doc()
  Y.applyUpdate(other, Y.encodeStateAsUpdate(ydoc))
  setItem(ydoc, route, { name: 'Long walk' })
  setItem(other, route, { points: [[1, 1], [2, 2]] })
  removeItems(ydoc, [place])
  setItem(other, place, { name: 'Moved' })
  both(ydoc, other)
  assert.deepEqual(readItems(ydoc), readItems(other))
  const r = readItems(ydoc).find((i) => i.id === route)
  assert.equal(r.name, 'Long walk')
  assert.deepEqual(r.points, [[1, 1], [2, 2]])
  assert.ok(!readItems(ydoc).some((i) => i.id === place), 'and what was taken out stays out')
})

test('The Drive is told a few points of a map, however long it is', () => {
  const { ydoc, layer } = full()
  addItem(ydoc, { type: 'route', name: 'Far', points: Array.from({ length: 5000 }, (_, i) => [i / 100, 1]) })
  const { items } = thumbnail(ydoc)
  assert.deepEqual(items.map((i) => i.name), ['Station & café', 'Walk', 'Woods', 'Far'])
  assert.ok(items[3].points.length <= 80)
  assert.deepEqual([items[3].points[0], items[3].points.at(-1)], [[0, 1], [49.99, 1]])
  setLayer(ydoc, layer, { hidden: true })
  assert.equal(thumbnail(ydoc).items.length, 3)
  assert.equal(thumbnail(new Y.Doc()), null)
})

test('On disk and back: only what changed is written', () => {
  const { ydoc, layer, place, route, area } = full()
  const text = readText(ydoc)
  const before = Y.encodeStateVector(ydoc)
  writeText(ydoc, text)
  assert.equal(readText(ydoc), text)
  assert.equal(Y.encodeStateAsUpdate(ydoc, before).length, Y.encodeStateAsUpdate(ydoc, Y.encodeStateVector(ydoc)).length, 'nothing is written for no change')
  // As a script or an AI would: one renamed, one gone, one new.
  const data = JSON.parse(text)
  data.features.find((f) => f.id === place).properties.name = 'Main station'
  data.features = data.features.filter((f) => f.id !== route)
  data.features.push({ type: 'Feature', properties: { name: 'Lake', layer: 'Day 2' }, geometry: { type: 'Point', coordinates: [8.55, 47.35] } })
  writeText(ydoc, JSON.stringify(data))
  const items = readItems(ydoc)
  assert.deepEqual(items.map((i) => i.name), ['Main station', 'Woods', 'Lake'])
  assert.equal(items[0].id, place)
  assert.equal(items[0].layer, layer)
  assert.equal(items[1].id, area)
  assert.equal(items[1].holes.length, 1)
  assert.deepEqual(readLayers(ydoc).map((l) => l.name), ['Day 1', 'Day 2'])
  const now = readText(ydoc)
  writeText(ydoc, now.slice(0, 80))
  assert.equal(readText(ydoc), now, 'half a file changes nothing')
})

test('To GPX, KML and GeoJSON and back', async () => {
  const { ydoc } = full()
  const back = async (text, ext) => { const d = new Y.Doc(); putInPlaces(d, (await readPlaces(Buffer.from(text), ext)).shapes); return readItems(d) }
  const g = await back(gpx(ydoc, 'Trip'), 'gpx')
  assert.deepEqual(g.map((i) => [i.type, i.name]).sort(), [['place', 'Station & café'], ['route', 'Walk'], ['route', 'Woods']])
  assert.equal(g.find((i) => i.type === 'place').note, 'Meet at <9>')
  assert.equal(g.find((i) => i.name === 'Walk').points[2][2], 600)
  const k = await back(kml(ydoc, 'Trip'), 'kml')
  assert.equal(k.find((i) => i.type === 'place').color, '#b3372f')
  assert.equal(k.find((i) => i.type === 'area').holes.length, 1)
  const j = await back(geojson(ydoc), 'geojson')
  assert.equal(j.find((i) => i.type === 'place').color, '#b3372f')
  assert.deepEqual(j.map((i) => i.name).sort(), ['Station & café', 'Walk', 'Woods'])
})

test('A layer goes with what is in it, or without', () => {
  const a = full()
  removeLayer(a.ydoc, a.layer)
  assert.equal(readItems(a.ydoc).length, 2)
  const b = full()
  removeLayer(b.ydoc, b.layer, { keep: true })
  assert.equal(readItems(b.ydoc).length, 3)
  setLayer(b.ydoc, b.layer, { name: 'Ghost' })
  assert.equal(readLayers(b.ydoc).length, 0, 'one taken out is not brought back by a change to it')
})

test('What someone else’s copy says is looked over before it is drawn', () => {
  const ydoc = new Y.Doc()
  const map = ydoc.getMap(ITEMS)
  for (const [k, v] of Object.entries({ type: 'route', points: [[1, 1], ['x', 2], null, [3, 3]], name: { a: 1 }, color: 'url(evil)', order: 'z', holes: 5 })) map.set(`a.${k}`, v)
  map.set('b.type', '__proto__'); map.set('b.points', [[0, 0]])
  map.set('c.type', 'place'); map.set('c.points', [[0, 900]])
  ydoc.getMap(LAYERS).set('l.name', 7)
  const [only, ...rest] = readItems(ydoc)
  assert.equal(rest.length, 0)
  assert.deepEqual([only.points, only.name, only.color, only.holes], [[[1, 1], [3, 3]], '', '#2c6e55', []])
  assert.equal(readLayers(ydoc)[0].name, '')
})

test('Lengths and areas', () => {
  assert.ok(Math.abs(lengthOf([[0, 0], [1, 0]]) - 111195) < 10)
  // (A tenth of a degree each way at 47° N: about 7.54 by 11.12 km.)
  assert.ok(Math.abs(areaOf(RING) / 1e6 - 83.8) < 0.5, String(areaOf(RING) / 1e6))
})

test('A long recording is thinned as it comes in, and looks the same', () => {
  const points = Array.from({ length: 20000 }, (_, i) => [8 + i * 1e-5, 47 + Math.sin(i / 900) * 0.002, 400 + i / 100])
  const ydoc = new Y.Doc()
  putInPlaces(ydoc, [{ kind: 'line', name: 'Ride', points }])
  const [ride] = readItems(ydoc)
  assert.ok(ride.points.length < 1500, `${ride.points.length} points`)
  assert.ok(Math.abs(lengthOf(ride.points) / lengthOf(points) - 1) < 0.001)
})
