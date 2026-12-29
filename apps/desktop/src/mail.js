// commonMail on this computer: keeping sign-ins (sealed by the system's
// keychain, never synced), fetching mail into shared mailboxes, and reading
// mail archives (.eml, .mbox) people upload.

import { $t } from '@commonplace/words'
import path from 'node:path'
import { safeStorage } from 'electron'
import { parseMessage, splitMbox, fromEmlx, attachmentOf, quietHtml, MAX_MESSAGES, MAX_TEXT, MAX_HTML } from '@commonplace/mail/parse'
import { tryAccount, syncMailbox, explain, client, listen, secureFor } from '@commonplace/mail/imap'
import { applyRules, filedNow } from '@commonplace/mail/filing'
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

const EVERY = 5 * 60e3 // how often connected mailboxes are checked, whatever the server says in between
const SOON = 2000 // after somebody here reads or files something, till the server is told
export const MAX_ARCHIVE_BYTES = 500 * 1024 * 1024

export class Mail {
  // web: signing in on the provider's own page (web-sign-in.js).
  constructor (drive, web) {
    this.drive = drive
    this.web = web
    this.ears = new Map() // docId -> stops listening
    this.renewing = new Map() // docId -> promise of a token
    this.soon = new Map() // docId -> timer
    this.outbox = new Outbox(this)
    this.file = path.join(drive.dataDir, 'mail-sign-ins.json')
    this.syncing = new Map() // docId -> promise
    this.archives = new Map() // docId -> { version, raw: [Buffer], list }
    this.timer = setInterval(() => this.syncAll(), EVERY)
    this.timer.unref?.()
    setTimeout(() => this.syncAll(), 5000).unref?.()
  }

  destroy () { clearInterval(this.timer); for (const stop of this.ears.values()) stop(); for (const t of this.soon.values()) clearTimeout(t); this.outbox.destroy() }

  // ---- sign-ins --------------------------------------------------------------------

  _signIns () { return readSaved(this.file, {}) }

  // (docId -> { sealed, provider, account, smtp, name, others, acts, away, told }.
  // sealed: the password, or with a provider, what its own sign-in gave.
  // account and smtp: the servers this computer signed in to. What the
  // mailbox says of them is for showing: a password only ever goes to these. others: whether this computer sends what
  // other people in the mailbox ask it to, without asking here. acts: whether
  // what people do here is done in the account too. away: the automatic reply,
  // and told: who's had it, when. Kept here and not in the mailbox, where they
  // could change it.)
  signIn (docId) { return this._signIns()[docId] || null }
  connected () { return Object.keys(this._signIns()) }

  // What to sign in with: the password, or { token }; null if there's none.
  async key (docId) {
    const has = this.signIn(docId)
    if (!has?.sealed) return null
    let words
    try { words = safeStorage.decryptString(Buffer.from(has.sealed, 'base64')) } catch { return null }
    if (!has.provider) return words
    // (Renewed once, however many ask: a provider may only take it once.)
    if (!this.renewing.has(docId)) {
      const kept = JSON.parse(words)
      this.renewing.set(docId, this.web.fresh(kept).then((now) => { if (now !== kept && this.signIn(docId)) this._keep(docId, { sealed: seal(JSON.stringify(now)) }); return { token: now.token } }).finally(() => this.renewing.delete(docId)))
    }
    return this.renewing.get(docId)
  }

  _keep (docId, how) {
    const all = this._signIns()
    if (!how) delete all[docId]
    else all[docId] = { ...all[docId], ...how }
    writeSaved(this.file, all, { mode: 0o600 })
  }

