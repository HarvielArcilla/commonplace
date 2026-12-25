// SAS's datasets: .sas7bdat, whose layout people have worked out from its
// files, and the transport files (.xpt) regulators ask for, versions 5
// and 8, which SAS has published.

import { $t } from '@commonplace/words'
import { Cursor, damaged, decoder, rowsFor, single } from './table.js'

const EPOCH = Date.UTC(1960, 0, 1)
const ENCODINGS = { 0: 'windows-1252', 20: 'utf-8', 28: 'windows-1252', 29: 'windows-1252', 30: 'iso-8859-2', 31: 'iso-8859-3', 32: 'iso-8859-4', 33: 'iso-8859-5', 34: 'iso-8859-6', 35: 'iso-8859-7', 36: 'iso-8859-8', 37: 'windows-1254', 38: 'iso-8859-10', 39: 'windows-874', 40: 'iso-8859-15', 60: 'windows-1250', 61: 'windows-1251', 62: 'windows-1252', 63: 'windows-1253', 64: 'windows-1254', 65: 'windows-1255', 66: 'windows-1256', 67: 'windows-1257', 68: 'windows-1258', 118: 'big5', 119: 'big5', 123: 'big5', 125: 'gb18030', 126: 'euc-jp', 134: 'euc-jp', 138: 'shift_jis', 140: 'euc-kr', 205: 'gb18030' }

// A number, as the date or time its format makes of it.
function dates (format) {
  const f = String(format || '').toUpperCase().replace(/[\d.]+$/, '')
  if (/^(E8601DT|B8601DT|DATETIME|DATEAMPM|DTDATE|IS8601DT|MDYAMPM|NLDATM)/.test(f)) return { type: 'date', read: (v) => new Date(EPOCH + v * 1000) }
  if (/^(TIME|HHMM|HOUR|MMSS|TOD|E8601TM|B8601TM)/.test(f)) return { type: 'time', read: (v) => `${v < 0 ? '-' : ''}${Math.floor(Math.abs(v) / 3600)}:${String(Math.floor(Math.abs(v) / 60) % 60).padStart(2, '0')}:${String(Math.floor(Math.abs(v) % 60)).padStart(2, '0')}` }
  if (/^(DATE|DAY|DDMMYY|DOWNAME|JULDAY|JULIAN|MMDDYY|MMYY|MONNAME|MONTH|MONYY|QTR|NENGO|WEEK|WORDDAT|YEAR|YYMM|YYQ|E8601DA|B8601DA|EURDF|MINGUO|NLDATE|IS8601DA)/.test(f)) return { type: 'date', read: (v) => new Date(EPOCH + v * 86400000) }
  return null
}
// (A year SAS can hold and a date can't stays a number.)
const dated = (d, v) => { const x = d.read(v); return x instanceof Date && Number.isNaN(+x) ? null : x }

// ---- .sas7bdat --------------------------------------------------------------------

const MAGIC = Buffer.from('000000000000000000000000c2ea8160b31411cfbd92080009c7318c181f1011', 'hex')

