// Reads one data file or database, in a thread of its own (see viewTables
// in viewers.js), and gives back its tables ready to show, or one of them
// as rows for a spreadsheet. Nothing in a file is ever run.

import { parentPort, workerData } from 'node:worker_threads'
import { createRequire } from 'node:module'
import { readData, finish } from '@commonplace/formats/data'
import { cell } from '@commonplace/formats/data/table'

const require = createRequire(import.meta.url)
const MAX_TABLES = 50 // of a database
const MAX_DB_ROWS = 20000 // read of each

let sqlJs = null
async function sqlite () {
  if (!sqlJs) sqlJs = await require('sql.js')()
  return sqlJs
}

// The tables in a data file, as read: columns of values (see
// @commonplace/formats/data).
async function readTables (bytes, ext) {
  if (!/^(sqlite3?|db)$/.test(ext)) return readData(bytes, ext)
  if (!bytes.subarray(0, 16).toString('latin1').startsWith('SQLite format 3')) throw new Error('This isn’t a SQLite database.')
  const SQL = await sqlite()
  const db = new SQL.Database(new Uint8Array(bytes))
  try {
    const names = (db.exec("SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY name")[0]?.values || []).map((v) => v[0])
    return names.slice(0, MAX_TABLES).map((name) => {
      const q = `"${String(name).replace(/"/g, '""')}"`
      const total = db.exec(`SELECT COUNT(*) FROM ${q}`)[0]?.values[0][0] ?? 0
      const res = db.exec(`SELECT * FROM ${q} LIMIT ${MAX_DB_ROWS}`)[0]
      const info = db.exec(`PRAGMA table_info(${q})`)[0]?.values || []
      const types = new Map(info.map((v) => [v[1], String(v[2] || '').toLowerCase() || null]))
      return { name, columns: (res?.columns || info.map((v) => v[1])).map((c, i) => ({ name: c, type: types.get(c), values: (res?.values || []).map((r) => r[i]) })), total }
    })
  } finally {
    db.close()
  }
}

// One of them as rows of plain values, its names first, for a spreadsheet.
function tableRows (t, most) {
  const read = Math.max(0, ...t.columns.map((c) => c.values.length))
  const n = Math.min(read, most)
  const days = t.columns.map((c) => Array.from(c.values).every((v) => !(v instanceof Date) || +v % 86400000 === 0))
  return { rows: [t.columns.map((c) => c.name), ...Array.from({ length: n }, (_, i) => t.columns.map((c, k) => cell(c.values[i], days[k])))], cut: t.total > n ? n : 0 }
}

const { bytes, ext, index, rows, cells } = workerData
try {
  const tables = await readTables(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), ext)
  if (index == null) parentPort.postMessage({ result: { tables: tables.map(finish) } })
  else {
    const t = tables[index]
    if (!t?.columns.length) throw new Error('There’s nothing in this table to copy.')
    parentPort.postMessage({ result: { name: t.name, ...tableRows(t, Math.min(rows, Math.floor(cells / t.columns.length))) } })
  }
} catch (err) {
  parentPort.postMessage({ error: err?.message || 'This file couldn’t be read. It may be damaged.' })
}
