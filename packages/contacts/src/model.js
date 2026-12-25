// An address book, shared like any file: people, with their email
// addresses, phone numbers, where they work and the rest, and (when they're
// on commonplace too) which person they are, so tasks can be given to them
// and invites sent. No DOM code.
//
//   ydoc.getMap('contacts')   id -> Y.Map {
//     name, org, title, birthday ('YYYY-MM-DD' or '--MM-DD'), website,
//     address, notes:  strings
//     emails, phones:  [{ label, value }]
//     person:          { userId, name } or null (them, on commonplace)
//     addedAt:         ms
//   }
//
// Each contact is its own map, and each field its own entry, so two people
// editing different contacts, or different fields of one, never collide.

import { $t } from '@commonplace/words'
import { mapAt, mapsIn } from '@commonplace/core/maps'
import { newId } from '@commonplace/core/ids'
import * as Y from 'yjs'

export const CONTACTS = 'contacts'
export const FIELDS = ['name', 'org', 'title', 'birthday', 'website', 'address', 'notes']
export const LISTS = ['emails', 'phones']
export const MAX_CONTACTS = 20000
const MAX_TEXT = 4000

export const contactsMap = (ydoc) => ydoc.getMap(CONTACTS)
export function initContacts () {}

const text = (v, max = MAX_TEXT) => String(v ?? '').slice(0, max)
const list = (v) => (Array.isArray(v) ? v : [])
  .map((x) => (typeof x === 'string' ? { label: '', value: x } : { label: text(x?.label, 40), value: text(x?.value, 320).trim() }))
  .filter((x) => x.value)
  .slice(0, 20)
const personOf = (p) => (p && typeof p.userId === 'string' && p.userId ? { userId: p.userId.slice(0, 128), name: text(p.name, 200) } : null)

function clean (fields) {
  const out = {}
  for (const k of FIELDS) if (k in fields) out[k] = text(fields[k]).trim()
  for (const k of LISTS) if (k in fields) out[k] = list(fields[k])
  if ('person' in fields) out.person = personOf(fields.person)
  return out
}

export function addContact (ydoc, fields = {}) {
  const map = contactsMap(ydoc)
  if (map.size >= MAX_CONTACTS) throw new Error($t('This address book is full.'))
  const id = newId()
  ydoc.transact(() => {
    const c = new Y.Map()
    map.set(id, c)
    for (const [k, v] of Object.entries({ name: '', emails: [], phones: [], ...clean(fields), addedAt: Date.now() })) c.set(k, v)
  }, 'local')
  return id
}

export function updateContact (ydoc, id, patch) {
  const c = contactsMap(ydoc).get(id)
  if (!c) return false
  ydoc.transact(() => {
    for (const [k, v] of Object.entries(clean(patch))) {
      if (JSON.stringify(c.get(k)) !== JSON.stringify(v)) c.set(k, v)
    }
  }, 'local')
  return true
}

export function deleteContacts (ydoc, ids) {
  ydoc.transact(() => { for (const id of ids) contactsMap(ydoc).delete(id) }, 'local')
}

export function readContact (ydoc, id) {
  const c = mapAt(contactsMap(ydoc), id)
  return c ? { id, ...c.toJSON() } : null
}

// What a contact is called: their name, or what else there is.
export const displayName = (c) => String(c?.name || c?.person?.name || c?.emails?.[0]?.value || c?.org || c?.phones?.[0]?.value || $t('No name'))

const sortKey = (c) => displayName(c).toLocaleLowerCase()
export const allContacts = (ydoc) => mapsIn(contactsMap(ydoc))
  .map(([id]) => readContact(ydoc, id))
  .sort((a, b) => sortKey(a).localeCompare(sortKey(b)))

export const normalEmail = (e) => String(e || '').trim().toLowerCase()

export function findByEmail (ydoc, email) {
  const want = normalEmail(email)
  if (!want) return null
  return allContacts(ydoc).find((c) => (c.emails || []).some((e) => normalEmail(e.value) === want)) || null
}

// Contacts brought in (from a .vcf): someone already here with the same
// email address is filled in, not added twice. Returns [added, updated].
export function mergeContacts (ydoc, incoming) {
  let added = 0
  let updated = 0
  ydoc.transact(() => {
    for (const fields of incoming) {
      const same = (fields.emails || []).map((e) => findByEmail(ydoc, e.value)).find(Boolean)
      if (!same) { addContact(ydoc, fields); added++; continue }
      const patch = {}
      for (const k of FIELDS) if (fields[k] && !same[k]) patch[k] = fields[k]
      for (const k of LISTS) {
        const have = new Set((same[k] || []).map((x) => normalEmail(x.value)))
        const more = (fields[k] || []).filter((x) => !have.has(normalEmail(x.value)))
        if (more.length) patch[k] = [...(same[k] || []), ...more]
      }
      if (Object.keys(patch).length) { updateContact(ydoc, same.id, patch); updated++ }
    }
  }, 'local')
  return [added, updated]
}

export const words = (ydoc) => allContacts(ydoc).map((c) => [displayName(c), c.org, c.title, ...(c.emails || []).map((e) => e.value || e), ...(c.phones || []).map((p) => p.value || p), c.notes].filter((x) => typeof x === 'string' && x).join('  ').replace(/\s+/g, ' ')).join('\n')

export function preview (ydoc) {
  const all = allContacts(ydoc)
  if (!all.length) return $t('No contacts yet')
  return $t('{allCount, plural, one {# person} other {# people}}: {map}{isAllCount, select, true {…} other {}}', { allCount: all.length, map: all.slice(0, 6).map(displayName).join(', '), isAllCount: all.length > 6 })
}
