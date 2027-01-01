// On this computer: folders shown as they are (local-docs.js), Git in them,
// and their files' own history.

import { $t } from '@commonplace/words'
import { app, dialog, shell } from 'electron'
import fsSync from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileKind, safeFileName } from '@commonplace/drive'
import { MAX_ARCHIVE_BYTES } from '../mail.js'

export function registerLocal (handle, main) {
  // On this computer: folders you add, shown as they are (local-docs.js).
  handle('local:roots', () => main.localFolders.roots())
  handle('local:ready', main.windowIsReady)
  handle('local:suggest', () => {
    const have = new Set(main.localFolders.roots().filter((r) => !r.visiting).map((r) => r.path))
    return ['desktop', 'documents', 'downloads'].map((k) => { try { return { name: { desktop: $t('Desktop'), documents: $t('Documents'), downloads: $t('Downloads') }[k], path: app.getPath(k) } } catch { return null } })
      .filter((x) => x && fsSync.existsSync(x.path) && !have.has(x.path))
  })
  handle('local:add', async (_e, dir, name) => {
    if (!dir) {
      const { canceled, filePaths } = await dialog.showOpenDialog(main.win, { title: $t('Add a folder from this computer'), buttonLabel: $t('Add folder'), properties: ['openDirectory', 'createDirectory'] })
      if (canceled || !filePaths[0]) return null
      dir = filePaths[0]
    }
    const root = main.localFolders.add(String(dir), name ? String(name) : null)
    main.send('local:roots', main.localFolders.roots())
    return root
  })
  handle('local:remove', (_e, id) => { main.localFolders.remove(String(id)); main.send('local:roots', main.localFolders.roots()) })
  handle('local:list', (_e, id, rel) => {
    const far = main.farFiles.of(String(id))
    return far ? main.farFiles.list(far, String(rel || '')) : main.localFolders.list(String(id), String(rel || ''))
  })
  handle('local:describe', async (_e, id, rel, asCode) => {
    const met = main.farFiles.of(String(id)) ? await main.farFiles.meet(String(id), String(rel)) : {}
    return main.localDocs.describe(String(id), String(rel), { asCode: Boolean(asCode), ...met })
  })
  // My home server's folders: which, at the home server; and a file of theirs, saved here.
  handle('far:offered', () => main.drive.far.offered())
  handle('far:offer', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(main.win, { title: $t('Choose a folder to open from your other computers'), buttonLabel: $t('Add folder'), properties: ['openDirectory', 'multiSelections'] })
    if (!canceled) for (const p of filePaths) main.drive.far.offer(p)
  })
  handle('far:stopOffering', (_e, id) => main.drive.far.stopOffering(String(id)))
  handle('far:save', async (_e, id, rel) => {
    const { canceled, filePath } = await dialog.showSaveDialog(main.win, { title: $t('Save a copy'), defaultPath: path.join(app.getPath('downloads'), safeFileName(path.posix.basename(String(rel)))) })
    if (canceled || !filePath) return null
    await main.farFiles.saveAs(String(id), String(rel), filePath)
    return path.basename(filePath)
  })
  handle('local:open', (_e, id, rel, asCode) => main.localDocs.open(String(id), String(rel), { asCode: Boolean(asCode) }).then((r) => ({ ...r, left: r.left ? main.leftOut(r.left) : '' })))
  handle('local:newFolder', (_e, id, rel, name) => main.localFolders.newFolder(String(id), String(rel || ''), name ? String(name) : undefined))
  handle('local:newFile', (_e, id, rel, name) => main.localFolders.newFile(String(id), String(rel || ''), String(name)))
  handle('local:rename', (_e, id, rel, name) => main.localFolders.rename(String(id), String(rel), String(name)))
  handle('local:trash', (_e, id, rel) => main.localFolders.trash(String(id), String(rel)))
  handle('local:reveal', (_e, id, rel) => shell.showItemInFolder(main.localFolders.resolve(String(id), String(rel || '')).abs))
  handle('local:openElsewhere', async (_e, id, rel) => {
    const { abs } = main.localFolders.resolve(String(id), String(rel))
    if (fileKind(abs).risky) throw new Error($t('This type of file can run programs, so commonplace won’t open it. Open it from its folder only if you trust it.'))
    const problem = await shell.openPath(abs)
    if (problem) throw new Error(problem)
  })
  // Where a file is on disk (on this computer, or in a space kept as files), to tell an AI or a terminal.
  handle('files:diskPath', (_e, docId) => (main.localDocs?.has(String(docId)) ? main.localDocs.pathOf(String(docId)) : main.drive.diskPath(String(docId))))
  handle('local:path', (_e, id, rel) => main.localFolders.resolve(String(id), String(rel || '')).abs)

  // Git, in a folder on this computer (git.js). What went wrong comes back
  // as an answer, so the window can tell which kind it was.
  const inFolder = (id, rel) => main.localFolders.resolve(String(id), String(rel || '')).abs
  const GIT_CALLS = {
    state: (dir) => main.git.state(dir),
    diff: (dir, file, options) => main.git.diff(dir, String(file), options || {}),
    history: (dir, options) => main.git.history(dir, options || {}),
    commitFiles: (dir, id) => main.git.commitFiles(dir, id),
    lastCommitted: (dir, rel) => main.git.lastCommitted(dir, String(rel)),
    branches: (dir) => main.git.branches(dir),
    hooks: (dir) => main.git.hooks(dir),
    commit: (dir, files, message, options) => main.git.commit(dir, files.map(String), message, options || {}),
    setWho: (dir, name, email) => main.git.setWho(dir, name, email),
    putBack: (dir, changes) => main.git.putBack(dir, changes, (at) => shell.trashItem(at)),
    switchTo: (dir, name, options) => main.git.switchTo(dir, name, options || {}),
    merge: (dir, name) => main.git.merge(dir, name),
    stopMerging: (dir) => main.git.stopMerging(dir),
    fetch: (dir) => main.git.fetch(dir),
    pull: (dir) => main.git.pull(dir),
    push: (dir) => main.git.push(dir),
    start: (dir) => main.git.start(dir)
  }
  handle('git', async (_e, call, id, rel, ...args) => {
    if (!Object.hasOwn(GIT_CALLS, call)) throw new Error($t('Unknown action.'))
    try { return { ok: await GIT_CALLS[call](inFolder(id, rel), ...args) } } catch (err) { return { error: err.message, code: err.code || null, detail: err.detail || null } }
  })
  // A repository from elsewhere, into a folder they choose, and shown here.
  handle('git:clone', async (_e, url) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(main.win, { title: $t('Choose a location'), buttonLabel: $t('Choose this folder'), properties: ['openDirectory', 'createDirectory'] })
    if (canceled || !filePaths[0]) return null
    const root = main.localFolders.add(await main.git.clone(url, filePaths[0]))
    main.send('local:roots', main.localFolders.roots())
    return root
  })
  handle('local:history', (_e, id, rel) => main.localFolders.history(String(id), String(rel)))
  handle('local:restore', (_e, id, rel, versionId) => main.localFolders.restore(String(id), String(rel), String(versionId)))
  handle('local:mail', (_e, id, rel) => {
    const { mtime, size } = main.localFolders.stat(String(id), String(rel))
    return main.mail.readArchiveBytes(`local-${id}-${rel}`, `${mtime}-${size}`, rel, () => main.localFolders.read(String(id), String(rel), MAX_ARCHIVE_BYTES).bytes, () => main.localFolders.resolve(String(id), String(rel)).abs)
  })
  handle('local:mailAttachment', async (_e, id, rel, messageId, index) => {
    const a = await main.mail.attachment(`local-${id}-${rel}`, String(messageId), Number(index))
    if (!a) throw new Error($t('The attachment couldn’t be found.'))
    const { canceled, filePath } = await dialog.showSaveDialog(main.win, { title: $t('Save attachment'), defaultPath: path.join(app.getPath('downloads'), safeFileName(a.name)) })
    if (canceled || !filePath) return null
    await fs.writeFile(filePath, a.content)
    return path.basename(filePath)
  })
  // A copy in My Drive, to work on together (the file here stays as it is).
  handle('local:toDrive', async (_e, id, rel) => {
    // (One on my home server, by it: the copy comes here like any other file.)
    if (main.farFiles.of(String(id))) { await main.farFiles.copy(String(id), String(rel)); return { docId: null } }
    return main.copyToDrive(main.localFolders.resolve(String(id), String(rel)).abs)
  })
}
