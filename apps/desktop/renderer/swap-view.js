// Someone lost their identity and came back with a new one: compare
// numbers with them, then put the new one in the old one's place in every
// file and folder you decide on.

import { el, toast, dialog, cleanError, plural, listNames } from './ui.js'
import { state, cp, manages, ROLE_LABEL } from './state.js'

const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase()

// Everyone else in, or asking to join, something you decide on.
function others (oldId) {
  const out = new Map()
  for (const f of state.files) {
    if (!manages(f)) continue
    for (const p of [...f.members, ...(f.requests || [])]) if (![oldId, state.me.userId].includes(p.userId) && !out.has(p.userId)) out.set(p.userId, { userId: p.userId, name: p.name })
  }
  return [...out.values()]
}

// The person in `f` (or asking to join it) who has this one's name too.
export const namesake = (f, p) => [...f.members, ...(f.requests || [])].find((x) => x.userId !== p.userId && x.userId !== f.owner?.userId && x.userId !== state.me.userId && same(x.name, p.name)) || null

// old: the identity they had. now: the new one, when it's known already.
export async function swapDialog (old, changed, now = null) {
  const people = others(old.userId).sort((a, b) => same(b.name, old.name) - same(a.name, old.name) || a.name.localeCompare(b.name))
  if (!people.length) {
    await dialog({ title: `${old.name} has a new identity?`, body: `Send ${old.name} an invite link to any one file, as you would to anyone new. Once they’ve opened it, come back here and give them everything they had before.`, confirm: 'OK', cancel: null })
    return
  }
  const pick = el('select', { name: 'now' }, ...people.map((p) => el('option', { value: p.userId, selected: p.userId === now?.userId || null }, p.name)))
  const number = el('p', { class: 'check-number', 'aria-label': 'The number to compare' })
  const places = el('div', {})
  let movable = 0
  const show = async () => {
    const id = pick.value
    const [digits, list] = await Promise.all([cp.checkNumber(id), cp.swapPlaces(old.userId, id)])
    if (pick.value !== id) return
    const mine = list.filter((p) => !p.blocked)
    const left = list.filter((p) => p.blocked)
    movable = mine.length
    number.replaceChildren(...digits.split(' ').map((n) => el('span', {}, n)))
    places.replaceChildren(
      el('p', {}, mine.length ? 'The new one gets, and the old one loses:' : 'There’s nothing here you can move: the old one is only in places other people decide on.'),
      el('ul', { class: 'swap-places' }, ...mine.map((p) => el('li', {}, p.title, ' ', el('span', { class: 'person-note' }, `${p.folder ? 'Shared folder, ' : ''}${(ROLE_LABEL[p.role] || p.role).toLowerCase()}`)))),
      left.length && mine.length ? el('p', { class: 'fineprint-plain' }, `Not ${listNames(left.map((p) => ({ name: p.title })))}: ${left.length === 1 ? 'its owner decides' : 'their owners decide'}.`) : '')
  }
  pick.addEventListener('change', show)
  await show()
  const res = await dialog({
    title: `Give ${old.name}’s place to their new identity`,
    wide: true,
    body: el('div', { class: 'check-person' },
      el('label', { class: 'field' }, 'Their new identity', pick),
      el('p', {}, `Anyone could claim to be ${old.name}. Call or meet them, and compare this number. They see it under “Check it’s really ${state.me.name}…”: in the menu of a file they’re waiting for, or beside your name in Share.`),
      number, places),
    confirm: 'They match: swap',
    danger: true,
    validate: () => (movable ? null : 'There’s nothing to move.')
  })
  if (res?.action !== 'confirm') return
  try {
    const r = await cp.swapPerson(old.userId, pick.value, old.name)
    changed()
    if (!r.links) { toast(`Done. ${old.name} is back in ${plural(r.done.length, 'place')}.`); return }
    await dialog({
      title: 'One more step',
      body: `${old.name}’s old identity is out, and the new one is let in. Send them what’s just been copied: they paste it all into Join with invite, and everything they had comes back. It works for nobody else unless you approve them.`,
      confirm: 'OK',
      cancel: null
    })
  } catch (err) { toast(cleanError(err)) }
}
