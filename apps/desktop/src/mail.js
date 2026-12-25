// commonMail on this computer: keeping sign-ins (sealed by the system's
// keychain, never synced), fetching mail into shared mailboxes, and reading
// mail archives (.eml, .mbox) people upload.

import { $t } from '@commonplace/words'
import path from 'node:path'
import { safeStorage } from 'electron'
import { parseMessage, splitMbox, fromEmlx, attachmentOf, quietHtml, MAX_MESSAGES, MAX_TEXT, MAX_HTML } from '@commonplace/mail/parse'
import { tryAccount, syncMailbox, explain, client, secureFor } from '@commonplace/mail/imap'
import { trySmtp } from '@commonplace/mail/send'
import { readAccount, setAccount, messagesMap } from '@commonplace/mail/model'
import { canEdit, readSaved, writeSaved } from '@commonplace/core'
import { Outbox } from './mail-send.js'
import { createRequire } from 'node:module'
import { PSTFile } from 'pst-extractor'

const MsgReader = createRequire(import.meta.url)('@kenjiuno/msgreader').default

// An Outlook message (.msg), as what parse.js makes of other mail.
function fromMsg (bytes) {
  const reader = new MsgReader(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  const m = reader.getFileData()
  if (m.error) throw new Error($t('This Outlook message couldn’t be read.'))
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

// An Outlook data file (.pst, .ost): every message in it, newest first, as
// what parse.js makes of other mail, and the file kept open for attachments.
// from: a path (read as needed, however big it is) or the bytes.
const MAX_PST_MESSAGES = 10000
const outlookName = (a) => a.longFilename || a.filename || 'attachment'
function fromPst (from) {
  let pst
  try { pst = new PSTFile(from) } catch { throw new Error($t('This Outlook file couldn’t be read. It may be damaged, or protected with a password.')) }
  const list = []
  const messages = []
  const who = (name, address) => ({ name: name || '', address: /@/.test(address || '') ? address.toLowerCase() : '' })
  const several = (names) => String(names || '').split(';').map((n) => n.trim()).filter(Boolean).map((n) => who(n, n))
  const read = (m, folder) => {
    const text = String(m.body || '').slice(0, MAX_TEXT)
    const files = []
    for (let i = 0; i < Math.min(m.numberOfAttachments, 200); i++) { try { const a = m.getAttachment(i); files.push({ name: outlookName(a), type: a.mimeTag || '', size: a.filesize || a.size || 0 }) } catch { files.push({ name: 'attachment', type: '', size: 0 }) } }
    const id = String(messages.push(m) - 1)
    const when = m.messageDeliveryTime || m.clientSubmitTime
    list.push({
      id,
      folder,
      messageId: m.internetMessageId || '',
      inReplyTo: m.inReplyToId || '',
      references: [],
      subject: m.subject || '',
      from: [who(m.senderName, m.senderEmailAddress)].filter((x) => x.name || x.address),
      to: several(m.displayTo),
      cc: several(m.displayCC),
      date: when ? when.getTime() : null,
      text,
      html: quietHtml(m.bodyHTML || '').slice(0, MAX_HTML),
      snippet: text.replace(/\s+/g, ' ').trim().slice(0, 160),
      attachments: files,
      cut: String(m.body || '').length > MAX_TEXT
    })
  }
  // (One unreadable message or folder doesn't take the rest with it.)
  const walk = (folder, depth) => {
    if (depth > 30) return
    try {
      if (folder.contentCount > 0) {
        for (let m = folder.getNextChild(); m && list.length < MAX_PST_MESSAGES; m = folder.getNextChild()) {
          try { if (/^(IPM\.Note|REPORT)/i.test(m.messageClass || '')) read(m, folder.displayName) } catch {}
        }
      }
    } catch {}
    try { if (folder.hasSubfolders) for (const f of folder.getSubFolders()) walk(f, depth + 1) } catch {}
  }
  walk(pst.getRootFolder(), 0)
  list.sort((a, b) => (b.date || 0) - (a.date || 0))
  const attachment = (id, index) => {
    const a = messages[Number(id)]?.getAttachment(index)
    const stream = a?.fileInputStream
    if (!stream) return null
    const size = Math.min(a.filesize || 0, MAX_ARCHIVE_BYTES)
    const content = Buffer.alloc(size)
    const block = Buffer.alloc(8176)
    let at = 0
    while (at < size) { const n = stream.read(block); if (n <= 0) break; block.copy(content, at, 0, Math.min(n, size - at)); at += n }
    return { name: outlookName(a), type: a.mimeTag || '', content: content.subarray(0, Math.min(at, size)) }
  }
  return { list, attachment, close: () => { try { pst.close() } catch {} } }
}

const EVERY = 5 * 60e3 // how often connected mailboxes are checked
export const MAX_ARCHIVE_BYTES = 500 * 1024 * 1024

export class Mail {
  constructor (drive) {
    this.drive = drive
    this.outbox = new Outbox(this)
    this.file = path.join(drive.dataDir, 'mail-sign-ins.json')
    this.syncing = new Map() // docId -> promise
    this.archives = new Map() // docId -> { version, raw: [Buffer], list }
    this.timer = setInterval(() => this.syncAll(), EVERY)
    this.timer.unref?.()
    setTimeout(() => this.syncAll(), 5000).unref?.()
  }

  destroy () { clearInterval(this.timer); this.outbox.destroy() }

  // ---- sign-ins --------------------------------------------------------------------

  _signIns () { return readSaved(this.file, {}) }

  // (docId -> { sealed, account, smtp, name, others }. account and smtp: the
  // servers this computer signed in to. What the mailbox says of them is for
  // showing: the password only ever goes to these. others: whether this computer sends what
  // other people in the mailbox ask it to, without asking here. Kept here and
  // not in the mailbox, where they could change it.)
  signIn (docId) { return this._signIns()[docId] || null }
  connected () { return Object.keys(this._signIns()) }

  password (docId) {
    const sealed = this.signIn(docId)?.sealed
    if (!sealed) return null
    try { return safeStorage.decryptString(Buffer.from(sealed, 'base64')) } catch { return null }
  }

  _keep (docId, how) {
    const all = this._signIns()
    if (!how) delete all[docId]
    else all[docId] = { ...all[docId], ...how }
    writeSaved(this.file, all, { mode: 0o600 })
  }

  status (docId) {
    return { here: Boolean(this.signIn(docId)), others: Boolean(this.signIn(docId)?.others), sends: Boolean(this.signIn(docId)?.smtp), signature: this.signIn(docId)?.signature || '', syncing: this.syncing.has(docId), canKeep: keychainUsable() }
  }

  // Whether what others write goes out from here without asking.
  letOthers (docId, others) {
    const doc = this.doc(docId, true)
    if (!this.signIn(docId)) return
    this._keep(docId, { others: Boolean(others) })
    this._sayKeeper(doc, Boolean(others))
    this.outbox.look(docId)
  }

  // What goes under every message sent from here.
  sign (docId, words) { if (this.signIn(docId)) this._keep(docId, { signature: String(words || '').slice(0, 2000) }) }

  // Tells everyone this computer can send, and how. (Only for showing.)
  _sayKeeper (doc, others) {
    const { id, name } = this.drive.device
    setAccount(doc.ydoc, { [`keeper:${id}`]: others == null ? null : { name, others } })
  }

  // Checks the sign-in, then keeps it here and fetches the newest mail.
  async connect (docId, { host, port, secure, user, password, folder, smtpHost, smtpPort, name, others }) {
    const doc = this.doc(docId, true)
    if (!keychainUsable()) throw new Error($t('This computer has no keychain to store the password securely, so it can’t connect a mailbox.'))
    const account = {
      host: String(host || '').trim().toLowerCase(),
      port: Number(port) || 993,
      secure: secure ?? secureFor(String(host || '').trim().toLowerCase(), port),
      user: String(user || '').trim(),
      folder: String(folder || 'INBOX').trim() || 'INBOX'
    }
    if (!/^[a-z0-9.-]+$/.test(account.host)) throw new Error($t('Enter the mail server’s name, such as imap.example.org.'))
    if (!account.user || !password) throw new Error($t('Enter the email address and password.'))
    const tried = await tryAccount(account, String(password))
    if (!tried.ok) throw new Error(tried.error)
    const before = readAccount(doc.ydoc)
    // Sending is worth having too, but reading doesn't wait for it.
    const smtp = { host: String(smtpHost || '').trim().toLowerCase(), port: Number(smtpPort) || 465, user: account.user }
    const sends = /^[a-z0-9.-]+$/.test(smtp.host) ? await trySmtp(smtp, String(password)) : { ok: false, error: '' }
    const same = before?.host === account.host && before?.user === account.user
    doc.ydoc.transact(() => {
      if (before && !same) { messagesMap(doc.ydoc).clear(); for (const k of Object.keys(before)) if (/^(box|keeper):/.test(k)) setAccount(doc.ydoc, { [k]: null }) }
      setAccount(doc.ydoc, { ...account, smtp: sends.ok ? smtp : same ? before.smtp || null : null, name: String(name ?? before?.name ?? '').trim().slice(0, 200), keeper: this.drive.device.name, error: '' })
      this._sayKeeper(doc, sends.ok ? Boolean(others) : null)
    })
    this._keep(docId, { sealed: safeStorage.encryptString(String(password)).toString('base64'), account, smtp: sends.ok ? smtp : null, name: String(name || '').trim().slice(0, 200), others: Boolean(others) })
    this.sync(docId)
    return { exists: tried.exists, sends: sends.ok, why: sends.error }
  }

  // Forgets the sign-in on this computer (the mail already fetched stays).
  forget (docId) {
    this._keep(docId, null)
    const doc = this.drive.getDoc(docId)
    if (doc) this._sayKeeper(doc, null)
  }

  sync (docId, { older = false } = {}) {
    if (this.syncing.has(docId)) return this.syncing.get(docId)
    const password = this.password(docId)
    const account = this.signIn(docId)?.account
    const doc = this.drive.getDoc(docId)
    if (!password || !account || !doc) return Promise.resolve({ added: 0 })
    const job = syncMailbox(doc.ydoc, account, password, { older })
      .then((res) => { if (!older) this.outbox.answers(doc.ydoc, res.fresh); return res })
      .catch((err) => ({ added: 0, error: explain(err) }))
      .finally(() => this.syncing.delete(docId))
    this.syncing.set(docId, job)
    return job
  }

  syncAll () {
    for (const docId of this.connected()) {
      if (!this.drive.describe(docId)) { this.forget(docId); continue }
      this.sync(docId)
      this.outbox.look(docId)
    }
  }

  // ---- reading -----------------------------------------------------------------------

  doc (docId, edit = false) {
    const file = this.drive.describe(docId)
    const doc = this.drive.getDoc(docId)
    if (!file || !doc) throw new Error($t('This mailbox is no longer in your Drive.'))
    if (edit && !canEdit(this.drive.engine.access(docId)?.role)) throw new Error($t('Only people who can edit this mailbox can connect it.'))
    return doc
  }

  // An uploaded .eml or .mbox, read: its messages, newest first.
  async readArchive (docId) {
    const st = this.drive.describe(docId)?.upload
    if (!st?.ready) throw new Error($t('This file isn’t on this computer yet.'))
    const version = `${st.at}-${st.size}`
    const cached = this.archives.get(docId)
    if (cached?.version === version) return cached.list
    if (st.size > MAX_ARCHIVE_BYTES) throw new Error($t('This archive is too large to open here. Save a copy and open it in a mail app.'))
    return this.readArchiveBytes(docId, version, st.name, () => this.drive.uploads.read(docId, MAX_ARCHIVE_BYTES))
  }

  // An archive's messages from its bytes (an upload, or a file on this
  // computer), kept while it's the one being read.
  async readArchiveBytes (key, version, name, bytesOf, pathOf = null) {
    const cached = this.archives.get(key)
    if (cached?.version === version) return cached.list
    if (/\.(pst|ost)$/i.test(name)) {
      const pst = fromPst(pathOf ? pathOf() : bytesOf())
      this._forgetArchives()
      this.archives.set(key, { version, raw: [], pst, list: pst.list })
      return pst.list
    }
    const bytes = bytesOf()
    if (/\.msg$/i.test(name)) {
      const { reader, message } = fromMsg(bytes)
      const list = [{ ...message, id: '0' }]
      this._forgetArchives()
      this.archives.set(key, { version, raw: [], msg: reader, list })
      return list
    }
    const raw = /\.emlx$/i.test(name) ? [fromEmlx(bytes)] : splitMbox(bytes)
    const list = []
    for (let i = 0; i < raw.length; i++) {
      try { list.push({ ...(await parseMessage(raw[i])), id: String(i) }) } catch {}
    }
    list.sort((a, b) => (b.date || 0) - (a.date || 0))
    this._forgetArchives()
    this.archives.set(key, { version, raw, list })
    return list
  }

  // (One archive at a time: they can be big.)
  _forgetArchives () {
    for (const a of this.archives.values()) a.pst?.close()
    this.archives.clear()
  }

  // An attachment's bytes: from an archive here, or fetched again from the
  // account (only this computer, which has the sign-in, can).
  async attachment (docId, messageId, index) {
    if (this.archives.get(docId)?.pst) return this.archives.get(docId).pst.attachment(messageId, index)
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
      if (this.archives.get(docId)?.msg || this.archives.get(docId)?.pst) return this.attachment(docId, messageId, index)
      const raw = this.archives.get(docId)?.raw[Number(messageId)]
      return raw ? attachmentOf(raw, index) : null
    }
    const doc = this.doc(docId)
    const m = messagesMap(doc.ydoc).get(messageId)
    const account = this.signIn(docId)?.account
    const password = this.password(docId)
    if (!m) return null
    if (!m.uid) throw new Error($t('This message was sent from here. Its attachments are in the account’s Sent mail.'))
    const keeper = readAccount(doc.ydoc)?.keeper
    if (!password || !account) throw new Error($t('Attachments are stored in the account, so they can be saved only on the computer that connected it{hasKeeper, select, true { ({keeper})} other {}}.', { keeper, hasKeeper: Boolean(keeper) }))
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
