// commonDocs: captions, cross-references, citations and the document's
// sources (@commonplace/docs/references and /sources).

import { $t } from '@commonplace/words'
import { newId } from '@commonplace/core/ids'
import { citeOf, citeRef, targetsIn } from '@commonplace/docs/references'
import { numberRef } from '@commonplace/docs/entries'
import { FIELDS, STYLES, TYPES, citeStyle, deleteSource, entry, putSource, readSources, sourcesIn } from '@commonplace/docs/sources'
import { confirmAction, dialog, el, openMenu, selectField, toast } from './ui.js'

export const referenceItems = (o) => [
  { label: $t('Caption…'), hint: $t('Numbered automatically, for a picture or a table'), onSelect: () => captionDialog(o) },
  { label: $t('Cross-reference…'), hint: $t('To a caption or a heading'), onSelect: () => seeDialog(o) },
  { sep: true },
  { label: $t('Citation…'), onSelect: () => citeDialog(o) },
  { label: $t('List of sources cited'), onSelect: () => o.editor.chain().focus().insertBibliography().run() },
  { label: $t('Sources and style…'), hint: $t('Including BibTeX and RIS files'), onSelect: () => sourcesDialog(o) }
]

// ---- captions, and what points at them -----------------------------------------------------

const SERIES = [$t('Figure'), $t('Table'), $t('Equation')]

async function captionDialog (o) {
  const { state } = o.editor
  const used = [...new Set([...SERIES, ...targetsIn(state.doc).map((t) => t.series).filter(Boolean)])]
  const res = await dialog({
    title: $t('Add a caption'),
    fields: [
      selectField({ label: $t('Label'), name: 'series', value: o.editor.isActive('table') ? SERIES[1] : SERIES[0], options: used.map((s) => ({ value: s, label: s })) }),
      el('label', { class: 'field' }, $t('Caption'), el('input', { name: 'text', maxlength: '300' }))
    ],
    confirm: $t('Add')
  })
  if (res?.action !== 'confirm') return
  // (After the block the cursor is in, or the one that's selected.)
  const { $from, node, to } = state.selection
  const at = node?.isBlock ? to : $from.depth ? $from.after(1) : to
  const text = res.data.text.trim()
  o.editor.chain().focus().insertContentAt(at, {
    type: 'paragraph',
    ...(o.kind === 'paged' ? { attrs: { textAlign: 'center' } } : {}),
    content: [{ type: 'text', text: `${res.data.series} ` }, { type: 'chip', attrs: { kind: 'number', ref: numberRef(res.data.series, newId()), label: '1' } }, { type: 'text', text: text ? `. ${text}` : '.' }]
  }).run()
}

async function seeDialog (o) {
  const all = targetsIn(o.editor.state.doc).filter((t) => t.words)
  if (!all.length) { toast($t('Add a caption or a heading first.')); return }
  const pick = el('select', { name: 'to', size: String(Math.min(10, Math.max(4, all.length))) }, ...['number', 'heading'].flatMap((kind) => {
    const list = all.filter((t) => t.kind === kind)
    return list.length ? [el('optgroup', { label: kind === 'number' ? $t('Captions') : $t('Headings') }, ...list.map((t) => el('option', { value: String(all.indexOf(t)) }, t.words.slice(0, 120))))] : []
  }))
  pick.selectedIndex = 0
  const res = await dialog({ title: $t('Add a cross-reference'), body: $t('It changes when what it refers to is renumbered or renamed.'), fields: [el('label', { class: 'field' }, $t('Refer to'), pick)], confirm: $t('Add') })
  if (res?.action !== 'confirm') return
  const to = all[Number(res.data.to)]
  if (!to) return
  const id = to.id || newId()
  const { state } = o.editor
  const { tr, schema } = state
  const chip = (attrs) => schema.nodes.chip.create(attrs)
  const words = to.kind === 'number' ? [schema.text(`${to.series} `), chip({ kind: 'see', ref: id, label: to.label })] : [chip({ kind: 'see', ref: id, label: to.label })]
  tr.replaceWith(state.selection.from, state.selection.to, words)
  // (The first time something points at it, it gets its name.)
  if (!to.id) {
    const at = tr.mapping.map(to.pos)
    if (to.kind === 'number') tr.setNodeMarkup(at, null, { kind: 'number', ref: numberRef(to.series, id), label: to.label })
    else tr.insert(at + tr.doc.nodeAt(at).nodeSize - 1, chip({ kind: 'mark', ref: id, label: '' }))
  }
  o.editor.view.dispatch(tr.scrollIntoView())
  o.editor.commands.focus()
}

