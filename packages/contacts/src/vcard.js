// vCard (.vcf), the address-book file every mail app and phone reads and
// writes: versions 2.1, 3.0 and 4.0 in, 3.0 out (what the most apps take).
// A file of them can be opened and saved where it is: pictures, groups and
// the rarer fields stay in it.

import { $t } from '@commonplace/words'
import { decodeFile, encodeFile } from '@commonplace/formats/text-file'
import { splice } from '@commonplace/formats/ooxml'
import { takeRecords, changedRecords } from '@commonplace/core/records'
import { CONTACTS } from './model.js'

const MAX_CARDS = 20000
const PERSON = 'X-COMMONPLACE-PERSON' // who they are here

// Its lines, each with where it is in the text. Lines folded at 75
// characters are joined, and so are quoted-printable (2.1) ones that end in
// a soft break.
function linesOf (text) {
  const out = []
  let i = 0
  while (i < text.length) {
    const from = i
    const next = () => { const n = text.indexOf('\n', i); const s = text.slice(i, n < 0 ? text.length : n); i = n < 0 ? text.length : n + 1; return s }
    const pieces = [next()]
    const quoted = /ENCODING=QUOTED-PRINTABLE/i.test(pieces[0].split(':')[0])
    const soft = () => quoted && pieces[pieces.length - 1].endsWith('=')
    while (i < text.length && (/[ \t]/.test(text[i]) || soft())) pieces.push(soft() ? `\n${next()}` : next().slice(1))
    out.push({ line: pieces.join('').trimEnd(), from, to: i })
  }
  return out
}

const unescape = (v) => v.replace(/\\([\\,;nN])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c))
const splitOn = (v, sep) => {
  const out = []
  let cur = ''
  for (let i = 0; i < v.length; i++) {
    if (v[i] === '\\' && i + 1 < v.length) { cur += v[i] + v[i + 1]; i++; continue }
    if (v[i] === sep) { out.push(cur); cur = ''; continue }
    cur += v[i]
  }
  out.push(cur)
  return out
}

function quotedPrintable (v, charset) {
  const bytes = []
  const s = v.replace(/=\n/g, '')
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '=' && /^[0-9A-F]{2}$/i.test(s.slice(i + 1, i + 3))) { bytes.push(parseInt(s.slice(i + 1, i + 3), 16)); i += 2 } else bytes.push(s.charCodeAt(i) & 0xff)
  }
  try { return new TextDecoder(charset || 'utf-8').decode(new Uint8Array(bytes)) } catch { return new TextDecoder().decode(new Uint8Array(bytes)) }
}

// One line: name, parameters, value.
function readLine (line) {
  let colon = -1
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') quoted = !quoted
    else if (line[i] === ':' && !quoted) { colon = i; break }
  }
  if (colon < 0) return null
  const [rawName, ...rawParams] = line.slice(0, colon).split(';')
  const name = rawName.replace(/^[^.]*\./, '').toUpperCase() // (item1.EMAIL: Apple's grouping)
  const params = {}
  const types = []
  for (const p of rawParams) {
    const eq = p.indexOf('=')
    const key = (eq < 0 ? 'TYPE' : p.slice(0, eq)).toUpperCase()
    const value = (eq < 0 ? p : p.slice(eq + 1)).replace(/^"|"$/g, '')
    if (key === 'TYPE') types.push(...value.split(',').map((t) => t.toLowerCase()))
    else params[key] = value
  }
  let value = line.slice(colon + 1)
  if ((params.ENCODING || '').toUpperCase() === 'QUOTED-PRINTABLE') value = quotedPrintable(value, params.CHARSET)
  return { name, params, types, value, head: line.slice(0, colon) }
}

const LABELS = ['home', 'work', 'cell', 'mobile', 'fax', 'main', 'pager', 'other', 'iphone']
const labelOf = (types) => {
  const t = types.find((x) => LABELS.includes(x))
  return t === 'cell' || t === 'iphone' ? 'mobile' : t || ''
}

