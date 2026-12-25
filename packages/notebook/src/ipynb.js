// Jupyter notebooks (.ipynb): read to be shown, opened to be edited and run,
// and saved back into the same file with only the cells that changed
// changed. What else a notebook keeps (tags, slideshow settings, its
// kernel) stays.

import { $t } from '@commonplace/words'
import { decodeFile, encodeFile } from '@commonplace/formats/text-file'
import { jsonSpans, jsonStyle } from '@commonplace/formats/json-spans'
import { splice } from '@commonplace/formats/odf'
import { changedRecords } from '@commonplace/core/records'
import { takeCells } from './align.js'
import { CELLS, NOTEBOOK, allCells, language, ordered } from './model.js'
import { joined, imageIn, outputsOf } from './outputs.js'

const DAMAGED = $t('This notebook couldn’t be read. It may be damaged, or contain unresolved merge conflicts.')
const parse = (text) => { try { return JSON.parse(text) } catch { throw new Error(DAMAGED) } }
const langOf = (nb) => String(nb.metadata?.language_info?.name || nb.metadata?.kernelspec?.language || nb.metadata?.language || 'python').toLowerCase()
const picturesOf = (c) => (c.attachments ? Object.fromEntries(Object.entries(c.attachments).map(([k, v]) => [k, imageIn(v)?.src]).filter(([, v]) => v)) : null)

// A notebook to look at: { lang, kernel, cells: [{ type, source, count,
// outputs, hidden, folded, pictures }] }. Any version of it.
export function readNotebook (bytes) {
  const nb = parse(Buffer.from(bytes).toString('utf8'))
  // (Before 2015, cells were kept in worksheets, under other names.)
  const list = nb.cells || (nb.worksheets || []).flatMap((w) => w.cells || [])
  const cells = list.slice(0, 5000).map((c) => {
    const m = c.metadata || {}
    const type = c.cell_type === 'heading' ? 'markdown' : c.cell_type === 'markdown' || c.cell_type === 'code' ? c.cell_type : 'raw'
    const source = (c.cell_type === 'heading' ? `${'#'.repeat(c.level || 1)} ` : '') + joined(c.source ?? c.input).slice(0, 1000000)
    const out = { type, source, count: c.execution_count ?? c.prompt_number ?? null, outputs: type === 'code' ? outputsOf(c.outputs) : [] }
    if (m.jupyter?.source_hidden || m.collapsed_input || m.cellView === 'form') out.hidden = true
    if (m.jupyter?.outputs_hidden || m.collapsed === true) out.folded = true
    const pictures = picturesOf(c)
    if (pictures) out.pictures = pictures
    return out
  })
  return { lang: langOf(nb), kernel: nb.metadata?.kernelspec?.display_name || null, cells }
}

// Whether it's of the kind that can be edited (every one since 2015).
export function editable (bytes) {
  try { const nb = JSON.parse(Buffer.from(bytes).toString('utf8')); return nb.nbformat >= 4 && Array.isArray(nb.cells) } catch { return false }
}

function take (ydoc, bytes) {
  const nb = parse(decodeFile(bytes).text)
  if (!Array.isArray(nb.cells)) throw new Error($t('This notebook uses a format from before 2015. Open it in Jupyter and save it to edit it here.'))
  const cells = nb.cells.map((c) => {
    const type = ['code', 'markdown'].includes(c.cell_type) ? c.cell_type : 'raw'
    const pictures = picturesOf(c)
    return { id: c.id, type, text: joined(c.source), outputs: type === 'code' ? c.outputs || [] : [], count: type === 'code' ? c.execution_count ?? null : null, ...(pictures ? { pictures } : {}) }
  })
  ydoc.transact(() => {
    takeCells(ydoc, cells)
    const about = ydoc.getMap(NOTEBOOK)
    for (const [k, v] of [['lang', langOf(nb)], ['kernel', nb.metadata?.kernelspec?.display_name || null]]) if (about.get(k) !== v) about.set(k, v)
  })
}
export async function openIpynb (ydoc, bytes) { take(ydoc, bytes); return { left: [] } }
export async function updateFromIpynb (ydoc, bytes) { take(ydoc, bytes) }

