// commonMail window: a mailbox the team reads and answers together. One
// computer (or a few) connects the account, fetches the mail and sends what's
// written; everyone with the mailbox reads it and can write. The password stays on the computer that connected.

import { $t } from '@commonplace/words'
import { markSeen, readAccount, readMessages, smtpFor, ACCOUNT, MESSAGES } from '@commonplace/mail/model'
import { answer, DRAFTS, FAILED, FILES, forward, newDraft, NOTES, readDraft, readDrafts, readWork, UNSURE, WAITING, wordsFor, WORK, workOn } from '@commonplace/mail/drafts'
import { $, el, toast, cleanError, dialog, ago } from './ui.js'
import { cp, state } from './state.js'
import { icons } from './icons.js'
import { labeledButton, setToolbar, toolbarGroups } from './toolbar.js'
import { createReader } from './mail-reader.js'
import { compose } from './mail-compose.js'
import { inviteCard, teamNotes, workBar, workMark } from './mail-team.js'

// Servers for addresses people commonly have, filled in for them.
const KNOWN = [
  [/@(gmail|googlemail)\.com$/, { host: 'imap.gmail.com', tip: $t('Gmail requires an app password. Turn on 2-Step Verification, then create one in your Google Account under Security.') }],
  [/@(icloud|me|mac)\.com$/, { host: 'imap.mail.me.com', tip: $t('iCloud requires an app-specific password, created at account.apple.com.') }],
  [/@yahoo\.[a-z.]+$/, { host: 'imap.mail.yahoo.com', tip: $t('Yahoo requires an app password, created in your account’s security settings.') }],
  [/@aol\.com$/, { host: 'imap.aol.com', tip: $t('AOL requires an app password.') }],
  [/@(fastmail\.(com|fm))$/, { host: 'imap.fastmail.com', tip: $t('Fastmail requires an app password, created under Settings › Privacy & Security.') }],
  [/@(outlook|hotmail|live|msn)\.[a-z.]+$/, { host: 'outlook.office365.com', tip: $t('Outlook accounts only allow Microsoft’s own sign-in, which commonplace doesn’t support yet, so this connection will be refused.') }]
]
const guess = (user) => KNOWN.find(([re]) => re.test(user.toLowerCase()))?.[1] || { host: user.includes('@') ? `imap.${user.split('@')[1]}` : '', tip: '' }

export function mountMail (o, { connect: startConnect = false } = {}) {
  const { ydoc } = o
  const v = { o, ydoc, writable: true, status: { here: false, syncing: false, sends: false }, room: 'open', noting: new Map(), writing: null }
  v.reader = createReader({
    docId: o.docId,
    empty: $t('No mail yet.'),
    team: {
      gather: (all) => { v.all = withWork(v, all); return v.all.filter(ROOMS[v.room].has) },
      picked: (t) => { if (v.writable) markSeen(v.ydoc, t.messages) },
      mark: workMark,
      bar: (t) => workBar(v, t),
      below: (t) => below(v, t),
      card: (m) => inviteCard(v, m)
    }
  })
  v.root = el('div', { class: 'mail-holder' })
  v.margin = el('nav', { class: 'mail-nav', 'aria-label': $t('Mailbox') })
  $('#desk').replaceChildren(v.root)
  renderToolbar(v)

  const draw = () => { cancelAnimationFrame(v.soon); v.soon = requestAnimationFrame(() => render(v)) }
  const roots = [ACCOUNT, MESSAGES, DRAFTS, FILES, WORK, NOTES].map((name) => ydoc.getMap(name))
  for (const r of roots) r.observe(draw)
  const refresh = async () => {
    const was = JSON.stringify(v.status)
    try { v.status = await cp.mailStatus(o.docId) } catch {}
    if (JSON.stringify(v.status) !== was) render(v); else o.refreshMargin?.()
  }
  v.timer = setInterval(refresh, 4000)
  render(v)
  refresh()
  // (Made to connect one: straight to signing in.)
  if (startConnect && !readAccount(ydoc)) setTimeout(() => connect(v, { fresh: true }), 50)

  return {
    focus: () => v.reader.search.focus(),
    margin: { get element () { return drawMargin(v) } },
    setEditable (writable) { if (writable !== v.writable) { v.writable = writable; render(v) } },
    notes () {
      const n = ydoc.getMap(MESSAGES).size
      return n ? [{ text: $t('{n, plural, one {# message} other {# messages}}', { n }) }] : []
    },
    exportFormats: {},
    noHistory: true, // (it's a copy of what the mail server has)
    comments: false,
    destroy () {
      clearInterval(v.timer)
      cancelAnimationFrame(v.soon)
      for (const r of roots) r.unobserve(draw)
      v.writing?.box.destroy()
    }
  }
}

