// MATLAB's workspaces (.mat): version 4, and 5 to 7.2. (From 7.3 a .mat
// is an HDF5 file; see hdf5.js.) The layout is MathWorks's own, published
// as "MAT-File Format".

import { $t } from '@commonplace/words'
import zlib from 'node:zlib'
import { Cursor, ROWS, damaged, fromArray, single } from './table.js'
import { complex } from './numpy.js'

const CLASS = { 1: 'cell', 2: 'struct', 3: 'object', 4: 'char', 5: 'sparse', 6: 'double', 7: 'single', 8: 'int8', 9: 'uint8', 10: 'int16', 11: 'uint16', 12: 'int32', 13: 'uint32', 14: 'int64', 15: 'uint64', 16: 'function', 17: 'object' }
const SIZE = { 1: 1, 2: 1, 3: 2, 4: 2, 5: 4, 6: 4, 7: 4, 9: 8, 12: 8, 13: 8, 16: 1, 17: 2, 18: 4 }
const MAX_TABLES = 200

export function readMatlab (bytes) {
  const c = new Cursor(bytes)
  const vars = c.b.length >= 128 && /^(IM|MI)$/.test(c.b.toString('latin1', 126, 128)) ? five(c) : four(c)
  const out = []
  for (const [name, v] of vars) tables(name, v, out)
  return out
}

function five (c) {
  c.little = c.b.toString('latin1', 126, 128) === 'IM'
  c.p = 128
  const vars = []
  while (c.left >= 8) {
    const e = element(c)
    let r = e
    if (e.type === 15) r = element(new Cursor(zlib.inflateSync(e.data, { maxOutputLength: 1024 ** 3 }), 0, c.little))
    if (r.type !== 14) continue
    const m = matrix(new Cursor(r.data, 0, c.little))
    if (m?.name) vars.push([m.name, m])
  }
  return vars
}

function element (c) {
  const first = c.u32()
  if (first >>> 16) { // (small enough to sit beside its own size)
    const data = c.take(4).subarray(0, first >>> 16)
    return { type: first & 0xffff, data }
  }
  const n = c.u32()
  const data = c.take(n)
  if (first !== 15 && n % 8) c.skip(Math.min(c.left, 8 - n % 8))
  return { type: first, data }
}

function numbers (e, little) {
  const size = SIZE[e.type]
  if (!size) throw damaged()
  const c = new Cursor(e.data, 0, little)
  const b = c.b
  const L = little
  const read = {
    1: (p) => b.readInt8(p), 2: (p) => b[p], 16: (p) => b[p],
    3: (p) => (L ? b.readInt16LE(p) : b.readInt16BE(p)), 4: (p) => (L ? b.readUInt16LE(p) : b.readUInt16BE(p)), 17: (p) => (L ? b.readUInt16LE(p) : b.readUInt16BE(p)),
    5: (p) => (L ? b.readInt32LE(p) : b.readInt32BE(p)), 6: (p) => (L ? b.readUInt32LE(p) : b.readUInt32BE(p)), 18: (p) => (L ? b.readUInt32LE(p) : b.readUInt32BE(p)),
    7: (p) => single(L ? b.readFloatLE(p) : b.readFloatBE(p)), 9: (p) => (L ? b.readDoubleLE(p) : b.readDoubleBE(p)),
    12: (p) => (L ? b.readBigInt64LE(p) : b.readBigInt64BE(p)), 13: (p) => (L ? b.readBigUInt64LE(p) : b.readBigUInt64BE(p))
  }[e.type]
  return { length: Math.floor(b.length / size), at: (i) => ((i + 1) * size <= b.length ? read(i * size) : null) }
}

function matrix (c, deep = 0) {
  if (deep > 50) throw damaged()
  if (!c.left) return { kind: 'double', shape: [0, 0], at: () => null }
  const inner = () => { const e = element(c); return e.type === 14 ? matrix(new Cursor(e.data, 0, c.little), deep + 1) : null }
  const flags = new Cursor(element(c).data, 0, c.little).u32()
  const kind = CLASS[flags & 255]
  if (!kind || kind === 'function' || (flags & 255) === 17) return { kind: 'function', name: null }
  const dims = numbers(element(c), c.little)
  const shape = Array.from({ length: dims.length }, (_, i) => dims.at(i))
  const size = shape.reduce((a, b) => a * b, 1)
  if (!Number.isSafeInteger(size) || size < 0) throw damaged()
  const name = element(c).data.toString('latin1')
  const m = { name, kind, shape }
  if (kind === 'cell') { m.items = Array.from({ length: Math.min(size, ROWS) }, inner); return m }
  if (kind === 'struct' || kind === 'object') {
    if (kind === 'object') element(c)
    const wide = numbers(element(c), c.little).at(0)
    const names = element(c).data
    if (!(wide > 0)) throw damaged()
    m.fields = Array.from({ length: Math.floor(names.length / wide) }, (_, i) => names.toString('latin1', i * wide, (i + 1) * wide).replace(/\0.*$/s, ''))
    m.items = Array.from({ length: Math.min(size, ROWS) }, () => Object.fromEntries(m.fields.map((f) => [f, inner()])))
    return m
  }
  if (kind === 'char') {
    const e = element(c)
    const text = e.type === 16 || e.type === 1 || e.type === 2 ? e.data.toString('utf8') : null
    const n = text == null ? numbers(e, c.little) : null
    const letters = text != null ? [...text] : Array.from({ length: n.length }, (_, i) => String.fromCharCode(Number(n.at(i))))
    const rows = shape[0] || 0
    m.text = Array.from({ length: rows }, (_, r) => letters.filter((_, i) => i % rows === r).join('').trimEnd())
    return m
  }
  if (kind === 'sparse') {
    const ir = numbers(element(c), c.little)
    const jc = numbers(element(c), c.little)
    const v = numbers(element(c), c.little)
    m.sparse = []
    for (let col = 0; col < shape[1]; col++) for (let k = jc.at(col); k < jc.at(col + 1) && m.sparse.length < ROWS; k++) m.sparse.push([ir.at(k) + 1, col + 1, v.at(k)])
    m.count = jc.at(shape[1])
    return m
  }
  const re = numbers(element(c), c.little)
  const im = flags & 0x800 ? numbers(element(c), c.little) : null
  m.at = im ? (i) => complex(re.at(i), im.at(i)) : flags & 0x200 ? (i) => re.at(i) !== 0 : re.at
  if (flags & 0x200) m.kind = 'logical'
  return m
}

