// What's done to files and folders in the Drive, one or several at a time:
// moving, renaming, tagging, saving as a .zip and the trash.
// items: [{ kind: 'file' | 'folder', id }].

import { $t, listed } from '@commonplace/words'
import { el, toast, dialog, confirmAction, promptText, cleanError } from './ui.js'
import { state, cp, can, folderById, folderPath } from './state.js'
import { folderIcon } from './drive-nav.js'
import { allTags } from './tags-view.js'
import { pickList } from './pick-list.js'
import { newNames, split } from './bulk-names.js'

const fileById = (id) => state.files.find((f) => f.docId === id)
const found = (item) => (item.kind === 'file' ? fileById(item.id) : folderById(item.id))
const nameOf = (item) => { const x = found(item); return x?.title || x?.name || $t('Untitled') }
const placeOf = (item) => { const x = found(item); return (item.kind === 'file' ? x?.folderId : x?.parentId) || null }
export const filesOf = (items) => items.filter((x) => x.kind === 'file').map((x) => fileById(x.id)).filter(Boolean)
const said = (items) => (items.length === 1 ? $t('“{name}”', { name: nameOf(items[0]) }) : $t('{n} items', { n: items.length }))

export function descendantIds (id) {
  const out = new Set([id])
  let grew = true
  while (grew) {
    grew = false
    for (const f of state.folders) if (f.parentId && out.has(f.parentId) && !out.has(f.id)) { out.add(f.id); grew = true }
  }
  return out
}

// ---- moving -------------------------------------------------------------------

export async function moveDialog (items) {
  const blocked = new Set(items.filter((x) => x.kind === 'folder').flatMap((x) => [...descendantIds(x.id)]))
  const places = new Set(items.map(placeOf))
  const current = places.size === 1 ? [...places][0] : undefined
  const options = [{ id: '', label: $t('My Drive'), depth: 0 }]
  const walk = (parentId, depth) => {
    for (const f of state.folders.filter((x) => (x.parentId || null) === parentId).sort((a, b) => a.name.localeCompare(b.name))) {
      if (blocked.has(f.id)) continue
      options.push({ id: f.id, label: f.name, depth })
      walk(f.id, depth + 1)
    }
  }
  walk(null, 1)
  const list = el('fieldset', { class: 'folder-picker' }, el('legend', { class: 'sr-only' }, $t('Destination')),
    ...options.map((o) => el('label', { class: 'folder-option', style: `padding-left:${8 + o.depth * 18}px` },
      el('input', { type: 'radio', name: 'target', value: o.id, checked: (o.id || null) === current || null }),
      folderIcon(folderById(o.id)), el('span', {}, o.label))))
  const res = await dialog({ title: $t('Move {items}', { items: said(items) }), fields: [list], confirm: $t('Move here'), validate: (d) => (d.target === undefined ? $t('Select a destination first.') : null) })
  if (res?.action !== 'confirm') return false
  return moveTo(items, res.data.target || null)
}

// Moving into a shared folder shares; moving out of one unshares. Asked once,
// for all of them.
export async function moveTo (items, target) {
  const dest = folderById(target)
  const going = items.filter((x) => found(x) && placeOf(x) !== (target || null) && !(x.kind === 'folder' && x.id === target))
  if (!going.length) return false
  // (A file already in a shared folder belongs to it: anyone who can edit
  // there moves it.)
  const mine = going.filter((x) => x.kind === 'folder' || found(x).role === 'owner' || found(x).inSpace)
  const from = [...new Set(mine.map(placeOf).map(folderById).filter((f) => f?.shared))]
  const left = listed(from.map((f) => f.name))
  if (dest?.shared && mine.length) {
    const ok = await confirmAction({
      title: $t('Share with everyone in “{name}”?', { name: dest.name }),
      body: [
        $t('Everyone in the folder gets {items}, with their role in that folder. {n, plural, one {It then belongs} other {They then belong}} to the folder, and {n, plural, one {stays} other {stay}} there if you leave.', { items: said(mine), n: mine.length }),
        from.length ? $t('People in {from} who aren’t in “{name}” lose access.', { from: left, name: dest.name }) : null
      ].filter(Boolean).join(' '),
      confirm: $t('Move and share'),
      danger: false
    })
    if (!ok) return false
  } else if (from.length && !dest?.shared) {
    const ok = await confirmAction({
      title: $t('Remove from {from}?', { from: left }),
      body: $t('People in {from} lose access to {items}. People you shared {n, plural, one {it} other {them}} with directly keep access.', { from: left, items: said(mine), n: mine.length }),
      confirm: $t('Move'),
      danger: false
    })
    if (!ok) return false
  }
  let moved = 0
  let problem = null
  for (const { kind, id } of going) {
    try {
      const res = kind === 'file' ? await cp.moveFile(id, target) : await cp.moveFolder(id, target)
      if (res === false) problem = $t('A folder can’t be moved into itself.')
      else { moved++; if (res?.localOnly) problem = res.message }
    } catch (err) { problem = cleanError(err) }
  }
  const to = dest?.name || $t('My Drive')
  toast(problem && going.length === 1 ? problem : [going.length === 1 ? $t('Moved to {name}', { name: to }) : $t('Moved {n, plural, one {# item} other {# items}} to {name}', { n: moved, name: to }), problem].filter(Boolean).join('. '))
  return moved > 0
}

