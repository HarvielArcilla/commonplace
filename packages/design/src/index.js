// commonDesign app descriptor: what commonDrive needs to create, preview,
// merge and restore designs. The canvas itself lives in the desktop app.
//
// A design is kept the way a board is (one Y.Map per shape), so it merges,
// keeps history and settles conflicts shape by shape the same way.

import { whiteboardApp } from '@commonplace/whiteboard'
import { initDesign, preview } from './model.js'

export const designApp = {
  type: 'design',
  kind: 'design',
  name: 'Design',
  description: 'Posters, social images and screen mockups: frames in set sizes, with shapes, text, images and components. Exports .png, .svg and .pdf.',
  schemaVersion: 1,
  exports: ['png', 'svg', 'pdf'],
  initContent (ydoc) { initDesign(ydoc) },
  preview,
  thumbnail: whiteboardApp.thumbnail,
  units: whiteboardApp.units,
  resolve: whiteboardApp.resolve,
  snapshotUnit: whiteboardApp.snapshotUnit,
  templates: [],
  history: whiteboardApp.history
}

export default designApp
