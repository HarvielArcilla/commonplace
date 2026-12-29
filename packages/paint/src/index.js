// commonPaint app descriptor: what commonDrive needs to create, preview and
// restore paintings. The easel itself lives in the desktop app.

import { $t } from '@commonplace/words'
import { initPainting, preview, thumbnail, PAINT, LAYERS } from './model.js'
import { BRUSHES } from './brushes.js'

export const paintApp = {
  type: 'paint',
  kind: 'paint',
  name: $t('Painting'),
  description: $t('Paint and draw together, with layers, masks and textured brushes that respond to pressure and tilt. Also animates, and retouches photos. Opens Photoshop files with their layers, and Photoshop brushes. Exports .png, .jpg and .psd.'),
  schemaVersion: 1,
  initContent (ydoc) { initPainting(ydoc) },
  preview,
  thumbnail,
  templates: [],
  history: { roots: [{ name: PAINT, type: 'map' }, { name: LAYERS, type: 'map' }, { name: BRUSHES, type: 'map' }] }
}

export default paintApp
