// commonPaint app descriptor: what commonDrive needs to create, preview and
// restore paintings. The easel itself lives in the desktop app.

import { initPainting, preview, thumbnail, PAINT, LAYERS } from './model.js'

export const paintApp = {
  type: 'paint',
  kind: 'paint',
  name: 'Painting',
  description: 'Paint and doodle together, in layers, with brushes that feel the pen. Retouches photos too. Opens Photoshop files with their layers. Exports .png, .jpg and .psd.',
  schemaVersion: 1,
  exports: ['png', 'jpg', 'psd'],
  initContent (ydoc) { initPainting(ydoc) },
  preview,
  thumbnail,
  templates: [],
  history: { roots: [{ name: PAINT, type: 'map' }, { name: LAYERS, type: 'map' }] }
}

export default paintApp
