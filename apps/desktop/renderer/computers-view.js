// Your computers (Settings → Your computers) and protection: removing a lost
// computer for real once your recovery key protects your account, and what
// a computer shows if another one of yours removed it.

import { $t } from '@commonplace/words'
import { $, el, ago, toast, dialog, confirmAction, cleanError } from './ui.js'
import { cp } from './state.js'
import { renderHome } from './home-view.js'

const STATUS = {
  unconfirmed: $t('Joins your protected list the next time it opens commonplace'),
  removed: $t('Removed')
}

export async function renderComputers () {
  renderHome().catch((err) => toast(cleanError(err)))
  const [devices, p] = await Promise.all([cp.listDevices(), cp.protection()])
  $('#profile-devices').replaceChildren(...devices.map((dv) => el('li', { class: 'person' },
    el('span', { class: `presence-dot${dv.online ? ' on' : ''}`, 'aria-hidden': 'true' }),
    el('span', { class: 'person-name' }, dv.name,
      el('span', { class: 'person-note' }, [dv.home ? $t('Home server') : null, dv.thisComputer ? $t('This computer') : dv.online ? $t('Online now') : $t('Last seen {ago}', { ago: ago(dv.lastSeenAt) }), STATUS[dv.status]].filter(Boolean).join(' · '))),
    el('button', { type: 'button', class: 'btn btn-quiet', 'aria-label': $t('Rename {name}', { name: dv.name }), onclick: () => rename(dv) }, $t('Rename')),
    dv.thisComputer ? null : el('button', { type: 'button', class: 'btn btn-quiet btn-danger', onclick: () => removeComputer(dv, p.on) }, p.on ? $t('Remove') : $t('Unlink')))))
  $('#protection').replaceChildren(...protectionNote(p))
}

function protectionNote (p) {
  if (p.removedHere) {
    return [el('div', { class: 'protection protection-removed' },
      el('p', {}, el('strong', {}, $t('Another of your computers removed this one.')), ' ' + $t('It no longer syncs with your account.')),
      el('div', { class: 'computer-actions' },
        el('button', { type: 'button', class: 'btn', onclick: recoverDialog }, $t('Not you? Use your recovery key')),
        el('button', { type: 'button', class: 'btn btn-quiet btn-danger', onclick: signOut }, $t('Sign out here'))))]
  }
  if (p.on) {
    return [el('div', { class: 'protection protection-on' },
      el('p', {}, el('strong', {}, $t('Protected by your recovery key.')), ' ' + $t('When you remove a lost computer, it can no longer act as you, and your files move to new keys that it never receives. Files it already had stay on it.')))]
  }
  return [el('div', { class: 'protection' },
    el('p', {}, el('strong', {}, $t('Removing a computer only asks it to sign out.')), ' ' + $t('All of your computers hold your account key, so a stolen one could still act as you. With a recovery key, the account key is locked away and each computer gets its own key.')),
    el('div', { class: 'computer-actions' },
      p.backup
        ? el('button', { type: 'button', class: 'btn', onclick: turnOnDialog }, $t('Protect with recovery key…'))
        : el('button', { type: 'button', class: 'btn', onclick: () => window.dispatchEvent(new CustomEvent('commonplace:settings', { detail: { page: 'recovery' } })) }, $t('Create a backup and recovery key first'))))]
}

async function rename (dv) {
  const res = await dialog({ title: $t('Rename this computer'), body: $t('Only your own computers show this name.'), fields: [el('label', { class: 'field' }, $t('Name'), el('input', { name: 'name', value: dv.name, maxlength: '40', autocomplete: 'off' }))], confirm: $t('Rename') })
  if (res?.action !== 'confirm') return
  try { await cp.nameDevice(dv.id, res.data.name) } catch (err) { toast(cleanError(err)) }
  renderComputers()
}

