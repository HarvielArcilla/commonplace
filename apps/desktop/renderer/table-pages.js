// Records as pages: laying one out on the paper it prints on, with a real
// record in it, and saving one or all of a view's as a PDF. What a page is
// made of is in @commonplace/tables/pages; this shows and changes it.

import { $t, locale, within } from '@commonplace/words'
import { BLOCK_KINDS, PAPERS, TEXT_SIZES, addBlock, addPage, copyPage, deleteBlock, deletePage, firstPage, moveBlock, pagesHtml, readBlocks, readPages, showWords, sizeOf, storeWords, updateBlock, updatePage } from '@commonplace/tables/pages'
import { el, svg, openMenu, promptText, toast, cleanError } from './ui.js'
import { icons } from './icons.js'
import { cp } from './state.js'
import { labeledButton, toolButton, toolbarGroups, setToolbar } from './toolbar.js'
import { pageWith } from './printable.js'
import { useFaces, facesReady, facesByKind, stackOf } from './typefaces.js'

const MAX_IMAGE = 2 * 1024 * 1024
const BLOCK_ICON = { words: icons.text, fields: icons.records, lines: icons.table, image: icons.image, rule: icons.rule }

export const pagesOf = (v) => readPages(v.ydoc, v.table.id)
const openPage = (v) => pagesOf(v).find((p) => p.id === v.page) || null
// The record it's shown with: the one that was open or chosen, of those in the view.
function recordShown (v) {
  const { rows } = v.look()
  return rows.find((r) => r.id === v.pageRecord) || rows.find((r) => r.id === (v.open || v.at?.rec)) || rows[0] || null
}

// ---- pages in the margin -----------------------------------------------------------------

export async function newPage (v) {
  const name = await promptText({ title: $t('New page'), label: $t('Name'), value: v.table.name.replace(/s$/, ''), confirm: $t('Create'), body: $t('A print layout for records, such as an invoice, a letter or labels. Each record fills in the same layout.') })
  if (name) v.goPage(addPage(v.ydoc, v.table.id, { name, blocks: firstPage(v.reader(), v.table.id), size: /^(en-(US|CA|PH)|es-(MX|CO|CL|VE))/.test(navigator.language) ? 'letter' : 'a4' }))
}
export function pageMenu (v, anchor, page) {
  openMenu(anchor, [
    { label: $t('Rename…'), onSelect: async () => { const name = await promptText({ title: $t('Rename this page'), label: $t('Name'), value: page.name, confirm: $t('Rename') }); if (name) updatePage(v.ydoc, page.id, { name }) } },
    { label: $t('Duplicate'), onSelect: () => v.goPage(copyPage(v.ydoc, page.id)) },
    { sep: true },
    { label: $t('Delete'), danger: true, hint: $t('Records aren’t deleted'), onSelect: () => { deletePage(v.ydoc, page.id); if (v.page === page.id) v.goPage(null); toast($t('Page “{name}” deleted', { name: page.name }), { label: $t('Undo'), run: () => v.undo.undo() }) } }
  ], { align: 'end', label: page.name })
}

// ---- the page itself ---------------------------------------------------------------------------

function paper (page, html, { still = false } = {}) {
  const { w, h } = sizeOf(page)
  const labels = Boolean(PAPERS[page.size].labels)
  const node = el('section', { class: `rp-paper${labels ? ' rp-sheet' : ''}` })
  node.style.cssText = `--rp-face:${stackOf(page.face) || 'serif'};${still ? '' : `width:${w}mm;min-height:${h}mm;padding:${labels ? 0 : page.margin}mm;`}${labels ? `height:${h - 0.5}mm;` : ''}`
  node.innerHTML = html // (words are escaped where they're put in: tables/pages.js)
  return node
}

