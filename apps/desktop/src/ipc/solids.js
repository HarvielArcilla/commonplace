// commonSolids: parts from other CAD programs, kept beside the model they're
// in, and the outlines of words to cut into one.

import { $t } from '@commonplace/words'
import { dialog } from 'electron'
import path from 'node:path'
import { canEdit } from '@commonplace/core'
import { letters } from '../letters.js'

export function registerSolids (handle, main) {
  handle('solid:bring', async (_e, docId) => {
    const about = main.drive.describe(String(docId))
    if (about?.kind !== 'solid' || !canEdit(about.role)) throw new Error($t('You don’t have permission to edit this model.'))
    const { canceled, filePaths: [file] } = await dialog.showOpenDialog(main.win, { properties: ['openFile'], filters: [{ name: $t('CAD parts'), extensions: ['step', 'stp', 'brep'] }] })
    if (canceled || !file) return null
    const name = path.basename(file)
    return { id: await main.drive.upload(file, { folderId: about.folderId || null }), name, ext: /\.brep$/i.test(name) ? 'brep' : 'step' }
  })
  handle('type:letters', (_e, face, text, { weight, size } = {}) => letters(path.join(main.here, '../renderer/dist/type'), String(face), String(text), { weight: Number(weight) || 400, size: Math.round(Number(size)) || null }))
}
