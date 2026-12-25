// Someone lost their identity and came back with a new one: compare
// numbers with them, then put the new one in the old one's place in every
// file and folder you decide on.

import { $t } from '@commonplace/words'
import { el, toast, dialog, cleanError, listNames } from './ui.js'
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
    await dialog({ title: $t('Does {name} have a new identity?', { name: old.name }), body: $t('Send {name} an invite link to any one file, as you would for someone new. After they open it, return here to restore their access to everything else.', { name: old.name }), confirm: 'OK', cancel: null })
    return
  }
  const pick = el('select', { name: 'now' }, ...people.map((p) => el('option', { value: p.userId, selected: p.userId === now?.userId || null }, p.name)))
  const number = el('p', { class: 'check-number', 'aria-label': $t('Number to compare') })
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
      el('p', {}, mine.length ? $t('Access that moves to the new identity:') : $t('There’s nothing you can move. The old identity only has access that other people manage.')),
      el('ul', { class: 'swap-places' }, ...mine.map((p) => el('li', {}, p.title, ' ', el('span', { class: 'person-note' }, $t('{hasFolder, select, true {Shared folder, } other {}}{ROLELABEL}', { hasFolder: Boolean(p.folder), ROLELABEL: (ROLE_LABEL[p.role] || p.role).toLowerCase() }))))),
      left.length && mine.length ? el('p', { class: 'fineprint-plain' }, $t('Not {listNames}: {leftCount, plural, one {its owner decides} other {their owners decide}}.', { listNames: listNames(left.map((p) => ({ name: p.title }))), leftCount: left.length })) : '')
  }
  pick.addEventListener('change', show)
  await show()
  const res = await dialog({
    title: $t('Transfer {name}’s access to their new identity', { name: old.name }),
    wide: true,
    body: el('div', { class: 'check-person' },
      el('label', { class: 'field' }, $t('Their new identity'), pick),
      el('p', {}, $t('Anyone could claim to be {name}. Call or meet them, and compare this number. They can see it under “Verify {name2}’s identity…”, in the menu of a file they’re waiting for, or next to your name in Share.', { name: old.name, name2: state.me.name })),
      number, places),
    confirm: $t('They match. Transfer'),
    danger: true,
    validate: () => (movable ? null : $t('There’s nothing to transfer.'))
  })
  if (res?.action !== 'confirm') return
  try {
    const r = await cp.swapPerson(old.userId, pick.value, old.name)
    changed()
    if (!r.links) { toast($t('Done. {name} is back in {doneCount, plural, one {# place} other {# places}}.', { name: old.name, doneCount: r.done.length })); return }
    await dialog({
      title: $t('One more step'),
      body: $t('{name}’s old identity was removed, and the new one was approved. Send them the text that was just copied. When they paste it into Join with an invite, they regain access to everything. It doesn’t work for anyone else unless you approve them.', { name: old.name }),
      confirm: 'OK',
      cancel: null
    })
  } catch (err) { toast(cleanError(err)) }
}
