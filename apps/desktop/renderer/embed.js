// Putting part of one file in another (@commonplace/core/embed): choosing
// it, seeing that it's changed since, and bringing it up to date. A document
// or a presentation gives `o.embeds`:
//
//   { slides: whether it has charts of its own,
//     list(): [{ from }],
//     replace(from, it, next): every one that says `from`,
//     detach(from), show(from), refresh() }
//
// Nothing here happens by itself but looking whether it's changed.

import { $t } from '@commonplace/words'
import { markOf, placeOf } from '@commonplace/core/embed'
import { cellsPart, headed, parseRange, rangeName, take as takeCells } from '@commonplace/sheets/embed'
import { sheetList } from '@commonplace/sheets/model'
import { el, svg, ago, cleanError, dialog, openMenu, toast } from './ui.js'
import { kindIcon } from './icons.js'
import { state, openFile } from './state.js'
import { canTakeFrom, chartPicture, openSource, tableThumb } from './embed-sources.js'

const fileOf = (from) => state.files.find((f) => f.docId === from.file && !f.trashedAt)

// ---- choosing ------------------------------------------------------------------------------

// Those beside the open file first, then the latest changed.
function choices (docId) {
  const mine = state.files.find((f) => f.docId === docId)
  const near = (f) => (mine?.folderId && f.folderId === mine.folderId ? 2 : 0) + ((mine?.projects || []).some((p) => (f.projects || []).some((x) => x.id === p.id)) ? 1 : 0)
  return state.files.filter((f) => f.docId !== docId && canTakeFrom(f)).map((f) => [near(f), f]).sort(([a, x], [b, y]) => b - a || (y.lastChangeAt || 0) - (x.lastChangeAt || 0)).map(([, f]) => f)
}