export function readSas (bytes) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (b.length < 288 || !b.subarray(0, 32).equals(MAGIC)) throw new Error($t('This isn’t a SAS dataset.'))
  const big = b[32] === 0x33 // 64-bit
  const pad = b[35] === 0x33 ? 4 : 0
  const L = b[37] === 1
  const text = decoder(ENCODINGS[b[70]] || 'windows-1252')
  const head = new Cursor(b, 196 + pad, L)
  const headSize = head.u32()
  const pageSize = head.u32()
  if (!pageSize || headSize < 288) throw damaged()
  const W = big ? 8 : 4
  const uint = (p, n) => { const c = new Cursor(b, p, L); return n === 8 ? c.u64() : n === 4 ? c.u32() : n === 2 ? c.u16() : c.u8() }

  const texts = []
  const names = []
  const attrs = []
  const looks = []
  let rowSize = 0
  let total = 0
  let mixed = 0
  let squeezed = null
  const rows = []
  const add = (at, len) => {
    if (rows.length >= Math.min(total, rowsFor(attrs.length)) || !rowSize) return
    if (len >= rowSize) rows.push(b.subarray(at, at + rowSize))
    else if (squeezed) rows.push((squeezed === 'SASYZCRL' ? unpackRle : unpackRdc)(b.subarray(at, at + len), rowSize))
  }
  const piece = (p) => { const s = texts[Math.min(uint(p, 2), texts.length - 1)]; const o = uint(p + 2, 2); return s ? text(s.subarray(o, o + uint(p + 4, 2))).replace(/\0+$/, '').trim() : '' }

  for (let page = headSize; page + pageSize <= b.length; page += pageSize) {
    if (total && rows.length >= Math.min(total, rowsFor(attrs.length))) break
    const info = page + (big ? 32 : 16)
    const type = uint(info, 2) & 0xff00
    const blocks = uint(info + 2, 2)
    const count = uint(info + 4, 2)
    if (type !== 0 && type !== 0x0100 && type !== 0x0200 && type !== 0x0400 && type !== 0x4000) continue
    const pointer = big ? 24 : 12
    if (type !== 0x0100) {
      for (let i = 0; i < count; i++) {
        const p = info + 8 + i * pointer
        const at = page + uint(p, W)
        const len = uint(p + W, W)
        const packing = b[p + 2 * W]
        const kind = b[p + 2 * W + 1]
        if (!len || packing === 1) continue
        if (at + len > page + pageSize) throw damaged()
        const sig = signature(b, at, big, L)
        const q = at + W
        if (sig === 'f7f7f7f7') { rowSize = uint(at + 5 * W, W); total = uint(at + 6 * W, W); mixed = uint(at + 15 * W, W) }
        else if (sig === 'fffffffd') {
          const s = b.subarray(q, q + uint(q, 2))
          if (!texts.length) squeezed = ['SASYZCRL', 'SASYZCR2'].find((k) => s.includes(k)) || null
          texts.push(s)
        } else if (sig === 'ffffffff') for (let k = 0; k < Math.floor((len - 2 * W - 12) / 8); k++) names.push(piece(q + 8 * (k + 1)))
        else if (sig === 'fffffffc') for (let k = 0; k < Math.floor((len - 2 * W - 12) / (W + 8)); k++) { const r = q + 8 + k * (W + 8); attrs.push({ at: uint(r, W), size: uint(r + W, 4), number: b[r + W + 6] === 1 }) }
        else if (sig === 'fffffbfe') looks.push({ format: piece(at + 3 * W + 22), label: piece(at + 3 * W + 28) })
        else if (!/^(f6f6f6f6|fffffc00|fffffffe)$/.test(sig) && squeezed && kind === 1 && (packing === 4 || packing === 0)) add(at, len)
      }
    }
    if (type === 0x0100 || type === 0x0200) {
      // Rows, one after another: from the top, or after what a mixed page
      // says about itself (starting on a multiple of 8).
      let at = info + 8
      if (type === 0x0200) { at += count * pointer; at += (at - page) % 8 }
      const n = type === 0x0200 ? Math.min(total, mixed) : blocks
      for (let i = 0; i < n && at + rowSize <= page + pageSize; i++, at += rowSize) add(at, rowSize)
    }
  }
  if (!attrs.length || !rowSize) throw damaged()
  const columns = attrs.map((a, i) => {
    const d = a.number && dates(looks[i]?.format)
    const values = rows.map((r) => {
      if (a.at + a.size > r.length) throw damaged()
      if (!a.number) return text(r.subarray(a.at, a.at + a.size)).replace(/[\0 ]+$/, '')
      // (A number can be kept in fewer than 8 bytes: its first ones.)
      const x = Buffer.alloc(8)
      r.copy(x, L ? 8 - a.size : 0, a.at, a.at + a.size)
      const v = L ? x.readDoubleLE(0) : x.readDoubleBE(0)
      return Number.isNaN(v) ? null : d ? dated(d, v) ?? v : a.size <= 4 ? single(v) : v
    })
    return { name: names[i] || $t('Column {i}', { i: i + 1 }), label: looks[i]?.label || null, type: a.number ? d?.type || 'number' : 'string', values }
  })
  return [{ name: $t('Rows'), columns, total }]
}

// What a part of a page is, by its first bytes, whichever way round they are.
function signature (b, at, big, L) {
  const s = Buffer.from(b.subarray(at, at + (big ? 8 : 4)))
  if (L) s.reverse()
  const hex = s.toString('hex')
  if (!big) return hex
  // (64-bit files write the same mark wider: zeros or ones around it.)
  for (const m of ['f7f7f7f7', 'f6f6f6f6']) if (hex.includes(m)) return m
  return hex.startsWith('ffffffff') ? hex.slice(8) : hex
}

class Out {
  constructor (size) { this.b = Buffer.alloc(size); this.n = 0 }
  copy (s) { if (this.n + s.length > this.b.length) throw damaged(); s.copy(this.b, this.n); this.n += s.length }
  fill (v, n) { if (this.n + n > this.b.length) throw damaged(); this.b.fill(v, this.n, this.n + n); this.n += n }
  back (off, n) { if (off > this.n || this.n + n > this.b.length) throw damaged(); for (let i = 0; i < n; i++, this.n++) this.b[this.n] = this.b[this.n - off] }
}