// ---- which conversations --------------------------------------------------------

const from = (t) => t.messages.some((m) => !m.sentFrom)
const ROOMS = {
  open: { name: $t('Inbox'), has: (t) => from(t) && !t.work.done },
  mine: { name: $t('Assigned to me'), has: (t) => t.work.who === state.me.userId && !t.work.done },
  nobody: { name: $t('Unassigned'), has: (t) => from(t) && !t.work.who && !t.work.done && !t.answered },
  done: { name: $t('Done'), has: (t) => t.work.done },
  sent: { name: $t('Sent'), has: (t) => t.messages.some((m) => m.sentFrom) },
  all: { name: $t('All mail'), has: () => true }
}
function withWork (v, all) {
  const work = readWork(v.ydoc)
  return all.map((t) => ({ ...t, work: workOn(work, t.messages), answered: Boolean(t.last.sentFrom) }))
}

function render (v) {
  const a = readAccount(v.ydoc)
  if (!a) {
    v.root.replaceChildren(setupCard(v))
  } else {
    const list = readDrafts(v.ydoc)
    // (What's being written may have been sent, or thrown away by somebody.)
    if (v.writing && !list.some((d) => d.id === v.writing.id)) stopWriting(v)
    const shown = v.writing?.alone ? v.page : v.reader.root
    if (v.root.firstChild !== shown) v.root.replaceChildren(shown)
    v.reader.empty = v.status.syncing || !a.syncedAt ? $t('Fetching mail…') : v.room === 'open' ? $t('No messages waiting.') : $t('No messages here.')
    const messages = readMessages(v.ydoc)
    v.reader.show(messages)
    v.reader.redraw()
    v.writing?.box.redraw()
  }
  v.o.refreshMargin?.()
}

// ---- writing ----------------------------------------------------------------------

const me = () => ({ by: state.me.userId, byName: state.me.name })

// Opens a draft: with the conversation it's in, or on a page of its own.
function write (v, id) {
  stopWriting(v)
  const d = readDraft(v.ydoc, id)
  if (!d) return
  const t = d.answers && v.all?.find((x) => x.messages.some((m) => m.id === d.answers.id))
  const box = compose({ v, id, done: (how) => { stopWriting(v); if (how === 'sent' && !t) v.room = 'sent'; render(v) } })
  v.writing = { id, box, alone: !t, on: t?.id || null }
  if (t) {
    if (!ROOMS[v.room].has(t)) v.room = 'all'
    render(v)
    if (v.reader.picked !== t.id) v.reader.pick(t.id)
  } else {
    v.page = el('div', { class: 'mail-page' }, el('h1', { class: 'mail-title' }, d.subject?.startsWith('Fwd:') ? $t('Forward') : $t('New message')), box.element)
    render(v)
  }
  box.element.scrollIntoView({ block: 'nearest' })
  box.focus()
}
function stopWriting (v) { v.writing?.box.destroy(); v.writing = null }
const start = (v, fields) => write(v, newDraft(v.ydoc, { ...me(), ...fields }))

// Under a conversation: answering it, what's being written, and what the
// team says about it.
function below (v, t) {
  if (v.writing?.on === t.id) return [v.writing.box.element, teamNotes(v, t)]
  const last = [...t.messages].reverse().find((m) => !m.sentFrom) || t.last
  const mine = readAccount(v.ydoc)?.user || ''
  const many = [...last.to, ...last.cc].filter((x) => x.address !== mine).length > 0
  const ids = new Set(t.messages.map((m) => m.id))
  const begun = readDrafts(v.ydoc).filter((d) => ids.has(d.answers?.id))
  return [
    ...begun.map((d) => el('button', { type: 'button', class: 'mail-begun', onclick: () => write(v, d.id) }, el('b', {}, d.state === WAITING ? $t('Waiting to send') : [FAILED, UNSURE].includes(d.state) ? $t('Not sent') : $t('Draft')), ' ' + $t('by {byName}:', { byName: d.byName || $t('Someone') }) + ' ', (wordsFor(v.ydoc, d.id)?.toString() || d.subject || '').slice(0, 120))),
    v.writable
      ? el('div', { class: 'mail-send' },
        el('button', { type: 'button', class: 'btn', onclick: () => start(v, answer(last, { mine })) }, $t('Reply')),
        many ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => start(v, answer(last, { mine, all: true })) }, $t('Reply to all')) : null,
        el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => start(v, forward(last)) }, $t('Forward')))
      : null,
    teamNotes(v, t)
  ]
}

