// Reading mail: one message (.eml, or what IMAP hands over), and .mbox
// files, which are many messages one after another. Node only.

import { simpleParser } from 'mailparser'

export const MAX_TEXT = 200 * 1024 // characters of plain text kept per message
export const MAX_HTML = 400 * 1024 // characters of HTML kept per message
export const MAX_MESSAGES = 20000 // in one archive

const addresses = (a) => (a?.value || []).map((x) => ({ name: x.name || '', address: (x.address || '').toLowerCase() })).filter((x) => x.name || x.address)

// HTML that can't do anything when shown: no scripts, frames, forms or
// styles that load things. (It's shown in a sandboxed frame as well.)
export function quietHtml (html) {
  return String(html || '')
    .replace(/<(script|iframe|object|applet|noscript)\b[\s\S]*?<\/\1\s*>/gi, '') // (with what's inside)
    .replace(/<\/?(script|iframe|frame|frameset|object|embed|applet|form|base|meta|link|noscript)\b[^>]*>/gi, '') // (any left: just the tags)
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src|action)\s*=\s*("|')\s*(javascript|vbscript|data:text\/html)[^"']*\2/gi, '$1=$2#$2')
}

// One message's bytes -> what we keep of it.
export async function parseMessage (bytes) {
  const m = await simpleParser(bytes, { skipImageLinks: true, skipTextToHtml: true, skipTextLinks: true, maxHtmlLengthToParse: MAX_HTML * 2 })
  const text = (m.text || '').slice(0, MAX_TEXT)
  const html = typeof m.html === 'string' ? quietHtml(m.html).slice(0, MAX_HTML) : ''
  return {
    messageId: m.messageId || '',
    inReplyTo: m.inReplyTo || '',
    references: [].concat(m.references || []),
    subject: m.subject || '',
    from: addresses(m.from),
    to: addresses(m.to),
    cc: addresses(m.cc),
    date: m.date ? m.date.getTime() : null,
    text,
    html,
    snippet: text.replace(/\s*\[(https?|mailto):[^\]]*\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 160),
    attachments: (m.attachments || []).filter((a) => a.contentDisposition !== 'inline' || !a.contentId).map((a) => ({ name: a.filename || 'attachment', type: a.contentType || '', size: a.size || 0 })),
    cut: (m.text || '').length > MAX_TEXT || (typeof m.html === 'string' && m.html.length > MAX_HTML)
  }
}

// An attachment's bytes, by its place among a message's attachments.
export async function attachmentOf (bytes, index) {
  const m = await simpleParser(bytes, { skipImageLinks: true, skipTextToHtml: true, skipTextLinks: true })
  const list = (m.attachments || []).filter((a) => a.contentDisposition !== 'inline' || !a.contentId)
  const a = list[index]
  return a ? { name: a.filename || 'attachment', type: a.contentType || '', content: a.content } : null
}

// An .mbox file -> each message's bytes. Messages start at a line beginning
// "From " (after a blank line, or at the very start); lines inside a
// message that began ">From " were escaped and are given back.
export function splitMbox (buf) {
  const out = []
  const nl = Buffer.from('\nFrom ')
  let start = buf.subarray(0, 5).toString('latin1') === 'From ' ? 0 : -1
  if (start < 0) return buf.length ? [buf] : [] // not an mbox: one message
  let i = 0
  while (out.length < MAX_MESSAGES) {
    const next = buf.indexOf(nl, i + 1)
    const end = next < 0 ? buf.length : next + 1
    // Drop the "From " separator line itself.
    const lineEnd = buf.indexOf(10, start)
    const body = buf.subarray(lineEnd < 0 ? end : lineEnd + 1, end)
    if (body.length) out.push(unescapeFrom(body))
    if (next < 0) break
    start = next + 1
    i = next
  }
  return out
}

// Apple Mail's own .emlx: the message's length on the first line, the
// message, then Apple's notes about it (left out).
export function fromEmlx (buf) {
  const nl = buf.indexOf(10)
  const n = Number(buf.subarray(0, nl).toString('latin1').trim())
  return nl > 0 && Number.isInteger(n) && n > 0 ? buf.subarray(nl + 1, nl + 1 + n) : buf
}

const unescapeFrom = (b) => (b.indexOf('\n>From ') < 0 ? b : Buffer.from(b.toString('latin1').replace(/\n>(>*From )/g, '\n$1'), 'latin1'))