// ---- names --------------------------------------------------------------------

export const mayRename = (f) => can(f, 'edit') && !f.waitingForPeer && f.supported

export async function renameFile (f) {
  const [, ext] = f.kind === 'file' ? split(f.title) : [null, '']
  const name = await promptText({ title: $t('Rename'), label: $t('Name'), value: f.title, confirm: $t('Rename'), body: (f.members || []).length > 1 || f.inSpace ? $t('Everyone with access sees the new name.') : null })
  if (!name || name === f.title) return
  try { await cp.renameFile(f.docId, ext && !split(name)[1] ? name + ext : name) } catch (err) { toast(cleanError(err)) }
}

export async function renameFiles (files) {
  const list = files.filter(mayRename).map((f) => ({ docId: f.docId, title: f.title, whole: f.kind === 'file' }))
  if (!list.length) { toast($t('You can only view these files, so you can’t rename them.')); return }
  const field = (label, name, value = '', type = 'text') => el('label', { class: 'field' }, label, el('input', { name, type, value, autocomplete: 'off', spellcheck: 'false', maxlength: '120', oninput: draw }))
  const way = el('select', { name: 'way', onchange: draw }, el('option', { value: 'replace' }, $t('Replace text')), el('option', { value: 'add' }, $t('Add text')), el('option', { value: 'number' }, $t('Name and number')))
  const parts = {
    replace: el('div', { class: 'field-pair' }, field($t('Find'), 'find'), field($t('Replace with'), 'to')),
    add: el('div', { class: 'field-pair' }, field($t('Before the name'), 'before'), field($t('After the name'), 'after')),
    number: el('div', { class: 'field-pair' }, field($t('Name'), 'name'), field($t('Start at'), 'from', '1', 'number'))
  }
  const preview = el('ul', { class: 'rename-preview', 'aria-live': 'polite' })
  const form = () => Object.fromEntries([...way.closest('form').querySelectorAll('[name]')].map((n) => [n.name, n.value]))
  function draw () {
    const how = form()
    for (const [id, node] of Object.entries(parts)) node.hidden = id !== how.way
    const next = newNames(list, how)
    preview.replaceChildren(...list.slice(0, 5).map((f, i) => el('li', {}, el('span', { class: 'rename-was' }, f.title), el('span', { class: next[i] === f.title ? 'rename-same' : 'rename-next' }, next[i]))),
      list.length > 5 ? el('li', { class: 'page-hint' }, $t('and {n} more', { n: list.length - 5 })) : '')
  }
  const asked = dialog({ title: $t('Rename {n, plural, one {# file} other {# files}}', { n: list.length }), fields: [el('label', { class: 'field' }, $t('Method'), way), ...Object.values(parts), preview], confirm: $t('Rename') })
  draw()
  const res = await asked
  if (res?.action !== 'confirm') return
  const next = newNames(list, res.data)
  const changed = list.map((f, i) => [f, next[i]]).filter(([f, name]) => name !== f.title)
  const put = async (which) => { for (const [f, name] of changed) await cp.renameFile(f.docId, which === 'back' ? f.title : name) }
  try {
    await put()
    const kept = files.length - list.length
    toast([$t('Renamed {n, plural, one {# file} other {# files}}', { n: changed.length }), kept ? $t('{n, plural, one {# file is} other {# files are}} view-only and unchanged', { n: kept }) : null].filter(Boolean).join('. '),
      changed.length ? { label: $t('Undo'), run: () => put('back') } : null)
  } catch (err) { toast(cleanError(err)) }
}

// ---- tags and stars -----------------------------------------------------------