// A click on one of these in the document.
export function openReference (o, attrs, anchor, pos) {
  if (attrs.kind === 'see') {
    const to = targetsIn(o.editor.state.doc).find((t) => t.id === attrs.ref)
    if (to) o.editor.view.nodeDOM(to.pos)?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
    else toast($t('What this refers to is no longer in the document.'))
    return
  }
  if (attrs.kind !== 'cite') return
  const { ids } = citeOf(attrs.ref)
  const style = citeStyle(o.ydoc)
  const list = readSources(o.ydoc).filter((s) => ids.includes(s.id))
  openMenu(anchor, [
    ...list.map((s) => ({ custom: el('p', { class: 'cite-card' }, entry(style, s, 1).replace(/^\[1\] /, '').replace(/\*/g, '')) })),
    ...(o.editor.isEditable ? [{ sep: true }, { label: $t('Edit citation…'), onSelect: () => citeDialog(o, { attrs, pos }) }] : [])
  ], { label: $t('Citation') })
}

// ---- citations --------------------------------------------------------------------------------

const briefly = (s) => [s.authors.split(';')[0].split(',')[0], s.year].filter(Boolean).join(', ')

async function citeDialog (o, was = null) {
  const chosen = new Set(was ? citeOf(was.attrs.ref).ids : [])
  const list = el('div', { class: 'cite-list', role: 'group', 'aria-label': $t('Sources') })
  const find = el('input', { type: 'search', placeholder: $t('Find a source'), 'aria-label': $t('Find a source'), oninput: () => draw() })
  const draw = () => {
    const q = find.value.trim().toLowerCase()
    const all = readSources(o.ydoc)
    const shown = all.filter((s) => !q || `${s.title} ${s.authors} ${s.year} ${s.container}`.toLowerCase().includes(q))
    list.replaceChildren(...shown.slice(0, 200).map((s) => el('label', { class: 'check cite-row' }, el('input', { type: 'checkbox', checked: chosen.has(s.id), onchange: (e) => { if (e.target.checked) chosen.add(s.id); else chosen.delete(s.id) } }), el('span', {}, el('b', {}, s.title || $t('Untitled')), el('small', {}, briefly(s))))),
      ...(all.length ? [] : [el('p', { class: 'hint' }, $t('This document has no sources yet. Add one, or import them from a reference manager.'))]))
    find.hidden = all.length < 6
  }
  draw()
  const add = async (made) => { for (const id of await made) chosen.add(id); draw() }
  const page = el('input', { name: 'page', maxlength: '60', value: was ? citeOf(was.attrs.ref).page : '', placeholder: $t('Such as 12 or 12-14') })
  const res = await dialog({
    title: was ? $t('Edit citation') : $t('Add a citation'),
    fields: [
      find, list,
      el('div', { class: 'cite-tools' },
        el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => add(sourceDialog(o).then((id) => (id ? [id] : []))) }, $t('New source…')),
        el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => add(importSources(o)) }, $t('Import…'))),
      el('label', { class: 'field' }, $t('Page (optional)'), page)
    ],
    confirm: was ? $t('Update') : $t('Add'),
    validate: () => (chosen.size ? null : $t('Select a source first.'))
  })
  if (res?.action !== 'confirm') return
  const attrs = { kind: 'cite', ref: citeRef([...chosen], res.data.page), label: '…' }
  const { state } = o.editor
  const { tr, schema } = state
  if (was) { if (tr.doc.nodeAt(was.pos)?.type.name !== 'chip') return; tr.setNodeMarkup(was.pos, null, attrs) } else tr.replaceSelectionWith(schema.nodes.chip.create(attrs), false)
  o.editor.view.dispatch(tr.scrollIntoView())
  o.editor.commands.focus()
}

// ---- sources --------------------------------------------------------------------------------------

const NAMES = { type: $t('Type'), title: $t('Title'), authors: $t('Authors'), year: $t('Year'), container: $t('Journal, book or website'), volume: $t('Volume'), issue: $t('Issue'), pages: $t('Pages'), publisher: $t('Publisher'), url: $t('Web address'), doi: 'DOI' }
const SMALL = new Set(['year', 'volume', 'issue', 'pages'])

