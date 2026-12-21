// An uploaded file: what it is, whether it's on this computer, and what you
// can do with it. Big files and kinds that can run programs wait for you to
// say yes; the latter are only ever saved, never opened from here (though
// their text can be shown). Images, video, audio and PDFs fill the window,
// streamed from disk at any size (PDFs drawn by commonplace, as pages on
// the desk); text of any kind is shown highlighted, and can be copied into
// a commonCode file to edit together. Office files can be copied into the
// app that edits them.

import { $, el, toast, cleanError, ago, confirmAction } from './ui.js'
import { state, cp, formatBytes, openFile, can } from './state.js'
import { setToolbar } from './toolbar.js'
import { createCodeViewer } from '@commonplace/code/editor'
import { mountPdf } from './pdf-view.js'
import { pdfNotes } from './pdf-notes.js'
import { pdfToolsButton } from './pdf-tools-view.js'
import { mountBook } from './books/book-view.js'
import { bookNotes } from './books/book-notes.js'
import { bookBar } from './books/book-bar.js'
import { mountPhoto } from './photo-view.js'

export function mountFile (o) {
  const v = { o, writable: true, shownFor: null }
  v.notes = pdfNotes(o)
  v.bookNotes = bookNotes(o)
  v.root = el('div', { class: 'file-app' })
  $('#desk').replaceChildren(v.root)
  setToolbar([])
  const draw = () => render(v)
  v.timer = setInterval(draw, 1000) // progress, while downloading
  draw()
  return {
    focus: () => v.root.querySelector('button')?.focus({ preventScroll: true }),
    setEditable (writable) { v.writable = writable; draw() },
    margin: false, // (the viewer uses the width)
    notes () {
      const st = file(v)?.upload
      return st && st.size != null ? [{ text: `${formatBytes(st.size)}${st.versions > 1 ? ` · ${st.versions} versions` : ''}` }] : []
    },
    preview () { return { title: '', close () {} } },
    async exportPayload () { return { payload: {} } },
    exportFormats: {},
    // (PDFs: comments on what's selected, and highlights on the pages.)
    comments: {
      current: () => (v.previewKind === 'pdf' ? v.notes.comments.current() : v.previewKind === 'book' ? v.bookNotes.comments.current() : null),
      label: (a, t) => (a?.kind === 'epub' ? v.bookNotes.comments.label(a, t) : v.notes.comments.label(a, t)),
      reveal: (a) => (a?.kind === 'epub' ? v.bookNotes.comments.reveal(a) : v.notes.comments.reveal(a)),
      mark: (threads, active) => { v.notes.comments.mark(threads, active); v.bookNotes.comments.mark(threads, active) }
    },
    noToolbar: true,
    noHistory: true, // a new version replaces the file; there's no edit history
    destroy: () => { clearInterval(v.timer); v.flushPlace?.(); v.viewer?.destroy(); v.notes.destroy(); v.bookNotes.destroy() }
  }
}

const file = (v) => state.files.find((f) => f.docId === v.o.docId)

// Uploads that can become a file to work on together (the upload stays).
const EDITABLE = { docx: 'commonDocs', odt: 'commonDocs', md: 'commonDocs', markdown: 'commonDocs', xlsx: 'commonSheets', ods: 'commonSheets', csv: 'commonSheets', tsv: 'commonSheets', pptx: 'commonSlides', odp: 'commonSlides', ics: 'commonCalendar', drawio: 'commonBoard', dio: 'commonBoard', mmd: 'commonBoard', mermaid: 'commonBoard' }

const KIND_LABEL = { image: 'Image', video: 'Video', audio: 'Audio', pdf: 'PDF', book: 'Book', text: 'Text', archive: 'Archive', document: 'Document', spreadsheet: 'Spreadsheet', presentation: 'Presentation', program: 'Can run code', other: 'File' }

