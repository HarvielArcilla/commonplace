// commonSolids app descriptor: what commonDrive needs to create, preview and
// restore models. The window that makes them lives in the desktop app.

import { $t } from '@commonplace/words'
import { ROOTS, preview, thumbnail } from './model.js'
import { TEMPLATES } from './templates.js'

export const solidsApp = {
  type: 'solid',
  kind: 'solid',
  name: $t('3D model'),
  description: 'Design parts to make: sketch a shape, extrude it, drill it, round it, and change any size later. Reads STEP; saves STEP, .3mf and .stl for 3D printers, and drawings as PDF.',
  schemaVersion: 1,
  exports: ['step', '3mf', 'stl', 'obj', 'dxf', 'png', 'pdf', 'svg'],
  initContent () {},
  preview,
  thumbnail,
  templates: TEMPLATES,
  history: { roots: ROOTS.map((name) => ({ name, type: 'map' })) }
}

export default solidsApp