export function drawPage (v) {
  const page = openPage(v)
  const rec = recordShown(v)
  const blocks = readBlocks(v.ydoc, page.id)
  useFaces([page.face])
  const desk = el('div', { class: 'rp-desk', tabindex: '-1', onclick: (e) => { if (e.target === desk) choose(v, null) } })
  if (!rec) desk.append(el('p', { class: 'rp-empty' }, $t('This view has no records to preview. Add one, or switch to a view that has records.')))
  else {
    const labels = PAPERS[page.size].labels
    const some = labels ? [rec, ...v.look().rows.filter((x) => x !== rec)].slice(0, labels.across * labels.down) : [rec]
    const sheet = paper(page, pagesHtml(v.reader(), page, blocks, some)[0])
    desk.append(sheet)
    if (v.writable) arrange(v, page, blocks, sheet)
    if (!blocks.length) sheet.append(el('p', { class: 'rp-empty' }, $t('This page is empty. Add text, columns or an image from the toolbar.')))
  }
  return desk
}

// The paper as large as it is, or as there's room for.
export function fitPage (v) {
  const sheet = v.main.querySelector('.rp-paper')
  const page = sheet && openPage(v)
  if (page) sheet.style.zoom = Math.min(1, Math.max(0.3, (v.main.clientWidth - 78) / (sizeOf(page).w * 96 / 25.4)))
}

function choose (v, id) { v.block = id; v.render() }

// Choosing a block with a click, and dragging it to another place.
function arrange (v, page, blocks, sheet) {
  for (const node of sheet.querySelectorAll('[data-block]')) {
    const id = node.dataset.block
    const b = blocks.find((x) => x.id === id)
    node.tabIndex = 0
    node.setAttribute('role', 'button')
    node.setAttribute('aria-label', $t('{BLOCKKINDS}: edit', { BLOCKKINDS: BLOCK_KINDS[b.kind] }))
    node.classList.toggle('chosen', v.block === id)
    if (!node.textContent.trim() && !node.querySelector('img, hr, table')) node.append(el('span', { class: 'rp-blank' }, b.kind === 'image' ? $t('Image placeholder') : $t('No value in this record')))
    node.onclick = (e) => { e.preventDefault(); e.stopPropagation(); choose(v, id) }
    node.onkeydown = (e) => {
      const i = blocks.findIndex((x) => x.id === id)
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(v, id) } else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeBlock(v, id) } else if (e.altKey && e.key === 'ArrowUp' && i > 0) { e.preventDefault(); moveBlock(v.ydoc, page.id, id, blocks[i - 1].id) } else if (e.altKey && e.key === 'ArrowDown' && i < blocks.length - 1) { e.preventDefault(); moveBlock(v.ydoc, page.id, id, blocks[i + 2]?.id || null) }
    }
    node.draggable = true
    node.ondragstart = (e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-block', id); v.dragging = id }
    node.ondragend = () => { v.dragging = null; sheet.querySelector('.rp-before, .rp-after')?.classList.remove('rp-before', 'rp-after') }
    node.ondragover = (e) => {
      if (!v.dragging || v.dragging === id) return
      e.preventDefault()
      const r = node.getBoundingClientRect()
      sheet.querySelectorAll('.rp-before, .rp-after').forEach((x) => x.classList.remove('rp-before', 'rp-after'))
      node.classList.add(e.clientY > r.top + r.height / 2 ? 'rp-after' : 'rp-before')
    }
    node.ondrop = (e) => {
      if (!v.dragging || v.dragging === id) return
      e.preventDefault()
      const rest = blocks.filter((x) => x.id !== v.dragging)
      const at = rest.findIndex((x) => x.id === id) + (node.classList.contains('rp-after') ? 1 : 0)
      moveBlock(v.ydoc, page.id, v.dragging, rest[at]?.id || null)
    }
  }
}

function removeBlock (v, id) {
  deleteBlock(v.ydoc, id)
  if (v.block === id) v.block = null
  toast($t('Removed from the page'), { label: $t('Undo'), run: () => v.undo.undo() })
}

// ---- the toolbar ------------------------------------------------------------------------------

