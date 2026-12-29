// Reading mail: one message (.eml, or what IMAP hands over), and .mbox
// files, which are many messages one after another. Node only.

import { simpleParser } from 'mailparser'

export const MAX_TEXT = 200 * 1024 // characters of plain text kept per message
export const MAX_HTML = 400 * 1024 // characters of HTML kept per message
export const MAX_MESSAGES = 20000 // in one archive

const addresses = (a) => (a?.value || []).map((x) => ({ name: x.name || '', address: (x.address || '').toLowerCase() })).filter((x) => x.name || x.address)

// HTML that can't do anything when shown: no scripts, frames, forms, or
// addresses that run something. (It's shown in a frame that can't run
// anything as well.) Read once from beginning to end, a tag at a time, so a
// message can't be made to take long.
const GONE = new Set(['script', 'iframe', 'object', 'applet', 'noscript', 'template', 'textarea', 'title', 'xmp', 'noembed', 'noframes', 'plaintext']) // (with what's inside)
const UNTAGGED = new Set(['frame', 'frameset', 'embed', 'form', 'base', 'meta', 'link', 'input', 'button', 'select', 'portal'])
export function quietHtml (html) {
  const s = String(html || '')
  const low = s.toLowerCase()
  const out = []
  let at = 0
  while (at < s.length) {
    const open = s.indexOf('<', at)
    if (open < 0) { out.push(s.slice(at)); break }
    out.push(s.slice(at, open))
    if (s.startsWith('<!--', open)) { const end = s.indexOf('-->', open + 4); if (end < 0) break; at = end + 3; continue }
    const name = /^<(\/?)([a-z][a-z0-9:-]{0,40})/i.exec(s.slice(open, open + 44))
    if (!name) { if (/[!?/]/.test(s[open + 1] || '')) { const end = s.indexOf('>', open); if (end < 0) break; at = end + 1 } else { out.push('&lt;'); at = open + 1 } continue }
    // To the end of the tag, past what's in quotes.
    let end = open + name[0].length
    const attrs = []
    while (end < s.length && s[end] !== '>') {
      if (/[\s/]/.test(s[end])) { end++; continue }
      const from = end
      while (end < s.length && !/[\s/>=]/.test(s[end])) end++
      const key = s.slice(from, end).toLowerCase()
      while (end < s.length && /\s/.test(s[end])) end++
      let value = null
      if (s[end] === '=') {
        end++
        while (end < s.length && /\s/.test(s[end])) end++
        const q = s[end]
        if (q === '"' || q === "'") { const to = s.indexOf(q, end + 1); if (to < 0) return out.join(''); value = s.slice(end + 1, to); end = to + 1 } else { const v = end; while (end < s.length && !/[\s>]/.test(s[end])) end++; value = s.slice(v, end) }
      } else if (end === from) end++
      if (key) attrs.push([key, value])
    }
    at = end + 1
    const [, close, tag] = name
    const what = tag.toLowerCase()
    if (GONE.has(what)) {
      if (close) continue
      const to = low.indexOf(`</${what}`, at)
      if (to < 0) break
      const past = s.indexOf('>', to)
      at = past < 0 ? s.length : past + 1
      continue
    }
    if (UNTAGGED.has(what)) continue
    if (close) { out.push(`</${what}>`); continue }
    const kept = attrs.filter(([k, v]) => /^[a-z][a-z0-9:-]*$/.test(k) && !k.startsWith('on') && k !== 'srcdoc' && !(/^(href|src|action|formaction|xlink:href|background|poster)$/.test(k) && /^(javascript|vbscript|data:(?!image\/))/i.test(String(v).replace(/&(#x?0*(9|a|d|10|13)|tab|newline);?|[\u0000-\u0020]/gi, ''))))
    out.push(`<${what}${kept.map(([k, v]) => (v === null ? ` ${k}` : ` ${k}="${v.replace(/"/g, '&quot;')}"`)).join('')}>`)
  }
  return out.join('')
}

// What an HTML message says, as plain text. (The library's own way takes
// longer and longer the deeper a message is nested, so one made to be deep
// could stop everything; this goes through it once.)
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', trade: '™', hellip: '…', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', euro: '€', pound: '£', zwnj: '', shy: '' }
export function wordsOf (html) {
  let out = ''
  let hidden = null // inside something that isn't words
  for (const [, close, tag, words] of quietHtml(String(html || '').slice(0, MAX_HTML * 2)).matchAll(/<(\/?)([a-z][a-z0-9]*)[^>]*>|([^<]+|<)/gi)) {
    const name = tag?.toLowerCase()
    if (hidden) { if (name === hidden && close) hidden = null; continue }
    if (name && !close && ['style', 'script', 'title', 'head'].includes(name)) { hidden = name; continue }
    if (name) out += /^(p|div|br|tr|li|h[1-6]|table|ul|ol|blockquote|section|article|hr|pre)$/.test(name) ? (close && /^(p|h[1-6]|blockquote|table|ul|ol)$/.test(name) ? '\n\n' : '\n') : /^t[dh]$/.test(name) && close ? ' ' : ''
    else out += words.replace(/\s+/g, ' ')
  }
  return out.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, e) => { if (e[0] !== '#') return NAMED[e.toLowerCase()] ?? all; const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '' }).replace(/[ \t]*\n[ \t]*/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

const HOW = { skipImageLinks: true, skipTextToHtml: true, skipTextLinks: true, skipHtmlToText: true }

// An invitation, or an answer to one, that came with it.
const MAX_ICS = 64 * 1024
const calendarIn = (m) => { const a = (m.attachments || []).find((x) => /^(text\/calendar|application\/ics)/i.test(x.contentType || '') && x.size <= MAX_ICS); return a ? a.content.toString('utf8') : null }

// Sent by a program: a list, a newsletter, an automatic answer.
const automatic = (m) => {
  const h = (name) => String(m.headers?.get(name) ?? '').toLowerCase()
  return (h('auto-submitted') && h('auto-submitted') !== 'no') || /^(bulk|junk|list|auto_reply)/.test(h('precedence')) || m.headers?.has('list') || m.headers?.has('x-autoreply') || h('x-auto-response-suppress').includes('all')
}

// One message's bytes -> what we keep of it.
export async function parseMessage (bytes) {
  const m = await simpleParser(bytes, HOW)
  const words = m.text || wordsOf(m.html)
  const text = words.slice(0, MAX_TEXT)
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
    snippet: text.slice(0, 4000).replace(/\s*\[(https?|mailto):[^\]]*\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 160),
    attachments: (m.attachments || []).filter((a) => a.contentDisposition !== 'inline' || !a.contentId).map((a) => ({ name: a.filename || 'attachment', type: a.contentType || '', size: a.size || 0 })),
    ...(calendarIn(m) ? { ics: calendarIn(m) } : {}),
    ...(automatic(m) ? { auto: true } : {}),
    cut: words.length > MAX_TEXT || (typeof m.html === 'string' && m.html.length > MAX_HTML)
  }
}

// An attachment's bytes, by its place among a message's attachments.
export async function attachmentOf (bytes, index) {
  const m = await simpleParser(bytes, HOW)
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