function four (c) {
  const vars = []
  while (c.left >= 20) {
    const at = c.p
    let type = c.i32()
    if (type < 0 || type > 4052) { c.little = !c.little; c.p = at; type = c.i32() }
    if (type < 0 || type > 4052) throw vars.length ? damaged() : new Error($t('This isn’t a MATLAB file.'))
    const [rows, cols, imag, len] = [c.i32(), c.i32(), c.i32(), c.i32()]
    if (rows < 0 || cols < 0 || len < 1 || len > 1000) throw damaged()
    const name = c.take(len).toString('latin1').replace(/\0.*$/s, '')
    const how = { 0: 9, 1: 7, 2: 5, 3: 3, 4: 4, 5: 2 }[Math.floor(type / 10) % 10]
    const get = () => numbers({ type: how, data: c.take(rows * cols * SIZE[how]) }, c.little)
    const re = get()
    const im = imag ? get() : null
    if (type % 10 === 1) vars.push([name, { kind: 'char', shape: [rows, cols], text: Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, k) => String.fromCharCode(re.at(r + k * rows))).join('').trimEnd()) }])
    else if (type % 10 === 2) vars.push([name, { kind: 'sparse', shape: [rows, cols], sparse: Array.from({ length: Math.min(rows, ROWS) }, (_, r) => [re.at(r), re.at(r + rows), re.at(r + 2 * rows)]), count: rows }])
    else vars.push([name, { kind: 'double', shape: [rows, cols], at: im ? (i) => complex(re.at(i), im.at(i)) : re.at }])
  }
  return vars
}

const sizeOf = (m) => m.shape.reduce((a, b) => a * b, 1)

// One value, for a cell of a table.
function brief (m) {
  if (!m || m.kind === 'function') return m ? '(a function)' : null
  if (m.text) return m.text.length === 1 ? m.text[0] : m.text.length ? m.text : ''
  if (m.at && sizeOf(m) === 1) return m.at(0)
  if (m.at && sizeOf(m) <= 20) return Array.from({ length: sizeOf(m) }, (_, i) => m.at(i))
  return `(${m.shape.join(' × ')} ${m.kind})`
}

function tables (name, m, out) {
  if (out.length >= MAX_TABLES || !m) return
  const n = sizeOf(m.shape ? m : { shape: [0] })
  if (m.kind === 'function') out.push({ name, note: $t('This is a function or an object that only MATLAB can use.'), columns: [], total: 0 })
  else if (m.text) out.push({ name, columns: [{ name: 'value', type: 'char', values: m.text }], total: m.text.length })
  else if (m.sparse) out.push({ name, note: $t('Sparse {shape} matrix, showing the nonzero entries.', { shape: m.shape.join(' × ') }), columns: ['row', 'column', 'value'].map((k, i) => ({ name: k, values: m.sparse.map((r) => r[i]) })), total: m.count })
  else if (m.fields && n === 1) {
    // A single struct: its small values together, its grids each on its own.
    const small = m.fields.filter((f) => { const v = m.items[0][f]; return !v || v.kind === 'function' || v.text || (v.at && sizeOf(v) <= 1) })
    if (small.length) out.push({ name, columns: [{ name: 'name', values: small }, { name: 'value', values: small.map((f) => brief(m.items[0][f])) }], total: small.length })
    for (const f of m.fields) if (!small.includes(f)) tables(`${name}.${f}`, m.items[0][f], out)
  } else if (m.fields) out.push({ name, note: $t('{shape} of a struct, one per row.', { shape: m.shape.join(' × ') }), columns: m.fields.map((f) => ({ name: f, values: m.items.map((x) => brief(x[f])) })), total: n })
  else {
    // (Down the columns first; a single row or column is a list.)
    const at = m.items ? (i) => brief(m.items[i]) : m.at
    const flat = m.shape.length === 2 && m.shape.includes(1)
    const shape = flat ? [n] : [...m.shape.slice(2).reverse(), m.shape[0], m.shape[1]]
    const [rows, cols] = m.shape
    out.push(fromArray(name, shape, m.kind, flat ? at : (i) => at(Math.floor(i / cols) + rows * (i % cols))))
  }
}
