// One cell of a table: how each kind of value looks, and how it's changed.

import { $t, locale } from '@commonplace/words'
import { TYPES, fromText, setCell, updateField, addNamed, optionsFrom, COLORS } from '@commonplace/tables/model'
import { text } from '@commonplace/tables/values'
import { coordinates, isPlaced, placeFrom, placeName } from '@commonplace/tables/places'
import { el, svg } from './ui.js'
import { kindIcon } from './icons.js'
import { state, cp, openFile } from './state.js'
import { knownPerson } from './people.js'
import { pickList } from './pick-list.js'
import { cityOf, findCities, loadCities } from './cities.js'

export const me = () => ({ id: state.me.userId, name: state.me.name })
export const optionChip = (o) => el('span', { class: `opt opt-${o.color || 'slate'}` }, o.name)
const initials = (name) => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toLocaleUpperCase()
const personName = (p) => (p.id === state.me.userId ? state.me.name : knownPerson(p.id)?.name || p.name || $t('Someone'))
export const personChip = (p) => el('span', { class: 'cell-person' }, el('span', { class: 'cell-face', 'aria-hidden': 'true' }, initials(personName(p))), personName(p))

// Several things in a cell: the first few, and how many more.
const several = (all, draw, full) => { const n = full ? 60 : 6; return el('span', { class: 'cell-many' }, ...all.slice(0, n).map(draw), all.length > n ? el('span', { class: 'cell-more' }, `+${(all.length - n).toLocaleString(locale())}`) : null) }

