// HDF5 (.h5, .hdf5), and what's kept in it: pandas's tables, Keras's
// weights, NetCDF 4, MATLAB 7.3 workspaces. Read by the HDF5 library
// itself (h5wasm, from NIST), in memory of its own.

import { $t, locale } from '@commonplace/words'
import { COLUMNS, ROWS, cell, damaged, fromArray, single } from './table.js'

const MAX_SETS = 500
const MAX_DEPTH = 20
const BUILT_IN = new Set([1, 2, 3, 5, 6]) // ways of packing data: deflate, shuffle, checksums, n-bit, scale-offset
let ready = null
let n = 0

export async function readHdf5 (bytes, ext) {
  ready ||= import('h5wasm').then(async (m) => { const h5 = m.default || m; return { FS: (await h5.ready).FS, File: h5.File, Group: h5.Group, Dataset: h5.Dataset } })
  const h5 = await ready
  const at = `/file-${++n}`
  h5.FS.writeFile(at, bytes)
  let file
  try {
    try { file = new h5.File(at, 'r') } catch { throw damaged() }
    if (!(file.file_id > 0n || file.file_id > 0)) throw new Error($t('This isn’t an HDF5 file.'))
    const out = []
    const seen = { sets: 0, more: 0 }
    walk(h5, file, '', out, seen, 0, ext === 'mat')
    if (seen.more && out[0]) out[0].note = [out[0].note, $t('Showing the first {n} datasets in this file.', { n: MAX_SETS })].filter(Boolean).join(' ')
    return out
  } finally {
    try { file?.close() } catch {}
    h5.FS.unlink(at)
  }
}

function attributes (o) {
  const out = []
  try { for (const [k, a] of Object.entries(o.attrs || {}).slice(0, 100)) { let v; try { v = a.value } catch { continue } out.push([k, cell(ArrayBuffer.isView(v) && v.length === 1 ? v[0] : v)]) } } catch {}
  return out
}

function walk (h5, group, path, out, seen, depth, matlab) {
  if (depth > MAX_DEPTH) return
  const frame = !matlab && pandas(group, path)
  if (frame) { out.push(frame); return }
  for (const key of group.keys()) {
    if (matlab && key === '#refs#') continue // (where MATLAB keeps what's inside cells)
    const name = path ? `${path}/${key}` : key
    let o
    try { o = group.get(key) } catch { continue }
    if (!o) continue
    if (o instanceof h5.Group) { walk(h5, o, name, out, seen, depth + 1, matlab); continue }
    if (!(o instanceof h5.Dataset)) continue
    if (seen.sets++ >= MAX_SETS) { seen.more++; continue }
    try { out.push(dataset(o, name, matlab)) } catch (err) { out.push({ name, note: $t('This part couldn’t be read{hasTest, select, true {: unsupported compression method} other {}}.', { hasTest: Boolean(/filter/i.test(String(err?.message))) }), columns: [], total: 0 }) }
  }
}

const TYPE = (m) => (m.type === 0 ? `${m.signed ? '' : 'u'}int${m.size * 8}` : m.type === 1 ? `float${m.size * 8}` : m.type === 3 ? 'string' : m.type === 6 ? 'record' : m.type === 8 ? 'enum' : m.type === 7 ? 'reference' : m.type === 9 ? 'list' : 'other')

function dataset (d, name, matlab) {
  const m = d.metadata
  const shape = (d.shape || []).map(Number)
  const about = attributes(d).filter(([k, v]) => v !== '' && !/^(CLASS|VERSION|TITLE|FLAVOR|MATLAB_|H5PATH|DIMENSION_LIST|REFERENCE_LIST|_Netcdf4|FIELD_)/.test(k))
  const words = about.length ? about.slice(0, 6).map(([k, v]) => `${k}: ${v.slice(0, 80)}`).join('; ') : null
  const add = (t) => ({ ...t, note: [t.note, words].filter(Boolean).join(' ') || null })
  // (Asked for one it doesn't have, the library gives back noise, not an error.)
  if ((d.filters || []).some((f) => !BUILT_IN.has(Number(f.id)))) throw new Error($t('Unknown filter'))
  // Only as much of it as can be shown.
  const take = shape.map((s, i) => (i < shape.length - 2 ? Math.min(1, s) : i === shape.length - 1 && shape.length > 1 ? Math.min(s, matlab ? ROWS : COLUMNS) : Math.min(s, shape.length > 1 && !matlab ? Math.floor(2000000 / Math.min(COLUMNS, shape.at(-1) || 1)) : ROWS)))
  const size = shape.reduce((a, b) => a * b, 1)
  if (!size) return add(fromArray(name, shape, TYPE(m), () => null))
  let v = shape.length ? d.slice(take.map((s) => [0, s])) : d.value
  if (v == null) throw damaged()
  if (typeof v !== 'object' || (!Array.isArray(v) && !ArrayBuffer.isView(v))) v = [v]
  if (m.type === 6) {
    const fields = m.compound_type.members
    const total = shape[0] || 1
    return add({ name, columns: fields.map((f, i) => ({ name: f.name, type: TYPE(f), values: Array.from(v, (r) => value(Array.isArray(r) ? r[i] : r[f.name], f)) })), total })
  }
  const read = (i) => value(v[i], m)
  if (matlab) {
    // (The other way round: MATLAB's rows are this file's columns.)
    const cls = attributes(d).find(([k]) => k === 'MATLAB_class')?.[1]
    if (cls === 'char') return { name, columns: [{ name: 'value', type: 'char', values: [String.fromCharCode(...Array.from(v, Number))] }], total: 1 }
    if (shape.length === 2) {
      const [cols, rows] = take
      if (cols === 1 || rows === 1) return fromArray(name, [cols * rows], cls || TYPE(m), read)
      const t = fromArray(name, [rows, cols], cls || TYPE(m), (i) => read((i % cols) * rows + Math.floor(i / cols)))
      return { ...t, total: shape[1] }
    }
  }
  if (shape.length < 2) return add({ name, columns: [{ name: 'value', type: TYPE(m), values: Array.from(v, (x) => value(x, m)) }], total: size })
  const t = fromArray(name, take.slice(-2), TYPE(m), read)
  const wide = shape.at(-1) > COLUMNS ? $t('Showing the first {n} of {total} columns.', { n: COLUMNS, total: shape.at(-1).toLocaleString(locale()) }) : null
  const deep = shape.length > 2 ? $t('{shape}. Showing the first {slice} slice.', { shape: shape.join(' × '), slice: `${shape.at(-2)} × ${shape.at(-1)}` }) : null
  return add({ ...t, note: [deep, wide].filter(Boolean).join(' ') || null, total: shape.at(-2) })
}

