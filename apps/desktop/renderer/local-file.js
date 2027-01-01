// A file on this computer that isn't one of ours to edit as a document: a
// photo, a video, a PDF, a book, mail, a database. Shown in a tab, where it
// is, by the same viewers and editors as an upload in the Drive
// (file-view.js). Edits to a photo or a video are only in the tab until
// they're saved, over the file or beside it.

import { $t } from '@commonplace/words'
import { $, el, ago, toast, cleanError } from './ui.js'
import { icons } from './icons.js'
import { cp, formatBytes } from './state.js'
import { shell } from './shell.js'
import { farMenu } from './local-view.js'
import { mountPdf } from './pdf-view.js'
import { mountLocalPdf } from './local-pdf.js'
import { mountPhoto } from './photo-view.js'
import { mountVideo } from './video-view.js'
import { mountSound } from './sound-view.js'
import { toggleFull } from './full.js'
import { bookReader, sayNotABook } from './books/book-reader.js'
import { createReader } from './mail-reader.js'
import { pageFrame } from './page-frame.js'
import { cannotShow, mountViewer, addSubtitles } from './viewers.js'
import * as Y from 'yjs'

const PHOTOS = new Set(['jpg', 'jpeg', 'png', 'webp', 'avif', 'bmp'])
const WRITES = new Set(['jpg', 'jpeg', 'png', 'webp']) // pictures that can be saved over
const REELS = new Set(['mp4', 'm4v', 'mov', 'webm', 'mkv'])
const parentOf = (rel) => rel.split('/').slice(0, -1).join('/')
const nameOf = (rel) => rel.split('/').pop()

