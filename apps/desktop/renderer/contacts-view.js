// commonContacts: an address book, shared like any file. People on the
// left, the one you picked on the right, edited in place; the margin sorts
// them (everyone, who's on commonplace, by company). .vcf in by uploading
// or importing one, out from Export.

import { $t, locale, within } from '@commonplace/words'
import { allContacts, readContact, addContact, updateContact, deleteContacts, displayName, CONTACTS } from '@commonplace/contacts/model'
import * as Y from 'yjs'
import { META } from '@commonplace/core/container'
import { $, el, svg, toast, confirmAction } from './ui.js'
import { icons } from './icons.js'
import { cp } from './state.js'
import { setToolbar } from './toolbar.js'

const LABELS = { emails: ['', 'home', 'work', 'other'], phones: ['', 'mobile', 'home', 'work', 'main', 'fax', 'other'] }
const LABEL_NAMES = { '': $t('Label'), home: $t('Home'), work: $t('Work'), other: $t('Other'), mobile: $t('Mobile'), main: $t('Main'), fax: $t('Fax') }

export function mountContacts (o) {
  const v = { o, writable: true, picked: null, query: '', only: 'all' }
  v.search = el('input', { type: 'search', class: 'contacts-search', placeholder: $t('Search people'), 'aria-label': $t('Search people'), oninput: () => { v.query = v.search.value; drawList(v) } })
  v.list = el('ul', { class: 'contacts-list', role: 'listbox', 'aria-label': $t('People') })
  v.detail = el('section', { class: 'contact-card', 'aria-live': 'polite' })
  v.add = el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('New contact'), title: $t('New contact'), onclick: () => newContact(v) }, svg(icons.plus))
  v.root = el('div', { class: 'contacts-app' }, el('div', { class: 'contacts-side' }, el('div', { class: 'contacts-top' }, v.search, v.add), v.list), v.detail)
  v.margin = el('nav', { class: 'contacts-nav', 'aria-label': $t('People') })
  $('#desk').replaceChildren(v.root)
  drawToolbar(v)

  const map = o.ydoc.getMap(CONTACTS)
  const changed = (events, tr) => {
    drawList(v)
    drawMargin(v)
    // (Someone else's edit to the open contact: shown, unless you're typing in it.)
    if (!tr.local && !v.detail.contains(document.activeElement)) drawDetail(v)
    else if (v.picked && !map.has(v.picked)) drawDetail(v)
    const face = v.detail.querySelector('.contact-initials.big')
    if (face && map.has(v.picked)) face.textContent = initials(displayName(readContact(o.ydoc, v.picked)))
  }
  map.observeDeep(changed)
  v.picked = allContacts(o.ydoc)[0]?.id || null
  drawList(v)
  drawDetail(v)
  loadPeople(v).then(() => { if (!v.detail.contains(document.activeElement)) drawDetail(v) })

  return {
    focus: () => v.search.focus(),
    margin: { get element () { return drawMargin(v) } },
    setEditable (writable) { if (writable !== v.writable) { v.writable = writable; drawToolbar(v); drawDetail(v) } },
    notes () {
      const n = map.size
      return n ? [{ text: $t('{n} {n2, plural, one {person} other {people}}', { n: n.toLocaleString(locale()), n2: n }) }] : []
    },
    // An old version: the same list and card, of the people as they were.
    preview (update) {
      const ydoc = new Y.Doc()
      Y.applyUpdate(ydoc, update)
      const old = { ...v, o: { ...o, ydoc }, writable: false, only: 'all', query: '', picked: allContacts(ydoc)[0]?.id || null, list: el('ul', { class: 'contacts-list', role: 'listbox', 'aria-label': $t('People') }), detail: el('section', { class: 'contact-card' }) }
      const root = el('div', { class: 'contacts-app' }, el('div', { class: 'contacts-side' }, old.list), old.detail)
      v.root.replaceWith(root)
      drawList(old)
      drawDetail(old)
      return { title: ydoc.getMap(META).get('title') || '', close () { root.replaceWith(v.root); ydoc.destroy() } }
    },
    async exportPayload () { return { payload: {} } },
    exportFormats: { vcf: $t('Contacts (.vcf)') },
    exportHints: { vcf: $t('Opens in Apple Contacts, Google Contacts, Outlook and phones') },
    comments: false,
    destroy () { map.unobserveDeep(changed) }
  }
}

function drawToolbar (v) {
  setToolbar([])
  v.add.hidden = !v.writable
}

function newContact (v) {
  v.only = 'all'
  v.query = v.search.value = ''
  v.picked = addContact(v.o.ydoc, { name: '' })
  drawList(v)
  drawMargin(v)
  drawDetail(v)
  v.detail.querySelector('.contact-name')?.focus()
}

