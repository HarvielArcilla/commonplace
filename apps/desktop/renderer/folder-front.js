// A folder's home page, at its top: what it's for, and its latest updates.
// (packages/drive/src/parts/folders.js keeps which page it is.)

import { $t } from '@commonplace/words'
import { el, toast, cleanError } from './ui.js'
import { icons } from './icons.js'
import { state, cp, openFile, editorRole } from './state.js'
import { dayName } from './work-view.js'

const known = new Map() // folder -> what its front said last, so it's there at once

export function folderFront (folder) {
  if (!folder?.home || folder.project) return null
  const box = el('section', { class: 'front', 'aria-label': $t('Home page') })
  const draw = (f) => {
    box.hidden = !f
    if (!f) return
    box.replaceChildren(
      el('button', { type: 'button', class: 'front-page', onclick: () => openFile(f.docId) }, el('h2', {}, f.title), f.preview ? el('p', {}, f.preview) : null),
      f.updates.length ? el('div', { class: 'front-latest' }, el('h3', {}, $t('Latest')), el('ul', {}, ...f.updates.map((u) => el('li', {}, el('button', { type: 'button', 'data-peek': u.docId, onclick: () => openFile(u.docId) }, u.asked ? el('span', { class: 'front-new', title: $t('Your approval is requested') }) : null, u.title), u.date ? el('span', {}, dayName(u.date)) : null)))) : '')
  }
  draw(known.get(folder.id))
  cp.work('front', folder.id).then((f) => { known.set(folder.id, f); draw(f) }).catch(() => { box.hidden = true })
  return box
}

const mayChange = (f) => !f.shared || editorRole(f.role)
const go = async (work) => { try { return await work } catch (err) { toast(cleanError(err)) } }

// For a folder's menu.
export function homeEntry (f) {
  if (f.project || !mayChange(f)) return null
  if (f.home) return { label: $t('Remove home page'), hint: $t('The page itself isn’t deleted'), icon: icons.markdown, onSelect: () => go(cp.work('setHome', f.id, null)) }
  return { label: $t('Add a home page'), hint: $t('Purpose, updates and decisions, shown at the top'), icon: icons.markdown, onSelect: async () => { const docId = await go(cp.work('makeHome', f.id)); if (docId) openFile(docId) } }
}

// For a page's menu: the folder it's in could have it as its home.
export function asHomeEntry (f) {
  const folder = state.folders.find((x) => x.id === f.folderId)
  if (!folder || folder.project || !['markdown', 'paged'].includes(f.kind) || !mayChange(folder)) return null
  return folder.home === f.docId
    ? { label: $t('Remove as home page of {name}', { name: folder.name }), onSelect: () => go(cp.work('setHome', folder.id, null)) }
    : { label: $t('Set as home page of {name}', { name: folder.name }), onSelect: async () => { await go(cp.work('setHome', folder.id, f.docId)); toast($t('Set as the home page of {name}', { name: folder.name })) } }
}
