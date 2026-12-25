// Other files a document works with: one it's compared with, or a table its
// letters are filled from. Read as documents, and never changed.

import { $t, locale } from '@commonplace/words'
import fs from 'node:fs/promises'
import path from 'node:path'
import * as Y from 'yjs'
import { applyMarkdown } from '@commonplace/docs/markdown-in'
import { importCsv } from '@commonplace/sheets/convert'
import { exportDocx } from '@commonplace/docs/convert'
import { fill, together } from '@commonplace/docs/merge'
import { packFor, MAX_PACK_BYTES } from './local-packs.js'

const DOCUMENTS = { name: $t('Documents'), kind: 'paged', extensions: ['docx', 'docm', 'dotx', 'dotm', 'odt', 'ott', 'md', 'markdown'] }
const TABLES = { name: $t('Spreadsheets'), kind: 'sheet', extensions: ['xlsx', 'xlsm', 'ods', 'csv', 'tsv'] }
export const KINDS = { document: DOCUMENTS, table: TABLES }
const MOST_LETTERS = 2000

// A file on this computer as a document's state.
export async function readOther (file, what) {
  const ext = path.extname(file).slice(1).toLowerCase()
  if (!KINDS[what]?.extensions.includes(ext)) throw new Error($t('commonplace can’t read this type of file here.'))
  const bytes = await fs.readFile(file)
  if (bytes.length > MAX_PACK_BYTES) throw new Error($t('This file is too large to read here.'))
  const name = path.basename(file)
  const pack = packFor(ext)
  if (pack) return { name, state: (await pack.open(bytes, null)).state }
  const ydoc = new Y.Doc()
  if (what === 'table') importCsv(ydoc, bytes.toString('utf8')); else applyMarkdown(ydoc, bytes.toString('utf8'))
  return { name, state: Y.encodeStateAsUpdate(ydoc) }
}

// Letters as one Word file (its bytes), or one each in a folder. rows:
// [{ column: text }]; named: which column names each file.
export async function letters ({ json, rows, setup, look, title }) {
  return exportDocx(together(checked(rows).map((r) => fill(json, r))), setup, { title, look })
}

export async function letterFiles ({ json, rows, setup, look, title, named }, dir) {
  let n = 0
  for (const r of checked(rows)) {
    n++
    const base = `${title} - ${String((named && r[named]) || n).trim() || n}`.replace(/[/\\:*?"<>|\p{Cc}]+/gu, '-').slice(0, 120)
    const bytes = await exportDocx(fill(json, r), setup, { title: base, look })
    for (let i = 1; ; i++) {
      try { await fs.writeFile(path.join(dir, `${base}${i > 1 ? ` (${i})` : ''}.docx`), bytes, { flag: 'wx' }); break } catch (err) { if (err.code !== 'EEXIST') throw err }
    }
  }
  return n
}

function checked (rows) {
  if (!Array.isArray(rows) || !rows.length) throw new Error($t('There are no rows to create letters from.'))
  if (rows.length > MOST_LETTERS) throw new Error($t('This exceeds the limit of {MOSTLETTERS} letters. Use part of the table at a time.', { MOSTLETTERS: MOST_LETTERS.toLocaleString(locale()) }))
  return rows
}
