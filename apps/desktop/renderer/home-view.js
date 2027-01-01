// What each of my computers is for: one of them can be the home server,
// which stays on and keeps everything, so that the others needn't
// (drive/parts/home.js). Asked in the introduction and after linking a
// computer, and changed in Settings → Your computers.

import { $parts, $t } from '@commonplace/words'
import { $, ago, cleanError, confirmAction, dialog, el, svg, toast } from './ui.js'
import { cp, formatBytes } from './state.js'
import { icons } from './icons.js'
import { limitPicker } from './room-view.js'
import { openStory } from './story.js'

const GB = 1024 ** 3
const LINKED = 'commonplace.linked' // this computer was linked to another a moment ago
const button = (label, onclick, cls = 'btn') => el('button', { type: 'button', class: cls, onclick }, label)
const link = (label, onclick) => el('button', { type: 'button', class: 'link-button', onclick }, label)
const others = (homes) => homes.map((h) => h.name).join(', ')

// ---- choosing --------------------------------------------------------------------------

// The two choices, for a dialog. value(): 'home' or 'use'.
export function purposes (now) {
  const choice = (value, icon, title, text) => el('label', { class: 'welcome-choice purpose' },
    el('input', { type: 'radio', name: 'purpose', value, checked: value === now || null }), svg(icon), el('span', {}, el('b', {}, title), el('span', {}, text)))
  const node = el('div', { class: 'welcome-choices', role: 'radiogroup', 'aria-label': $t('What this computer is for') },
    choice('use', icons.laptop, $t('I work on it'), $t('It can be turned off or carried around.')),
    choice('home', icons.server, $t('It’s my home server'), $t('It stays on and keeps all your files, so your other computers don’t have to.')))
  return { node, value: () => node.querySelector('input:checked').value }
}

export async function choosePurpose (value) {
  const { on } = await cp.home()
  if ((value === 'home') !== on) await cp.setHomeServer(value === 'home')
}

// Asked once on a computer that has just been linked.
export const justLinked = () => { try { sessionStorage.setItem(LINKED, '1') } catch {} }
export async function askPurpose () {
  try { if (!sessionStorage.getItem(LINKED)) return; sessionStorage.removeItem(LINKED) } catch { return }
  const [h, devices] = await Promise.all([cp.home(), cp.listDevices()])
  if (h.on || devices.length < 2) return
  const pick = purposes('use')
  // (With a home server already, this is one that can keep less.)
  const space = h.homes.length ? limitPicker({ limit: 50 * GB, lowest: GB }) : null
  const less = space && el('label', { class: 'field' }, $t('Space for your files on this computer'), space, el('span', { class: 'fineprint-plain' }, $t('{name} keeps everything. Files you haven’t opened for a while stay there, and download when you open them.', { name: others(h.homes) })))
  pick.node.addEventListener('change', () => { if (less) less.hidden = pick.value() === 'home' })
  const res = await dialog({ title: $t('What’s this computer for?'), body: pick.node, fields: less ? [less] : [], confirm: $t('Continue'), cancel: null, wide: true })
  if (!res) return
  try {
    await choosePurpose(pick.value())
    if (less && pick.value() === 'use') await cp.setRoomLimit(Number(space.value))
  } catch (err) { toast(cleanError(err)) }
}

// ---- Settings → Your computers -------------------------------------------------------------

export async function renderHome () {
  const [h, devices, lock, room, offered] = await Promise.all([cp.home(), cp.listDevices(), cp.lockState(), cp.room(), cp.farOffered()])
  $('#home-server').replaceChildren(...(h.on ? thisOne(h, devices, lock, offered) : h.homes.length ? another(h, room) : none()))
}

const card = (on, title, ...more) => el('div', { class: 'box-card' }, el('div', { class: 'box-head' }, el('span', { class: `presence-dot${on ? ' on' : ''}`, 'aria-hidden': 'true' }), el('strong', { class: 'box-name' }, title)), ...more.filter(Boolean))
const says = (text, warn = false) => (text ? el('p', { class: `fineprint-plain${warn ? ' person-warn' : ''}` }, text) : null)

function thisOne (h, devices, lock, offered) {
  const relying = h.counting.map((c) => $t('{name} relies on it for {n, plural, one {# file} other {# files}}.', { name: c.name, n: c.files })).join(' ')
  return [
    card(true, $t('This computer is your home server'),
      h.full ? says($t('Its disk is full, so {n, plural, one {# file is} other {# files are}} waiting ({bytes}). Free up some space.', { n: h.missing, bytes: formatBytes(h.bytes) }), true)
        : says(h.missing ? $t('Receiving {n, plural, one {# file} other {# files}} ({bytes}).', { n: h.missing, bytes: formatBytes(h.bytes) }) : $t('It has all of your files. {bytes} free on this disk.', { bytes: formatBytes(h.free) })),
      says(devices.length < 2 ? $t('Next, link your laptop or another computer below.') : relying),
      says(h.alone.on ? $t('Leave this computer on. It sends files even when commonplace is closed or nobody is signed in.') : $t('Leave this computer on. You can close the window: commonplace keeps running in the background and uses little power.')),
      lock.on ? says($t('After a restart, it waits for your passphrase before it sends files.')) : null,
      el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: h.atLogin || null, onchange: (e) => cp.startWithComputer(e.target.checked) }), ` ${$t('Start when I sign in to this computer')}`),
      alone(h.alone, lock),
      el('div', { class: 'computer-actions' }, button($t('Stop using it as a home server…'), stop, 'btn btn-quiet'))),
    offers(offered)
  ]
}

