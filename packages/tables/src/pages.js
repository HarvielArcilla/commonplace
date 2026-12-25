// A record laid out as a page: an invoice, a letter, a card, a sheet of
// labels. Each table can have several; the same one is filled in for every
// record. No DOM code: a page is worked out as HTML, the same on the screen
// and in the PDF.
//
//   ydoc.getMap('tablePages')          '<page>.<field>' (core/fields.js):
//     table, name, order, size, landscape, margin (mm), face
//   ydoc.getMap('tablePages.blocks')   '<block>.<field>':
//     page, kind, order, half (beside the next half, on one line)
//     words    words, size: 's' | 'm' | 'l' | 'xl', align
//     fields   fields: [column]          each with its name before it
//     lines    link, cols: [column of the records linked to],
//              totals: [column of this one]
//     image    src (a data URL), width (mm), align
//     rule     nothing more
//
// In words, {f:<column>} is what a column says, and {f:<link>.<column>} what
// one of the record linked to does: ids, so renaming a column breaks
// nothing. People write and see {Client} and {Client.Address}.

import { $t } from '@commonplace/words'
import { drop, gather, inOrder, put, reorder } from '@commonplace/core/fields'
import { newId } from '@commonplace/core/ids'
import { isEmpty, text } from './values.js'

export const PAGES = 'tablePages'
export const BLOCKS = 'tablePages.blocks'

export const BLOCK_KINDS = { words: 'Words', fields: $t('Columns'), lines: $t('Linked records'), image: $t('Picture'), rule: $t('Line') }
export const TEXT_SIZES = { s: $t('Small'), m: $t('Plain paper'), l: $t('Large'), xl: $t('Title') }

// mm. (Labels: how many across and down, each one's size, where the first
// starts, and how far apart.)
export const PAPERS = {
  letter: { name: $t('Letter'), w: 215.9, h: 279.4 },
  a4: { name: 'A4', w: 210, h: 297 },
  a5: { name: 'A5', w: 148, h: 210 },
  halfletter: { name: $t('Half letter'), w: 139.7, h: 215.9 },
  receipt: { name: $t('Receipt, 80 mm wide'), w: 80, h: 200 },
  card: { name: $t('Index card, 5 × 3 in'), w: 127, h: 76.2 },
  5160: { name: $t('Labels: 30 on Letter (Avery 5160)'), w: 215.9, h: 279.4, labels: { across: 3, down: 10, w: 66.7, h: 25.4, x: 4.8, y: 12.7, dx: 69.9, dy: 25.4 } },
  5163: { name: $t('Labels: 10 on Letter (Avery 5163)'), w: 215.9, h: 279.4, labels: { across: 2, down: 5, w: 101.6, h: 50.8, x: 4, y: 12.7, dx: 106.4, dy: 50.8 } },
  L7160: { name: $t('Labels: 21 on A4 (Avery L7160)'), w: 210, h: 297, labels: { across: 3, down: 7, w: 63.5, h: 38.1, x: 7.2, y: 15.1, dx: 66, dy: 38.1 } },
  L7163: { name: $t('Labels: 14 on A4 (Avery L7163)'), w: 210, h: 297, labels: { across: 2, down: 7, w: 99.1, h: 38.1, x: 4.7, y: 15.1, dx: 101.6, dy: 38.1 } }
}

const within = (n, lo, hi, or) => (Number.isFinite(Number(n)) && n !== null && n !== '' ? Math.max(lo, Math.min(hi, Number(n))) : or)
const oneOf = (v, of, or) => (Object.hasOwn(of, v) ? v : or)
const ids = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 40) : [])
const say = (v, most) => String(v ?? '').slice(0, most)
const ALIGN = { left: 1, center: 1, right: 1 }

// ---- reading and changing ---------------------------------------------------------------

export function readPages (ydoc, tableId = null) {
  const out = []
  for (const [id, p] of gather(ydoc.getMap(PAGES), 'table')) {
    if (tableId && p.table !== tableId) continue
    out.push({ id, table: p.table, name: say(p.name, 80) || $t('Page'), order: Number(p.order) || 0, size: oneOf(p.size, PAPERS, 'letter'), landscape: p.landscape === true, margin: within(p.margin, 0, 60, 18), face: say(p.face, 80) || 'Source Serif 4' })
  }
  return inOrder(out)
}

export function readBlocks (ydoc, pageId) {
  const out = []
  for (const [id, b] of gather(ydoc.getMap(BLOCKS), 'kind')) {
    if (b.page !== pageId || !BLOCK_KINDS[b.kind]) continue
    out.push({
      id,
      kind: b.kind,
      order: Number(b.order) || 0,
      half: b.half === true,
      words: say(b.words, 20000),
      size: oneOf(b.size, TEXT_SIZES, 'm'),
      align: oneOf(b.align, ALIGN, 'left'),
      fields: ids(b.fields),
      link: typeof b.link === 'string' ? b.link : null,
      cols: ids(b.cols),
      totals: ids(b.totals),
      src: typeof b.src === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(b.src) ? b.src : null,
      width: within(b.width, 5, 200, 40)
    })
  }
  return inOrder(out)
}

