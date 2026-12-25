// What R saves: one value (.rds) or several by name (.RData, .rda). Data
// frames, vectors, factors, matrices and lists of them are read; functions
// and environments are passed over, and nothing is ever run. (The layout
// is in the "R Internals" manual, under serialization.)

import { $t } from '@commonplace/words'
import zlib from 'node:zlib'
import seekBzip from 'seek-bzip'
import xz from 'xz-decompress'
import { Cursor, ROWS, damaged, fromArray } from './table.js'
import { complex } from './numpy.js'

const MOST = 1024 ** 3
const NA_INT = -2147483648
const FUNCTION = { nothing: $t('a function') }
const OTHER = { nothing: $t('something only R can use') }

async function unpack (bytes) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (b[0] === 0x1f && b[1] === 0x8b) return zlib.gunzipSync(b, { maxOutputLength: MOST })
  if (b.toString('latin1', 0, 3) === 'BZh') return Buffer.from(seekBzip.decode(b))
  if (b[0] === 0xfd && b.toString('latin1', 1, 5) === '7zXZ') {
    const parts = []
    let n = 0
    for await (const part of new xz.XzReadableStream(new Blob([b]).stream())) { n += part.length; if (n > MOST) throw damaged(); parts.push(part) }
    return Buffer.concat(parts)
  }
  return b
}

function parse (c) {
  const format = c.take(2).toString('latin1')
  if (format !== 'X\n') throw new Error($t('This R file uses a text or uncommon format. Save it again with saveRDS() or save() to view it here.'))
  c.little = false
  const version = c.i32()
  c.skip(8)
  if (version === 3) c.skip(c.i32())
  else if (version !== 2) throw damaged()
  const refs = []
  let deep = 0

  const length = () => { const n = c.i32(); return n === -1 ? c.u32() * 2 ** 32 + c.u32() : n }
  const many = (size) => { const n = length(); if (n < 0 || n * size > c.left) throw damaged(); return n }
  const listOf = (size, read) => Array.from({ length: many(size) }, read)
  const attributes = (v, has) => {
    if (!has) return v
    const a = item()
    if (v && typeof v === 'object') v.attr = Object.fromEntries((a?.pairs || []).map(([k, x]) => [k, x]))
    return v
  }

  function item () {
    if (++deep > 4000) throw damaged()
    try { return read() } finally { deep-- }
  }

  // A chain of name and value, one after another.
  function pairs (flags) {
    const out = []
    let attr = null
    for (let f = flags; ;) {
      if (f & 0x200) { const a = item(); if (!attr) attr = a }
      const tag = f & 0x400 ? item() : null
      out.push([tag?.symbol ?? '', item()])
      f = c.i32()
      const type = f & 255
      if (type === 254 || type === 0) break
      if (type !== 2) { out.push(['', read(f)]); break }
      if (out.length > 1000000) throw damaged()
    }
    return { pairs: out }
  }

  function read (given) {
    const flags = given ?? c.i32()
    const type = flags & 255
    const attr = Boolean(flags & 0x200)
    switch (type) {
      case 254: case 0: return null
      case 242: case 241: case 253: case 252: case 251: return OTHER
      case 255: return refs[(flags >> 8 || c.i32()) - 1]
      case 1: { const s = { symbol: item() }; refs.push(s); return s }
      case 247: case 249: case 250: { c.skip(4); const n = c.i32(); for (let i = 0; i < n; i++) item(); refs.push(OTHER); return OTHER }
      case 4: { refs.push(OTHER); c.skip(4); for (let i = 0; i < 4; i++) item(); return OTHER }
      case 2: return pairs(flags)
      case 3: case 5: case 6: case 17: { pairs(flags); return type === 3 ? FUNCTION : OTHER }
      case 7: case 8: c.skip(c.i32()); return FUNCTION
      case 9: { const n = c.i32(); return n === -1 ? null : c.take(n).toString(flags & 0x4000 ? 'latin1' : 'utf8') }
      case 10: return attributes({ kind: 'logical', values: listOf(4, () => { const v = c.i32(); return v === NA_INT ? null : v !== 0 }) }, attr)
      case 13: return attributes({ kind: 'integer', values: listOf(4, () => { const v = c.i32(); return v === NA_INT ? null : v }) }, attr)
      case 14: return attributes({ kind: 'double', values: listOf(8, () => { const v = c.f64(); return Number.isNaN(v) ? null : v }) }, attr)
      case 15: return attributes({ kind: 'complex', values: listOf(16, () => complex(c.f64(), c.f64())) }, attr)
      case 16: return attributes({ kind: 'character', values: listOf(4, item) }, attr)
      case 19: case 20: return attributes({ kind: 'list', values: listOf(4, item) }, attr)
      case 24: { const v = c.take(many(1)); return attributes({ kind: 'raw', values: [...v.subarray(0, ROWS)] }, attr) }
      case 25: attributes({}, attr); return OTHER
      case 22: refs.push(OTHER); item(); item(); return attributes({ ...OTHER }, attr)
      case 23: refs.push(OTHER); return attributes({ ...OTHER }, attr)
      case 238: { // (R's short way of writing some vectors down)
        const how = item()?.pairs?.[0]?.[1]?.symbol
        const state = item()
        const a = item()
        const out = short(how, state)
        if (a?.pairs && out && typeof out === 'object') out.attr = { ...out.attr, ...Object.fromEntries(a.pairs) }
        return out
      }
      case 239: case 240: { item(); pairs((flags & ~0x2ff) | 2); return OTHER }
    }
    // (Compiled functions, and whatever comes after R 4.)
    const err = new Error($t('This file contains compiled R functions, so its data can’t be read here.'))
    err.compiled = true
    throw err
  }
  return { item }
}

