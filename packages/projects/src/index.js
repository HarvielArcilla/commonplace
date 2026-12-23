// commonProjects app descriptor: a page that says what a piece of work is
// for and links the task boards, files and folders it's made of.

import { initProject, readProject, PLAN, LINKED, STATUSES } from './model.js'

export const projectsApp = {
  type: 'project',
  kind: 'project',
  name: 'Project',
  description: 'What a piece of work is for, how far along it is, and the task boards, files and folders that belong to it.',
  schemaVersion: 1,
  exports: [],
  initContent (ydoc) { initProject(ydoc) },
  preview (ydoc) {
    const p = readProject(ydoc)
    return [STATUSES[p.status], p.goal.replace(/\s+/g, ' ').trim()].filter(Boolean).join(' · ')
  },
  // What the Drive knows of it without opening it (drive/parts/projects.js).
  work: readProject,
  history: { roots: [{ name: PLAN, type: 'map' }, { name: LINKED, type: 'map' }] }
}

export default projectsApp