function renderToolbar (v) {
  setToolbar(toolbarGroups([[labeledButton('newMail', $t('New message'), icons.compose, () => (readAccount(v.ydoc) ? start(v, {}) : connect(v)))]]))
}

// Before anyone has connected it: what this is, and the button to connect.
function setupCard (v) {
  return el('section', { class: 'mail-setup' },
    el('h2', {}, $t('Connect an email account')),
    el('p', {}, $t('Mail from the account’s inbox appears here for everyone with this mailbox to read, answer and assign. Your password stays on this computer, and nothing is moved or deleted on the mail server.')),
    el('p', { class: 'mail-note' }, $t('Works with any account that offers IMAP, including Gmail, iCloud, Yahoo and Fastmail. A shared address, such as hello@ your team, works best.')),
    v.writable
      ? el('button', { type: 'button', class: 'btn btn-primary', onclick: () => connect(v) }, $t('Connect an account'))
      : el('p', { class: 'mail-note' }, $t('Only someone who can edit this mailbox can connect it.')))
}

async function connect (v, { fresh = false } = {}) {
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
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'others', checked: v.status.others || null }), $t('Let others in this mailbox send from this computer without asking'))
    ],
    validate: (d) => (!d.user.trim() ? $t('Enter the email address.') : !d.password ? $t('Enter the password.') : !d.host.trim() ? $t('Enter the mail server.') : null)
  })
  if (res?.action !== 'confirm') {
    // (Made only to connect, and not connected: not left lying around.)
    if (fresh && !readAccount(v.o.ydoc)) {
      await cp.trashFile(v.o.docId).catch(() => {})
      document.querySelector('[data-action="back"]')?.click()
    }
    return
  }
  toast($t('Signing in…'))
  try {
    const got = await cp.mailConnect(v.o.docId, { ...res.data, port: Number(res.data.port) || 993, smtpPort: Number(res.data.smtpPort) || 465 })
    // (Named for the address, unless someone named it already.)
    const meta = v.o.ydoc.getMap('meta')
    if ([$t('Mail'), $t('Untitled mailbox'), ''].includes(meta.get('title') || '')) meta.set('title', res.data.user.trim())
    toast(got.sends ? $t('Connected. Fetching the newest mail…') : $t('Connected for receiving mail. Sending isn’t set up{hasWhy, select, true {: {why}} other {.}}', { why: got.why ? got.why : '', hasWhy: Boolean(got.why) }), null, { timeout: got.sends ? 3500 : 9000 })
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
  if (!a) { v.margin.replaceChildren(el('p', { class: 'nav-empty' }, $t('Not connected yet.'))); return v.margin }
  const all = v.all || []
  const count = (room) => all.filter(ROOMS[room].has).length
  const drafts = readDrafts(v.ydoc)
  const unread = all.filter((t) => ROOMS.open.has(t) && t.unread).length
  const fresh = s.syncing ? $t('Checking for new mail…') : a.syncedAt ? $t('Checked {ago}', { ago: ago(a.syncedAt) }) : $t('Not fetched yet')
  const go = (room) => { v.room = room; if (v.writing?.alone) stopWriting(v); v.reader.pane.scrollTop = 0; render(v) }
  const row = (room, says) => el('li', {}, el('button', { type: 'button', class: 'nav-row', 'aria-pressed': String(v.room === room && !v.writing?.alone), onclick: () => go(room) },
    el('span', { class: 'nav-row-label' }, ROOMS[room].name), el('span', { class: 'nav-row-count' }, says || '')))
  const number = (room) => { const n = count(room); return n ? String(n) : '' }
  v.margin.replaceChildren(...[
    el('section', { class: 'nav-group' },
      el('p', { class: 'margin-heading' }, $t('Mailbox')),
      el('ul', {}, row('open', unread ? `${unread} unread` : ''), row('mine', number('mine')), row('nobody', number('nobody')), row('done'), row('sent'), row('all'))),
    drafts.length
      ? el('section', { class: 'nav-group' }, el('p', { class: 'margin-heading' }, $t('Draft')),
        el('ul', {}, ...drafts.slice(0, 30).map((d) => el('li', {}, el('button', { type: 'button', class: 'nav-row', title: $t('By {byName}', { byName: d.byName || $t('someone') }), 'aria-pressed': String(v.writing?.id === d.id), onclick: () => write(v, d.id) },
          el('span', { class: 'nav-row-label' }, d.subject || d.to || $t('New message')), el('span', { class: 'nav-row-count' }, { [WAITING]: 'waiting', [FAILED]: $t('not sent'), [UNSURE]: $t('status unknown') }[d.state] || ''))))))
      : null,
    el('section', { class: 'nav-group mail-account' },
      el('p', { class: 'margin-heading' }, $t('Account')),
      el('p', { class: 'mail-user', title: a.user }, a.user),
      el('p', { class: 'mail-note' }, s.here ? $t('{checked} on this computer', { checked: fresh }) : a.keeper ? $t('{checked} by {keeper}', { checked: fresh, keeper: a.keeper }) : fresh),
      a.error ? el('p', { class: 'mail-error', role: 'alert' }, a.error) : null,
      s.here && !s.sends ? el('p', { class: 'mail-note' }, $t('Receiving only. The outgoing server isn’t set up here.')) : null,
      s.here
        ? el('div', { class: 'mail-actions' },
          el('button', { type: 'button', class: 'btn btn-quiet', disabled: s.syncing || null, onclick: () => fetchMail(v) }, $t('Check now')),
          el('button', { type: 'button', class: 'btn btn-quiet', disabled: s.syncing || null, onclick: () => fetchMail(v, { older: true }) }, $t('Fetch older mail')),
          el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => settings(v) }, $t('Set up sending')),
          el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => forget(v) }, $t('Disconnect here')))
        : v.writable ? el('div', { class: 'mail-actions' }, el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => connect(v) }, $t('Also connect on this computer'))) : null)
  ].filter(Boolean))
  return v.margin
}

