// Tables kept by column or by record for other programs to read: Parquet,
// Arrow and Feather, Avro, and JSON Lines.

import { $t } from '@commonplace/words'
import zlib from 'node:zlib'
import { Cursor, ROWS, damaged, fromRows, rowsFor } from './table.js'

const MOST = 1024 ** 3 // bytes, unpacked

// ---- LZ4 (Node reads the other kinds of compression itself) ------------------------

function lz4Block (src, out, from, to, at) {
  let p = from
  let o = at
  while (p < to) {
    const token = src[p++]
    let n = token >> 4
    if (n === 15) { let b; do { b = src[p++]; n += b } while (b === 255) }
    if (p + n > to || o + n > out.length) throw damaged()
    out.set(src.subarray(p, p + n), o)
    p += n
    o += n
    if (p >= to) break
    const back = src[p] | (src[p + 1] << 8)
    p += 2
    let len = token & 15
    if (len === 15) { let b; do { b = src[p++]; len += b } while (b === 255) }
    len += 4
    if (!back || back > o || o + len > out.length) throw damaged()
    for (let i = 0; i < len; i++, o++) out[o] = out[o - back]
  }
  return o
}

// (A frame says how big its blocks can be, not how big it is in all.)
export function lz4Frame (src) {
  const c = new Cursor(src)
  if (c.u32() !== 0x184d2204) throw damaged()
  const flags = c.u8()
  const most = 1 << (8 + 2 * ((c.u8() >> 4) & 7))
  c.skip((flags & 8 ? 8 : 0) + (flags & 1 ? 4 : 0) + 1)
  let out = new Uint8Array(most)
  let at = 0
  for (;;) {
    const n = c.u32()
    if (!n) return out.subarray(0, at)
    const block = c.take(n & 0x7fffffff)
    if (at + most > out.length) {
      if (at > MOST) throw damaged()
      const more = new Uint8Array(Math.max(out.length * 2, at + most))
      more.set(out)
      out = more
    }
    if (n >>> 31) { out.set(block, at); at += block.length } else at = lz4Block(block, out, 0, block.length, at)
    if (flags & 16) c.skip(4)
  }
}

function lz4Raw (src, size) {
  const out = new Uint8Array(size)
  lz4Block(src, out, 0, src.length, 0)
  return out
}

// (Older files put each block after its sizes, the way Hadoop did.)
function lz4Hadoop (src, size) {
  try {
    const c = new Cursor(src, 0, false)
    const out = new Uint8Array(size)
    let at = 0
    while (c.left) { const full = c.u32(); const b = c.take(c.u32()); if (lz4Block(b, out, 0, b.length, at) !== at + full) throw damaged(); at += full }
    if (at === size) return out
  } catch {}
  return lz4Raw(src, size)
}

const limit = (n) => ({ maxOutputLength: Math.max(1, n) })

// ---- Parquet --------------------------------------------------------------------

export async function readParquet (bytes) {
  const { parquetReadObjects, parquetMetadata, parquetSchema } = await import('hyparquet')
  const file = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  const meta = parquetMetadata(file)
  const compressors = {
    GZIP: (b, n) => zlib.gunzipSync(b, limit(n)),
    BROTLI: (b, n) => zlib.brotliDecompressSync(b, limit(n)),
    ZSTD: (b, n) => zlib.zstdDecompressSync(b, limit(n)),
    LZ4: lz4Hadoop,
    LZ4_RAW: lz4Raw
  }
  const rows = await parquetReadObjects({ file, metadata: meta, compressors, rowEnd: rowsFor(meta.schema.length) })
  const fields = parquetSchema(meta).children.map((c) => c.element)
  const t = fromRows('Rows', rows, fields.map((f) => f.name), { total: Number(meta.num_rows) })
  t.columns.forEach((c, i) => { c.type = parquetType(fields[i]) })
  return [t]
}

const parquetType = (f) => {
  const l = f.logical_type?.type || f.converted_type
  return l ? String(l).toLowerCase().replace(/^utf8$/, 'string') : { INT32: 'int32', INT64: 'int64', INT96: 'timestamp', FLOAT: 'float32', DOUBLE: 'float64', BOOLEAN: 'bool', BYTE_ARRAY: 'bytes', FIXED_LEN_BYTE_ARRAY: 'bytes' }[f.type] || 'nested'
}