export function tagFiles (anchor, files) {
  const has = (f, name) => (f.tags || []).some((t) => t.name.toLowerCase() === name.toLowerCase())
  const names = allTags().map((t) => t.name)
  pickList(anchor, {
    items: names.map((name) => ({ id: name, name: `#${name}` })),
    chosen: names.filter((name) => files.every((f) => has(f, name))),
    many: true,
    placeholder: $t('Find or create a tag…'),
    create: (name) => name.replace(/^#+\s*/, ''),
    onPick: async (name, on) => {
      try { for (const f of files) if (has(f, name) !== on) await cp.setTag(f.docId, name, on, { mine: true }) } catch (err) { toast(cleanError(err)) }
    }
  })
}

export async function starFiles (files, on) {
  for (const f of files) if (Boolean(f.starred) !== on) await cp.starFile(f.docId, on)
}

// ---- a .zip ---------------------------------------------------------------------

let zipping = false
cp.onZipProgress((n, of) => { if (zipping && of > 20) toast($t('Saving {n} of {of}…', { n: n + 1, of }), null, { timeout: 60000 }) })

export async function saveZip (items) {
  const list = []
  const add = (f, dir) => { if (!f.trashedAt && f.kind !== 'folder') list.push({ docId: f.docId, dir }) }
  const walk = (folder, dir) => {
    for (const f of state.files) if (f.folderId === folder.id) add(f, dir)
    for (const f of state.folders) if (f.parentId === folder.id) walk(f, [...dir, f.name])
  }
  for (const f of filesOf(items)) add(f, [])
  for (const { kind, id } of items) if (kind === 'folder' && folderById(id)) walk(folderById(id), [folderById(id).name])
  if (!list.length) { toast($t('There are no files to save.')); return }
  zipping = true
  try {
    const res = await cp.saveZip(list, items.length === 1 ? nameOf(items[0]) : folderPath(state.folderId).at(-1)?.name || $t('Files'))
    if (!res) return
    const left = res.left.slice(0, 3).map((t) => $t('“{name}”', { name: t }))
    if (res.left.length > 3) left.push($t('{n} more', { n: res.left.length - 3 }))
    toast([$t('Saved {n, plural, one {# file} other {# files}} in {name}', { n: res.done, name: res.name }), left.length ? $t('Not included: {names}. Open {n, plural, one {it} other {them}} and choose Export', { names: listed(left), n: res.left.length }) : null].filter(Boolean).join('. '), null, left.length ? { timeout: 12000 } : undefined)
  } catch (err) { toast(cleanError(err)) } finally { zipping = false }
}

// ---- the trash ------------------------------------------------------------------

export async function trashFiles (files) {
  // (A task goes from its project, for everyone, as it does on the board.)
  const from = new Map(files.filter((f) => f.kind === 'task' && f.projects?.some((p) => !p.linked)).map((f) => [f.docId, f.folderId]))
  for (const f of files) {
    if (from.has(f.docId)) await cp.moveFile(f.docId, null)
    await cp.trashFile(f.docId)
  }
  toast(files.length === 1 ? $t('Moved “{title}” to the trash', { title: files[0].title || $t('Untitled') }) : $t('Moved {n} files to the trash', { n: files.length }), {
    label: $t('Undo'),
    run: async () => { for (const f of files) { await cp.untrashFile(f.docId); if (from.has(f.docId)) await cp.moveFile(f.docId, from.get(f.docId)) } }
  })
}

export async function restoreFiles (files) {
  for (const f of files) await cp.untrashFile(f.docId)
  toast(files.length === 1 ? $t('Restored “{title}”', { title: files[0].title }) : $t('Restored {n} files', { n: files.length }))
}

export async function deleteForGood (files) {
  const one = files.length === 1 ? files[0] : null
  const body = !one
    ? $t('They’re deleted from all of your computers. People you shared them with keep their copies. This can’t be undone.')
    : one.role === 'owner'
      ? $t('This deletes your copy from all of your computers. People you shared it with keep their copies. This can’t be undone.')
      : $t('Shared by {name}. This deletes only your copy, from all of your computers.', { name: one.owner?.name || $t('someone') })
  if (!await confirmAction({ title: one ? $t('Delete “{title}”?', { title: one.title }) : $t('Delete {n} files?', { n: files.length }), body, confirm: $t('Delete') })) return
  for (const f of files) await cp.removeFile(f.docId)
  toast(one ? $t('Deleted') : $t('Deleted {n, plural, one {# file} other {# files}}', { n: files.length }))
}
