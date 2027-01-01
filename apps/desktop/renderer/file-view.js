// An uploaded file: what it is, whether it's on this computer, and what you
// can do with it. Big files and kinds that can run programs wait for you to
// say yes; the latter are only ever saved, never opened from here (though
// their text can be shown). Images, video, audio and PDFs fill the window,
// streamed from disk at any size (PDFs drawn by commonplace, as pages on
// the desk); text of any kind is shown highlighted, and can be copied into
// a commonCode file to edit together. Office files can be copied into the
// app that edits them.

import { $t, locale } from '@commonplace/words'
import { $, el, toast, cleanError, ago, confirmAction } from './ui.js'
import { state, cp, formatBytes, openFile, can } from './state.js'
import { icons } from './icons.js'
import { setToolbar } from './toolbar.js'
import { MAP_FILES } from '@commonplace/core/file-exts'
import { createCodeViewer } from '@commonplace/code/editor'
import { mountPdf } from './pdf-view.js'
import { pdfNotes } from './pdf-notes.js'
import { pdfToolsButton } from './pdf-tools-view.js'
import { toggleFull } from './full.js'
import { bookReader, sayNotABook } from './books/book-reader.js'
import { bookNotes } from './books/book-notes.js'
import { createReader } from './mail-reader.js'
import { pageFrame } from './page-frame.js'
import { cannotShow, mountViewer, addSubtitles } from './viewers.js'
import { mountPhoto } from './photo-view.js'
import { paragraphs } from '@commonplace/formats/speech'
import { mountVideo } from './video-view.js'
import { mountSound } from './sound-view.js'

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
    async find (text) { for (let i = 0; i < 30 && !v.viewer; i++) await new Promise((resolve) => setTimeout(resolve, 100)); v.viewer?.find?.(text) },
    // PDFs and books have a way around them (pages, contents, highlights);
    // everything else uses the width.
    get margin () { return v.previewKind === 'pdf' || v.previewKind === 'book' ? { element: fileMargin(v) } : false },
    own: () => [...(v.apps || []), ...((v.apps && v.viewer?.own) || [])],
    foot: () => v.foot || (v.apps && v.viewer?.foot) || [],
    more () {
      const st = file(v)?.upload
      if (!st || st.waiting || !v.previewKind) return []
      return [
        v.photo ? { label: $t('Paint over'), hint: $t('Creates a new painting from this photo'), icon: icons.paint, onSelect: () => paintOn(v).catch((err) => toast(cleanError(err))) } : null,
        ...(v.viewer?.more?.() || []),
        ...doing(v, st).filter((d) => !d.app).map((d) => ({ label: d.label, icon: d.icon, onSelect: d.run }))
      ]
    },
    notes () {
      const st = file(v)?.upload
      const out = []
      if (v.previewKind && st && !st.ready) out.push({ text: holdNote(st, Math.round(st.progress * 100)) })
      if (v.previewKind && st?.kind) out.push({ text: KIND_LABEL[st.kind] || $t('File') })
      if (v.previewKind === 'pdf' && v.pdfState?.pages) out.push({ text: $t('{n, plural, one {# page} other {# pages}}', { n: v.pdfState.pages }) })
      if (v.previewKind === 'mail' && v.mailCount != null) out.push({ text: $t('{mailCount} {mailCount2, plural, one {message} other {messages}}', { mailCount: v.mailCount.toLocaleString(locale()), mailCount2: v.mailCount }) })
      if (v.previewKind === 'book' && v.bookState?.percent != null) out.push({ text: $t('{percent}% loaded', { percent: Math.round(v.bookState.percent * 100) }) })
      if (st && st.size != null) out.push({ text: $t('{formatBytes}{versions, plural, one {} other { · {versions} versions}}', { formatBytes: formatBytes(st.size), versions: st.versions }) })
      if (v.previewKind && st?.at) out.push({ text: $t('Uploaded by {isBy, select, true {you} other {{byName}}} {ago}', { byName: !(st.by === state.me.userId) ? st.byName || $t('someone') : '', isBy: st.by === state.me.userId, ago: ago(st.at) }) })
      if (v.viewer?.edited) out.push({ text: $t('Edited (original preserved)') })
      return out
    },
    // (Following someone in a video goes by where it is, not by scrolling.)
    get sight () { return v.previewKind === 'video' ? v.video?.sight : null },
    preview () { return { title: '', close () {} } },
    async exportPayload () { return { payload: {} } },
    exportFormats: {},
    // (For a page to read in any browser.)
    // (PDFs: comments on what's selected, and highlights on the pages. Video
    // and sound: on a moment.)
    comments: {
      current: () => commentsOf(v)?.current() || null,
      label: (a, t) => (commentsOf(v, a) || v.notes.comments).label(a, t),
      reveal: (a) => commentsOf(v, a)?.reveal(a),
      mark: (threads, active) => { for (const c of [v.notes.comments, v.bookNotes.comments, v.viewer?.comments]) c?.mark(threads, active) }
    },
    noToolbar: true,
    noHistory: true, // a new version replaces the file; there's no edit history
    destroy: () => { clearInterval(v.timer); v.flushPlace?.(); v.viewer?.destroy(); v.notes.destroy(); v.bookNotes.destroy() }
  }
}