// A value as it's seen. full: in the record's own panel, with room.
export function showCell (v, f, value, { full = false } = {}) {
  if (value?.error) return el('span', { class: 'cell-error', title: value.error }, full ? value.error : $t('Error'))
  switch (f.type) {
    case 'check': return el('span', { class: `cell-check${value ? ' on' : ''}`, 'aria-label': value ? $t('Checked') : $t('Unchecked') }, value ? '✓' : '')
    case 'choice': return value ? optionChip(value) : ''
    case 'choices': return several(value, optionChip, full)
    case 'person': case 'by': return several(value, personChip, full)
    case 'link': case 'back': return several(value, (x) => el('button', { type: 'button', class: 'cell-link', title: x.away ? $t('{name}: in a file you don’t have access to', { name: x.name }) : x.gone ? $t('{name}: no longer in its file', { name: x.name }) : x.name, ...(x.away || x.gone ? { 'data-off': '' } : {}), tabindex: '-1', onclick: (e) => { e.stopPropagation(); if (x.file) openFile(x.file, { type: 'record', table: x.table, id: x.id }); else v.openRecord(x.table, x.id) } }, x.name), full)
    case 'file': return several(value, (x) => { const file = state.files.find((y) => y.docId === x.id); const icon = svg(kindIcon(file?.kind || 'file', file?.thumb?.kind)); icon.classList.add(`kind-${file?.kind || 'file'}`); return el('button', { type: 'button', class: 'cell-link', 'data-peek': x.id, tabindex: '-1', onclick: (e) => { e.stopPropagation(); openFile(x.id) } }, icon, file?.title || x.name) }, full)
    case 'place': return value ? el('span', { class: `cell-place${isPlaced(value) ? '' : ' off'}`, title: isPlaced(value) ? coordinates(value) : $t('Location not found yet') }, placeName(value)) : ''
    case 'lookup': return several(value, (x) => showCell(v, x.field, x.value), full)
    case 'url': return value ? el('a', { href: '#', class: 'cell-url', title: value, onclick: (e) => { e.preventDefault(); e.stopPropagation(); cp.openLink(/^[a-z]+:/i.test(value) ? value : `https://${value}`) } }, String(value).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')) : ''
    case 'rating': return value ? el('span', { class: 'cell-rating', 'aria-label': $t('{value} of {max}', { value, max: f.max || 5 }) }, '★'.repeat(value), el('span', {}, '★'.repeat(Math.max(0, (f.max || 5) - value)))) : ''
    case 'number': case 'rollup': return el('span', { class: typeof value === 'number' && !f.each ? 'cell-number' : '' }, text(f, value))
    case 'formula': return el('span', { class: typeof value === 'number' ? 'cell-number' : '' }, text(f, value))
    default: return text(f, value)
  }
}

// (The other side of a link that's kept in another file is changed there.)
export const editable = (f) => !TYPES[f.type]?.made && !(f.type === 'back' && f.file)

// Changing a cell: a box to type in over it, a list beside it, or just a
// click. start: what was typed to begin. done(move): it's finished ('down',
// 'right', or nothing).
export function editCell (v, node, tableId, rec, f, { start = null, done = () => {} } = {}) {
  if (!v.writable || !editable(f)) return
  const { ydoc } = v
  const set = (value) => setCell(ydoc, tableId, rec.id, f.id, value, me())
  const now = v.reader().value(tableId, rec, f)
  const ids = Array.isArray(now) ? now.map((x) => x.id) : []
  // The latest, as several are ticked one after another.
  const toggle = (id, on, make = (x) => x) => {
    const cur = v.reader().value(tableId, v.reader().record(tableId, rec.id), f).map((x) => (f.type === 'person' || f.type === 'file' || f.file ? { id: x.id, name: x.name } : x.id))
    const idOf = (x) => x?.id ?? x
    set(on ? [...cur, make(id)] : cur.filter((x) => idOf(x) !== id))
  }
  const newOption = (name) => { const [o] = optionsFrom([name]); updateField(ydoc, tableId, f.id, { options: [...(f.options || []), { ...o, color: COLORS[(f.options?.length || 0) % COLORS.length] }] }); f = v.reader().field(tableId, f.id); return o.id }
  switch (f.type) {
    case 'check': set(now ? null : true); done(); return
    case 'choice': pickList(node, { items: f.options || [], chosen: now ? [now.id] : [], none: now ? $t('None') : null, onPick: set, create: newOption, onClose: done }); return
    case 'choices': pickList(node, { items: () => v.reader().field(tableId, f.id).options || [], chosen: ids, many: true, onPick: toggle, create: newOption, onClose: done }); return
    case 'person': {
      const people = v.people()
      pickList(node, { items: people, chosen: ids, many: true, placeholder: $t('Find someone…'), onPick: (id, on) => toggle(id, on, () => ({ id, name: people.find((p) => p.id === id)?.name || $t('Someone') })), onClose: done })
      return
    }
    case 'place': {
      loadCities().then(() => pickList(node, {
        items: (q) => findCities(q).map((c) => ({ id: c.id, name: c.name, note: c.where, })),
        none: now ? $t('None') : null,
        placeholder: $t('A town, coordinates or a map link…'),
        createLabel: (n) => { const p = placeFrom(n); return isPlaced(p) ? $t('Use coordinates {coordinates}', { coordinates: coordinates(p) }) : $t('Use “{n}” as text', { n }) },
        create: (n) => placeFrom(n),
        onPick: (id) => { if (id && typeof id === 'string') { const c = cityOf(id); set({ name: `${c.name}, ${c.where}`, lat: c.lat, lon: c.lon }) } else set(id) },
        onClose: done
      }))
      return
    }
    case 'file': {
      const files = (q) => state.files.filter((x) => !x.trashedAt && x.title && x.docId !== v.o.docId && x.title.toLowerCase().includes(q)).sort((a, b) => (b.lastChangeAt || 0) - (a.lastChangeAt || 0)).map((x) => ({ id: x.docId, name: x.title, icon: svg(kindIcon(x.kind, x.thumb?.kind)) }))
      pickList(node, { items: files, chosen: ids, many: true, placeholder: $t('Find a file…'), onPick: (id, on) => toggle(id, on, () => ({ id, name: state.files.find((x) => x.docId === id)?.title || $t('File') })), onClose: done })
      return
    }
    case 'link': case 'back': {
      const one = f.type === 'link' && f.one
      if (f.file) {
        const at = v.reader().there(f)
        const name = (id) => at.r.nameOf(f.table, id) || $t('Untitled')
        const as = (id) => ({ id, name: name(id) })
        pickList(node, {
          items: (q) => (at ? at.r.records(f.table).map((x) => as(x.id)).filter((x) => x.name.toLowerCase().includes(q)) : []),
          chosen: ids,
          many: !one,
          none: ids.length && (one || !at) ? $t('None') : null,
          placeholder: at ? $t('Find in {name}…', { name: at.table.name }) : $t('The linked file isn’t on this computer'),
          onPick: (id, on) => (one || !id ? set(id ? [as(id)] : null) : toggle(id, on, as)),
          onClose: done
        })
        return
      }
      const r = v.reader()
      const name = r.table(f.table)?.name || $t('the other table')
      const items = (q) => v.reader().records(f.table).map((x) => ({ id: x.id, name: v.reader().name(f.table, x) || $t('Untitled') })).filter((x) => x.name.toLowerCase().includes(q))
      pickList(node, {
        items,
        chosen: ids,
        many: !one,
        none: one && ids.length ? $t('None') : null,
        placeholder: $t('Find in {name}…', { name }),
        createLabel: (n) => $t('Add “{n}” to {name}', { n, name }),
        create: (n) => addNamed(ydoc, f.table, n, me()) || undefined,
        onPick: (id, on) => (one ? set(id ? [id] : null) : toggle(id, on)),
        onClose: done
      })
      return
    }
  }
  if (f.type === 'date') {
    const input = el('input', { type: f.time ? 'datetime-local' : 'date', class: 'cell-input', 'aria-label': f.name, value: now ? (f.time && now.length === 10 ? `${now}T09:00` : now.slice(0, f.time ? 16 : 10)) : '' })
    typing(node, input, () => set(input.value || null), done)
    input.showPicker?.()
    return
  }
  const long = f.type === 'note'
  const input = el(long ? 'textarea' : 'input', { class: `cell-input${long ? ' cell-long' : ''}`, 'aria-label': f.name, spellcheck: String(['text', 'note'].includes(f.type)), ...(long ? { rows: 6 } : { type: 'text' }) })
  input.value = start ?? (now == null ? '' : String(now))
  typing(node, input, () => set(fromText(f, input.value)), done, { long, select: start == null && !long })
}

// Puts a box to type in over a cell until it's finished with.
function typing (node, input, save, done, { long = false, select = false } = {}) {
  const was = [...node.childNodes]
  let over = false
  const finish = (keep, move, clicking = false) => {
    if (over) return
    over = true
    document.removeEventListener('mousedown', press, { capture: true })
    if (keep) save()
    node.classList.remove('editing')
    node.replaceChildren(...was)
    if (clicking) window.addEventListener('mouseup', () => setTimeout(() => done()), { once: true })
    else done(move)
  }
  node.classList.add('editing')
  node.replaceChildren(input)
  input.focus()
  if (select) input.select()
  // Leaving by clicking something: drawn again only after the click has landed.
  let pressed = false
  const press = () => { pressed = true }
  document.addEventListener('mousedown', press, { capture: true })
  input.addEventListener('blur', () => finish(true, null, pressed))
  input.addEventListener('mousedown', (e) => e.stopPropagation())
  input.addEventListener('keydown', (e) => {
    e.stopPropagation()
    if (e.key === 'Escape') finish(false)
    else if (e.key === 'Tab') { e.preventDefault(); finish(true, e.shiftKey ? 'left' : 'right') } else if (e.key === 'Enter' && (!long || e.metaKey || e.ctrlKey) && !e.isComposing) { e.preventDefault(); finish(true, 'down') }
  })
}

// A record's name for a card or a heading.
export const nameFor = (v, tableId, rec) => v.reader().name(tableId, rec) || $t('Untitled')
