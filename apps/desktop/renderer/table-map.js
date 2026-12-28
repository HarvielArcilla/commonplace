// A table as a map: a dot for each record with a place, in the color of a
// list if it has one. Close together, they're one dot with a number until
// you're nearer. Drawn on the same sheet as routes (map-plate.js).

import { $t, locale } from '@commonplace/words'
import { setCell } from '@commonplace/tables/model'
import { isPlaced, placeName } from '@commonplace/tables/places'
import { el, openMenu, toast } from './ui.js'
import { mapPlate, namer, X, Y, lonOf, latOf } from './map-plate.js'
import { loadCities, theCity } from './cities.js'
import { nameFor, me } from './table-cells.js'

const DOT = 6
const NEAR = 20 // pixels between dots before they're one

export function drawMap (v) {
  const r = v.reader()
  const f = r.field(v.table.id, v.view.place)
  if (f?.type !== 'place') return el('div', { class: 'rc-none' }, el('p', {}, $t('A map needs a place column.')), v.writable ? el('button', { type: 'button', class: 'btn', onclick: (e) => v.pickPlace(e.currentTarget) }, $t('Choose a column')) : null)
  const key = `${v.table.id} ${v.view.id} ${f.id}`
  if (v.map?.key !== key) { v.map?.plate.stop(); v.map = build(v, key) }
  v.map.show(f)
  return v.map.node
}