// An upload in its own format, shown in the app for it (stored-docs.js): the
// app's view, to look around and find in, with what can be done with the file.
export function asStored (o) {
  const view = o.view
  const v = { o, previewKind: null, get writable () { return can(file(this), 'edit') } }
  const st = () => file(v)?.upload
  return Object.create(view, Object.getOwnPropertyDescriptors({
    own: () => (st() ? (v.apps ||= doing(v, st()).filter((d) => d.app).map(button)) : []),
    more: () => (st() ? doing(v, st()).filter((d) => !d.app).map((d) => ({ label: d.label, icon: d.icon, onSelect: d.run })) : []),
    notes: () => [{ text: `${KIND_LABEL[st()?.kind] || $t('File')} (.${st()?.ext})` }, { text: $t('View only: this file keeps its own format') }, ...(view.notes?.() || [])],
    comments: false,
    noHistory: true,
    noToolbar: true,
    exportFormats: {}
  }))
}

const commentsOf = (v, a = null) => (a ? { epub: v.bookNotes, time: v.viewer }[a.kind] || v.notes : { pdf: v.notes, book: v.bookNotes }[v.previewKind] || v.viewer)?.comments
const file = (v) => state.files.find((f) => f.docId === v.o.docId)

// Uploads that can become a file to work on together (the upload stays).
const EDITABLE = { ipynb: 'commonNotebook', doc: 'commonDocs', dot: 'commonDocs', xls: 'commonSheets', xlt: 'commonSheets', ppt: 'commonSlides', pps: 'commonSlides', pot: 'commonSlides', docx: 'commonDocs', dotx: 'commonDocs', docm: 'commonDocs', dotm: 'commonDocs', odt: 'commonDocs', ott: 'commonDocs', rtf: 'commonDocs', xltx: 'commonSheets', xlsm: 'commonSheets', xltm: 'commonSheets', ots: 'commonSheets', potx: 'commonSlides', pptm: 'commonSlides', potm: 'commonSlides', otp: 'commonSlides', md: 'commonDocs', markdown: 'commonDocs', xlsx: 'commonSheets', ods: 'commonSheets', csv: 'commonSheets', tsv: 'commonSheets', pptx: 'commonSlides', odp: 'commonSlides', ics: 'commonCalendar', drawio: 'commonBoard', dio: 'commonBoard', excalidraw: 'commonBoard', vcf: 'commonContacts', vcard: 'commonContacts', vsdx: 'commonBoard', vsdm: 'commonBoard', vstx: 'commonBoard', vstm: 'commonBoard', mmd: 'commonBoard', mermaid: 'commonBoard', mid: 'commonMusic', midi: 'commonMusic', rmi: 'commonMusic', musicxml: 'commonMusic', mxl: 'commonMusic', dawproject: 'commonMusic', psd: 'commonPaint', psb: 'commonPaint', ...Object.fromEntries(MAP_FILES.map((e) => [e, 'commonMaps'])) }

