// commonTables: tables of records. The margin has the file's tables and the
// views of the one that's open; the toolbar, what the view shows; and a
// record opens beside it. The model is @commonplace/tables; what's worked
// out (links' names, lookups, formulas) comes from its reader, kept until
// something changes.

import { arrive } from './arrive.js'
import { $t, locale } from '@commonplace/words'
import * as Y from 'yjs'
import { TABLES, readViews, addRecord, updateView, namesOf, recordsMap, doubled } from '@commonplace/tables/model'
import { PAGES, BLOCKS } from '@commonplace/tables/pages'
import { reader } from '@commonplace/tables/values'
import { TableFiles } from './table-files.js'
import { look } from '@commonplace/tables/views'
import { addCsv } from '@commonplace/tables/csv'
import { META } from '@commonplace/core/container'
import { $, el, svg, toast, openMenu, cleanError } from './ui.js'
import { icons } from './icons.js'
import { state } from './state.js'
import { contacts, knownPerson } from './people.js'
import { labeledButton, toolButton, toolbarGroups, setToolbar } from './toolbar.js'
import { countBy, badges } from './comment-marks.js'
import { drawGrid } from './table-grid.js'
import { drawBoard, drawCalendar, drawGallery } from './table-cards.js'
import { drawMap } from './table-map.js'
import { drawRecord } from './table-record.js'
import { nameTable, removeTable } from './table-fields.js'
import { filterMenu, sortMenu, groupMenu, columnsMenu, dateMenu, placeMenu, addViewMenu, viewMenu, VIEW_ICON } from './table-tools.js'
import { pagesOf, newPage, pageMenu, drawPage, drawPageBar, drawPagePanel, fitPage, exportPages } from './table-pages.js'
import { closePick } from './pick-list.js'
import { edit as automate } from './automations-view.js'
import { me } from './table-cells.js'

const DRAW = { grid: drawGrid, board: drawBoard, calendar: drawCalendar, gallery: drawGallery, map: drawMap }

