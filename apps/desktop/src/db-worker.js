// One SQLite database, open in a thread of its own (databases.js): its
// tables read a page at a time straight from the file, so its size doesn't
// matter, and rows changed where they are, the way SQLite itself changes
// them, with its locks, so another program may have it open too.
//
// What only looks goes through a connection that can't write, a question
// asked in SQL included. The one that writes is opened at the first change.

import { $t } from '@commonplace/words'
import { parentPort, workerData } from 'node:worker_threads'
import { DatabaseSync, backup } from 'node:sqlite'
import { finish } from '@commonplace/formats/data/table'

const { file, write } = workerData
const LONG = 400 // letters of a text shown in a cell; the rest when it's opened
const DESCRIBED = 20000 // rows a column's shape is worked out from
const MAX_UNDO = 500

const q = (name) => `"${String(name).replace(/"/g, '""')}"`
const plain = (err) => new Error(/database is locked/.test(err.message) ? $t('Another program is changing this database. Try again in a moment.') : /readonly|unable to open/.test(err.message) ? $t('This database can’t be changed, because the file or its folder is read-only.') : `${err.message.replace(/^./, (c) => c.toUpperCase()).replace(/\.?$/, '.')}`)

function connect (options) {
  const db = new DatabaseSync(file, { timeout: 3000, ...options })
  db.exec('PRAGMA trusted_schema = OFF') // (a file's own views and triggers may only use safe functions)
  return db
}
let reader
try {
  reader = connect({ readOnly: true })
  reader.prepare('SELECT count(*) FROM sqlite_master').get()
} catch (err) {
  throw new Error(/not a database|malformed|encrypted/.test(err.message) ? $t('This isn’t a SQLite database, or it’s damaged or encrypted.') : plain(err).message)
}
let writer = null

// ---- what's in it --------------------------------------------------------------

let shapes = new Map() // table -> { columns, key }
function tables () {
  shapes = new Map()
  const list = reader.prepare('PRAGMA table_list').all().filter((t) => t.schema === 'main' && t.type !== 'shadow' && !/^sqlite_/i.test(t.name))
  return list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).map((t) => {
    const about = reader.prepare(`PRAGMA table_xinfo(${q(t.name)})`).all().filter((c) => c.hidden !== 1)
    const points = new Map(reader.prepare(`PRAGMA foreign_key_list(${q(t.name)})`).all().map((f) => [f.from, `${f.table}${f.to ? `.${f.to}` : ''}`]))
    const columns = about.map((c) => ({ name: c.name, type: c.type.toLowerCase() || null, key: c.pk > 0, needed: Boolean(c.notnull), fixed: c.hidden > 1, start: c.dflt_value, to: points.get(c.name) || null }))
    // What tells its rows apart: SQLite's own number for each, or its key.
    const names = new Set(columns.map((c) => c.name.toLowerCase()))
    const own = ['rowid', '_rowid_', 'oid'].find((n) => !names.has(n))
    const key = t.type !== 'table' ? null : !t.wr && own ? [own] : columns.filter((c) => c.key).map((c) => c.name)
    shapes.set(t.name, { columns, key: key?.length ? key : null, own: !t.wr && own })
    return { name: t.name, view: t.type === 'view', columns, writable: Boolean(write && key?.length) }
  })
}
const shape = (table) => { if (!shapes.has(table)) tables(); const s = shapes.get(table); if (!s) throw new Error($t('The table {table} no longer exists.', { table })); return s }

// A value, for the window: { big } a whole number too long for JavaScript,
// { bytes } data that isn't text, { long, of } the start of a long text.
function out (v) {
  if (typeof v === 'bigint') return v >= Number.MIN_SAFE_INTEGER && v <= Number.MAX_SAFE_INTEGER ? Number(v) : { big: String(v) }
  if (v instanceof Uint8Array) return { bytes: v.length }
  if (typeof v === 'string' && v.length > LONG) return { long: v.slice(0, LONG), of: v.length }
  return v
}
function prepare (db, sql) {
  const s = db.prepare(sql)
  s.setReadBigInts(true)
  return s
}
const values = (row, names) => names.map((n) => row[n])

function where (s, find) {
  if (!find) return ['', []]
  const like = `%${String(find).replace(/[\\%_]/g, '\\$&')}%`
  return [` WHERE ${s.columns.map((c) => `CAST(${q(c.name)} AS TEXT) LIKE ? ESCAPE '\\'`).join(' OR ')}`, s.columns.map(() => like)]
}

