// What points to a file: documents that mention it or show something from
// it, slides, tasks and projects that link it (drive/words.js).

import { $t } from '@commonplace/words'
import { el, svg, dialog } from './ui.js'
import { kindIcon } from './icons.js'
import { state, cp, openFile } from './state.js'

export async function linkedFrom (docId) {
  const links = await cp.backlinks(docId)
  const name = state.files.find((f) => f.docId === docId)?.title || 'this'
  await dialog({
    title: links.length ? $t('Links to {name}', { name }) : $t('Nothing links to {name} yet', { name }),
    body: links.length ? null : $t('To link to it, type @ and its name in a document or in any file’s comments, or add it to a task or a project. Links to it are listed here.'),
    fields: links.length ? [el('ul', { class: 'linked-list' }, ...links.map((l) => el('li', {}, el('button', { type: 'button', 'data-peek': l.docId, onclick: (e) => { e.currentTarget.closest('dialog').close(); openFile(l.docId) } }, kindOf(l), el('span', {}, l.title), l.context ? el('span', { class: 'context' }, l.context) : null))))] : [],
    confirm: $t('Done'),
    cancel: null
  })
}

function kindOf (l) { const icon = svg(kindIcon(l.kind)); icon.classList.add(`kind-${l.kind}`); return icon }