const KIND_LABEL = { image: $t('Image'), raw: $t('Camera RAW'), model: $t('3D model'), drawing: $t('Drawing'), map: $t('Map'), video: $t('Video'), audio: $t('Audio'), soundfont: 'SoundFont', pdf: 'PDF', book: $t('Book'), mail: $t('Email'), contacts: $t('Contacts'), webpage: $t('Web page'), notebook: $t('Notebook'), data: $t('Data'), font: 'Font', comic: $t('Comic'), text: $t('Text'), archive: $t('Archive'), document: $t('Document'), spreadsheet: $t('Spreadsheet'), presentation: $t('Presentation'), program: $t('Executable'), other: $t('File') }

// The file itself, filling the window (pages, a picture, a player, text), or
// while it isn't here, why and how far along.
function render (v) {
  const f = file(v)
  const st = f?.upload
  if (!st || st.waiting) {
    v.root.className = 'file-app'
    v.root.replaceChildren(el('div', { class: 'file-card' }, el('p', { class: 'file-wait' }, $t('Waiting for file details from someone who has it.'))))
    v.shownFor = null
    return
  }
  const sig = JSON.stringify([st.ready, st.hold, Math.round(st.progress * 100), st.downloading, st.name, st.size, st.versions, v.writable, v.previewKind, Boolean(v.pdfState?.pages)])
  if (sig === v.sig) return
  v.sig = sig
  const pct = Math.round(st.progress * 100)
  const meta = $t('{KINDLABEL} · {formatBytes} · uploaded by {isBy, select, true {you} other {{byName}}} {ago}', { KINDLABEL: KIND_LABEL[st.kind] || $t('File'), formatBytes: formatBytes(st.size), byName: !(st.by === state.me.userId) ? st.byName || $t('someone') : '', isBy: st.by === state.me.userId, ago: ago(st.at) })
  const stage = stageNode(v, st, f)
  if (v.previewEl && stage === v.previewEl) {
    // Shown: the file fills the window. What you can do with it is in the
    // bar at the top and its menu, how it's looked at along the foot.
    v.root.className = `file-app viewing viewing-${v.previewKind}`
    v.apps = doing(v, st).filter((d) => d.app).map(button)
    v.foot = v.previewKind === 'pdf' ? [pdfControls(v)] : v.previewKind === 'book' ? v.reader?.foot || [] : null
    const top = st.risky ? [el('p', { class: 'file-warn file-bar-warn' }, $t('This type of file can run code on your computer. commonplace only displays it. Save a copy only if you trust the person who shared it.'))] : []
    // The file itself stays where it is (moving it would stop a video, or
    // scroll a PDF back to the top); only what's over it changes.
    if (stage.parentNode === v.root) {
      for (const n of [...v.root.children]) if (n !== stage) n.remove()
      v.root.prepend(...top)
    } else v.root.replaceChildren(...top, stage)
    v.o.refreshMargin()
    return
  }
  v.apps = v.foot = null
  const note = st.ready ? null : holdNote(st, pct)
  v.root.className = 'file-app'
  v.root.replaceChildren(el('div', { class: 'file-card' },
    el('div', { class: 'file-preview' }, stage),
    el('div', { class: 'file-info' },
      el('h2', { class: 'file-name' }, st.name),
      el('p', { class: 'file-meta' }, meta),
      st.risky ? el('p', { class: 'file-warn' }, $t('Programs, scripts and files with macros can run code on your computer. Download one only if you trust the person who shared it. commonplace saves it but never opens it.')) : null,
      note && st.hold !== 'risky' ? el('p', { class: st.hold === 'space' ? 'file-warn' : 'file-note' }, note) : null,
      !st.ready && st.downloading ? el('div', { class: 'file-progress', role: 'progressbar', 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100' }, el('span', { style: `width:${pct}%` })) : null,
      el('div', { class: 'file-actions' }, ...doing(v, st).map(button)))))
}

// What can be done with it: [{ label, run, title, app (to work on it in one
// of ours), main }].
function doing (v, st) {
  const out = []
  if (st.ready) {
    const app = EDITABLE[st.ext]
    if (app) out.push({ app: true, label: $t('Edit together in {app}', { app }), run: () => run(() => cp.convertUpload(v.o.docId), (res) => res && openFile(res.docId, res.content)) })
    if (v.previewKind === 'audio') out.push({ app: true, label: $t('Use in commonMusic'), title: st.ext === 'sf2' ? $t('Creates a song with this as an instrument') : $t('Creates a song with this on a track'), run: () => run(() => useInSong(v)) })
    if (['step', 'stp', 'brep'].includes(st.ext)) out.push({ app: true, label: $t('Open in commonSolids'), title: $t('Creates a model that includes this'), run: () => run(() => useInModel(v)) })
    if (v.previewKind === 'page' || v.previewCode) out.push({ app: true, label: $t('Edit in commonCode'), title: $t('Creates a copy you can edit together'), run: () => run(() => cp.uploadToCode(v.o.docId), (id) => id && openFile(id)) })
    if (!st.risky) out.push({ label: $t('Open in another app'), icon: icons.share, run: () => run(() => cp.openFile(v.o.docId)) })
    if (['audio', 'video'].includes(v.previewKind) && st.ext !== 'sf2') out.push({ label: v.listening ? $t('Stop transcribing') : $t('Transcribe'), icon: icons.captions, title: $t('To a new page, on this computer'), run: () => (v.listening ? (v.listening.stop = true) : run(() => writeDown(v, st))) })
    if (/^(png|jpe?g|webp|gif|bmp|pdf)$/.test(st.ext)) out.push({ label: $t('Copy text from image'), icon: icons.text, title: $t('Recognizes text in images and scans'), run: () => copyWords(v) })
    out.push({ label: $t('Save a copy…'), icon: icons.download, main: st.risky, run: () => run(() => cp.saveFileCopy(v.o.docId), (name) => name && toast($t('Saved {name}', { name }))) })
    if (st.by !== state.me.userId) out.push({ label: $t('Remove from this computer'), icon: icons.trash, run: () => removeCopy(v, st) })
  } else if (st.hold) {
    out.push({ label: $t('Download ({formatBytes})', { formatBytes: formatBytes(st.size) }), main: true, disabled: st.hold === 'space' || st.hold === 'blocked', run: () => run(() => cp.approveDownload(v.o.docId)) })
  }
  if (v.writable) out.push({ label: $t('Upload a new version…'), icon: icons.upload, run: () => run(() => cp.uploadVersion(v.o.docId), (ok) => ok && toast($t('New version uploaded'))) })
  return out
}
// What's said in it, on a page of its own beside it, as it's heard.
async function writeDown (v, st) {
  const { canListen, hearFile } = await import('./speech.js')
  if (!(await canListen())) return
  const job = v.listening = { stop: false }
  let page = null
  const how = (done) => toast($t('Transcribing {name}: {percent}%', { name: st.name, percent: Math.round(done * 100) }), { label: $t('Stop'), run: () => { job.stop = true } }, { timeout: 60000 })
  try {
    how(0)
    const lines = await hearFile((await cp.previewFile(v.o.docId)).src, {
      tell: how,
      stopped: () => job.stop,
      onLines: async (more) => {
        page ||= (await cp.speechPage({ title: st.name.replace(/\.[^.]+$/, ''), beside: v.o.docId })).docId
        await cp.speechAdd(page, paragraphs(more.map((l) => ({ at: l.start, end: l.end, text: l.text }))))
      }
    })
    if (page) toast(job.stop ? $t('Stopped. The transcript so far has been saved.') : $t('Transcript saved'), { label: $t('Open'), run: () => openFile(page) }, { timeout: 12000 })
    else toast(lines.length || job.stop ? $t('Stopped.') : $t('No speech was found.'))
  } finally { v.listening = null }
}

async function copyWords (v) {
  toast($t('Loading…'), null, { timeout: 60000 })
  const text = await cp.wordsShown(v.o.docId).catch(() => null)
  if (!text) { toast(text === null ? $t('The file couldn’t be read.') : $t('No text was found.')); return }
  await navigator.clipboard.writeText(text)
  toast($t('Copied {splitCount} words.', { splitCount: text.split(/\s+/).length.toLocaleString(locale()) }))
}
const button = (d) => el('button', { type: 'button', class: `btn${d.main ? ' btn-primary' : d.app ? '' : ' btn-quiet'}`, title: d.title, disabled: d.disabled || null, onclick: d.run }, d.label)

const HOLD_NOTES = {
  large: (st) => $t('This file is {formatBytes}. It downloads only after you approve it, to protect your disk space.', { formatBytes: formatBytes(st.size) }),
  risky: () => $t('This type of file can run programs. Download it only if you trust the person who shared it. commonplace saves it but never opens it.'),
  space: () => $t('There isn’t enough free space on this computer. commonplace always leaves some space free for other uses.'),
  removed: () => $t('You removed this computer’s copy.'),
  limit: (st) => $t('This file is {formatBytes}, which is over the size limit in your settings. Download it only if you were expecting it.', { formatBytes: formatBytes(st.size) }),
  budget: () => $t('You’ve reached today’s download limit for this person, so their files need your approval until tomorrow. You can change the limit in Settings.'),
  moved: (st) => $t('To save space, this opens from {name}. It downloads when that computer is reachable.', { name: st.movedTo || $t('your always-on computer') }),
  full: () => $t('Your storage limit is reached. Remove files or raise the limit in Settings → Storage, and this downloads.'),
  blocked: () => $t('You’ve blocked the person who shared this. To download it, unblock them in Settings.')
}

function holdNote (st, pct) {
  if (HOLD_NOTES[st.hold]) return HOLD_NOTES[st.hold](st)
  return st.downloading ? $t('Downloading… {percent}%', { percent: pct }) : $t('Waiting until you’re both online.')
}

// The other uploads in the same folder.
const beside = (v) => state.files.filter((f) => f.docId !== v.o.docId && f.upload?.ready && !f.trashedAt && (f.folderId || null) === (file(v)?.folderId || null))

// Each kind of file, shown: made once per version, and kept across
// re-renders (a video keeps playing while the line above it changes).
const PREVIEWS = {
  // commonPhotos for the kinds it edits; others as they are.
  image (v, p, st) {
    const raw = p.view === 'raw' ? { docId: v.o.docId } : null
    if (!raw && !/^(jpe?g|png|webp|avif|bmp)$/.test(st.ext || '')) return el('div', { class: 'file-stage-media' }, el('img', { src: p.src, alt: st.name }))
    const holder = el('div', { class: 'file-stage-photo' })
    v.viewer?.destroy()
    v.photo = v.viewer = mountPhoto({
      parent: holder,
      src: p.src,
      raw,
      o: v.o,
      name: st.name,
      near: async () => beside(v).filter((f) => can(f, 'edit')).map((f) => ({ source: f.docId, name: f.upload.name })),
      srcOf: async (source) => (await cp.previewFile(source))?.src || null,
      writable: () => v.writable && can(file(v), 'edit'),
      onMode: () => v.o.refreshMargin(),
      onError: (err) => (raw ? cannotShow(holder, err) : holder.replaceChildren(el('div', { class: 'file-stage-media' }, el('img', { src: p.src, alt: st.name }))))
    })
    return holder
  },
  // A web page: shown as the page; its code can be edited as a copy.
  page (v, p, st) {
    return el('div', { class: 'file-stage-page' }, pageFrame(v.o.docId, st.name).frame)
  },
  // Databases, TIFF and HEIC pictures, notebooks, comics, fonts... (viewers.js)
  view (v, p, st) {
    if (p.view === 'raw') return PREVIEWS.image(v, p, st)
    const holder = el('div', { class: 'file-stage-view' })
    v.viewer?.destroy()
    v.viewer = mountViewer(holder, p.view, { docId: v.o.docId }, st.name)
    return holder
  },
  // A mail archive: read here, never changed.
  mail (v, p, st) {
    const reader = createReader({ docId: v.o.docId, empty: $t('This file contains no messages.') })
    reader.items.replaceChildren(el('li', { class: 'mail-none' }, $t('Loading messages…')))
    cp.mailArchive(v.o.docId).then((list) => { v.mailCount = list.length; reader.show(list); v.o.refreshMargin() })
      .catch((err) => reader.items.replaceChildren(el('li', { class: 'mail-none' }, cleanError(err))))
    return el('div', { class: 'file-stage-mail' }, reader.root)
  },
  // commonVideo: the player, and the editor around it.
  video (v, p, st) {
    const holder = el('div', { class: 'file-stage-photo' })
    v.viewer?.destroy()
    v.video = v.viewer = mountVideo({
      parent: holder,
      src: p.src,
      o: v.o,
      name: st.name,
      near: async () => beside(v).map((f) => ({ source: f.docId, name: f.upload.name, kind: { video: 'video', audio: 'sound', image: 'picture' }[f.upload.kind] })),
      srcOf: async (source) => (await cp.previewFile(source))?.src || null,
      writable: () => v.writable && can(file(v), 'edit'),
      subtitles: (video) => addSubtitles(video, { docId: v.o.docId }),
      onMode: () => { v.sig = null; render(v) }
    })
    v.o.refreshComments?.()
    return holder
  },
  // A recording or a SoundFont: its shape, or its sounds.
  audio (v, p, st) {
    v.viewer?.destroy()
    v.viewer = mountSound({ src: p.src, name: st.name })
    v.o.refreshComments?.()
    return v.viewer.root
  },
  pdf (v, p) {
    const holder = el('div', { class: 'file-stage-pdf' })
    v.viewer?.destroy()
    v.viewer = mountPdf({
      parent: holder,
      src: p.src,
      onState: (s) => {
        const first = !v.pdfState?.pages && s.pages
        const turned = v.pdfState?.page !== s.page
        v.pdfState = s
        if (turned) markPage(v)
        const at = $('.pdf-at')
        if (at) at.textContent = $t('{page} of {pages}', { page: s.page, pages: s.pages })
        const zoom = $('.pdf-zoom-level')
        if (zoom && s.zoom) zoom.textContent = `${Math.round(s.zoom * 72 / 96 * 100)}%`
        if (first) { render(v); v.o.refreshMargin() }
      },
      onError: () => holder.replaceChildren(el('p', { class: 'file-note' }, $t('This PDF couldn’t be displayed. Open it in another app, or save a copy.'))),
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
      v.reader = v.viewer = bookReader({
        parent: holder,
        src: p.src,
        convert: p.convert || null,
        name: v.o.docId,
        docId: v.o.docId,
        title: () => file(v)?.title || '',
        notes: v.bookNotes,
        at: place?.cfi || null,
        onFull: () => toggleFull(),
        onState: (s) => {
          v.bookState = s
          last = { cfi: s.cfi, progress: s.percent }
          if (s.chapter !== v.shownChapter) { v.shownChapter = s.chapter; v.o.refreshMargin() }
          clearTimeout(saveTimer)
          saveTimer = setTimeout(saveNow, 800)
        },
        onError: () => holder.replaceChildren(sayNotABook())
      })
      v.book = v.reader.book
      v.sig = null
      render(v)
      v.o.refreshMargin()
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
          p.cut ? $t('Showing the first 2 MB.') + ' ' : '',
          p.editable ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => run(() => cp.uploadToCode(v.o.docId), (id) => id && openFile(id)) }, $t('Edit a copy together in commonCode')) : null)
        : null)
  }
}

