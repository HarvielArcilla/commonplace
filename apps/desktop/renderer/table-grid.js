// A table as a grid. Only the rows in sight are drawn, so fifty thousand
// records scroll like fifty. A click picks a cell; typing, Enter or a second
// click changes it; copy and paste work with spreadsheets.

import { $t, locale } from '@commonplace/words'
import { freshenNames, setCell, deleteRecords, duplicateRecord, moveRecord, moveField, deleteField, fromText, TYPES } from '@commonplace/tables/model'
import { text } from '@commonplace/tables/values'
import { TOTALS, totalsFor, totalOf } from '@commonplace/tables/views'
import { parseCsv } from '@commonplace/sheets/convert'
import { el, svg, openMenu, toast, confirmAction } from './ui.js'
import { icons } from './icons.js'
import { pagesOf } from './table-pages.js'
import { showCell, editCell, editable, me, optionChip } from './table-cells.js'
import { fieldDialog, TYPE_ICON } from './table-fields.js'
import { closePick } from './pick-list.js'

const ROW = 36
const HEAD = 34
const WIDTH = { note: 260, link: 200, back: 200, file: 190, choices: 190, lookup: 180, check: 90, number: 110, rating: 110, date: 130 }
const DRAG = 'application/x-commonplace-record'
export const widthOf = (view, f, first) => view.widths?.[f.id] || (first ? 240 : WIDTH[f.type] || 160)

