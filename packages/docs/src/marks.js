// The look of text as plain facts ({ bold, font, size, color, link... }),
// the form Word files are compared in, to and from the editor's marks.


export const firstFont = (stack) => String(stack).split(',')[0].trim().replace(/^["']|["']$/g, '')

export function toPoints (size) {
  const m = /^([\d.]+)\s*(px|pt)?$/.exec(String(size || '').trim())
  if (!m) return null
  const v = parseFloat(m[1])
  return m[2] === 'pt' ? v : v * 0.75
}

export function toHex (color) {
  if (!color) return null
  const c = String(color).trim()
  let m = /^#?([0-9a-f]{6})$/i.exec(c)
  if (m) return m[1].toUpperCase()
  m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(c)
  if (m) return (m[1] + m[1] + m[2] + m[2] + m[3] + m[3]).toUpperCase()
  m = /^rgba?\((\d+)\D+(\d+)\D+(\d+)/i.exec(c)
  if (m) return [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase()
  return null
}

const SANS = /arial|helvet|calibri|carlito|verdana|tahoma|segoe|sans|aptos|gothic|century|candara|corbel|trebuchet|franklin|open|roboto|lato|noto/i
const MONO = /courier|consolas|mono|menlo|code|typewriter/i
export const fontStack = (name) => `${/^[\w-]+$/.test(name) ? name : `"${name.replace(/["\\;{}]/g, '')}"`}, ${MONO.test(name) ? 'monospace' : SANS.test(name) ? 'sans-serif' : 'serif'}`

const PLAIN = ['bold', 'italic', 'underline', 'strike', 'superscript', 'subscript', 'code']

// { bold: true, font: 'Arial' } to the editor's marks.
export function toMarks (m) {
  const out = [...(m.com || []).map((id) => ({ type: 'comment', attrs: { id } })), ...(m.ins ? [{ type: 'insertion', attrs: { id: m.ins } }] : []), ...(m.del ? [{ type: 'deletion', attrs: { id: m.del } }] : [])]
  if (m.code) return [{ type: 'code' }, ...out] // (code is only code)
  if (m.link) out.push({ type: 'link', attrs: { href: m.link } })
  if (m.font || m.size || m.color) out.push({ type: 'textStyle', attrs: { color: m.color ? `#${m.color.toLowerCase()}` : null, fontFamily: m.font ? fontStack(m.font) : null, fontSize: m.size ? `${m.size}pt` : null } })
  for (const k of PLAIN) if (m[k]) out.push({ type: k })
  if (m.highlight) out.push({ type: 'highlight', attrs: { color: `#${m.highlight.toLowerCase()}` } })
  return out
}

// Marks as Yjs keeps them on text ({ bold: {}, textStyle: {...} }).
export function fromAttributes (a = {}) {
  const m = {}
  for (const [key, v] of Object.entries(a)) {
    if (v == null) continue
    const k = key.split('--')[0]
    if (PLAIN.includes(k)) m[k] = true
    else if (k === 'comment') { if (v.id) m.com = [...(m.com || []), v.id].sort() } else if (k === 'insertion') m.ins = v.id
    else if (k === 'deletion') m.del = v.id
    else if (k === 'link') { if (v.href) m.link = v.href } else if (k === 'highlight') m.highlight = toHex(v.color) || 'FFF3A3'
    else if (k === 'textStyle') {
      if (v.fontFamily) m.font = firstFont(v.fontFamily)
      if (v.fontSize) { const s = toPoints(v.fontSize); if (s) m.size = Math.round(s * 2) / 2 }
      if (v.color) { const c = toHex(v.color); if (c) m.color = c }
    }
  }
  return m
}

const KEYS = [...PLAIN, 'link', 'font', 'size', 'color', 'highlight']
// (And what's said about text: comments on it, and changes suggested.)
const REVIEW = ['com', 'ins', 'del']
export const sameLook = (a, b) => KEYS.every((k) => (a[k] || null) === (b[k] || null))
export const sameMarks = (a, b) => sameLook(a, b) && REVIEW.every((k) => String(a[k] || '') === String(b[k] || ''))
export const markKey = (m) => [...KEYS, ...REVIEW].map((k) => (m[k] ? `${k}=${m[k]}` : '')).filter(Boolean).join(';')

// How text in a file looks, as marks: only what differs from its kind of paragraph.
export function marksOf (r, look, { link, linked, code }) {
  if (code && !link) return { code: true }
  const m = {}
  if (link) m.link = link
  if (r.bold && !look.bold) m.bold = true
  if (r.italic && !look.italic) m.italic = true
  if (r.underline && !linked) m.underline = true
  for (const k of ['strike', 'superscript', 'subscript']) if (r[k]) m[k] = true
  if (r.highlight) m.highlight = r.highlight
  if (r.font && r.font.toLowerCase() !== (look.font || '').toLowerCase()) m.font = r.font
  if (r.size && r.size !== look.size) m.size = r.size
  if (r.color && r.color !== look.color && !linked) m.color = r.color
  return m
}