// Who the margin and the search leave showing.
function shown (v) {
  const q = v.query.trim().toLowerCase()
  return allContacts(v.o.ydoc).filter((c) => {
    if (v.only === 'here' && !c.person) return false
    if (v.only.startsWith('org:') && (c.org || '') !== v.only.slice(4)) return false
    if (!q) return true
    return [c.name, c.org, c.title, c.notes, c.person?.name, ...(c.emails || []).map((e) => e.value), ...(c.phones || []).map((p) => p.value)].some((x) => String(x || '').toLowerCase().includes(q))
  })
}

function drawList (v) {
  const people = shown(v)
  if (!people.length) {
    v.list.replaceChildren(el('li', { class: 'contacts-empty' }, v.query ? $t('No matching contacts.') : allContacts(v.o.ydoc).length ? $t('No contacts here.') : $t('No contacts yet. Add one, or import a .vcf file from your phone or mail app.')))
    return
  }
  let letter = null
  const rows = []
  for (const c of people) {
    const name = displayName(c)
    const first = (name[0] || '#').toLocaleUpperCase()
    const l = /\p{L}/u.test(first) ? first : '#'
    if (l !== letter && !v.query) { letter = l; rows.push(el('li', { class: 'contacts-letter', role: 'presentation' }, l)) }
    const sub = c.org || c.emails?.[0]?.value || c.phones?.[0]?.value || ''
    rows.push(el('li', {
      class: `contact-row${c.id === v.picked ? ' on' : ''}`,
      role: 'option',
      tabindex: '0',
      'aria-selected': String(c.id === v.picked),
      onclick: () => pick(v, c.id),
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(v, c.id) } }
    },
    el('span', { class: 'contact-initials', 'aria-hidden': 'true' }, initials(name)),
    el('span', { class: 'contact-row-text' }, el('span', { class: 'contact-row-name' }, c.name ? name : el('em', {}, name)), sub ? el('span', { class: 'contact-row-sub' }, sub) : null),
    c.person ? el('span', { class: 'contact-here', title: $t('On commonplace as {name}', { name: c.person.name || $t('someone') }) }, 'c.') : null))
  }
  v.list.replaceChildren(...rows)
}

function pick (v, id) {
  v.picked = id
  drawList(v)
  drawDetail(v)
}

const initials = (name) => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toLocaleUpperCase() || '?'

