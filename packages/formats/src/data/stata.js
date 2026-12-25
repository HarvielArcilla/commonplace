// Stata's datasets (.dta), from Stata 8 (2003) on: values, labels for
// values and columns, and dates. (The layout is Stata's own, published in
// its manual: "help dta".)

import { $t } from '@commonplace/words'
import { Cursor, damaged, decoder, padded, rowsFor, single } from './table.js'

const DAY = 86400000
const EPOCH = Date.UTC(1960, 0, 1)

// A number in one of Stata's date formats, as a date.
function dates (format) {
  const f = /^%-?t?([a-zA-Z])/.exec(format || '')?.[1]
  const t = /^%-?t/.test(format || '')
  if (/^%-?d/.test(format || '') || (t && f === 'd')) return (v) => new Date(EPOCH + v * DAY)
  if (!t) return null
  if (f === 'c' || f === 'C') return (v) => new Date(EPOCH + v)
  if (f === 'w') return (v) => { const y = 1960 + Math.floor(v / 52); return new Date(Date.UTC(y, 0, 1) + (v - (y - 1960) * 52) * 7 * DAY) }
  const months = { m: 1, q: 3, h: 6 }[f]
  return months ? (v) => new Date(Date.UTC(1960, v * months, 1)) : null
}

const NUMBERS = {
  byte: { size: 1, read: (b, p) => { const v = b.readInt8(p); return v > 100 ? null : v } },
  int: { size: 2, read: (b, p, L) => { const v = L ? b.readInt16LE(p) : b.readInt16BE(p); return v > 32740 ? null : v } },
  long: { size: 4, read: (b, p, L) => { const v = L ? b.readInt32LE(p) : b.readInt32BE(p); return v > 2147483620 ? null : v } },
  float: { size: 4, read: (b, p, L) => { const v = L ? b.readFloatLE(p) : b.readFloatBE(p); return v >= 2 ** 127 ? null : single(v) } },
  double: { size: 8, read: (b, p, L) => { const v = L ? b.readDoubleLE(p) : b.readDoubleBE(p); return v >= 2 ** 1023 ? null : v } }
}

export function readStata (bytes) {
  const f = bytes.subarray(0, 11).toString('latin1') === '<stata_dta>' ? tagged(bytes) : older(bytes)
  const { c, vars, total, L, text, labels, strls } = f
  let at = f.data
  for (const v of vars) { v.at = at - f.data; at += v.size }
  const width = at - f.data
  const n = Math.min(total, rowsFor(vars.length))
  if (!(width >= 0) || f.data + width * n > c.b.length) throw damaged()
  const columns = vars.map((v) => {
    const named = labels.get(v.labels)
    const date = v.read && dates(v.format)
    const values = new Array(n)
    for (let i = 0; i < n; i++) {
      const p = f.data + i * width + v.at
      if (v.long) { values[i] = strls(p) ?? ''; continue }
      if (!v.read) { values[i] = padded(c.b.subarray(p, p + v.size), text); continue }
      const x = v.read(c.b, p, L)
      values[i] = x == null ? null : named?.has(x) ? named.get(x) : date ? date(x) : x
    }
    // (Labels on only some of its numbers: words, all of them.)
    if (named && values.some((x) => typeof x === 'string')) for (let i = 0; i < n; i++) if (typeof values[i] === 'number') values[i] = String(values[i])
    return { name: v.name, label: v.label, type: named ? 'category' : date ? 'date' : v.type, values }
  })
  return [{ name: f.title || $t('Rows'), columns, total }]
}

// Value labels: a name for each number, in a table of their own.
function valueLabels (c, text, size) {
  const n = c.i32()
  const len = c.i32()
  if (n < 0 || n * 8 > size) throw damaged()
  const offs = Array.from({ length: n }, () => c.i32())
  const vals = Array.from({ length: n }, () => c.i32())
  const words = c.take(len)
  return new Map(vals.map((v, i) => [v, padded(words.subarray(offs[i]), text)]))
}

