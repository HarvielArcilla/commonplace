// commonMusic app descriptor: what commonDrive needs to create, preview and
// restore songs. The studio itself lives in the desktop app.

import { $t } from '@commonplace/words'
import { ROOTS, preview, thumbnail } from './model.js'
import { TEMPLATES } from './templates.js'

export const musicApp = {
  type: 'music',
  kind: 'music',
  name: $t('Song'),
  description: $t('Make music together: instruments, drums, recordings, a mixer and effects. Reads MIDI, MusicXML, SoundFonts and DAWproject; saves .wav, .m4a and .mid.'),
  schemaVersion: 1,
  exports: ['wav', 'm4a', 'ogg', 'stems', 'mid', 'dawproject'],
  initContent () {},
  preview,
  thumbnail,
  templates: TEMPLATES,
  history: { roots: ROOTS.map((name) => ({ name, type: 'map' })) }
}

export default musicApp