async function removeComputer (dv, protectedOn) {
  const ok = await confirmAction(protectedOn
    ? { title: $t('Remove {name}?', { name: dv.name }), body: $t('{name} can no longer act as you. Its signature is no longer accepted, and your encryption key, your Drive and the files you manage move to new keys that it won’t receive. Files other people own move as soon as their computers are notified. Files it already had stay on it.', { name: dv.name }), confirm: $t('Remove') }
    : { title: $t('Unlink {name}?', { name: dv.name }), body: $t('{name} will sign out and delete its copy of your Drive the next time it connects. If it was lost or stolen, protect your account with your recovery key first, so that removing it revokes its access.', { name: dv.name }), confirm: $t('Unlink') })
  if (!ok) return
  // (What may be only on it comes here first, unless it's lost.)
  const only = await cp.onlyOnComputer(dv.id)
  let anyway = false
  if (only) {
    const res = await dialog({
      title: $t('{name} may have the only copy of some files', { name: dv.name }),
      body: $t('{n, plural, one {# file isn’t} other {# files aren’t}} on this computer. To keep {n, plural, one {it} other {them}}, download {n, plural, one {it} other {them}} first, with {name} turned on.', { n: only, name: dv.name }),
      confirm: $t('Download, then remove'),
      extraActions: [{ label: $t('Remove without them'), value: 'anyway' }]
    })
    if (!res) return
    anyway = res.action === 'anyway'
  }
  try {
    await cp.unlinkDevice(dv.id, { anyway })
    toast(protectedOn ? $t('{name} was removed', { name: dv.name }) : $t('{name} will sign out the next time it connects', { name: dv.name }))
    renderComputers()
  } catch (err) { toast(cleanError(err)) }
}

async function askKey ({ title, body, confirm, run }) {
  let problem = ''
  let typed = ''
  for (;;) {
    const input = el('input', { name: 'key', value: typed, placeholder: 'XXXXX-XXXXX-XXXXX-XXXXX-XXXXX', autocomplete: 'off', spellcheck: 'false', class: 'recovery-input' })
    const res = await dialog({
      title,
      body,
      fields: [el('label', { class: 'field' }, $t('Recovery key'), input), problem ? el('p', { class: 'error' }, problem) : null],
      confirm,
      validate: (d) => (d.key.replace(/[\s-]/g, '').length === 25 ? null : $t('A recovery key has 25 letters and numbers.'))
    })
    if (res?.action !== 'confirm') return false
    typed = res.data.key
    try { await run(res.data.key); return true } catch (err) { problem = cleanError(err) }
  }
}

async function turnOnDialog () {
  const done = await askKey({
    title: $t('Protect your account'),
    body: $t('Enter the recovery key from your backup. Your account key is then locked away so that only the recovery key can open it, and each of your computers gets its own key. Everyone you share with needs this version of commonplace to keep syncing with you.'),
    confirm: $t('Protect'),
    run: (key) => cp.turnOnProtection(key)
  })
  if (done) { toast($t('Your account is protected')); renderComputers() }
}

async function recoverDialog () {
  const done = await askKey({
    title: $t('Recover your account'),
    body: $t('With your recovery key, this computer starts a new list of your computers. All other computers, including the one that removed this one, are signed out until you link them again from here.'),
    confirm: $t('Recover'),
    run: (key) => cp.recoverAccount(key)
  })
  if (done) { toast($t('Account recovered. Link your other computers from here.')); renderComputers() }
}

async function signOut () {
  const ok = await confirmAction({ title: $t('Sign out here?'), body: $t('This computer’s copy of your Drive is deleted. Your files stay on your other computers and with your collaborators.'), confirm: $t('Sign out') })
  if (ok) await cp.signOut()
}

// Shown once when it happens, wherever you are.
export function watchRemoval () {
  const show = async () => {
    const ok = await confirmAction({
      title: $t('This computer was removed from your account'),
      body: $t('Another of your computers removed this one, so it no longer syncs with your account. If that was you, sign out here. If not, use your recovery key to recover your account.'),
      confirm: $t('View options'),
      danger: false
    })
    if (ok) window.dispatchEvent(new CustomEvent('commonplace:settings', { detail: { page: 'computers' } }))
  }
  cp.onRemoved(show)
  cp.protection().then((p) => { if (p.removedHere) show() }).catch(() => {})
}
