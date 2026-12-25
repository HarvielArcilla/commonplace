// A table as a board, a calendar and a gallery: records as cards.

import { $t, locale } from '@commonplace/words'
import { setCell, moveRecord } from '@commonplace/tables/model'
import { isEmpty } from '@commonplace/tables/values'
import { dayKey } from '@commonplace/calendar/model'
import { el, svg, openMenu } from './ui.js'
import { icons } from './icons.js'
import { state } from './state.js'
import { month, monthName } from './dates.js'
import { showCell, nameFor, optionChip, me } from './table-cells.js'
import { recordMenu } from './table-grid.js'

const DRAG = 'application/x-commonplace-record'
const MANY = 100

// What a card says besides its name: the first few columns that have anything.
function facts (v, rec, skip = null, most = 4) {
  const { fields } = v.look()
  const r = v.reader()
  return fields.slice(1).filter((f) => f.id !== skip).map((f) => [f, r.value(v.table.id, rec, f)]).filter(([, x]) => !isEmpty(x)).slice(0, most)
    .map(([f, x]) => el('div', { class: `rc-fact tg-${f.type}`, title: f.name }, f.type === 'check' ? el('span', { class: 'rc-label' }, f.name) : ['number', 'formula', 'rollup'].includes(f.type) ? el('span', { class: 'rc-label' }, `${f.name} `) : null, showCell(v, f, x)))
}

function card (v, rec, { skip = null, drag = false, cover = null } = {}) {
  const peer = v.peers().find((p) => p.at.rec === rec.id)
  return el('article', {
    class: `rc-card${v.open === rec.id ? ' open' : ''}${peer ? ' peer' : ''}`,
    style: peer ? `--peer:${peer.color}` : null,
    'data-peer': peer?.name,
    'data-rec': rec.id,
    tabindex: '0',
    draggable: drag ? 'true' : null,
    onclick: () => v.openRecord(v.table.id, rec.id),
    onkeydown: (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); v.openRecord(v.table.id, rec.id) } },
    oncontextmenu: (e) => { e.preventDefault(); recordMenu(v, e.currentTarget, rec) },
    ondragstart: (e) => { e.dataTransfer.setData(DRAG, rec.id); e.dataTransfer.effectAllowed = 'move' }
  }, cover, el('h3', {}, nameFor(v, v.table.id, rec)), ...facts(v, rec, skip))
}

const some = (v, key, rows, draw) => {
  const more = (v.further ||= {})[key] || 0
  const left = rows.length - MANY - more
  return [...rows.slice(0, MANY + more).map(draw), left > 0 ? el('button', { type: 'button', class: 'rc-add', onclick: () => { v.further[key] = more + MANY * 3; v.render() } }, $t('Show more ({left} left)', { left: left.toLocaleString(locale()) })) : null].filter(Boolean)
}

export function drawBoard (v) {
  const { groups, by } = v.look()
  if (!groups) return nothing($t('Choose a column to group the board by.'), v.writable ? el('button', { type: 'button', class: 'btn', onclick: (e) => v.pickGroup(e.currentTarget) }, $t('Choose a column')) : null)
  // Dropped in a column: takes its value, after the card it's dropped on.
  const drop = (g, after) => (e) => {
    const id = e.dataTransfer.getData(DRAG)
    if (!id) return
    e.preventDefault(); e.stopPropagation()
    v.ydoc.transact(() => {
      const rec = v.reader().record(v.table.id, id)
      if (!g.rows.some((x) => x.id === id)) setCell(v.ydoc, v.table.id, id, by.id, v.valuesFor(g)[by.id] ?? null, me())
      if (rec && after && !v.view.sorts?.length) moveRecord(v.ydoc, v.table.id, id, after)
    }, 'local')
  }
  const over = (e) => { if (v.writable && e.dataTransfer.types.includes(DRAG)) { e.preventDefault(); e.currentTarget.classList.add('drop-over') } }
  const off = (e) => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.classList.remove('drop-over') }
  return el('div', { class: 'rc-board' }, ...groups.map((g) => el('section', { class: 'rc-column', ondragover: over, ondragleave: off, ondrop: (e) => { e.currentTarget.classList.remove('drop-over'); drop(g, g.rows.at(-1)?.id)(e) } },
    el('header', {}, g.option ? optionChip(g.option) : el('span', { class: 'rc-group' }, g.name), el('span', { class: 'tg-count' }, g.rows.length.toLocaleString(locale()))),
    el('div', { class: 'rc-list' }, ...some(v, g.key, g.rows, (rec) => { const c = card(v, rec, { skip: by.id, drag: v.writable }); c.addEventListener('drop', (e) => { c.closest('.rc-column').classList.remove('drop-over'); drop(g, rec.id)(e) }); return c }),
      v.writable ? el('button', { type: 'button', class: 'rc-add', onclick: () => v.addRecord(v.valuesFor(g), undefined, { open: true }) }, $t('+ Add')) : null))))
}

