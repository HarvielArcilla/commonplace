// commonProjects app descriptor: what a piece of work is for, and its tasks,
// epics and sprints. The folder it's in is the project.

import { initProject, readProject, PLAN, LINKED, STATUSES } from './model.js'
import { tasksApp, TASK_ROOTS } from '@commonplace/tasks'
import { work } from '@commonplace/tasks/work'

export const projectsApp = {
  type: 'project',
  kind: 'project',
  name: 'Project',
  description: 'A folder with a goal, and everything to do for it: tasks, epics, sprints and a timeline, beside its files.',
  schemaVersion: 1,
  exports: ['csv', 'md'],
  initContent (ydoc) { initProject(ydoc, ydoc.getMap('meta').get('title')) },
  preview (ydoc) {
    const p = readProject(ydoc)
    return [STATUSES[p.status], p.goal.replace(/\s+/g, ' ').trim()].filter(Boolean).join(' · ')
  },
  // What the Drive knows of it without opening it (drive/parts/projects.js).
  work: (ydoc) => ({ ...readProject(ydoc), tasks: work(ydoc) }),
  units: tasksApp.units,
  resolve: tasksApp.resolve,
  snapshotUnit: tasksApp.snapshotUnit,
  history: { roots: [{ name: PLAN, type: 'map' }, { name: LINKED, type: 'map' }, ...TASK_ROOTS] }
}

export default projectsApp
