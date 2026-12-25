// Dashboards: what commonDrive needs to create, preview and restore them.
// They're part of commonSheets; the window's side is
// apps/desktop/renderer/dashboard-view.js.

import { ROOTS, SHOWN, preview, thumbnail, words } from './model.js'

export { SHOWN }

export const dashboardApp = {
  type: 'dashboard',
  kind: 'dashboard',
  name: 'Dashboard',
  description: 'Charts and numbers from your spreadsheets, tables, projects and data files, on one page that stays up to date.',
  schemaVersion: 1,
  exports: ['pdf'],
  initContent () {},
  preview,
  words,
  thumbnail,
  // (What each tile came to isn't in the history: it follows from its file.)
  history: { roots: ROOTS.map((name) => ({ name, type: 'map' })) }
}

export default dashboardApp