export function drawGallery (v) {
  const { rows, fields } = v.look()
  if (!rows.length) return nothing($t('No records yet.'))
  const picture = fields.find((f) => f.type === 'file')
  const r = v.reader()
  // (A picture in the first file column, as the Drive shows it.)
  const cover = (rec) => {
    if (!picture) return null
    const file = state.files.find((x) => x.docId === r.value(v.table.id, rec, picture)[0]?.id)
    const src = file?.thumb?.src || file?.thumb?.image
    return el('div', { class: 'rc-cover' }, typeof src === 'string' ? el('img', { src, alt: '', loading: 'lazy' }) : file ? el('span', {}, file.title) : null)
  }
  return el('div', { class: 'rc-gallery' }, ...some(v, 'gallery', rows, (rec) => card(v, rec, { cover: cover(rec) })),
    v.writable ? el('button', { type: 'button', class: 'rc-add rc-new', onclick: () => v.addRecord({}, undefined, { open: true }) }, $t('+ Add a record')) : null)
}

export function drawCalendar (v) {
  const f = v.reader().field(v.table.id, v.view.date)
  if (!f) return nothing($t('A calendar needs a date column.'), v.writable ? el('button', { type: 'button', class: 'btn', onclick: (e) => v.pickDate(e.currentTarget) }, $t('Choose a column')) : null)
  v.cursor ||= new Date()
  const days = new Map()
  let undated = 0
  for (const rec of v.look().rows) {
    const x = v.reader().value(v.table.id, rec, f)
    const key = typeof x === 'string' ? x.slice(0, 10) : ''
    if (!key) { undated++; continue }
    if (!days.has(key)) days.set(key, [])
    days.get(key).push(rec)
  }
  const free = v.writable && f.type === 'date'
  const go = (n) => { v.cursor = n ? new Date(v.cursor.getFullYear(), v.cursor.getMonth() + n, 1) : new Date(); v.render() }
  const chip = (rec) => el('button', { type: 'button', class: 'rc-day', title: nameFor(v, v.table.id, rec), draggable: free ? 'true' : null, ondragstart: (e) => { e.dataTransfer.setData(DRAG, rec.id); e.dataTransfer.effectAllowed = 'move' }, onclick: () => v.openRecord(v.table.id, rec.id) }, nameFor(v, v.table.id, rec))
  return el('div', { class: 'rc-calendar' },
    el('div', { class: 'rc-month' }, el('h2', {}, monthName(v.cursor)),
      undated ? el('span', { class: 'rc-undated' }, $t('{n, plural, one {# record} other {# records}} with no date', { n: undated })) : null, el('span', { class: 'spacer' }),
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => go(0) }, $t('Today')),
      el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Last month'), onclick: () => go(-1) }, svg(icons.up)), el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Next month'), onclick: () => go(1) }, svg(icons.down))),
    month(v.cursor, {
      cell: (_day, key) => { const all = days.get(key) || []; return [all.slice(0, 4).map(chip), all.length - 4] },
      more: (day) => { const anchor = v.main.querySelector(`[data-day="${dayKey(day)}"]`); openMenu(anchor, days.get(dayKey(day)).map((rec) => ({ label: nameFor(v, v.table.id, rec), onSelect: () => v.openRecord(v.table.id, rec.id) })), { label: $t('Records') }) },
      add: free ? (day) => v.addRecord({ [f.id]: dayKey(day) }, undefined, { open: true }) : null,
      ready: (node, day) => {
        if (!free) return
        node.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes(DRAG)) { e.preventDefault(); node.classList.add('drop-over') } })
        node.addEventListener('dragleave', () => node.classList.remove('drop-over'))
        node.addEventListener('drop', (e) => {
          const id = e.dataTransfer.getData(DRAG)
          node.classList.remove('drop-over')
          if (!id) return
          e.preventDefault()
          const was = v.reader().record(v.table.id, id)?.[f.id]
          setCell(v.ydoc, v.table.id, id, f.id, `${dayKey(day)}${was?.slice(10) || ''}`, me())
        })
      }
    }))
}

const nothing = (says, button = null) => el('div', { class: 'rc-none' }, el('p', {}, says), button)