function rows ({ table, from = 0, most = 200, sort = null, find = '' }) {
  const s = shape(table)
  const names = s.columns.map((c, i) => `c${i}`)
  const keys = (s.key || []).map((_k, i) => `k${i}`)
  const [cond, args] = where(s, find)
  const order = sort && s.columns.some((c) => c.name === sort.name) ? ` ORDER BY ${q(sort.name)}${sort.down ? ' DESC' : ''}${s.key ? `, ${s.key.map(keyName(s)).join(', ')}` : ''}` : ''
  const found = prepare(reader, `SELECT ${[...(s.key || []).map((k, i) => `${keyName(s)(k)} AS k${i}`), ...s.columns.map((c, i) => `${q(c.name)} AS c${i}`)].join(', ')} FROM ${q(table)}${cond}${order} LIMIT ? OFFSET ?`).all(...args, most, from)
  return found.map((r) => ({ key: s.key && values(r, keys).map(out), cells: values(r, names).map(out) }))
}
const keyName = (s) => (k) => (k === s.own ? k : q(k))
function count ({ table, find = '' }) {
  const [cond, args] = where(shape(table), find)
  return reader.prepare(`SELECT count(*) AS n FROM ${q(table)}${cond}`).get(...args).n
}

const back = (v) => (v && typeof v === 'object' && 'big' in v ? BigInt(v.big) : v)
const at = (s) => s.key.map((k) => `${keyName(s)(k)} IS ?`).join(' AND ')

// All of one value.
function value ({ table, key, column }) {
  const s = shape(table)
  const r = prepare(reader, `SELECT ${q(column)} AS v FROM ${q(table)} WHERE ${at(s)}`).get(...key.map(back))
  if (!r) throw new Error($t('This row no longer exists.'))
  return typeof r.v === 'string' ? r.v : out(r.v)
}

// The shape of what's in each column.
function describe ({ table }) {
  const s = shape(table)
  const found = prepare(reader, `SELECT ${s.columns.map((c, i) => `${q(c.name)} AS c${i}`).join(', ')} FROM ${q(table)} LIMIT ${DESCRIBED}`).all()
  const t = finish({ name: table, columns: s.columns.map((c, i) => ({ name: c.name, type: c.type, values: found.map((r) => (typeof r[`c${i}`] === 'bigint' ? Number(r[`c${i}`]) : r[`c${i}`])) })) })
  return { read: found.length, columns: t.columns }
}

// A question in SQL: its answer, and no way to change anything. whole:
// long texts in full.
function ask ({ sql, most = 5000, whole = false }) {
  let s
  try {
    s = prepare(reader, sql)
    const columns = s.columns().map((c) => c.name)
    if (!columns.length) throw new Error($t('Queries here are read-only. To change rows, edit them in their table.'))
    // (Two columns may have the same name.)
    const lists = Boolean(s.setReturnArrays)
    if (lists) s.setReturnArrays(true)
    const found = []
    let more = false
    for (const r of s.iterate()) {
      if (found.length === most) { more = true; break }
      found.push((lists ? r : Object.values(r)).map((v) => (whole && typeof v === 'string' ? v : out(v))))
    }
    return { columns, rows: found, more }
  } catch (err) {
    if (/readonly|attempt to write/.test(err.message)) throw new Error($t('Queries here are read-only. To change rows, edit them in their table.'))
    throw plain(err)
  }
}

// ---- changing it -----------------------------------------------------------------

const done = []
const undone = []
async function change (fn) {
  if (!write) throw new Error($t('This copy is read-only.'))
  if (!writer) {
    try { writer = connect({}) } catch (err) { throw plain(err) }
    // What it was before today's changes, whatever other programs have
    // waiting beside it.
    if (workerData.keepTo) { await backup(reader, workerData.keepTo); parentPort.postMessage({ kept: true }) }
  }
  try { return fn() } catch (err) { throw /[’]/.test(err.message) ? err : plain(err) }
}
function together (fn) {
  writer.exec('BEGIN IMMEDIATE')
  try { const r = fn(); writer.exec('COMMIT'); return r } catch (err) { writer.exec('ROLLBACK'); throw err }
}
function did (step) {
  done.push(step)
  if (done.length > MAX_UNDO) done.shift()
  undone.length = 0
}

const put = (table, key, column, v) => {
  const s = shape(table)
  const r = writer.prepare(`UPDATE ${q(table)} SET ${q(column)} = ? WHERE ${at(s)}`).run(v, ...key)
  if (!Number(r.changes)) throw new Error($t('This row no longer exists.'))
}
// (Where a column is part of the key, changing it changes the key.)
const moved = (table, key, column, v) => { const s = shape(table); return key.map((k, i) => (s.key[i] === column || (s.key[i] === s.own && s.columns.some((c) => c.name === column && c.key && c.type === 'integer') && s.columns.filter((c) => c.key).length === 1) ? v : k)) }