// A recording or a SoundFont in a new song, beside it.
async function useInSong (v) {
  const f = file(v)
  const { name, ext } = f.upload
  openFile(await cp.createFile('music', name.replace(/\.\w+$/, ''), f.folderId || null), { type: 'sound', source: f.docId, name, font: ext === 'sf2' })
}

// A CAD part in a new model, beside it.
async function useInModel (v) {
  const f = file(v)
  const { name } = f.upload
  openFile(await cp.createFile('solid', name.replace(/\.\w+$/, ''), f.folderId || null), { type: 'file', id: f.docId, name })
}

// A photo as a painting of its own, to paint on together (the photo stays).
async function paintOn (v) {
  const { pictureInside } = await import('./paint-view.js')
  const from = await pictureInside(await v.photo.picture())
  const f = file(v)
  openFile(await cp.createFile('paint', `${(f?.title || $t('Photo')).replace(/\.\w+$/, '')} (painted)`, f?.folderId || null), { type: 'picture', ...from })
}

function pdfControls (v) {
  const s = v.pdfState || {}
  return el('div', { class: 'file-bar-pdf' },
    el('button', { type: 'button', class: 'btn btn-quiet pdf-zoom', title: $t('Zoom out'), 'aria-label': $t('Zoom out'), onclick: () => v.viewer?.zoomOut() }, '−'),
    el('button', { type: 'button', class: 'btn btn-quiet pdf-zoom-level', title: $t('Fit page width'), onclick: () => v.viewer?.fitWidth() }, s.zoom ? `${Math.round(s.zoom * 72 / 96 * 100)}%` : $t('Fit')),
    el('button', { type: 'button', class: 'btn btn-quiet pdf-zoom', title: $t('Zoom in'), 'aria-label': $t('Zoom in'), onclick: () => v.viewer?.zoomIn() }, '+'),
    el('span', { class: 'pdf-at' }, s.pages ? $t('{page} of {pages}', { page: s.page, pages: s.pages }) : ''),
    s.pages ? pdfToolsButton(v) : null)
}

