// Viewers for kinds of file the window reads through the app (its
// viewers.js): databases (database-view.js), data files as tables (data-view.js), TIFF
// and HEIC pictures, notebooks (notebook-outputs.js; nothing runs), comics,
// the preview inside Apple's Pages, Numbers and Keynote files, fonts, 3D
// models (model-view.js), CAD drawings
// (drawing-view.js), maps (map-view.js), and what's in an archive.
// source: { docId } for an upload, { rootId, rel } for a file on this
// computer. Read-only.

import { $t, listed, locale } from '@commonplace/words'
import { el, svg, toast, cleanError } from './ui.js'
import { icons } from './icons.js'
import { cp, formatBytes } from './state.js'
import { createCodeViewer } from '@commonplace/code/editor'

const failed = (box, err) => box.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, $t('This file couldn’t be displayed')), el('p', {}, cleanError(err))))

// Fills box with the viewer for `view`; returns { destroy }.
export function mountViewer (box, view, source, name) {
  box.replaceChildren(el('p', { class: 'file-note view-wait' }, $t('Opening…')))
  const go = { database: async (...a) => (await import('./database-view.js')).database(...a), table: async (...a) => (await import('./data-view.js')).tables(...a), notebook: async (...a) => (await import('./notebook-outputs.js')).notebook(...a), picture, comic, apple, font, archive, drawing: async (...a) => (await import('./drawing-view.js')).drawing(...a), model: async (...a) => (await import('./model-view.js')).model(...a), map: async (...a) => (await import('./map-view.js')).map(...a) }[view]
  if (!go) { failed(box, new Error($t('There’s no viewer for this type of file.'))); return { destroy () {} } }
  const done = []
  Promise.resolve(go(box, source, name, done)).catch((err) => failed(box, err))
  return { destroy () { for (const fn of done) fn() } }
}

// ---- pictures ---------------------------------------------------------------------

async function picture (box, source, name) {
  const p = await cp.viewPicture(source)
  const img = el('img', { src: p.src, alt: name || '' })
  box.replaceChildren(el('div', { class: 'file-stage-media' }, p.turn > 1 ? await turned(img, p.turn) : img, p.raw ? el('p', { class: 'file-note' }, $t('Camera RAW, {width} × {height}: the preview embedded by your camera. To develop the RAW file, open it in a photo app.', { width: p.width.toLocaleString(locale()), height: p.height.toLocaleString(locale()) })) : null))
}

// A picture turned the way up its EXIF orientation (2-8) says.
async function turned (img, turn) {
  await img.decode()
  const { naturalWidth: w, naturalHeight: h } = img
  const side = turn >= 5
  const c = el('canvas', { class: 'turned', width: side ? h : w, height: side ? w : h, role: 'img', 'aria-label': img.alt })
  const g = c.getContext('2d')
  g.transform(...{ 2: [-1, 0, 0, 1, w, 0], 3: [-1, 0, 0, -1, w, h], 4: [1, 0, 0, -1, 0, h], 5: [0, 1, 1, 0, 0, 0], 6: [0, 1, -1, 0, h, 0], 7: [0, -1, -1, 0, h, w], 8: [0, -1, 1, 0, 0, w] }[turn])
  g.drawImage(img, 0, 0)
  return c
}

// ---- archives -------------------------------------------------------------------

