// Writing down what's said (speech.js), for the window.

import { app, dialog } from 'electron'
import path from 'node:path'
import { canEdit } from '@commonplace/core'
import { Speech } from '../speech.js'
import { writtenPages } from '../written-pages.js'

export function registerSpeech (handle, main) {
  const speech = new Speech({ dir: path.join(app.getPath('userData'), 'speech'), onChange: (state) => main.send('speech:state', state) })
  handle('speech:state', () => speech.state())
  handle('speech:get', () => speech.get())
  handle('speech:stop', () => speech.stop())
  handle('speech:forget', () => speech.forget())
  handle('speech:choose', async () => {
    const { canceled, filePaths: [file] } = await dialog.showOpenDialog(main.win, { properties: ['openFile'], filters: [{ name: speech.model.file, extensions: ['bin'] }] })
    return canceled || !file ? speech.state() : speech.take(file)
  })
  handle('speech:hear', (_e, sound, language) => speech.hear(sound, String(language || 'auto')))
  // The page it's written on, in the same folder as what it's about (a file,
  // or a folder itself): begun, and added to as more is said.
  const folderBeside = (id) => {
    const { drive } = main
    const folders = drive.listFolders()
    const folderId = folders.some((f) => f.id === id) ? id : drive.files.has(id) ? drive.describe(id).folderId || null : null
    const f = folderId && folders.find((x) => x.id === folderId)
    return f && (!f.role || canEdit(f.role)) ? folderId : null
  }
  handle('speech:page', async (_e, about) => {
    const folderId = folderBeside(String(about?.beside || ''))
    const docId = await writtenPages(main.drive).said({ title: String(about?.title || ''), folderId, people: (about?.people || []).map(String), call: Boolean(about?.call) })
    return { docId, shared: (main.drive.describe(docId)?.members || []).length > 1 }
  })
  handle('speech:add', (_e, docId, lines) => writtenPages(main.drive).saidMore(String(docId), lines))
}