function stageNode (v, st, f) {
  const holder = el('div', { class: 'file-icon' }, el('span', {}, (st.ext || 'file').toUpperCase().slice(0, 5)))
  if (f.thumb?.image) holder.replaceChildren(el('img', { src: f.thumb.image, alt: '' }))
  const key = `${st.name}|${st.size}|${st.at}`
  // (A video plays while it arrives; it goes on being shown once it's here.)
  const early = !st.ready && st.downloading && !st.hold
  const asked = early ? `${key}|early` : key
  if ((st.ready || early) && v.shownFor !== key && v.shownFor !== asked) {
    v.shownFor = asked
    v.previewEl = null
    v.previewKind = null
    cp.previewFile(v.o.docId, { early }).then((p) => {
      // (It wasn't here when this was opened. It is now: its app shows it.)
      if (p?.kind === 'app' && v.shownFor === asked) { v.o.again?.().catch((err) => toast(cleanError(err))); return }
      if (!p || !PREVIEWS[p.kind] || v.shownFor !== asked) return
      v.shownFor = v.previewOf = key
      v.previewCode = Boolean(p.codeEditable && p.kind === 'view')
      v.previewKind = p.kind
      v.previewEl = el('div', { class: 'file-stage' }, PREVIEWS[p.kind](v, p, st))
      v.sig = null
      v.nav = null
      render(v)
      v.o.refreshMargin()
    }).catch(() => {})
  }
  return v.previewEl && v.previewOf === key && !st.hold ? v.previewEl : holder
}