function short (how, state) {
  if (how === 'compact_intseq' || how === 'compact_realseq') {
    const [n, from, by] = state.values
    if (!(n >= 0 && n < 1e9)) throw damaged()
    return { kind: how === 'compact_intseq' ? 'integer' : 'double', values: Array.from({ length: Math.min(n, ROWS) }, (_, i) => from + i * by), n }
  }
  if (how === 'deferred_string') { const v = state.pairs[0][1]; return { kind: 'character', values: v.values.map((x) => (x == null ? null : String(x))) } }
  if (/^wrap_/.test(how || '')) return state.kind === 'list' ? state.values[0] : state.pairs[0][1]
  return OTHER
}

// ---- as tables ---------------------------------------------------------------------

const strings = (v) => (Array.isArray(v?.values) ? v.values.map((s) => s ?? '') : [])

function column (name, v) {
  const cls = strings(v.attr?.class)
  const label = strings(v.attr?.label)[0] || null
  const c = (type, values) => ({ name, label, type, values })
  if (cls.includes('factor')) { const levels = strings(v.attr.levels); return c('factor', v.values.slice(0, ROWS).map((i) => (i == null ? null : levels[i - 1] ?? null))) }
  if (cls.includes('Date')) return c('date', v.values.slice(0, ROWS).map((d) => (d == null ? null : new Date(d * 86400000))))
  if (cls.includes('POSIXct')) return c('date', v.values.slice(0, ROWS).map((d) => (d == null ? null : new Date(d * 1000))))
  if (cls.includes('integer64')) { const b = Buffer.alloc(8); return c('integer64', v.values.slice(0, ROWS).map((d) => { if (d == null) return null; b.writeDoubleLE(d); return b.readBigInt64LE() })) }
  if (v.kind === 'list') return c('list', v.values.slice(0, ROWS).map(plain))
  return c(v.kind, v.values.slice(0, ROWS))
}

// A list's insides, as something to write in a cell.
const plain = (v) => {
  if (v == null) return null
  if (v.nothing) return `(${v.nothing})`
  if (v.symbol) return v.symbol
  if (!Array.isArray(v.values)) return '(…)'
  if (v.kind !== 'list') return v.values.length === 1 ? v.values[0] : v.values.slice(0, 50)
  const names = strings(v.attr?.names)
  return names.length ? Object.fromEntries(v.values.slice(0, 50).map((x, i) => [names[i], plain(x)])) : v.values.slice(0, 50).map(plain)
}

const MAX_TABLES = 200
function tables (name, v, out, depth = 0) {
  if (out.length >= MAX_TABLES || v == null) return
  if (!Array.isArray(v.values)) { out.push({ name, note: $t('This is {nothing}, so it has no data to display.', { nothing: v.nothing || $t('something only R can use') }), columns: [], total: 0 }); return }
  const names = strings(v.attr?.names)
  const dim = v.attr?.dim?.values
  const cls = strings(v.attr?.class)
  if (cls.includes('data.frame') || (v.kind === 'list' && v.values.length > 0 && names.length && v.values.every((x) => x?.values && x.kind !== 'list' && !x.attr?.dim && x.values.length === v.values[0].values.length && x.values.length > 1))) {
    const total = Math.max(0, ...v.values.map((x) => x?.n ?? x?.values?.length ?? 0))
    const columns = v.values.filter((x) => x?.values).map((x, i) => column(names[i] || `V${i + 1}`, x))
    const rows = v.attr?.['row.names']
    // (Rows named 1, 2, 3 aren't named.)
    if (rows?.kind === 'character' && rows.values.some((x, i) => x !== String(i + 1))) columns.unshift({ name: 'row', type: 'names', values: rows.values.slice(0, ROWS) })
    out.push({ name, columns, total })
    return
  }
  if (dim?.length > 1) {
    // (Down the columns first.)
    const shape = dim.length === 2 ? dim : [...dim.slice(2).reverse(), dim[0], dim[1]]
    const [rows, cols] = shape.slice(-2)
    const t = fromArray(name, shape, v.kind, (i) => v.values[Math.floor(i / cols) + rows * (i % cols)])
    const heads = strings(v.attr?.dimnames?.values?.[1])
    t.columns.forEach((c) => { c.name = heads[Number(c.name)] || c.name })
    out.push(t)
    return
  }
  if (v.kind !== 'list') { out.push({ name, columns: [...(names.length ? [{ name: 'name', type: 'names', values: names.slice(0, ROWS) }] : []), column('value', v)], total: v.n ?? v.values.length }); return }
  if (depth > 3) { out.push({ name, columns: [{ name: 'name', values: names }, { name: 'value', values: v.values.map(plain) }], total: v.values.length }); return }
  v.values.forEach((x, i) => tables(`${name === 'Value' ? '' : `${name}$`}${names[i] || i + 1}`, x, out, depth + 1))
}

export async function readR (bytes) {
  const b = await unpack(bytes)
  const c = new Cursor(b)
  const out = []
  const head = b.toString('latin1', 0, 5)
  if (/^RD[XA][23]\n/.test(head)) {
    c.skip(5)
    const all = parse(c).item()
    for (const [name, v] of all?.pairs || []) tables(name, v, out)
  } else tables('Value', parse(c).item(), out)
  return out
}
