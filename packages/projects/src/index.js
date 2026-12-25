// commonProjects app descriptor: what a piece of work is for, and how it's
// arranged. The folder it's in is the project, its tasks files in there.

import { $t } from '@commonplace/words'
import { CARDS } from '@commonplace/tasks/where'
import { initProject, readProject, PLAN, LINKED, STATUSES } from './model.js'
import { board, TASK_ROOTS } from '@commonplace/tasks'
import { thumbnail } from '@commonplace/tasks/model'
import { projectTemplates } from './templates.js'

export const projectsApp = {
  type: 'project',
  kind: 'project',
  name: $t('Project'),
  description: $t('A folder with a goal and tasks. Add a calendar, sprints or requests as needed.'),
  schemaVersion: 1,
  exports: ['csv', 'md'],
  words: (ydoc) => readProject(ydoc).goal,
  linksTo: (ydoc) => readProject(ydoc).linked.map((l) => l.id),
  initContent (ydoc) { initProject(ydoc, ydoc.getMap('meta').get('title')) },
  preview (ydoc) {
    const p = readProject(ydoc)
    return [STATUSES[p.status], p.goal.replace(/\s+/g, ' ').trim()].filter(Boolean).join(' · ')
  },
  // What the Drive knows of it without opening it (drive/parts/projects.js).
  work: readProject,
  // (Its lists and tasks in miniature, for a template.)
  thumbnail: (ydoc) => (ydoc.getMap(CARDS).size ? thumbnail(ydoc) : null),
  templates: projectTemplates,
  ...board,
  history: { roots: [{ name: PLAN, type: 'map' }, { name: LINKED, type: 'map' }, ...TASK_ROOTS] }
}

export default projectsApp