async function run (fn, after = () => {}) {
  try { after(await fn()) } catch (err) { toast(cleanError(err)) }
}

async function removeCopy (v, st) {
  const ok = await confirmAction({ title: $t('Remove this computer’s copy?'), body: $t('This frees {formatBytes}. The file stays in your Drive, and you can download it again from anyone who has it.', { formatBytes: formatBytes(st.size) }), confirm: $t('Remove copy'), danger: false })
  if (ok) run(() => cp.removeDownloadedCopy(v.o.docId))
}

// ---- the margin: pages or contents, then highlights ------------------------------

function fileMargin (v) {
  if (!v.nav) {
    v.nav = { root: el('nav', { class: 'file-nav', 'aria-label': v.previewKind === 'pdf' ? $t('Pages and highlights') : $t('Contents and highlights') }), top: el('section', { class: 'nav-group' }), marks: el('section', { class: 'nav-group' }), sig: '' }
    v.nav.places = el('section', { class: 'nav-group' })
    v.nav.root.append(v.nav.top, v.nav.places, v.nav.marks)
  }
  if (v.previewKind === 'pdf') drawPages(v)
  else { drawContents(v); drawBookmarks(v) }
  drawHighlights(v)
  return v.nav.root
}

// Each page, small; drawn as it scrolls into view.
function drawPages (v) {
  const n = v.pdfState?.pages || 0
  const nav = v.nav
  if (nav.pages === n && nav.viewer === v.viewer) return
  nav.pages = n
  nav.viewer = v.viewer
  nav.io?.disconnect()
  if (!n) { nav.top.replaceChildren(el('p', { class: 'nav-empty' }, $t('Opening…'))); return }
  const viewer = v.viewer
  nav.io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue
      const b = e.target
      nav.io.unobserve(b)
      viewer.thumb(Number(b.dataset.page), 160).then((src) => { if (src) b.querySelector('.page-thumb-img').replaceChildren(el('img', { src, alt: '' })) }).catch(() => {})
    }
  }, { rootMargin: '400px 0px' })
  const buttons = Array.from({ length: n }, (_, i) => el('button', {
    type: 'button',
    class: 'page-thumb',
    'data-page': String(i + 1),
    'aria-label': $t('Page {i}', { i: i + 1 }),
    onclick: () => viewer.goTo(i + 1)
  }, el('span', { class: 'page-thumb-img' }), el('span', { class: 'page-thumb-n' }, String(i + 1))))
  nav.top.replaceChildren(el('div', { class: 'page-thumbs' }, ...buttons))
  for (const b of buttons) nav.io.observe(b)
  markPage(v)
}

