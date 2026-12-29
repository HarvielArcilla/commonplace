// Sending through the account's own SMTP server. Node only. What it signs in
// with is passed in by the desktop app, which keeps it. Never in the clear: port 465
// is encrypted from the start, and any other has to upgrade before signing
// in (only a server on this very computer may skip that, for testing).

import { $t } from '@commonplace/words'
import { Readable } from 'node:stream'
import nodemailer from 'nodemailer'
import { peopleIn } from './drafts.js'
import { client, explain, isLocal } from './imap.js'

export const MAX_SENT_BYTES = 24 * 1024 * 1024 // what most servers take

const through = ({ host, port, user }, key) => nodemailer.createTransport({
  host,
  port: Number(port) || 465,
  secure: Number(port) === 465,
  requireTLS: Number(port) !== 465 && !isLocal(host),
  ignoreTLS: isLocal(host) && Number(port) !== 465,
  auth: !user ? undefined : key?.token ? { type: 'OAuth2', user, accessToken: key.token } : { user, pass: key },
  connectionTimeout: 20000,
  greetingTimeout: 15000,
  socketTimeout: 60000,
  // (What's attached is given to it as bytes: it opens no files or addresses.)
  disableFileAccess: true,
  disableUrlAccess: true
})

export async function trySmtp (smtp, key) {
  const t = through(smtp, key)
  try { await t.verify(); return { ok: true } } catch (err) { return { ok: false, error: explain(err) } } finally { t.close() }
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const linked = (s) => esc(s).replace(/\bhttps?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]]/g, (u) => `<a href="${u}">${u}</a>`)
// The words as a page, for programs that show one: paragraphs, links, and
// what's quoted set back.
export function asHtml (text) {
  const out = []
  let quoted = null
  const flush = () => { if (quoted) { out.push(`<blockquote style="margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex">${quoted.map(linked).join('<br>')}</blockquote>`); quoted = null } }
  for (const line of String(text).split('\n')) {
    if (/^>/.test(line)) { (quoted ??= []).push(line.replace(/^>\s?/, '')); continue }
    flush()
    out.push(`<div>${linked(line) || '<br>'}</div>`)
  }
  flush()
  return out.join('')
}

// A draft as the message that goes. files: [{ name, content }].
export function messageOf (draft, { words, account, name = '', files = [], id }) {
  const text = [words.trimEnd(), account.signature ? `\n-- \n${account.signature}` : '', draft.quote ? `\n${draft.quote}` : ''].filter(Boolean).join('\n')
  const who = (typed) => peopleIn(typed).people.map((p) => ({ name: p.name, address: p.address }))
  return {
    from: { name: account.name || name || '', address: account.user },
    to: who(draft.to),
    cc: who(draft.cc),
    bcc: who(draft.bcc),
    subject: String(draft.subject || '').replace(/[\r\n]+/g, ' ').slice(0, 900),
    text,
    html: asHtml(text),
    messageId: `<${id}.${draft.at}@commonplace.${String(account.user).split('@')[1] || 'local'}>`,
    ...(draft.answers?.messageId ? { inReplyTo: draft.answers.messageId, references: draft.answers.references } : {}),
    ...(draft.ics ? { icalEvent: { method: draft.method || 'REQUEST', content: draft.ics } } : {}),
    ...(draft.auto ? { headers: { 'Auto-Submitted': 'auto-replied', 'X-Auto-Response-Suppress': 'All', Precedence: 'bulk' } } : {}),
    attachments: files.map((f) => ({ filename: f.name, content: f.content })),
    disableFileAccess: true,
    disableUrlAccess: true
  }
}

// -> { raw, refused }: the message as it went, to keep a copy of, and who the
// server wouldn't take it for. An error is `unsure` if the line went dead with
// the message on its way: then nobody knows whether it arrived.
export async function sendMessage (smtp, key, message) {
  // (Who had a copy without the others knowing is for the server, and not in
  // the message.)
  const { bcc, ...open } = message
  const raw = await new Promise((resolve, reject) => nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' }).sendMail(open, (err, info) => (err ? reject(err) : resolve(info.message))))
  if (raw.length > MAX_SENT_BYTES) throw new Error($t('This message is too large for email. Share the files instead, and send a link.'))
  const people = [message.to, message.cc, bcc].flat().filter(Boolean).map((p) => p.address)
  const t = through(smtp, key)
  try {
    let begun = false
    const words = new Readable({ read () { begun = true; this.push(raw); this.push(null) } })
    const info = await t.sendMail({ envelope: { from: message.from.address, to: people }, raw: words }).catch((err) => { throw Object.assign(err, { unsure: begun && !err.responseCode }) })
    return { raw, refused: info.rejected || [] }
  } finally { t.close() }
}

// A copy in the account's own Sent folder, where the server doesn't put one
// there itself.
export async function keepSent (account, key, raw) {
  if (/(gmail|googlemail|outlook|office365)\.com$/.test(account.host)) return false
  const c = client(account, key)
  try {
    await c.connect()
    const sent = (await c.list()).find((b) => b.specialUse === '\\Sent') || null
    if (!sent) return false
    await c.append(sent.path, raw, ['\\Seen'])
    return true
  } finally { await c.logout().catch(() => {}) }
}