// The contacts in a .vcf, each with where it is: [{ fields, from, to, end,
// props }] (end: where a new line of it goes).
function readCards (text) {
  const out = []
  let card = null
  for (const { line, from, to } of linesOf(text)) {
    if (/^BEGIN:VCARD$/i.test(line)) { card = { fields: { name: '', emails: [], phones: [] }, props: [], from }; continue }
    if (/^END:VCARD$/i.test(line)) {
      if (card && out.length < MAX_CARDS) out.push({ ...card, end: from, to })
      card = null
      continue
    }
    const p = card && readLine(line)
    if (!p) continue
    card.props.push({ ...p, from, to })
    const c = card.fields
    const v = p.value
    const plain = unescape(v).trim()
    if (p.name === 'FN' && !c.said) { c.name = plain; c.said = true }
    else if (p.name === 'N' && !c.name) c.name = nameOf(v)
    else if (p.name === 'EMAIL') c.emails.push({ label: labelOf(p.types), value: plain })
    else if (p.name === 'TEL') c.phones.push({ label: labelOf(p.types), value: plain.replace(/^tel:/i, '') })
    else if (p.name === 'ORG') c.org ||= splitOn(v, ';').map((x) => unescape(x).trim()).filter(Boolean).join(', ')
    else if (p.name === 'TITLE') c.title ||= plain
    else if (p.name === 'NOTE') c.notes ||= plain
    else if (p.name === 'URL' && !c.website) c.website = plain
    else if (p.name === 'BDAY') c.birthday ||= birthday(v)
    else if (p.name === PERSON) { const [userId, name] = splitOn(v, ';').map(unescape); if (userId) c.person = { userId, name: name || '' } }
    else if (p.name === 'ADR' && !c.address) {
      const [box, ext, street, city, region, code, country] = splitOn(v, ';').map((x) => unescape(x).trim())
      c.address = [box, ext, street, [city, region, code].filter(Boolean).join(' '), country].filter(Boolean).join('\n')
    }
  }
  for (const { fields } of out) { delete fields.said; for (const k of Object.keys(fields)) if (fields[k] === '' && k !== 'name') delete fields[k] }
  return out
}
const nameOf = (v) => { const [family, given, middle, prefix, suffix] = splitOn(v, ';').map((x) => unescape(x).trim()); return [prefix, given, middle, family, suffix].filter(Boolean).join(' ') }
const someone = (c) => c.name || c.emails.length || c.phones.length || c.org

// The contacts in a .vcf, as the address book keeps them.
export const parseVcf = (text) => readCards(String(text || '').replace(/\r\n?/g, '\n')).map((c) => c.fields).filter(someone)

// 1990-04-12, 19900412, --0412 (no year) → 'YYYY-MM-DD' or '--MM-DD'.
function birthday (v) {
  const s = String(v || '').trim().replace(/T.*$/, '')
  let m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(s)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = /^--(\d{2})-?(\d{2})$/.exec(s)
  if (m) return `--${m[1]}-${m[2]}`
  return ''
}

const escape = (v) => String(v ?? '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;')
const TYPE_OUT = { mobile: 'CELL', home: 'HOME', work: 'WORK', fax: 'FAX', main: 'MAIN', pager: 'PAGER', other: 'OTHER' }

// Folded at 75 octets, as the format asks (never inside a character).
function fold (line) {
  const enc = new TextEncoder()
  if (enc.encode(line).length <= 75) return line
  const out = []
  let cur = ''
  let size = 0
  for (const ch of line) {
    const n = enc.encode(ch).length
    if (size + n > (out.length ? 74 : 75)) { out.push(cur); cur = ''; size = 0 }
    cur += ch
    size += n
  }
  out.push(cur)
  return out.join('\n ')
}

const lines = (list) => list.filter(Boolean).map((l) => `${fold(l)}\n`).join('')
const nameLine = (name) => { const words = name.split(/\s+/); const family = words.length > 1 ? words.pop() : ''; return `N:${escape(family)};${escape(words.join(' '))};;;` }
const typed = (label, more = []) => { const t = [...more, TYPE_OUT[label]].filter(Boolean); return t.length ? `;TYPE=${t.join(',')}` : '' }
const emailLine = (e) => `EMAIL${typed(e.label, ['INTERNET'])}:${escape(e.value)}`
const phoneLine = (t) => `TEL${typed(t.label)}:${escape(t.value)}`
const bdayLine = (b) => `BDAY:${b.startsWith('--') ? b : b.replace(/-/g, '')}`
const personLine = (p) => `${PERSON}:${escape(p.userId)};${escape(p.name)}`
const addressLine = (address) => { const parts = address.split('\n'); return `ADR;TYPE=HOME:;;${escape(parts[0] || '')};${escape(parts.slice(1).join(', '))};;;` }

function newCard (c) {
  const name = c.name || c.person?.name || c.emails?.[0]?.value || c.org || $t('No name')
  return lines(['BEGIN:VCARD', 'VERSION:3.0', `FN:${escape(name)}`, nameLine(name), ...(c.emails || []).map(emailLine), ...(c.phones || []).map(phoneLine), c.org && `ORG:${escape(c.org)}`, c.title && `TITLE:${escape(c.title)}`, c.birthday && bdayLine(c.birthday), c.website && `URL:${escape(c.website)}`, c.address && addressLine(c.address), c.notes && `NOTE:${escape(c.notes)}`, c.person && personLine(c.person), 'END:VCARD'])
}

// Contacts as a .vcf (vCard 3.0).
export const toVcf = (contacts) => contacts.map(newCard).join('').replace(/\n/g, '\r\n')

// ---- a file of its own: only the lines that say something else are changed --------------

