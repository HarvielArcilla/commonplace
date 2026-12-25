// Running a notebook's code (run/) and typesetting LaTeX (tex/), here, when
// the person asks.

import { $t } from '@commonplace/words'
import { dialog } from 'electron'
import fsSync from 'node:fs'
import path from 'node:path'
import { runsAs } from '@commonplace/notebook/model'
import { Runs, LANGUAGES } from '../run/index.js'

export function registerRunning (handle, main) {
  // Notebooks: code runs only when it's asked to from this window, and only
  // after a yes to this question, asked here so nothing shown in the window
  // can answer it.
  main.runs = new Runs({ tell: (docId, said) => main.send('run:said', docId, said), chosen: (lang) => main.readSettings().run?.[lang] || null })
  const mayRun = new Set()
  const folderOf = (docId) => { const p = main.localDocs?.has(docId) ? main.localDocs.pathOf(docId) : main.drive.diskPath(docId); return p ? path.dirname(p) : null }
  const agreed = async (docId, lang) => {
    if (mayRun.has(docId) || main.readSettings().runTrusted?.includes(docId)) return true
    const file = main.localDocs?.has(docId) ? null : main.drive.describe(docId)
    const shared = Boolean(file && (file.role !== 'owner' || file.members?.length > 1))
    const { response, checkboxChecked } = await dialog.showMessageBox(main.win, {
      type: 'question',
      message: $t('Run this notebook’s {LANGUAGES} code on your computer?', { LANGUAGES: LANGUAGES[lang] }),
      detail: $t('It runs with your permissions. It can read, change and delete your files, and use the internet. {hasShared, select, true {Other people can edit this notebook, so read each cell before you run it. No one else can run code on your computer.} other {Run only code that you wrote or trust.}}', { hasShared: Boolean(shared) }),
      buttons: [$t('Run'), $t('Don’t run')],
      defaultId: 1,
      cancelId: 1,
      ...(shared ? {} : { checkboxLabel: $t('Always run this notebook without asking') })
    })
    if (response !== 0) return false
    mayRun.add(docId)
    if (checkboxChecked && !shared) main.writeSettings({ runTrusted: [...(main.readSettings().runTrusted || []), docId].slice(-500) })
    return true
  }
  let asking = null // (one question, however many cells wait on it)
  handle('run:cell', async (_e, docId, cell) => {
    const lang = runsAs(String(cell?.lang || '').toLowerCase())
    if (!LANGUAGES[lang]) throw new Error($t('commonNotebooks supports Python, R and Octave. {lang} isn’t supported yet.', { lang: cell?.lang || $t('This language') }))
    asking ||= agreed(String(docId), lang).finally(() => { asking = null })
    if (!await asking) return false
    await main.runs.run(String(docId), { lang, dir: folderOf(String(docId)), cellId: String(cell.cellId), code: String(cell.code) })
    return true
  })
  handle('run:stop', (_e, docId) => main.runs.stop(String(docId)))
  handle('run:restart', (_e, docId) => main.runs.restart(String(docId)))
  handle('run:state', (_e, docId) => main.runs.state(String(docId)))
  handle('run:programs', (_e, docId, lang) => (mayRun.has(String(docId)) || main.readSettings().runTrusted?.includes(String(docId)) ? main.runs.programs(String(lang), folderOf(String(docId))) : []))
  handle('run:choose', async (_e, docId, lang, file) => {
    const list = await main.runs.programs(String(lang), folderOf(String(docId)))
    if (!LANGUAGES[lang] || !list.some((p) => p.file === file)) return
    main.writeSettings({ run: { ...main.readSettings().run, [lang]: file } })
    main.runs.restart(String(docId))
  })

  // LaTeX (tex/): the file on disk where there is one, so what it's made of
  // is found beside it; else its text on its own.
  handle('tex:run', async (_e, docId, text, name) => {
    main.localDocs?.flush(docId)
    const file = main.localDocs?.has(docId) ? main.localDocs.pathOf(docId) : main.drive.diskPath(docId)
    const same = file && fsSync.existsSync(file) && fsSync.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n') === String(text)
    return main.tex.typeset(String(docId), { file: same ? file : null, text: String(text), name: String(name || 'document.tex') })
  })
  handle('tex:line', (_e, docId, at) => main.tex.lineAt(String(docId), Number(at?.page), Number(at?.x), Number(at?.y)))
  handle('tex:place', (_e, docId, line) => main.tex.placeOf(String(docId), Number(line)))
  handle('tex:close', (_e, docId) => main.tex.close(String(docId)))
  handle('tex:save', (_e, docId) => {
    const pdf = main.tex.pdfOf(String(docId))
    if (!pdf) throw new Error($t('There are no pages yet.'))
    const file = main.localDocs?.has(docId) ? main.localDocs.pathOf(docId) : null
    return main.saveAs(file ? file.replace(/\.[^.]+$/, '') : main.drive.describe(String(docId))?.title?.replace(/\.[^.]+$/, '') || $t('Document'), 'pdf', pdf, 'PDF')
  })
}