// The file's name, what it is and what you can do, in a line along the
// top; the file itself below, filling the window (pages, a picture, a
// player, text), or while it isn't here, why and how far along.
function render (v) {
  const f = file(v)
  const st = f?.upload
  if (!st || st.waiting) {
    v.root.className = 'file-app'
    v.root.replaceChildren(el('div', { class: 'file-card' }, el('p', { class: 'file-wait' }, 'Waiting for the file’s details from someone who has it.')))
    v.shownFor = null
    return
  }
  const sig = JSON.stringify([st.ready, st.hold, Math.round(st.progress * 100), st.downloading, st.name, st.size, st.versions, v.writable, v.previewKind, Boolean(v.pdfState?.pages)])
  if (sig === v.sig) return
  v.sig = sig
  const pct = Math.round(st.progress * 100)
  const actions = []
  if (st.ready) {
    const app = EDITABLE[st.ext]
    if (app) actions.push(el('button', { type: 'button', class: 'btn', onclick: () => run(() => cp.convertUpload(v.o.docId), (res) => res && openFile(res.docId, res.content)) }, `Edit together in ${app}`))
    if (!st.risky) actions.push(el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => run(() => cp.openFile(v.o.docId)) }, 'Open in another app'))
    actions.push(el('button', { type: 'button', class: `btn${st.risky ? ' btn-primary' : ' btn-quiet'}`, onclick: () => run(() => cp.saveFileCopy(v.o.docId), (name) => name && toast(`Saved ${name}`)) }, 'Save a copy…'))
    if (st.by !== state.me.userId) actions.push(el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => removeCopy(v, st) }, 'Remove from this computer'))
  } else if (st.hold) {
    actions.push(el('button', { type: 'button', class: 'btn btn-primary', disabled: st.hold === 'space' || st.hold === 'blocked' || null, onclick: () => run(() => cp.approveDownload(v.o.docId)) }, `Download (${formatBytes(st.size)})`))
  }
  if (v.writable) actions.push(el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => run(() => cp.uploadVersion(v.o.docId), (ok) => ok && toast('New version uploaded')) }, 'Upload a new version…'))

  const meta = `${KIND_LABEL[st.kind] || 'File'} · ${formatBytes(st.size)} · uploaded by ${st.by === state.me.userId ? 'you' : st.byName || 'someone'} ${ago(st.at)}`
  const stage = stageNode(v, st, f)
  if (v.previewKind && st.ready) {
    // Shown: a line along the top, and the file filling the rest.
    v.root.className = `file-app viewing viewing-${v.previewKind}`
    const top = [
      el('div', { class: 'file-bar' },
        el('span', { class: 'file-bar-meta' }, meta),
        v.previewKind === 'pdf' ? pdfControls(v) : v.previewKind === 'book' ? bookBar(v) : v.previewKind === 'image' && v.photo ? photoControls(v) : null,
        el('div', { class: 'file-bar-actions' }, ...actions)),
      st.risky ? el('p', { class: 'file-warn file-bar-warn' }, 'This kind of file can run code on your computer. commonplace only shows it; save a copy only if you trust the person who shared it.') : null
    ].filter(Boolean)
    // The file itself stays where it is (moving it would stop a video, or
    // scroll a PDF back to the top); only the line above changes.
    if (stage.parentNode === v.root) {
      for (const n of [...v.root.children]) if (n !== stage) n.remove()
      v.root.prepend(...top)
    } else v.root.replaceChildren(...top, stage)
    return
  }
  const note = st.ready ? null : holdNote(st, pct)
  v.root.className = 'file-app'
  v.root.replaceChildren(el('div', { class: 'file-card' },
    el('div', { class: 'file-preview' }, stage),
    el('div', { class: 'file-info' },
      el('h2', { class: 'file-name' }, st.name),
      el('p', { class: 'file-meta' }, meta),
      st.risky ? el('p', { class: 'file-warn' }, 'Programs, scripts, web pages and files with macros can run code on your computer. Download one only if you trust the person who shared it; commonplace saves it but never opens it.') : null,
      note && st.hold !== 'risky' ? el('p', { class: st.hold === 'space' ? 'file-warn' : 'file-note' }, note) : null,
      !st.ready && st.downloading ? el('div', { class: 'file-progress', role: 'progressbar', 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100' }, el('span', { style: `width:${pct}%` })) : null,
      el('div', { class: 'file-actions' }, ...actions))))
}

const HOLD_NOTES = {
  large: (st) => `This file is ${formatBytes(st.size)}, so it waits for you to say yes before it takes space on this computer.`,
  risky: () => 'This kind of file can run programs. Download it only if you trust the person who shared it. It will be saved, never opened from here.',
  space: () => 'There isn’t enough free space on this computer. commonplace keeps some free for everything else.',
  removed: () => 'You removed this computer’s copy.',
  limit: (st) => `This file is ${formatBytes(st.size)}, more than your largest-file limit in Settings. Download it anyway only if you expected it.`,
  budget: () => 'You’ve had a lot from this person today, so their files wait for a yes until tomorrow (a limit in Settings).',
  blocked: () => 'You’ve blocked the person who shared this. Unblock them in Settings to download it.'
}

function holdNote (st, pct) {
  if (HOLD_NOTES[st.hold]) return HOLD_NOTES[st.hold](st)
  return st.downloading ? `Downloading… ${pct}%` : 'Waiting for someone who has it to be online.'
}

// Each kind of file, shown: made once per version, and kept across
// re-renders (a video keeps playing while the line above it changes).
const PREVIEWS = {
  // commonPhotos for the kinds it edits; others as they are.
  image (v, p, st) {
    if (!/^(jpe?g|png|webp|avif|bmp)$/.test(st.ext || '')) return el('div', { class: 'file-stage-media' }, el('img', { src: p.src, alt: st.name }))
    const holder = el('div', { class: 'file-stage-photo' })
    v.viewer?.destroy()
    v.photo = v.viewer = mountPhoto({
      parent: holder,
      src: p.src,
      o: v.o,
      name: st.name,
      writable: () => v.writable && can(file(v), 'edit'),
      onError: () => holder.replaceChildren(el('div', { class: 'file-stage-media' }, el('img', { src: p.src, alt: st.name })))
    })
    return holder
  },
  video: (v, p) => el('div', { class: 'file-stage-media' }, el('video', { src: p.src, controls: true, preload: 'metadata' })),
  audio: (v, p, st) => el('div', { class: 'file-stage-media audio' }, el('p', { class: 'file-audio-name' }, st.name), el('audio', { src: p.src, controls: true, preload: 'metadata' })),
  pdf (v, p) {
    const holder = el('div', { class: 'file-stage-pdf' })
    v.viewer?.destroy()
    v.viewer = mountPdf({
      parent: holder,
      src: p.src,
      onState: (s) => {
        const first = !v.pdfState?.pages && s.pages
        v.pdfState = s
        const at = v.root.querySelector('.pdf-at')
        if (at) at.textContent = `${s.page} of ${s.pages}`
        const zoom = v.root.querySelector('.pdf-zoom-level')
        if (zoom && s.zoom) zoom.textContent = `${Math.round(s.zoom * 72 / 96 * 100)}%`
        if (first) render(v)
      },
      onError: () => holder.replaceChildren(el('p', { class: 'file-note' }, 'This PDF couldn’t be shown. Open it in another app, or save a copy.')),
      onMarkClick: (id, e) => v.notes.click(id, e)
    })
    v.notes.attach(v.viewer, holder)
    return holder
  },
  // commonBooks: the book, where I left it.
  book (v, p) {
    const holder = el('div', { class: 'file-stage-book' })
    v.viewer?.destroy()
    let saveTimer = null
    let last = null
    const saveNow = () => { clearTimeout(saveTimer); saveTimer = null; if (last) cp.setMyPlace(v.o.docId, last).catch(() => {}) }
    v.flushPlace = saveNow
    const start = async () => {
      const place = await cp.myPlace(v.o.docId).catch(() => null)
      if (!holder.isConnected && v.previewKind !== 'book') return
      v.book = v.viewer = mountBook({
        parent: holder,
        src: p.src,
        at: place?.cfi || null,
        onState: (s) => {
          v.bookState = s
          const at = v.root.querySelector('.book-at')
          if (at) at.textContent = [s.chapter, s.percent != null ? `${Math.round(s.percent * 100)}%` : ''].filter(Boolean).join(' · ')
          last = { cfi: s.cfi, progress: s.percent }
          clearTimeout(saveTimer)
          saveTimer = setTimeout(saveNow, 800)
        },
        onSelect: (sel) => v.bookNotes.onSelect(sel),
        onMarkClick: (id, rect) => v.bookNotes.click(id, rect),
        onError: () => holder.replaceChildren(el('p', { class: 'file-note' }, 'This book couldn’t be opened. It may not be an ePub, or it may be damaged. Save a copy to try it elsewhere.'))
      })
      v.bookNotes.attach(v.book)
      v.sig = null
      render(v)
    }
    start()
    return holder
  },
  text (v, p) {
    const box = el('div', { class: 'file-text' })
    v.viewer?.destroy()
    v.viewer = createCodeViewer({ parent: box, text: p.text, fileName: p.name })
    return el('div', { class: 'file-text-wrap' },
      box,
      p.cut || p.editable
        ? el('p', { class: 'file-note' },
          p.cut ? 'Showing the first 2 MB. ' : '',
          p.editable ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => run(() => cp.uploadToCode(v.o.docId), (id) => id && openFile(id)) }, 'Edit a copy together in commonCode') : null)
        : null)
  }
}

