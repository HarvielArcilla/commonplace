// Streets, water, woods and names under a map (map-plate.js), once someone
// has said yes to them: MapLibre draws them in a canvas behind the plate's,
// and only follows it. What they're made of comes through the background
// process (src/map-tiles.js), which asks for as little as it can.

import { $t } from '@commonplace/words'
import { el } from './ui.js'
import { cp } from './state.js'
import { latOf, lonOf } from './map-math.js'
import { SHOWN_FROM, inSight, planFor, zoomOf } from './map-plan.js'
import { mapStyle } from './map-style.js'

const REST_MS = 250 // still for so long before anything new is asked for
const arrived = new Set() // 'z/x/y' of what the window has had

let library = null
function maplibre () {
  library ||= import('maplibre-gl').then((m) => {
    m.setWorkerUrl(new URL('dist/map-worker.cjs', document.baseURI).href)
    m.setWorkerCount(1)
    m.addProtocol('cptile', async ({ url }, { signal }) => {
      const t = url.slice('cptile://'.length).split('/').map(Number)
      let data = await cp.mapTile(t, false)
      if (!data) {
        // (Passed on the way in or out: the map takes it back before then.)
        await new Promise((resolve) => setTimeout(resolve, REST_MS))
        if (signal.aborted) throw new DOMException('', 'AbortError')
        data = await cp.mapTile(t, true)
      }
      if (!data) throw new Error('no tile')
      arrived.add(t.join('/'))
      return { data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) }
    })
    return m
  })
  return library
}

const CREDIT = [['OpenFreeMap', 'https://openfreemap.org'], ['© OpenMapTiles', 'https://www.openmaptiles.org/'], ['© OpenStreetMap', 'https://www.openstreetmap.org/copyright']]

// Puts them under a plate. lines(): what's on it, in map measure, to keep the
// streets there for next time. Returns { shown(), follow(), theme(), stop() }.
export function streetsUnder (plate, lines) {
  const under = el('div', { class: 'map-under', 'aria-hidden': 'true' })
  const credit = el('p', { class: 'map-credit', hidden: true }, ...CREDIT.flatMap(([name, href], i) => [i ? ' ' : null, el('a', { href, target: '_blank', rel: 'noreferrer' }, name)]).filter(Boolean))
  const { dark } = plate
  let map = null
  let ready = false
  let drawn = false // whether they were there when the plate was last drawn
  let stopped = false
  let ask = null

  const near = () => plate.view && plate.flat() && zoomOf(plate.view.k) >= SHOWN_FROM
  // (There once any of what's in sight is, or what's less detailed over it.)
  const here = () => inSight(plate.view, plate.W, plate.H).some(([z, x, y]) => { for (; z >= 0; z--, x >>= 1, y >>= 1) if (arrived.has(`${z}/${x}/${y}`)) return true; return false })
  const shown = () => Boolean(ready && near() && here())

  const start = async () => {
    const { Map } = await maplibre()
    if (stopped) return
    plate.stage.prepend(under)
    plate.stage.append(credit)
    // (What the file needs is on its way before the map asks for it.)
    const wanted = planFor(lines(), plate.view, plate.W, plate.H)
    if (wanted.length) cp.keepMap(wanted).catch(() => {})
    map = new Map({ container: under, style: mapStyle(dark()), interactive: false, attributionControl: false, fadeDuration: 0, maxZoom: 22, renderWorldCopies: true, maxTileCacheSize: 60, pixelRatio: Math.min(2, devicePixelRatio), ...at() })
    map.on('error', () => {}) // (No line: what's here is shown.)
    // (Drawn at least once: until then the plate has the coastlines. Tiles
    // come in when they do, with no one moving the map: whenever that changes
    // whether there's anything to show, the plate is drawn again.)
    const look = () => { if (map.areTilesLoaded()) ready = true; if (shown() !== drawn) plate.draw() }
    map.on('idle', look)
    map.on('sourcedata', look)
    plate.draw()
  }
  const at = () => ({ center: [lonOf(plate.view.x), latOf(plate.view.y)], zoom: zoomOf(plate.view.k) })

  return {
    shown,
    wanted: near,
    idle: () => Boolean(ready && map.loaded() && map.areTilesLoaded()),
    canvas: () => map.getCanvas(),
    // Whose map it is, on a picture of it.
    sign (g, W, H, k) {
      const says = CREDIT.map(([name]) => name).join(' ')
      g.font = `${10 * k}px ${getComputedStyle(plate.canvas).getPropertyValue('--ui')}`
      const wide = g.measureText(says).width + 10 * k
      g.fillStyle = dark() ? 'rgba(29,28,26,.8)' : 'rgba(255,255,255,.8)'
      g.fillRect(W - wide, H - 16 * k, wide, 16 * k)
      g.fillStyle = dark() ? '#b8b2a6' : '#5f5a50'
      g.fillText(says, W - wide + 5 * k, H - 5 * k)
    },
    // As the plate is drawn: the same place, in the same moment.
    follow () {
      drawn = shown()
      if (!plate.view || !plate.W) return
      if (!near()) { under.hidden = credit.hidden = true; return }
      if (!map) { ask ||= start().catch((err) => console.error(err)); return }
      under.hidden = credit.hidden = false
      const box = map.getContainer()
      if (box.clientWidth !== map.transform?.width || box.clientHeight !== map.transform?.height) map.resize()
      map.jumpTo(at())
      map.redraw()
    },
    theme () { map?.setStyle(mapStyle(dark())) },
    stop () { stopped = true; map?.remove(); under.remove(); credit.remove() }
  }
}

// Whether to show them at all: asked once, on the first map, and in Settings
// from then on. Calls on() when the answer is yes.
// (quiet: not asked, if it hasn't been.)
export async function askForStreets (plate, on, { quiet = false } = {}) {
  const { onlineMaps } = await cp.getSettings()
  if (onlineMaps) { on(); return }
  if (onlineMaps === false || quiet) return
  const answer = async (yes) => { card.remove(); await cp.setSettings({ onlineMaps: yes }); if (yes) on() }
  const card = el('div', { class: 'map-ask', role: 'group', 'aria-label': $t('Streets on maps') },
    el('p', {}, el('strong', {}, $t('Show streets, paths and place names?')), ' ', $t('They come from OpenFreeMap, a free service, which receives your IP address and the area you view. This file’s area is saved for offline use.')),
    el('div', { class: 'map-ask-buttons' },
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => answer(false) }, $t('No thanks')),
      el('button', { type: 'button', class: 'btn btn-primary', onclick: () => answer(true) }, $t('Show streets'))))
  plate.stage.append(card)
}