const inLines = (s) => (s ? s.split(/(?<=\n)/) : [])
const fresh = (c, id) => ({ cell_type: c.type, ...(c.type === 'code' ? { execution_count: c.count } : {}), ...(id ? { id } : {}), metadata: {}, ...(c.type === 'code' ? { outputs: c.outputs } : {}), source: inLines(c.text) })

// (The document's cells, as these bytes gave it, are the file's in order.)
export async function saveIpynb (bytes, base, now) {
  const was = allCells(base)
  const next = allCells(now)
  const { gone, fresh: added, changed } = changedRecords(base.getMap(CELLS), now.getMap(CELLS))
  const moved = next.filter((c) => base.getMap(CELLS).has(c.id)).map((c) => c.id).join() !== was.filter((c) => !gone.includes(c.id)).map((c) => c.id).join()
  const fields = new Map(changed.map((c) => [c.id, c.fields.filter((f) => f !== 'z')]).filter(([, f]) => f.length))
  const lang = language(now)
  const spoken = lang !== language(base)
  if (!gone.length && !added.length && !fields.size && !moved && !spoken) return bytes
  const { text, like } = decodeFile(bytes)
  const nb = parse(text)
  const top = jsonSpans(text)
  const list = top.keys.get('cells')
  const style = jsonStyle(text)
  const named = nb.nbformat > 4 || nb.nbformat_minor >= 5
  const at = new Map(was.map((c, i) => [c.id, i]))
  const cells = next.map((c) => {
    const i = at.get(c.id)
    if (i === undefined) return style.write(ordered(fresh(c, named && c.id)), 2)
    const span = list.items[i]
    const f = fields.get(c.id)
    if (!f) return text.slice(span.from, span.to)
    const cell = nb.cells[i]
    if (f.includes('type')) {
      const { outputs, execution_count: _count, attachments, source: _source, ...rest } = cell
      return style.write(ordered({ ...rest, ...(attachments && c.type === 'markdown' ? { attachments } : {}), cell_type: c.type, ...(c.type === 'code' ? { execution_count: c.count, outputs: c.outputs } : {}), source: inLines(c.text) }), 2)
    }
    const put = { ...(f.includes('text') ? { source: typeof cell.source === 'string' ? c.text : inLines(c.text) } : {}), ...(c.type === 'code' && f.includes('outputs') ? { outputs: c.outputs } : {}), ...(c.type === 'code' && f.includes('count') ? { execution_count: c.count } : {}) }
    if (Object.keys(put).some((k) => !span.keys.has(k))) return style.write(ordered({ ...cell, ...put }), 2)
    return splice(text, Object.entries(put).map(([k, v]) => ({ from: span.keys.get(k).from, to: span.keys.get(k).to, text: style.write(v, 3) })), span.from, span.to)
  })
  const [first, second] = list.items
  const gap = first && second ? text.slice(first.to, second.from) : style.indent ? `,\n${style.indent.repeat(2)}` : ', '
  const before = first ? text.slice(list.from, first.from) : style.indent ? `[\n${style.indent.repeat(2)}` : '['
  const after = first ? text.slice(list.items.at(-1).to, list.to) : style.indent ? `\n${style.indent}]` : ']'
  const about = top.keys.get('metadata')
  return encodeFile(splice(text, [
    { from: list.from, to: list.to, text: cells.length ? before + cells.join(gap) + after : '[]' },
    ...(spoken && about ? [{ from: about.from, to: about.to, text: style.write({ ...nb.metadata, ...speaks(lang) }, 1) }] : [])
  ]), like)
}

// What says a notebook's language.
const KERNELS = { python: { display_name: 'Python 3', language: 'python', name: 'python3' }, r: { display_name: 'R', language: 'R', name: 'ir' }, octave: { display_name: $t('Octave'), language: 'octave', name: 'octave' } }
const speaks = (lang) => ({ ...(KERNELS[lang] ? { kernelspec: KERNELS[lang] } : {}), language_info: { name: lang === 'r' ? 'R' : lang } })
// A notebook as a new file.
export function exportIpynb (ydoc) {
  const cells = allCells(ydoc).map((c) => fresh(c, c.id.replace(/[^\w-]/g, '-').slice(0, 64)))
  return JSON.stringify(ordered({ cells, metadata: speaks(language(ydoc)), nbformat: 4, nbformat_minor: 5 }), null, 1) + '\n'
}
