// What every data reader here gives back, and how it's made ready to show:
// a table is { name, note?, columns: [{ name, type?, label?, values }],
// total }, where values holds the rows that were read (the first ROWS of
// them at most). finish() turns one into rows of text to show and, for each
// column, what's in it: its kind, what's missing, its range and shape.

import { $t, locale } from '@commonplace/words'

export const ROWS = 100000 // read, and summed up
export const SHOWN = 1000 // sent to the window
export const COLUMNS = 500
const BINS = 24

// (Fewer rows of a very wide table: it's the cells that take the memory.)
export const rowsFor = (columns) => Math.min(ROWS, Math.max(SHOWN, Math.floor(5000000 / Math.max(1, columns))))

export const damaged = () => new Error($t('This file couldn’t be read. It may be damaged.'))

const missing = (v) => v == null || (typeof v === 'number' && Number.isNaN(v))
const isDate = (v) => v instanceof Date

function kindOf (values) {
  let kind = null
  for (const v of values) {
    if (missing(v)) continue
    const k = typeof v === 'number' || typeof v === 'bigint' ? 'number' : typeof v === 'boolean' ? 'boolean' : isDate(v) ? 'date' : typeof v === 'string' ? 'text' : 'other'
    if (kind && kind !== k) return 'other'
    kind = k
  }
  return kind || 'empty'
}

// (Midnight, in every row: a date, not a moment.)
const wholeDays = (values) => values.every((v) => !isDate(v) || Number.isNaN(+v) || +v % 86400000 === 0)

// A value, as text to show (bytes and objects say what they are).
export function cell (v, days = false) {
  if (missing(v)) return ''
  if (v instanceof Uint8Array) return `(${v.length} bytes)`
  if (isDate(v)) return Number.isNaN(+v) ? '' : days ? v.toISOString().slice(0, 10) : v.toISOString().replace('T', ' ').replace(/(\.000)?Z$/, '')
  if (typeof v === 'object') {
    try { return JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : ArrayBuffer.isView(x) ? Array.from(x) : x)).slice(0, 500) } catch { return String(v).slice(0, 500) }
  }
  return String(v).slice(0, 2000)
}

const short = (n) => (Number.isInteger(n) ? n : Number(n.toPrecision(5)))

function summary (values, kind, days) {
  const out = { missing: 0 }
  if (kind === 'number' || kind === 'date') {
    const nums = []
    for (const v of values) {
      const n = missing(v) ? NaN : Number(v)
      if (Number.isNaN(n)) out.missing++
      else if (Number.isFinite(n)) nums.push(n)
    }
    if (!nums.length) return out
    let min = Infinity
    let max = -Infinity
    let sum = 0
    for (const n of nums) { if (n < min) min = n; if (n > max) max = n; sum += n }
    const bins = new Array(max > min ? BINS : 1).fill(0)
    for (const n of nums) bins[Math.min(bins.length - 1, Math.floor((n - min) / (max - min || 1) * bins.length))]++
    out.bins = bins
    if (kind === 'date') { out.min = cell(new Date(min), days); out.max = cell(new Date(max), days) } else {
      nums.sort((a, b) => a - b)
      const mid = nums.length >> 1
      out.min = short(min)
      out.max = short(max)
      out.mean = short(sum / nums.length)
      out.median = short(nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2)
    }
    return out
  }
  const counts = new Map()
  for (const v of values) {
    if (missing(v) || v === '') { out.missing++; continue }
    const k = cell(v).slice(0, 200)
    counts.set(k, (counts.get(k) || 0) + 1)
  }
  out.distinct = counts.size
  out.top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3).filter(([, n]) => n > 1 || counts.size <= 3)
  return out
}

export function finish (t) {
  const columns = t.columns.slice(0, COLUMNS).map((c) => {
    const values = Array.isArray(c.values) ? c.values : Array.from(c.values)
    const kind = kindOf(values)
    const days = kind === 'date' && wholeDays(values)
    return { name: String(c.name), type: c.type || null, label: c.label || null, kind, days, values, summary: summary(values, kind, days) }
  })
  const read = Math.max(0, ...columns.map((c) => c.values.length))
  const rows = []
  for (let i = 0; i < Math.min(read, SHOWN); i++) rows.push(columns.map((c) => cell(c.values[i], c.days)))
  const more = t.columns.length - columns.length
  return {
    name: t.name,
    note: [t.note, more > 0 ? $t('Showing the first {n} of {total} columns.', { n: COLUMNS, total: t.columns.length.toLocaleString(locale()) }) : null].filter(Boolean).join(' ') || null,
    columns: columns.map(({ values, days, ...c }) => c),
    rows,
    total: Number(t.total ?? read),
    read
  }
}

