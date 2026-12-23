// commonProjects data model, on top of the file's Y.Doc. No DOM code.
//
//   ydoc.getMap('plan')    { goal: text, status, due: 'YYYY-MM-DD' or null,
//                            doneAt: ms or null }
//   ydoc.getMap('linked')  docId -> { by: userId, at: ms }
//   ydoc.getMap('given')   "<docId>/<userId>" -> an invite to that file,
//                          sealed so only that person can read it
//
// A project says why things belong together. It links to files and folders
// where they are: linking moves nothing and gives nobody access (its
// people see that something's linked, and who by, but open only what
// they've been given). Whoever may share a linked file can give it to the
// project's people from here; they choose to take it. What there is to do is on the task boards it links
// to; a project keeps no tasks of its own.

export const PLAN = 'plan'
export const LINKED = 'linked'
export const GIVEN = 'given'
export const STATUSES = { planned: 'Planned', active: 'Going', paused: 'On hold', done: 'Done' }
const DAY = /^\d{4}-\d{2}-\d{2}$/
const DOC = /^[0-9a-f]{32}$/
const MAX_LINKS = 500

export function initProject (ydoc) {
  ydoc.getMap(PLAN).set('status', 'active')
}

export function readProject (ydoc) {
  const p = ydoc.getMap(PLAN)
  const status = p.get('status') in STATUSES ? p.get('status') : 'active'
  return {
    goal: String(p.get('goal') || '').slice(0, 4000),
    status,
    due: DAY.test(p.get('due') || '') ? p.get('due') : null,
    doneAt: status === 'done' && Number.isFinite(p.get('doneAt')) ? p.get('doneAt') : null,
    linked: [...ydoc.getMap(LINKED)]
      .filter(([id, l]) => DOC.test(id) && l && typeof l === 'object')
      .map(([id, l]) => ({ id, by: typeof l.by === 'string' ? l.by : null, at: Number(l.at) || 0 }))
      .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))
      .slice(0, MAX_LINKS)
  }
}

export function setPlan (ydoc, patch, now = Date.now()) {
  const p = ydoc.getMap(PLAN)
  ydoc.transact(() => {
    if ('goal' in patch) p.set('goal', String(patch.goal || '').slice(0, 4000))
    if ('due' in patch) p.set('due', DAY.test(patch.due || '') ? patch.due : null)
    if (patch.status in STATUSES && patch.status !== p.get('status')) {
      p.set('status', patch.status)
      p.set('doneAt', patch.status === 'done' ? now : null)
    }
  })
}

// Links files and folders to the project, or takes them off it again.
export function link (ydoc, ids, by, now = Date.now()) {
  const map = ydoc.getMap(LINKED)
  ydoc.transact(() => { for (const id of ids) if (DOC.test(id) && !map.has(id) && map.size < MAX_LINKS) map.set(id, { by, at: now }) })
}

export function unlink (ydoc, id) {
  ydoc.transact(() => {
    ydoc.getMap(LINKED).delete(id)
    for (const key of [...ydoc.getMap(GIVEN).keys()]) if (key.startsWith(`${id}/`)) ydoc.getMap(GIVEN).delete(key)
  })
}