// Whether it goes on with nobody signed in, such as after a power cut.
function alone (a, lock) {
  const why = lock.on ? $t('This isn’t available with a passphrase, since only you know it.') : a.why
  const box = el('input', { type: 'checkbox', checked: a.on || null, disabled: Boolean(why) && !a.on, onchange: async () => {
    const on = box.checked
    if (on && !await confirmAction({
      title: $t('Run when nobody is signed in?'),
      body: $t('After a power cut or a restart, your files can be reached without anyone signing in to this computer. For that, the key to your files is kept on its disk, where someone who takes the computer could read it, unless the disk is encrypted. Your computer may ask for an administrator’s permission.'),
      confirm: $t('Turn on'),
      danger: false
    })) { box.checked = false; return }
    box.disabled = true
    try { await cp.setHomeAlone(on); toast(on ? $t('Your home server now runs when nobody is signed in') : $t('Turned off')) } catch (err) { toast(cleanError(err), null, { timeout: 8000 }) }
    renderHome()
  } })
  return el('div', {},
    el('label', { class: 'check' }, box, ` ${$t('Also run when nobody is signed in, such as after a power cut')}`),
    says(why),
    a.on && a.stale ? el('div', {}, says($t('commonplace has moved on this computer, so this needs setting up again.'), true), button($t('Set up again'), async () => { try { await cp.setHomeAlone(true) } catch (err) { toast(cleanError(err)) } renderHome() })) : null)
}

// Folders of this computer's that my others can open.
function offers (offered) {
  const change = (fn) => async () => { try { await fn() } catch (err) { toast(cleanError(err)) } renderHome() }
  return el('div', { class: 'box-card' },
    el('div', { class: 'box-head' }, el('strong', { class: 'box-name' }, $t('Open this computer’s folders from your other computers'))),
    says($t('Choose any folder, such as Downloads. Your other computers can then open and copy its files, but not change them. Only your own computers can see it.')),
    ...offered.map((r) => el('div', { class: 'offered-folder' }, svg(icons.folder), el('span', { class: 'offered-name', title: r.path }, r.name), r.missing ? el('span', { class: 'nav-extra' }, $t('missing')) : null, button($t('Remove'), change(() => cp.farStopOffering(r.id)), 'btn btn-quiet'))),
    el('div', { class: 'computer-actions' }, button($t('Add a folder…'), change(() => cp.farOffer()))))
}

function another (h, room) {
  return [
    ...h.homes.map((x) => card(x.online, $t('{name} is your home server', { name: x.name }),
      says(x.full ? $t('Its disk is full, so new files stay on your other computers.') : x.online ? $t('It keeps all of your files.') : $t('It’s off or not connected. It was last online {ago}. Files that are only there open once it’s back.', { ago: ago(x.lastSeenAt) }), x.full || !x.online),
      says(room.limit ? $t('This computer keeps up to {limit}. Files you haven’t opened for a while are only on {name}, and download when you open them.', { limit: formatBytes(room.limit), name: x.name }) : $t('To save space here, set a storage limit. Files you haven’t opened for a while then stay on {name}.', { name: x.name })),
      el('div', { class: 'computer-actions' }, button(room.limit ? $t('Change the limit…') : $t('Set a storage limit…'), () => window.dispatchEvent(new CustomEvent('commonplace:settings', { detail: { page: 'storage' } }))), button($t('Use this computer instead…'), () => start(h), 'btn btn-quiet'))))
  ]
}

function none () {
  return [card(false, $t('You don’t have a home server'),
    el('p', { class: 'fineprint-plain' }, ...$parts('One of your computers can stay on and keep all of your files. Your other computers then need less space, and people you share with can reach your files while you’re away. {link}', { link: link($t('See how it works'), () => openStory('home')) })),
    el('div', { class: 'computer-actions' }, button($t('Make this computer my home server…'), () => start(null))))]
}

async function start (h) {
  const ok = await confirmAction({
    title: $t('Make this computer your home server?'),
    body: h?.homes.length
      ? $t('It downloads all of your files and keeps them. {name} stops being your home server, and keeps the files it has.', { name: others(h.homes) })
      : $t('It keeps all of your files and sends them to your other computers. Leave it on. You can change this at any time, and no files are deleted.'),
    confirm: $t('Make home server'),
    danger: false
  })
  if (ok) await set(true, $t('This computer is your home server'))
}

async function stop () {
  const ok = await confirmAction({
    title: $t('Stop using this computer as a home server?'),
    body: $t('Its files stay here. Your other computers download what they have room for, and can open the rest whenever this computer is on.'),
    confirm: $t('Stop'),
    danger: false
  })
  if (ok) await set(false, $t('This computer is no longer your home server'))
}

async function set (on, said) {
  try { await cp.setHomeServer(on); toast(said) } catch (err) { toast(cleanError(err)) }
  renderHome()
}

cp.onHome(() => { if ($('#profile-dialog')?.open && !$('#profile-computers').hidden) renderHome() })