// A .zip or .tar, browsed like a folder; a file in it shows here, and can
// be saved on its own.
async function archive (box, source, name, done) {
  const files = await cp.viewArchive(source)
  let dir = ''
  let inner = null
  const close = () => { inner?.destroy(); inner = null }
  done.push(close)
  const unpack = el('button', { type: 'button', class: 'btn', title: $t('Adds everything in it to a new folder beside this file'), onclick: async () => {
    unpack.disabled = true
    try {
      const res = await cp.unpack(source.docId)
      toast(res.failed.length ? $t('Extracted {done, plural, one {# file} other {# files}}. Couldn’t add {failed}', { done: res.done, failed: listed(res.failed.slice(0, 3)) }) : $t('Extracted {done, plural, one {# file} other {# files}} to a new folder', { done: res.done }))
    } catch (err) { toast(cleanError(err)) }
    unpack.disabled = false
  } }, $t('Extract all'))
  const crumb = (label, to) => (to == null ? el('span', { class: 'zip-here' }, label) : el('button', { type: 'button', class: 'zip-up', onclick: () => list(to) }, label))
  const path = (last) => {
    const parts = dir ? dir.split('/') : []
    const out = [crumb(name, parts.length || last ? '' : null)]
    parts.forEach((p, i) => out.push(el('span', { class: 'zip-sep', 'aria-hidden': 'true' }, '/'), crumb(p, i < parts.length - 1 || last ? parts.slice(0, i + 1).join('/') : null)))
    if (last) out.push(el('span', { class: 'zip-sep', 'aria-hidden': 'true' }, '/'), crumb(last))
    return el('nav', { class: 'zip-path', 'aria-label': $t('Location in this archive') }, ...out)
  }
  const list = (to) => {
    close()
    dir = to
    const at = dir ? `${dir}/` : ''
    const folders = new Map()
    const here = []
    for (const f of files) {
      if (!f.path.startsWith(at)) continue
      const rest = f.path.slice(at.length)
      const cut = rest.indexOf('/')
      if (cut < 0) here.push({ ...f, name: rest })
      else folders.set(rest.slice(0, cut), (folders.get(rest.slice(0, cut)) || 0) + 1)
    }
    const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true })
    const row = (label, side, icon, onclick) => el('li', {}, el('button', { type: 'button', class: 'zip-row', onclick }, icon, el('span', { class: 'zip-name' }, label), el('span', { class: 'zip-side' }, side)))
    box.replaceChildren(el('div', { class: 'zip' }, el('div', { class: 'zip-bar' }, path(), files.length && source.docId && !source.look ? unpack : null), el('ul', { class: 'zip-list' },
      ...[...folders.keys()].sort(byName).map((n) => row(n, $t('{get} {get2, plural, one {file} other {files}}', { get: folders.get(n).toLocaleString(locale()), get2: folders.get(n) }), svg(icons.folder), () => list(at + n))),
      ...here.sort((a, b) => byName(a.name, b.name)).map((f) => row(f.name, f.size == null ? '' : formatBytes(f.size), svg(icons.file), () => open(f)))),
    files.length ? null : el('p', { class: 'file-note' }, $t('This archive is empty.'))))
  }
  const open = async (f) => {
    close()
    const src = { ...source, entry: f.path }
    const stage = el('div', { class: 'zip-stage' }, el('p', { class: 'file-note view-wait' }, $t('Opening…')))
    const save = el('button', { type: 'button', class: 'btn btn-quiet', onclick: async () => { try { const n = await cp.saveEntry(src); if (n) toast($t('{n} saved.', { n })) } catch (err) { toast(cleanError(err)) } } }, $t('Save a copy…'))
    box.replaceChildren(el('div', { class: 'zip' }, el('div', { class: 'zip-bar' }, path(f.name), save), stage))
    try {
      const p = await cp.viewEntry(src)
      if (!stage.isConnected) return
      if (p.kind === 'view') inner = mountViewer(stage, p.view, src, f.name)
      else if (p.kind === 'image' || p.kind === 'pdf') {
        const url = URL.createObjectURL(new Blob([p.bytes], { type: p.type }))
        const holder = el('div', { class: p.kind === 'pdf' ? 'file-stage-pdf' : 'file-stage-media' }, p.kind === 'image' ? el('img', { src: url, alt: f.name }) : null)
        stage.replaceChildren(holder)
        const pdf = p.kind === 'pdf' ? (await import('./pdf-view.js')).mountPdf({ parent: holder, src: url, onError: () => failed(stage, new Error($t('This PDF couldn’t be displayed.'))) }) : null
        inner = { destroy () { pdf?.destroy?.(); URL.revokeObjectURL(url) } }
      } else if (p.kind === 'text') {
        const holder = el('div', { class: 'file-text' })
        stage.replaceChildren(holder, p.cut ? el('p', { class: 'file-note' }, $t('Showing the first 2 MB.')) : '')
        inner = createCodeViewer({ parent: holder, text: p.text, fileName: f.name })
      } else stage.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, p.risky ? $t('This file can run programs') : $t('This can’t be previewed from inside an archive')), el('p', {}, p.risky ? $t('Save a copy only if you trust the source of this archive.') : $t('Save a copy, then open it.'))))
    } catch (err) { failed(stage, err) }
  }
  list('')
}

