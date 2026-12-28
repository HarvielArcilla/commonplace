// What can be taken out of a file, to show in another (@commonplace/core/
// embed): a spreadsheet's charts and cells, a slide, a drawing, a photo as
// it's been edited, a map, a page, a notebook's plots, a project's tasks, a
// table as one of its views shows it. Each kind
// of file says what it has, how that is now, and makes a copy of it.
//
//   { groups(): [{ name, parts: [{ part, what, thumb: node }] }],
//     state(part): plain values to tell a change by, or null if it's gone,
//     take(part): what to put in the other file: { form: 'chart' | 'table' |
//                 'picture', … } (sheets/embed.js; a picture is { src, w, h }),
//     nameOf(part), close() }

import { $t, locale } from '@commonplace/words'
import * as Y from 'yjs'
import { headed, stateOf, take as takeCells, takeable } from '@commonplace/sheets/embed'
import { chartSvg } from '@commonplace/sheets/chart-draw'
import { slideIds, slideMap, plainText, readSlide, theme, DECK, HEIGHT, WIDTH } from '@commonplace/slides/model'
import { allShapes } from '@commonplace/whiteboard/model'
import { boardSvg, FONT } from '@commonplace/whiteboard/render'
import { frameSvg } from '@commonplace/design/render'
import { FACE, facesIn, readyShapes } from '@commonplace/design/model'
import { facesReady, stackOf, withFaces } from './typefaces.js'
import { allCells } from '@commonplace/notebook/model'
import { outputsOf } from '@commonplace/notebook/outputs'
import { readEdits } from '@commonplace/photos/model'
import { keepCards } from '@commonplace/tasks/where'
import { allCards, readLists } from '@commonplace/tasks/model'
import { isFinished, isWork, issueKey, activeSprints } from '@commonplace/tasks/issues'
import { bySoonest } from '@commonplace/tasks/work'
import { matches, readViews, VIEWS } from '@commonplace/tasks/views'
import { dayOf } from '@commonplace/tasks/days'
import { reader, text as inWords } from '@commonplace/tables/values'
import { look } from '@commonplace/tables/views'
import { readViews as tableViews } from '@commonplace/tables/model'
import { boundsOf, readItems, readLayers } from '@commonplace/maps/model'
import { el } from './ui.js'
import { state, cp } from './state.js'
import { renderSlide, scaled } from './slide-render.js'
import { pictureOfMap } from './map-picture.js'
import { thingsOf, thingsFrom } from './map-paint.js'

const WIDE = 1600 // pixels across a picture, at most
const HEAVY = 900e3 // letters; a drawing over this is kept as a photo would be
const THUMB = 190

const PICTURES = new Set(['image', 'raw'])
const PLAIN = /^(png|jpe?g|gif|webp|bmp|avif)$/ // (the others are read by the background process)
const kindOf = (f) => (f.kind !== 'file' ? f.kind : f.thumb?.ext === 'pdf' ? 'pdf' : PICTURES.has(f.thumb?.kind) ? 'photo' : f.thumb?.kind === 'map' ? 'places' : null)
export const canTakeFrom = (f) => !f.trashedAt && !f.waitingForPeer && f.supported !== false && f.mayTake !== false && Object.hasOwn(SOURCES, kindOf(f) || '')

// contents: when they're at hand already.
export async function openSource (f, contents = null) {
  const ydoc = new Y.Doc()
  Y.applyUpdate(ydoc, contents || await cp.docState(f.docId))
  return SOURCES[kindOf(f)](ydoc, f)
}

// ---- pictures ------------------------------------------------------------------------------

export async function imageOf (src) {
  const img = new Image()
  img.src = src
  await img.decode()
  return img
}

const svgSrc = (svg) => `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`

function canvasOf (img, w, h) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
  return c
}

