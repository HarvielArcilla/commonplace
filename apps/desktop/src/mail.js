// commonMail on this computer: keeping sign-ins (sealed by the system's
// keychain, never synced), fetching mail into shared mailboxes, and reading
// mail archives (.eml, .mbox) people upload.

import fs from 'node:fs'
import path from 'node:path'
import { safeStorage } from 'electron'
import { parseMessage, splitMbox, fromEmlx, attachmentOf, quietHtml, MAX_MESSAGES, MAX_TEXT, MAX_HTML } from '@commonplace/mail/parse'
import { tryAccount, syncMailbox, explain, client, secureFor } from '@commonplace/mail/imap'
import { readAccount, setAccount, messagesMap } from '@commonplace/mail/model'
import { canEdit } from '@commonplace/core'
import { createRequire } from 'node:module'

const MsgReader = createRequire(import.meta.url)('@kenjiuno/msgreader').default

// An Outlook message (.msg), as what parse.js makes of other mail.
function fromMsg (bytes) {
  const reader = new MsgReader(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  const m = reader.getFileData()
  if (m.error) throw new Error('This Outlook message couldn’t be read.')
  const who = (name, address) => ({ name: name || '', address: String(address || '').toLowerCase() })
  const recips = (type) => (m.recipients || []).filter((r) => (r.recipType || 'to') === type).map((r) => who(r.name, r.smtpAddress || r.email))
  const text = String(m.body || '').slice(0, MAX_TEXT)
  const html = m.html ? quietHtml(Buffer.from(m.html).toString('utf8')).slice(0, MAX_HTML) : (m.bodyHtml ? quietHtml(m.bodyHtml).slice(0, MAX_HTML) : '')
  const when = Date.parse(m.messageDeliveryTime || m.clientSubmitTime || m.creationTime || '')
  return {
    reader,
    message: {
      messageId: m.messageId || '',
      inReplyTo: m.inReplyToId || '',
      references: [],
      subject: m.subject || '',
      from: [who(m.senderName, m.senderSmtpAddress || m.senderEmail)].filter((x) => x.name || x.address),
      to: recips('to'),
      cc: recips('cc'),
      date: Number.isFinite(when) ? when : null,
      text,
      html,
      snippet: text.replace(/\s+/g, ' ').trim().slice(0, 160),
      attachments: (m.attachments || []).filter((a) => !a.attachmentHidden).map((a) => ({ name: a.fileName || a.name || 'attachment', type: a.attachMimeTag || '', size: a.contentLength || 0 })),
      cut: String(m.body || '').length > MAX_TEXT
    }
  }
}

const EVERY = 5 * 60e3 // how often connected mailboxes are checked
export const MAX_ARCHIVE_BYTES = 500 * 1024 * 1024

export class Mail {
  constructor (drive) {
    this.drive = drive
    this.file = path.join(drive.dataDir, 'mail-sign-ins.json')
    this.syncing = new Map() // docId -> promise
    this.archives = new Map() // docId -> { version, raw: [Buffer], list }
    this.timer = setInterval(() => this.syncAll(), EVERY)
    this.timer.unref?.()
    setTimeout(() => this.syncAll(), 5000).unref?.()
  }

  destroy () { clearInterval(this.timer) }

  // ---- sign-ins --------------------------------------------------------------------

  _signIns () { try { return JSON.parse(fs.readFileSync(this.file, 'utf8')) } catch { return {} } }

  _password (docId) {
    const sealed = this._signIns()[docId]
    if (!sealed) return null
    try { return safeStorage.decryptString(Buffer.from(sealed, 'base64')) } catch { return null }
  }

  _keep (docId, password) {
    const all = this._signIns()
    if (password == null) delete all[docId]
    else all[docId] = safeStorage.encryptString(password).toString('base64')
    fs.writeFileSync(this.file, JSON.stringify(all), { mode: 0o600 })
  }

  status (docId) {
    return { here: Boolean(this._signIns()[docId]), syncing: this.syncing.has(docId), canKeep: keychainUsable() }
  }

  // Checks the sign-in, then keeps it here and fetches the newest mail.
  async connect (docId, { host, port, secure, user, password, folder }) {
    const doc = this._doc(docId, true)
    if (!keychainUsable()) throw new Error('This computer has no keychain to keep the password safely, so it can’t connect a mailbox.')
    const account = {
      host: String(host || '').trim().toLowerCase(),
      port: Number(port) || 993,
      secure: secure ?? secureFor(String(host || '').trim().toLowerCase(), port),
      user: String(user || '').trim(),
      folder: String(folder || 'INBOX').trim() || 'INBOX'
    }
    if (!/^[a-z0-9.-]+$/.test(account.host)) throw new Error('Enter the mail server’s name, like imap.example.org.')
    if (!account.user || !password) throw new Error('Enter the address and its password.')
    const tried = await tryAccount(account, String(password))
    if (!tried.ok) throw new Error(tried.error)
    const before = readAccount(doc.ydoc)
    if (before && (before.host !== account.host || before.user !== account.user)) messagesMap(doc.ydoc).clear()
    setAccount(doc.ydoc, { ...account, ...(before?.host === account.host && before?.user === account.user ? {} : { uidValidity: '', lastUid: 0 }), keeper: this.drive.device.name, error: '' })
    this._keep(docId, String(password))
    this.sync(docId)
    return { exists: tried.exists }
  }

  // Forgets the sign-in on this computer (the mail already fetched stays).
  forget (docId) { this._keep(docId, null) }

  sync (docId) {
    if (this.syncing.has(docId)) return this.syncing.get(docId)
    const password = this._password(docId)
    const doc = this.drive.getDoc(docId)
    if (!password || !doc) return Promise.resolve({ added: 0 })
    const job = syncMailbox(doc.ydoc, password)
      .catch((err) => ({ added: 0, error: explain(err) }))
      .finally(() => this.syncing.delete(docId))
    this.syncing.set(docId, job)
    return job
  }

  syncAll () {
    for (const docId of Object.keys(this._signIns())) {
      if (!this.drive.describe(docId)) { this.forget(docId); continue }
      this.sync(docId)
    }
  }

  // ---- reading -----------------------------------------------------------------------

  _doc (docId, edit = false) {
    const file = this.drive.describe(docId)
    const doc = this.drive.getDoc(docId)
    if (!file || !doc) throw new Error('This mailbox is no longer in your Drive.')
    if (edit && !canEdit(this.drive.engine.access(docId)?.role)) throw new Error('Only people who can edit this mailbox can connect it.')
    return doc
  }

  // An uploaded .eml or .mbox, read: its messages, newest first.
  async readArchive (docId) {
    const st = this.drive.describe(docId)?.upload
    if (!st?.ready) throw new Error('This file isn’t on this computer yet.')
    const version = `${st.at}-${st.size}`
    const cached = this.archives.get(docId)
    if (cached?.version === version) return cached.list
    if (st.size > MAX_ARCHIVE_BYTES) throw new Error('This archive is too big to read here. Save a copy and open it in a mail app.')
    return this.readArchiveBytes(docId, version, st.name, () => this.drive.uploads.read(docId, MAX_ARCHIVE_BYTES))
  }

  // An archive's messages from its bytes (an upload, or a file on this
  // computer), kept while it's the one being read.
  async readArchiveBytes (key, version, name, bytesOf) {
    const cached = this.archives.get(key)
    if (cached?.version === version) return cached.list
    const bytes = bytesOf()
    if (/\.msg$/i.test(name)) {
      const { reader, message } = fromMsg(bytes)
      const list = [{ ...message, id: '0' }]
      this.archives.clear()
      this.archives.set(key, { version, raw: [], msg: reader, list })
      return list
    }
    const raw = /\.emlx$/i.test(name) ? [fromEmlx(bytes)] : splitMbox(bytes)
    const list = []
    for (let i = 0; i < raw.length; i++) {
      try { list.push({ ...(await parseMessage(raw[i])), id: String(i) }) } catch {}
    }
    list.sort((a, b) => (b.date || 0) - (a.date || 0))
    this.archives.clear() // (one at a time: they can be big)
    this.archives.set(key, { version, raw, list })
    return list
  }

  // An attachment's bytes: from an archive here, or fetched again from the
  // account (only this computer, which has the sign-in, can).
  async attachment (docId, messageId, index) {
    const msg = this.archives.get(docId)?.msg
    if (msg) {
      const att = (msg.getFileData().attachments || []).filter((a) => !a.attachmentHidden)[index]
      const got = att && msg.getAttachment(att)
      return got ? { name: got.fileName || 'attachment', type: '', content: Buffer.from(got.content) } : null
    }
    if (this.archives.has(docId) && !this.drive.describe(docId)) {
      const raw = this.archives.get(docId).raw[Number(messageId)]
      return raw ? attachmentOf(raw, index) : null
    }
    const file = this.drive.describe(docId)
    if (file?.upload) {
      await this.readArchive(docId)
      if (this.archives.get(docId)?.msg) return this.attachment(docId, messageId, index)
      const raw = this.archives.get(docId)?.raw[Number(messageId)]
      return raw ? attachmentOf(raw, index) : null
    }
    const doc = this._doc(docId)
    const m = messagesMap(doc.ydoc).get(messageId)
    const account = readAccount(doc.ydoc)
    const password = this._password(docId)
    if (!m || !account) return null
    if (!password) throw new Error(`Attachments come from the account, so they can be saved on the computer that connected it${account.keeper ? ` (${account.keeper})` : ''}.`)
    const c = client(account, password)
    try {
      await c.connect()
      await c.mailboxOpen(m.folder || account.folder || 'INBOX', { readOnly: true })
      const got = await c.fetchOne(String(m.uid), { source: true }, { uid: true })
      return got?.source ? attachmentOf(got.source, index) : null
    } finally {
      await c.logout().catch(() => {})
    }
  }
}

export { MAX_MESSAGES }

function keychainUsable () {
  return safeStorage.isEncryptionAvailable() && !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend?.() === 'basic_text')
}
