// commonWiki in a document: [[links]] to the pages beside it, the page's
// properties along the top, the pages that link here along the bottom, and
// lists of pages by their properties (see @commonplace/docs/wiki).

import { $parts, $t } from '@commonplace/words'
import { readProps, setProp, removeProp, PROPS } from '@commonplace/docs/wiki'
import { el, toast, cleanError, dialog, promptText } from './ui.js'
import { state, cp, openFile, can } from './state.js'

const fileOf = (docId) => state.files.find((f) => f.docId === docId)

// ---- [[ links ------------------------------------------------------------------------

// What [[words offer: pages beside this one, then elsewhere, then a new page.
export async function pageSuggestions (o, query) {
  const q = query.trim().toLowerCase()
  if (!o.wikiPages || Date.now() - o.wikiPagesAt > 5000) {
    o.wikiPages = await cp.wikiPages(o.docId).catch(() => [])
    o.wikiPagesAt = Date.now()
  }
  const near = new Set(o.wikiPages.map((p) => p.docId))
  const match = (t) => !q || t.toLowerCase().includes(q)
  const out = o.wikiPages.filter((p) => p.docId !== o.docId && match(p.title)).slice(0, 8).map((p) => ({ attrs: { kind: 'page', ref: p.docId, label: p.title }, hint: $t('Page in this folder') }))
  for (const f of state.files) {
    if (out.length >= 10) break
    if ((f.kind === 'markdown' || f.kind === 'paged') && f.docId !== o.docId && !near.has(f.docId) && match(f.title || '')) out.push({ attrs: { kind: 'page', ref: f.docId, label: f.title || $t('Untitled') }, hint: $t('Page in another folder') })
  }
  const exact = out.some((x) => x.attrs.label.toLowerCase() === q)
  if (q && !exact && can(fileOf(o.docId), 'edit')) out.push({ attrs: { kind: 'page', ref: '', label: query.trim() }, hint: $t('New page in this folder'), create: true })
  return out
}

// A new page for a [[link]] to one that isn't there yet.
export async function makePage (o, title) {
  try {
    const docId = await cp.newPage(o.docId, title)
    o.wikiPages = null
    return docId
  } catch (err) { toast(cleanError(err)); return null }
}

// ---- properties and backlinks around the page ------------------------------------------

