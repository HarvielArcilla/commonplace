// Settings, as a whole: the overview it opens on, finding a setting by
// typing, and your own ways to share. Each page's own controls are in
// settings-view.js, access-view.js, computers-view.js and recovery-view.js.

import { $, el, toast, plural } from './ui.js'
import { cp, state, formatBytes, ROLE_LABEL } from './state.js'
import { ownWays, dropWay, waysFor } from './share-ways.js'

const open = (page) => window.dispatchEvent(new CustomEvent('commonplace:settings', { detail: { page } }))

// ---- overview -------------------------------------------------------------------

// How things stand, a line each, with the page that changes it. A line that
// deserves a look says what would be better.
export async function renderOverview () {
  const [backup, lock, devices, always, here, policy, settings, usage] = await Promise.all([cp.backupStatus(), cp.lockState(), cp.listDevices(), cp.alwaysOn(), cp.here(), cp.getPolicy(), cp.getSettings(), cp.storageUsage()])
  const people = new Set(state.files.flatMap((f) => f.members.map((m) => m.userId)).filter((id) => id !== state.me.userId)).size
  const more = devices.length > 1
  const rows = [
    ['recovery', 'If you lose this computer', backup.on ? (backup.error ? 'Your backup has a problem' : 'You can come back with your backup and recovery key') : more ? 'You still have your other computer' : 'You’d lose who you are, and what’s only here', backup.error || (!backup.on && !more)],
    ['computers', 'Your computers', more ? `${devices.length}, in sync` : 'Only this one'],
    ['security', 'Who has your files', people ? plural(people, 'other person', 'other people') : 'Only you'],
    ...state.orgs.map((o) => ['organization', o.name, o.waiting ? 'Waiting for an admin to let you in' : o.requests.length ? `${plural(o.requests.length, 'person', 'people')} asking to join` : `${plural(o.people.length, 'person', 'people')}${o.admin ? `, and you’re ${o.people.filter((p) => p.admin).length > 1 ? 'an' : 'the only'} admin` : ''}`, o.requests.length > 0]),
    ['security', 'Opening commonplace', lock.on ? 'Asks for your passphrase' : 'Anyone signed in to this computer can'],
    ['limits', 'What others can send you', policy.level ? policy.levels[policy.level].name : 'Limits of your own'],
    ['relays', 'When everyone’s offline', always.length ? (always.some((c) => c.said?.full) ? `${always.find((c) => c.said?.full).name} is nearly full` : always.length === 1 && here.on ? 'This computer keeps files moving' : `${always.map((c) => c.name).join(', ')} keep${always.length === 1 ? 's' : ''} files moving`) : 'Files wait until someone who has them is back', always.some((c) => c.said?.full || c.said?.problem)],
    ['storage', 'Space used here', `${formatBytes(usage.docs + usage.uploads)}${usage.free != null ? `, with ${formatBytes(usage.free)} free` : ''}`],
    ['writing', 'Appearance', { system: 'Same as this computer', light: 'Light', dark: 'Dark' }[settings.theme] || 'Same as this computer'],
    ['updates', 'New versions', policy.values.autoUpdate && policy.values.updateCheck ? 'Go in by themselves' : policy.values.updateCheck ? 'You’re told about them' : 'Not looked for']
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
    : [el('p', { class: 'fineprint-plain' }, 'Nothing by that name.')]))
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
    own ? el('button', { type: 'button', class: 'btn btn-quiet btn-danger', onclick: () => { dropWay(w.id); toast(`Removed “${w.name}”. Links already made with it go on working.`); renderSharing() } }, 'Remove') : null)
  const own = ownWays()
  $('#sharing-ready').replaceChildren(...waysFor('file').filter((w) => !w.own).map((w) => line(w)))
  $('#sharing-own').replaceChildren(...(own.length ? own.map((w) => line(w, true)) : [el('li', { class: 'fineprint-plain' }, 'None yet. When you share a file, open More options, change what you like, and choose Keep these choices.')]))
}
const summary = (s) => [ROLE_LABEL[s.role], s.access === 'online' ? 'only while you’re online' : s.access === 'until' ? `for ${plural(s.days || 7, 'day')}` : null, s.ask ? 'you approve each person' : s.once ? 'one person' : null, s.lock ? 'with a password' : null].filter(Boolean).join(', ')
