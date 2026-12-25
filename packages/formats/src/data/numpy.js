// NumPy's arrays (.npy, and .npz: several in a zip), and the names and
// shapes in a .safetensors model. Arrays of Python objects aren't read:
// they're pickles, which can run code.

import { $t, locale } from '@commonplace/words'
import { openZip } from '../zip.js'
import { Cursor, damaged, fromArray, single, ROWS } from './table.js'

const MAX_ARRAYS = 200

// One number of a NumPy kind ("<f8"): how wide it is and how to read it.
function reader (descr) {
  const m = /^([<>|=])?([a-zA-Z?])(\d*)(?:\[(\w+)\])?$/.exec(descr)
  if (!m) throw new Error($t('This array contains an unsupported data type ({descr}).', { descr }))
  const [, order, kind, digits, unit] = m
  const n = Number(digits) || 1
  const L = order !== '>'
  const f = (size, name, read) => ({ size, name, read })
  switch (kind + (kind === 'U' || kind === 'S' || kind === 'V' || kind === 'a' ? '' : n)) {
    case 'f8': return f(8, 'float64', (b, p) => (L ? b.readDoubleLE(p) : b.readDoubleBE(p)))
    case 'f4': return f(4, 'float32', (b, p) => single(L ? b.readFloatLE(p) : b.readFloatBE(p)))
    case 'f2': return f(2, 'float16', (b, p) => half(L ? b.readUInt16LE(p) : b.readUInt16BE(p)))
    case 'i1': return f(1, 'int8', (b, p) => b.readInt8(p))
    case 'u1': return f(1, 'uint8', (b, p) => b[p])
    case 'i2': return f(2, 'int16', (b, p) => (L ? b.readInt16LE(p) : b.readInt16BE(p)))
    case 'u2': return f(2, 'uint16', (b, p) => (L ? b.readUInt16LE(p) : b.readUInt16BE(p)))
    case 'i4': return f(4, 'int32', (b, p) => (L ? b.readInt32LE(p) : b.readInt32BE(p)))
    case 'u4': return f(4, 'uint32', (b, p) => (L ? b.readUInt32LE(p) : b.readUInt32BE(p)))
    case 'i8': return f(8, 'int64', (b, p) => (L ? b.readBigInt64LE(p) : b.readBigInt64BE(p)))
    case 'u8': return f(8, 'uint64', (b, p) => (L ? b.readBigUInt64LE(p) : b.readBigUInt64BE(p)))
    case 'b1': case '?1': return f(1, 'bool', (b, p) => b[p] !== 0)
    case 'c8': return f(8, 'complex64', (b, p) => complex(single(b.readFloatLE(p)), single(b.readFloatLE(p + 4))))
    case 'c16': return f(16, 'complex128', (b, p) => complex(b.readDoubleLE(p), b.readDoubleLE(p + 8)))
    case 'U': return f(n * 4, 'text', (b, p) => { let s = ''; for (let i = 0; i < n; i++) { const c = b.readUInt32LE(p + i * 4); if (!c || c > 0x10ffff) break; s += String.fromCodePoint(c) } return s })
    case 'S': case 'a': return f(n, 'bytes', (b, p) => b.toString('latin1', p, p + n).replace(/\0+$/, ''))
    case 'M8': case 'm8': {
      const ms = { D: 86400000, h: 3600000, m: 60000, s: 1000, ms: 1, us: 1e-3, ns: 1e-6 }[unit]
      if (kind === 'M' && ms) return f(8, `datetime64[${unit}]`, (b, p) => { const v = b.readBigInt64LE(p); return v === -(2n ** 63n) ? null : new Date(Number(v) * ms) })
      return f(8, `${kind === 'M' ? 'datetime' : 'timedelta'}64[${unit || '?'}]`, (b, p) => b.readBigInt64LE(p))
    }
  }
  if (kind === 'O') throw new Error($t('This array contains Python objects. Reading them can run code, so commonplace doesn’t open them.'))
  throw new Error($t('This array contains an unsupported data type ({descr}).', { descr }))
}

export const complex = (re, im) => `${re}${im < 0 || Object.is(im, -0) ? '−' : '+'}${Math.abs(im)}i`

export function half (h) {
  const s = h & 0x8000 ? -1 : 1
  const e = (h >> 10) & 31
  const f = h & 1023
  if (e === 31) return f ? NaN : s * Infinity
  return s * (e ? 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * (f / 1024))
}