const change = (ydoc, fn) => ydoc.transact(fn, 'local')
const last = (list) => (list.at(-1)?.order ?? 0) + 1

// blocks: [{ kind, … }], in order. Returns its id.
export function addPage (ydoc, tableId, { blocks = [], ...page } = {}) {
  const id = newId()
  change(ydoc, () => {
    put(ydoc.getMap(PAGES), id, { name: $t('Page'), ...page, order: last(readPages(ydoc, tableId)), table: tableId })
    blocks.forEach((b, i) => put(ydoc.getMap(BLOCKS), newId(), { ...b, page: id, order: i + 1 }))
  })
  return id
}
export const updatePage = (ydoc, id, patch) => change(ydoc, () => put(ydoc.getMap(PAGES), id, patch))
export function deletePage (ydoc, id) {
  change(ydoc, () => { for (const b of readBlocks(ydoc, id)) drop(ydoc.getMap(BLOCKS), b.id); drop(ydoc.getMap(PAGES), id) })
}
export function copyPage (ydoc, id) {
  const { id: _, order, table, name, ...page } = readPages(ydoc).find((p) => p.id === id) || {}
  return table ? addPage(ydoc, table, { ...page, name: `${name} copy`, blocks: readBlocks(ydoc, id).map(({ id: _b, order: _o, ...b }) => b) }) : null
}

export function addBlock (ydoc, pageId, block, before = null) {
  const id = newId()
  change(ydoc, () => {
    const all = readBlocks(ydoc, pageId)
    put(ydoc.getMap(BLOCKS), id, { ...block, page: pageId, order: last(all) })
    if (before) reorder(ydoc.getMap(BLOCKS), readBlocks(ydoc, pageId), id, before)
  })
  return id
}
export const updateBlock = (ydoc, id, patch) => change(ydoc, () => put(ydoc.getMap(BLOCKS), id, patch))
export const deleteBlock = (ydoc, id) => change(ydoc, () => drop(ydoc.getMap(BLOCKS), id))
export const moveBlock = (ydoc, pageId, id, before = null) => change(ydoc, () => reorder(ydoc.getMap(BLOCKS), readBlocks(ydoc, pageId), id, before))

// ---- a column's name in words ----------------------------------------------------------------

const REF = /\{f:([\w~-]+)(?:\.([\w~-]+))?\}/g
const byName = (t, name) => t?.fields.find((f) => f.name.toLowerCase() === name.trim().toLowerCase())

// "{Client.Address}" -> "{f:abc.def}", and back. What no column is called stays
// as it was typed. r: reader(ydoc).
export function storeWords (words, r, tableId) {
  return String(words).replace(/\{([^{}.]+)(?:\.([^{}]+))?\}/g, (all, a, b) => {
    const f = byName(r.table(tableId), a)
    if (!f) return all
    if (!b) return `{f:${f.id}}`
    const g = f.table && byName(r.table(f.table), b)
    return g ? `{f:${f.id}.${g.id}}` : all
  })
}
export function showWords (words, r, tableId) {
  return String(words).replace(REF, (_all, a, b) => {
    const f = r.field(tableId, a)
    const g = f && b ? r.field(f.table, b) : null
    return !f || (b && !g) ? '{?}' : b ? `{${f.name}.${g.name}}` : `{${f.name}}`
  })
}

// ---- a record on the page -----------------------------------------------------------------------

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

// What a column says about a record; through a link, about the first linked to.
function said (r, tableId, rec, a, b) {
  const f = r.field(tableId, a)
  if (!f) return ''
  const v = r.value(tableId, rec, f)
  if (!b) return text(f, v)
  const at = ['link', 'back'].includes(f.type) ? r.there(f) : null
  const there = at && Array.isArray(v) ? v.map((x) => at.r.record(f.table, x.id)).find(Boolean) : null
  const g = at?.r.field(f.table, b)
  return there && g ? text(g, at.r.value(f.table, there, g)) : ''
}