export function drawPageBar (v) {
  const page = openPage(v)
  const { rows } = v.look()
  const rec = recordShown(v)
  const at = rec ? rows.indexOf(rec) : -1
  const now = JSON.stringify(['page', page.id, v.writable, at, rows.length, rec && v.reader().name(v.table.id, rec)])
  if (now === v.toolbar) return
  v.toolbar = now
  const step = (n) => { const b = toolButton(n < 0 ? 'before' : 'next', n < 0 ? $t('Previous record') : $t('Next record'), n < 0 ? icons.up : icons.down, () => { v.pageRecord = rows[at + n].id; v.render() }); b.disabled = !rows[at + n]; return b }
  const pick = labeledButton('record', rec ? v.reader().name(v.table.id, rec) || $t('Untitled') : $t('No record'), icons.records, (b) => openMenu(b, rows.slice(0, 100).map((x) => ({ label: v.reader().name(v.table.id, x) || $t('Untitled'), checked: x === rec, onSelect: () => { v.pageRecord = x.id; v.render() } })), { label: $t('Preview record') }))
  setToolbar([...toolbarGroups([
    v.writable ? [labeledButton('add', $t('Add'), icons.plus, (b) => addMenu(v, page, b))] : [],
    [step(-1), pick, step(1)],
    v.writable ? [labeledButton('paper', $t('Paper'), icons.pageSetup, () => choose(v, null))] : [],
    v.writable ? [toolButton('undo', $t('Undo'), icons.undo, () => v.undo.undo(), { key: 'Mod-Z' }), toolButton('redo', $t('Redo'), icons.redo, () => v.undo.redo(), { key: 'Mod-Shift-Z' })] : []
  ]), el('span', { class: 'tool-spacer' }), labeledButton('pdf', $t('Save as PDF'), icons.download, (b) => openMenu(b, [
    { label: rec ? $t('Only {name}', { name: v.reader().name(v.table.id, rec) || $t('this one') }) : $t('This record'), disabled: !rec, onSelect: () => savePdf(v, page, [rec]) },
    { label: $t('All {rowsCount} in “{name}”', { rowsCount: rows.length.toLocaleString(locale()), name: v.view.name }), disabled: !rows.length, onSelect: () => savePdf(v, page, rows) }
  ], { align: 'end', label: $t('Save as PDF') }))])
}

function addMenu (v, page, anchor) {
  const t = v.table
  const add = (block) => () => { v.block = addBlock(v.ydoc, page.id, block, afterChosen(v, page)); v.render() }
  const lists = t.fields.filter((f) => ['link', 'back'].includes(f.type))
  openMenu(anchor, [
    { label: $t('Text'), hint: $t('Text with column values filled in'), icon: BLOCK_ICON.words, onSelect: add({ kind: 'words', words: $t('Dear {name},', { name: `{f:${t.fields[0].id}}` }) }) },
    { label: $t('Columns'), hint: $t('Each with its label'), icon: BLOCK_ICON.fields, onSelect: add({ kind: 'fields', fields: t.fields.slice(1, 5).map((f) => f.id) }) },
    { label: $t('Linked records'), hint: lists.length ? $t('A table of its {name}, with totals', { name: within(lists[0].name) }) : $t('Requires a column that links to records'), icon: BLOCK_ICON.lines, disabled: !lists.length, onSelect: add({ kind: 'lines', link: lists[0]?.id }) },
    { label: $t('Image…'), hint: $t('For example, a logo'), icon: BLOCK_ICON.image, onSelect: () => pickImage((src) => add({ kind: 'image', src, width: 40 })()) },
    { label: $t('Line'), icon: BLOCK_ICON.rule, onSelect: add({ kind: 'rule' }) }
  ], { label: $t('Add to the page') })
}
const afterChosen = (v, page) => { const all = readBlocks(v.ydoc, page.id); const i = all.findIndex((b) => b.id === v.block); return i < 0 ? null : all[i + 1]?.id || null }

function pickImage (fn) {
  const input = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', onchange: () => {
    const file = input.files[0]
    if (!file) return
    if (file.size > MAX_IMAGE) { toast($t('This image is over 2 MB. Everyone who has this table stores a copy, so choose a smaller one.')); return }
    const r = new FileReader()
    r.onload = () => fn(r.result)
    r.readAsDataURL(file)
  } })
  input.click()
}