// o: the open file (doc-view.js); its ydoc holds what's edited here.
// again(): opens it anew, once it's another file on the disk.
export function mountLocalFile (o, info, again) {
  const { rootId, rel } = o.local
  const target = `local:${rootId}:${rel}`
  const v = { shown: null, own: [], foot: [], extra: [], gone: false }
  const stage = el('div', { class: 'file-stage local-file' })
  $('#desk').replaceChildren(el('div', { class: 'file-app viewing' }, stage))
  const near = async () => (await cp.localList(rootId, parentOf(rel)).catch(() => ({ entries: [] }))).entries.filter((e) => !e.dir && e.rel !== rel)
  const srcOf = async (source) => (await cp.localDescribe(rootId, source))?.src || null
  const saved = (where, at) => (where === 'file' ? again() : shell.openLocal(rootId, at))
  const holding = (kind, ...children) => { const h = el('div', { class: `file-stage-${kind}` }, ...children); stage.append(h); return h }
  const mine = (items) => (info.far ? [] : items) // (what changes it, or needs it on this disk)
  const run = async (fn) => { try { return await fn() } catch (err) { toast(cleanError(err)) } }
  const redraw = () => o.refreshMargin()

  const shows = {
    image (raw = null) {
      if (!raw && !PHOTOS.has(info.ext)) { holding('media', el('img', { src: info.src, alt: info.name })); return }
      const holder = holding('photo')
      const photo = v.shown = mountPhoto({
        parent: holder,
        src: info.src,
        raw,
        o: { docId: target, ydoc: o.ydoc },
        name: info.name,
        writable: () => !info.far,
        near: async () => (await near()).map((e) => ({ source: e.rel, id: `local:${rootId}:${e.rel}`, name: e.name })),
        srcOf,
        local: { inPlace: WRITES.has(info.ext), saved },
        onMode: redraw,
        onError: (err) => (raw ? cannotShow(holder, err) : holder.replaceChildren(el('div', { class: 'file-stage-media' }, el('img', { src: info.src, alt: info.name }))))
      })
      v.extra = mine([{ label: $t('Paint over'), icon: icons.paint, onSelect: () => run(() => paintOn(holder, photo)) }])
    },
    video () {
      v.shown = mountVideo({
        parent: holding('photo'),
        src: info.src,
        o: { docId: target, ydoc: o.ydoc },
        name: info.name,
        writable: () => !info.far,
        near: async () => (await near()).map((e) => ({ source: e.rel, name: e.name, kind: { video: 'video', audio: 'sound', image: 'picture' }[e.kind] })),
        srcOf,
        subtitles: (video) => addSubtitles(video, { rootId, rel }),
        local: { inPlace: REELS.has(info.ext), saved },
        onMode: redraw
      })
    },
    audio: () => { v.shown = mountSound({ src: info.src, name: info.name }); stage.append(v.shown.root) },
    page: () => { holding('page', pageFrame(info.id, info.name).frame) },
    pdf () {
      // (An Illustrator file shows by the PDF in it; changing that would lose the rest.)
      if (info.ext === 'pdf' && !info.far) {
        v.shown = mountLocalPdf({ stage, info, target, near: async () => (await near()).filter((e) => e.ext === 'pdf').map((e) => ({ docId: `local:${rootId}:${e.rel}`, title: e.name })), made: (at) => shell.openLocal(rootId, at) })
        return
      }
      const holder = holding('pdf')
      v.shown = mountPdf({ parent: holder, src: info.src, onError: () => holder.replaceChildren(el('p', { class: 'file-note' }, $t('This PDF couldn’t be displayed. Open it in another app.'))) })
    },
    book () {
      const holder = holding('book')
      v.shown = bookReader({ parent: holder, src: info.src, convert: info.convert, name: target, title: () => info.name.replace(/\.[^.]+$/, ''), onFull: () => toggleFull(), onError: () => holder.replaceChildren(sayNotABook()) })
    },
    view: () => { if (info.view === 'raw') shows.image({ rootId, rel }); else v.shown = mountViewer(holding('view'), info.view, { rootId, rel }, info.name) },
    mail () {
      const reader = createReader({ docId: null, empty: $t('This file contains no messages.'), saveAttachment: (m, i) => cp.localMailAttachment(rootId, rel, m.id, i) })
      const say = (text) => reader.items.replaceChildren(el('li', { class: 'mail-none' }, text))
      say($t('Loading messages…'))
      holding('mail', reader.root)
      cp.localMail(rootId, rel).then((msgs) => reader.show(msgs)).catch((err) => say(cleanError(err)))
    }
  }
  if (shows[info.viewer]) shows[info.viewer]()
  else {
    stage.append(el('div', { class: 'empty' },
      el('h2', {}, info.risky ? $t('This file can run programs') : $t('This type of file opens in another app')),
      el('p', {}, info.far && !info.risky ? $t('Save a copy to open it in your computer’s default app.') : info.risky ? $t('commonplace never opens files like this. Open it from its folder only if you trust its source.') : $t('Open it in your computer’s default app, or make a copy in My Drive to share it.'))))
  }

  // Painted on (commonPaint), in the tab until it's saved.
  async function paintOn (holder, photo) {
    // (With the edits made so far, saved or not.)
    const blob = await photo.picture()
    const src = URL.createObjectURL(blob)
    const img = await createImageBitmap(blob)
    const { easel, startFrom } = await import('./paint-view.js')
    if (v.gone) return
    const ydoc = new Y.Doc()
    startFrom(ydoc, { src, w: img.width, h: img.height })
    photo.destroy()
    const type = info.ext === 'png' ? 'image/png' : info.ext === 'webp' ? 'image/webp' : 'image/jpeg'
    const save = (where) => run(async () => {
      const at = await cp.savePhoto(target, $t('{name} (painted).{isType, select, true {jpg} other {{type}}}', { name: info.name.replace(/\.[^.]+$/, ''), type: !(type === 'image/jpeg') ? type.slice(6) : '', isType: type === 'image/jpeg' }), await paint.picture(type), where)
      if (!at) return
      toast(where === 'file' ? $t('Saved. The previous version is under Earlier versions.') : $t('Saved {nameOf}', { nameOf: nameOf(at) }))
      saved(where, at)
    })
    const paint = easel({ parent: holder, ydoc, footless: true })
    v.extra = []
    v.shown = {
      own: [
        WRITES.has(info.ext) ? el('button', { type: 'button', class: 'btn btn-primary', onclick: () => save('file') }, $t('Save')) : null,
        el('button', { type: 'button', class: 'btn', onclick: () => save('beside') }, $t('Save as a new image'))
      ].filter(Boolean),
      foot: [paint.foot],
      destroy () { paint.destroy(); ydoc.destroy(); URL.revokeObjectURL(src) }
    }
    redraw()
  }

  // Changed by another app: shown anew, unless it's being edited here. (A
  // database keeps itself up to date.)
  const timer = setInterval(async () => {
    if (document.hidden || info.view === 'database' || v.shown?.editing || v.shown?.edited) return
    const now = await cp.localDescribe(rootId, rel).catch(() => null)
    if (!v.gone && now && now.mtime !== info.mtime) again()
  }, 3000)

  return {
    focus () {},
    margin: false,
    noToolbar: true,
    noHistory: true,
    setEditable () {},
    own: () => [
      info.codeEditable && !info.far ? el('button', { type: 'button', class: 'btn', onclick: () => shell.openLocal(rootId, rel, { asCode: true }) }, $t('Open in commonCode')) : null,
      ...mine(v.shown?.own || [])
    ].filter(Boolean),
    foot: () => v.shown?.foot || [],
    more: () => info.far ? [...(v.shown?.more?.() || []), ...farMenu(rootId, rel)] : [
      ...v.extra,
      ...(v.shown?.more?.() || []),
      info.risky ? null : { label: $t('Open in another app'), icon: icons.share, onSelect: () => run(() => cp.localOpenElsewhere(rootId, rel)) },
      { label: $t('Show in folder'), icon: icons.folder, onSelect: () => cp.localReveal(rootId, rel) },
      { label: $t('Make a copy in My Drive'), icon: icons.drive, onSelect: () => run(async () => { const r = await cp.localToDrive(rootId, rel); if (r?.docId) { toast($t('Copied to My Drive. The original file isn’t changed.')); window.dispatchEvent(new CustomEvent('commonplace:open', { detail: { docId: r.docId, initialContent: r.content } })) } }) }
    ].filter(Boolean),
    notes: () => [{ text: formatBytes(info.size) }, { text: $t('Changed {ago}', { ago: ago(info.mtime) }) }, v.shown?.edited ? { text: $t('Unsaved edits') } : null].filter(Boolean),
    comments: false,
    exportFormats: {},
    preview: () => ({ title: '', close () {} }),
    showConflicts () {},
    destroy () { v.gone = true; clearInterval(timer); v.shown?.destroy?.() }
  }
}
