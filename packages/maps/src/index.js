// commonMaps app descriptor: what commonDrive needs to create, preview and
// restore maps, and what one is as a file on disk. The window that makes
// them lives in the desktop app.

import { $t } from '@commonplace/words'
import { ROOTS, preview, searchWords, thumbnail } from './model.js'
import { readText, writeText } from './text.js'

export const mapsApp = {
  type: 'map',
  kind: 'map',
  name: $t('Map'),
  description: $t('Places, routes and areas on a map, with notes. Imports and exports GPX, KML and GeoJSON.'),
  schemaVersion: 1,
  initContent () {},
  preview,
  thumbnail,
  words: searchWords,
  disk: { ext: 'map.geojson', editable: true, read: readText, write: writeText },
  history: { roots: ROOTS.map((name) => ({ name, type: 'map' })) }
}

export default mapsApp
