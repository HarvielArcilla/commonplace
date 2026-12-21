// vCard (.vcf), the address-book file every mail app and phone reads and
// writes: versions 2.1, 3.0 and 4.0 in, 3.0 out (what the most apps take).
// Pictures, groups and the rarer fields aren't kept.

const MAX_CARDS = 20000

// Lines folded at 75 characters are joined, and so are quoted-printable
// (2.1) lines that end in a soft break.
function unfold (text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n')
  const out = []
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]
    if (/ENCODING=QUOTED-PRINTABLE/i.test(line.split(':')[0])) while (line.endsWith('=') && i + 1 < lines.length) line += '\n' + lines[++i]
    out.push(line)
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
  return { name, params, types, value }
}

const LABELS = ['home', 'work', 'cell', 'mobile', 'fax', 'main', 'pager', 'other', 'iphone']
const labelOf = (types) => {
  const t = types.find((x) => LABELS.includes(x))
  return t === 'cell' || t === 'iphone' ? 'mobile' : t || ''
}

// The contacts in a .vcf, as the address book keeps them.
export function parseVcf (text) {
  const cards = []
  let card = null
  for (const raw of unfold(text)) {
    const line = raw.trimEnd()
    if (!line) continue
    if (/^BEGIN:VCARD$/i.test(line)) { card = { name: '', emails: [], phones: [] }; continue }
    if (/^END:VCARD$/i.test(line)) {
      if (card && (card.name || card.emails.length || card.phones.length || card.org)) cards.push(card)
      card = null
      if (cards.length >= MAX_CARDS) break
      continue
    }
    if (!card) continue
    const p = readLine(line)
    if (!p) continue
    const v = p.value
    if (p.name === 'FN') card.name = unescape(v).trim()
    else if (p.name === 'N' && !card.name) {
      const [family, given, middle, prefix, suffix] = splitOn(v, ';').map((x) => unescape(x).trim())
      card.name = [prefix, given, middle, family, suffix].filter(Boolean).join(' ')
    } else if (p.name === 'EMAIL') card.emails.push({ label: labelOf(p.types), value: unescape(v).trim() })
    else if (p.name === 'TEL') card.phones.push({ label: labelOf(p.types), value: unescape(v).replace(/^tel:/i, '').trim() })
    else if (p.name === 'ORG') card.org = splitOn(v, ';').map((x) => unescape(x).trim()).filter(Boolean).join(', ')
    else if (p.name === 'TITLE') card.title = unescape(v).trim()
    else if (p.name === 'NOTE') card.notes = unescape(v).trim()
    else if (p.name === 'URL' && !card.website) card.website = unescape(v).trim()
    else if (p.name === 'BDAY') card.birthday = birthday(v)
    else if (p.name === 'ADR' && !card.address) {
      const [box, ext, street, city, region, code, country] = splitOn(v, ';').map((x) => unescape(x).trim())
      card.address = [box, ext, street, [city, region, code].filter(Boolean).join(' '), country].filter(Boolean).join('\n')
    }
  }
  for (const c of cards) for (const k of Object.keys(c)) if (c[k] === '' && k !== 'name') delete c[k]
  return cards
}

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
  return out.join('\r\n ')
}

// Contacts as a .vcf (vCard 3.0).
export function toVcf (contacts) {
  const lines = []
  for (const c of contacts) {
    const name = c.name || c.person?.name || c.emails?.[0]?.value || c.org || 'No name'
    const words = name.split(/\s+/)
    const family = words.length > 1 ? words[words.length - 1] : ''
    const given = words.length > 1 ? words.slice(0, -1).join(' ') : words[0]
    lines.push('BEGIN:VCARD', 'VERSION:3.0', `FN:${escape(name)}`, `N:${escape(family)};${escape(given)};;;`)
    for (const e of c.emails || []) lines.push(`EMAIL;TYPE=INTERNET${TYPE_OUT[e.label] ? `,${TYPE_OUT[e.label]}` : ''}:${escape(e.value)}`)
    for (const t of c.phones || []) lines.push(`TEL${TYPE_OUT[t.label] ? `;TYPE=${TYPE_OUT[t.label]}` : ''}:${escape(t.value)}`)
    if (c.org) lines.push(`ORG:${escape(c.org)}`)
    if (c.title) lines.push(`TITLE:${escape(c.title)}`)
    if (c.birthday) lines.push(`BDAY:${c.birthday.startsWith('--') ? c.birthday : c.birthday.replace(/-/g, '')}`)
    if (c.website) lines.push(`URL:${escape(c.website)}`)
    if (c.address) {
      const parts = c.address.split('\n')
      lines.push(`ADR;TYPE=HOME:;;${escape(parts[0] || '')};${escape(parts.slice(1).join(', '))};;;`)
    }
    if (c.notes) lines.push(`NOTE:${escape(c.notes)}`)
    lines.push('END:VCARD')
  }
  return lines.map(fold).join('\r\n') + (lines.length ? '\r\n' : '')
}
