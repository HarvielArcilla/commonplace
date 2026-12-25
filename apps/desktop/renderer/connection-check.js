// "Check connection": what drive/parts/reach.js finds out, in words, with
// what to do about it.

import { $t, listed } from '@commonplace/words'
import { el, cleanError } from './ui.js'
import { cp } from './state.js'

const goSettings = (page) => window.dispatchEvent(new CustomEvent('commonplace:settings', { detail: { page } }))

// [{ level: 'ok' | 'note' | 'bad', text, more?, action?: [label, fn] }]
function findings ({ network, relaysOnly, lan, file }) {
  const out = []
  const nearby = lan ? $t('Computers on the same local network can still sync with each other.') : null
  out.push({
    offline: { level: 'bad', text: $t('This computer isn’t connected to the internet.'), more: nearby },
    blocked: { level: 'bad', text: $t('This network blocks the type of traffic that commonplace uses.'), more: [$t('The internet is available, but outgoing UDP traffic isn’t, which is common on company, school and hotel networks. Try another network or a phone hotspot, or ask the network’s administrator to allow outgoing UDP.'), nearby].filter(Boolean).join(' ') },
    strict: { level: 'note', text: $t('This network restricts direct connections.'), more: $t('You can connect to most people, but not directly to someone whose network has the same restriction. An always-on computer connects you with everyone.'), action: [$t('Set up an always-on computer'), () => goSettings('relays')] },
    good: { level: 'ok', text: $t('This computer’s network supports direct connections.'), more: $t('{answered} of {asked} computers on the network responded, typically within {ms} ms.', network) }
  }[network.state])
  if (relaysOnly) out.push({ level: 'note', text: $t('Direct connections are turned off in Settings.'), more: $t('commonplace connects only through always-on computers, to hide this computer’s IP address.'), action: [$t('Network settings'), () => goSettings('network')] })
  if (!file) return out

  for (const k of file.alwaysOn) out.push(k.sending ? { level: 'note', text: $t('{name} is still receiving this file. Keep this computer on until it’s done.', { name: k.name }) } : k.online ? { level: 'ok', text: $t('{name} is online and keeps this file available.', { name: k.name }) } : { level: 'bad', text: $t('{name}, which keeps this file available, isn’t responding.', { name: k.name }), more: $t('Check that it’s turned on and connected to the internet.') })
  const [here, away] = [file.people.filter((p) => p.online), file.people.filter((p) => !p.online)]
  if (here.length) out.push({ level: 'ok', text: $t('Connected to {names}.', { names: listed(here.map((p) => p.name)) }) })
  if (!file.people.length) out.push({ level: 'note', text: $t('This file isn’t shared with anyone.') })
  const helped = file.alwaysOn.some((k) => k.online)
  if (file.unreachable) out.push({ level: 'bad', text: $t('{n, plural, one {# computer with this file is online, but can’t} other {# computers with this file are online, but can’t}} be reached directly.', { n: file.unreachable }), more: helped ? $t('Changes arrive through the always-on computer instead.') : $t('Your networks don’t allow a direct connection between you. An always-on computer solves this.'), action: helped ? null : [$t('Set up an always-on computer'), () => goSettings('relays')] })
  if (file.reached) out.push({ level: 'ok', text: $t('Found {n, plural, one {# more computer} other {# more computers}} with this file. Syncing starts within a few seconds.', { n: file.reached }) })
  if (file.away) out.push({ level: 'note', text: $t('{n, plural, one {# computer with this file was} other {# computers with this file were}} online recently but {n, plural, one {isn’t} other {aren’t}} responding.', { n: file.away }), more: $t('It may be turned off, asleep or offline.') })
  if (away.length && !here.length && !file.found && network.answered && !relaysOnly) out.push({ level: 'note', text: $t('No other computer with this file is online.'), more: helped ? $t('Others get your changes from the always-on computer.') : $t('Changes sync when {names} and you are online at the same time. With an always-on computer, you don’t need to be.', { names: listed(away.slice(0, 3).map((p) => p.name)) }) })
  return out
}

const MARKS = { ok: '✓', note: '·', bad: '!' }
const SAYS = { ok: $t('OK'), note: $t('Note'), bad: $t('Problem') }

// Fills `box`, for a file or for this computer's network alone.
export async function checkInto (box, docId = null, { leave = () => {} } = {}) {
  box.replaceChildren(el('p', { class: 'page-hint', role: 'status' }, docId ? $t('Checking the network and looking for others with this file. This takes up to 20 seconds.') : $t('Checking the network…')))
  let res
  try { res = await cp.checkConnection(docId) } catch (err) { box.replaceChildren(el('p', { class: 'error', role: 'alert' }, cleanError(err))); return }
  if (!res) { box.replaceChildren(el('p', { class: 'page-hint' }, $t('Connections over the internet are turned off in this copy of commonplace.'))); return }
  box.replaceChildren(el('ul', { class: 'checks', role: 'status' }, ...findings(res).map((f) => el('li', { class: `check-${f.level}` },
    el('span', { class: 'check-mark', role: 'img', 'aria-label': SAYS[f.level] }, MARKS[f.level]),
    el('div', {}, el('p', {}, f.text), f.more ? el('p', { class: 'check-more' }, f.more) : null,
      f.action ? el('button', { type: 'button', class: 'link-button', onclick: () => { leave(); f.action[1]() } }, f.action[0]) : null)))))
}

export function connectionDialog (docId, title) {
  const box = el('div', { class: 'check-box' })
  const d = el('dialog', { class: 'dialog' }, el('form', { method: 'dialog' },
    el('h2', {}, $t('Connection')), el('p', {}, title), box,
    el('div', { class: 'dialog-actions' },
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => checkInto(box, docId, { leave: () => d.close() }) }, $t('Check again')),
      el('span', { class: 'spacer' }), el('button', { type: 'submit', class: 'btn btn-primary' }, $t('Done')))))
  d.addEventListener('close', () => d.remove())
  document.body.append(d)
  d.showModal()
  checkInto(box, docId, { leave: () => d.close() })
}