// ---- saving ----------------------------------------------------------------------------------------

export async function pdfPayload (v, page, records) {
  const blocks = readBlocks(v.ydoc, page.id)
  await facesReady([page.face])
  const all = el('div', { class: 'rp-all' }, ...pagesHtml(v.reader(), page, blocks, records).map((html) => paper(page, html, { still: true })))
  return { page: await pageWith(all, 'printing-records'), ...sizeOf(page), margin: PAPERS[page.size].labels ? 0 : page.margin, name: records.length === 1 ? `${page.name} ${v.reader().name(v.table.id, records[0])}`.trim() : `${v.table.name}, ${page.name.toLowerCase()}` }
}
async function savePdf (v, page, records) {
  if (records.length > 200) toast($t('Creating {recordsCount, plural, one {# page} other {# pages}}…', { recordsCount: records.length }))
  try {
    const saved = await cp.exportFile(v.o.docId, 'pdf', await pdfPayload(v, page, records))
    if (saved) toast($t('Saved {saved}', { saved }))
  } catch (err) { toast(cleanError(err)) }
}
// For Export in the file's menu: the page that's open, or the table's first,
// with everything in the view.
export async function exportPages (v) {
  const page = (v.page && openPage(v)) || pagesOf(v)[0]
  if (!page) throw new Error($t('Create a page first, in the sidebar. It defines how a record looks on paper.'))
  const { rows } = v.look()
  if (!rows.length) throw new Error($t('There are no records in this view.'))
  return pdfPayload(v, page, rows)
}

// ---- beside it: the paper, or the block that's chosen --------------------------------------------------

export function drawPagePanel (v) {
  const page = openPage(v)
  v.panel.hidden = !v.writable
  if (!v.writable) { v.panel.replaceChildren(); return }
  const b = v.block && readBlocks(v.ydoc, page.id).find((x) => x.id === v.block)
  const key = `${page.id}|${b?.id || ''}`
  // (What's being typed in stays; the page behind it changes.)
  if (v.panel.dataset.for === key && v.panel.contains(document.activeElement) && document.activeElement.matches('textarea, input[type="text"], input[type="number"]')) return
  v.panel.dataset.for = key
  const scroll = v.panel.scrollTop
  v.panel.replaceChildren(...(b ? blockPanel(v, page, b) : paperPanel(v, page)))
  v.panel.scrollTop = scroll
}