function value (v, m) {
  if (typeof v === 'number' && m.type === 1 && m.size === 4) return single(v)
  if (typeof v === 'string') return v.replace(/\0+$/, '')
  if (ArrayBuffer.isView(v)) { const list = Array.from(v, (x) => (m.size === 4 && m.type === 1 ? single(x) : x)); return list.length === 1 ? list[0] : list }
  return v
}

// (Times count up from 1970 in the unit the type says.)
const PER_MS = { s: 1e-3, ms: 1, us: 1e3, ns: 1e6 }
const moment = (kind) => { const per = PER_MS[/^datetime64\[(\w+)/.exec(kind || '')?.[1] || 'ns']; return (x) => (x == null || x === -(2n ** 63n) ? null : new Date(Number(x) / per)) }

// A data frame pandas wrote: its columns put back together.
function pandas (g, path) {
  let attrs
  try { attrs = Object.fromEntries(attributes(g)) } catch { return null }
  const name = path || 'Rows'
  try {
    if (attrs.pandas_type === 'frame') {
      const text = (d) => Array.from(d.value, (s) => (ArrayBuffer.isView(s) ? Buffer.from(s).toString('utf8') : String(s)).replace(/\0+$/, ''))
      const order = text(g.get('axis0'))
      const cols = new Map()
      let total = 0
      for (let b = 0; b < Number(attrs.nblocks); b++) {
        const items = text(g.get(`block${b}_items`))
        const d = g.get(`block${b}_values`)
        // (Text and mixed columns are Python pickles, which aren't opened.)
        if (d.metadata.type === 9 || d.shape.length !== 2) { items.forEach((k) => cols.set(k, { name: k, type: 'pickled', values: [] })); continue }
        const [rows, wide] = d.shape.map(Number)
        total = Math.max(total, rows)
        const v = d.slice([[0, Math.min(rows, ROWS)], [0, wide]])
        if (d.filters?.some((f) => !BUILT_IN.has(Number(f.id)))) throw new Error($t('Unknown filter'))
        const kind = Object.fromEntries(attributes(d)).value_type
        const when = kind?.startsWith('datetime64') && moment(kind)
        items.forEach((k, i) => cols.set(k, { name: k, type: when ? 'date' : TYPE(d.metadata), values: Array.from({ length: Math.min(rows, ROWS) }, (_, r) => { const x = v[r * wide + i]; return when ? when(x) : value(x, d.metadata) }) }))
      }
      const pickled = [...cols.values()].filter((c) => c.type === 'pickled')
      return { name, note: pickled.length ? $t('{map}: stored as Python objects. Reading them can run code, so commonplace doesn’t open them.', { map: pickled.map((c) => c.name).join(', ') }) : null, columns: order.map((k) => cols.get(k)).filter((c) => c && c.type !== 'pickled'), total }
    }
    if (attrs.pandas_type === 'frame_table') {
      const d = g.get('table')
      const t = dataset(d, name, false)
      const about = Object.fromEntries(attributes(d))
      const out = []
      for (const c of t.columns) {
        const m = /^values_block_(\d+)$/.exec(c.name)
        if (!m) { if (c.name !== 'index') out.push(c); continue }
        const kind = about[`${c.name}_kind`] || ''
        const names = [...kind.matchAll(/^[aS]?V(.+)$/gm)].map((x) => x[1]).filter((s) => s !== '.')
        const width = Array.isArray(c.values[0]) ? c.values[0].length : 1
        const type = about[`${c.name}_dtype`]
        const when = type?.startsWith('datetime64') && moment(type)
        for (let i = 0; i < width; i++) out.push({ name: names[i] || (width > 1 ? `${c.name}.${i}` : c.name), type: when ? 'date' : c.type, values: c.values.map((v) => { const x = Array.isArray(v) ? v[i] : v; return when ? when(x) : typeof x === 'string' && x === 'nan' ? null : x }) })
      }
      return { ...t, note: null, columns: out }
    }
  } catch {}
  return null
}