function markPage (v) {
  const at = v.pdfState?.page
  for (const b of v.nav?.top.querySelectorAll('.page-thumb') || []) {
    const on = Number(b.dataset.page) === at
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current')
  }
}

function drawContents (v) {
  const toc = v.book?.toc || []
  const chapter = v.bookState?.chapter
  const sig = JSON.stringify([toc.length, chapter])
  if (v.nav.tocSig === sig) return
  v.nav.tocSig = sig
  v.nav.top.replaceChildren(
    el('p', { class: 'margin-heading' }, $t('Contents')),
    toc.length
      ? el('ol', { class: 'outline' }, ...toc.slice(0, 400).map((t) => el('li', { class: `outline-item level-${Math.min(2, t.depth || 0)}`, 'aria-current': t.label === chapter ? 'location' : null },
        el('button', { type: 'button', title: t.label || $t('Untitled'), onclick: () => v.book.goTo(t.href) }, t.label || $t('Untitled')))))
      : el('p', { class: 'nav-empty' }, v.book ? $t('This book has no table of contents.') : $t('Opening…')))
}

function drawBookmarks (v) {
  const all = v.bookNotes.bookmarks()
  const sig = JSON.stringify(all.map((m) => [m.id, m.text]))
  if (v.nav.placesSig === sig) return
  v.nav.placesSig = sig
  v.nav.places.replaceChildren(...(all.length
    ? [
        el('p', { class: 'margin-heading' }, $t('Bookmarks')),
        el('ul', {}, ...all.map((m) => el('li', {}, el('button', { type: 'button', class: 'nav-row mark-row', title: $t('Only visible to you'), onclick: () => v.book.reveal(m.anchor.cfi) },
          el('span', { class: 'mark-quote' }, m.text || m.quote || $t('Bookmark')),
          m.anchor.chapter ? el('span', { class: 'nav-row-when' }, m.anchor.chapter) : null))))
      ]
    : []))
}

