// A Notion database, from its .csv, as a table: columns that point at other
// pages ("Launch (Launch%20ab12.md)") or files open them, and each record
// has its own page, when there's anything on it.

import { $t } from '@commonplace/words'
import { addField, setCell, optionsFrom, readFields, readRecord, fromText, asText } from './model.js'
import { guessField, importTableCsv } from './csv.js'

const POINTS = /(.+?) \(((?:[^()]|\([^()]*\))+?\.(?:md|csv))\)(?:,\s*|$)/g
const decode = (s) => { try { return decodeURIComponent(s) } catch { return s } }

// find(path): { id, name } of a file that came too, or null. pageOf(name):
// the same for a record's own page. Returns { records, links }.
export function importNotionTable (ydoc, csv, { name, find = () => null, pageOf = () => null }) {
  let links = 0
  const pointing = new Map() // column -> how to read it
  const parts = (v) => [...String(v || '').matchAll(POINTS)].map((m) => ({ name: m[1].trim(), to: find(decode(m[2])) }))
  const fieldFor = (n, values) => {
    const some = values.map((v) => String(v ?? '').trim()).filter(Boolean)
    if (some.length && some.every((v) => v.replace(POINTS, '') === '')) {
      const all = some.flatMap(parts)
      if (all.every((p) => p.to)) { pointing.set(n, (v) => { const x = parts(v).map((p) => p.to); links += x.length; return x.length ? x : null }); return { name: n, type: 'file' } }
      const options = optionsFrom([...new Set(all.map((p) => p.name))])
      if (options.length <= 100) { pointing.set(n, (v) => { const x = parts(v).map((p) => options.find((o) => o.name === p.name)?.id).filter(Boolean); return x.length ? [...new Set(x)] : null }); return { name: n, type: 'choices', options } }
      pointing.set(n, (v) => parts(v).map((p) => p.name).join(', ') || null)
      return { name: n, type: 'text' }
    }
    const files = (v) => v.split(/,\s*/).map((p) => find(decode(p)))
    if (some.length && some.every((v) => /\.\w+$/.test(v) && files(v).every(Boolean))) { pointing.set(n, (v) => { const x = v ? files(v) : []; links += x.length; return x.length ? x : null }); return { name: n, type: 'file' } }
    return guessField(n, values)
  }
  const made = importTableCsv(ydoc, String(csv).replace(/^\uFEFF/, ''), { name, fieldFor, valueFor: (f, v) => (pointing.has(f.name) ? pointing.get(f.name)(String(v || '').trim()) : fromText(f, v)) })
  const [main] = readFields(ydoc, made.tableId)
  ydoc.transact(() => {
    let page = null
    for (const id of made.records) {
      const p = pageOf(asText(main, readRecord(ydoc, made.tableId, id)[main.id]))
      if (!p) continue
      page ||= addField(ydoc, made.tableId, { name: $t('Page'), type: 'file', after: main.id })
      setCell(ydoc, made.tableId, id, page, [p])
      links++
    }
  }, 'local')
  return { records: made.records.length, links }
}