// commonPhotos: the editor beside the picture.
function photoControls (v) {
  return el('div', { class: 'file-bar-pdf' },
    el('button', { type: 'button', class: 'btn btn-quiet', 'aria-pressed': String(Boolean(v.photo?.editing)), onclick: (e) => { const on = v.photo?.toggleEditor(); e.currentTarget.setAttribute('aria-pressed', String(Boolean(on))) } }, 'Edit'),
    v.photo?.edited ? el('span', { class: 'pdf-at' }, 'Edited (the original is kept)') : null)
}

function pdfControls (v) {
  const s = v.pdfState || {}
  return el('div', { class: 'file-bar-pdf' },
    el('button', { type: 'button', class: 'btn btn-quiet pdf-zoom', title: 'Zoom out', 'aria-label': 'Zoom out', onclick: () => v.viewer?.zoomOut() }, '−'),
    el('button', { type: 'button', class: 'btn btn-quiet pdf-zoom-level', title: 'Fit the page width to the window', onclick: () => v.viewer?.fitWidth() }, s.zoom ? `${Math.round(s.zoom * 72 / 96 * 100)}%` : 'Fit'),
    el('button', { type: 'button', class: 'btn btn-quiet pdf-zoom', title: 'Zoom in', 'aria-label': 'Zoom in', onclick: () => v.viewer?.zoomIn() }, '+'),
    el('span', { class: 'pdf-at' }, s.pages ? `${s.page} of ${s.pages}` : ''),
    s.pages ? pdfToolsButton(v) : null)
}

