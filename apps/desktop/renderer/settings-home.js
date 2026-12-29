// Settings, as a whole: the overview it opens on, finding a setting by
// typing, and your own ways to share. Each page's own controls are in
// settings-view.js, access-view.js, computers-view.js and recovery-view.js.

import { $t } from '@commonplace/words'
import { $, el, toast } from './ui.js'
import { cp, state, formatBytes } from './state.js'
import { ownWays, dropWay, summary, waysFor } from './share-ways.js'

const open = (page) => window.dispatchEvent(new CustomEvent('commonplace:settings', { detail: { page } }))

// ---- overview -------------------------------------------------------------------

// How things stand, a line each, with the page that changes it. A line that
// deserves a look says what would be better.
export async function renderOverview () {
  const [backup, lock, devices, always, here, policy, settings, usage, home] = await Promise.all([cp.backupStatus(), cp.lockState(), cp.listDevices(), cp.alwaysOn(), cp.here(), cp.getPolicy(), cp.getSettings(), cp.storageUsage(), cp.home()])
  const people = new Set(state.files.flatMap((f) => f.members.map((m) => m.userId)).filter((id) => id !== state.me.userId)).size
  const more = devices.length > 1
  const rows = [
    ['recovery', $t('If you lose this computer'), backup.on ? (backup.error ? $t('Your backup file has a problem') : $t('Your recovery key brings everything back')) : more ? $t('Your account is also on another computer') : $t('You’d lose your identity and any files stored only here'), backup.error || (!backup.on && !more)],
    ['computers', $t('Your computers'), home.on ? (home.full ? $t('This home server’s disk is full') : $t('This is your home server')) : home.homes.length ? (home.homes[0].online ? $t('{name} is your home server', { name: home.homes[0].name }) : $t('{name}, your home server, is off', { name: home.homes[0].name })) : more ? $t('{devicesCount}, in sync', { devicesCount: devices.length }) : $t('This computer only'), home.full || home.homes.some((h) => h.full || !h.online)],
    ['security', $t('People you share with'), people ? $t('{n, plural, one {# other person} other {# other people}}', { n: people }) : $t('Only you')],
    ...state.orgs.map((o) => ['organization', o.name, o.waiting ? $t('Waiting for an admin’s approval') : o.requests.length ? $t('{n, plural, one {# person} other {# people}} asking to join', { n: o.requests.length }) : $t('{peopleCount, plural, one {# person} other {# people}}{hasAdmin, select, true {, and you’re {filterCount, plural, one {the only} other {an}} admin} other {}}', { peopleCount: o.people.length, filterCount: o.admin ? o.people.filter((p) => p.admin).length : '', hasAdmin: Boolean(o.admin) }), o.requests.length > 0]),
    ['security', $t('Access to commonplace'), lock.on ? $t('Requires your passphrase') : $t('Open to anyone signed in to this computer')],
    ['limits', $t('Incoming files'), policy.level ? policy.levels[policy.level].name : $t('Custom limits')],
    ['relays', $t('Availability when others are offline'), always.length ? (always.some((c) => c.said?.full) ? $t('{name} is nearly full', { name: always.find((c) => c.said?.full).name }) : always.length === 1 && here.on ? $t('This computer keeps files available') : $t('{map} keep{alwaysCount, plural, one {s} other {}} files available', { map: always.map((c) => c.name).join(', '), alwaysCount: always.length })) : home.on ? $t('This computer keeps your files available') : home.homes.length ? $t('{name} keeps your files available', { name: home.homes[0].name }) : $t('Changes wait until someone who has the files is online'), always.some((c) => c.said?.full || c.said?.problem)],
    ['storage', $t('Storage used on this computer'), $t('{formatBytes}{isFree, select, true {, with {formatBytes2} free} other {}}', { formatBytes: formatBytes(usage.used), formatBytes2: usage.free != null ? formatBytes(usage.free) : '', isFree: usage.free != null })],
    ['writing', $t('Appearance'), { system: $t('Match system'), light: $t('Light'), dark: $t('Dark') }[settings.theme] || $t('Match system')],
    ['updates', $t('Updates'), policy.values.autoUpdate && policy.values.updateCheck ? $t('Installed automatically') : policy.values.updateCheck ? $t('You’re notified') : $t('Turned off')]
  ]
  $('#overview-list').replaceChildren(...rows.map(([page, label, says, look]) => el('button', { type: 'button', class: `overview-row${look ? ' look' : ''}`, onclick: () => open(page) },
    el('span', { class: 'overview-label' }, label), el('span', { class: 'overview-says' }, says))))
}

