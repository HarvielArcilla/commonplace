// Connecting a mailbox to its account, on this computer: with Microsoft's or
// Google's own sign-in, or an address and password.

import { $t } from '@commonplace/words'
import { readAccount, smtpFor } from '@commonplace/mail/model'
import { cleanError, dialog, el, toast } from './ui.js'
import { signInWith } from './web-account.js'
import { cp } from './state.js'

// Servers for addresses people commonly have, filled in for them.
const KNOWN = [
  [/@(gmail|googlemail)\.com$/, { host: 'imap.gmail.com', tip: $t('Gmail requires an app password. Turn on 2-Step Verification, then create one in your Google Account under Security.') }],
  [/@(icloud|me|mac)\.com$/, { host: 'imap.mail.me.com', tip: $t('iCloud requires an app-specific password, created at account.apple.com.') }],
  [/@yahoo\.[a-z.]+$/, { host: 'imap.mail.yahoo.com', tip: $t('Yahoo requires an app password, created in your account’s security settings.') }],
  [/@aol\.com$/, { host: 'imap.aol.com', tip: $t('AOL requires an app password.') }],
  [/@(fastmail\.(com|fm))$/, { host: 'imap.fastmail.com', tip: $t('Fastmail requires an app password, created under Settings › Privacy & Security.') }],
  [/@(outlook|hotmail|live|msn)\.[a-z.]+$/, { host: 'outlook.office365.com', tip: $t('Outlook accounts only accept Microsoft’s own sign-in. Go back and choose Microsoft.') }]
]
const guess = (user) => KNOWN.find(([re]) => re.test(user.toLowerCase()))?.[1] || { host: user.includes('@') ? `imap.${user.split('@')[1]}` : '', tip: '' }

// Before anyone has connected it: what this is, and the button to connect.
export function setupCard (v) {
  return el('section', { class: 'mail-setup' },
    el('h2', {}, $t('Connect an email account')),
    el('p', {}, $t('Mail from the account’s inbox appears here for everyone with this mailbox to read, answer and assign. The sign-in stays on this computer.')),
    el('p', { class: 'mail-note' }, $t('Works with Microsoft, Gmail, iCloud, Yahoo, Fastmail, and any account that offers IMAP. A shared address, such as hello@ your team, works best.')),
    v.writable
      ? el('button', { type: 'button', class: 'btn btn-primary', onclick: () => connect(v) }, $t('Connect an account'))
      : el('p', { class: 'mail-note' }, $t('Only someone who can edit this mailbox can connect it.')))
}

// What kind of account it is, and then how to sign in to it.
export async function connect (v, { fresh = false } = {}) {
  const ways = await cp.signInWays()
  let picked = null
  const pick = (what) => (e) => { picked = what; e.currentTarget.closest('dialog').close() }
  const way = (what, name, says) => el('button', { type: 'button', class: 'way', onclick: pick(what) }, el('b', {}, name), el('span', {}, says))
  await dialog({
    title: $t('Which account?'),
    confirm: null,
    body: el('div', { class: 'ways' },
      way('microsoft', $t('Microsoft'), $t('Microsoft 365, Outlook.com and Hotmail')),
      way(ways.google.ready ? 'google' : 'password', $t('Google'), $t('Gmail and Google Workspace')),
      way('password', $t('Another account'), $t('iCloud, Yahoo, Fastmail, or your own provider')))
  })
  if (picked === 'password') return withPassword(v, { fresh })
  const got = picked && await signInWith(picked, ways, { what: 'mail', go: () => cp.mailConnectWeb(v.o.docId, picked, { acts: true, user: readAccount(v.o.ydoc)?.user || '' }) })
  if (!got) return notConnected(v, fresh)
  connected(v, got.user, got)
  v.status = await cp.mailStatus(v.o.docId).catch(() => v.status)
  v.redraw()
}

// (Made only to connect, and not connected: not left lying around.)
async function notConnected (v, fresh) {
  if (!fresh || readAccount(v.o.ydoc)) return
  await cp.trashFile(v.o.docId).catch(() => {})
  document.querySelector('[data-action="back"]')?.click()
}

function connected (v, user, got) {
  // (Named for the address, unless someone named it already.)
  const meta = v.o.ydoc.getMap('meta')
  if ([$t('Mail'), $t('Untitled mailbox'), ''].includes(meta.get('title') || '')) meta.set('title', user)
  toast(got.sends ? $t('Connected. Fetching the newest mail…') : $t('Connected for receiving mail. Sending isn’t set up{hasWhy, select, true {: {why}} other {.}}', { why: got.why ? got.why : '', hasWhy: Boolean(got.why) }), null, { timeout: got.sends ? 3500 : 9000 })
}