export function drawGrid (v) {
  const { ydoc, table: t, view } = v
  const { fields, rows, groups } = v.look()
  const r = v.reader()
  v.at ||= null // { rec, field } picked
  const lead = 46
  const widths = fields.map((f, i) => widthOf(view, f, i === 0))
  const total = lead + widths.reduce((a, b) => a + b, 0) + (v.writable ? 120 : 0)
  const template = `${lead}px ${widths.map((w) => `${w}px`).join(' ')}${v.writable ? ' 120px' : ''}`

  // The lines of it: groups' headings, records, and the places to add one.
  const lines = []
  const folded = (v.folded ||= new Set())
  if (groups) {
    for (const g of groups) {
      lines.push({ group: g })
      if (folded.has(g.key)) continue
      g.rows.forEach((rec, i) => lines.push({ rec, n: i + 1, group: g }))
      if (v.writable) lines.push({ add: g })
    }
  } else {
    rows.forEach((rec, i) => lines.push({ rec, n: i + 1 }))
    if (v.writable) lines.push({ add: true })
  }

  const cell = (rec, f, i) => {
    const node = el('div', {
      class: `tg-cell tg-${f.type}${i === 0 ? ' tg-main' : ''}`,
      role: 'gridcell',
      'data-field': f.id,
      onmousedown: (e) => { if (e.button === 0 && !e.target.closest('input, textarea')) e.preventDefault() },
      onclick: () => { const again = v.at?.rec === rec.id && v.at.field === f.id; pick(rec.id, f.id); if (f.type === 'check' || again) edit() },
      ondblclick: () => { if (f.type !== 'check') edit() }
    }, showCell(v, f, r.value(t.id, rec, f)))
    if (v.isDouble?.(t.id, f, rec.id)) { node.classList.add('tg-double'); node.title = $t('Another record has the same number. Change one of them.') }
    return node
  }
  const row = (line, y) => {
    const place = `top:${y}px;grid-template-columns:${template};width:${total}px`
    if (line.add) return el('div', { class: 'tg-row tg-add', style: place }, el('button', { type: 'button', class: 'tg-new', onclick: () => v.addRecord(line.add === true ? {} : v.valuesFor(line.add)) }, $t('+ Add a record')))
    if (!line.rec) {
      const g = line.group
      return el('div', { class: 'tg-row tg-group', style: place }, el('button', { type: 'button', 'aria-expanded': String(!folded.has(g.key)), onclick: () => { if (folded.has(g.key)) folded.delete(g.key); else folded.add(g.key); v.render() } },
        el('span', { class: 'tg-twist', 'aria-hidden': 'true' }), g.option ? optionChip(g.option) : g.name, el('span', { class: 'tg-count' }, g.rows.length.toLocaleString(locale()))))
    }
    const { rec } = line
    const free = v.writable && !view.sorts?.length && !groups
    return el('div', {
      class: `tg-row${v.chosen.has(rec.id) ? ' chosen' : ''}${v.open === rec.id ? ' open' : ''}`,
      role: 'row',
      style: place,
      'data-rec': rec.id,
      oncontextmenu: (e) => { e.preventDefault(); recordMenu(v, e.target.closest('.tg-cell') || e.currentTarget, rec) },
      ondragover: (e) => { if (free && e.dataTransfer.types.includes(DRAG)) { e.preventDefault(); e.currentTarget.classList.add('drop-after') } },
      ondragleave: (e) => e.currentTarget.classList.remove('drop-after'),
      ondrop: (e) => { const id = e.dataTransfer.getData(DRAG); e.currentTarget.classList.remove('drop-after'); if (id) { e.preventDefault(); moveRecord(ydoc, t.id, id, rec.id) } }
    },
    el('div', { class: 'tg-lead', draggable: free ? 'true' : null, ondragstart: (e) => { e.dataTransfer.setData(DRAG, rec.id); e.dataTransfer.effectAllowed = 'move' } },
      el('span', { class: 'tg-n' }, String(line.n)),
      v.writable ? el('input', { type: 'checkbox', 'aria-label': $t('Select this record'), checked: v.chosen.has(rec.id) || null, onclick: (e) => choose(rec.id, e.target.checked, e.shiftKey) }) : null,
      el('button', { type: 'button', class: 'tg-open', title: $t('Open the record (Space)'), 'aria-label': $t('Open {name}', { name: r.name(t.id, rec) || $t('the record') }), tabindex: '-1', onclick: () => v.openRecord(t.id, rec.id) }, svg(icons.panelRight))),
    ...fields.map((f, i) => cell(rec, f, i)))
  }
  const choose = (id, on, through) => {
    const ids = lines.filter((l) => l.rec).map((l) => l.rec.id)
    const [a, b] = [ids.indexOf(v.lastChosen), ids.indexOf(id)]
    for (const x of through && a >= 0 ? ids.slice(Math.min(a, b), Math.max(a, b) + 1) : [id]) { if (on) v.chosen.add(x); else v.chosen.delete(x) }
    v.lastChosen = id
    v.render()
  }

  const head = el('div', { class: 'tg-head', role: 'row', style: `grid-template-columns:${template};width:${total}px` },
    el('div', { class: 'tg-lead' }, v.writable ? el('input', { type: 'checkbox', 'aria-label': $t('Select all records'), checked: (rows.length && v.chosen.size >= rows.length) || null, onchange: (e) => { v.chosen = new Set(e.target.checked ? rows.map((x) => x.id) : []); v.render() } }) : null),
    ...fields.map((f, i) => {
      const h = el('div', { class: 'tg-th', role: 'columnheader', draggable: v.writable && i > 0 ? 'true' : null, 'data-field': f.id },
        el('button', { type: 'button', class: 'tg-name', title: `${f.name}\n${TYPES[f.type].name}`, onclick: (e) => fieldMenu(v, e.currentTarget, f, i) }, svg(TYPE_ICON[f.type]), el('span', {}, f.name), view.sorts?.[0]?.field === f.id ? el('span', { class: 'tg-sorted', 'aria-hidden': 'true' }, view.sorts[0].down ? '↓' : '↑') : null),
        el('span', { class: 'tg-grip', 'aria-hidden': 'true', onpointerdown: (e) => resize(e, f, i) }))
      h.addEventListener('dragstart', (e) => { e.dataTransfer.setData(`${DRAG}-field`, f.id); e.dataTransfer.effectAllowed = 'move' })
      h.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes(`${DRAG}-field`)) { e.preventDefault(); h.classList.add('drop-right') } })
      h.addEventListener('dragleave', () => h.classList.remove('drop-right'))
      h.addEventListener('drop', (e) => { e.preventDefault(); h.classList.remove('drop-right'); const id = e.dataTransfer.getData(`${DRAG}-field`); if (id && id !== f.id) moveField(ydoc, t.id, id, f.id) })
      return h
    }),
    v.writable ? el('div', { class: 'tg-th' }, el('button', { type: 'button', class: 'tg-name tg-more', onclick: () => fieldDialog(v) }, $t('+ Column'))) : null)

  const body = el('div', { class: 'tg-body', style: `height:${lines.length * ROW}px;width:${total}px` })
  const foot = el('div', { class: 'tg-foot', style: `grid-template-columns:${template};width:${total}px` }, el('div', { class: 'tg-lead' }), ...fields.map((f) => {
    const how = view.totals?.[f.id]
    const b = el('button', { type: 'button', class: `tg-total${how ? '' : ' none'}`, disabled: v.writable ? null : true, onclick: (e) => openMenu(e.currentTarget, [{ label: $t('None'), checked: !how, onSelect: () => v.patchView({ totals: { ...view.totals, [f.id]: undefined } }) }, ...totalsFor(f).map((k) => ({ label: TOTALS[k], checked: how === k, onSelect: () => v.patchView({ totals: { ...view.totals, [f.id]: k } }) }))], { label: $t('Summary') }) },
      how ? el('span', {}, `${TOTALS[how]} `) : v.writable ? $t('Summary') : '', how ? el('strong', {}, totalOf(r, t.id, rows, f, how)) : null)
    return el('div', { class: 'tg-cell' }, b)
  }))
  const box = el('div', { class: 'tg', role: 'grid', tabindex: '0', 'aria-label': `${t.name}, ${view.name}`, 'aria-rowcount': String(rows.length) }, head, body, rows.length || fields.length ? foot : null)

  // ---- drawing what's in sight -----------------------------------------------------
  let from = -1
  let to = -1
  const paint = (force = false) => {
    const a = Math.max(0, Math.floor((box.scrollTop - HEAD) / ROW) - 8)
    const b = Math.min(lines.length, Math.ceil((box.scrollTop + (box.clientHeight || 900)) / ROW) + 8)
    if (!force && a >= from && b <= to && from >= 0 && b - a <= to - from) return
    ;[from, to] = [a, b]
    body.replaceChildren(...lines.slice(a, b).map((l, i) => row(l, (a + i) * ROW)))
    mark()
  }
  const mark = () => {
    for (const n of body.querySelectorAll('.tg-cell.at')) n.classList.remove('at')
    cellNode(v.at)?.classList.add('at')
    for (const n of body.querySelectorAll('.tg-cell.peer')) { n.classList.remove('peer'); n.style.removeProperty('--peer'); n.removeAttribute('data-peer') }
    for (const p of v.peers()) { const n = cellNode(p.at); if (n) { n.classList.add('peer'); n.style.setProperty('--peer', p.color); n.dataset.peer = p.name } }
  }
  const cellNode = (at) => (at ? body.querySelector(`[data-rec="${at.rec}"] [data-field="${at.field}"]`) : null)
  box.addEventListener('scroll', () => { v.scroll = [box.scrollLeft, box.scrollTop]; closePick(); paint() })

  // ---- moving about ---------------------------------------------------------------
  const recs = lines.filter((l) => l.rec)
  const lineOf = (id) => lines.findIndex((l) => l.rec?.id === id)
  const pick = (rec, field) => { v.at = { rec, field }; v.tellPeers(); reveal(); mark(); if (!box.contains(document.activeElement) || document.activeElement.closest('.tg-row')) box.focus({ preventScroll: true }) }
  const reveal = () => {
    const i = lineOf(v.at?.rec)
    if (i < 0) return
    const y = i * ROW
    if (y < box.scrollTop) box.scrollTop = y
    else if (y + ROW > box.scrollTop + box.clientHeight - HEAD * 2) box.scrollTop = y + ROW - box.clientHeight + HEAD * 2 + 4
    const c = fields.findIndex((f) => f.id === v.at.field)
    if (c > 0) {
      const x = lead + widths.slice(0, c).reduce((a, b) => a + b, 0)
      const held = lead + widths[0]
      if (x - held < box.scrollLeft) box.scrollLeft = x - held
      else if (x + widths[c] > box.scrollLeft + box.clientWidth) box.scrollLeft = x + widths[c] - box.clientWidth
    }
    paint()
  }
  const move = (dr, dc) => {
    if (!recs.length) return
    if (!v.at || lineOf(v.at.rec) < 0) { pick(recs[0].rec.id, fields[0].id); return }
    const i = Math.max(0, Math.min(recs.length - 1, recs.findIndex((l) => l.rec.id === v.at.rec) + dr))
    const c = Math.max(0, Math.min(fields.length - 1, fields.findIndex((f) => f.id === v.at.field) + dc))
    pick(recs[i].rec.id, fields[c].id)
  }
  const edit = (start = null) => {
    const node = cellNode(v.at)
    const f = v.at && r.field(t.id, v.at.field)
    const rec = v.at && v.reader().record(t.id, v.at.rec)
    if (!node || !f || !rec) return
    if (!editable(f)) { if (f.type === 'formula' && v.writable) fieldDialog(v, f); return }
    v.editing = true
    editCell(v, node, t.id, rec, f, { start, done: (to) => { v.editing = false; v.render(); v.grid?.box.focus({ preventScroll: true }); if (to) v.grid?.move(to === 'down' ? 1 : 0, to === 'right' ? 1 : to === 'left' ? -1 : 0) } })
  }
  box.addEventListener('keydown', (e) => {
    if (e.target !== box) return
    const mod = e.metaKey || e.ctrlKey
    const by = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], PageUp: [-15, 0], PageDown: [15, 0] }[e.key]
    if (by) { e.preventDefault(); move(...(mod ? by.map((x) => x * 1e6) : by)) } else if (e.key === 'Tab' && v.at) { e.preventDefault(); move(0, e.shiftKey ? -1 : 1) } else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); if (e.shiftKey) v.addRecord({}, v.at?.rec); else edit() } else if (e.key === ' ' && v.at) { e.preventDefault(); const f = r.field(t.id, v.at.field); if (f?.type === 'check') edit(); else v.openRecord(t.id, v.at.rec) } else if ((e.key === 'Delete' || e.key === 'Backspace') && v.at && v.writable) { e.preventDefault(); if (v.chosen.size) removeRecords(v, [...v.chosen]); else setCell(ydoc, t.id, v.at.rec, v.at.field, null, me()) } else if (e.key.length === 1 && !mod && !e.altKey && v.at && v.writable) { e.preventDefault(); const f = r.field(t.id, v.at.field); edit(['check', 'choice', 'choices', 'person', 'link', 'back', 'file', 'date'].includes(f?.type) ? null : e.key) }
  })
  box.addEventListener('copy', (e) => {
    if (e.target !== box || !v.at) return
    e.preventDefault()
    const list = v.chosen.size ? rows.filter((x) => v.chosen.has(x.id)) : null
    const say = (rec, f) => text(f, r.value(t.id, rec, f), { plain: true })
    e.clipboardData.setData('text/plain', list ? [fields.map((f) => f.name), ...list.map((x) => fields.map((f) => say(x, f)))].map((x) => x.map((s) => (/[\t\n"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)).join('\t')).join('\n') : say(r.record(t.id, v.at.rec), r.field(t.id, v.at.field)))
  })
  box.addEventListener('paste', (e) => {
    if (e.target !== box || !v.at || !v.writable) return
    e.preventDefault()
    paste(v, e.clipboardData.getData('text/plain'), recs.map((l) => l.rec.id), fields)
  })

  const resize = (e, f, i) => {
    e.preventDefault()
    const from = e.clientX
    const was = widths[i]
    let w = was
    const go = (ev) => { w = Math.max(60, Math.min(900, was + ev.clientX - from)); box.style.setProperty('--drag', `${w - was}px`); h.style.width = `${w}px` }
    const h = e.target.parentNode
    e.target.setPointerCapture(e.pointerId)
    e.target.addEventListener('pointermove', go)
    e.target.addEventListener('pointerup', () => v.patchView({ widths: { ...view.widths, [f.id]: Math.round(w) } }), { once: true })
  }

  v.grid = { box, paint, mark, move, pick, edit, start () { if (v.scroll) [box.scrollLeft, box.scrollTop] = v.scroll; paint(true); if (v.reveal) { v.reveal = false; reveal() } } }
  return box
}

function paste (v, clip, ids, fields) {
  const { ydoc, table: t } = v
  const grid = parseCsv(clip.replace(/\r?\n$/, ''), { delimiter: '\t' })
  const [r0, c0] = [ids.indexOf(v.at.rec), fields.findIndex((f) => f.id === v.at.field)]
  let missed = 0
  ydoc.transact(() => {
    grid.forEach((row, dr) => {
      const id = ids[r0 + dr] || v.addRecord({}, undefined, { quiet: true })
      row.forEach((s, dc) => {
        const f = fields[c0 + dc]
        if (!f || !editable(f)) return
        const value = fromText(f, s, v.finder(f))
        if (value == null && s.trim() && !(f.type === 'check')) missed++
        else setCell(ydoc, t.id, id, f.id, value, me())
      })
    })
  }, 'local')
  if (missed) toast($t('{missed, plural, one {# cell} other {# cells}} didn’t fit {missed, plural, one {its column} other {their columns}}, and {missed, plural, one {was} other {were}} left as {missed, plural, one {it was} other {they were}}.', { missed }))
}

export async function removeRecords (v, ids) {
  if (ids.length > 1 && !await confirmAction({ title: $t('Delete {idsCount, plural, one {# record} other {# records}}?', { idsCount: ids.length }), body: $t('Links to them are deleted too. You can undo this.'), confirm: $t('Delete') })) return
  deleteRecords(v.ydoc, v.table.id, ids)
  for (const id of ids) v.chosen.delete(id)
  if (ids.includes(v.open)) v.openRecord(null)
  v.render()
  toast($t('Deleted {idsCount, plural, one {# record} other {# records}}', { idsCount: ids.length }), { label: $t('Undo'), run: () => v.undo.undo() })
}

export function recordMenu (v, anchor, rec) {
  openMenu(anchor, [
    { label: $t('Open'), icon: icons.panelRight, onSelect: () => v.openRecord(v.table.id, rec.id) },
    ...pagesOf(v).slice(0, 5).map((p) => ({ label: $t('Display as {name}', { name: p.name }), icon: icons.paged, onSelect: () => v.goPage(p.id, rec.id) })),
    ...(v.writable ? [
      { label: $t('Insert below'), onSelect: () => v.addRecord({}, rec.id) },
      { label: $t('Duplicate'), onSelect: () => duplicateRecord(v.ydoc, v.table.id, rec.id, me()) },
      { sep: true },
      { label: v.chosen.size > 1 && v.chosen.has(rec.id) ? $t('Delete {size, plural, one {# record} other {# records}}', { size: v.chosen.size }) : $t('Delete'), danger: true, onSelect: () => removeRecords(v, v.chosen.size > 1 && v.chosen.has(rec.id) ? [...v.chosen] : [rec.id]) }
    ] : [])
  ], { label: $t('Record') })
}

function fieldMenu (v, anchor, f, i) {
  const { view, table: t, ydoc } = v
  const sort = (down) => v.patchView({ sorts: [{ field: f.id, down }] })
  openMenu(anchor, [
    v.writable ? { label: $t('Edit column…'), icon: icons.settings, onSelect: () => fieldDialog(v, f) } : null,
    v.writable ? { sep: true } : null,
    { label: $t('Sort ascending'), hint: $t('A to Z, lowest first'), onSelect: () => sort(false) },
    { label: $t('Sort descending'), hint: $t('Z to A, highest first'), onSelect: () => sort(true) },
    view.sorts?.length ? { label: $t('Remove sort'), onSelect: () => v.patchView({ sorts: null }) } : null,
    { label: $t('Filter by this column…'), icon: icons.filter, onSelect: () => v.filterBy(f) },
    { label: view.group === f.id ? $t('Remove grouping') : $t('Group by this column'), onSelect: () => v.patchView({ group: view.group === f.id ? null : f.id }) },
    i > 0 ? { label: $t('Hide'), onSelect: () => v.patchView({ hidden: [...(view.hidden || []), f.id] }) } : null,
    v.writable ? { sep: true } : null,
    v.writable && f.type === 'link' && f.file && v.reader().there(f) ? { label: $t('Update names shown to others'), hint: $t('People without the other file see the names of its records as of when they were linked'), onSelect: () => { const n = freshenNames(v.ydoc, v.reader()); toast(n ? $t('{n, plural, one {# record} other {# records}} updated.', { n }) : $t('Names are up to date.')) } } : null,
    v.writable ? { label: $t('Insert column after'), onSelect: () => fieldDialog(v, null, f.id) } : null,
    v.writable && f.type === 'lookup' ? null : v.writable && i > 0 ? { label: $t('Delete column'), danger: true, onSelect: async () => { if (await confirmAction({ title: $t('Delete “{name}”?', { name: f.name }), body: $t('Its data is deleted from every record. You can undo this.'), confirm: $t('Delete') })) deleteField(ydoc, t.id, f.id) } } : null
  ].filter(Boolean), { label: f.name })
}