// ---- finding a setting --------------------------------------------------------------

// Everything with a name on the settings pages, as the pages are now.
function named () {
  const out = []
  for (const page of document.querySelectorAll('#profile-dialog .settings-page')) {
    const title = $(`#settings-nav button[data-page="${page.dataset.page}"]`)?.textContent
    if (!title || page.dataset.page === 'overview') continue
    out.push({ page: page.dataset.page, title, label: title, words: `${title} ${page.dataset.words || ''}`, at: null })
    for (const n of page.querySelectorAll('h4, legend, label, .limit-label, .computer-actions .btn, .safety-level strong')) {
      const label = [...n.childNodes].filter((c) => c.nodeType === 3 || c.matches?.('span, strong')).map((c) => c.textContent).join(' ').trim() || n.textContent.trim()
      if (!label || label.length > 90) continue
      out.push({ page: page.dataset.page, title, label, words: `${label} ${n.closest('.limit')?.querySelector('.limit-hint')?.textContent || ''}`, at: n })
    }
  }
  return out
}

function find (text) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const seen = new Set()
  return named()
    .filter((x) => words.every((w) => x.words.toLowerCase().includes(w)))
    .filter((x) => !seen.has(`${x.page} ${x.label}`) && seen.add(`${x.page} ${x.label}`))
    .sort((a, b) => words.every((w) => b.label.toLowerCase().includes(w)) - words.every((w) => a.label.toLowerCase().includes(w)))
    .slice(0, 12)
}

const input = $('#settings-find')
const found = $('#settings-found')
function showFound () {
  const text = input.value.trim()
  const on = text.length > 1
  found.hidden = !on
  $('#settings-pages').hidden = on
  if (!on) return
  const hits = find(text)
  found.replaceChildren(...(hits.length
    ? hits.map((h) => el('button', { type: 'button', onclick: () => goTo(h) }, h.label, h.at ? el('span', { class: 'person-note' }, h.title) : null))
    : [el('p', { class: 'fineprint-plain' }, $t('No results.'))]))
}
function goTo (h) {
  open(h.page)
  // The page draws itself again as it opens, so look for it once it has.
  setTimeout(() => {
    const page = $(`#profile-dialog .settings-page[data-page="${h.page}"]`)
    const n = h.at && named().find((x) => x.page === h.page && x.label === h.label)?.at
    if (!n) return
    for (let d = n.closest('details'); d && page.contains(d); d = d.parentElement.closest('details')) d.open = true
    n.scrollIntoView({ block: 'center' })
    n.classList.add('found')
    setTimeout(() => n.classList.remove('found'), 1600)
  }, 200)
}
input.addEventListener('input', showFound)
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); found.querySelector('button')?.click() } // (not the form's Done)
  if (e.key === 'Escape' && input.value) { e.preventDefault(); e.stopPropagation(); clearFind() }
})
export function clearFind () { input.value = ''; showFound() }

// ---- your ways to share ----------------------------------------------------------------

export function renderSharing () {
  const line = (w, own) => el('li', { class: 'person' },
    el('span', { class: 'person-name' }, w.name, el('span', { class: 'person-note' }, w.says || summary(w.set))),
    own ? el('button', { type: 'button', class: 'btn btn-quiet btn-danger', onclick: () => { dropWay(w.id); toast($t('“{name}” removed. Existing links created with it keep working.', { name: w.name })); renderSharing() } }, $t('Remove')) : null)
  const own = ownWays()
  $('#sharing-ready').replaceChildren(...waysFor('file').filter((w) => !w.own).map((w) => line(w)))
  $('#sharing-own').replaceChildren(...(own.length ? own.map((w) => line(w, true)) : [el('li', { class: 'fineprint-plain' }, $t('No presets yet. When you share a file, choose Change…, adjust the link options, then choose Save as preset.'))]))
}
