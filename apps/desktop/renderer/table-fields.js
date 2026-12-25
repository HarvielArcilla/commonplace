// Making and changing a column: what it's called, what it holds, and the
// settings of each kind (a list's choices, the table a link points at, a
// formula). And a table's name.

import { $t, locale } from '@commonplace/words'
import { TYPES, COLORS, readTables, readFields, addField, updateField, addTable, renameTable, deleteTable, optionsFrom, numbered, nextNumber, newId } from '@commonplace/tables/model'
import { HOW, storeFormula, showFormula, formulaReads, text } from '@commonplace/tables/values'
import { el, svg, promptText, confirmAction, toast, cleanError } from './ui.js'
import { icons } from './icons.js'
import { state } from './state.js'
import { linkingHere, tableFiles } from './table-files.js'

export const TYPE_ICON = {
  text: icons.text, note: icons.alignLeft, number: icons.number, check: icons.tick, choice: icons.dropdown, choices: icons.bullets, date: icons.calendar, person: icons.person, place: icons.pin, link: icons.link, file: icons.file,
  url: icons.link, email: icons.at, phone: icons.phone, rating: icons.star, formula: icons.math, lookup: icons.search, rollup: icons.summary, back: icons.link, created: icons.clock, edited: icons.clock, by: icons.person
}
const HINTS = {
  link: $t('Links a record to records in another table, or in this one.'),
  lookup: $t('Shows a column from the linked records.'),
  rollup: $t('Totals, counts or averages a column of the linked records.'),
  formula: $t('Calculated from the other columns.'),
  back: $t('The reverse of a link: records that link here.'),
  choices: $t('For example, tags.'),
  place: $t('A town or city, coordinates or a map link. Shown in map views.'),
  file: $t('Files in your Drive.')
}
const MONEY = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'CNY', 'INR', 'CHF', 'SEK', 'NOK', 'DKK', 'BRL', 'MXN', 'ZAR', 'KRW', 'SGD', 'NZD']

const select = (label, options, value, onchange) => el('label', { class: 'field' }, label, el('select', { onchange: (e) => onchange(e.target.value) }, ...options.map(([id, name]) => el('option', { value: id, selected: String(id) === String(value ?? '') || null }, name))))
const tickbox = (label, on, onchange) => el('label', { class: 'check-row' }, el('input', { type: 'checkbox', checked: on || null, onchange: (e) => onchange(e.target.checked) }), label)