  status (docId) {
    return { here: Boolean(this.signIn(docId)), others: Boolean(this.signIn(docId)?.others), sends: Boolean(this.signIn(docId)?.smtp), signature: this.signIn(docId)?.signature || '', acts: Boolean(this.signIn(docId)?.acts), away: this.signIn(docId)?.away || null, provider: this.signIn(docId)?.provider || null, syncing: this.syncing.has(docId), canKeep: keychainUsable() }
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

  // Whether what's read, archived and deleted here is so in the account too.
  letAct (docId, acts) {
    const doc = this.doc(docId, true)
    if (!this.signIn(docId)) return
    this._keep(docId, { acts: Boolean(acts) })
    this._sayActs(doc, acts)
    if (acts) this.sync(docId)
  }

  // The automatic reply: { on, from, to, subject, words }.
  setAway (docId, away) {
    this.doc(docId, true)
    if (!this.signIn(docId)) return
    const day = (d) => (/^\d{4}-\d\d-\d\d$/.test(d || '') ? d : '')
    this._keep(docId, { away: { on: Boolean(away?.on), from: day(away?.from), to: day(away?.to), subject: String(away?.subject || '').slice(0, 300), words: String(away?.words || '').slice(0, 5000) }, told: {} })
  }

  // (For showing: what's done here stays here unless a computer says it acts.)
  _sayActs (doc, acts) { setAccount(doc.ydoc, { [`acts:${this.drive.device.id}`]: acts ? true : null }) }

  // Tells everyone this computer can send, and how. (Only for showing.)
  _sayKeeper (doc, others) {
    const { id, name } = this.drive.device
    setAccount(doc.ydoc, { [`keeper:${id}`]: others == null ? null : { name, others } })
  }

  // Checks the sign-in, then keeps it here and fetches the newest mail.
  // With a provider's own sign-in: { provider, user } and what sending needs.
  async connectWeb (docId, provider, { user = '', ...how } = {}) {
    this.doc(docId, true)
    if (!keychainUsable()) throw new Error($t('This computer has no keychain to store the password securely, so it can’t connect a mailbox.'))
    const got = await this.web.ask(provider, 'mail', { user })
    const p = this.web.providers[provider]
    return { user: got.user, ...(await this.connect(docId, { ...how, host: p.imap.host, port: p.imap.port, user: got.user, smtpHost: p.smtp.host, smtpPort: p.smtp.port }, got)) }
  }

  // web: what a provider's own sign-in gave, instead of a password.
  async connect (docId, { host, port, secure, user, password, folder, smtpHost, smtpPort, name, others, acts }, web = null) {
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
    const key = web ? { token: web.token } : String(password || '')
    if (!account.user || !key) throw new Error($t('Enter the email address and password.'))
    const tried = await tryAccount(account, key)
    if (!tried.ok) throw new Error(tried.error)
    const before = readAccount(doc.ydoc)
    // Sending is worth having too, but reading doesn't wait for it.
    const smtp = { host: String(smtpHost || '').trim().toLowerCase(), port: Number(smtpPort) || 465, user: account.user }
    const sends = /^[a-z0-9.-]+$/.test(smtp.host) ? await trySmtp(smtp, key) : { ok: false, error: '' }
    const same = before?.host === account.host && before?.user === account.user
    doc.ydoc.transact(() => {
      if (before && !same) { messagesMap(doc.ydoc).clear(); for (const k of Object.keys(before)) if (/^(box|keeper|acts):|^(folders|follow)$/.test(k)) setAccount(doc.ydoc, { [k]: null }) }
      setAccount(doc.ydoc, { ...account, smtp: sends.ok ? smtp : same ? before.smtp || null : null, name: String(name ?? before?.name ?? '').trim().slice(0, 200), keeper: this.drive.device.name, error: '' })
      this._sayKeeper(doc, sends.ok ? Boolean(others) : null)
      this._sayActs(doc, acts)
    })
    this._keep(docId, { sealed: seal(web ? JSON.stringify(web) : key), provider: web?.provider || null, acts: Boolean(acts), account, smtp: sends.ok ? smtp : null, name: String(name || '').trim().slice(0, 200), others: Boolean(others) })
    this._deaf(docId)
    this.sync(docId)
    return { exists: tried.exists, sends: sends.ok, why: sends.error }
  }

  // Forgets the sign-in on this computer (the mail already fetched stays).
  forget (docId) {
    this._deaf(docId)
    this._keep(docId, null)
    const doc = this.drive.getDoc(docId)
    if (doc) { this._sayKeeper(doc, null); this._sayActs(doc, false) }
  }

  // Listens to the account, so new mail is here as it arrives.
  _hear (docId) {
    const account = this.signIn(docId)?.account
    if (!account || this.ears.has(docId)) return
    this.ears.set(docId, listen(account, () => this.key(docId).catch(() => null), () => this.syncSoon(docId, 400)))
  }

  _deaf (docId) { this.ears.get(docId)?.(); this.ears.delete(docId) }

  syncSoon (docId, ms = SOON) {
    if (this.soon.has(docId)) return
    const t = setTimeout(async () => { await this.syncing.get(docId); this.soon.delete(docId); this.sync(docId) }, ms)
    t.unref?.()
    this.soon.set(docId, t)
  }

  // Something in a mailbox changed: is there anything to tell the account?
  look (docId) {
    const has = this.signIn(docId)
    const doc = has?.acts && this.drive.getDoc(docId)
    if (!doc || this.soon.has(docId)) return
    const waits = [...messagesMap(doc.ydoc).values()].some((m) => m.tell && m.uid) || [...filedNow(doc.ydoc)].some(([id]) => messagesMap(doc.ydoc).get(id)?.uid)
    if (waits) this.syncSoon(docId)
  }

  sync (docId, { older = false } = {}) {
    if (this.syncing.has(docId)) return this.syncing.get(docId)
    const has = this.signIn(docId)
    const doc = this.drive.getDoc(docId)
    if (!has?.account || !doc) return Promise.resolve({ added: 0 })
    const job = this.key(docId)
      .then((key) => (key ? syncMailbox(doc.ydoc, has.account, key, { older, acts: has.acts }) : { added: 0, error: $t('This computer’s keychain didn’t return the password. Connect the account again.') }))
      .then((res) => {
        if (older || !res.fresh) return res
        if (!res.first) { applyRules(doc.ydoc, res.fresh); this.outbox.away(docId, doc.ydoc, res.fresh) }
        this.outbox.answers(doc.ydoc, res.fresh)
        this._hear(docId)
        return res
      })
      .catch((err) => { const error = err.authenticationFailed === undefined ? explain(err) : err.message; setAccount(doc.ydoc, { error, errorAt: Date.now() }); return { added: 0, error } })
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
    if (!m) return null
    if (!m.uid) throw new Error($t('This message was sent from here. Its attachments are in the account’s Sent mail.'))
    const keeper = readAccount(doc.ydoc)?.keeper
    const key = await this.key(docId)
    if (!key || !account) throw new Error($t('Attachments are stored in the account, so they can be saved only on the computer that connected it{hasKeeper, select, true { ({keeper})} other {}}.', { keeper, hasKeeper: Boolean(keeper) }))
    const c = client(account, key)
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

const seal = (words) => safeStorage.encryptString(words).toString('base64')

function keychainUsable () {
  return safeStorage.isEncryptionAvailable() && !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend?.() === 'basic_text')
}