// Rows of objects or arrays, as columns.
export function fromRows (name, rows, names, extra = {}) {
  const keys = names || [...rows.slice(0, 1000).reduce((s, r) => { for (const k of Object.keys(r || {})) s.add(k); return s }, new Set())]
  return { name, columns: keys.map((k) => ({ name: k, values: rows.map((r) => r?.[k]) })), total: rows.length, ...extra }
}

// A grid of numbers (or text), by its shape: one column for a list, a
// table for a matrix, and for anything deeper its first slice.
// at(i): the value at place i, counted the way C does (last axis fastest).
export function fromArray (name, shape, type, at) {
  const size = shape.reduce((a, b) => a * b, 1)
  const says = shape.length ? shape.join(' × ') : $t('One value')
  if (!size) return { name, note: $t('Empty ({says}).', { says }), columns: [], total: 0 }
  if (shape.length < 2) {
    const n = Math.min(size, ROWS)
    return { name, columns: [{ name: 'value', type, values: Array.from({ length: n }, (_, i) => at(i)) }], total: size }
  }
  const [rows, cols] = shape.slice(-2)
  const n = Math.min(rows, Math.floor(2000000 / Math.min(cols, COLUMNS)), ROWS)
  const columns = Array.from({ length: Math.min(cols, COLUMNS) }, (_, c) => ({ name: String(c), type, values: Array.from({ length: n }, (_, r) => at(r * cols + c)) }))
  const deep = shape.length > 2 ? $t('{size}. Showing the first {rows} × {cols} slice.', { size: says, rows, cols }) : null
  const wide = cols > COLUMNS ? $t('Showing the first {n} of {total} columns.', { n: COLUMNS, total: cols.toLocaleString(locale()) }) : null
  return { name, note: [deep, wide].filter(Boolean).join(' ') || null, columns, total: rows }
}

// Reads along some bytes, never past their end.
export class Cursor {
  constructor (bytes, at = 0, little = true) {
    this.b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    this.p = at
    this.little = little
  }

  get left () { return this.b.length - this.p }
  take (n) { if (!(n >= 0) || n > this.left) throw damaged(); const s = this.b.subarray(this.p, this.p + n); this.p += n; return s }
  skip (n) { this.take(n); return this }
  u8 () { return this.take(1)[0] }
  i8 () { return this.take(1).readInt8(0) }
  u16 () { const s = this.take(2); return this.little ? s.readUInt16LE(0) : s.readUInt16BE(0) }
  i16 () { const s = this.take(2); return this.little ? s.readInt16LE(0) : s.readInt16BE(0) }
  u32 () { const s = this.take(4); return this.little ? s.readUInt32LE(0) : s.readUInt32BE(0) }
  i32 () { const s = this.take(4); return this.little ? s.readInt32LE(0) : s.readInt32BE(0) }
  u64 () { const s = this.take(8); return Number(this.little ? s.readBigUInt64LE(0) : s.readBigUInt64BE(0)) }
  f32 () { const s = this.take(4); return this.little ? s.readFloatLE(0) : s.readFloatBE(0) }
  f64 () { const s = this.take(8); return this.little ? s.readDoubleLE(0) : s.readDoubleBE(0) }
}

// Text of a fixed width, up to its first zero, without the padding.
export function padded (bytes, decode = (b) => b.toString('utf8')) {
  const end = bytes.indexOf(0)
  return decode(end < 0 ? bytes : bytes.subarray(0, end)).trimEnd()
}

export function decoder (label) {
  try { const d = new TextDecoder(label); return (b) => d.decode(b) } catch { return (b) => Buffer.from(b).toString('latin1') }
}

// (32-bit numbers, without the digits 64 bits would invent.)
export const single = (v) => (Number.isFinite(v) ? Number(v.toPrecision(7)) : v)