// The margin: everyone, who's on commonplace, and each company.
function drawMargin (v) {
  const all = allContacts(v.o.ydoc)
  const orgs = new Map()
  for (const c of all) if (c.org) orgs.set(c.org, (orgs.get(c.org) || 0) + 1)
  const pickOnly = (key) => { v.only = v.only === key && key !== 'all' ? 'all' : key; drawList(v); drawMargin(v) }
  const row = (key, label, n) => el('li', {},
    el('button', { type: 'button', class: 'nav-row', 'aria-pressed': v.only === key ? 'true' : null, title: label, onclick: () => pickOnly(key) },
      el('span', { class: 'nav-row-label' }, label), el('span', { class: 'nav-row-count' }, String(n))))
  const group = (title, items) => el('section', { class: 'nav-group' }, el('p', { class: 'margin-heading' }, title), el('ul', {}, ...items))
  const here = all.filter((c) => c.person).length
  v.margin.replaceChildren(...[
    group($t('People'), [row('all', $t('Everyone'), all.length), here ? row('here', $t('On commonplace'), here) : null].filter(Boolean)),
    orgs.size ? group($t('Companies'), [...orgs.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(0, 60).map(([org, n]) => row(`org:${org}`, org, n))) : null
  ].filter(Boolean))
  return v.margin
}

// People you share files and folders with: who a contact can be on
// commonplace (read by the background process, which sees them all).
async function loadPeople (v) {
  try { v.people = await cp.knownPeople() } catch { v.people = [] }
}

function drawDetail (v) {
  const c = v.picked ? readContact(v.o.ydoc, v.picked) : null
  if (!c) {
    v.picked = null
    v.detail.replaceChildren(el('div', { class: 'contact-none' }, el('p', {}, allContacts(v.o.ydoc).length ? $t('Select a contact to see its details.') : $t('An address book you can share like any file. commonMail, invitations and task boards use it.')), v.writable ? el('button', { type: 'button', class: 'btn', onclick: () => newContact(v) }, $t('New contact')) : null))
    return
  }
  const ro = !v.writable
  const save = (patch) => updateContact(v.o.ydoc, c.id, patch)
  // A field saved a moment after you stop typing, and when you leave it.
  const field = (key, attrs = {}, tag = 'input') => {
    let wait = 0
    const input = el(tag, { ...attrs, value: tag === 'input' ? c[key] || '' : undefined, disabled: ro || null, oninput: () => { clearTimeout(wait); wait = setTimeout(() => save({ [key]: input.value }), 400) }, onchange: () => { clearTimeout(wait); save({ [key]: input.value }) } })
    if (tag === 'textarea') input.value = c[key] || ''
    return input
  }

  // Emails and phones: each a label and a value, any number of them.
  const listOf = (key, kind, placeholder) => {
    const items = (c[key] || []).map((x) => ({ ...x }))
    const box = el('div', { class: 'contact-multi' })
    const commit = () => save({ [key]: items.filter((x) => x.value.trim()) })
    const draw = () => {
      box.replaceChildren(...items.map((x, i) => el('div', { class: 'contact-multi-row' },
        el('select', { class: 'contact-label', 'aria-label': $t('{kind} label', { kind }), disabled: ro || null, onchange: (e) => { x.label = e.target.value; commit() } },
          ...LABELS[key].map((l) => el('option', { value: l, selected: l === x.label || null }, LABEL_NAMES[l]))),
        el('input', { type: key === 'emails' ? 'email' : 'tel', value: x.value, placeholder, 'aria-label': kind, disabled: ro || null, onchange: (e) => { x.value = e.target.value.trim(); commit() } }),
        key === 'emails' && x.value ? el('button', { type: 'button', class: 'btn btn-quiet btn-small', title: $t('Write to {value}', { value: x.value }), onclick: () => cp.openLink(`mailto:${x.value}`) }, $t('Write')) : null,
        ro ? null : el('button', { type: 'button', class: 'btn btn-quiet btn-small', 'aria-label': $t('Remove this {kind}', { kind: within(kind) }), onclick: () => { items.splice(i, 1); commit(); draw() } }, $t('Remove')))),
      ro ? '' : el('button', { type: 'button', class: 'btn btn-quiet btn-small contact-add', onclick: () => { items.push({ label: '', value: '' }); draw(); box.querySelectorAll('input')[items.length - 1]?.focus() } }, $t('Add {kind}', { kind: within(kind) })))
    }
    draw()
    return box
  }

  // Who they are on commonplace (so boards can give them tasks).
  const people = v.people || []
  const here = el('select', {
    class: 'tool-select',
    disabled: ro || null,
    'aria-label': $t('commonplace account'),
    onchange: (e) => { const p = people.find((x) => x.userId === e.target.value); save({ person: p || null }) }
  },
  el('option', { value: '' }, people.length ? $t('Not linked') : $t('You don’t share with anyone yet')),
  ...(c.person && !people.some((p) => p.userId === c.person.userId) ? [el('option', { value: c.person.userId, selected: true }, c.person.name || $t('Someone'))] : []),
  ...people.map((p) => el('option', { value: p.userId, selected: p.userId === c.person?.userId || null }, p.name)))

  const row = (label, control, hint) => el('div', { class: 'contact-field' }, el('span', { class: 'contact-field-label' }, label), el('div', {}, control, hint ? el('p', { class: 'contact-hint' }, hint) : null))
  v.detail.replaceChildren(
    el('header', { class: 'contact-head' },
      el('span', { class: 'contact-initials big', 'aria-hidden': 'true' }, initials(displayName(c))),
      el('div', { class: 'contact-head-text' },
        field('name', { class: 'contact-name', placeholder: $t('Name'), 'aria-label': $t('Name'), maxlength: '200' }),
        el('div', { class: 'contact-sub' },
          field('title', { placeholder: $t('Title'), 'aria-label': $t('Title'), maxlength: '200' }),
          field('org', { placeholder: $t('Company'), 'aria-label': $t('Company'), maxlength: '200' })))),
    row($t('Email'), listOf('emails', $t('Email'), 'name@example.com')),
    row($t('Phone'), listOf('phones', $t('Phone'), '+1 555 0100')),
    row($t('Address'), field('address', { rows: '3', placeholder: $t('Street, city, country'), 'aria-label': $t('Address') }, 'textarea')),
    row($t('Birthday'), field('birthday', { type: 'text', placeholder: 'YYYY-MM-DD', 'aria-label': $t('Birthday'), pattern: '(\\d{4}|-)-\\d{2}-\\d{2}', maxlength: '10' })),
    row($t('Website'), field('website', { type: 'url', placeholder: 'https://', 'aria-label': $t('Website') })),
    row($t('On commonplace'), here, $t('Link contacts to people you share files with to assign them work in projects.')),
    row($t('Notes'), field('notes', { rows: '4', 'aria-label': $t('Notes') }, 'textarea')),
    ro ? null : el('footer', { class: 'contact-foot' },
      el('button', {
        type: 'button',
        class: 'btn btn-quiet btn-danger',
        onclick: async () => {
          if (!(await confirmAction({ title: $t('Delete {displayName}?', { displayName: displayName(c) }), body: $t('This contact is removed for everyone who uses this address book. It remains in the history.'), confirm: $t('Delete') }))) return
          deleteContacts(v.o.ydoc, [c.id])
          v.picked = shown(v)[0]?.id || null
          drawList(v)
          drawDetail(v)
          toast($t('Contact deleted'))
        }
      }, $t('Delete contact'))))
}