export function mountTable (o, { initialContent = null } = {}) {
  const { ydoc } = o
  const v = { o, ydoc, writable: true, table: null, view: null, open: null, openTable: null, chosen: new Set(), query: '', mine: {}, editing: false }
  v.undo = new Y.UndoManager([TABLES, PAGES, BLOCKS].map((name) => ydoc.getMap(name)), { trackedOrigins: new Set(['local', null]), captureTimeout: 300 })
  v.main = el('div', { class: 'tb-main' })
  v.panel = el('aside', { class: 'tb-panel', hidden: true })
  v.root = el('div', { class: 'tb-app' }, v.main, v.panel)
  v.margin = el('nav', { class: 'tb-nav', 'aria-label': $t('Tables and views') })
  $('#desk').replaceChildren(v.root)

  // ---- what's shown, worked out once per change ---------------------------------------
  let read = null
  let looked = null
  v.beside = new TableFiles(o.docId, ydoc, () => changed())
  v.reader = () => (read ||= v.beside.reader())
  v.look = () => (looked ||= look(v.reader(), v.table.id, v.view, { query: v.query }))
  const settle = () => {
    const tables = v.reader().tables
    v.table = tables.find((t) => t.id === v.table?.id) || tables[0]
    const views = readViews(ydoc, v.table.id)
    const view = views.find((x) => x.id === v.view?.id) || views.find((x) => x.id === v.last?.[v.table.id]) || views[0] || { id: '', name: $t('Grid'), type: 'grid' }
    v.view = { ...view, ...v.mine[view.id] }
  }
  v.render = () => {
    if (v.editing) return // (the cell being typed in stays; it's drawn after)
    looked = null
    settle()
    if (v.page && !pagesOf(v).some((p) => p.id === v.page)) v.page = null
    v.root.classList.toggle('on-page', Boolean(v.page))
    if (v.page) return renderPage()
    delete v.panel.dataset.for
    const node = (DRAW[v.view.type] || drawGrid)(v)
    const had = v.main.contains(document.activeElement) && v.view.type === 'grid'
    v.main.dataset.view = v.view.type
    const at = [v.main.firstChild?.scrollLeft || 0, v.main.firstChild?.scrollTop || 0]
    if (v.view.type !== 'grid') v.grid = null
    if (node !== v.main.firstChild) v.main.replaceChildren(node) // (a map stays as it is)
    if (v.grid) v.grid.start(); else { node.scrollLeft = at[0]; node.scrollTop = at[1] }
    if (had) v.grid?.box.focus({ preventScroll: true })
    drawRecord(v)
    drawToolbar(v)
    o.refreshMargin?.()
    markComments()
  }
  function renderPage () {
    const was = v.main.firstChild
    const at = v.main.dataset.view === 'page' ? [was?.scrollLeft || 0, was?.scrollTop || 0] : [0, 0]
    const focus = was?.contains(document.activeElement) ? document.activeElement.dataset.block : null
    const node = drawPage(v)
    v.main.dataset.view = 'page'
    v.grid = null
    v.main.replaceChildren(node)
    node.scrollLeft = at[0]
    node.scrollTop = at[1]
    if (focus) node.querySelector(`[data-block="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true })
    drawPagePanel(v)
    fitPage(v)
    drawPageBar(v)
    o.refreshMargin?.()
  }
  const sizes = new ResizeObserver(() => { if (v.page) fitPage(v) })
  sizes.observe(v.main)
  let frame = 0
  // Numbers two records share (added apart, at the same moment).
  let doubles = new Map()
  v.isDouble = (tableId, f, recId) => {
    if (!f.each) return false
    if (!doubles.has(f.id)) doubles.set(f.id, doubled(ydoc, tableId, f.id))
    return doubles.get(f.id).has(recId)
  }
  const changed = () => { read = looked = null; v.beside.look(); doubles = new Map(); if (!frame) frame = requestAnimationFrame(() => { frame = 0; v.render() }) }
  const map = ydoc.getMap(TABLES)
  const laid = [PAGES, BLOCKS].map((name) => ydoc.getMap(name))
  map.observeDeep(changed)
  for (const m of laid) m.observe(changed)

  // ---- doing things ---------------------------------------------------------------------
  v.goTable = (id) => { read = null; v.table = { id }; v.view = null; reset(); arrive(v.main, 0, 8) }
  v.goView = (id) => { read = null; v.view = { id }; (v.last ||= {})[v.table.id] = id; reset(); arrive(v.main, 0, 8) }
  v.goPage = (id, record = null) => { v.page = id; v.block = null; if (record) v.pageRecord = record; closePick(); v.scroll = null; v.render(); arrive(v.main, 0, 8) }
  const reset = () => { closePick(); Object.assign(v, { page: null, block: null, at: null, scroll: null, chosen: new Set(), folded: null, further: null }); if (v.openTable !== v.table.id) v.open = null; v.render() }
  // A change to a view is everyone's; when you can only look, it's your own.
  v.patchView = (patch, id = v.view.id) => { if (v.writable) { updateView(ydoc, v.table.id, id, patch); read = null } else v.mine[id] = { ...v.mine[id], ...patch }; v.render() }
  v.addRecord = (values = {}, after = undefined, { quiet = false, open = false } = {}) => {
    try {
      const id = addRecord(ydoc, v.table.id, { ...filterValues(), ...values }, { after, by: me() })
      read = looked = null
      if (quiet) return id
      v.at = { rec: id, field: v.table.fields[0].id }
      v.reveal = true
      if (open) v.openRecord(v.table.id, id); else { v.render(); v.tellPeers(); v.grid?.box.focus({ preventScroll: true }) }
      return id
    } catch (err) { toast(cleanError(err)) }
  }
  // What a new record needs to show in this view: what it's filtered to.
  const filterValues = () => Object.fromEntries((v.view.filters?.any ? [] : v.view.filters?.list || []).filter((x) => ['is', 'has'].includes(x.op) && x.value).map((x) => { const f = v.reader().field(v.table.id, x.field); return f?.type === 'choice' ? [f.id, x.value] : f?.type === 'choices' ? [f.id, [x.value]] : f?.type === 'check' ? [f.id, true] : null }).filter(Boolean))
  // And in one of its groups.
  v.valuesFor = (g) => {
    const f = v.look().by
    if (!f || !g.key) return {}
    const x = { choice: g.key, choices: [g.key], check: true, link: [g.key], rating: Number(g.key), number: Number(g.key), person: [{ id: g.key, name: g.name }] }[f.type]
    return { [f.id]: x ?? (['text', 'date', 'url', 'email', 'phone'].includes(f.type) ? g.key : undefined) }
  }
  v.openRecord = (tableId, id = null) => {
    Object.assign(v, { open: id, openTable: tableId })
    if (id && tableId === v.table.id && v.view.type === 'grid') { v.at = { rec: id, field: v.at?.rec === id ? v.at.field : v.table.fields[0].id }; v.reveal = true }
    v.render()
    v.tellPeers()
  }
  v.people = () => {
    const file = state.files.find((x) => x.docId === o.docId)
    const list = (file?.members || []).map((m) => ({ id: m.userId, name: m.userId === state.me.userId ? state.me.name : knownPerson(m.userId)?.name || m.name }))
    if (!list.some((p) => p.id === state.me.userId)) list.unshift({ id: state.me.userId, name: state.me.name })
    return list
  }
  // Names pasted in, as ids.
  v.finder = (f) => {
    if (f.type === 'link' && f.file) { const at = v.reader().there(f); const names = new Map((at?.r.records(f.table) || []).map((x) => { const name = at.r.name(f.table, x) || $t('Untitled'); return [name.toLowerCase(), { id: x.id, name }] })); return (n) => names.get(n.toLowerCase()) || null }
    if (f.type === 'link') { const names = namesOf(ydoc, f.table); return (n) => names.get(n.toLowerCase()) || null }
    if (f.type === 'person') return (n) => v.people().find((p) => p.name.toLowerCase() === n.toLowerCase()) || null
    if (f.type === 'file') return (n) => { const x = state.files.find((y) => !y.trashedAt && y.title?.toLowerCase() === n.toLowerCase()); return x ? { id: x.docId, name: x.title } : null }
    return () => null
  }
  v.shown = (fieldId) => { if (!v.at && v.look().rows[0]) v.at = { rec: v.look().rows[0].id, field: fieldId }; else if (v.at) v.at.field = fieldId; v.reveal = true; v.render() }
  v.filterBy = (f) => filterMenu(v, document.querySelector('.tool[data-cmd="filter"]') || v.main, f)
  v.pickGroup = (a) => groupMenu(v, a)
  v.pickDate = (a) => dateMenu(v, a)
  v.pickPlace = (a) => placeMenu(v, a)

  // ---- who else is here -------------------------------------------------------------------
  v.tellPeers = () => o.awareness.setLocalStateField('table', v.at ? { table: v.table.id, rec: v.at.rec, field: v.at.field } : null)
  v.peers = () => [...o.awareness.getStates()].filter(([id, s]) => id !== ydoc.clientID && s.table?.table === v.table.id && s.user).map(([, s]) => ({ name: s.user.name, color: s.user.color, at: s.table }))
  let told = ''
  const peersMoved = () => { const now = JSON.stringify(v.peers()); if (now !== told) { told = now; if (v.grid) v.grid.mark(); else if (!v.editing) v.render() } }
  o.awareness.on('change', peersMoved)
  contacts().catch(() => {})
  v.beside.look()
  // Come to for one of its records (a link in another file).
  const begin = (c) => { if (c?.type !== 'record' || !recordsMap(ydoc, c.table)?.has(c.id)) return; if (c.table !== v.table.id) v.goTable(c.table); v.openRecord(c.table, c.id) }
  begin(initialContent)

  let threads = []
  const markComments = () => badges(v.main, '[data-rec]', 'data-rec', countBy(threads, 'record'))
  const onKey = (e) => {
    const typing = e.target.closest?.('input, textarea, select, [contenteditable]')
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !typing && v.writable) { e.preventDefault(); if (e.shiftKey) v.undo.redo(); else v.undo.undo() }
    if (e.key === 'Escape' && !typing && v.page && v.block) { v.block = null; v.render(); return }
    if (e.key === 'Escape' && !typing && v.open && !document.querySelector('dialog[open], .menu, .chooser')) v.openRecord(null)
  }
  document.addEventListener('keydown', onKey)
  v.render()

  return {
    focus: () => v.grid?.box.focus({ preventScroll: true }),
    margin: { get element () { return drawMargin(v) } },
    setEditable (on) { if (on !== v.writable) { v.writable = on; v.render() } },
    notes () { const n = v.reader().records(v.table.id).length; const seen = v.look().rows.length; return [{ text: seen === n ? $t('{n, plural, one {# record} other {# records}}', { n }) : $t('{seen} of {n, plural, one {# record} other {# records}}', { seen: seen.toLocaleString(locale()), n }) }] },
    find (text) { v.query = text; v.render() },
    show (c) { begin(c); return true },
    goToChange (c) { const [table, rec, field] = String(c.key || c.unit || '').split('|'); if (recordsMap(ydoc, table)?.has(rec)) { if (table !== v.table.id) v.goTable(table); v.at = { rec, field }; v.openRecord(table, rec) } },
    async exportPayload (format) { if (format === 'pdf') return { payload: await exportPages(v) }; return { payload: { tableId: v.table.id, view: { ...v.view, hidden: v.view.hidden || [] } } } },
    exportFormats: { csv: 'CSV (.csv)', pdf: 'PDF' },
    exportHints: { csv: $t('This table, as shown in this view'), pdf: $t('The records, laid out on the open page') },
    preview (update) {
      const old = new Y.Doc()
      Y.applyUpdate(old, update)
      const was = v.root
      was.hidden = true
      const r = reader(old)
      const main = el('div', { class: 'tb-main' })
      const t = r.table(v.table.id) || r.tables[0]
      const shownAs = t && { ...v, ydoc: old, writable: false, reader: () => r, table: t, view: { id: '', name: '', type: 'grid' }, at: null, chosen: new Set(), open: null, peers: () => [], tellPeers () {}, openRecord () {}, patchView () {}, look: () => look(r, t.id, {}) }
      if (t) main.append(drawGrid(shownAs))
      const root = el('div', { class: 'tb-app' }, main)
      $('#desk').append(root)
      shownAs?.grid.start()
      return { title: old.getMap(META).get('title') || '', close () { root.remove(); old.destroy(); was.hidden = false } }
    },
    comments: {
      current: () => { const r = v.reader(); const id = v.open || v.at?.rec; const t = v.open ? v.openTable : v.table.id; const rec = id && r.record(t, id); return rec ? { anchor: { kind: 'record', id, table: t }, label: `“${r.name(t, rec) || $t('Untitled')}”` } : null },
      label: (a) => { const r = v.reader(); const rec = r.record(a.table, a.id); return rec ? `“${r.name(a.table, rec) || $t('Untitled')}”` : null },
      reveal: (a) => { if (recordsMap(ydoc, a.table)?.has(a.id)) { if (a.table !== v.table.id) v.goTable(a.table); v.openRecord(a.table, a.id) } },
      mark: (list) => { threads = list; markComments() }
    },
    destroy () {
      cancelAnimationFrame(frame)
      closePick()
      sizes.disconnect()
      v.map?.plate.stop()
      map.unobserveDeep(changed)
      for (const m of laid) m.unobserve(changed)
      o.awareness.off('change', peersMoved)
      document.removeEventListener('keydown', onKey)
      v.undo.destroy()
      v.beside.destroy()
    }
  }
}

// ---- the toolbar -----------------------------------------------------------------------

function drawToolbar (v) {
  const { view } = v
  const n = view.filters?.list?.length || 0
  const group = view.group && v.reader().field(v.table.id, view.group)
  const sort = view.sorts?.[0] && v.reader().field(v.table.id, view.sorts[0].field)
  const date = view.date && v.reader().field(v.table.id, view.date)
  const place = view.place && v.reader().field(v.table.id, view.place)
  const now = JSON.stringify([v.writable, view.type, n, group?.name, sort?.name, view.sorts?.length, date?.name, place?.name, view.hidden?.length])
  if (now === v.toolbar) return
  v.toolbar = now
  const tool = (id, label, icon, run, on = false) => { const b = labeledButton(id, label, icon, run); b.setAttribute('aria-pressed', String(on)); return b }
  v.search ||= el('input', { type: 'search', class: 'tb-search', placeholder: $t('Search records'), 'aria-label': $t('Search records'), oninput: () => { v.query = v.search.value; v.scroll = null; v.render() }, onkeydown: (e) => { if (e.key === 'Escape') { v.search.value = v.query = ''; v.render() } } })
  setToolbar([...toolbarGroups([
    v.writable ? [labeledButton('add', $t('Record'), icons.plus, () => v.addRecord({}, undefined, { open: view.type !== 'grid' }))] : [],
    [
      tool('filter', n ? $t('{n, plural, one {# filter} other {# filters}}', { n }) : $t('Filter'), icons.filter, (b) => filterMenu(v, b), n > 0),
      ...(view.type === 'map' ? [] : [tool('sort', sort ? $t('By {name}', { name: sort.name }) : $t('Sort'), icons.sort, (b) => sortMenu(v, b), Boolean(sort))]),
      ...(view.type === 'map' ? [tool('place', place ? place.name : $t('Place'), icons.pin, (b) => placeMenu(v, b), Boolean(place)), tool('group', group ? $t('Colored by {name}', { name: group.name }) : $t('Color'), icons.list, (b) => groupMenu(v, b), Boolean(group))] : view.type === 'calendar' ? [tool('date', date ? date.name : $t('Date'), icons.calendar, (b) => dateMenu(v, b), Boolean(date))] : view.type === 'gallery' ? [] : [tool('group', group ? $t('In {name}', { name: group.name }) : $t('Group'), icons.list, (b) => groupMenu(v, b), Boolean(group))]),
      tool('columns', view.hidden?.length ? `${view.hidden.length} hidden` : $t('Columns'), icons.dropdown, (b) => columnsMenu(v, b), Boolean(view.hidden?.length))
    ],
    [labeledButton('automate', $t('Automate'), icons.clock, () => automate({ when: { type: 'record', docId: v.o.docId, tableId: v.table.id, test: {} } }))],
    v.writable ? [toolButton('undo', $t('Undo'), icons.undo, () => v.undo.undo(), { key: 'Mod-Z' }), toolButton('redo', $t('Redo'), icons.redo, () => v.undo.redo(), { key: 'Mod-Shift-Z' })] : []
  ]), el('span', { class: 'tool-spacer' }), v.search])
}

// ---- the margin --------------------------------------------------------------------------

function drawMargin (v) {
  const { ydoc, table: t } = v
  const row = (label, on, icon, onclick, more, n = null) => el('li', { class: 'view-row' },
    el('button', { type: 'button', class: 'nav-row', 'aria-pressed': on ? 'true' : null, title: label, onclick }, icon ? svg(icon) : null, el('span', { class: 'nav-row-label' }, label), n == null ? null : el('span', { class: 'nav-row-count' }, n.toLocaleString(locale()))),
    more && v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon view-more', 'aria-label': $t('More for {label}', { label }), onclick: (e) => more(e.currentTarget) }, svg(icons.more)) : null)
  const group = (title, items, add, what) => el('section', { class: 'nav-group' },
    el('p', { class: 'margin-heading' }, title, v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon tb-plus', 'aria-label': what, title: what, onclick: (e) => add(e.currentTarget) }, svg(icons.plus)) : null), el('ul', {}, ...items))
  const r = v.reader()
  v.margin.replaceChildren(
    group($t('Tables'), r.tables.map((x) => row(x.name, x.id === t.id, null, () => v.goTable(x.id), (b) => openMenu(b, [
      { label: $t('Rename…'), onSelect: () => nameTable(v, x) },
      { sep: true },
      { label: $t('Delete'), danger: true, disabled: r.tables.length < 2, onSelect: () => removeTable(v, x) }
    ], { align: 'end', label: x.name }), r.records(x.id).length)), (b) => openMenu(b, [
      { label: $t('Empty table'), icon: icons.plus, onSelect: () => nameTable(v) },
      { label: $t('From a CSV file…'), icon: icons.import, onSelect: () => fromCsv(v) }
    ], { label: $t('New table') }), $t('New table')),
    group($t('Views'), readViews(ydoc, t.id).map((x) => row(x.name, !v.page && x.id === v.view.id, VIEW_ICON[x.type], () => v.goView(x.id), (b) => viewMenu(v, b, x))), (b) => addViewMenu(v, b), $t('New view')),
    group($t('Pages'), pagesOf(v).map((p) => row(p.name, p.id === v.page, icons.paged, () => v.goPage(p.id), (b) => pageMenu(v, b, p))), () => newPage(v), $t('New page, for printing records')))
  return v.margin
}

function fromCsv (v) {
  const input = el('input', { type: 'file', accept: '.csv,.tsv,.txt', onchange: async () => {
    const file = input.files[0]
    if (!file) return
    try {
      const { tableId, records } = addCsv(v.ydoc, await file.text(), { name: file.name.replace(/\.\w+$/, '') })
      v.goTable(tableId)
      toast($t('Added {n, plural, one {# record} other {# records}}', { n: records.length }))
    } catch (err) { toast(cleanError(err)) }
  } })
  input.click()
}

