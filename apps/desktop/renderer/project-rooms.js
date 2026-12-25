// A project's rooms, along the top of each. Every project has Home, Tasks
// and Files, which is its folder in the Drive. Calendar, Sprints and
// Requests are there once someone adds them, for everyone in it; taking one
// away hides it and deletes nothing.

import { $t } from '@commonplace/words'
import { el, openMenu, promptText, toast, cleanError } from './ui.js'
import { icons } from './icons.js'
import { state, cp, openFile, can } from './state.js'

const EXTRA = {
  calendar: { name: $t('Calendar'), hint: $t('Deadline, milestones, due dates and meetings in a month view'), icon: icons.calendar },
  sprints: { name: $t('Sprints'), hint: $t('Plan work in cycles of a week or two, with a backlog'), icon: icons.tasks },
  requests: { name: $t('Requests'), hint: $t('Other people send this project requests and follow their progress'), icon: icons.inbox }
}

// Its folder in the Drive, rather than its home.
export const openFiles = (folderId) => window.dispatchEvent(new CustomEvent('commonplace:folder', { detail: folderId }))

const has = (project, room) => Boolean(project?.rooms?.[room] && (room !== 'requests' || project.queue))

// go(room): how the one who draws them moves between rooms.
export function roomTabs (projectId, at, { go = (room) => openFile(projectId, { room }) } = {}) {
  const f = state.files.find((x) => x.docId === projectId)
  const project = f?.project
  const tab = (id, name, run, extra = null) => el('button', { type: 'button', class: 'room', 'aria-current': id === at ? 'page' : null, onclick: () => { if (id !== at) run() } }, name, extra)
  const extra = (room) => (has(project, room) ? tab(room, EXTRA[room].name, () => go(room), room === 'requests' && project.queue.fresh ? el('span', { class: 'list-count', title: $t('{fresh} to review', { fresh: project.queue.fresh }) }, String(project.queue.fresh)) : null) : null)

  const turn = async (room, on) => {
    try {
      if (on && room === 'requests' && !project.queue) {
        const name = await promptText({ title: $t('Accept requests'), label: $t('Name'), value: `${f.title || 'Project'} requests`, confirm: $t('Start'), body: $t('People you share this with can send requests without joining the project. Each person sees only their own requests.') })
        if (!name) return
        await cp.work('createQueue', name, { goesTo: projectId })
      } else await cp.work('setRoom', projectId, room, on)
      if (on) setTimeout(() => go(room), 400)
      else { if (room === at) go('home'); toast($t('{name} hidden. Its content is kept.', { name: EXTRA[room].name }), { label: $t('Undo'), run: () => turn(room, true) }) }
    } catch (err) { toast(cleanError(err)) }
  }
  const menu = (e) => {
    const [on, off] = [Object.keys(EXTRA).filter((r) => has(project, r)), Object.keys(EXTRA).filter((r) => !has(project, r))]
    openMenu(e.currentTarget, [
      ...off.map((r) => ({ label: r === 'requests' && !project?.queue ? $t('Requests…') : EXTRA[r].name, hint: EXTRA[r].hint, icon: EXTRA[r].icon, onSelect: () => turn(r, true) })),
      on.length && off.length ? { sep: true } : null,
      ...on.map((r) => ({ label: $t('Hide {name}', { name: EXTRA[r].name }), onSelect: () => turn(r, false) }))
    ], { label: $t('Customize') })
  }
  return el('nav', { class: 'rooms', 'aria-label': $t('Project sections') },
    tab('home', $t('Home'), () => go('home')),
    tab('tasks', $t('Tasks'), () => go('tasks')),
    ...Object.keys(EXTRA).map(extra),
    project?.folderId ? tab('files', $t('Files'), () => openFiles(project.folderId)) : null,
    can(f, 'edit') ? el('button', { type: 'button', class: 'room room-add', 'aria-label': $t('Customize this project'), title: $t('Add a calendar, sprints or requests'), onclick: menu }, '+') : null)
}
