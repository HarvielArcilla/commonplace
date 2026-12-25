// One record, with all of its columns, beside the table it's in.

import { TYPES } from '@commonplace/tables/model'
import { isEmpty } from '@commonplace/tables/values'
import { el, svg, ago } from './ui.js'
import { icons } from './icons.js'
import { showCell, editCell, editable, nameFor } from './table-cells.js'
import { fieldDialog, TYPE_ICON } from './table-fields.js'
import { recordMenu } from './table-grid.js'

export function drawRecord (v) {
  const r = v.reader()
  const tableId = v.openTable
  const t = r.table(tableId)
  const rec = t && r.record(tableId, v.open)
  v.panel.hidden = !rec
  if (!rec) { v.open = null; v.panel.replaceChildren(); return }
  const { rows } = tableId === v.table.id ? v.look() : { rows: [] }
  const at = rows.findIndex((x) => x.id === rec.id)
  const step = (n) => el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': n < 0 ? 'The one before' : 'The next one', disabled: at < 0 || !rows[at + n] || null, onclick: () => v.openRecord(tableId, rows[at + n].id) }, svg(n < 0 ? icons.up : icons.down))
  const scroll = v.panel.scrollTop
  const line = (f, i) => {
    const value = r.value(tableId, rec, f)
    const can = v.writable && editable(f)
    const box = el('div', {
      class: `tr-value tg-${f.type}${i === 0 ? ' tr-name' : ''}${can ? ' can' : ''}`,
      tabindex: can ? '0' : null,
      role: can ? 'button' : null,
      'aria-label': can ? `${f.name}: change it` : null,
      onclick: () => { if (can && !box.classList.contains('editing')) edit() },
      onkeydown: (e) => { if (e.target === box && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); edit() } }
    }, i === 0 ? (isEmpty(value) ? el('span', { class: 'tr-empty' }, 'Untitled') : showCell(v, f, value, { full: true })) : isEmpty(value) && f.type !== 'check' ? el('span', { class: 'tr-empty' }, can ? 'Empty' : '') : showCell(v, f, value, { full: true }))
    const edit = () => { v.editing = true; editCell(v, box, tableId, rec, f, { done: (move) => { v.editing = false; v.render(); if (move === 'right') v.panel.querySelectorAll('.tr-value.can')[[...v.panel.querySelectorAll('.tr-value')].filter((x) => x.classList.contains('can')).findIndex((x) => x.dataset.field === f.id) + 1]?.focus() } }) }
    box.dataset.field = f.id
    if (v.isDouble?.(tableId, f, rec.id)) { box.classList.add('tg-double'); box.title = 'Another record has this number too. Change one of them.' }
    return i === 0 ? box : el('div', { class: 'tr-line' }, el('div', { class: 'tr-label', title: TYPES[f.type].name }, svg(TYPE_ICON[f.type]), el('span', {}, f.name)), box)
  }
  v.panel.replaceChildren(
    el('div', { class: 'tr-head' }, el('span', { class: 'tr-table' }, t.name), step(-1), step(1),
      tableId === v.table.id ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': 'More', onclick: (e) => recordMenu(v, e.currentTarget, rec) }, svg(icons.more)) : null,
      el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': 'Close', onclick: () => v.openRecord(null) }, '×')),
    ...t.fields.map(line),
    v.writable && tableId === v.table.id ? el('button', { type: 'button', class: 'btn btn-quiet btn-small tr-add', onclick: () => fieldDialog(v) }, '+ Column') : '',
    el('p', { class: 'tr-when' }, `Added ${ago(rec['~at'])}${rec['~by'] ? ` by ${rec['~by'].name}` : ''}${rec['~edited'] ? `, changed ${ago(rec['~edited'])}${rec['~editor'] ? ` by ${rec['~editor'].name}` : ''}` : ''}`))
  v.panel.setAttribute('aria-label', nameFor(v, tableId, rec))
  v.panel.scrollTop = scroll
}