// ---- Arrow and Feather ------------------------------------------------------------

export async function readArrow (bytes) {
  if (bytes.subarray(0, 4).toString('latin1') === 'FEA1') throw new Error($t('This Feather file uses the format from before 2020. Save it again with a newer version of pandas or R to view it here.'))
  const { tableFromIPC, setCompressionCodec, CompressionType, Type } = await import('@uwdata/flechette')
  const at = (fn) => ({ encode () { throw new Error($t('Writing this format isn’t supported.')) }, decode: fn })
  setCompressionCodec(CompressionType.ZSTD, at((b) => new Uint8Array(zlib.zstdDecompressSync(b, limit(MOST)))))
  setCompressionCodec(CompressionType.LZ4_FRAME, at(lz4Frame))
  let table
  try { table = tableFromIPC(new Uint8Array(bytes), { useDate: true }) } catch (err) { throw /codec/.test(err.message) ? err : damaged() }
  const n = Math.min(table.numRows, rowsFor(table.numCols))
  const names = Object.fromEntries(Object.entries(Type).map(([k, v]) => [v, k.toLowerCase()]))
  const typeOf = (t) => { const k = names[t.typeId]; return k === 'int' ? `${t.signed ? '' : 'u'}int${t.bitWidth}` : k === 'float' ? `float${[16, 32, 64][t.precision]}` : k === 'dictionary' ? 'category' : k === 'utf8' || k === 'largeutf8' || k === 'utf8view' ? 'string' : k }
  const columns = table.schema.fields.map((f, i) => {
    const col = table.getChildAt(i)
    return { name: f.name, type: typeOf(f.type), values: Array.from({ length: n }, (_, r) => col.at(r)) }
  })
  return [{ name: $t('Rows'), columns, total: table.numRows }]
}

// ---- Avro -----------------------------------------------------------------------

export function readAvro (bytes) {
  const c = new Cursor(bytes)
  if (c.take(4).toString('latin1') !== 'Obj\x01') throw new Error($t('This isn’t an Avro file.'))
  const long = (r = c) => { let v = 0n; let s = 0n; let b; do { b = r.u8(); v |= BigInt(b & 127) << s; s += 7n } while (b & 128 && s < 70n); v = (v >> 1n) ^ -(v & 1n); return v }
  const int = (r) => Number(long(r))
  const meta = {}
  for (let n = int(c); n !== 0; n = int(c)) {
    if (n < 0) { n = -n; int(c) }
    while (n--) { const k = c.take(int(c)).toString('utf8'); meta[k] = c.take(int(c)) }
  }
  const sync = c.take(16)
  let schema
  try { schema = JSON.parse(meta['avro.schema'].toString('utf8')) } catch { throw damaged() }
  const codec = meta['avro.codec']?.toString('utf8') || 'null'
  const named = new Map()

  const blocks = (r, one) => { for (let n = int(r); n !== 0; n = int(r)) { if (n < 0) { n = -n; int(r) } while (n--) { if (!r.left && n) throw damaged(); one() } } }
  // A schema, as a function that reads one value of it.
  const make = (s, ns) => {
    if (Array.isArray(s)) { const all = s.map((x) => make(x, ns)); return (r) => { const f = all[int(r)]; if (!f) throw damaged(); return f(r) } }
    const t = typeof s === 'string' ? s : s.type
    if (typeof t === 'object') return make(t, ns)
    const logical = s.logicalType
    switch (t) {
      case 'null': return () => null
      case 'boolean': return (r) => r.u8() !== 0
      case 'int': return logical === 'date' ? (r) => new Date(int(r) * 86400000) : int
      case 'long': return logical?.startsWith?.('timestamp-') ? (r) => new Date(int(r) / (logical.endsWith('micros') ? 1000 : logical.endsWith('nanos') ? 1e6 : 1)) : (r) => { const v = long(r); return Number.isSafeInteger(Number(v)) ? Number(v) : v }
      case 'float': return (r) => Number(r.f32().toPrecision(7))
      case 'double': return (r) => r.f64()
      case 'bytes': return (r) => r.take(int(r))
      case 'string': return (r) => r.take(int(r)).toString('utf8')
      case 'array': { const item = make(s.items, ns); return (r) => { const out = []; blocks(r, () => out.push(item(r))); return out } }
      case 'map': { const item = make(s.values, ns); return (r) => { const out = []; blocks(r, () => out.push([r.take(int(r)).toString('utf8'), item(r)])); return Object.fromEntries(out) } }
      case 'record': case 'error': case 'enum': case 'fixed': {
        const space = s.namespace || ns
        const full = s.name.includes('.') || !space ? s.name : `${space}.${s.name}`
        let read
        named.set(full, (r) => read(r))
        if (t === 'enum') read = (r) => s.symbols[int(r)] ?? null
        else if (t === 'fixed') read = (r) => r.take(s.size)
        else { const fields = s.fields.map((f) => [f.name, make(f.type, space)]); read = (r) => Object.fromEntries(fields.map(([k, f]) => [k, f(r)])) }
        return read
      }
    }
    const found = named.get(t) || named.get(`${ns}.${t}`)
    if (!found) throw damaged()
    return found
  }
  const read = make(schema, schema.namespace)
  const rows = []
  let total = 0
  while (c.left) {
    const n = int(c)
    let data = c.take(int(c))
    if (!c.take(16).equals(sync)) throw damaged()
    total += n
    if (rows.length >= ROWS) continue
    if (codec === 'deflate') data = zlib.inflateRawSync(data, limit(MOST))
    else if (codec === 'snappy') data = snappy(data.subarray(0, -4))
    else if (codec === 'zstandard') data = zlib.zstdDecompressSync(data, limit(MOST))
    else if (codec !== 'null') throw new Error($t('This file uses an unsupported compression method ({codec}).', { codec }))
    const r = new Cursor(data)
    for (let i = 0; i < n && rows.length < ROWS; i++) rows.push(read(r))
  }
  if (schema.type !== 'record') return [{ name: $t('Rows'), columns: [{ name: 'value', values: rows }], total }]
  const t = fromRows('Rows', rows, schema.fields.map((f) => f.name), { total })
  const say = (x) => (Array.isArray(x) ? x.filter((y) => y !== 'null').map(say).join(' | ') : typeof x === 'string' ? x : x.logicalType || (typeof x.type === 'object' ? say(x.type) : x.type))
  t.columns.forEach((col, i) => { col.type = say(schema.fields[i].type) })
  return [t]
}