// ---- subtitles ------------------------------------------------------------------

// Puts the subtitles saved beside a video ("film.srt", "film.en.srt") on it.
export async function addSubtitles (video, source) {
  const found = await cp.viewSubtitles(source).catch(() => [])
  found.filter((s) => s.cues.length).forEach((s, i) => {
    const track = video.addTextTrack('subtitles', s.label)
    for (const c of s.cues) track.addCue(new VTTCue(c.start, c.end, c.text))
    track.mode = i ? 'disabled' : 'showing'
  })
}

// ---- comics -----------------------------------------------------------------------

async function comic (box, source) {
  const { pages } = await cp.viewComic(source, null)
  if (!pages) throw new Error($t('This comic has no pages.'))
  let at = 0
  const img = el('img', { class: 'comic-page', alt: '' })
  const where = el('span', { class: 'comic-at' })
  const show = async () => {
    where.textContent = $t('{at} of {pages}', { at: at + 1, pages })
    const p = await cp.viewComic(source, at)
    if (p?.src) img.src = p.src
  }
  const step = (by) => { const next = Math.max(0, Math.min(pages - 1, at + by)); if (next !== at) { at = next; show() } }
  const stage = el('div', { class: 'comic', tabindex: '0', onkeydown: (e) => { if (e.key === 'ArrowRight' || e.key === ' ') step(1); if (e.key === 'ArrowLeft') step(-1) } },
    el('button', { type: 'button', class: 'book-turn prev', 'aria-label': $t('Previous page'), onclick: () => step(-1) }, '‹'),
    img,
    el('button', { type: 'button', class: 'book-turn next', 'aria-label': $t('Next page'), onclick: () => step(1) }, '›'),
    where)
  box.replaceChildren(stage)
  stage.focus()
  show()
}

// ---- Apple's files ----------------------------------------------------------------

async function apple (box, source, name) {
  const { src } = await cp.viewApple(source)
  const maker = { sketch: $t('Sketch'), procreate: $t('Procreate'), kra: $t('Krita'), ora: $t('a drawing app') }[name.split('.').pop().toLowerCase()]
  if (maker) {
    box.replaceChildren(el('div', { class: 'file-stage-media apple' }, src ? el('img', { src, alt: name }) : null, el('p', { class: 'file-note' }, src ? $t('Created in {maker}. This is the preview image saved in the file.', { maker }) : $t('Created in {maker}. The file contains no preview image.', { maker }))))
    return
  }
  box.replaceChildren(el('div', { class: 'file-stage-media apple' },
    src ? el('img', { src, alt: $t('First page') }) : null,
    el('p', { class: 'file-note' }, src
      ? $t('Created in Apple Pages, Numbers or Keynote. This is the first-page preview saved in the file. To edit it, open it in that app and export it as Word, Excel or PowerPoint.')
      : $t('Created in Apple Pages, Numbers or Keynote. The file contains no preview. Open it in that app, or export it as Word, Excel or PowerPoint.'))))
}

// ---- fonts ------------------------------------------------------------------------

let fonts = 0
async function font (box, source, name, done) {
  const bytes = await cp.viewFont(source)
  const family = `commonplace-preview-${++fonts}`
  const face = new FontFace(family, bytes)
  await face.load()
  document.fonts.add(face)
  done.push(() => document.fonts.delete(face))
  const sample = (size, text) => el('p', { class: 'font-sample', style: `font-family:"${family}";font-size:${size}px` }, text)
  box.replaceChildren(el('div', { class: 'font-view' },
    el('h2', { class: 'font-name' }, name.replace(/\.[^.]+$/, '')),
    sample(64, $t('Aa Bb Cc')),
    sample(32, $t('The quick brown fox jumps over the lazy dog')),
    sample(20, $t('ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789 & ! ? ( ) “ ”')),
    sample(15, $t('Gardens are not made by singing “Oh, how beautiful,” and sitting in the shade.')),
    el('p', { class: 'file-note' }, $t('To use this font in all of your apps, open it in another app and install it.'))))
}
