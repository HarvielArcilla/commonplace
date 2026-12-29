// Files changed here and saved again: PDFs (pdf-tools.js), what commonPhotos
// and commonVideo make, and highlights taken out of a book or PDF.

import { $t } from '@commonplace/words'
import { app, dialog } from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import { canEdit } from '@commonplace/core'
import { registerMusic } from './music.js'
import { registerSolids } from './solids.js'
import { registerSpeech } from './speech.js'
import { lightUrl } from '../file-stream.js'
import { pasteEdits } from '@commonplace/photos/model'
import { jpegLike } from '../jpeg.js'
import * as pdfTools from '../pdf-tools.js'

export function registerMedia (handle, main) {
  registerMusic(handle, main)
  registerSolids(handle, main)
  registerSpeech(handle, main)
  // Working on PDFs (pdf-tools.js). Changes become a new version of the
  // file (the old ones stay in its versions), or, for someone who can't
  // edit it, a copy in their My Drive. Splitting and merging make new files.
  // (A file on this computer is "local:<folder>:<path>": changed where it
  // is, with what it was before kept in its earlier versions.)
  const onDisk = (target) => { const m = /^local:([0-9a-f]+):([\s\S]+)$/.exec(String(target)); return m && { rootId: m[1], rel: m[2], dir: path.posix.dirname(m[2]).replace(/^\.$/, '') } }
  const pdfBytes = (docId) => {
    const at = onDisk(docId)
    if (at) return main.localFolders.read(at.rootId, at.rel, 512 * 1024 * 1024).bytes
    const bytes = main.drive.uploads.read(String(docId), 512 * 1024 * 1024)
    if (!bytes) throw new Error($t('This PDF hasn’t fully downloaded to this computer yet.'))
    return bytes
  }
  const pdfName = (docId) => onDisk(docId) ? path.posix.basename(onDisk(docId).rel) : main.drive.describe(String(docId))?.upload?.name || `${main.drive.describe(String(docId))?.title || $t('Document')}.pdf`
  const viaFile = main.withFile
  const pdfResult = async (docId, bytes, { copyName } = {}) => {
    const at = onDisk(docId)
    if (at) {
      if (pdfTools.isSigned(pdfBytes(docId))) throw new Error($t('This PDF has a digital signature, which any change would invalidate. Make a copy in My Drive and edit that instead.'))
      main.localFolders.write(at.rootId, at.rel, bytes)
      return { docId, local: true }
    }
    const d = main.drive.describe(String(docId))
    if (d && canEdit(d.role)) {
      await viaFile(pdfName(docId), bytes, (file) => main.drive.uploadVersion(String(docId), file))
      return { docId: String(docId), version: true }
    }
    const name = copyName || pdfName(docId).replace(/\.pdf$/i, ' ' + $t('(your copy).pdf'))
    return { docId: await viaFile(name, bytes, (file) => main.drive.upload(file, {})), copy: true }
  }
  handle('pdf:info', async (_e, docId) => {
    const bytes = pdfBytes(docId)
    return { pages: await pdfTools.pageCount(bytes), fields: await pdfTools.formFields(bytes).catch(() => []) }
  })
  handle('pdf:arrange', async (_e, docId, order) => pdfResult(docId, await pdfTools.arrangePages(pdfBytes(docId), order)))
  handle('pdf:fill', async (_e, docId, values, flatten) => pdfResult(docId, await pdfTools.fillForm(pdfBytes(docId), values, { flatten: Boolean(flatten) }), { copyName: pdfName(docId).replace(/\.pdf$/i, ' ' + $t('(filled in).pdf')) }))
  handle('pdf:sign', async (_e, docId, place) => {
    const png = Buffer.from(String(place?.png || '').replace(/^data:image\/png;base64,/, ''), 'base64')
    if (!png.length || png.length > 2 * 1024 * 1024) throw new Error($t('Draw your signature first.'))
    return pdfResult(docId, await pdfTools.placeSignature(pdfBytes(docId), { ...place, png }), { copyName: pdfName(docId).replace(/\.pdf$/i, ' (signed).pdf') })
  })
  // (Always a new file: a version of this one would keep the original beside it.)
  handle('pdf:redact', async (_e, docId, pages) => {
    const bytes = await pdfTools.redactPages(pdfBytes(docId), pages)
    const name = pdfName(docId).replace(/(\.pdf)?$/i, ' (redacted).pdf')
    const at = onDisk(docId)
    if (at) return main.localFolders.newFile(at.rootId, at.dir, name, bytes)
    return viaFile(name, bytes, (file) => main.drive.upload(file, { folderId: main.drive.describe(String(docId))?.folderId || null }))
  })
  handle('pdf:stamp', async (_e, docId, what) => pdfResult(docId, await pdfTools.stampPages(pdfBytes(docId), what || {})))
  handle('pdf:split', async (_e, docId, ranges) => {
    const parts = await pdfTools.splitPages(pdfBytes(docId), ranges)
    const base = pdfName(docId).replace(/\.pdf$/i, '')
    const folderId = main.drive.describe(String(docId))?.folderId || null
    const at = onDisk(docId)
    const made = []
    for (let i = 0; i < parts.length; i++) {
      const [from, to] = ranges[i]
      const name = $t('{base} ({isFrom, select, true {page {from}} other {pages {from}–{to}}}).pdf', { base, from, to, isFrom: from === to })
      made.push(at ? main.localFolders.newFile(at.rootId, at.dir, name, parts[i]) : await viaFile(name, parts[i], (file) => main.drive.upload(file, { folderId })))
    }
    return made
  })
  handle('pdf:merge', async (_e, docIds) => {
    const ids = (docIds || []).map(String)
    const bytes = await pdfTools.mergePdfs(ids.map(pdfBytes))
    const names = ids.map((id) => pdfName(id).replace(/\.pdf$/i, ''))
    const name = $t('{isNamesCount, select, true {{names} and {namesCount} more} other {{names2}}}.pdf', { names: names.length > 2 ? names[0] : '', namesCount: names.length > 2 ? names.length - 1 : '', names2: !(names.length > 2) ? names.join(' + ') : '', isNamesCount: names.length > 2 })
    const at = onDisk(ids[0])
    if (at) return main.localFolders.newFile(at.rootId, at.dir, name, bytes)
    return viaFile(name, bytes, (file) => main.drive.upload(file, { folderId: main.drive.describe(ids[0])?.folderId || null }))
  })
  // Highlights in the PDF itself (one on this computer keeps its own).
  handle('pdf:highlights', (_e, docId) => pdfTools.readHighlights(pdfBytes(docId)))
  handle('pdf:highlight', async (_e, docId, h) => pdfResult(docId, await pdfTools.addHighlights(pdfBytes(docId), [{ ...h, author: main.drive.me().name, at: Date.now() }])))
  handle('pdf:change-highlight', async (_e, docId, which, patch) => pdfResult(docId, await pdfTools.changeHighlight(pdfBytes(docId), which, patch)))
  // Something made from a file, as a new one next to it: { docId }, or { rel }.
  handle('file:beside', async (_e, docId, name, bytes) => {
    const buf = Buffer.from(bytes)
    if (!buf.length || buf.length > 2 ** 31) throw new Error($t('That file couldn’t be created.'))
    const clean = String(name).replace(/[/\\:*?"<>|]+/g, '-').slice(0, 200)
    const at = onDisk(docId)
    if (at) return { rel: main.localFolders.newFile(at.rootId, at.dir, clean, buf) }
    return { docId: await viaFile(clean, buf, (file) => main.drive.upload(file, { folderId: main.drive.describe(String(docId))?.folderId || null })) }
  })
  // commonPhotos: an edited picture, as a new file beside the photo or a
  // copy on disk (the photo itself never changes).
  handle('photos:save', async (_e, docId, name, bytes, where) => {
    const buf = Buffer.from(bytes)
    if (!buf.length || buf.length > 512 * 1024 * 1024) throw new Error($t('That image couldn’t be created.'))
    const clean = String(name || 'Photo.jpg').replace(/[/\\:*?"<>|]+/g, '-').slice(0, 200)
    const at = onDisk(docId)
    if (at && where !== 'disk') {
      const out = jpegLike(main.localFolders.read(at.rootId, at.rel, 512 * 1024 * 1024).bytes, buf)
      if (where !== 'file') return main.localFolders.newFile(at.rootId, at.dir, clean, out)
      main.localFolders.write(at.rootId, at.rel, out)
      return at.rel
    }
    if (where === 'disk') {
      const ext = path.extname(clean).slice(1) || 'jpg'
      const { canceled, filePath } = await dialog.showSaveDialog(main.win, { title: $t('Save a copy'), defaultPath: clean, filters: [{ name: $t('Image'), extensions: [ext] }] })
      if (canceled || !filePath) return null
      await fs.writeFile(filePath, buf)
      return path.basename(filePath)
    }
    return viaFile(clean, buf, (file) => main.drive.upload(file, { folderId: main.drive.describe(String(docId))?.folderId || null }))
  })
  // One photo's edits put on others that this person can edit.
  handle('photos:edit', (_e, docIds, edits) => {
    for (const id of (docIds || []).map(String)) {
      const doc = main.drive.getDoc(id)
      if (!doc || !canEdit(main.drive.describe(id)?.role)) throw new Error($t('You don’t have permission to edit one of these photos.'))
      pasteEdits(doc.ydoc, edits)
    }
  })

  // A video with its edits, made by the window and written as it comes:
  // over the file on this computer, beside it, next to the upload in the
  // Drive, or where the person picks.
  handle('video:begin', async (_e, docId, name, where, bytes) => {
    const at = onDisk(docId)
    const size = Math.max(0, Number(bytes) || 0)
    if (where === 'disk') {
      const { canceled, filePath } = await dialog.showSaveDialog(main.win, { title: $t('Save a copy'), defaultPath: path.join(app.getPath('videos'), String(name).replace(/[/\\:*?"<>|]+/g, '-')), filters: [{ name: $t('Video'), extensions: [path.extname(String(name)).slice(1) || 'mp4'] }] })
      if (canceled || !filePath) return null
      return main.videoSaves.begin({ dir: path.dirname(filePath), name, bytes: size, done: async (file) => { await fs.rename(file, filePath); return { name: path.basename(filePath) } } })
    }
    if (at) {
      const dir = path.dirname(main.localFolders.resolve(at.rootId, at.rel).abs)
      return main.videoSaves.begin({
        dir,
        name,
        bytes: size,
        done: async (file, clean) => {
          if (where === 'file') return { rel: at.rel, trashed: await main.localFolders.replaceWith(at.rootId, at.rel, file) }
          const rel = main.localFolders.moveIn(at.rootId, at.dir, clean, file)
          return { rel, name: path.posix.basename(rel) }
        }
      })
    }
    if (size > main.drive.policy.get('maxFileBytes') * 1.5) throw new Error($t('This would exceed your file size limit. Choose a smaller size, or save a copy on this computer.'))
    const dir = await fs.mkdtemp(path.join(app.getPath('temp'), 'commonplace-video-'))
    return main.videoSaves.begin({
      dir,
      name,
      bytes: size,
      done: async (file, clean) => {
        try {
          const named = path.join(dir, clean)
          await fs.rename(file, named)
          return { docId: await main.drive.upload(named, { folderId: main.drive.describe(String(docId))?.folderId || null }) }
        } finally { await fs.rm(dir, { recursive: true, force: true }) }
      }
    })
  })
  handle('video:write', (_e, id, at, bytes) => main.videoSaves.write(String(id), at, bytes))
  handle('video:finish', (_e, id) => main.videoSaves.finish(String(id)))
  handle('video:cancel', (_e, id) => main.videoSaves.cancel(String(id)))
  // Lighter copies of heavy videos, to edit with (light-copies.js).
  handle('light:find', (_e, src) => { const id = main.lightCopies.find(String(src)); return id && lightUrl(id) })
  handle('light:begin', (_e, src, bytes) => main.lightCopies.begin(String(src), Math.max(0, Number(bytes) || 0)))
  handle('light:write', (_e, id, at, bytes) => main.lightCopies.write(String(id), at, bytes))
  handle('light:finish', (_e, id) => lightUrl(main.lightCopies.finish(String(id))))
  handle('light:cancel', (_e, id) => main.lightCopies.cancel(String(id)))
  // Highlights out of commonplace: written into a copy of the PDF, or as
  // Markdown or W3C Web Annotations (made by the window), saved where the
  // person picks.
  handle('pdf:export-highlights', async (_e, docId, format, payload) => {
    const base = pdfName(docId).replace(/\.pdf$/i, '')
    const kinds = { pdf: ['PDF', 'pdf', ' (highlighted)'], md: [$t('Markdown'), 'md', ' highlights'], json: [$t('Web Annotations'), 'jsonld', ' highlights'] }
    const [label, ext, suffix] = kinds[format] || kinds.md
    const { canceled, filePath } = await dialog.showSaveDialog(main.win, { title: $t('Save highlights'), defaultPath: `${base}${suffix}.${ext}`, filters: [{ name: label, extensions: [ext] }] })
    if (canceled || !filePath) return null
    const bytes = format === 'pdf' ? await pdfTools.addHighlights(pdfBytes(docId), payload) : Buffer.from(String(payload ?? ''), 'utf8')
    await fs.writeFile(filePath, bytes)
    return path.basename(filePath)
  })
}
