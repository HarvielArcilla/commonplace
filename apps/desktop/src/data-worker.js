// Reads one data file, in a thread of its own (see viewTables
// in viewers.js), and gives back its tables ready to show, or one of them
// as rows for a spreadsheet. Nothing in a file is ever run.

import { $t } from '@commonplace/words'
import { parentPort, workerData } from 'node:worker_threads'
import { readData, finish } from '@commonplace/formats/data'
import { cell } from '@commonplace/formats/data/table'

// One of them as rows of plain values, its names first, for a spreadsheet.
function tableRows (t, most) {
  const read = Math.max(0, ...t.columns.map((c) => c.values.length))
  const n = Math.min(read, most)
  const days = t.columns.map((c) => Array.from(c.values).every((v) => !(v instanceof Date) || +v % 86400000 === 0))
  return { rows: [t.columns.map((c) => c.name), ...Array.from({ length: n }, (_, i) => t.columns.map((c, k) => cell(c.values[i], days[k])))], cut: t.total > n ? n : 0 }
}

const { bytes, ext, index, rows, cells } = workerData
try {
  const tables = await readData(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), ext)
  if (index == null) parentPort.postMessage({ result: { tables: tables.map(finish) } })
  else {
    const t = tables[index]
    if (!t?.columns.length) throw new Error($t('This table contains nothing to copy.'))
    parentPort.postMessage({ result: { name: t.name, ...tableRows(t, Math.min(rows, Math.floor(cells / t.columns.length))) } })
  }
} catch (err) {
  parentPort.postMessage({ error: err?.message || $t('This file couldn’t be read. It may be damaged.') })
}