function drawHighlights (v) {
  const notes = v.previewKind === 'pdf' ? v.notes : v.bookNotes
  const { shared, mine } = notes.all()
  const rows = [
    ...shared.map((t) => ({ id: `t:${t.id}`, quote: t.quote, where: t.anchor.page ?? t.anchor.chapter, mine: false, order: t.anchor.page })),
    ...mine.map((m) => ({ id: `n:${m.id}`, quote: m.quote, where: m.anchor.page ?? m.anchor.chapter, mine: true, order: m.anchor.page }))
  ]
  if (v.previewKind === 'pdf') rows.sort((a, b) => a.order - b.order)
  const sig = JSON.stringify(rows)
  if (v.nav.marksSig === sig) return
  v.nav.marksSig = sig
  v.nav.marks.replaceChildren(
    el('p', { class: 'margin-heading' }, $t('Highlights')),
    rows.length
      ? el('ul', {}, ...rows.map((r) => el('li', {}, el('button', { type: 'button', class: 'nav-row mark-row', title: r.mine ? $t('Only visible to you') : $t('Visible to everyone with the file'), onclick: () => notes.go(r.id) },
        el('span', { class: 'mark-quote' }, r.quote ? `“${r.quote}”` : $t('Highlight')),
        el('span', { class: 'nav-row-when' }, [v.previewKind === 'pdf' && r.where ? $t('Page {where}', { where: r.where }) : r.where, r.mine ? $t('only you') : null].filter(Boolean).join(', '))))))
      : el('p', { class: 'nav-empty' }, $t('Select text to highlight it. Highlights appear here.')))
}
