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
      el('p', { class: 'fineprint-plain' }, $t('If you lose this computer and have no other, a recovery key brings back your identity, folders and files on a new one. They come from your always-on computer, or from a backup file you keep somewhere safe.')),
      el('div', { class: 'computer-actions' }, el('button', { type: 'button', class: 'btn', onclick: makeBackup }, $t('Set up recovery…'))))
    return
  }
  const row = (name, says, bad = false) => el('p', { class: 'backup-where' }, el('span', { class: 'person-note' }, name), el('span', { class: bad ? 'error' : null }, says))
  box.replaceChildren(...[
    el('p', { class: 'fineprint-plain' }, $t('Your recovery key opens any of these.')),
    ...s.safes.map((c) => row(c.name, c.at ? $t('Ready. Updated {ago}.', { ago: ago(c.at) }) : $t('Waiting for this computer to be online'))),
    s.path ? row($t('Backup file'), s.error || (s.lastAt ? $t('Last backed up {ago}.', { ago: ago(s.lastAt) }) : $t('The first backup runs within an hour.')), Boolean(s.error)) : null,
    s.path ? el('code', { class: 'relay-key', title: s.path }, s.path) : null,
    s.path ? el('p', { class: 'fineprint-plain' }, $t('The file contains your documents, but not photos, videos and other uploads. Those come back from an always-on computer or from people you shared them with.')) : null,
    el('div', { class: 'computer-actions' },
      el('button', { type: 'button', class: 'btn', onclick: async () => { await cp.refreshBackup(); renderRecovery(); toast($t('Backed up')) } }, $t('Back up now')),
      s.path ? null : el('button', { type: 'button', class: 'btn btn-quiet', onclick: async () => { try { await cp.addBackupFile() } catch (err) { toast(cleanError(err)) } renderRecovery() } }, $t('Also keep a backup file…')),
      el('button', { type: 'button', class: 'btn btn-quiet btn-danger', onclick: stopBackup }, $t('Turn off')))
  ].filter(Boolean))
}

// -> whether recovery is set up now. (With an always-on computer, the key is
// enough; without one, there has to be a file.)
export async function makeBackup () {
  let made
  try { made = await cp.createBackup({ file: !(await cp.alwaysOn()).length }) } catch (err) { toast(cleanError(err)); return false }
  if (!made) return false
  renderRecovery()
  const p = await cp.protection()
  const res = await showRecoveryKey(made.recoveryKey, { file: Boolean(made.path), offerProtection: p.canTurnOn })
  if (res?.data?.protect) {
    try { await cp.turnOnProtection(made.recoveryKey); toast($t('Your account is protected by this key')) } catch (err) { toast(cleanError(err)) }
  }
  return true
}

// Shown once. The key is never stored anywhere, so it can't be shown again.
// offerProtection: also offer to protect the account with it (per-computer
// keys; see Your computers).
async function showRecoveryKey (key, { file = false, offerProtection = false } = {}) {
  const copy = el('button', { type: 'button', class: 'btn', onclick: async () => { await cp.copyText(key); toast($t('Recovery key copied')) } }, $t('Copy'))
  return dialog({
    title: $t('Your recovery key'),
    body: file ? $t('Write this down or store it in a password manager. You need both this key and the backup file to restore. It’s shown only once, and commonplace doesn’t keep a copy.') : $t('Write this down or store it in a password manager. If you lose this computer, this key is all you need to get your files back. It’s shown only once, and commonplace doesn’t keep a copy.'),
    fields: [
      el('div', { class: 'move-code-row' }, el('code', { class: 'move-code recovery-key' }, key), copy),
      el('p', { class: 'fineprint-plain' }, file ? $t('Anyone with both the backup file and this key can take over your account. Store them separately.') : $t('Anyone with this key can take over your account. Don’t share it.')),
      offerProtection ? el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'protect', checked: true }), $t('Also protect my account with this key, so that removing a lost computer revokes its access')) : null,
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'saved' }), $t('I’ve saved my recovery key'))
    ],
    confirm: $t('Done'),
    cancel: null,
    required: true,
    validate: (d) => (d.saved ? null : $t('Save the key first. No one can recover your files without it.'))
  })
}

async function stopBackup () {
  const ok = await confirmAction({
    title: $t('Turn off recovery?'),
    body: $t('Your recovery key stops working on your always-on computers. A backup file isn’t deleted, but no longer receives changes. To turn recovery on again, you’ll create a new key.'),
    confirm: $t('Turn off')
  })
  if (!ok) return
  await cp.stopBackup()
  renderRecovery()
}

// ---- restoring on a new computer --------------------------------------------------

export async function restoreDialog () {
  let problem = ''
  let typed = ''
  let file = null
  for (;;) {
    const input = el('input', { name: 'key', value: typed, placeholder: 'XXXXX-XXXXX-XXXXX-XXXXX-XXXXX', autocomplete: 'off', spellcheck: 'false', class: 'recovery-input' })
    const res = await dialog({
      title: $t('Recover your files'),
      body: file ? $t('This restores your identity, folders and files on this computer as of the backup. Newer changes arrive from your collaborators and your other computers when they’re online.') : $t('Enter your recovery key. Your files come back from your always-on computer, which has to be turned on.'),
      fields: [
        el('label', { class: 'field' }, $t('Recovery key'), input),
        file ? el('p', { class: 'fineprint-plain' }, file) : null,
        problem ? el('p', { class: 'error', role: 'alert' }, problem) : null
      ],
      confirm: $t('Recover'),
      extraActions: file ? [] : [{ label: $t('Use a backup file…'), value: 'file' }],
      validate: (d) => (d.key.replace(/[\s-]/g, '').length === 25 ? null : $t('A recovery key has 25 letters and numbers.'))
    })
    if (res?.action === 'file') { typed = input.value; file = await cp.pickBackup(); problem = ''; continue }
    if (res?.action !== 'confirm') return
    typed = res.data.key
    toast(file ? $t('Restoring…') : $t('Looking for your always-on computer. This can take a minute.'), null, { timeout: 60000 })
    try {
      const r = await cp.restoreBackup(file, res.data.key)
      toast($t('{n, plural, one {# file} other {# files}} restored', { n: r.count }))
      return
    } catch (err) {
      problem = cleanError(err) // ask again, saying what went wrong
    }
  }
}
