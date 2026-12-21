// Fetching from an IMAP account into a shared mailbox. Node only. The
// password is passed in by the desktop app, which keeps it.

import { ImapFlow } from 'imapflow'
import { parseMessage } from './parse.js'
import { addMessages, readAccount, setAccount, messagesMap } from './model.js'

export const FIRST_FETCH = 200 // the newest messages fetched when connecting
export const SINCE_DAYS = 90 // ...from at most this far back
export const MAX_MESSAGE_BYTES = 25 * 1024 * 1024

const isLocal = (host) => /^(localhost|127\.0\.0\.1|::1)$/.test(String(host))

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

// New mail since last time (or the newest, the first time), into ydoc.
// Read-only on the server: nothing is marked read, moved or deleted there.
export async function syncMailbox (ydoc, password, { onProgress } = {}) {
  const account = readAccount(ydoc)
  if (!account) return { added: 0 }
  const c = client(account, password)
  let added = 0
  try {
    await c.connect()
    const box = await c.mailboxOpen(account.folder || 'INBOX', { readOnly: true })
    const validity = String(box.uidValidity)
    let last = account.uidValidity === validity ? Number(account.lastUid) || 0 : 0
    let uids
    if (last) uids = (await c.search({ uid: `${last + 1}:*` }, { uid: true })).filter((u) => u > last)
    else {
      const since = new Date(Date.now() - SINCE_DAYS * 86400e3)
      uids = (await c.search({ since }, { uid: true })).slice(-FIRST_FETCH)
    }
    const known = messagesMap(ydoc)
    const batch = []
    for await (const msg of uids.length ? c.fetch(uids.join(','), { uid: true, flags: true, size: true, source: true }, { uid: true }) : []) {
      last = Math.max(last, msg.uid)
      const id = `${validity}-${msg.uid}`
      if (known.has(id)) continue
      if (msg.size > MAX_MESSAGE_BYTES || !msg.source) continue
      const m = await parseMessage(msg.source)
      batch.push({ ...m, id, uid: msg.uid, folder: account.folder || 'INBOX', seen: msg.flags?.has('\\Seen') ?? true })
      if (batch.length >= 25) { added += batch.length; addMessages(ydoc, batch.splice(0)); onProgress?.(added) }
    }
    if (batch.length) { added += batch.length; addMessages(ydoc, batch) }
    setAccount(ydoc, { uidValidity: validity, lastUid: last, syncedAt: Date.now(), error: '' })
    return { added }
  } catch (err) {
    setAccount(ydoc, { error: explain(err), errorAt: Date.now() })
    return { added, error: explain(err) }
  } finally {
    await c.logout().catch(() => {})
  }
}

// What went wrong, in words a person can act on.
export function explain (err) {
  const s = `${err?.responseText || ''} ${err?.message || ''} ${err?.code || ''}`
  if (err?.authenticationFailed || /AUTHENTICATIONFAILED|Invalid credentials|LOGIN failed|authenticat/i.test(s)) {
    return 'The account didn’t accept that sign-in. Check the address and password; Gmail and others need an app password, not your usual one.'
  }
  if (/ENOTFOUND|EAI_AGAIN/.test(s)) return 'That mail server couldn’t be found. Check the server name.'
  if (/ECONNREFUSED|ETIMEDOUT|timeout/i.test(s)) return 'The mail server didn’t answer. Check the server and port, or try again later.'
  if (/certificate|self.signed|CERT/i.test(s)) return 'The mail server’s certificate isn’t trusted, so the connection was stopped.'
  if (/NONEXISTENT|Mailbox doesn't exist|not exist/i.test(s)) return 'That folder isn’t in the account.'
  return (err?.message || 'Something went wrong talking to the mail server.').slice(0, 200)
}
