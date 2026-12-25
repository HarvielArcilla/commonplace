// A table's values given as words, by column name: from an AI (ai/) and from
// automations (automations.js).

import { TYPES, fromText, namesOf } from '@commonplace/tables/model'
import { library } from '@commonplace/tables/values'

// A file's tables, with those in other files here that its links go to.
export const tablesOf = (drive, docId) => library((id) => { const f = drive.describe(id); return f?.kind === 'table' && !f.trashedAt && f.mayTake !== false ? drive.getDoc(id)?.ydoc || null : null }).of(docId)

// Something that can't be done as asked, said so whoever asked can fix it.
export class Refused extends Error {}

// given: { 'Column': 'words' }. people: { userId: name }, who a person's
// column may name; beside: the file read with those its links go to
// (tablesOf, below). Returns [[field, value]]; nothing's changed.
export function valuesFrom (ydoc, t, given, people = {}, beside = null) {
  const out = []
  for (const [name, v] of Object.entries(given || {})) {
    const f = t.fields.find((x) => x.name.toLowerCase() === name.toLowerCase())
    if (!f) throw new Refused(`${t.name} has no column called “${name}”. It has: ${t.fields.map((x) => x.name).join(', ')}.`)
    if (TYPES[f.type].made) throw new Refused(`“${f.name}” is worked out, so it can’t be set.`)
    if (f.type === 'file') throw new Refused(`“${f.name}” holds files, which can’t be set from here.`)
    if (v == null || v === '' || v === false) { out.push([f, null]); continue }
    const s = Array.isArray(v) ? v.join(', ') : v === true ? 'yes' : String(v)
    if (f.type === 'back' && f.file) throw new Refused(`“${f.name}” is set in the other file, where the link is.`)
    const at = f.type === 'link' && f.file ? beside?.there(f) : null
    if (f.type === 'link' && f.file && !at) throw new Refused(`“${f.name}” links to a file that isn’t on this computer.`)
    const names = at ? new Map(at.r.records(f.table).map((x) => { const name = at.r.name(f.table, x) || 'Untitled'; return [name.toLowerCase(), { id: x.id, name }] })) : ['link', 'back'].includes(f.type) ? namesOf(ydoc, f.table) : null
    const who = f.type === 'person' ? new Map(Object.entries(people).map(([id, n]) => [n.toLowerCase(), { id, name: n }])) : null
    const missing = []
    const find = (n) => { const x = names?.get(n.toLowerCase()) || who?.get(n.toLowerCase()) || null; if (!x) missing.push(n); return x }
    const value = fromText(f.type === 'back' ? { ...f, type: 'link' } : f, s, find)
    if (missing.length) throw new Refused(`“${missing[0]}” isn’t ${who ? 'someone with this file' : 'a record there'}, so “${f.name}” can’t be set to it.`)
    if (value == null) throw new Refused(`“${s}” doesn’t fit “${f.name}”, which is ${TYPES[f.type].name.toLowerCase()}${f.options ? ` (${f.options.map((o) => o.name).join(', ')})` : ''}.`)
    out.push([f, value])
  }
  return out
}
