// SPSS's datasets (.sav, and .zsav, compressed): values with their labels,
// long names, long text and dates. (The layout as PSPP's developers have
// written it down.)

import { $t } from '@commonplace/words'
import zlib from 'node:zlib'
import { Cursor, damaged, decoder, rowsFor } from './table.js'

const EPOCH = Date.UTC(1582, 9, 14)
const DATES = new Set([20, 22, 23, 24, 28, 29, 30, 38, 39, 41])
const TIMES = new Set([21, 25, 40])

export function readSpss (bytes) {
  const c = new Cursor(bytes)
  const magic = c.take(4).toString('latin1')
  if (magic !== '$FL2' && magic !== '$FL3') throw new Error($t('This isn’t an SPSS file.'))
  c.p = 64
  const layout = c.i32()
  if (layout !== 2 && layout !== 3) { c.little = false; c.p = 64; if (![2, 3].includes(c.i32())) throw damaged() }
  c.skip(4)
  const packed = c.i32()
  c.skip(4)
  const said = c.i32()
  const bias = c.f64()
  c.p = 176

  const vars = [] // every 8-byte piece of a row
  const sets = [] // { labels: [[raw, label]], at: [piece] }
  let names = null
  let widths = null
  let encoding = 'windows-1252'
  let pending = null
  for (;;) {
    const kind = c.i32()
    if (kind === 999) { c.skip(4); break }
    if (kind === 2) {
      const width = c.i32()
      const labelled = c.i32()
      const missing = c.i32()
      const print = c.i32()
      c.skip(4)
      const v = { width, format: (print >> 16) & 255, raw: c.take(8), label: null }
      if (labelled) { const n = c.i32(); v.label = c.take(n); c.skip((4 - n % 4) % 4) }
      c.skip(Math.abs(missing) * 8)
      vars.push(v)
    } else if (kind === 3) {
      pending = Array.from({ length: c.i32() }, () => { const raw = c.take(8); const n = c.u8(); const label = c.take(n); c.skip((8 - (n + 1) % 8) % 8); return [raw, label] })
    } else if (kind === 4) {
      sets.push({ labels: pending || [], at: Array.from({ length: c.i32() }, () => c.i32() - 1) })
    } else if (kind === 6) c.skip(c.i32() * 80)
    else if (kind === 7) {
      const sub = c.i32()
      const size = c.i32()
      const data = c.take(size * c.i32())
      if (sub === 13) names = data
      if (sub === 14) widths = data
      if (sub === 20) encoding = data.toString('latin1').trim()
    } else throw damaged()
  }
  const text = decoder(encoding)
  const pairs = (b, sep) => (b ? text(b).split(sep).filter(Boolean).map((s) => { const i = s.indexOf('='); return [s.slice(0, i).toUpperCase(), s.slice(i + 1).replace(/\0+$/, '')] }) : [])
  const long = new Map(pairs(names, '\t'))
  const wide = new Map(pairs(widths, '\t').map(([k, v]) => [k, Number(v)]))

  // The columns: a text one covers as many pieces as it needs, and one
  // over 255 letters is kept as several, 255 at a time.
  const cols = []
  for (let i = 0; i < vars.length; i++) {
    const v = vars[i]
    if (v.width < 0) continue
    const short = text(v.raw).trim()
    const col = { name: long.get(short.toUpperCase()) || short, label: v.label && text(v.label), format: v.format, at: i, width: v.width, parts: [[i, v.width]] }
    const full = wide.get(short.toUpperCase())
    if (full > 255) {
      let j = i
      for (let k = 1; k < Math.ceil(full / 252); k++) {
        j++
        while (vars[j]?.width < 0) j++
        if (!vars[j]) throw damaged()
        col.parts.push([j, vars[j].width])
      }
      i = j
    }
    cols.push(col)
  }
  for (const s of sets) {
    for (const at of s.at) {
      const col = cols.find((x) => x.at === at)
      if (col) col.named = new Map(s.labels.map(([raw, label]) => [col.width ? text(raw).trimEnd() : (c.little ? raw.readDoubleLE(0) : raw.readDoubleBE(0)), text(label)]))
    }
  }

  // The rows, 8 bytes at a time.
  const width = vars.length
  if (!width) return [{ name: $t('Rows'), columns: [], total: 0 }]
  const data = packed === 2 ? inflate(c) : c.take(c.left)
  const size = width * 8
  const most = rowsFor(cols.length)
  const rows = []
  const next = packed ? unpacker(data, bias, c.little) : null
  if (!packed) for (let p = 0; p + size <= data.length && rows.length < most; p += size) rows.push(data.subarray(p, p + size))
  else {
    for (;;) {
      if (rows.length >= most) break
      const row = Buffer.alloc(size)
      let i = 0
      for (; i < width; i++) if (!next(row, i * 8)) break
      if (i < width) break
      rows.push(row)
    }
  }
  const number = (row, at) => { const v = c.little ? row.readDoubleLE(at) : row.readDoubleBE(at); return v === -Number.MAX_VALUE ? null : v }
  const columns = cols.map((col) => {
    const date = !col.width && DATES.has(col.format)
    const time = !col.width && TIMES.has(col.format)
    let values = rows.map((row) => {
      if (col.width) {
        const s = text(col.parts.length > 1 ? Buffer.concat(col.parts.map(([at, w]) => row.subarray(at * 8, at * 8 + w))) : row.subarray(col.at * 8, col.at * 8 + col.width)).trimEnd()
        return col.named?.get(s) ?? s
      }
      const v = number(row, col.at * 8)
      if (v == null) return null
      return col.named?.get(v) ?? (date ? new Date(EPOCH + v * 1000) : time ? clock(v) : v)
    })
    if (col.named && values.some((v) => typeof v === 'string')) values = values.map((v) => (typeof v === 'number' ? String(v) : v))
    return { name: col.name, label: col.label, type: col.named ? 'category' : col.width ? 'string' : date ? 'date' : time ? 'time' : 'number', values }
  })
  return [{ name: $t('Rows'), columns, total: said >= 0 ? said : rows.length }]
}

const clock = (s) => `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`

// Eight one-byte codes, then whatever they call for.
function unpacker (b, bias, little) {
  let p = 0
  let codes = p
  let left = 0
  return (row, at) => {
    for (;;) {
      if (!left) { if (p + 8 > b.length) return false; codes = p; p += 8; left = 8 }
      const code = b[codes + 8 - left--]
      if (code === 0) continue
      if (code === 252) return false
      if (code === 253) { if (p + 8 > b.length) return false; b.copy(row, at, p, p + 8); p += 8 } else if (code === 254) row.fill(32, at, at + 8)
      else { const v = code === 255 ? -Number.MAX_VALUE : code - bias; if (little) row.writeDoubleLE(v, at); else row.writeDoubleBE(v, at) }
      return true
    }
  }
}

function inflate (c) {
  c.u64()
  c.p = c.u64()
  c.skip(16)
  c.skip(4)
  const out = []
  for (let n = c.i32(); n > 0; n--) {
    c.skip(8)
    const from = c.u64()
    const full = c.i32()
    const size = c.i32()
    out.push(zlib.inflateSync(new Cursor(c.b, from).take(size), { maxOutputLength: Math.max(1, full) }))
  }
  return Buffer.concat(out)
}