function build (v, key) {
  let field = null
  let dots = [] // { rec, name, color, xy }
  let seen = [] // as drawn: { at: [a, b], dots, reach }
  let over = null

  const bounds = () => {
    if (!dots.length) return [-130, -50, 160, 68]
    const lon = dots.map((d) => lonOf(d.xy[0]))
    const lat = dots.map((d) => latOf(d.xy[1]))
    return [Math.min(...lon), Math.min(...lat), Math.max(...lon), Math.max(...lat)]
  }
  // (Without streets, never so close that there's no coast to tell where it is by.)
  const plate = mapPlate({ label: $t('Map of records'), bounds, paint, lines: () => dots.map((d) => [d.xy]), closest: (streets) => (streets ? 2 ** 23 : 2 ** 15) })

  function paint (g, c, px) {
    seen = []
    for (const d of dots) {
      const [a, b] = px(d.xy)
      if (a < -20 || b < -20 || a > plate.W + 20 || b > plate.H + 20) continue
      const with_ = seen.find((s) => Math.hypot(s.at[0] - a, s.at[1] - b) < NEAR)
      if (with_) with_.dots.push(d); else seen.push({ at: [a, b], dots: [d] })
    }
    for (const s of seen) s.reach = s.dots.length > 1 ? 9 + Math.min(7, Math.log2(s.dots.length) * 2) : DOT
    const named = namer(g, c, seen.map((s) => [...s.at, s.reach]))
    for (const s of seen) {
      const [a, b] = s.at
      const many = s.dots.length > 1
      const open = s.dots.some((d) => d.rec.id === v.open)
      const color = new Set(s.dots.map((d) => d.color)).size === 1 && s.dots[0].color ? shade(s.dots[0].color) : c('--mark')
      if (open || s === over) { g.beginPath(); g.arc(a, b, s.reach + 4, 0, 7); g.strokeStyle = open ? c('--ink') : c('--ink-faint'); g.lineWidth = 1.5; g.stroke() }
      g.beginPath(); g.arc(a, b, s.reach, 0, 7); g.fillStyle = color; g.fill(); g.strokeStyle = c('--paper'); g.lineWidth = 1.5; g.stroke()
      if (many) {
        g.font = `600 12px ${c('--ui')}`
        g.fillStyle = c('--paper')
        g.textAlign = 'center'
        g.fillText(s.dots.length > 999 ? '999+' : String(s.dots.length), a, b + 4)
        g.textAlign = 'start'
        g.font = `15px ${c('--serif')}`
      } else named(s.dots[0].name, a + 12, b)
    }
  }

  const under = (e) => { const box = plate.canvas.getBoundingClientRect(); const [x, y] = [e.clientX - box.left, e.clientY - box.top]; return seen.filter((s) => Math.hypot(s.at[0] - x, s.at[1] - y) < s.reach + 5).at(-1) || null }
  const list = (some, anchor) => openMenu(anchor, some.slice(0, 200).map((d) => ({ label: d.name, onSelect: () => v.openRecord(v.table.id, d.rec.id) })), { label: $t('Records here') })
  plate.canvas.addEventListener('pointermove', (e) => {
    const now = under(e)
    if (now === over) return
    over = now
    plate.canvas.style.cursor = now ? 'pointer' : ''
    plate.canvas.title = now ? now.dots.length > 1 ? $t('{n, plural, one {# record} other {# records}}', { n: now.dots.length }) : `${now.dots[0].name}\n${placeName(now.dots[0].place)}` : ''
    plate.draw()
  })
  let pressed = null
  plate.canvas.addEventListener('pointerdown', (e) => { pressed = [e.clientX, e.clientY] })
  plate.canvas.addEventListener('click', (e) => {
    // (Not at the end of moving the map.)
    if (pressed && Math.hypot(e.clientX - pressed[0], e.clientY - pressed[1]) > 4) return
    const s = under(e)
    if (!s) { if (v.open) v.openRecord(null); return }
    if (s.dots.length === 1) { v.openRecord(v.table.id, s.dots[0].rec.id); return }
    const apart = Math.max(...s.dots.map((d) => Math.hypot(d.xy[0] - s.dots[0].xy[0], d.xy[1] - s.dots[0].xy[1])))
    if (apart * 2 ** 24 < NEAR) { list(s.dots, { getBoundingClientRect: () => new DOMRect(e.clientX, e.clientY, 0, 0), focus () {}, setAttribute () {}, isConnected: true }); return }
    Object.assign(plate.view, { x: s.dots.reduce((n, d) => n + d.xy[0], 0) / s.dots.length, y: s.dots.reduce((n, d) => n + d.xy[1], 0) / s.dots.length })
    plate.zoom(Math.min(64, Math.max(2, plate.W / 3 / (apart * plate.view.k))))
  })
  // Twice on an empty spot: a record there.
  plate.canvas.addEventListener('dblclick', (e) => {
    if (!v.writable || under(e)) return
    const box = plate.canvas.getBoundingClientRect()
    const { view, W, H } = plate
    const round = (n) => Math.round(n * 1e5) / 1e5
    v.addRecord({ [field.id]: { lat: round(latOf(view.y + (e.clientY - box.top - H / 2) / view.k)), lon: round(lonOf(view.x + (e.clientX - box.left - W / 2) / view.k)) } }, undefined, { open: true })
  })

  const says = el('span', {})
  const rest = el('span', {})
  const node = el('div', { class: 'map tb-map' }, plate.stage,
    el('footer', { class: 'view-caption' }, says, rest, el('span', { class: 'view-caption-gap' }), ...plate.buttons()))

  // Those with only a name, put on the map by it.
  const findAll = async (recs) => {
    await loadCities()
    let n = 0
    v.ydoc.transact(() => {
      for (const { rec, place } of recs) { const c = theCity(place.name); if (c) { setCell(v.ydoc, v.table.id, rec.id, field.id, { name: place.name, lat: c.lat, lon: c.lon }, me()); n++ } }
    }, 'local')
    toast(n ? $t('{isN, select, true {all places} other {{n} of {recsCount}}} found. Check the results, because some place names exist in more than one country.', { n, recsCount: !(n === recs.length) ? recs.length : '', isN: n === recs.length }) : $t('No matching towns or cities were found. Paste a map link or coordinates instead.'), n ? { label: $t('Undo'), run: () => v.undo.undo() } : undefined)
  }

  return {
    key,
    plate,
    node,
    show (f) {
      field = f
      const first = !dots.length
      const { rows } = v.look()
      const r = v.reader()
      const by = v.view.group && r.field(v.table.id, v.view.group)
      const off = []
      dots = []
      for (const rec of rows) {
        const place = r.value(v.table.id, rec, f)
        if (!isPlaced(place)) { off.push({ rec, place }); continue }
        const g = by && r.value(v.table.id, rec, by)
        dots.push({ rec, place, name: nameFor(v, v.table.id, rec), color: g?.color || g?.[0]?.color || null, xy: [X(place.lon), Y(place.lat)] })
      }
      says.textContent = dots.length ? $t('{n, plural, one {# record} other {# records}} on the map', { n: dots.length }) : $t('No places on the map yet')
      const named = off.filter((x) => x.place?.name)
      rest.replaceChildren(...(off.length ? [
        el('button', { type: 'button', class: 'link-button', onclick: (e) => list(off.map(({ rec }) => ({ rec, name: nameFor(v, v.table.id, rec) })), e.currentTarget) }, $t('{offCount} without a place', { offCount: off.length.toLocaleString(locale()) })),
        v.writable && named.length ? el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => findAll(named) }, named.length === 1 ? $t('Find “{name}”', { name: named[0].place.name.slice(0, 30) }) : $t('Find {namedCount} by name', { namedCount: named.length.toLocaleString(locale()) })) : ''
      ] : []))
      if (first && dots.length && plate.W) plate.home(); else plate.draw()
    }
  }
}

// The list's colors (styles.css .opt-*), for drawing with.
const shade = (color) => { shades[color] ||= (() => { const n = el('span', { class: `opt-dot opt-${color}`, hidden: true }); document.body.append(n); const o = getComputedStyle(n).getPropertyValue('--o').trim(); n.remove(); return `rgb(${o})` })(); return shades[color] }
const shades = {}
