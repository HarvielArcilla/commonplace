// Everything else: the panel at the foot of the sidebar. The sidebar has a
// few places and what you pin; this has the rest (every kind of file, view
// and tag, and the trash), each with a pin to keep it in the sidebar.

import { el, svg, openMenu, closeMenu } from './ui.js'
import { icons, kindIcon } from './icons.js'
import { state } from './state.js'
import { goApp, goView, here, isPinned, togglePin } from './drive-nav.js'
import { allTags } from './tags-view.js'

// The Drive's views, by the filter each stands for.
export const VIEWS = {
  all: { name: 'My Drive', icon: icons.folder },
  recent: { name: 'Recent', icon: icons.clock },
  starred: { name: 'Starred', icon: icons.star },
  shared: { name: 'Shared with me', icon: icons.sharedFolder },
  mine: { name: 'Owned by me', icon: icons.person },
  work: { name: 'My work', icon: icons.work },
  requests: { name: 'Requests', icon: icons.inbox },
  summary: { name: 'Summary', icon: icons.chart },
  trash: { name: 'Trash', icon: icons.trash }
}
// An app's files together: "Spreadsheets".
export const manyOf = (app) => ({ markdown: 'Documents', code: 'Code', mail: 'Mail', contacts: 'Contacts' })[app.kind] || `${app.name}s`

const LISTED = ['recent', 'starred', 'shared', 'mine', 'requests', 'summary', 'trash']

export function openMore (anchor) {
  const at = here()
  const pin = (type, id) => {
    const b = el('button', { type: 'button', class: 'more-pin', onclick: () => { togglePin(type, id); say() } })
    const say = () => { const on = isPinned(type, id); b.replaceChildren(svg(icons.pin)); b.setAttribute('aria-pressed', String(on)); b.title = on ? 'Remove from the sidebar' : 'Keep in the sidebar'; b.setAttribute('aria-label', b.title) }
    say()
    return b
  }
  const entry = (key, icon, name, go, type, id) => el('div', { class: 'more-item' },
    el('button', { type: 'button', class: 'more-go', 'aria-current': key === at ? 'page' : null, onclick: () => { closeMenu(); go() } }, icon, el('span', {}, name)), pin(type, id))
  const block = (name, ...items) => el('section', {}, el('h2', {}, name), el('div', { class: 'more-grid' }, ...items))
  const tags = allTags()
  openMenu(anchor, [{
    custom: el('div', { class: 'more' },
      block('Apps', ...state.apps.map((a) => { const icon = svg(kindIcon(a.kind)); icon.classList.add(`kind-${a.kind}`); return entry(`app:${a.kind}`, icon, manyOf(a), () => goApp(a.kind), 'app', a.kind) })),
      block('Views', ...LISTED.map((id) => entry(`view:${id}`, svg(VIEWS[id].icon), VIEWS[id].name, () => goView(id), 'view', id))),
      tags.length ? block('Tags', ...tags.map((t) => { const id = `tag:${t.name.toLowerCase()}`; return entry(`view:${id}`, svg(icons.tag), t.name, () => goView(id), 'view', id) })) : null)
  }], { label: 'Everything else' }).querySelector('.more-go').focus()
}
