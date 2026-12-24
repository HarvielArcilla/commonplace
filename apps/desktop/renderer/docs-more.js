// commonDocs with other files: comparing a document with another version of
// it, and filling letters from a table (mail merge).

import * as Y from 'yjs'
import { CONTENT_FIELD } from '@commonplace/docs'
import { suggestionList, withoutSuggestions } from '@commonplace/docs/editor'
import { settled, differences, suggestDifferences } from '@commonplace/docs/compare'
import { fieldsIn, fill } from '@commonplace/docs/merge'
import { readPage } from '@commonplace/docs/page'
import { sheetList, readSheet } from '@commonplace/sheets/model'
import { el, dialog, toast, plural, cleanError, selectField } from './ui.js'
import { state, cp } from './state.js'
import { recordMySuggestions } from './comments-view.js'

const THERE = 'computer'

// How near two titles are, so other versions of a file come first.
const near = (a, b) => { const [x, y] = [a, b].map((t) => new Set((t || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])); return [...x].filter((w) => y.has(w)).length / Math.max(1, x.size, y.size) }

// Asks which file: one in the Drive, or one on this computer. Returns
// { name, ydoc } or null.
async function otherFile (o, { title, body, what, kinds, confirm }) {
  const files = state.files.filter((f) => f.docId !== o.docId && kinds.includes(f.kind) && !f.trashedAt).map((f) => [what === 'document' ? near(f.title, document.querySelector('#doc-title').value) : 0, f]).sort(([x, a], [y, b]) => y - x || (b.lastChangeAt || 0) - (a.lastChangeAt || 0)).map(([, f]) => f).slice(0, 200)
  let docId = THERE
  if (files.length) {
    const res = await dialog({
      title,
      body,
      fields: [selectField({ label: what === 'table' ? 'Spreadsheet' : 'Document', name: 'file', value: files[0].docId, options: [...files.map((f) => ({ value: f.docId, label: f.title || 'Untitled' })), { value: THERE, label: 'A file on this computer…' }] })],
      confirm
    })
    if (res?.action !== 'confirm') return null
    docId = res.data.file
  }
  const other = docId === THERE ? await cp.pickOther(what) : { name: files.find((f) => f.docId === docId).title || 'Untitled', state: await cp.docState(docId) }
  if (!other) return null
  const ydoc = new Y.Doc()
  Y.applyUpdate(ydoc, other.state)
  return { name: other.name, ydoc }
}

// ---- comparing ---------------------------------------------------------------------------

export async function compareWith (o) {
  if (suggestionList(o.editor).length) { toast('Accept or reject the suggestions here first, so the differences don’t get mixed up with them.'); return }
  try {
    const other = await otherFile(o, { title: 'Compare', body: 'What’s different in the other document comes in here as suggestions, to accept or reject one by one.', what: 'document', kinds: ['markdown', 'paged', 'docs'], confirm: 'Compare' })
    if (!other || state.open !== o) return
    const { state: now, schema } = o.editor
    const next = settled(other.ydoc.getXmlFragment(CONTENT_FIELD), schema)
    const ids = new Set()
    const newId = () => { const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join(''); ids.add(id); return id }
    const changes = differences(now.doc, next, newId)
    other.ydoc.destroy()
    if (!changes.length) { toast(`This says the same as ${other.name}.`); return }
    o.editor.view.dispatch(suggestDifferences(o.editor.state, changes))
    const made = new Set(changes.map((c) => c.id))
    recordMySuggestions(o, [...made])
    toast(`${plural(made.size, 'difference')} from ${other.name}, as suggestions`)
    if (document.querySelector('[data-action="comments"]').getAttribute('aria-pressed') !== 'true') document.querySelector('[data-action="comments"]').click()
  } catch (err) { toast(cleanError(err)) }
}

// ---- mail merge --------------------------------------------------------------------------

// A sheet's rows, by the headings in its first one.
function rowsOf (ydoc) {
  const sheet = readSheet(ydoc, sheetList(ydoc)[0].id)
  const cells = new Map()
  let last = 0
  for (const [r, c] of sheet.filled()) { const text = sheet.get(r, c)?.text; if (text) { cells.set(`${r}:${c}`, text); last = Math.max(last, r) } }
  const heads = sheet.cols.map((_, c) => [c, cells.get(`0:${c}`)?.trim()]).filter(([, h]) => h)
  const rows = []
  for (let r = 1; r <= last; r++) {
    const row = Object.fromEntries(heads.map(([c, h]) => [h, cells.get(`${r}:${c}`) || '']))
    if (Object.values(row).some(Boolean)) rows.push(row)
  }
  return { heads: [...new Set(heads.map(([, h]) => h))], rows }
}

const words = (json) => (json.type === 'text' ? json.text : (json.content || []).map(words).join(['doc', 'bulletList', 'orderedList', 'taskList'].includes(json.type) ? '\n' : ''))

export async function mailMerge (o) {
  try {
    const table = await otherFile(o, { title: 'Mail merge', body: 'A letter for each row of a spreadsheet. Its first row says what’s in each column.', what: 'table', kinds: ['sheet'], confirm: 'Next' })
    if (!table || state.open !== o) return
    const { heads, rows } = rowsOf(table.ydoc)
    table.ydoc.destroy()
    if (!heads.length || !rows.length) { toast(`${table.name} needs headings in its first row, and rows under them.`); return }
    const preview = el('pre', { class: 'merge-preview' })
    const missing = el('p', { class: 'fineprint-plain' })
    const draw = () => {
      const json = withoutSuggestions(o.editor)
      const used = fieldsIn(json)
      const known = new Set(heads.map((h) => h.toLowerCase()))
      const lost = used.filter((f) => !known.has(f.toLowerCase()))
      preview.textContent = words(fill(json, rows[0])).slice(0, 700)
      missing.textContent = lost.length ? `No column is called ${lost.join(', ')}, so ${lost.length === 1 ? 'that stays' : 'those stay'} as written.` : used.length ? '' : 'Choose a column to put it where your cursor is.'
    }
    const add = (h) => el('button', { type: 'button', class: 'btn btn-small', onclick: () => { o.editor.chain().insertContent({ type: 'text', text: `{{${h}}}` }).run(); draw() } }, h)
    draw()
    const res = await dialog({
      title: `${plural(rows.length, 'letter')} from ${table.name}`,
      wide: true,
      fields: [
        o.editor.isEditable ? el('div', { class: 'merge-fields' }, ...heads.slice(0, 40).map(add)) : null,
        missing,
        el('p', { class: 'field' }, 'The first one'),
        preview,
        selectField({ label: 'Make', name: 'as', value: 'one', options: [{ value: 'one', label: 'One Word file, each letter on a new page' }, { value: 'each', label: 'A Word file for each' }] }),
        selectField({ label: 'Name each file by', name: 'named', value: heads[0], options: heads.map((h) => ({ value: h, label: h })) })
      ].filter(Boolean),
      confirm: 'Make them'
    })
    if (res?.action !== 'confirm') return
    const made = await cp.makeLetters({ json: withoutSuggestions(o.editor), rows, setup: readPage(o.ydoc), title: document.querySelector('#doc-title').value.replace(/\.\w{2,5}$/, '') || 'Letter', named: res.data.named }, res.data.as === 'each', o.docId)
    if (made) toast(made)
  } catch (err) { toast(cleanError(err)) }
}