const row = (label, input) => el('label', { class: 'rs-row' }, el('span', {}, label), input)
const pick = (label, options, now, set) => row(label, el('select', { onchange: (e) => set(e.target.value) }, ...options.map(([id, name]) => el('option', { value: id, selected: String(id) === String(now ?? '') ? '' : null }, name))))
const number = (label, now, set, { min, max, unit }) => row(label, el('span', { class: 'rs-number' }, el('input', { type: 'number', value: now, min, max, onchange: (e) => { if (e.target.value !== '') set(Math.max(min, Math.min(max, Number(e.target.value)))) } }), unit))
const tick = (label, on, set) => el('label', { class: 'check-row' }, el('input', { type: 'checkbox', checked: on || null, onchange: (e) => set(e.target.checked) }), label)
// Some of a table's columns, in the order they were picked.
const columns = (title, fields, chosen, set) => el('fieldset', { class: 'rs-columns' }, el('legend', {}, title), ...fields.map((f) => tick(f.name, chosen.includes(f.id), (on) => set(on ? [...chosen, f.id] : chosen.filter((x) => x !== f.id)))))
const head = (v, title, close) => el('div', { class: 'tr-head' }, el('span', { class: 'tr-table' }, title), close ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Done'), onclick: () => choose(v, null) }, '×') : null)

function paperPanel (v, page) {
  const put = (patch) => updatePage(v.ydoc, page.id, patch)
  const labels = PAPERS[page.size].labels
  return [
    head(v, $t('Paper')),
    pick($t('Size'), Object.entries(PAPERS).map(([id, p]) => [id, p.name]), page.size, (size) => put({ size })),
    labels ? null : pick($t('Orientation'), [['', $t('Portrait')], ['1', $t('Landscape')]], page.landscape ? '1' : '', (x) => put({ landscape: Boolean(x) })),
    labels ? null : number($t('Margins'), page.margin, (margin) => put({ margin }), { min: 0, max: 60, unit: 'mm' }),
    row($t('Typeface'), el('select', { onchange: (e) => put({ face: e.target.value }) }, ...facesByKind().map(([kind, faces]) => el('optgroup', { label: kind }, ...faces.map(([name]) => el('option', { value: name, selected: name === page.face ? '' : null }, name)))))),
    el('p', { class: 'rs-hint' }, labels ? $t('One record per label, {across} per sheet. Print at actual size.', { across: labels.across * labels.down }) : $t('Click an item on the page to edit it, or drag it to move it.'))
  ].filter(Boolean)
}

function blockPanel (v, page, b) {
  const { fields } = v.table
  const r = v.reader()
  const put = (patch) => updateBlock(v.ydoc, b.id, patch)
  const align = () => pick($t('Alignment'), [['left', $t('Left')], ['center', $t('Center')], ['right', $t('Right')]], b.align, (x) => put({ align: x }))
  const size = () => pick($t('Size'), Object.entries(TEXT_SIZES), b.size, (x) => put({ size: x }))
  const parts = {
    words () {
      const box = el('textarea', { rows: '8', 'aria-label': $t('Text'), spellcheck: 'true', oninput: () => put({ words: storeWords(box.value, v.reader(), v.table.id) }) })
      box.value = showWords(b.words, r, v.table.id)
      const chips = fields.flatMap((f) => [f.name, ...(f.type === 'link' && f.one ? (r.there(f)?.table.fields || []).slice(1).filter((g) => g.type !== 'back').map((g) => `${f.name}.${g.name}`) : [])])
      return [box,
        el('div', { class: 'fd-columns' }, ...chips.map((name) => el('button', { type: 'button', class: 'opt opt-slate', onclick: () => { box.setRangeText(`{${name}}`, box.selectionStart, box.selectionEnd, 'end'); box.dispatchEvent(new Event('input')); box.focus() } }, name))),
        size(), align(),
        el('p', { class: 'rs-hint' }, $t('Start a line with # for a small heading. **Bold** and *italic* also work. Lines whose columns are all empty are omitted.'))]
    },
    fields: () => [columns($t('Columns shown'), fields, b.fields, (x) => put({ fields: x })), size(), align()],
    lines () {
      const lists = fields.filter((f) => ['link', 'back'].includes(f.type))
      const link = fields.find((f) => f.id === b.link)
      const there = link && r.there(link)?.table
      const sums = fields.filter((f) => ['number', 'formula', 'rollup', 'lookup'].includes(f.type) && !f.each)
      return [
        pick($t('Linked records from'), [['', $t('Choose…')], ...lists.map((f) => [f.id, f.name])], b.link, (x) => put({ link: x || null, cols: null })),
        there ? columns($t('Columns of {name}', { name: there.name }), there.fields.filter((f) => f.id !== link.field), b.cols, (x) => put({ cols: x })) : null,
        sums.length ? columns($t('Below it, from this record'), sums, b.totals, (x) => put({ totals: x })) : null,
        size()
      ]
    },
    image: () => [
      el('button', { type: 'button', class: 'btn btn-small', onclick: () => pickImage((src) => put({ src })) }, b.src ? $t('Replace image…') : $t('Choose an image…')),
      number($t('Width'), b.width, (width) => put({ width }), { min: 5, max: 200, unit: 'mm' }), align()],
    rule: () => []
  }
  return [
    head(v, BLOCK_KINDS[b.kind], true),
    ...parts[b.kind]().filter(Boolean),
    b.kind === 'rule' ? null : tick($t('Half width, next to the following item'), b.half, (half) => put({ half })),
    el('button', { type: 'button', class: 'btn btn-quiet btn-small rs-away', onclick: () => removeBlock(v, b.id) }, svg(icons.trash), $t('Remove from page'))
  ].filter(Boolean)
}