// Each card by its id: its own, or its name's (and which of those it is).
function byId (text) {
  const out = new Map()
  for (const c of readCards(text)) {
    if (!someone(c.fields)) continue
    let id = c.props.find((p) => p.name === 'UID')?.value.trim() || `name ${c.fields.name || c.fields.emails[0]?.value || c.fields.phones[0]?.value || c.fields.org}`
    while (out.has(id)) id += '+'
    out.set(id, c)
  }
  return out
}

export async function openVcf (ydoc, bytes) {
  updateFromVcf(ydoc, bytes)
  return { left: /^(?:[\w-]+\.)?PHOTO[;:]/mi.test(decodeFile(bytes).text) ? ['photos'] : [] }
}

export function updateFromVcf (ydoc, bytes) {
  const { text } = decodeFile(bytes)
  if (text.trim() && !/BEGIN:VCARD/i.test(text)) throw new Error($t('This isn’t a contacts file, or it’s damaged.'))
  ydoc.transact(() => takeRecords(ydoc.getMap(CONTACTS), new Map([...byId(text)].map(([id, c]) => [id, c.fields]))))
}

export async function saveVcf (bytes, base, now) {
  const { text, like } = decodeFile(bytes)
  const cards = byId(text)
  const { gone, fresh, changed } = changedRecords(base.getMap(CONTACTS), now.getMap(CONTACTS))
  const edits = []
  for (const id of gone) { const c = cards.get(id); if (c) edits.push({ from: c.from, to: c.to, text: '' }) }
  for (const { id, was, now: is, fields } of changed) { const c = cards.get(id); if (c) edits.push(...change(c, was, is, fields)) }
  if (fresh.length) edits.push({ from: text.length, to: text.length, text: (text && !text.endsWith('\n') ? '\n' : '') + fresh.map((x) => newCard(x.now)).join('') })
  if (!edits.length) return bytes
  return encodeFile(splice(text, edits), like)
}

function change (card, was, is, fields) {
  const edits = []
  const add = []
  // (What else a line says of itself, its kind or its language, stays; how
  // it was encoded doesn't.)
  const head = (p) => p.head.split(';').filter((x) => !/^(ENCODING=|CHARSET=|QUOTED-PRINTABLE$)/i.test(x)).join(';')
  const set = (p, name, value) => {
    // (Taken away: every one of them, or the next would be read instead.)
    if (p && !value) for (const x of card.props) { if (x.name === p.name) edits.push({ from: x.from, to: x.to, text: '' }) } else if (p) edits.push({ from: p.from, to: p.to, text: lines([`${head(p)}:${value}`]) })
    else if (value) add.push(`${name}:${value}`)
  }
  const one = (name) => card.props.find((p) => p.name === name)
  for (const k of fields) {
    if (k === 'name') { set(one('FN'), 'FN', escape(is.name || is.emails?.[0]?.value || $t('No name'))); const n = one('N'); if (!n || nameOf(n.value) !== is.name) set(n, 'N', nameLine(is.name || '').slice(2)) } else if (k === 'org') set(one('ORG'), 'ORG', is.org && escape(is.org))
    else if (k === 'title') set(one('TITLE'), 'TITLE', is.title && escape(is.title))
    else if (k === 'notes') set(one('NOTE'), 'NOTE', is.notes && escape(is.notes))
    else if (k === 'website') set(one('URL'), 'URL', is.website && escape(is.website))
    else if (k === 'birthday') set(one('BDAY'), 'BDAY', is.birthday && bdayLine(is.birthday).slice(5))
    else if (k === 'person') set(one(PERSON), PERSON, is.person && personLine(is.person).slice(PERSON.length + 1))
    else if (k === 'address') set(one('ADR'), 'ADR;TYPE=HOME', is.address && addressLine(is.address).replace(/^[^:]*:/, ''))
    else if (k === 'emails' || k === 'phones') {
      // Line by line: one that's still there keeps its line, one that only
      // has another number keeps what else its line says.
      const props = card.props.filter((p) => p.name === (k === 'emails' ? 'EMAIL' : 'TEL'))
      const had = was[k] || []
      const left = new Set(had.map((_, i) => i))
      const want = (is[k] || []).map((x) => { const i = had.findIndex((h, n) => left.has(n) && h.value === x.value && h.label === x.label); if (i >= 0) left.delete(i); return { x, i } })
      for (const w of want) {
        if (w.i >= 0) continue
        const i = [...left].find((n) => had[n].label === w.x.label || had[n].value === w.x.value)
        const line = k === 'emails' ? emailLine(w.x) : phoneLine(w.x)
        if (i === undefined) { add.push(line); continue }
        left.delete(i)
        const p = props[i]
        edits.push({ from: p.from, to: p.to, text: lines([had[i].label === w.x.label ? `${head(p)}:${escape(w.x.value)}` : line]) })
      }
      for (const i of left) edits.push({ from: props[i].from, to: props[i].to, text: '' })
    }
  }
  if (add.length) edits.push({ from: card.end, to: card.end, text: lines(add) })
  return edits
}
