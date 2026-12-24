// commonMail window: a mailbox the team reads together. One computer (or a
// few) connects the account and fetches the mail; everyone with the
// mailbox reads it. The password stays on the computer that connected.

import { readAccount, readMessages, ACCOUNT, MESSAGES } from '@commonplace/mail/model'
import { $, el, toast, cleanError, dialog, ago } from './ui.js'
import { cp } from './state.js'
import { setToolbar } from './toolbar.js'
import { createReader } from './mail-reader.js'

// Servers for addresses people commonly have, filled in for them.
const KNOWN = [
  [/@(gmail|googlemail)\.com$/, { host: 'imap.gmail.com', tip: 'Gmail needs an app password: turn on 2-step verification, then make one in your Google Account under Security.' }],
  [/@(icloud|me|mac)\.com$/, { host: 'imap.mail.me.com', tip: 'iCloud needs an app-specific password, made at account.apple.com.' }],
  [/@yahoo\.[a-z.]+$/, { host: 'imap.mail.yahoo.com', tip: 'Yahoo needs an app password, made in your account’s security settings.' }],
  [/@aol\.com$/, { host: 'imap.aol.com', tip: 'AOL needs an app password.' }],
  [/@(fastmail\.(com|fm))$/, { host: 'imap.fastmail.com', tip: 'Fastmail needs an app password, made under Settings › Privacy & Security.' }],
  [/@(outlook|hotmail|live|msn)\.[a-z.]+$/, { host: 'outlook.office365.com', tip: 'Outlook accounts only allow Microsoft’s own sign-in, which commonplace can’t do yet, so this will be refused.' }]
]
const guess = (user) => KNOWN.find(([re]) => re.test(user.toLowerCase()))?.[1] || { host: user.includes('@') ? `imap.${user.split('@')[1]}` : '', tip: '' }

export function mountMail (o, { connect: startConnect = false } = {}) {
  const v = { o, writable: true, status: { here: false, syncing: false } }
  v.reader = createReader({ docId: o.docId, empty: 'No mail yet.' })
  v.setup = el('div', { class: 'mail-setup' })
  v.root = el('div', { class: 'mail-holder' })
  v.margin = el('nav', { class: 'mail-nav', 'aria-label': 'Mailbox' })
  $('#desk').replaceChildren(v.root)
  setToolbar([])

  const draw = () => render(v)
  const account = o.ydoc.getMap(ACCOUNT)
  const messages = o.ydoc.getMap(MESSAGES)
  account.observe(draw)
  messages.observe(draw)
  const refresh = async () => { try { v.status = await cp.mailStatus(o.docId) } catch {} render(v) }
  v.timer = setInterval(refresh, 4000)
  refresh()
  // (Made to connect one: straight to signing in.)
  if (startConnect && !readAccount(o.ydoc)) setTimeout(() => connect(v, { fresh: true }), 50)

  return {
    focus: () => v.reader.search.focus(),
    margin: { get element () { return drawMargin(v) } },
    setEditable (writable) { if (writable !== v.writable) { v.writable = writable; render(v) } },
    notes () {
      const n = messages.size
      return n ? [{ text: `${n} message${n === 1 ? '' : 's'}` }] : []
    },
    exportFormats: {},
    noHistory: true, // (it's a copy of what the mail server has)
    comments: false,
    destroy () {
      clearInterval(v.timer)
      account.unobserve(draw)
      messages.unobserve(draw)
    }
  }
}

function render (v) {
  const a = readAccount(v.o.ydoc)
  if (!a) {
    v.root.replaceChildren(setupCard(v))
  } else {
    if (v.root.firstChild !== v.reader.root) v.root.replaceChildren(v.reader.root)
    v.reader.empty = v.status.syncing || !a.syncedAt ? 'Fetching mail…' : 'Nothing in the last 90 days.'
    v.reader.show(readMessages(v.o.ydoc))
  }
  v.o.refreshMargin?.()
}

// Before anyone has connected it: what this is, and the button to connect.
function setupCard (v) {
  return el('section', { class: 'mail-setup' },
    el('h2', {}, 'Connect an email account'),
    el('p', {}, 'Mail from the account’s inbox comes here for everyone with this mailbox to read. Your password stays on this computer; nothing is changed on the mail server.'),
    el('p', { class: 'mail-note' }, 'Works with any account that offers IMAP: Gmail, iCloud, Yahoo, Fastmail and most others. A shared address, like hello@ your team, works best.'),
    v.writable
      ? el('button', { type: 'button', class: 'btn btn-primary', onclick: () => connect(v) }, 'Connect an account')
      : el('p', { class: 'mail-note' }, 'Someone who can edit this mailbox can connect it.'))
}

