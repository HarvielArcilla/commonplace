// commonPaint app descriptor: what commonDrive needs to create, preview and
// restore paintings. The easel itself lives in the desktop app.

import { $t } from '@commonplace/words'
import { initPainting, preview, thumbnail, PAINT, LAYERS } from './model.js'

export const paintApp = {
  type: 'paint',
  kind: 'paint',
  name: $t('Painting'),
  description: $t('Paint and draw together, with layers and pressure-sensitive brushes. Also retouches photos. Opens Photoshop files with their layers. Exports .png, .jpg and .psd.'),
  schemaVersion: 1,
  exports: ['png', 'jpg', 'psd'],
  initContent (ydoc) { initPainting(ydoc) },
  preview,
  thumbnail,
  templates: [],
  history: { roots: [{ name: PAINT, type: 'map' }, { name: LAYERS, type: 'map' }] }
}

export default paintApp