// Words with **bold**, *italic*, and # before a heading. A line that was only
// columns with nothing in them isn't there.
function wordsHtml (words, fill) {
  const out = []
  for (const line of words.split('\n')) {
    const had = /\{f:/.test(line)
    const full = esc(line).replace(REF, (_a, a, b) => esc(fill(a, b)).replace(/\n/g, '<br>'))
    if (had && !full.trim()) continue
    const heading = /^(#{1,3})\s+(.*)$/.exec(full)
    const styled = (heading ? heading[2] : full).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    out.push(heading ? `<strong class="rp-h${heading[1].length}">${styled}</strong>` : styled || '&nbsp;')
  }
  return out.join('<br>').replace(/(<\/strong>)<br>/g, '$1')
}

const RIGHT = new Set(['number', 'rating'])
const isRight = (f) => RIGHT.has(f.type) || (['formula', 'rollup'].includes(f.type) && f.how !== 'list' && f.format !== 'date')

function linesHtml (r, tableId, rec, b) {
  const link = r.field(tableId, b.link)
  if (!link) return '<p class="rp-none">Choose which records it lists.</p>'
  const at = r.there(link)
  if (!at) return '<p class="rp-none">These records are in a file that isn’t here.</p>'
  const there = at.table
  const cols = b.cols.map((id) => there.fields.find((f) => f.id === id)).filter(Boolean)
  const shown = cols.length ? cols : there.fields.filter((f) => f.type !== 'back').slice(0, 5)
  const linked = r.value(tableId, rec, link)
  const rows = (Array.isArray(linked) ? linked : []).map((x) => at.r.record(link.table, x.id)).filter(Boolean).sort((x, y) => (x['~order'] || 0) - (y['~order'] || 0))
  const cell = (tag, f, words) => `<${tag}${isRight(f) ? ' class="rp-num"' : ''}>${esc(words)}</${tag}>`
  const totals = b.totals.map((id) => r.field(tableId, id)).filter(Boolean).map((f, i, all) => `<tr class="rp-total${i === all.length - 1 ? ' rp-last' : ''}"><td colspan="${Math.max(1, shown.length - 1)}">${esc(f.name)}</td><td class="rp-num">${esc(text(f, r.value(tableId, rec, f)) || '–')}</td></tr>`)
  return `<table class="rp-lines"><thead><tr>${shown.map((f) => cell('th', f, f.name)).join('')}</tr></thead><tbody>${rows.map((x) => `<tr>${shown.map((f) => cell('td', f, text(f, at.r.value(link.table, x, f)))).join('')}</tr>`).join('')}</tbody>${totals.length ? `<tfoot>${totals.join('')}</tfoot>` : ''}</table>`
}

function blockHtml (r, tableId, rec, b) {
  if (b.kind === 'rule') return '<hr>'
  if (b.kind === 'image') return b.src ? `<img src="${b.src}" alt="" style="width:${b.width}mm">` : ''
  if (b.kind === 'lines') return linesHtml(r, tableId, rec, b)
  if (b.kind === 'words') return wordsHtml(b.words, (x, y) => said(r, tableId, rec, x, y))
  const some = b.fields.map((id) => r.field(tableId, id)).filter(Boolean).map((f) => [f, r.value(tableId, rec, f)]).filter(([, v]) => !isEmpty(v))
  return some.length ? `<dl>${some.map(([f, v]) => `<dt>${esc(f.name)}</dt><dd>${esc(text(f, v)).replace(/\n/g, '<br>')}</dd>`).join('')}</dl>` : ''
}

// One record's page, inside: its blocks, two halves on a line.
export function recordHtml (r, page, blocks, rec) {
  const out = []
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]
    const html = (x) => `<div class="rp-block rp-${x.kind} rp-size-${x.size}" data-block="${x.id}" style="text-align:${x.align}">${blockHtml(r, page.table, rec, x)}</div>`
    if (b.half && blocks[i + 1]?.half) { out.push(`<div class="rp-row">${html(b)}${html(blocks[++i])}</div>`) } else out.push(html(b))
  }
  return out.join('')
}

// All of them, page by page: [html]. Labels go many to a page.
export function pagesHtml (r, page, blocks, records) {
  const { labels } = PAPERS[page.size]
  const one = (rec) => recordHtml(r, page, blocks, rec)
  if (!labels) return records.map(one)
  const each = labels.across * labels.down
  const out = []
  for (let i = 0; i < records.length; i += each) {
    out.push(records.slice(i, i + each).map((rec, k) => `<div class="rp-label" style="left:${(labels.x + (k % labels.across) * labels.dx).toFixed(2)}mm;top:${(labels.y + Math.floor(k / labels.across) * labels.dy).toFixed(2)}mm;width:${labels.w}mm;height:${labels.h}mm">${one(rec)}</div>`).join(''))
  }
  return out
}

export const sizeOf = (page) => { const { w, h } = PAPERS[page.size]; return page.landscape && !PAPERS[page.size].labels ? { w: h, h: w } : { w, h } }

// A first page for a table: what a record goes by, then everything about it,
// and what's linked to it.
export function firstPage (r, tableId) {
  const { fields } = r.table(tableId)
  const [main, ...rest] = fields
  const lists = rest.filter((f) => f.type === 'back' || (f.type === 'link' && !f.one))
  const plain = rest.filter((f) => !lists.includes(f) && f.type !== 'note')
  const notes = rest.filter((f) => f.type === 'note')
  return [
    { kind: 'words', words: `{f:${main.id}}`, size: 'xl' },
    { kind: 'fields', fields: plain.map((f) => f.id) },
    ...lists.map((f) => ({ kind: 'lines', link: f.id })),
    ...notes.map((f) => ({ kind: 'words', words: `# ${f.name}\n{f:${f.id}}` }))
  ]
}
