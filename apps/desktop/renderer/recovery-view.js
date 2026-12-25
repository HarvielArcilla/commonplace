// Recovery: making a backup and its recovery key (in your profile), and
// restoring one on a new computer (from an empty Drive).

import { $t } from '@commonplace/words'
import { $, el, ago, toast, dialog, cleanError, confirmAction } from './ui.js'
import { cp } from './state.js'

// ---- the Recovery section of the profile -------------------------------------------

export async function renderRecovery () {
  const box = $('#profile-recovery-body')
  const s = await cp.backupStatus()
  if (!s.on) {
    box.replaceChildren(
      el('p', { class: 'fineprint-plain' }, $t('If you lose this computer and have no other, a backup lets you recover your identity, folders and files on a new one. It updates once a day while commonplace is running, and can be opened only with your recovery key.')),
      el('div', { class: 'computer-actions' }, el('button', { type: 'button', class: 'btn', onclick: makeBackup }, $t('Create a backup…'))))
    return
  }
  box.replaceChildren(
    el('p', { class: 'backup-where' }, el('span', { class: 'person-note' }, $t('Backup location')), el('code', { class: 'relay-key', title: s.path }, s.path)),
    el('p', { class: s.error ? 'error' : 'fineprint-plain' }, s.error || (s.lastAt ? $t('Last backed up {ago}.', { ago: ago(s.lastAt) }) : $t('The first backup runs within an hour.'))),
    el('div', { class: 'computer-actions' },
      el('button', { type: 'button', class: 'btn', onclick: async () => { await cp.refreshBackup(); renderRecovery(); toast($t('Backed up')) } }, $t('Back up now')),
      el('button', { type: 'button', class: 'btn btn-quiet btn-danger', onclick: stopBackup }, $t('Turn off backup'))))
}

// -> whether one was made.
export async function makeBackup () {
  let made
  try { made = await cp.createBackup() } catch (err) { toast(cleanError(err)); return false }
  if (!made) return false
  renderRecovery()
  const p = await cp.protection()
  const res = await showRecoveryKey(made.recoveryKey, { offerProtection: p.canTurnOn })
  if (res?.data?.protect) {
    try { await cp.turnOnProtection(made.recoveryKey); toast($t('Your account is protected by this key')) } catch (err) { toast(cleanError(err)) }
  }
  return true
}

// Shown once. The key is never stored anywhere, so it can't be shown again.
// offerProtection: also offer to protect the account with it (per-computer
// keys; see Your computers).
async function showRecoveryKey (key, { offerProtection = false } = {}) {
  const copy = el('button', { type: 'button', class: 'btn', onclick: async () => { await cp.copyText(key); toast($t('Recovery key copied')) } }, $t('Copy'))
  return dialog({
    title: $t('Your recovery key'),
    body: $t('Write this down or store it in a password manager. You need both this key and the backup file to restore. It’s shown only once, and commonplace doesn’t keep a copy.'),
    fields: [
      el('div', { class: 'move-code-row' }, el('code', { class: 'move-code recovery-key' }, key), copy),
      el('p', { class: 'fineprint-plain' }, $t('Anyone with both the backup file and this key can take over your account. Store them separately.')),
      offerProtection ? el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'protect', checked: true }), $t('Also protect my account with this key, so that removing a lost computer revokes its access')) : null,
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'saved' }), $t('I’ve saved my recovery key'))
    ],
    confirm: $t('Done'),
    cancel: null,
    required: true,
    validate: (d) => (d.saved ? null : $t('Save the key first. The backup can’t be opened without it.'))
  })
}

async function stopBackup () {
  const ok = await confirmAction({
    title: $t('Turn off backup?'),
    body: $t('The backup file isn’t deleted, but it no longer receives changes. To back up again, create a new backup with a new recovery key.'),
    confirm: $t('Turn off backup')
  })
  if (!ok) return
  await cp.stopBackup()
  renderRecovery()
}

// ---- restoring on a new computer --------------------------------------------------

export async function restoreDialog () {
  const file = await cp.pickBackup()
  if (!file) return
  let problem = ''
  let typed = ''
  for (;;) {
    const input = el('input', { name: 'key', value: typed, placeholder: 'XXXXX-XXXXX-XXXXX-XXXXX-XXXXX', autocomplete: 'off', spellcheck: 'false', class: 'recovery-input' })
    const res = await dialog({
      title: $t('Restore from a backup'),
      body: $t('This restores your identity, folders and files on this computer as of the backup. Newer changes arrive from your collaborators and your other computers when they’re online.'),
      fields: [
        el('p', { class: 'fineprint-plain' }, file),
        el('label', { class: 'field' }, $t('Recovery key'), input),
        problem ? el('p', { class: 'error' }, problem) : null
      ],
      confirm: $t('Restore'),
      validate: (d) => (d.key.replace(/[\s-]/g, '').length === 25 ? null : $t('A recovery key has 25 letters and numbers.'))
    })
    if (res?.action !== 'confirm') return
    typed = res.data.key
    toast($t('Restoring…'))
    try {
      const r = await cp.restoreBackup(file, res.data.key)
      toast($t('{n, plural, one {# file} other {# files}} restored', { n: r.count }))
      return
    } catch (err) {
      problem = cleanError(err) // ask again, saying what went wrong
    }
  }
}