async function withPassword (v, { fresh = false } = {}) {
  const before = readAccount(v.o.ydoc)
  const user = el('input', { name: 'user', type: 'email', value: before?.user || '', autocomplete: 'off', spellcheck: 'false', placeholder: 'hello@example.org' })
  const host = el('input', { name: 'host', value: before?.host || '', autocomplete: 'off', spellcheck: 'false', placeholder: 'imap.example.org' })
  const port = el('input', { name: 'port', type: 'number', value: String(before?.port || 993), min: '1', max: '65535' })
  const known = before?.smtp || {}
  const smtpHost = el('input', { name: 'smtpHost', value: known.host || '', autocomplete: 'off', spellcheck: 'false', placeholder: 'smtp.example.org' })
  const smtpPort = el('input', { name: 'smtpPort', type: 'number', value: String(known.port || 465), min: '1', max: '65535' })
  const name = el('input', { name: 'name', value: before?.name || '', autocomplete: 'off', placeholder: $t('Garden Club') })
  const pass = el('input', { name: 'password', type: 'password', autocomplete: 'off' })
  const tip = el('p', { class: 'mail-note' })
  user.addEventListener('input', () => {
    const g = guess(user.value.trim())
    if (!host.dataset.touched) host.value = g.host
    fillSmtp()
    tip.textContent = g.tip
  })
  const fillSmtp = () => { if (smtpHost.dataset.touched) return; const out = smtpFor(user.value.trim(), host.value.trim()); smtpHost.value = out.host; smtpPort.value = String(out.port) }
  host.addEventListener('input', () => { host.dataset.touched = '1'; fillSmtp() })
  for (const b of [smtpHost, smtpPort]) b.addEventListener('input', () => { smtpHost.dataset.touched = '1' })
  if (before && !known.host) fillSmtp()
  const res = await dialog({
    title: before ? $t('Connect on this computer') : $t('Connect an email account'),
    body: el('div', {}, el('p', {}, $t('Your password is stored in this computer’s keychain. It’s never shared with anyone, including people who have this mailbox.')), tip),
    confirm: $t('Connect'),
    fields: [
      el('label', { class: 'field' }, $t('Email address'), user),
      el('label', { class: 'field' }, $t('Password'), pass),
      el('div', { class: 'field-row' }, el('label', { class: 'field' }, $t('Mail server (IMAP)'), host), el('label', { class: 'field field-narrow' }, $t('Port'), port)),
      el('div', { class: 'field-row' }, el('label', { class: 'field' }, $t('Outgoing server (SMTP)'), smtpHost), el('label', { class: 'field field-narrow' }, $t('Port'), smtpPort)),
      el('label', { class: 'field' }, $t('Display name'), name),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'others', checked: v.status.others || null }), $t('Let others in this mailbox send from this computer without asking')),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'acts', checked: v.status.here ? v.status.acts || null : true }), $t('Mark as read, move and delete in the account too'))
    ],
    validate: (d) => (!d.user.trim() ? $t('Enter the email address.') : !d.password ? $t('Enter the password.') : !d.host.trim() ? $t('Enter the mail server.') : null)
  })
  if (res?.action !== 'confirm') return notConnected(v, fresh)
  toast($t('Signing in…'))
  try {
    const got = await cp.mailConnect(v.o.docId, { ...res.data, port: Number(res.data.port) || 993, smtpPort: Number(res.data.smtpPort) || 465 })
    connected(v, res.data.user.trim(), got)
  } catch (err) {
    toast(cleanError(err), null, { timeout: 8000 })
  }
  v.status = await cp.mailStatus(v.o.docId).catch(() => v.status)
  v.redraw()
}

// How mail goes out from this computer.
export async function settings (v) {
  const s = v.status
  const others = el('input', { type: 'checkbox', name: 'others', checked: s.others || null })
  const res = await dialog({
    title: $t('Account settings on this computer'),
    fields: [
      el('label', { class: 'field' }, $t('Signature'), el('textarea', { name: 'signature', rows: '4', placeholder: $t('Your name, or your team’s name') }, s.signature || '')),
      el('label', { class: 'check' }, others, $t('Send messages from others in this mailbox without asking me')),
      el('p', { class: 'fineprint-plain' }, $t('Everyone who can edit the mailbox can then send mail from this address. If this is off, their messages wait for you to send them.')),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'acts', checked: s.acts || null }), $t('Mark as read, move and delete in the account too')),
      el('p', { class: 'fineprint-plain' }, $t('Deleted mail goes to the account’s Trash. If this is off, these changes show only in this mailbox.'))
    ],
    extraActions: [{ label: s.sends ? $t('Sign in again') : $t('Set up sending'), value: 'again' }]
  })
  if (res?.action === 'again') return connect(v)
  if (res?.action !== 'confirm') return
  await cp.mailSignature(v.o.docId, res.data.signature)
  if (res.data.acts !== s.acts) await cp.mailActs(v.o.docId, res.data.acts)
  if (res.data.others !== s.others) await cp.mailLetOthers(v.o.docId, res.data.others)
  v.status = await cp.mailStatus(v.o.docId)
  v.redraw()
}

export async function forget (v) {
  const res = await dialog({
    title: $t('Disconnect on this computer?'),
    body: $t('This computer removes the sign-in and stops retrieving mail. Existing messages remain available to everyone, and other connected computers continue to retrieve mail.'),
    confirm: $t('Disconnect'),
    danger: true
  })
  if (res?.action !== 'confirm') return
  await cp.mailForget(v.o.docId)
  v.status = await cp.mailStatus(v.o.docId)
  v.redraw()
}