// One source, new or as it is. Returns its id.
async function sourceDialog (o, was = null) {
  const field = (k) => el('label', { class: `field${SMALL.has(k) ? ' small' : ''}` }, NAMES[k], el('input', { name: k, value: was?.[k] || '', maxlength: '600', placeholder: k === 'authors' ? $t('Smith, Jane; Lee, Kim') : null }))
  const res = await dialog({
    title: was ? $t('Edit source') : $t('New source'),
    fields: [
      selectField({ label: NAMES.type, name: 'type', value: was?.type || 'article', options: Object.entries(TYPES).map(([value, label]) => ({ value, label })) }),
      el('div', { class: 'source-fields' }, ...FIELDS.filter((k) => k !== 'type').map(field))
    ],
    confirm: was ? $t('Save') : $t('Add'),
    validate: (d) => (d.title.trim() || d.authors.trim() ? null : $t('Enter a title or an author.'))
  })
  return res?.action === 'confirm' ? putSource(o.ydoc, res.data, was?.id || null) : null
}

// From a reference manager or a journal's website: pasted, or from a file.
async function importSources (o) {
  const text = el('textarea', { name: 'text', rows: '8', spellcheck: 'false', placeholder: '@article{…}' })
  const file = el('input', { type: 'file', accept: '.bib,.ris,.txt', 'aria-label': $t('A BibTeX or RIS file'), onchange: async () => { if (file.files[0]) text.value = await file.files[0].text() } })
  const res = await dialog({
    title: $t('Import sources'),
    body: $t('Paste BibTeX or RIS, or choose a file. Zotero, Mendeley, EndNote and most journals export both.'),
    fields: [file, text],
    confirm: $t('Import'),
    validate: (d) => (sourcesIn(d.text).length ? null : $t('No sources were found in this text.'))
  })
  if (res?.action !== 'confirm') return []
  // (One that's here already isn't added twice.)
  const have = new Map(readSources(o.ydoc).map((s) => [`${s.title}\n${s.year}`.toLowerCase(), s.id]))
  const ids = []
  let fresh = 0
  o.ydoc.transact(() => { for (const s of sourcesIn(res.data.text)) { const k = `${s.title}\n${s.year}`.toLowerCase(); if (!have.has(k)) { have.set(k, putSource(o.ydoc, s)); fresh++ } ids.push(have.get(k)) } })
  toast($t('{n, plural, one {# source added} other {# sources added}}', { n: fresh }))
  return ids
}

async function sourcesDialog (o) {
  const list = el('div', { class: 'cite-list' })
  const style = el('select', { 'aria-label': $t('Citation style'), onchange: () => { o.ydoc.getMap('page').set('cites', style.value); draw() } }, ...Object.entries(STYLES).map(([value, label]) => el('option', { value }, label)))
  const draw = () => {
    style.value = citeStyle(o.ydoc)
    const all = readSources(o.ydoc)
    list.replaceChildren(...all.map((s, i) => el('div', { class: 'source-row' },
      el('span', {}, entry(style.value, s, i + 1).replace(/^\[\d+\] /, '').replace(/\*/g, '')),
      ...(o.editor.isEditable
        ? [
            el('button', { type: 'button', class: 'btn btn-quiet', onclick: async () => { await sourceDialog(o, s); draw() } }, $t('Edit')),
            el('button', { type: 'button', class: 'btn btn-quiet', onclick: async () => { if (await confirmAction({ title: $t('Delete this source?'), body: $t('Citations of it will show a question mark.'), confirm: $t('Delete') })) { deleteSource(o.ydoc, s.id); draw() } } }, $t('Delete'))
          ]
        : []))), ...(all.length ? [] : [el('p', { class: 'hint' }, $t('No sources yet.'))]))
  }
  draw()
  await dialog({
    title: $t('Sources'),
    wide: true,
    fields: [
      el('label', { class: 'field' }, $t('Citation style'), style),
      list,
      el('div', { class: 'cite-tools' },
        el('button', { type: 'button', class: 'btn', onclick: async () => { await sourceDialog(o); draw() } }, $t('New source…')),
        el('button', { type: 'button', class: 'btn', onclick: async () => { await importSources(o); draw() } }, $t('Import…')))
    ],
    confirm: null,
    cancel: $t('Done')
  })
}