export function attachWiki (o) {
  const props = el('section', { class: 'wiki-props', 'aria-label': $t('Properties') })
  const back = el('section', { class: 'wiki-backlinks', 'aria-label': $t('Backlinks') })
  const page = o.paper || document.getElementById('editor')
  page.before(props)
  page.after(back)
  o.wikiOpen = Object.keys(readProps(o.ydoc)).length > 0

  const drawProps = () => {
    const list = Object.entries(readProps(o.ydoc))
    const writable = o.editor?.isEditable
    props.hidden = !o.wikiOpen && !list.length
    if (props.hidden) { props.replaceChildren(); return }
    props.replaceChildren(
      el('table', {}, el('tbody', {}, ...list.map(([k, v]) => el('tr', {},
        el('th', { scope: 'row' }, k),
        el('td', {}, writable
          ? el('input', { value: v, 'aria-label': k, onchange: (e) => setProp(o.ydoc, k, e.target.value) })
          : v),
        writable ? el('td', { class: 'wiki-prop-x' }, el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Remove {k}', { k }), onclick: () => removeProp(o.ydoc, k) }, '×')) : null)))),
      writable ? el('button', { type: 'button', class: 'link-button', onclick: () => addProperty(o) }, $t('+ Add a property')) : null)
  }

  let lastBack = ''
  const drawBack = async () => {
    const links = await cp.backlinks(o.docId).catch(() => [])
    if (state.open !== o) return
    const sig = JSON.stringify(links)
    if (sig === lastBack) return
    lastBack = sig
    back.hidden = !links.length
    back.replaceChildren(
      el('h2', {}, $t('Backlinks to {linksCount, plural, one {1 file} other {{linksCount} files}}', { linksCount: links.length })),
      el('ul', {}, ...links.map((l) => el('li', {},
        el('button', { type: 'button', class: 'link-button', 'data-peek': l.docId, onclick: () => openFile(l.docId) }, l.title),
        l.context ? el('p', { class: 'wiki-context' }, l.context) : null))))
  }

  const map = o.ydoc.getMap(PROPS)
  map.observe(drawProps)
  drawProps()
  drawBack()
  // Others' pages change in the background; look again now and then.
  const timer = setInterval(drawBack, 8000)
  o.wiki = { drawProps, drawBack, show: () => { o.wikiOpen = true; drawProps() } }
  o.cleanup.push(() => { map.unobserve(drawProps); clearInterval(timer); props.remove(); back.remove() })
}

async function addProperty (o) {
  const res = await dialog({
    title: $t('Add a property'),
    body: $t('Properties describe a page, such as its status, owner or date. Page lists can filter by them.'),
    fields: [
      el('div', { class: 'field-row' },
        el('label', { class: 'field' }, el('span', {}, $t('Name')), el('input', { name: 'name', placeholder: $t('status'), autocomplete: 'off' })),
        el('label', { class: 'field' }, el('span', {}, $t('Value')), el('input', { name: 'value', placeholder: $t('draft'), autocomplete: 'off' })))
    ],
    confirm: $t('Add'),
    validate: (d) => (d.name.trim() ? null : $t('Enter a name.'))
  })
  if (!res) return
  try { setProp(o.ydoc, res.data.name, res.data.value) } catch (err) { toast(err.message) }
}

// ---- lists of pages ----------------------------------------------------------------------

// Draws a list-of-pages block (the editor asks, with its settings).
export function renderPageList (o) {
  return (attrs, dom, update, editable) => {
    const columns = String(attrs.columns || '').split(',').map((c) => c.trim()).filter(Boolean).slice(0, 6)
    const head = el('div', { class: 'cp-page-list-head' },
      el('span', {}, attrs.where ? $t('Pages where {where}', { where: attrs.where }) : $t('Pages in this folder')),
      editable ? el('span', { class: 'cp-page-list-do' },
        el('button', { type: 'button', class: 'link-button', title: $t('Creates a page that belongs in this list'), onclick: () => addTo(o, attrs.where) }, $t('New')),
        el('button', { type: 'button', class: 'link-button', onclick: async () => { const next = await pageListDialog(attrs); if (next) update(next) } }, $t('Change'))) : null)
    if (!dom.firstChild) dom.replaceChildren(head, el('p', { class: 'fineprint-plain' }, $t('Checking…')))
    // (Pages change elsewhere: look again while the list is on screen.)
    const mine = (dom.cpRun = (dom.cpRun || 0) + 1)
    clearTimeout(dom.cpTimer)
    dom.cpTimer = setTimeout(() => { if (dom.isConnected && dom.cpRun === mine) renderPageList(o)(attrs, dom, update, editable) }, 10000)
    cp.wikiQuery(o.docId, { where: attrs.where, sort: attrs.sort }).then((pages) => {
      if (dom.cpRun !== mine) return
      if (!pages.length) { dom.replaceChildren(head, el('p', { class: 'fineprint-plain' }, attrs.where ? $t('No matching pages.') : $t('No other pages in this folder.'))); return }
      dom.replaceChildren(head, el('table', {},
        el('thead', {}, el('tr', {}, el('th', {}, $t('Page')), ...columns.map((c) => el('th', {}, c)))),
        el('tbody', {}, ...pages.map((p) => el('tr', {},
          el('td', {}, el('button', { type: 'button', class: 'link-button', onclick: () => openFile(p.docId) }, p.title)),
          ...columns.map((c) => el('td', {}, Object.entries(p.props).find(([k]) => k.toLowerCase() === c.toLowerCase())?.[1] || '')))))))
    }).catch(() => dom.replaceChildren(head, el('p', { class: 'fineprint-plain' }, $t('This list couldn’t be loaded.'))))
  }
}

// One more page in a list: made with the properties the list asks for.
async function addTo (o, where) {
  const props = Object.fromEntries(String(where || '').split(/\s+and\s+/i).map((c) => /^([\p{L}\p{N}_ -]+?)\s*=\s*["']?(.+?)["']?$/u.exec(c.trim())).filter((m) => m && m[1].toLowerCase() !== 'title').map((m) => [m[1].trim(), m[2]]))
  const title = await promptText({ title: $t('New {kind}', { kind: props.kind || $t('page') }), label: $t('Title'), confirm: $t('Create') })
  if (!title) return
  try { openFile(await cp.newPage(o.docId, title, { props })) } catch (err) { toast(cleanError(err)) }
}

// What a list shows: { where, sort, columns }, or null.
export async function pageListDialog (attrs = {}) {
  const res = await dialog({
    title: attrs.where !== undefined ? $t('Edit list') : $t('Page list'),
    body: el('p', {}, ...$parts('Lists the pages in this folder whose properties match, and updates automatically. Examples: {a}, {b}, {c}', { a: el('code', {}, 'status = draft and owner = Maya'), b: el('code', {}, 'due < 2027-02-01'), c: el('code', {}, 'title contains notes') })),
    fields: [
      el('label', { class: 'field' }, el('span', {}, $t('Filter')), el('input', { name: 'where', value: attrs.where || '', placeholder: $t('Leave empty to list every page'), autocomplete: 'off', spellcheck: 'false' })),
      el('div', { class: 'field-row' },
        el('label', { class: 'field' }, el('span', {}, $t('Sort by')), el('input', { name: 'sort', value: attrs.sort || 'title', placeholder: $t('title, or -due for latest first'), autocomplete: 'off' })),
        el('label', { class: 'field' }, el('span', {}, $t('Columns')), el('input', { name: 'columns', value: attrs.columns || '', placeholder: 'status, owner', autocomplete: 'off' })))
    ],
    confirm: attrs.where !== undefined ? $t('Save') : $t('Insert')
  })
  return res ? { where: res.data.where.trim(), sort: res.data.sort.trim() || 'title', columns: res.data.columns.trim() } : null
}