async function connect (v, { fresh = false } = {}) {
  const before = readAccount(v.o.ydoc)
  const user = el('input', { name: 'user', type: 'email', value: before?.user || '', autocomplete: 'off', spellcheck: 'false', placeholder: 'hello@example.org' })
  const host = el('input', { name: 'host', value: before?.host || '', autocomplete: 'off', spellcheck: 'false', placeholder: 'imap.example.org' })
  const port = el('input', { name: 'port', type: 'number', value: String(before?.port || 993), min: '1', max: '65535' })
  const pass = el('input', { name: 'password', type: 'password', autocomplete: 'off' })
  const tip = el('p', { class: 'mail-note' })
  user.addEventListener('input', () => {
    const g = guess(user.value.trim())
    if (!host.dataset.touched) host.value = g.host
    tip.textContent = g.tip
  })
  host.addEventListener('input', () => { host.dataset.touched = '1' })
  const res = await dialog({
    title: before ? 'Connect on this computer' : 'Connect an email account',
    body: el('div', {}, el('p', {}, 'Your password is kept in this computer’s keychain. It’s never shared with anyone, including the people who have this mailbox.'), tip),
    confirm: 'Connect',
    fields: [
      el('label', { class: 'field' }, 'Email address', user),
      el('label', { class: 'field' }, 'Password', pass),
      el('div', { class: 'field-row' }, el('label', { class: 'field' }, 'Mail server (IMAP)', host), el('label', { class: 'field field-narrow' }, 'Port', port))
    ],
    validate: (d) => (!d.user.trim() ? 'Enter the email address.' : !d.password ? 'Enter the password.' : !d.host.trim() ? 'Enter the mail server.' : null)
  })
  if (res?.action !== 'confirm') {
    // (Made only to connect, and not connected: not left lying around.)
    if (fresh && !readAccount(v.o.ydoc)) {
      await cp.trashFile(v.o.docId).catch(() => {})
      document.querySelector('[data-action="back"]')?.click()
    }
    return
  }
  toast('Signing in…')
  try {
    await cp.mailConnect(v.o.docId, { user: res.data.user, password: res.data.password, host: res.data.host, port: Number(res.data.port) || 993 })
    // (Named for the address, unless someone named it already.)
    const meta = v.o.ydoc.getMap('meta')
    if (['Mail', 'Untitled mailbox', ''].includes(meta.get('title') || '')) meta.set('title', res.data.user.trim())
    toast('Connected. Fetching the newest mail…')
  } catch (err) {
    toast(cleanError(err), null, { timeout: 8000 })
  }
  v.status = await cp.mailStatus(v.o.docId).catch(() => v.status)
  render(v)
}

// The margin: the account, how fresh it is, and what you can do here.
function drawMargin (v) {
  const a = readAccount(v.o.ydoc)
  const s = v.status
  if (!a) { v.margin.replaceChildren(el('p', { class: 'nav-empty' }, 'Not connected yet.')); return v.margin }
  const unread = readMessages(v.o.ydoc).filter((m) => m.seen === false).length
  const fresh = s.syncing ? 'Checking for new mail…' : a.syncedAt ? `Checked ${ago(a.syncedAt)}` : 'Not fetched yet'
  v.margin.replaceChildren(
    el('section', { class: 'nav-group' },
      el('p', { class: 'margin-heading' }, 'Mailbox'),
      el('ul', {}, el('li', {}, el('button', { type: 'button', class: 'nav-row', 'aria-pressed': 'true' },
        el('span', { class: 'nav-row-label' }, a.folder === 'INBOX' ? 'Inbox' : a.folder),
        el('span', { class: 'nav-row-count' }, unread ? `${unread} unread` : ''))))),
    el('section', { class: 'nav-group mail-account' },
      el('p', { class: 'margin-heading' }, 'Account'),
      el('p', { class: 'mail-user', title: a.user }, a.user),
      el('p', { class: 'mail-note' }, fresh, s.here ? ' on this computer' : a.keeper ? ` by ${a.keeper}` : ''),
      a.error ? el('p', { class: 'mail-error', role: 'alert' }, a.error) : null,
      s.here
        ? el('div', { class: 'mail-actions' },
          el('button', { type: 'button', class: 'btn btn-quiet', disabled: s.syncing || null, onclick: async () => { v.status = { ...s, syncing: true }; render(v); try { await cp.mailSync(v.o.docId) } catch (err) { toast(cleanError(err)) } v.status = await cp.mailStatus(v.o.docId); render(v) } }, 'Check now'),
          el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => forget(v) }, 'Disconnect here'))
        : v.writable ? el('div', { class: 'mail-actions' }, el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => connect(v) }, 'Connect on this computer too')) : null))
  return v.margin
}

async function forget (v) {
  const res = await dialog({
    title: 'Disconnect on this computer?',
    body: 'This computer forgets the password and stops fetching mail. The mail already here stays for everyone; another computer that connected keeps fetching.',
    confirm: 'Disconnect',
    danger: true
  })
  if (res?.action !== 'confirm') return
  await cp.mailForget(v.o.docId)
  v.status = await cp.mailStatus(v.o.docId)
  render(v)
}
