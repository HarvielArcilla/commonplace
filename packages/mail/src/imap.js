// Fetching from an IMAP account into a shared mailbox. Node only. The
// password is passed in by the desktop app, which keeps it.

import { $t } from '@commonplace/words'
import { ImapFlow } from 'imapflow'
import { parseMessage } from './parse.js'
import { addMessages, readAccount, setAccount, messagesMap } from './model.js'

export const FIRST_FETCH = 200 // the newest messages fetched when connecting
export const SINCE_DAYS = 90 // ...from at most this far back
export const MAX_MESSAGE_BYTES = 25 * 1024 * 1024

export const isLocal = (host) => /^(localhost|127\.0\.0\.1|::1)$/.test(String(host))

// Port 993 is encrypted from the start; otherwise the connection must be
// upgraded (STARTTLS), so a password never crosses the network in the
// clear. (Only a server on this very computer may skip that, for testing.)
export function secureFor (host, port) {
  return Number(port) === 993 || (Number(port) !== 143 && !isLocal(host))
}

export function client ({ host, port, secure, user }, password) {
  const tls = secure !== false
  return new ImapFlow({
    host,
    port: Number(port) || 993,
    secure: tls,
    doSTARTTLS: tls ? undefined : !isLocal(host),
    auth: { user, pass: password },
    logger: false,
    connectionTimeout: 20000,
    greetingTimeout: 15000,
    socketTimeout: 60000
  })
}

// Signing in, to check the details before keeping them.
export async function tryAccount (account, password) {
  const c = client(account, password)
  try {
    await c.connect()
    const box = await c.mailboxOpen(account.folder || 'INBOX', { readOnly: true })
    return { ok: true, exists: box.exists }
  } catch (err) {
    return { ok: false, error: explain(err) }
  } finally {
    await c.logout().catch(() => {})
  }
}

// New mail since last time (or the newest, the first time), into ydoc: from
// the inbox, and what was sent from the account elsewhere, so conversations
// are whole. Read-only on the server: nothing is marked read, moved or
// deleted there. older: the next lot back, instead. Resolves to { added, fresh:
// the ids of what's new, error }.
//
// account: what this computer signed in to, and not what the mailbox says:
// anyone who can change the mailbox could name a server of theirs there, and
// be sent the password.
export async function syncMailbox (ydoc, account, password, { onProgress, older = false } = {}) {
  const c = client(account, password)
  const fresh = []
  try {
    await c.connect()
    const inbox = account.folder || 'INBOX'
    const sent = (await c.list()).find((b) => b.specialUse === '\\Sent')?.path
    for (const path of [...new Set([inbox, sent].filter(Boolean))]) await fetchFrom(c, ydoc, account, path, { sent: path === sent && path !== inbox, older, fresh, onProgress })
    setAccount(ydoc, { syncedAt: Date.now(), error: '' })
    return { added: fresh.length, fresh }
  } catch (err) {
    setAccount(ydoc, { error: explain(err), errorAt: Date.now() })
    return { added: fresh.length, fresh, error: explain(err) }
  } finally {
    await c.logout().catch(() => {})
  }
}

// One folder. Where we'd got to is under 'box:<folder>': { validity, first,
// last }. (A server that numbers its messages again says so, by validity.)
async function fetchFrom (c, ydoc, account, path, { sent, older, fresh, onProgress }) {
  const box = await c.mailboxOpen(path, { readOnly: true })
  const validity = String(box.uidValidity)
  const was = readAccount(ydoc)?.[`box:${path}`]
  let { first, last } = was?.validity === validity ? was : { first: 0, last: 0 }
  let uids
  if (older) uids = first > 1 ? (await c.search({ uid: `1:${first - 1}` }, { uid: true })).slice(-FIRST_FETCH) : []
  else if (last) uids = (await c.search({ uid: `${last + 1}:*` }, { uid: true })).filter((u) => u > last)
  else uids = (await c.search({ since: new Date(Date.now() - SINCE_DAYS * 86400e3) }, { uid: true })).slice(-FIRST_FETCH)
  const known = messagesMap(ydoc)
  // (One sent from here is here already: now it's known where the account has it.)
  const ours = sent ? new Map([...known.entries()].filter(([, m]) => m.sentFrom && !m.uid).map(([id, m]) => [m.messageId, id])) : null
  const batch = []
  const keep = () => { fresh.push(...batch.map((m) => m.id)); addMessages(ydoc, batch.splice(0)); onProgress?.(fresh.length) }
  for await (const msg of uids.length ? c.fetch(uids.join(','), { uid: true, flags: true, size: true, source: true }, { uid: true }) : []) {
    last = Math.max(last, msg.uid)
    first = first ? Math.min(first, msg.uid) : msg.uid
    const id = `${sent ? 's' : ''}${validity}-${msg.uid}`
    if (known.has(id) || msg.size > MAX_MESSAGE_BYTES || !msg.source) continue
    let m
    try { m = await parseMessage(msg.source) } catch { continue } // (one that can't be read doesn't hold up the rest)
    if (ours?.has(m.messageId)) { const here = ours.get(m.messageId); known.set(here, { ...known.get(here), uid: msg.uid, folder: path }); continue }
    batch.push({ ...m, id, uid: msg.uid, folder: path, seen: sent || (msg.flags?.has('\\Seen') ?? true), ...(sent ? { sentFrom: account.user } : {}) })
    if (batch.length >= 25) keep()
  }
  keep()
  setAccount(ydoc, { [`box:${path}`]: { validity, first, last, all: older ? uids.length < FIRST_FETCH : Boolean(was?.all) } })
}

// What went wrong, in words a person can act on.
export function explain (err) {
  const s = `${err?.responseText || ''} ${err?.message || ''} ${err?.code || ''}`
  if (err?.authenticationFailed || /AUTHENTICATIONFAILED|Invalid credentials|LOGIN failed|authenticat/i.test(s)) {
    return 'The account didn’t accept that sign-in. Check the address and password; Gmail and others need an app password, not your usual one.'
  }
  if (/ENOTFOUND|EAI_AGAIN/.test(s)) return $t('The mail server couldn’t be found. Check the server name.')
  if (/ECONNREFUSED|ETIMEDOUT|timeout/i.test(s)) return $t('The mail server didn’t respond. Check the server and port, or try again later.')
  if (/certificate|self.signed|CERT/i.test(s)) return $t('The mail server’s certificate isn’t trusted, so the connection was stopped.')
  if (/NONEXISTENT|Mailbox doesn't exist|not exist/i.test(s)) return $t('This folder doesn’t exist in the account.')
  return (err?.message || 'Something went wrong talking to the mail server.').slice(0, 200)
}
