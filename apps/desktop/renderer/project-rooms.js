// A project's rooms, along the top of each: Home, Work, Requests (once it
// takes any) and Files, which is its folder in the Drive.

import { el, openMenu, promptText, toast, cleanError } from './ui.js'
import { icons } from './icons.js'
import { state, cp, openFile, can } from './state.js'

// Its folder in the Drive, rather than its home.
export const openFiles = (folderId) => window.dispatchEvent(new CustomEvent('commonplace:folder', { detail: folderId }))

// go(room): how the one who draws them moves between Home, Work and Requests.
export function roomTabs (projectId, at, { go = (room) => openFile(projectId, { room }) } = {}) {
  const f = state.files.find((x) => x.docId === projectId)
  const { folderId: folder, queue } = f?.project || {}
  const tab = (id, name, run, extra = null) => el('button', { type: 'button', class: 'room', 'aria-current': id === at ? 'page' : null, onclick: () => { if (id !== at) run() } }, name, extra)
  return el('nav', { class: 'rooms', 'aria-label': 'The project’s rooms' },
    tab('home', 'Home', () => go('home')),
    tab('work', 'Work', () => go('work')),
    queue ? tab('requests', 'Requests', () => go('requests'), queue.fresh ? el('span', { class: 'list-count', title: `${queue.fresh} to look at` }, String(queue.fresh)) : null) : null,
    folder ? tab('files', 'Files', () => openFiles(folder)) : null,
    can(f, 'edit') && !queue ? el('button', { type: 'button', class: 'room room-add', 'aria-label': 'Add a room', title: 'Add a room', onclick: (e) => openMenu(e.currentTarget, [
      { label: 'Requests', hint: 'Other people ask this project for work, and see how it’s going', icon: icons.inbox, onSelect: async () => {
        const name = await promptText({ title: 'Take requests', label: 'Name', value: `${f.title || 'Project'} requests`, confirm: 'Start', body: 'People you share it with can ask for things here without being in the project. Each sees only what they asked for.' })
        if (!name) return
        try { await cp.work('createQueue', name, { goesTo: projectId }); setTimeout(() => go('requests'), 400) } catch (err) { toast(cleanError(err)) }
      } }
    ], { label: 'Add a room' }) }, '+') : null)
}

