// Office files from before 2007 (.xls, .ppt, .doc), as far as their words
// and numbers go: a spreadsheet's values with their kinds and widths, a
// presentation's text slide by slide, a document's paragraphs. Pictures,
// charts and layout aren't read, and macros are never looked at. Every
// length in these files is checked against what's really there.

import { $t } from '@commonplace/words'
import CFB from 'cfb'
import WordExtractor from 'word-extractor'

const damaged = () => new Error($t('This file couldn’t be read. It may be damaged.'))
const locked = () => new Error($t('This file is password-protected, so it can’t be read here. Open it in Office and save it without a password.'))

function open (bytes) {
  try { return CFB.read(bytes, { type: 'buffer' }) } catch { throw damaged() }
}
const stream = (cfb, ...names) => { for (const n of names) { const f = CFB.find(cfb, n); if (f?.content?.length) return Buffer.from(f.content) } return null }

// ---- .xls (BIFF8, and BIFF5 from Excel 95) ----------------------------------------

const MAX_CELLS = 1000000
const ERRORS = { 0: '#NULL!', 7: '#DIV/0!', 15: '#VALUE!', 23: '#REF!', 29: '#NAME?', 36: '#NUM!', 42: '#N/A' }
const inCells = (r, c) => r < 65536 && c < 256

// Text spread over a record and the CONTINUE records after it: each piece
// after the first starts by saying again how wide its letters are.
class Pieces {
  constructor (list) { this.list = list; this.i = 0; this.p = 0 }

  get left () { return this.list[this.i].length - this.p }
  more () { if (this.i + 1 >= this.list.length) return false; this.i++; this.p = 0; return true }
  need (n) { if (this.left < n && !(this.left === 0 && this.more() && this.left >= n)) throw damaged() }
  u8 () { this.need(1); return this.list[this.i][this.p++] }
  u16 () { this.need(2); const v = this.list[this.i].readUInt16LE(this.p); this.p += 2; return v }
  u32 () { this.need(4); const v = this.list[this.i].readUInt32LE(this.p); this.p += 4; return v }
  skip (n) { while (n > this.left) { n -= this.left; if (!this.more()) return } this.p += n }

  text (length) {
    let flags = this.u8()
    const runs = flags & 8 ? this.u16() : 0
    const extra = flags & 4 ? this.u32() : 0
    let out = ''
    while (length > 0) {
      if (this.left === 0) { if (!this.more()) throw damaged(); flags = (flags & ~1) | (this.u8() & 1) }
      const wide = flags & 1
      const n = Math.min(length, wide ? this.left >> 1 : this.left)
      if (!n) throw damaged()
      const end = this.p + (wide ? n * 2 : n)
      out += this.list[this.i].toString(wide ? 'utf16le' : 'latin1', this.p, end)
      this.p = end
      length -= n
    }
    this.skip(runs * 4 + extra)
    return out
  }
}

const rk = (v) => { const b = Buffer.alloc(8); let n; if (v & 2) n = (v | 0) >> 2; else { b.writeUInt32LE((v & ~3) >>> 0, 4); n = b.readDoubleLE(0) } return v & 1 ? n / 100 : n }