async function fetchMail (v, { older = false } = {}) {
  v.status = { ...v.status, syncing: true }
  render(v)
  try {
    const res = await cp.mailSync(v.o.docId, { older })
    if (res.error) toast(res.error)
    else if (older) toast(res.added ? $t('Fetched {added, plural, one {# older message} other {# older messages}}.', { added: res.added }) : $t('There are no older messages.'))
  } catch (err) { toast(cleanError(err)) }
  v.status = await cp.mailStatus(v.o.docId)
  render(v)
}

// How mail goes out from this computer.
async function settings (v) {
  const s = v.status
  const others = el('input', { type: 'checkbox', name: 'others', checked: s.others || null })
  const res = await dialog({
    title: $t('Set up sending from this computer'),
    fields: [
      el('label', { class: 'field' }, $t('Signature'), el('textarea', { name: 'signature', rows: '4', placeholder: $t('Your name, or your team’s name') }, s.signature || '')),
      el('label', { class: 'check' }, others, $t('Send messages from others in this mailbox without asking me')),
      el('p', { class: 'fineprint-plain' }, $t('Everyone who can edit the mailbox can then send mail from this address. If this is off, their messages wait for you to send them.'))
    ],
    extraActions: [{ label: s.sends ? $t('Sign in again') : $t('Set up sending'), value: 'again' }]
  })
  if (res?.action === 'again') return connect(v)
  if (res?.action !== 'confirm') return
  await cp.mailSignature(v.o.docId, res.data.signature)
  if (res.data.others !== s.others) await cp.mailLetOthers(v.o.docId, res.data.others)
  v.status = await cp.mailStatus(v.o.docId)
  render(v)
}

async function forget (v) {
  const res = await dialog({
    title: $t('Disconnect on this computer?'),
    body: $t('This computer removes the password and stops retrieving mail. Existing messages remain available to everyone, and other connected computers continue to retrieve mail.'),
    confirm: $t('Disconnect'),
    danger: true
  })
  if (res?.action !== 'confirm') return
  await cp.mailForget(v.o.docId)
  v.status = await cp.mailStatus(v.o.docId)
  render(v)
}