function set ({ table, key, column, value: v }) {
  const s = shape(table)
  const c = s.columns.find((x) => x.name === column)
  if (!c || c.fixed) throw new Error($t('This column is computed from others.'))
  const k = key.map(back)
  const was = prepare(writer, `SELECT ${q(column)} AS v FROM ${q(table)} WHERE ${at(s)}`).get(...k)
  if (!was) throw new Error($t('This row no longer exists.'))
  // A column that doesn't say what it holds keeps the kind it held.
  const typed = typeof v === 'string' && !/char|clob|text/.test(c.type || '') && /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(v.trim()) && typeof was.v !== 'string'
  const next = typed ? (/^-?\d+$/.test(v.trim()) ? BigInt(v.trim()) : Number(v)) : v
  put(table, k, column, next)
  const now = moved(table, k, column, next)
  const said = prepare(writer, `SELECT ${q(column)} AS v FROM ${q(table)} WHERE ${at(s)}`).get(...now).v
  did({ table, undo: () => put(table, now, column, was.v), redo: () => put(table, k, column, next) })
  return { key: now.map(out), value: out(said) }
}

const wholeRow = (table, key) => {
  const s = shape(table)
  const names = [...(s.own ? [s.own] : []), ...s.columns.filter((c) => !c.fixed).map((c) => c.name)]
  const r = prepare(writer, `SELECT ${names.map((n, i) => `${n === s.own ? n : q(n)} AS c${i}`).join(', ')} FROM ${q(table)} WHERE ${at(s)}`).get(...key)
  if (!r) throw new Error($t('This row no longer exists.'))
  return { names, cells: names.map((_n, i) => r[`c${i}`]) }
}
const putBack = (table, { names, cells }) => { const s = shape(table); writer.prepare(`INSERT INTO ${q(table)} (${names.map((n) => (n === s.own ? n : q(n))).join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(...cells) }
const drop = (table, key) => writer.prepare(`DELETE FROM ${q(table)} WHERE ${at(shape(table))}`).run(...key)

function add ({ table }) {
  const s = shape(table)
  // What can't be left empty starts as nothing much.
  const needed = s.columns.filter((c) => c.needed && c.start == null && !c.fixed && !(c.key && c.type === 'integer'))
  const sql = needed.length ? `INSERT INTO ${q(table)} (${needed.map((c) => q(c.name)).join(', ')}) VALUES (${needed.map((c) => (/int|real|floa|doub|num|dec|bool/.test(c.type || '') ? '0' : '\'\'')).join(', ')})` : `INSERT INTO ${q(table)} DEFAULT VALUES`
  const id = writer.prepare(sql).run().lastInsertRowid
  const key = s.own ? [BigInt(id)] : needed.filter((c) => c.key).map((c) => (/int|real|floa|doub|num|dec|bool/.test(c.type || '') ? 0 : ''))
  const row = wholeRow(table, key)
  did({ table, undo: () => drop(table, key), redo: () => putBack(table, row) })
  return { key: key.map(out) }
}

function remove ({ table, keys }) {
  const all = keys.map((k) => k.map(back))
  const gone = together(() => all.map((k) => { const row = wholeRow(table, k); drop(table, k); return row }))
  did({ table, undo: () => together(() => gone.forEach((r) => putBack(table, r))), redo: () => together(() => all.forEach((k) => drop(table, k))) })
}

function step (from, to, which) {
  const last = from.pop()
  if (!last) return null
  try { last[which]() } catch (err) { from.push(last); throw err }
  to.push(last)
  return { table: last.table }
}

const CAN = {
  tables,
  rows,
  count,
  value,
  describe,
  ask,
  version: () => reader.prepare('PRAGMA data_version').get().data_version,
  set: (a) => change(() => set(a)),
  add: (a) => change(() => add(a)),
  remove: (a) => change(() => remove(a)),
  undo: () => change(() => step(done, undone, 'undo')),
  redo: () => change(() => step(undone, done, 'redo'))
}

parentPort.on('message', async ({ id, what, args }) => {
  if (what === 'close') { writer?.close(); reader.close(); parentPort.postMessage({ id, result: null }); return }
  try {
    if (!Object.hasOwn(CAN, what)) throw new Error($t('This operation isn’t supported.'))
    parentPort.postMessage({ id, result: await CAN[what](args || {}) })
  } catch (err) { parentPort.postMessage({ id, error: err?.message || $t('This database couldn’t be read.') }) }
})
