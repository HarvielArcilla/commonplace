// An IMAP account and a shared mailbox, kept in step. Node only. What it
// signs in with is passed in by the desktop app, which keeps it.

import { $t } from '@commonplace/words'
import { ImapFlow } from 'imapflow'
import { parseMessage } from './parse.js'
import { addMessages, readAccount, setAccount, messagesMap } from './model.js'
import { filedNow, folderIn, followed, isPlace, unfile } from './filing.js'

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

// key: a password, or { token } from the provider's own sign-in.
export const authFor = (user, key) => (key?.token ? { user, accessToken: key.token } : { user, pass: key })

export function client ({ host, port, secure, user }, key, more = {}) {
  const tls = secure !== false
  return new ImapFlow({
    host,
    port: Number(port) || 993,
    secure: tls,
    doSTARTTLS: tls ? undefined : !isLocal(host),
    auth: authFor(user, key),
    logger: false,
    connectionTimeout: 20000,
    greetingTimeout: 15000,
    socketTimeout: 60000,
    ...more
  })
}

// Signing in, to check the details before keeping them.
export async function tryAccount (account, key) {
  const c = client(account, key)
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
// the inbox, what was sent from the account elsewhere (so conversations are
// whole), and the folders people chose. older: the next lot back, instead.
// Resolves to { added, fresh: the ids of what's new, first: whether this was
// the first time, error }.
//
// account: what this computer signed in to, and not what the mailbox says:
// anyone who can change the mailbox could name a server of theirs there, and
// be sent the password.
//
// acts: what people here read, archive and delete is done on the server too.
// (Deleting puts it in the account's Trash: nothing is ever deleted for good
// from here.) Without it, the server is only read. Either way, what's done
// somewhere else (a phone, say) shows here.
export async function syncMailbox (ydoc, account, key, { onProgress, older = false, acts = false } = {}) {
  const c = client(account, key)
  const fresh = []
  const first = !readAccount(ydoc)?.syncedAt
  try {
    await c.connect()
    const inbox = account.folder || 'INBOX'
    const there = await c.list()
    const folders = there.filter((b) => !b.flags?.has('\\Noselect')).map((b) => ({ path: b.path, name: b.name || b.path, use: USES[b.specialUse] || null }))
    if (JSON.stringify(readAccount(ydoc)?.folders) !== JSON.stringify(folders)) setAccount(ydoc, { folders })
    if (acts && !older) await act(c, ydoc, inbox, folders)
    const sent = folders.find((f) => f.use === 'sent')?.path
    const chosen = followed(readAccount(ydoc)).filter((p) => folders.some((f) => f.path === p))
    for (const path of [...new Set([inbox, sent, ...chosen].filter(Boolean))]) {
      await fetchFrom(c, ydoc, account, path, { sent: path === sent && path !== inbox, older, fresh, onProgress })
      if (!older && path !== sent) await reflect(c, ydoc, path)
    }
    setAccount(ydoc, { syncedAt: Date.now(), error: '' })
    return { added: fresh.length, fresh, first }
  } catch (err) {
    setAccount(ydoc, { error: explain(err), errorAt: Date.now() })
    return { added: fresh.length, fresh, first, error: explain(err) }
  } finally {
    await c.logout().catch(() => {})
  }
}
const USES = { '\\Sent': 'sent', '\\Archive': 'archive', '\\All': 'archive', '\\Trash': 'trash', '\\Junk': 'junk', '\\Drafts': 'drafts' }

const change = (ydoc, id, fields) => { const map = messagesMap(ydoc); const m = map.get(id); if (m) map.set(id, { ...m, ...fields }) }

// Does on the server what people did here: marks as read, and moves.
async function act (c, ydoc, inbox, folders) {
  const map = messagesMap(ydoc)
  const read = new Map() // folder -> [id, uid]
  for (const [id, m] of map.entries()) if (m.tell) { if (!m.uid || !m.folder) change(ydoc, id, { tell: null }); else read.set(m.folder, [...(read.get(m.folder) || []), [id, m.uid]]) }
  for (const [path, list] of read) {
    if (!folders.some((f) => f.path === path)) continue
    await c.mailboxOpen(path)
    await c.messageFlagsAdd(list.map(([, uid]) => uid).join(','), ['\\Seen'], { uid: true })
    ydoc.transact(() => { for (const [id] of list) change(ydoc, id, { tell: null }) }, 'local')
  }

  const moves = new Map() // 'from\nto' -> [[id, m]]
  for (const [id, f] of filedNow(ydoc)) {
    const m = map.get(id)
    if (!m) { unfile(ydoc, id); continue }
    if (!isPlace(f.to) || !m.uid || !m.folder) continue
    const to = await whereIs(c, ydoc, f.to, inbox, folders)
    if (!to) continue
    if (to === m.folder) { unfile(ydoc, id); continue }
    const how = `${m.folder}\n${to}`
    moves.set(how, [...(moves.get(how) || []), [id, m]])
  }
  for (const [how, list] of moves) {
    const [from, to] = how.split('\n')
    if (!folders.some((f) => f.path === from)) continue
    await c.mailboxOpen(from)
    const got = await c.messageMove(list.map(([, m]) => m.uid).join(','), to, { uid: true })
    // (Where each is now: said by the server, or found by its own name.)
    const missing = list.filter(([, m]) => !got?.uidMap?.get(m.uid))
    const found = new Map()
    if (missing.length) {
      await c.mailboxOpen(to, { readOnly: true })
      for (const [id, m] of missing) if (m.messageId) found.set(id, (await c.search({ header: { 'message-id': m.messageId } }, { uid: true }) || []).at(-1))
    }
    ydoc.transact(() => { for (const [id, m] of list) { change(ydoc, id, { folder: to, uid: got?.uidMap?.get(m.uid) || found.get(id) || null, left: null }); unfile(ydoc, id) } }, 'local')
  }
}

// The folder a place is, made if the account has none yet.
async function whereIs (c, ydoc, place, inbox, folders) {
  if (place === 'inbox') return inbox
  const own = folderIn(place)
  if (own) return folders.find((f) => f.path === own)?.path || null
  const has = folders.find((f) => f.use === place)
  if (has) return has.path
  const name = { archive: 'Archive', trash: 'Trash', junk: 'Junk' }[place]
  const same = folders.find((f) => f.name.toLowerCase() === name.toLowerCase())
  const path = same?.path || (await c.mailboxCreate(name)).path
  if (same) same.use = place; else folders.push({ path, name, use: place })
  setAccount(ydoc, { folders: [...folders] })
  return path
}

// What was done elsewhere to mail that's here: read, or gone from this
// folder. (The newest MOST_LOOKED, which is where things happen.)
const MOST_LOOKED = 1000
async function reflect (c, ydoc, path) {
  const here = [...messagesMap(ydoc).entries()].filter(([, m]) => m.folder === path && m.uid && !m.left).sort((a, b) => b[1].uid - a[1].uid).slice(0, MOST_LOOKED)
  if (!here.length) return
  if (c.mailbox?.path !== path) await c.mailboxOpen(path, { readOnly: true })
  const there = new Map()
  if (c.mailbox.exists) for await (const msg of c.fetch(`${here.at(-1)[1].uid}:*`, { uid: true, flags: true }, { uid: true })) there.set(msg.uid, msg.flags)
  ydoc.transact(() => {
    for (const [id, m] of here) {
      const flags = there.get(m.uid)
      if (!flags) change(ydoc, id, { left: true })
      else if (m.seen === false && flags.has('\\Seen')) change(ydoc, id, { seen: true })
    }
  }, 'local')
}

// Whether two are one message. (Its name alone isn't enough: whoever sends
// a message picks that, and could take the place of one that's trusted.)
const gist = (m) => JSON.stringify([m.subject, m.date, m.from, m.to, m.text, m.html, m.attachments])
const same = (a, b) => gist(a) === gist(b)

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
  // One that's here already, and turns up again: sent from here, or moved
  // from another folder. Now it's known where the account has it.
  const already = new Map([...known.entries()].filter(([, m]) => m.messageId && Boolean(m.sentFrom) === sent && (sent ? !m.uid : true)).map(([id, m]) => [m.messageId, id]))
  const batch = []
  const keep = () => { fresh.push(...batch.map((m) => m.id)); addMessages(ydoc, batch.splice(0)); onProgress?.(fresh.length) }
  for await (const msg of uids.length ? c.fetch(uids.join(','), { uid: true, flags: true, size: true, source: true }, { uid: true }) : []) {
    last = Math.max(last, msg.uid)
    first = first ? Math.min(first, msg.uid) : msg.uid
    const id = `${sent ? 's' : ''}${validity}-${msg.uid}`
    if (msg.size > MAX_MESSAGE_BYTES || !msg.source) continue
    let m
    try { m = await parseMessage(msg.source) } catch { continue } // (one that can't be read doesn't hold up the rest)
    const here = already.get(m.messageId)
    if (here && (sent || same(known.get(here), m))) { ydoc.transact(() => change(ydoc, here, { uid: msg.uid, folder: path, left: null }), 'local'); continue }
    if (known.has(id) && known.get(id).folder === path) continue
    batch.push({ ...m, id: known.has(id) ? `${id}-${last}` : id, uid: msg.uid, folder: path, seen: sent || (msg.flags?.has('\\Seen') ?? true), ...(sent ? { sentFrom: account.user } : {}) })
    if (m.messageId) already.set(m.messageId, batch.at(-1).id)
    if (batch.length >= 25) keep()
  }
  keep()
  setAccount(ydoc, { [`box:${path}`]: { validity, first, last, all: older ? uids.length < FIRST_FETCH : Boolean(was?.all) } })
}