// Resolves to { it, from, heading }, or null. only: the kinds of file to
// show first (a table's button starts at spreadsheets).
// pictures: only what can go in as a picture.
export async function pickEmbed (docId, { only = null, pictures = false } = {}) {
  const all = choices(docId).filter((f) => (!only || only.includes(f.kind)) && !(pictures && ['table', 'project'].includes(f.kind)))
  if (!all.length) { toast(only ? $t('There are no spreadsheets or tables in your Drive yet.') : $t('There’s nothing in your Drive to insert yet, such as a spreadsheet, presentation, drawing, map or image.')); return null }
  let source = null
  let file = null
  let chosen = null // { part, what }
  let asked = 0
  const search = el('input', { type: 'search', placeholder: $t('Search your files'), 'aria-label': $t('Search your files'), autocomplete: 'off', oninput: () => drawFiles() })
  const files = el('ul', { class: 'embed-files', role: 'listbox', 'aria-label': $t('Files') })
  const parts = el('div', { class: 'embed-parts' })
  const pick = (p) => { chosen = p; for (const n of parts.querySelectorAll('.embed-part')) n.setAttribute('aria-pressed', String(n.took === p)) }

  function drawFiles () {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean)
    const some = all.filter((f) => words.every((w) => (f.title || '').toLowerCase().includes(w))).slice(0, 80)
    files.replaceChildren(...(some.length ? some.map((f) => {
      const icon = svg(kindIcon(f.kind, f.thumb?.kind))
      icon.classList.add(`kind-${f.kind}`)
      return el('li', {}, el('button', { type: 'button', role: 'option', 'aria-selected': String(f === file), onclick: () => open(f) }, icon, el('span', {}, f.title || $t('Untitled'))))
    }) : [el('li', { class: 'fineprint-plain' }, $t('No matching files.'))]))
  }

  async function open (f) {
    const n = ++asked
    file = f
    pick(null)
    drawFiles()
    parts.replaceChildren(el('p', { class: 'fineprint-plain' }, $t('Opening…')))
    try {
      const next = await openSource(f)
      if (n !== asked) { next.close(); return }
      source?.close()
      source = next
      const groups = (await source.groups()).filter((g) => !(pictures && g.cells))
      if (n !== asked) return
      const nodes = groups.flatMap((g) => [g.name ? el('p', { class: 'panel-heading' }, g.name) : null, el('div', { class: 'embed-grid' }, ...g.parts.map(partButton))])
      if (source.sheets?.length && !pictures) nodes.push(...cells())
      parts.replaceChildren(...(nodes.length ? nodes.filter(Boolean) : [el('p', { class: 'fineprint-plain' }, f.kind === 'notebook' ? $t('There are no plots yet. Run the notebook first.') : $t('This file is empty.'))]))
      const only = groups.flatMap((g) => g.parts)
      if (only.length === 1 && !source.sheets?.length) pick(only[0])
    } catch (err) { if (n === asked) parts.replaceChildren(el('p', { class: 'fineprint-plain' }, cleanError(err))) }
  }

  function partButton (p) {
    const b = el('button', { type: 'button', class: 'embed-part', 'aria-pressed': 'false', title: p.what, onclick: () => pick(p), ondblclick: () => b.closest('form').requestSubmit() }, el('span', { class: 'embed-thumb' }, p.thumb), el('span', { class: 'embed-name' }, p.what))
    b.took = p
    return b
  }

  // A range of a sheet, typed, and what's in it.
  function cells () {
    const { ydoc, sheets } = source
    const sheet = el('select', { class: 'tool-select', 'aria-label': $t('Sheet') }, ...sheets.map((s) => el('option', { value: s.id }, s.name)))
    const range = el('input', { class: 'embed-range', 'aria-label': $t('Cells'), spellcheck: 'false', autocomplete: 'off' })
    const shown = el('button', { type: 'button', class: 'embed-part embed-cells', 'aria-pressed': 'false', onclick: () => pick(shown.took) })
    const say = (again) => {
      const at = parseRange(range.value, sheetList(ydoc).find((s) => s.id === sheet.value))
      range.toggleAttribute('aria-invalid', !at)
      if (!at) { shown.took = null; shown.replaceChildren(el('span', { class: 'fineprint-plain' }, $t('Enter a range such as A1:D8.'))); if (again) pick(null); return }
      shown.took = cellsPart(ydoc, sheet.value, at)
      const { rows } = takeCells(ydoc, shown.took.part)
      shown.replaceChildren(el('span', { class: 'embed-thumb' }, tableThumb(rows, 8)), el('span', { class: 'embed-name' }, $t('{rowsCount, plural, one {# row} other {# rows}}, {rowsCount2, plural, one {# column} other {# columns}}', { rowsCount: rows.length, rowsCount2: rows[0]?.length || 0 })))
      if (again) pick(shown.took)
    }
    const whole = () => { range.value = rangeName(sheets.find((s) => s.id === sheet.value).range) }
    sheet.addEventListener('change', () => { whole(); say(true) })
    range.addEventListener('input', () => say(true))
    whole()
    say(false)
    return [el('p', { class: 'panel-heading' }, $t('Cells')), el('div', { class: 'embed-row' }, sheets.length > 1 ? sheet : null, el('div', { class: 'field' }, range)), shown]
  }

  drawFiles()
  open(all[0])
  const res = await dialog({
    title: $t('From another file'),
    body: $t('Inserted as it is now, for everyone who can see this file. When the source changes, anyone with access to both can update it here.'),
    wide: true,
    fields: [el('div', { class: 'embed-pick' }, el('div', { class: 'embed-side' }, el('div', { class: 'field' }, search), files), parts)],
    confirm: $t('Insert'),
    validate: () => (chosen ? null : $t('Choose what to insert first.'))
  })
  asked++
  try { return res && chosen ? await copyOf(source, file, chosen.part, chosen.what) : null } catch (err) { toast(cleanError(err)); return null } finally { source?.close() }
}

async function copyOf (source, f, part, what) {
  const now = source.state(part)
  if (now == null) return null
  const it = await source.take(part)
  if (it.more) toast($t('This is larger than the limit, so only the first part was inserted.'))
  return { it, heading: it.form === 'table' && headed(it.rows), from: { file: f.docId, name: f.title || $t('Untitled'), part, what: source.nameOf(part) || what || '', sig: markOf(now), at: Date.now(), by: state.me.name } }
}

// The same for something named rather than chosen (pasted here from its
// file), or null when that's not to be had.
export async function takeAgain (from) {
  const f = fileOf(from)
  if (!f || !canTakeFrom(f)) return null
  const source = await openSource(f)
  try { return await copyOf(source, f, from.part, from.what) } finally { source.close() }
}