// field: the one to change, or null for a new one after `after`.
export async function fieldDialog (v, field = null, after = undefined) {
  const { ydoc, table: t } = v
  if (!field) await v.beside.look(await linkingHere(v.o.docId))
  const main = field && readFields(ydoc, t.id)[0].id === field.id
  const d = { ...(field || { type: 'text', name: '' }) }
  const others = readTables(ydoc)
  const fields = readFields(ydoc, t.id)
  const links = fields.filter((f) => ['link', 'back'].includes(f.type) && f.id !== field?.id)
  // Links to this table that don't show here yet.
  const pointing = others.flatMap((o) => readFields(ydoc, o.id).filter((f) => f.type === 'link' && f.table === t.id && !fields.some((x) => x.type === 'back' && x.field === f.id)).map((f) => ({ table: o.id, field: f.id, name: `${o.name}, ${f.name}` })))
  const kinds = Object.keys(TYPES).filter((k) => k === field?.type || !(main && ['check', 'choices', 'person', 'place', 'link', 'file', 'back', 'lookup', 'rollup', 'created', 'edited', 'by', 'rating', 'note'].includes(k)))
    .filter((k) => k === field?.type || ((k !== 'lookup' && k !== 'rollup') || links.length) && (k !== 'back' || pointing.length))
  // What a link's records have to show.
  const columnsOf = (link) => (link ? v.reader().there(link)?.table.fields || [] : [])
  // Tables in other files that link to this one, and so can show here.
  const far = [...v.beside.docs].flatMap(([file, { ydoc: doc }]) => (doc ? readTables(doc).flatMap((o) => readFields(doc, o.id).filter((f) => f.type === 'link' && f.file === v.o.docId && f.table === t.id && !fields.some((x) => x.type === 'back' && x.field === f.id)).map((f) => ({ file, table: o.id, field: f.id, name: `${titleOf(file)}: ${o.name}, ${f.name}` }))) : []))
  pointing.push(...far)
  let source = d.type === 'formula' ? showFormula(d.code, fields) : ''
  let back = ''
  let backOn = !field

  const name = el('input', { type: 'text', value: d.name, placeholder: $t('Name'), maxlength: '80', spellcheck: 'false', oninput: (e) => { d.name = e.target.value } })
  const settings = el('div', { class: 'fd-settings' })
  const error = el('p', { class: 'error', role: 'alert' })
  const pick = el('div', { class: 'fd-kinds', role: 'radiogroup', 'aria-label': $t('Column type') }, ...kinds.map((k) => el('button', { type: 'button', class: 'fd-kind', role: 'radio', 'data-kind': k, onclick: () => { d.type = k; draw() } }, svg(TYPE_ICON[k]), TYPES[k].name)))

  const parts = {
    number: () => [...(d.each ? [] : numberParts()), ...countParts()],
    rollup () {
      const link = links.find((f) => f.id === (d.link ||= links[0]?.id))
      const of = columnsOf(link)
      d.how ||= 'count'
      if (!of.some((f) => f.id === d.of)) d.of = of[0]?.id
      return [
        select($t('Linked records from'), links.map((f) => [f.id, f.name]), d.link, (x) => { d.link = x; draw() }),
        select($t('Show'), Object.entries(HOW), d.how, (x) => { d.how = x; draw() }),
        d.how === 'count' ? null : select($t('Column to summarize'), of.map((f) => [f.id, f.name]), d.of, (x) => { d.of = x }),
        ...(['sum', 'average', 'min', 'max'].includes(d.how) ? numberParts() : [])
      ]
    },
    lookup () {
      const link = links.find((f) => f.id === (d.link ||= links[0]?.id))
      const of = columnsOf(link)
      if (!of.some((f) => f.id === d.of)) d.of = of[1]?.id || of[0]?.id
      return [select($t('Linked records from'), links.map((f) => [f.id, f.name]), d.link, (x) => { d.link = x; draw() }), select($t('Column to show'), of.map((f) => [f.id, f.name]), d.of, (x) => { d.of = x })]
    },
    choice: optionParts,
    choices: optionParts,
    date: () => [tickbox($t('Include time'), d.time, (on) => { d.time = on })],
    rating: () => [select($t('Maximum'), [3, 4, 5, 6, 7, 8, 9, 10].map((n) => [n, n]), d.max || 5, (x) => { d.max = Number(x) })],
    link () {
      if (field?.type === 'link') return [el('p', { class: 'field-note' }, d.file ? $t('Links to {name} in “{titleOf}”.', { name: v.reader().there(d)?.table.name || $t('a table'), titleOf: titleOf(d.file) }) : $t('To {name}.', { name: others.find((o) => o.id === d.table)?.name || $t('a deleted table') })), tickbox($t('Limit to one'), d.one, (on) => { d.one = on })]
      d.table ||= others.find((o) => o.id !== t.id)?.id || t.id
      const other = el('input', { type: 'text', value: back || t.name, 'aria-label': $t('Name in the other table'), oninput: (e) => { back = e.target.value } })
      other.hidden = !backOn
      const files = tableFiles(v.o.docId)
      const there = d.file && v.beside.docs.get(d.file)?.ydoc
      const toFile = (id) => { d.file = id || undefined; d.table = undefined; if (!id) { draw(); return } v.beside.look([id]).then(() => { if (d.file === id) draw() }) }
      if (there && !readTables(there).some((o) => o.id === d.table)) d.table = readTables(there)[0]?.id
      if (d.file) {
        return [
          select($t('File'), [['', $t('This file')], ...files.map((f) => [f.docId, f.title || $t('Untitled')])], d.file, toFile),
          there ? select($t('Link to records in'), readTables(there).map((o) => [o.id, o.name]), d.table, (x) => { d.table = x }) : el('p', { class: 'field-note' }, $t('Loading…')),
          tickbox($t('Limit to one'), d.one, (on) => { d.one = on }),
          el('p', { class: 'field-note' }, $t('People who have this file but not “{titleOf}” see only the names of the linked records, as they were when linked.', { titleOf: titleOf(d.file) }))
        ]
      }
      return [
        files.length ? select($t('File'), [['', $t('This file')], ...files.map((f) => [f.docId, f.title || $t('Untitled')])], '', toFile) : null,
        select($t('Link to records in'), [...others.map((o) => [o.id, o.id === t.id ? $t('{name} (this table)', { name: o.name }) : o.name]), ['new', $t('A new table…')]], d.table, (x) => { d.table = x }),
        tickbox($t('Limit to one'), d.one, (on) => { d.one = on }),
        field ? null : tickbox($t('Also show it there, as'), backOn, (on) => { backOn = on; other.hidden = !on }),
        field ? null : el('div', { class: 'field fd-back' }, other)
      ]
    },
    back () {
      if (field) return [el('p', { class: 'field-note' }, HINTS.back)]
      const id = (x) => `${x.table}|${x.field}`
      if (!pointing.some((x) => x.field === d.field)) Object.assign(d, { file: pointing[0].file, table: pointing[0].table, field: pointing[0].field })
      return [select($t('Records linking here from'), pointing.map((x) => [id(x), x.name]), `${d.table}|${d.field}`, (x) => { [d.table, d.field] = x.split('|'); d.file = pointing.find((p) => p.field === d.field)?.file })]
    },
    formula () {
      const box = el('textarea', { rows: '3', spellcheck: 'false', placeholder: $t('{Price} * {How many}'), 'aria-label': $t('Formula'), oninput: () => { source = box.value; tryIt() } })
      box.value = source
      const says = el('p', { class: 'field-note fd-try' })
      const tryIt = () => { says.textContent = trial() }
      const add = (f) => { box.setRangeText(`{${f.name}}`, box.selectionStart, box.selectionEnd, 'end'); source = box.value; box.focus(); tryIt() }
      setTimeout(tryIt, 0)
      return [
        el('label', { class: 'field' }, $t('Formula'), box),
        el('div', { class: 'fd-columns' }, ...fields.filter((f) => f.id !== field?.id).map((f) => el('button', { type: 'button', class: 'opt opt-slate', onclick: () => add(f) }, f.name))),
        says,
        ...numberParts([['date', $t('Date')]]),
        el('p', { class: 'field-note' }, $t('Uses the same functions as commonSheets: IF, ROUND, TODAY, CONCAT, DATEDIF and others.'))
      ]
    }
  }
  // What the formula comes to for the first record.
  function trial () {
    if (!source.trim()) return ''
    const code = storeFormula(source, fields)
    const missing = [...source.matchAll(/\{([^{}]+)\}/g)].map((m) => m[1].trim()).find((n) => !fields.some((f) => f.name.toLowerCase() === n.toLowerCase()))
    if (missing) return $t('There’s no column named {missing}.', { missing })
    if (!formulaReads(code)) return $t('This formula is incomplete or contains an error.')
    const r = v.reader()
    const rec = v.look().rows[0]
    if (!rec) return ''
    const x = r.value(t.id, rec, { ...d, id: '~try', type: 'formula', code })
    return x?.error || $t('Result for {name}: {text}', { name: r.name(t.id, rec) || $t('the first record'), text: text({ ...d, type: 'formula' }, x) || $t('(empty)') })
  }
  function numberParts (more = []) {
    return [
      select($t('Format'), [['', $t('Number')], ['money', $t('Currency')], ['percent', $t('Percent')], ...more], d.format || '', (x) => { d.format = x || null; draw() }),
      d.format === 'money' ? select($t('Currency'), MONEY.map((m) => [m, m]), d.currency || 'USD', (x) => { d.currency = x }) : null,
      d.format === 'date' ? null : select($t('Decimal places'), [['', $t('Automatic')], ...[0, 1, 2, 3, 4].map((n) => [n, n])], d.decimals ?? '', (x) => { d.decimals = x === '' ? null : Number(x) })
    ]
  }
  // A column that numbers records: INV-0001, INV-0002.
  function countParts () {
    const says = el('p', { class: 'field-note' })
    const draw2 = () => { says.textContent = $t('The next number is {numbered}. If two people add a record at the same time while offline, both are flagged so that one can be changed.', { numbered: numbered(d, field?.each ? nextNumber(ydoc, t.id, field.id) : d.each.from || 1) }) }
    const box = (label, attrs, set) => el('label', { class: 'field' }, label, el('input', { ...attrs, oninput: (e) => { d.each = { ...d.each, ...set(e.target.value) }; draw2() } }))
    if (d.each) draw2()
    return [
      tickbox($t('Number new records automatically'), Boolean(d.each), (on) => { d.each = on ? { prefix: '', digits: 4 } : null; draw() }),
      ...(d.each ? [box($t('Prefix'), { type: 'text', value: d.each.prefix || '', placeholder: 'INV-', maxlength: '20' }, (x) => ({ prefix: x })), box($t('Minimum digits'), { type: 'number', value: d.each.digits || 0, min: 0, max: 12 }, (x) => ({ digits: Math.max(0, Math.min(12, Math.round(Number(x)) || 0)) })), box($t('Start at'), { type: 'number', value: d.each.from || 1, min: 1 }, (x) => ({ from: Math.max(1, Math.round(Number(x)) || 1) })), says] : [])
    ]
  }
  function optionParts () {
    d.options = (d.options || []).map((o) => ({ ...o }))
    const box = el('div', { class: 'fd-options' })
    const add = () => { d.options.push({ id: newId(), name: '', color: COLORS[d.options.length % COLORS.length] }); drawOptions(); box.querySelectorAll('input')[d.options.length - 1].focus() }
    const drawOptions = () => box.replaceChildren(...d.options.map((o, i) => el('div', { class: 'fd-option' },
      el('button', { type: 'button', class: `opt-dot opt-${o.color}`, title: $t('Change color'), 'aria-label': $t('Color: {color}', { color: o.color }), onclick: () => { o.color = COLORS[(COLORS.indexOf(o.color) + 1) % COLORS.length]; drawOptions() } }),
      el('input', { type: 'text', value: o.name, 'aria-label': $t('Option {i}', { i: i + 1 }), maxlength: '80', oninput: (e) => { o.name = e.target.value }, onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); add() } } }),
      el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Move up'), disabled: i === 0 || null, onclick: () => { d.options.splice(i - 1, 0, ...d.options.splice(i, 1)); drawOptions() } }, svg(icons.up)),
      el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Remove {name}', { name: o.name }), onclick: () => { d.options.splice(i, 1); drawOptions() } }, svg(icons.trash)))),
    el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: add }, $t('Add option')))
    if (!field && !d.options.length) d.options = optionsFrom(['', ''])
    drawOptions()
    return [box]
  }

  const draw = () => {
    error.textContent = ''
    for (const b of pick.children) b.setAttribute('aria-checked', String(b.dataset.kind === d.type))
    settings.replaceChildren(...[HINTS[d.type] && d.type !== 'back' ? el('p', { class: 'field-note' }, HINTS[d.type]) : null, ...(parts[d.type]?.() || [])].filter(Boolean))
  }
  const save = () => {
    try {
      if (d.type === 'formula') {
        const code = storeFormula(source, fields)
        if (!source.trim() || code.includes('#REF!') || !formulaReads(code)) { error.textContent = source.trim() ? trial() : $t('Enter a formula first.'); return }
        d.code = code
      }
      if (d.options) d.options = d.options.filter((o) => o.name.trim()).map((o) => ({ ...o, name: o.name.trim() }))
      if (d.type === 'link' && d.file && !d.table) { error.textContent = $t('That file hasn’t loaded yet.'); return }
      const { id, order, ...rest } = d
      if (!['link', 'back'].includes(rest.type)) delete rest.file
      rest.name = d.name.trim() || TYPES[d.type].name
      let made = field?.id
      ydoc.transact(() => {
        if (rest.type === 'link' && rest.table === 'new') rest.table = addTable(ydoc, { name: rest.name, fields: [{ name: $t('Name'), type: 'text' }] })
        if (field) updateField(ydoc, t.id, field.id, rest)
        else made = addField(ydoc, t.id, { ...rest, after, back: rest.type === 'link' && backOn ? back.trim() || t.name : null })
      }, 'local')
      box.close()
      v.shown?.(made)
    } catch (err) { error.textContent = cleanError(err) }
  }
  const form = el('form', { method: 'dialog', novalidate: true, onsubmit: (e) => { e.preventDefault(); save() } },
    el('h2', {}, field ? $t('Edit column') : $t('New column')),
    el('label', { class: 'field' }, $t('Name'), name), pick, settings, error,
    el('div', { class: 'dialog-actions' }, el('span', { class: 'spacer' }), el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => box.close() }, $t('Cancel')), el('button', { type: 'submit', class: 'btn btn-primary' }, field ? $t('Save') : $t('Add'))))
  const box = el('dialog', { class: 'dialog dialog-wide' }, form)
  box.addEventListener('close', () => box.remove())
  document.body.append(box)
  draw()
  box.showModal()
  name.focus()
  if (field) name.select()
}

const titleOf = (docId) => state.files.find((f) => f.docId === docId)?.title || $t('another file')

// ---- the tables themselves ------------------------------------------------------------

export async function nameTable (v, t = null) {
  const name = await promptText({ title: t ? $t('Rename this table') : $t('New table'), label: $t('Name'), value: t?.name || '', confirm: t ? $t('Rename') : $t('Add'), placeholder: $t('Customers') })
  if (!name) return
  if (t) renameTable(v.ydoc, t.id, name)
  else v.goTable(addTable(v.ydoc, { name, records: 3 }))
}

export async function removeTable (v, t) {
  const n = v.reader().records(t.id).length
  if (!await confirmAction({ title: $t('Delete “{name}”?', { name: t.name }), body: $t('Its {n, plural, one {one record is deleted} other {{n2} records are deleted}} and links to them from other tables are deleted too. You can undo this.', { n, n2: n.toLocaleString(locale()) }), confirm: $t('Delete') })) return
  try { deleteTable(v.ydoc, t.id) } catch (err) { toast(cleanError(err)) }
}