// Stata 13 on: each part between tags, with a map of where they are.
function tagged (bytes) {
  const c = new Cursor(bytes)
  const tag = (t) => { if (c.take(t.length).toString('latin1') !== t) throw damaged() }
  tag('<stata_dta><header><release>')
  const release = Number(c.take(3).toString('latin1'))
  if (![117, 118, 119, 120, 121].includes(release)) throw new Error($t('This file is from a newer version of Stata that isn’t supported yet.'))
  tag('</release><byteorder>')
  const L = c.little = c.take(3).toString('latin1') === 'LSF'
  tag('</byteorder><K>')
  const k = release === 119 || release === 121 ? c.u32() : c.u16()
  tag('</K><N>')
  const total = release === 117 ? c.u32() : c.u64()
  tag('</N><label>')
  const text = decoder(release === 117 ? 'windows-1252' : 'utf-8')
  const title = text(c.take(release === 117 ? c.u8() : c.u16())).trim()
  tag('</label><timestamp>')
  c.skip(c.u8())
  tag('</timestamp></header><map>')
  const map = Array.from({ length: 14 }, () => c.u64())
  // (Some Stata 13 files leave out where the column labels are: right after the names.)
  if (!map[7]) map[7] = map[6] + '<value_label_names></value_label_names>'.length + 33 * k
  const go = (i, t) => { c.p = map[i]; tag(t) }
  const wide = release > 117
  const list = (i, t, size) => { go(i, t); return Array.from({ length: k }, () => padded(c.take(size), text)) }
  go(2, '<variable_types>')
  const types = Array.from({ length: k }, () => c.u16())
  const names = list(3, '<varnames>', wide ? 129 : 33)
  const formats = list(5, '<formats>', wide ? 57 : 49)
  const sets = list(6, '<value_label_names>', wide ? 129 : 33)
  const about = list(7, '<variable_labels>', wide ? 321 : 81)
  const TYPES = { 65526: 'double', 65527: 'float', 65528: 'long', 65529: 'int', 65530: 'byte' }
  const vars = types.map((t, i) => {
    const v = { name: names[i], format: formats[i], labels: sets[i], label: about[i] || null }
    if (t === 32768) return { ...v, type: 'string', size: 8, long: true }
    if (t <= 2045) return { ...v, type: 'string', size: t }
    if (!TYPES[t]) throw damaged()
    return { ...v, type: TYPES[t], ...NUMBERS[TYPES[t]] }
  })
  // Long text, kept apart; the row says which (v, o).
  const long = new Map()
  go(10, '<strls>')
  while (c.b.toString('latin1', c.p, c.p + 3) === 'GSO') {
    c.skip(3)
    const v = c.u32()
    const o = release === 117 ? c.u32() : c.u64()
    const kind = c.u8()
    const s = c.take(c.u32())
    long.set(`${v},${o}`, kind === 130 ? padded(s, text) : s)
  }
  const strls = (p) => {
    const r = new Cursor(c.b, p, L)
    if (release === 117) return long.get(`${r.u32()},${r.u32()}`)
    const vb = release === 119 || release === 121 ? 3 : 2
    const s = r.take(8)
    const v = L ? s.readUIntLE(0, vb) : s.readUIntBE(0, vb)
    const o = L ? s.readUIntLE(vb, 8 - vb > 6 ? 6 : 8 - vb) : s.readUIntBE(vb, 8 - vb > 6 ? 6 : 8 - vb)
    return long.get(`${v},${o}`)
  }
  const labels = new Map()
  go(11, '<value_labels>')
  while (c.b.toString('latin1', c.p, c.p + 5) === '<lbl>') {
    c.skip(5)
    const size = c.i32()
    const name = padded(c.take(wide ? 129 : 33), text)
    c.skip(3)
    labels.set(name, valueLabels(c, text, size))
    tag('</lbl>')
  }
  return { c, vars, total, L, text, title, labels, strls, data: map[9] + '<data>'.length }
}

// Stata 8 to 12: one part after another.
function older (bytes) {
  const c = new Cursor(bytes)
  const release = c.u8()
  if (release < 111 || release > 115) {
    if (release > 101 && release < 111) throw new Error($t('Files from Stata 7 or earlier aren’t supported. Open this file in Stata and save it again.'))
    throw new Error($t('This isn’t a Stata file.'))
  }
  const L = c.little = c.u8() === 2
  c.skip(2)
  const k = c.u16()
  const total = c.u32()
  const text = decoder('windows-1252')
  const title = padded(c.take(81), text)
  c.skip(18)
  const types = [...c.take(k)]
  const names = Array.from({ length: k }, () => padded(c.take(33), text))
  c.skip(2 * (k + 1))
  const formats = Array.from({ length: k }, () => padded(c.take(release >= 114 ? 49 : 12), text))
  const sets = Array.from({ length: k }, () => padded(c.take(33), text))
  const about = Array.from({ length: k }, () => padded(c.take(81), text))
  for (;;) { const kind = c.u8(); const n = c.i32(); if (!kind && !n) break; c.skip(n) }
  const TYPES = { 251: 'byte', 252: 'int', 253: 'long', 254: 'float', 255: 'double' }
  const vars = types.map((t, i) => {
    const v = { name: names[i], format: formats[i], labels: sets[i], label: about[i] || null }
    return t <= 244 ? { ...v, type: 'string', size: t } : { ...v, type: TYPES[t], ...(NUMBERS[TYPES[t]] || (() => { throw damaged() })()) }
  })
  const data = c.p
  c.skip(vars.reduce((s, v) => s + v.size, 0) * total)
  const labels = new Map()
  while (c.left > 40) {
    const size = c.i32()
    const name = padded(c.take(33), text)
    c.skip(3)
    labels.set(name, valueLabels(c, text, size))
  }
  return { c, vars, total, L, text, title, labels, data, strls: () => null }
}