// Runs of a letter, or letters as they are.
function unpackRle (src, size) {
  const c = new Cursor(src)
  const out = new Out(size)
  while (c.left) {
    const k = c.u8()
    const low = k & 15
    switch (k >> 4) {
      case 0: out.copy(c.take(c.u8() + 64 + low * 256)); break
      case 4: { const n = c.u8() + 18 + low * 256; out.fill(c.u8(), n); break }
      case 6: out.fill(32, c.u8() + 17 + low * 256); break
      case 7: out.fill(0, c.u8() + 17 + low * 256); break
      case 8: case 9: case 10: case 11: out.copy(c.take(low + 1 + ((k >> 4) - 8) * 16)); break
      case 12: out.fill(c.u8(), low + 3); break
      case 13: out.fill(64, low + 2); break
      case 14: out.fill(32, low + 2); break
      case 15: out.fill(0, low + 2); break
      default: throw damaged()
    }
  }
  return out.b
}

// Ross Data Compression: the same, and repeats of what came before.
function unpackRdc (src, size) {
  const c = new Cursor(src)
  const out = new Out(size)
  let bits = 0
  let mask = 0
  while (c.left) {
    mask >>= 1
    if (!mask) { bits = c.take(2).readUInt16BE(0); mask = 0x8000; if (!c.left) break }
    if (!(bits & mask)) { out.fill(c.u8(), 1); continue }
    const k = c.u8()
    const cmd = k >> 4
    const low = k & 15
    if (cmd === 0) out.fill(c.u8(), low + 3)
    else if (cmd === 1) { const n = low + (c.u8() << 4) + 19; out.fill(c.u8(), n) }
    else { const off = low + 3 + (c.u8() << 4); out.back(off, cmd === 2 ? c.u8() + 16 : cmd) }
  }
  return out.b
}

// ---- .xpt ------------------------------------------------------------------------

export function readXpt (bytes) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const line = (p) => b.toString('latin1', p, p + 80)
  if (!/^HEADER RECORD\*{7}(LIBRARY|LIBV8 )/.test(line(0))) throw new Error($t('This isn’t a SAS transport file.'))
  const text = decoder('windows-1252')
  const str = (p, n) => text(b.subarray(p, p + n)).replace(/\0/g, '').trim()
  const tables = []
  const starts = []
  for (let p = 80; p + 80 <= b.length; p += 80) if (/^HEADER RECORD\*{7}(MEMBER |MEMBV8 )/.test(line(p))) starts.push(p)
  starts.forEach((start, s) => {
    const end = starts[s + 1] ?? b.length
    const v8 = line(start).includes('MEMBV8')
    const size = Number(line(start).slice(74, 78)) || 140
    let p = start + 160 // (and the "descriptor" header)
    const name = str(p + 8, v8 ? 32 : 8)
    p += 160
    const n = Number(line(p).slice(48, 58))
    p += 80
    if (!n || p + n * size > end) throw damaged()
    const vars = Array.from({ length: n }, (_, i) => {
      const at = p + i * size
      const short = str(at + 8, 8)
      return { number: b.readInt16BE(at) === 1, size: b.readInt16BE(at + 4), name: (v8 && str(at + 88, 32)) || short, label: str(at + 16, 40), format: str(at + 56, 8), at: b.readInt32BE(at + 84) }
    })
    p = p + Math.ceil(n * size / 80) * 80
    // (Labels over 40 letters come between, in version 8.)
    while (p + 80 <= end && !/^HEADER RECORD\*{7}(OBS |OBSV8 )/.test(line(p))) p += 80
    const says = v8 ? Number(line(p).slice(48, 63)) || null : null
    p += 80
    const width = vars.reduce((m, v) => Math.max(m, v.at + v.size), 0)
    if (!width) throw damaged()
    // (Filled out to 80 with spaces: rows of nothing but those aren't rows.)
    let total = Math.floor((end - p) / width)
    if (says) total = Math.min(total, says)
    else while (total > 0 && width < 80 && b.subarray(p + (total - 1) * width, p + total * width).every((x) => x === 32)) total--
    const read = Math.min(total, rowsFor(n))
    const columns = vars.map((v) => {
      const d = v.number && dates(v.format)
      return { name: v.name, label: v.label || null, type: v.number ? d?.type || 'number' : 'string', values: Array.from({ length: read }, (_, i) => { const at = p + i * width + v.at; if (!v.number) return str(at, v.size); const x = ibm(b, at, v.size); return x == null || !d ? x : dated(d, x) ?? x }) }
    })
    tables.push({ name: name || $t('Rows'), columns, total })
  })
  return tables
}

// A number the way IBM's mainframes kept them: base 16, not 2.
function ibm (b, at, size) {
  const first = b[at]
  let f = 0
  for (let i = size - 1; i > 0; i--) f = (f + b[at + i]) / 256
  if (!f) return first === 0 ? 0 : first === 0x80 ? 0 : null // (missing: ., ._ or .A to .Z)
  return (first & 128 ? -1 : 1) * Number((f * 16 ** ((first & 127) - 64)).toPrecision(15))
}
