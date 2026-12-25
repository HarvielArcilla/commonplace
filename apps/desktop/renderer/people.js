// Your contacts, for the rest of the window: who an email address is, a
// sender added in one click, and a picker for whom to send something to.
// Read from every address book you have (the background process does the
// reading; see contacts.js there), kept for a few seconds at a time.

import { $t } from '@commonplace/words'
import { el, dialog, toast, cleanError } from './ui.js'
import { cp } from './state.js'

let cache = null
let cachedAt = 0
const FRESH = 5000

export async function contacts ({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cachedAt < FRESH) return cache
  try { cache = await cp.contacts() } catch { cache = cache || [] }
  cachedAt = Date.now()
  return cache
}
export const forget = () => { cache = null }

const normal = (e) => String(e || '').trim().toLowerCase()

// The contact with this email address, from what was last read (no wait).
export function knownEmail (address) {
  const want = normal(address)
  return want ? (cache || []).find((c) => c.emails.some((e) => normal(e) === want)) || null : null
}

// The contact who is this person on commonplace, from what was last read.
export const knownPerson = (userId) => (userId ? (cache || []).find((c) => c.person?.userId === userId) || null : null)

// Someone you got mail from, into your address book.
export async function addToContacts ({ name, address }) {
  try {
    const res = await cp.addContact({ name: name || '', emails: [{ label: '', value: address }] })
    forget()
    await contacts({ fresh: true })
    if (res.existed) { toast($t('They’re already in your contacts.')); return res }
    toast($t('Added {name} to {book}.', { name: name || address, book: res.book || $t('your contacts') }), { label: $t('Open'), run: async () => (await import('./doc-view.js')).openDocument(res.docId) })
    return res
  } catch (err) { toast(cleanError(err)); return null }
}

// Pick someone from your contacts (with an email address, when asked).
// Resolves to { name, email, person } or null.
export async function pickContact ({ title, body, confirm = $t('Choose'), withEmail = true } = {}) {
  const all = (await contacts({ fresh: true })).filter((c) => !withEmail || c.emails.length)
  if (!all.length) {
    toast(withEmail ? $t('None of your contacts has an email address.') : $t('You have no contacts yet.'), { label: $t('Open Contacts'), run: async () => (await import('./drive-nav.js')).goApp('contacts') })
    return null
  }
  // One row for each address, so someone with two can be reached at either.
  const choices = all.flatMap((c) => (withEmail ? c.emails.map((email) => ({ c, email })) : [{ c, email: c.emails[0] || '' }]))
  let chosen = null
  const list = el('ul', { class: 'pick-list', role: 'listbox', 'aria-label': $t('Contacts') })
  const search = el('input', { type: 'search', class: 'pick-search', placeholder: $t('Search contacts'), 'aria-label': $t('Search contacts'), autocomplete: 'off' })
  const draw = () => {
    const q = search.value.trim().toLowerCase()
    const shown = choices.filter(({ c, email }) => !q || [c.name, c.org, email].some((x) => String(x || '').toLowerCase().includes(q))).slice(0, 200)
    list.replaceChildren(...(shown.length
      ? shown.map((x) => el('li', {
        class: `pick-row${chosen === x ? ' on' : ''}`,
        role: 'option',
        tabindex: '0',
        'aria-selected': String(chosen === x),
        onclick: () => { chosen = x; draw() },
        ondblclick: () => { chosen = x; list.closest('form')?.requestSubmit() },
        onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); chosen = x; list.closest('form')?.requestSubmit() } }
      }, el('span', { class: 'pick-name' }, x.c.name || x.email), el('span', { class: 'pick-sub' }, [x.email, x.c.org].filter(Boolean).join(' · '))))
      : [el('li', { class: 'pick-none' }, $t('No matching contacts.'))]))
  }
  search.addEventListener('input', () => { chosen = null; draw() })
  draw()
  const res = await dialog({ title, body, confirm, fields: [search, list], validate: () => (chosen ? null : $t('Select someone first.')) })
  if (res?.action !== 'confirm' || !chosen) return null
  return { name: chosen.c.name, email: chosen.email, person: chosen.c.person }
}