// { form, src, w, h }: kept sharp where that's small enough, else as a photo.
function picture (canvas, w, h, { photo = false } = {}) {
  let src = photo ? null : canvas.toDataURL('image/png')
  if (!src || src.length > HEAVY) {
    const c = canvasOf(canvas, canvas.width, canvas.height)
    const g = c.getContext('2d')
    g.globalCompositeOperation = 'destination-over'
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, c.width, c.height)
    src = c.toDataURL('image/jpeg', 0.9)
  }
  return { form: 'picture', src, w: Math.round(w), h: Math.round(h) }
}

async function pictureOfSvg (svg) {
  const [w, h] = ['width', 'height'].map((k) => Number(new RegExp(`${k}="([\\d.]+)"`).exec(svg)[1]))
  const k = Math.min(3, WIDE / Math.max(w, h * 0.6))
  return picture(canvasOf(await imageOf(svgSrc(svg)), w * k, h * k), w, h)
}

// A chart as a picture, for a file that has no charts of its own. Drawn as
// it is in its sheet, on white.
export const chartPicture = async (it) => {
  const svg = chartSvg({ labels: it.labels, series: it.series }, { type: it.type, stack: it.stack, title: it.title, width: it.w, height: it.h, dark: false })
  return { ...await pictureOfSvg(svg), alt: `${it.title || $t('Chart')}: ${it.series.map((s) => s.name).join(', ')}` }
}

const thumbOf = (src) => el('img', { src, alt: '', draggable: 'false' })
const later = (make) => { const box = el('span', { class: 'embed-wait' }); make().then((n) => box.replaceWith(n)).catch(() => {}); return box }

export function tableThumb (rows, most = 7) {
  const head = headed(rows)
  return el('table', { class: 'embed-table' }, ...rows.slice(0, most).map((r, i) => el('tr', {}, ...r.slice(0, 6).map((x) => el(head && i === 0 ? 'th' : 'td', { style: `${x.al ? `text-align:${x.al};` : ''}${x.b ? 'font-weight:600;' : ''}` }, x.text)))))
}

// ---- each kind of file -----------------------------------------------------------------------

const drawing = (svgOf, partsOf, { shapesOf = allShapes, faceOf = () => FONT, faces = () => [] } = {}) => async (ydoc) => {
  const ctx = document.createElement('canvas').getContext('2d')
  const measure = (text, size, font, weight) => { ctx.font = `${weight || ''} ${size}px ${faceOf(font)}`; return ctx.measureText(text).width }
  const names = faces(shapesOf(ydoc, measure))
  await facesReady(names)
  measure.version = 1 // (measured again, now they're here)
  const shapes = shapesOf(ydoc, measure)
  const parts = partsOf(shapes)
  const svg = (part) => svgOf(shapes, part, measure)
  const sent = (part) => withFaces(svg(part), names) // (a picture can't load a typeface: it goes in with it)
  return {
    groups: () => (parts.length ? [{ name: null, parts: parts.map((p) => ({ ...p, thumb: later(async () => thumbOf(svgSrc(await sent(p.part)))) })) }] : []),
    nameOf: (part) => parts.find((p) => p.part.id === part.id)?.what,
    state: (part) => (parts.some((p) => p.part.id === part.id) ? svg(part) : null),
    take: async (part) => ({ ...await pictureOfSvg(await sent(part)), alt: parts.find((p) => p.part.id === part.id).what }),
    cover: async () => { const p = parts.find((p) => !p.bare); return p ? svgSrc(await sent(p.part)) : null }, // (covers.js)
    close: () => ydoc.destroy()
  }
}

function maps (ydoc, f, all, at, given, state) {
  const [w, h] = [880, 560]
  return {
    groups: () => (all.length ? [{ name: null, parts: all.map((p) => ({ ...p, thumb: later(async () => thumbOf((await pictureOfMap(await given(p.part), { w: 440, h: 280, plain: true })).toDataURL())) })) }] : []),
    nameOf: (part) => at(part)?.what,
    state,
    take: async (part) => ({ ...picture(await pictureOfMap(await given(part), { w, h, wide: WIDE }), w, h), alt: at(part).part.layer ? `${f.title}: ${at(part).what}` : (f.title || $t('Map')).replace(/\.\w+$/, '') }),
    close: () => ydoc.destroy()
  }
}