// Something from another file as a picture: { src, w, h, alt, from }, or null.
export async function pickPicture (docId) {
  const got = await pickEmbed(docId, { pictures: true })
  return got && { ...await asPicture(got.it), from: got.from }
}
export async function asPicture (it) { const { src, w, h, alt } = it.form === 'chart' ? await chartPicture(it) : it; return { src, w, h, alt } }

// For a file that keeps what's from elsewhere as pictures of its own.
// all(): [{ id, from }]; set(id, fields): changes one, with `from` null for
// one that's on its own from now on.
export const pictureEmbeds = ({ all, set, editable, show = () => {} }) => {
  const same = (from) => all().filter((p) => JSON.stringify(p.from) === JSON.stringify(from))
  return {
    editable,
    list: () => all().filter((p) => p.from),
    async replace (from, it, next) { const { src, alt } = await asPicture(it); for (const p of same(from)) set(p.id, { src, alt, from: next }) },
    detach (from) { for (const p of same(from)) set(p.id, { from: null }) },
    show (from) { const [p] = same(from); if (p) show(p) },
    refresh () {}
  }
}

// ---- whether it's changed ----------------------------------------------------------------------

const seen = new Map() // place -> { changeAt, sig } as last looked at, sig null when it's gone from its file

// 'away' (I haven't its file), 'gone' (from its file), 'changed', 'same', or
// null until it's been looked at.
export function statusOf (from) {
  const f = fileOf(from)
  if (!f || !canTakeFrom(f)) return 'away'
  const at = seen.get(placeOf(from))
  return !at ? null : at.sig == null ? 'gone' : at.sig === from.sig ? 'same' : 'changed'
}

async function look (list) {
  const by = new Map()
  for (const { from } of list) {
    const f = fileOf(from)
    if (f && canTakeFrom(f) && seen.get(placeOf(from))?.changeAt !== (f.lastChangeAt || 0)) by.set(f, [...(by.get(f) || []), from])
  }
  for (const [f, froms] of by) {
    let source = null
    try {
      source = await openSource(f)
      for (const from of froms) { const now = source.state(from.part); seen.set(placeOf(from), { changeAt: f.lastChangeAt || 0, sig: now == null ? null : markOf(now) }) }
    } catch (err) { console.warn('embed:', err) } finally { source?.close() }
  }
  return by.size > 0
}

// Keeps looking for as long as the file's open: once it's settled, and
// after any file changes.
export function watchEmbeds (o) {
  let timer = 0
  let over = false
  let last = ''
  const run = async () => {
    if (over || !o.embeds) return
    const list = o.embeds.list()
    if (list.length) await look(list)
    if (over) return
    const now = JSON.stringify(list.map(({ from }) => [placeOf(from), statusOf(from)]))
    if (now !== last) { last = now; o.embeds.refresh() }
  }
  const soon = (ms) => { clearTimeout(timer); timer = setTimeout(run, ms) }
  const heard = () => soon(700)
  window.addEventListener('commonplace:files', heard)
  soon(400)
  o.lookAtEmbeds = () => soon(0)
  o.cleanup.push(() => { over = true; clearTimeout(timer); window.removeEventListener('commonplace:files', heard) })
}

// ---- bringing it up to date -----------------------------------------------------------------------

export async function updateEmbed (o, from, { quiet = false } = {}) {
  try {
    const next = await takeAgain(from)
    if (!next) { if (!quiet) toast($t('{what} is no longer in {name}.', { what: from.what || $t('The source'), name: from.name })); return false }
    o.embeds.replace(from, next.it, next.from, next.heading)
    seen.set(placeOf(from), { changeAt: fileOf(from)?.lastChangeAt || 0, sig: next.from.sig })
    o.embeds.refresh()
    return true
  } catch (err) { toast(cleanError(err)); return false }
}

const when = (from) => $t('Updated {ago}{hasBy, select, true {, added by {isBy, select, true {you} other {{by}}}} other {}}', { ago: ago(from.at), by: from.by && !(from.by === state.me.name) ? from.by : '', isBy: from.by && from.by === state.me.name, hasBy: Boolean(from.by) })