// What a number format makes a number: a date, a time, a percentage, money.
function formatKind (id, code) {
  if ((id >= 14 && id <= 17) || id === 22 || (id >= 27 && id <= 36) || (id >= 50 && id <= 58)) return 'date'
  if ((id >= 18 && id <= 21) || (id >= 45 && id <= 47)) return 'time'
  if (id === 9 || id === 10) return 'percent'
  if ((id >= 5 && id <= 8) || id === 42 || id === 44) return 'currency'
  if (!code) return null
  const bare = code.replace(/"[^"]*"|\\.|_.|\*.|\[(?![hms]+\])[^\]]*\]/gi, '')
  if (/[yd]/i.test(bare) || /m{3}/i.test(bare)) return 'date'
  if (/h|s/i.test(bare)) return 'time'
  if (bare.includes('%')) return 'percent'
  return /[$€£¥]|\[\$/.test(code) ? 'currency' : null
}

const clock = (v) => { const s = Math.round((v % 1) * 86400); const p = (n) => String(n).padStart(2, '0'); return `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}${s % 60 ? `:${p(s % 60)}` : ''}` }

// -> { sheets: [{ name, cells: [{ r, c, input, style }], widths }], formulas, cut }
export function readXls (bytes) {
  const b = stream(open(bytes), 'Workbook', 'Book')
  if (!b) throw damaged()
  const records = function * (at) {
    while (at + 4 <= b.length) {
      const type = b.readUInt16LE(at)
      const len = b.readUInt16LE(at + 2)
      if (at + 4 + len > b.length) return
      yield { type, d: b.subarray(at + 4, at + 4 + len), next: at + 4 + len }
      at += 4 + len
    }
  }

  const sheets = []
  const fonts = []
  const xfs = []
  const formats = new Map()
  let shared = []
  let biff8 = true
  let from1904 = false
  let depth = 0
  const continues = (at) => { const out = []; for (const x of records(at)) { if (x.type !== 0x3c) break; out.push(x.d) } return out }
  const short = (d, at, n) => (biff8 ? new Pieces([d.subarray(at)]).text(n) : d.toString('latin1', at, at + n))
  for (const { type, d, next } of records(0)) {
    if (type === 0x809) { depth++; if (depth === 1) biff8 = d.readUInt16LE(0) >= 0x600 } else if (type === 0x0a) break
    else if (type === 0x2f) throw locked()
    else if (type === 0x22) from1904 = d.readUInt16LE(0) === 1
    else if (type === 0x31) fonts.push({ bold: d.readUInt16LE(6) >= 600, italic: Boolean(d.readUInt16LE(2) & 2) })
    else if (type === 0x41e) formats.set(d.readUInt16LE(0), biff8 ? short(d, 4, d.readUInt16LE(2)) : short(d, 3, d[2]))
    else if (type === 0xe0) xfs.push({ font: d.readUInt16LE(0), format: d.readUInt16LE(2) })
    else if (type === 0x85) sheets.push({ at: d.readUInt32LE(0), kind: d[5], hidden: d[4] & 3, name: short(d, 7, d[6]) })
    else if (type === 0xfc) {
      const p = new Pieces([d, ...continues(next)])
      p.u32()
      const n = p.u32()
      shared = []
      while (shared.length < n) { try { shared.push(p.text(p.u16())) } catch { break } }
    }
  }

  const styles = xfs.map((x) => {
    const f = fonts[x.font > 4 ? x.font - 1 : x.font] || {} // (there's no font 4)
    return { kind: formatKind(x.format, formats.get(x.format)), style: { ...(f.bold ? { b: true } : {}), ...(f.italic ? { i: true } : {}) } }
  })
  let total = 0
  let formulas = 0
  let cut = false
  const out = []
  for (const s of sheets) {
    if (s.kind !== 0) continue // (chart sheets and macro sheets)
    const cells = []
    const widths = []
    const put = (r, c, xf, value) => {
      if (value === '' || value == null || !inCells(r, c)) return
      if (++total > MAX_CELLS) { cut = true; return }
      const { kind, style } = styles[xf] || { kind: null, style: {} }
      let input = value
      let nf = null
      if (typeof value === 'number') {
        if (kind === 'time' && value < 1) input = clock(value)
        else {
          if ((kind === 'date' || kind === 'time') && from1904) input = value + 1462
          nf = kind === 'time' ? 'date' : kind
        }
      } else if (typeof value === 'string' && value.startsWith('=')) input = `'${value}` // (text, not a formula)
      const look = { ...style, ...(nf ? { nf } : {}) }
      cells.push({ r, c, input: String(input), style: Object.keys(look).length ? look : null })
    }
    let waiting = null // a formula whose answer is text, which comes next
    let inner = 0
    if (s.at >= b.length) throw damaged()
    for (const { type, d, next } of records(s.at)) {
      if (type === 0x809) inner++
      else if (type === 0x0a) { if (--inner <= 0) break } else if (inner > 1) continue // (a chart inside the sheet)
      else if (type === 0x203) put(d.readUInt16LE(0), d.readUInt16LE(2), d.readUInt16LE(4), d.readDoubleLE(6))
      else if (type === 0x27e) put(d.readUInt16LE(0), d.readUInt16LE(2), d.readUInt16LE(4), rk(d.readUInt32LE(6)))
      else if (type === 0xbd) for (let i = 0, c = d.readUInt16LE(2); 4 + i * 6 + 6 <= d.length - 2; i++) put(d.readUInt16LE(0), c + i, d.readUInt16LE(4 + i * 6), rk(d.readUInt32LE(6 + i * 6)))
      else if (type === 0xfd) put(d.readUInt16LE(0), d.readUInt16LE(2), d.readUInt16LE(4), shared[d.readUInt32LE(6)])
      else if (type === 0x204) put(d.readUInt16LE(0), d.readUInt16LE(2), d.readUInt16LE(4), short(d, 8, d.readUInt16LE(6)))
      else if (type === 0x205) put(d.readUInt16LE(0), d.readUInt16LE(2), d.readUInt16LE(4), d[7] ? ERRORS[d[6]] || '#VALUE!' : d[6] ? 'TRUE' : 'FALSE')
      else if (type === 0x06) {
        const [r, c, xf] = [d.readUInt16LE(0), d.readUInt16LE(2), d.readUInt16LE(4)]
        formulas++
        if (d.readUInt16LE(12) !== 0xffff) put(r, c, xf, d.readDoubleLE(6))
        else if (d[6] === 0) waiting = [r, c, xf]
        else if (d[6] === 1) put(r, c, xf, d[8] ? 'TRUE' : 'FALSE')
        else if (d[6] === 2) put(r, c, xf, ERRORS[d[8]] || '#VALUE!')
      } else if (type === 0x207 && waiting) { put(...waiting, biff8 ? new Pieces([d.subarray(2), ...continues(next)]).text(d.readUInt16LE(0)) : short(d, 2, d.readUInt16LE(0))); waiting = null } else if (type === 0x7d) {
        const px = Math.round(d.readUInt16LE(4) / 256 * 7 + 5)
        for (let c = d.readUInt16LE(0); c <= Math.min(255, d.readUInt16LE(2)); c++) widths[c] = Math.max(24, Math.min(600, px))
      }
    }
    // (Widths past the last thing in the sheet say nothing.)
    const last = cells.reduce((m, x) => Math.max(m, x.c), -1)
    out.push({ name: s.name || $t('Sheet {outCount}', { outCount: out.length + 1 }), cells, widths: widths.slice(0, last + 1) })
  }
  if (!out.length) throw damaged()
  return { sheets: out, formulas, cut }
}

// ---- .ppt ---------------------------------------------------------------------------

const TITLE = new Set([0, 6]) // (the kinds of text a slide's title is)

// -> { slides: [{ title, body: [paragraph], notes }], pictures }
export function readPpt (bytes) {
  const cfb = open(bytes)
  if (CFB.find(cfb, 'EncryptedSummary')) throw locked()
  const b = stream(cfb, 'PowerPoint Document')
  if (!b) throw damaged()
  const head = (at) => (at + 8 <= b.length ? { type: b.readUInt16LE(at + 2), box: (b[at] & 15) === 15, instance: b.readUInt16LE(at) >> 4, from: at + 8, to: Math.min(b.length, at + 8 + b.readUInt32LE(at + 4)) } : null)
  const inside = function * (rec) { for (let at = rec.from, h; at < rec.to && (h = head(at)); at = h.to) yield h }
  const say = (h) => b.toString(h.type === 4000 ? 'utf16le' : 'latin1', h.from, h.to)

  // Where each part is now: the file keeps every save, newest last.
  const where = new Map()
  let doc = null
  const user = stream(cfb, 'Current User')
  let edit = user && user.length >= 20 ? user.readUInt32LE(16) : -1
  for (let n = 0; n < 1000 && edit > 0; n++) {
    const h = head(edit)
    if (h?.type !== 4085) break
    const dir = head(b.readUInt32LE(h.from + 12))
    if (dir?.type === 6002) {
      for (let at = dir.from; at + 4 <= dir.to;) {
        const v = b.readUInt32LE(at)
        at += 4
        for (let i = 0; i < v >>> 20 && at + 4 <= dir.to; i++, at += 4) if (!where.has((v & 0xfffff) + i)) where.set((v & 0xfffff) + i, b.readUInt32LE(at))
      }
    }
    doc ??= b.readUInt32LE(h.from + 16)
    edit = b.readUInt32LE(h.from + 8)
  }
  const top = { from: 0, to: b.length }
  const main = (doc != null && where.has(doc) && head(where.get(doc))) || [...inside(top)].filter((h) => h.type === 1000).pop()
  if (main?.type !== 1000) throw damaged()

  // The outline: each slide's title and body text, in order.
  const slides = []
  for (const list of inside(main)) {
    if (list.type !== 4080 || list.instance !== 0) continue
    let kind = 4
    for (const h of inside(list)) {
      if (h.type === 1011) slides.push({ ref: b.readUInt32LE(h.from), texts: [] })
      else if (h.type === 3999) kind = b.readUInt32LE(h.from)
      else if ((h.type === 4000 || h.type === 4008) && slides.length) slides.at(-1).texts.push({ kind, text: say(h) })
    }
  }
  // Text boxes drawn on the slide itself keep their words there.
  let pictures = 0
  const boxes = (rec, out, level = 0) => {
    let kind = 4
    for (const h of inside(rec)) {
      if (h.type === 3999) kind = b.readUInt32LE(h.from)
      else if (h.type === 4000 || h.type === 4008) out.push({ kind, text: say(h) })
      else if (h.type === 0xf00a && h.instance === 75) pictures++
      else if ((h.box || h.type === 0xf00d) && level < 40) boxes(h, out, level + 1)
    }
  }
  for (const s of slides) { const h = where.has(s.ref) && head(where.get(s.ref)); if (h?.type === 1006) boxes(h, s.texts) }
  if (!slides.length) throw new Error($t('This file contains no slides.'))
  // (A paragraph ends with \r; \v is a line break inside one.)
  const tidy = (t) => t.replace(/\v/g, '\n').split(/\r/).map((x) => x.replace(/[\u0000-\u0008\u000e-\u001f]/g, '').trim()).filter(Boolean)  
  return {
    pictures,
    slides: slides.map(({ texts }) => {
      const at = texts.findIndex((t) => TITLE.has(t.kind) && tidy(t.text).length)
      return { title: at >= 0 ? tidy(texts[at].text).join(' ') : '', body: texts.filter((_, i) => i !== at).flatMap((t) => tidy(t.text)) }
    })
  }
}

// ---- .doc ---------------------------------------------------------------------------

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// A document's paragraphs and footnotes, as HTML. (Rows of a table come as
// lines with tabs between cells, and become a table again.)
export async function readDoc (bytes) {
  if (!open(bytes)) throw damaged()
  let doc
  try { doc = await new WordExtractor().extract(Buffer.from(bytes)) } catch (err) { throw /encrypt|password/i.test(err.message) ? locked() : damaged() }
  const lines = doc.getBody().replace(/\r\n?/g, '\n').split('\n')
  const out = []
  for (let i = 0; i < lines.length; i++) {
    const cells = lines[i].split('\t')
    let j = i
    while (j < lines.length && cells.length > 2 && lines[j].split('\t').length === cells.length) j++
    if (j - i > 1) {
      out.push(`<table>${lines.slice(i, j).map((l) => `<tr>${l.split('\t').slice(0, l.endsWith('\t') ? -1 : undefined).map((c) => `<td><p>${esc(c.trim())}</p></td>`).join('')}</tr>`).join('')}</table>`)
      i = j - 1
    } else out.push(`<p>${esc(lines[i].replace(/\t/g, ' ').trim())}</p>`)
  }
  const notes = doc.getFootnotes().trim()
  if (notes) out.push('<hr>', ...notes.split('\n').map((n) => `<p>${esc(n.trim())}</p>`))
  const html = out.join('').replace(/(<p><\/p>){3,}/g, '<p></p><p></p>')
  if (!html.replace(/<[^>]*>/g, '').trim()) throw new Error($t('This document contains no text.'))
  return html
}