const SOURCES = {
  sheet (ydoc) {
    const { charts, tables, sheets } = takeable(ydoc)
    const chartThumb = (it) => el('span', { class: 'embed-chart', html: chartSvg({ labels: it.labels, series: it.series }, { type: it.type, stack: it.stack, title: it.title, width: it.w, height: it.h, dark: false }) })
    return {
      ydoc,
      sheets: sheets.filter((s) => s.range),
      groups: () => [
        { name: $t('Charts'), parts: charts.map((c) => ({ ...c, thumb: chartThumb(takeCells(ydoc, c.part)) })) },
        { name: $t('Tables'), cells: true, parts: tables.map((t) => ({ ...t, thumb: tableThumb(takeCells(ydoc, t.part).rows) })) }
      ].filter((g) => g.parts.length),
      nameOf: (part) => [...charts, ...tables].find((p) => JSON.stringify(p.part) === JSON.stringify(part))?.what,
      state: (part) => stateOf(ydoc, part),
      take: async (part) => takeCells(ydoc, part),
      close: () => ydoc.destroy()
    }
  },

  slides (ydoc, f) {
    const ids = slideIds(ydoc)
    const nameOf = ({ id }) => {
      const title = readSlide(ydoc, id)?.elements.find((e) => e.role === 'title' && e.text)
      const words = title && plainText(title.text).trim()
      return $t('Slide {indexOf}{hasWords, select, true {: {words}} other {}}', { indexOf: ids.indexOf(id) + 1, words: words ? words.slice(0, 80) : '', hasWords: Boolean(words) })
    }
    return {
      groups: () => [{ name: null, parts: ids.map((id) => ({ part: { type: 'slide', id }, what: nameOf({ id }), thumb: scaled(renderSlide(ydoc, id), THUMB / WIDTH) })) }],
      nameOf,
      cover: () => (ids.length ? scaled(renderSlide(ydoc, ids[0]), 168 / WIDTH) : null),
      state: ({ id }) => (ids.includes(id) ? [slideMap(ydoc, id).toJSON(), theme(ydoc), ydoc.getMap(DECK).get('backdrops')?.[slideMap(ydoc, id).get('backdrop')] || null] : null),
      // Printed, as an exported deck is, so it's the same to the letter.
      async take ({ id }) {
        const [{ pageWith }, { pageCanvas }] = await Promise.all([import('./printable.js'), import('./pdf-view.js')])
        const page = await pageWith(el('div', { class: 'slides-print' }, el('div', { class: 'print-slide' }, scaled(renderSlide(ydoc, id), 1280 / WIDTH))), 'printing-slides')
        const src = URL.createObjectURL(new Blob([await cp.pagePdf(f.docId, { page })], { type: 'application/pdf' }))
        try { return { ...picture(await pageCanvas(src, 1, WIDE), WIDTH, HEIGHT), alt: nameOf({ id }) } } finally { URL.revokeObjectURL(src) }
      },
      close: () => ydoc.destroy()
    }
  },

  whiteboard: drawing((shapes, _part, measure) => boardSvg(shapes, { measure }), (shapes) => (shapes.length ? [{ part: { type: 'all' }, what: $t('Entire board') }] : [])),
  design: drawing((shapes, part, measure) => frameSvg(shapes, part.id, { measure }), (shapes) => shapes.filter((s) => s.type === 'frame').sort((a, b) => a.y - b.y || a.x - b.x).map((s, i) => ({ part: { type: 'frame', id: s.id }, what: s.name || s.text || $t('Frame {i}', { i: i + 1 }), bare: !shapes.some((x) => x.parent === s.id) })), { shapesOf: (ydoc, measure) => readyShapes(ydoc, undefined, measure), faceOf: (font) => stackOf(font || FACE), faces: facesIn }),

  paint (ydoc) {
    const whole = { part: { type: 'all' }, what: $t('Entire painting') }
    const draw = async () => {
      const { Painting } = await import('@commonplace/paint/draw')
      let changed = () => {}
      const p = new Painting(ydoc, { load: (src) => imageOf(src), changed: () => changed() })
      p.update()
      while (p.waiting) { await new Promise((resolve) => { changed = resolve; setTimeout(resolve, 3000) }); p.update() }
      const c = new OffscreenCanvas(p.page.w, p.page.h)
      p.compose(c.getContext('2d'))
      return c
    }
    return {
      groups: () => [{ name: null, parts: [{ ...whole, thumb: later(async () => { const c = await draw(); return thumbOf(canvasOf(c, THUMB, THUMB * c.height / c.width).toDataURL()) }) }] }],
      nameOf: () => whole.what,
      state: () => [ydoc.getMap('paint').toJSON().size, ydoc.getMap('paint.layers').toJSON()],
      async take () { const c = await draw(); const k = Math.min(1, WIDE / Math.max(c.width, c.height)); return picture(canvasOf(c, c.width * k, c.height * k), c.width * k, c.height * k) },
      close: () => ydoc.destroy()
    }
  },

  photo (ydoc, f) {
    const whole = { part: { type: 'all' }, what: $t('Image') }
    const draw = async () => {
      const src = (PLAIN.test(f.thumb?.ext) ? await cp.previewFile(f.docId) : await cp.viewPicture({ docId: f.docId }))?.src
      if (!src) throw new Error($t('{title} isn’t on this computer yet. Open it first.', { title: f.title }))
      const edits = readEdits(ydoc)
      const { rendered } = await import('./photo-view.js')
      const url = URL.createObjectURL(await rendered(await (await fetch(src)).blob(), edits, 'image/png'))
      try { return await imageOf(url) } finally { URL.revokeObjectURL(url) }
    }
    return {
      groups: () => [{ name: null, parts: [{ ...whole, thumb: f.thumb?.image ? thumbOf(f.thumb.image) : later(async () => { const i = await draw(); return thumbOf(canvasOf(i, THUMB, THUMB * i.naturalHeight / i.naturalWidth).toDataURL()) }) }] }],
      nameOf: () => whole.what,
      state: () => [f.upload?.at || null, f.thumb?.size || null, readEdits(ydoc)],
      async take () {
        const i = await draw()
        const k = Math.min(1, WIDE / Math.max(i.naturalWidth, i.naturalHeight))
        return { ...picture(canvasOf(i, i.naturalWidth * k, i.naturalHeight * k), i.naturalWidth * k, i.naturalHeight * k, { photo: !/png|gif|svg|webp/.test(f.thumb?.ext || '') }), alt: (f.title || '').replace(/\.\w+$/, '') }
      },
      close: () => ydoc.destroy()
    }
  },

  pdf (ydoc, f) {
    let src = null
    const file = async () => { src ||= (await cp.previewFile(f.docId))?.src; if (!src) throw new Error($t('{title} isn’t on this computer yet. Open it first.', { title: f.title })); return src }
    return {
      async groups () {
        const { pageCanvas, pageCount } = await import('./pdf-view.js')
        const count = await pageCount(await file())
        let turn = Promise.resolve() // (one at a time)
        return [{ name: count > 60 ? $t('First 60 pages') : null, parts: Array.from({ length: Math.min(60, count) }, (_, i) => ({ part: { type: 'page', n: i + 1 }, what: $t('Page {i}', { i: i + 1 }), thumb: later(() => (turn = turn.catch(() => {}).then(async () => { const n = thumbOf((await pageCanvas(src, i + 1, THUMB * 2)).toDataURL('image/jpeg', 0.8)); n.className = 'embed-page'; return n }))) })) }]
      },
      nameOf: ({ n }) => $t('Page {n}', { n }),
      state: ({ n }) => [f.upload?.at || null, f.thumb?.size || null, n],
      async take ({ n }) { const { pageCanvas } = await import('./pdf-view.js'); const c = await pageCanvas(await file(), n, WIDE); return { ...picture(c, c.width / 2, c.height / 2), alt: $t('{title}, page {n}', { title: f.title, n }) } },
      close: () => ydoc.destroy()
    }
  },

  // A map, or one of its layers, with the streets if they're shown here.
  map (ydoc, f) {
    const layers = readLayers(ydoc)
    const items = readItems(ydoc)
    const inPart = (part) => (part.layer ? items.filter((i) => i.layer === part.layer) : items.filter((i) => !layers.find((l) => l.id === i.layer)?.hidden))
    const all = [{ part: { type: 'all' }, what: $t('Entire map') }, ...(layers.length > 1 ? layers.map((l) => ({ part: { type: 'layer', layer: l.id }, what: l.name })) : [])].filter((p) => inPart(p.part).length)
    const at = (part) => all.find((p) => p.part.layer === part.layer)
    return maps(ydoc, f, all, at, (part) => { const some = inPart(part); return { things: thingsFrom(some), bounds: boundsOf(some) } }, (part) => (at(part) ? inPart(part).map(({ id, order, layer, note, ...i }) => i) : null))
  },

  // A GPX, KML or GeoJSON file.
  places (ydoc, f) {
    const all = [{ part: { type: 'all' }, what: $t('Entire map') }]
    let read = null
    return maps(ydoc, f, all, () => all[0], async () => { const { shapes, bounds } = await (read ||= cp.viewMap({ docId: f.docId })); return { things: thingsOf(shapes), bounds } }, () => [f.upload?.at || null, f.thumb?.size || null])
  },

  notebook (ydoc) {
    const plots = allCells(ydoc).flatMap((c) => outputsOf(c.outputs).filter((x) => x.kind === 'image').map((x, n) => ({ part: { type: 'plot', id: c.id, n }, src: x.src, width: x.width, line: c.text.trim().split('\n').at(-1).slice(0, 60) }))).map((p, i) => ({ ...p, what: $t('Plot {i}', { i: i + 1 }) }))
    const at = (part) => plots.find((p) => p.part.id === part.id && p.part.n === part.n)
    return {
      groups: () => (plots.length ? [{ name: null, parts: plots.map((p) => ({ part: p.part, what: p.what, thumb: thumbOf(p.src) })) }] : []),
      nameOf: (part) => at(part)?.what,
      state: (part) => at(part)?.src || null,
      async take (part) {
        const p = at(part)
        const img = await imageOf(p.src)
        const [w, h] = [img.naturalWidth, img.naturalHeight]
        const k = /svg/.test(p.src.slice(0, 30)) ? 2 : 1
        const shown = p.width || w
        return { ...(k === 1 && p.src.length < HEAVY ? { form: 'picture', src: p.src } : picture(canvasOf(img, w * k, h * k), w, h)), w: shown, h: Math.round(shown * h / w), alt: p.what }
      },
      close: () => ydoc.destroy()
    }
  },

  // Records as a view of them shows: which ones, in what order, which columns.
  table (ydoc) {
    const r = reader(ydoc)
    const all = r.tables.flatMap((t) => tableViews(ydoc, t.id).map((view) => ({ part: { type: 'records', table: t.id, view: view.id }, what: r.tables.length > 1 ? `${t.name}: ${view.name}` : view.name, view })))
    const at = (part) => all.find((p) => p.part.table === part.table && p.part.view === part.view)
    const it = (part, plain = false) => {
      const found = at(part)
      if (!found) return null
      const { fields, rows } = look(r, part.table, found.view)
      const cols = fields.filter((f, i) => i === 0 || rows.some((rec) => inWords(f, r.value(part.table, rec, f)))).slice(0, 12) // (not a column no one filled in)
      const right = (f) => ['number', 'rating'].includes(f.type) || (f.type === 'rollup' && f.how !== 'list')
      const cell = (f, words, more = {}) => ({ text: words, ...(right(f) ? { al: 'right' } : {}), ...more })
      return {
        form: 'table',
        widths: cols.map((f, i) => found.view.widths?.[f.id] || (i === 0 ? 220 : right(f) ? 90 : f.type === 'note' ? 260 : 140)),
        rows: [cols.map((f) => cell(f, f.name, { b: true })), ...rows.slice(0, 199).map((rec) => cols.map((f) => cell(f, inWords(f, r.value(part.table, rec, f), { plain }))))],
        more: rows.length > 199
      }
    }
    return {
      groups: () => [{ name: null, parts: all.map(({ part, what }) => ({ part, what, thumb: tableThumb(it(part).rows) })) }],
      nameOf: (part) => at(part)?.what,
      state: (part) => it(part, true),
      take: async (part) => it(part),
      close: () => ydoc.destroy()
    }
  },

  // Tasks as a table: what's left to do, or what a saved view shows.
  async project (ydoc, f) {
    const cards = new Y.Doc()
    Y.applyUpdate(cards, await cp.work('cards', f.docId))
    keepCards(ydoc, cards)
    const views = readViews(ydoc.getMap(VIEWS))
    const lists = readLists(ydoc)
    const names = new Map((f.members || []).map((m) => [m.userId, m.name]))
    const running = new Set(activeSprints(ydoc).map((s) => s.id))
    const done = (c) => isFinished(ydoc, c)
    const all = [{ part: { type: 'tasks' }, what: $t('Open tasks') }, ...views.map((v) => ({ part: { type: 'tasks', view: v.id }, what: v.name }))]
    const day = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(locale(), { month: 'short', day: 'numeric', ...(iso.slice(0, 4) === dayOf().slice(0, 4) ? {} : { year: 'numeric' }) })
    const it = (part, plain = false) => {
      const view = part.view && views.find((v) => v.id === part.view)
      if (part.view && !view) return null
      const list = allCards(ydoc).filter((c) => isWork(c) && (view ? matches(c, { ...view.only, person: view.only.person === 'me' ? state.me.userId : view.only.person }, { today: dayOf(), key: (x) => issueKey(ydoc, x), finished: done, running: (x) => running.has(x.sprint) }) && !(view.hideDone && done(c)) : !done(c))).sort(bySoonest)
      const head = [$t('Task'), $t('Assignee'), $t('Due'), $t('Progress')].map((text) => ({ text, b: true }))
      const rows = list.slice(0, 199).map((c) => [{ text: `${issueKey(ydoc, c) ? `${issueKey(ydoc, c)} ` : ''}${c.title || $t('Untitled task')}` }, { text: names.get(c.assignee) || '' }, { text: c.due ? (plain ? c.due : day(c.due)) : '' }, { text: done(c) ? $t('Done') : lists.find((l) => l.id === c.list)?.name || lists[0]?.name || '' }])
      const kept = [0, 1, 2, 3].filter((n) => n === 0 || rows.some((r) => r[n].text)) // (not a column no one filled in)
      return { form: 'table', widths: kept.map((n) => [330, 110, 100, 120][n]), rows: [head, ...rows].map((r) => kept.map((n) => r[n])), more: list.length > 199 }
    }
    return {
      groups: () => [{ name: null, parts: all.map((p) => ({ ...p, thumb: tableThumb(it(p.part).rows) })) }],
      nameOf: (part) => all.find((p) => p.part.view === part.view)?.what,
      state: (part) => it(part, true),
      take: async (part) => it(part),
      close: () => { ydoc.destroy(); cards.destroy() }
    }
  }
}