export function readNpy (bytes, name = 'Array') {
  const c = new Cursor(bytes)
  if (c.take(6).toString('latin1') !== '\x93NUMPY') throw new Error($t('This isn’t a NumPy array.'))
  const major = c.u8()
  c.u8()
  // (A Python literal: {'descr': '<f8', 'fortran_order': False, 'shape': (3, 4), })
  const head = c.take(major === 1 ? c.u16() : c.u32()).toString('utf8')
  const shape = (/'shape':\s*\(([^)]*)\)/.exec(head)?.[1] || '').split(',').map((s) => s.trim()).filter(Boolean).map(Number)
  if (shape.some((n) => !Number.isSafeInteger(n) || n < 0)) throw damaged()
  const fortran = /'fortran_order':\s*True/.test(head)
  const data = c.take(c.left)
  const fields = /'descr':\s*\[/.test(head)
  if (fields) {
    // A table: each row one record.
    const list = head.slice(head.indexOf('[') + 1, head.indexOf("'fortran_order'"))
    const kinds = [...list.matchAll(/\(\s*'((?:[^'\\]|\\.)*)'\s*,\s*'([^']+)'\s*(,)?/g)].map((m) => { if (m[3]) throw new Error($t('This array contains nested arrays, which aren’t supported.')); return { field: m[1], ...reader(m[2]) } })
    const size = kinds.reduce((n, k) => n + k.size, 0)
    const total = shape.reduce((a, b) => a * b, 1)
    if (!size || data.length < total * size) throw damaged()
    let off = 0
    const columns = kinds.map((k) => { const o = off; off += k.size; return { name: k.field, type: k.name, values: Array.from({ length: Math.min(total, ROWS) }, (_, i) => k.read(data, i * size + o)) } })
    return { name, columns, total }
  }
  const r = reader(/'descr':\s*'([^']+)'/.exec(head)?.[1] || '')
  const size = shape.reduce((a, b) => a * b, 1)
  if (data.length < size * r.size) throw damaged()
  if (!fortran || shape.length < 2) return fromArray(name, shape, r.name, (i) => r.read(data, i * r.size))
  // (Laid out the way Fortran does, first axis fastest.)
  const [rows, cols] = shape.slice(-2)
  const before = shape.slice(0, -2).reduce((a, b) => a * b, 1)
  return fromArray(name, shape, r.name, (i) => r.read(data, before * (Math.floor(i / cols) + rows * (i % cols)) * r.size))
}

export async function readNpz (bytes) {
  let zip
  try { zip = await openZip(bytes) } catch { throw damaged() }
  const out = []
  for (const f of Object.values(zip.files).filter((f) => /\.npy$/.test(f.name)).slice(0, MAX_ARRAYS)) {
    const name = f.name.replace(/\.npy$/, '')
    // (A few bytes can unpack to a great many.)
    if (f._data?.uncompressedSize > 500 * 1024 * 1024) { out.push({ name, note: $t('This array is too large to display.'), columns: [], total: 0 }); continue }
    try { out.push(readNpy(await f.async('nodebuffer'), name)) } catch (err) { out.push({ name, note: err.message, columns: [], total: 0 }) }
  }
  return out
}

// A model's weights: what's in it, not the numbers.
export function readSafetensors (bytes) {
  const c = new Cursor(bytes)
  const n = c.u64()
  if (n > 100 * 1024 * 1024) throw damaged()
  let head
  try { head = JSON.parse(c.take(n).toString('utf8')) } catch { throw damaged() }
  const about = head.__metadata__
  delete head.__metadata__
  const list = Object.entries(head).map(([name, t]) => ({ name, type: String(t.dtype), shape: (t.shape || []).join(' × ') || '1', numbers: (t.shape || []).reduce((a, b) => a * b, 1), bytes: (t.data_offsets?.[1] || 0) - (t.data_offsets?.[0] || 0) }))
  const all = list.reduce((s, t) => s + t.numbers, 0)
  const col = (k) => ({ name: k, values: list.slice(0, ROWS).map((t) => t[k]) })
  const out = [{ name: $t('Tensors'), note: $t('{listCount} tensors with {all} values in total. The values aren’t shown.', { listCount: list.length.toLocaleString(locale()), all: all.toLocaleString(locale()) }), columns: ['name', 'type', 'shape', 'numbers', 'bytes'].map(col), total: list.length }]
  if (about && Object.keys(about).length) out.push({ name: $t('About'), columns: [{ name: 'name', values: Object.keys(about) }, { name: 'value', values: Object.values(about).map(String) }], total: Object.keys(about).length })
  return out
}