function stageNode (v, st, f) {
  const holder = el('div', { class: 'file-icon' }, el('span', {}, (st.ext || 'file').toUpperCase().slice(0, 5)))
  if (f.thumb?.image) holder.replaceChildren(el('img', { src: f.thumb.image, alt: '' }))
  const key = `${st.name}|${st.size}|${st.at}`
  if (st.ready && v.shownFor !== key) {
    v.shownFor = key
    v.previewEl = null
    v.previewKind = null
    cp.previewFile(v.o.docId).then((p) => {
      if (!p || !PREVIEWS[p.kind] || v.shownFor !== key) return
      v.previewKind = p.kind
      v.previewEl = el('div', { class: 'file-stage' }, PREVIEWS[p.kind](v, p, st))
      v.sig = null
      render(v)
    }).catch(() => {})
  }
  return v.previewEl && st.ready ? v.previewEl : holder
}

async function run (fn, after = () => {}) {
  try { after(await fn()) } catch (err) { toast(cleanError(err)) }
}

async function removeCopy (v, st) {
  const ok = await confirmAction({ title: 'Remove this computer’s copy?', body: `It frees ${formatBytes(st.size)}. The file stays in your Drive and you can download it again from anyone who has it.`, confirm: 'Remove copy', danger: false })
  if (ok) run(() => cp.removeDownloadedCopy(v.o.docId))
}