// What's shown over one: its file, and Update once it's changed.
export function embedBar (o, from) {
  const status = statusOf(from)
  const can = o.embeds.editable()
  const bar = el('div', { class: `embed-bar${status === 'changed' && can ? ' changed' : ''}` },
    el('button', { type: 'button', class: 'embed-from', title: $t('{hasWhat, select, true {{what}, from } other {From }}{name}. {when}', { what: from.what ? from.what : '', hasWhat: Boolean(from.what), name: from.name, when: when(from) }), onclick: () => (status === 'away' ? toast($t('From “{name}”, which you don’t have access to. {when}.', { name: from.name, when: when(from) })) : openFile(from.file)) }, svg(kindIcon(fileOf(from)?.kind, fileOf(from)?.thumb?.kind)), el('span', {}, fileOf(from)?.title || from.name)),
    status === 'changed' && can ? el('button', { type: 'button', class: 'embed-update', title: $t('{what} has changed in {name}', { what: from.what || $t('It'), name: from.name }), onclick: (e) => { e.currentTarget.disabled = true; updateEmbed(o, from) } }, $t('Update')) : null,
    el('button', { type: 'button', class: 'embed-more', 'aria-label': $t('Source details'), onclick: (e) => openMenu(e.currentTarget, [
      { heading: `${from.what || from.name}. ${when(from)}.` },
      status === 'away' ? { label: $t('You don’t have access to the source file'), disabled: true } : status === 'gone' ? { label: $t('No longer in {name}', { name: from.name }), disabled: true } : { label: $t('Open {title}', { title: fileOf(from)?.title || from.name }), onSelect: () => openFile(from.file) },
      can && ['changed', 'same', null].includes(status) ? { label: $t('Update'), hint: status === 'changed' ? $t('The source has changed') : $t('The source hasn’t changed'), disabled: status === 'same', onSelect: () => updateEmbed(o, from) } : null,
      can ? { label: $t('Unlink'), hint: $t('Disconnects it from the source'), onSelect: () => o.embeds.detach(from) } : null
    ], { label: $t('Source'), align: 'end' }) }, '⋯'))
  for (const on of ['mousedown', 'pointerdown', 'dblclick']) bar.addEventListener(on, (e) => e.stopPropagation())
  return bar
}

// For the file's menu: everything in it that's from elsewhere.
export const embedsMenu = (o) => (o.embeds?.list().length ? { label: $t('Linked content…'), hint: $t('{n, plural, one {# item} other {# items}} to update or open', { n: new Set(o.embeds.list().map((e) => placeOf(e.from))).size }), onSelect: () => embedsDialog(o) } : null)

async function embedsDialog (o) {
  const list = el('ul', { class: 'embed-list' })
  const places = () => [...new Map(o.embeds.list().map((e) => [`${placeOf(e.from)} ${e.from.sig}`, e.from])).values()]
  const draw = () => {
    list.replaceChildren(...places().map((from) => {
      const status = statusOf(from)
      const says = { away: $t('No access to this file'), gone: $t('No longer in its source file'), changed: $t('Source changed'), same: $t('Up to date') }[status] || $t('Checking…')
      return el('li', {}, svg(kindIcon(fileOf(from)?.kind, fileOf(from)?.thumb?.kind)), el('button', { type: 'button', class: 'link-button', onclick: () => { list.closest('dialog').close(); o.embeds.show(from) } }, from.what || from.name), el('span', { class: 'link-place' }, from.name), el('span', { class: `embed-says ${status || ''}` }, says),
        status === 'changed' && o.embeds.editable() ? el('button', { type: 'button', class: 'btn btn-small', onclick: async () => { await updateEmbed(o, from); draw() } }, $t('Update')) : null)
    }))
  }
  draw()
  look(o.embeds.list()).then(draw)
  const res = await dialog({ title: $t('Linked content'), body: $t('Each item is a copy from when it was inserted or last updated.'), wide: true, fields: [list], confirm: o.embeds.editable() ? $t('Update all') : $t('Done'), cancel: o.embeds.editable() ? $t('Done') : null })
  if (res?.action !== 'confirm' || !o.embeds.editable()) return
  let n = 0
  for (const from of places()) if (statusOf(from) === 'changed' && await updateEmbed(o, from, { quiet: true })) n++
  toast(n ? $t('Updated {n, plural, one {# item} other {# items}}', { n }) : $t('Everything is up to date'))
}