function snappy (src) {
  let p = 0
  let size = 0
  for (let s = 0; ; s += 7) { const b = src[p++]; size += (b & 127) * 2 ** s; if (!(b & 128)) break; if (s > 28) throw damaged() }
  if (size > MOST) throw damaged()
  const out = Buffer.alloc(size)
  let o = 0
  while (p < src.length) {
    const tag = src[p++]
    let len
    let back
    if ((tag & 3) === 0) {
      len = (tag >> 2) + 1
      if (len > 60) { const k = len - 60; len = src.readUIntLE(p, k) + 1; p += k }
      if (p + len > src.length || o + len > size) throw damaged()
      src.copy(out, o, p, p + len)
      p += len
      o += len
      continue
    }
    if ((tag & 3) === 1) { len = ((tag >> 2) & 7) + 4; back = ((tag >> 5) << 8) | src[p++] } else { const k = (tag & 3) === 2 ? 2 : 4; len = (tag >> 2) + 1; back = src.readUIntLE(p, k); p += k }
    if (!back || back > o || o + len > size) throw damaged()
    for (let i = 0; i < len; i++, o++) out[o] = out[o - back]
  }
  return out
}

// ---- JSON Lines -------------------------------------------------------------------

export function readJsonLines (bytes) {
  const rows = []
  let total = 0
  let bad = 0
  for (let from = 0; from < bytes.length;) {
    let to = bytes.indexOf(10, from)
    if (to < 0) to = bytes.length
    const line = to - from > 1 ? bytes.toString('utf8', from, to).trim() : ''
    from = to + 1
    if (!line) continue
    total++
    if (rows.length >= ROWS) continue
    try { rows.push(JSON.parse(line)) } catch { bad++; total-- }
  }
  if (!rows.length) throw new Error($t('This file contains no lines of JSON.'))
  const note = bad ? $t('{n, plural, one {# line couldn’t be read and was} other {# lines couldn’t be read and were}} skipped.', { n: bad }) : null
  if (rows.some((r) => !r || typeof r !== 'object' || Array.isArray(r))) return [{ name: $t('Lines'), note, columns: [{ name: 'value', values: rows }], total }]
  return [fromRows($t('Lines'), rows, null, { total, note })]
}