// Listens to the inbox, so new mail shows as it arrives and not at the next
// look: the server says when something changes (IDLE). onChange(): it did.
// keyOf(): the key, asked for each time it connects (a token runs out).
// Returns a function that stops it.
export function listen (account, keyOf, onChange, { retry = 15e3 } = {}) {
  let stopped = false
  let c = null
  let wait = retry
  let timer = null
  const again = () => { if (stopped || timer) return; timer = setTimeout(() => { timer = null; go() }, wait); timer.unref?.(); wait = Math.min(wait * 2, 10 * 60e3) }
  const go = async () => {
    try {
      const key = await keyOf()
      if (!key || stopped) return
      c = client(account, key, { socketTimeout: 6 * 60e3, maxIdleTime: 4 * 60e3 })
      c.on('error', () => {})
      c.on('close', again)
      c.on('exists', (e) => { if (e.count > e.prevCount) onChange() })
      c.on('expunge', () => onChange())
      c.on('flags', () => onChange())
      await c.connect()
      await c.mailboxOpen(account.folder || 'INBOX', { readOnly: true })
      if (stopped) { c.close(); return }
      wait = retry
      c.idle().catch(() => {}) // (at once: by itself it waits a while first)
    } catch { c?.close(); again() }
  }
  go()
  return () => { stopped = true; clearTimeout(timer); c?.close() }
}

// What went wrong, in words a person can act on.
export function explain (err) {
  const s = `${err?.responseText || ''} ${err?.message || ''} ${err?.code || ''}`
  if (err?.authenticationFailed || /AUTHENTICATIONFAILED|Invalid credentials|LOGIN failed|authenticat/i.test(s)) {
    return $t('The account rejected the sign-in. Check the address and password. Gmail and some other providers require an app password.')
  }
  if (/ENOTFOUND|EAI_AGAIN/.test(s)) return $t('The mail server couldn’t be found. Check the server name.')
  if (/ECONNREFUSED|ETIMEDOUT|timeout/i.test(s)) return $t('The mail server didn’t respond. Check the server and port, or try again later.')
  if (/certificate|self.signed|CERT/i.test(s)) return $t('The mail server’s certificate isn’t trusted, so the connection was stopped.')
  if (/NONEXISTENT|Mailbox doesn't exist|not exist/i.test(s)) return $t('This folder doesn’t exist in the account.')
  return (err?.message || $t('The mail server reported an error.')).slice(0, 200)
}
