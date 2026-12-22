// Viewers for kinds of file the window reads through the app (its
// viewers.js): databases and Parquet files as tables, TIFF and HEIC
// pictures, notebooks (cells and saved outputs; nothing runs), comics,
// the preview inside Apple's Pages, Numbers and Keynote files, fonts, 3D
// models (model-view.js), CAD drawings
// (drawing-view.js), maps (map-view.js), and what's in an archive.
// source: { docId } for an upload, { rootId, rel } for a file on this
// computer. Read-only.

import { marked } from 'marked'
import { el, svg, toast, cleanError } from './ui.js'
import { icons } from './icons.js'
import { cp, formatBytes } from './state.js'
import { createCodeViewer } from '@commonplace/code/editor'

const failed = (box, err) => box.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, 'This file couldn’t be shown'), el('p', {}, cleanError(err))))

// Fills box with the viewer for `view`; returns { destroy }.
export function mountViewer (box, view, source, name) {
  box.replaceChildren(el('p', { class: 'file-note view-wait' }, 'Opening…'))
  const go = { table: tables, picture, notebook, comic, apple, font, archive, drawing: async (...a) => (await import('./drawing-view.js')).drawing(...a), model: async (...a) => (await import('./model-view.js')).model(...a), map: async (...a) => (await import('./map-view.js')).map(...a) }[view]
  if (!go) { failed(box, new Error('There’s no viewer for this kind of file.')); return { destroy () {} } }
  const done = []
  Promise.resolve(go(box, source, name, done)).catch((err) => failed(box, err))
  return { destroy () { for (const fn of done) fn() } }
}

// ---- tables ---------------------------------------------------------------------

async function tables (box, source) {
  const { tables } = await cp.viewTables(source)
  if (!tables.length) { box.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, 'No tables'), el('p', {}, 'There’s nothing in this file to show.'))); return }
  let at = 0
  const tabs = el('div', { class: 'view-tabs', role: 'tablist' })
  const body = el('div', { class: 'view-table-wrap' })
  const show = () => {
    const t = tables[at]
    tabs.replaceChildren(...(tables.length > 1 ? tables.map((x, i) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(i === at), onclick: () => { at = i; show() } }, x.name)) : []))
    body.replaceChildren(
      el('table', { class: 'view-table' },
        el('thead', {}, el('tr', {}, el('th', { class: 'view-n' }, ''), ...t.columns.map((c) => el('th', {}, String(c))))),
        el('tbody', {}, ...t.rows.map((r, i) => el('tr', {}, el('td', { class: 'view-n' }, String(i + 1)), ...r.map((v) => el('td', { title: v.length > 60 ? v : null }, v)))))),
      el('p', { class: 'file-note' }, t.total > t.rows.length ? `Showing the first ${t.rows.length.toLocaleString()} of ${Number(t.total).toLocaleString()} rows.` : `${Number(t.total).toLocaleString()} row${t.total === 1 ? '' : 's'}.`))
  }
  box.replaceChildren(el('div', { class: 'view-tables' }, tabs, body))
  show()
}

// ---- pictures ---------------------------------------------------------------------

async function picture (box, source, name) {
  const p = await cp.viewPicture(source)
  const img = el('img', { src: p.src, alt: name || '' })
  box.replaceChildren(el('div', { class: 'file-stage-media' }, p.turn > 1 ? await turned(img, p.turn) : img, p.raw ? el('p', { class: 'file-note' }, `Camera RAW, ${p.width.toLocaleString()} × ${p.height.toLocaleString()}: the picture your camera made. To develop the RAW itself, open it in a photo app.`) : null))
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
  const crumb = (label, to) => (to == null ? el('span', { class: 'zip-here' }, label) : el('button', { type: 'button', class: 'zip-up', onclick: () => list(to) }, label))
  const path = (last) => {
    const parts = dir ? dir.split('/') : []
    const out = [crumb(name, parts.length || last ? '' : null)]
    parts.forEach((p, i) => out.push(el('span', { class: 'zip-sep', 'aria-hidden': 'true' }, '/'), crumb(p, i < parts.length - 1 || last ? parts.slice(0, i + 1).join('/') : null)))
    if (last) out.push(el('span', { class: 'zip-sep', 'aria-hidden': 'true' }, '/'), crumb(last))
    return el('nav', { class: 'zip-path', 'aria-label': 'Where you are in this archive' }, ...out)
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
    box.replaceChildren(el('div', { class: 'zip' }, path(), el('ul', { class: 'zip-list' },
      ...[...folders.keys()].sort(byName).map((n) => row(n, `${folders.get(n).toLocaleString()} file${folders.get(n) === 1 ? '' : 's'}`, svg(icons.folder), () => list(at + n))),
      ...here.sort((a, b) => byName(a.name, b.name)).map((f) => row(f.name, f.size == null ? '' : formatBytes(f.size), svg(icons.file), () => open(f)))),
    files.length ? null : el('p', { class: 'file-note' }, 'This archive is empty.')))
  }
  const open = async (f) => {
    close()
    const src = { ...source, entry: f.path }
    const stage = el('div', { class: 'zip-stage' }, el('p', { class: 'file-note view-wait' }, 'Opening…'))
    const save = el('button', { type: 'button', class: 'btn btn-quiet', onclick: async () => { try { const n = await cp.saveEntry(src); if (n) toast(`Saved ${n}.`) } catch (err) { toast(cleanError(err)) } } }, 'Save a copy…')
    box.replaceChildren(el('div', { class: 'zip' }, el('div', { class: 'zip-bar' }, path(f.name), save), stage))
    try {
      const p = await cp.viewEntry(src)
      if (!stage.isConnected) return
      if (p.kind === 'view') inner = mountViewer(stage, p.view, src, f.name)
      else if (p.kind === 'image' || p.kind === 'pdf') {
        const url = URL.createObjectURL(new Blob([p.bytes], { type: p.type }))
        const holder = el('div', { class: p.kind === 'pdf' ? 'file-stage-pdf' : 'file-stage-media' }, p.kind === 'image' ? el('img', { src: url, alt: f.name }) : null)
        stage.replaceChildren(holder)
        const pdf = p.kind === 'pdf' ? (await import('./pdf-view.js')).mountPdf({ parent: holder, src: url, onError: () => failed(stage, new Error('This PDF couldn’t be shown.')) }) : null
        inner = { destroy () { pdf?.destroy?.(); URL.revokeObjectURL(url) } }
      } else if (p.kind === 'text') {
        const holder = el('div', { class: 'file-text' })
        stage.replaceChildren(holder, p.cut ? el('p', { class: 'file-note' }, 'Showing the first 2 MB.') : '')
        inner = createCodeViewer({ parent: holder, text: p.text, fileName: f.name })
      } else stage.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, p.risky ? 'This file can run programs' : 'This can’t be shown from inside an archive'), el('p', {}, p.risky ? 'Save a copy only if you trust where the archive came from.' : 'Save a copy, then open that.')))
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

// ---- notebooks --------------------------------------------------------------------

async function notebook (box, source, _name, done) {
  const nb = await cp.viewNotebook(source)
  const cells = nb.cells.map((c) => {
    if (c.type === 'markdown') {
      const d = el('div', { class: 'nb-md' })
      // (Notebook text is shown, never run: marked's HTML goes through a
      // template, which keeps scripts inert, and loses handlers and frames.)
      const t = document.createElement('template')
      t.innerHTML = marked.parse(c.source, { async: false })
      for (const bad of t.content.querySelectorAll('script, iframe, object, embed, form, style, link, meta, base')) bad.remove()
      for (const node of t.content.querySelectorAll('*')) for (const a of [...node.attributes]) if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) node.removeAttribute(a.name)
      d.append(t.content)
      return d
    }
    const code = el('div', { class: 'nb-code-box' })
    const viewer = createCodeViewer({ parent: code, text: c.source, fileName: `cell.${nb.lang === 'python' ? 'py' : nb.lang === 'r' ? 'r' : nb.lang === 'julia' ? 'jl' : 'txt'}` })
    done.push(() => viewer.destroy())
    return el('section', { class: 'nb-cell' },
      el('span', { class: 'nb-count', 'aria-hidden': 'true' }, c.type === 'code' ? `[${c.count ?? ' '}]` : ''),
      el('div', {}, code, ...c.outputs.map((o) => (o.kind === 'image'
        ? el('img', { class: 'nb-img', src: o.src, alt: '' })
        : el('pre', { class: `nb-out${o.kind === 'error' ? ' nb-error' : ''}` }, o.text)))))
  })
  box.replaceChildren(el('article', { class: 'nb' }, el('p', { class: 'file-note' }, 'A notebook, as it was saved: cells and their outputs. Nothing runs here.'), ...cells))
}

// ---- comics -----------------------------------------------------------------------

async function comic (box, source) {
  const { pages } = await cp.viewComic(source, null)
  if (!pages) throw new Error('There are no pages in this comic.')
  let at = 0
  const img = el('img', { class: 'comic-page', alt: '' })
  const where = el('span', { class: 'comic-at' })
  const show = async () => {
    where.textContent = `${at + 1} of ${pages}`
    const p = await cp.viewComic(source, at)
    if (p?.src) img.src = p.src
  }
  const step = (by) => { const next = Math.max(0, Math.min(pages - 1, at + by)); if (next !== at) { at = next; show() } }
  const stage = el('div', { class: 'comic', tabindex: '0', onkeydown: (e) => { if (e.key === 'ArrowRight' || e.key === ' ') step(1); if (e.key === 'ArrowLeft') step(-1) } },
    el('button', { type: 'button', class: 'book-turn prev', 'aria-label': 'Previous page', onclick: () => step(-1) }, '‹'),
    img,
    el('button', { type: 'button', class: 'book-turn next', 'aria-label': 'Next page', onclick: () => step(1) }, '›'),
    where)
  box.replaceChildren(stage)
  stage.focus()
  show()
}

// ---- Apple's files ----------------------------------------------------------------

async function apple (box, source, name) {
  const { src } = await cp.viewApple(source)
  const maker = { sketch: 'Sketch', procreate: 'Procreate', kra: 'Krita', ora: 'a drawing app' }[name.split('.').pop().toLowerCase()]
  if (maker) {
    box.replaceChildren(el('div', { class: 'file-stage-media apple' }, src ? el('img', { src, alt: name }) : null, el('p', { class: 'file-note' }, src ? `Made in ${maker}: this is the picture it keeps inside.` : `Made in ${maker}, and it keeps no picture of itself to show.`)))
    return
  }
  box.replaceChildren(el('div', { class: 'file-stage-media apple' },
    src ? el('img', { src, alt: 'Its first page' }) : null,
    el('p', { class: 'file-note' }, src
      ? 'Made in Apple’s Pages, Numbers or Keynote: what shows here is the picture of its first page that it keeps inside. To edit it, open it in that app and export it as Word, Excel or PowerPoint.'
      : 'Made in Apple’s Pages, Numbers or Keynote, and it keeps no picture of itself to show. Open it in that app, or export it as Word, Excel or PowerPoint.')))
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
    sample(64, 'Aa Bb Cc'),
    sample(32, 'The quick brown fox jumps over the lazy dog'),
    sample(20, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789 & ! ? ( ) “ ”'),
    sample(15, 'Gardens are not made by singing “Oh, how beautiful,” and sitting in the shade.'),
    el('p', { class: 'file-note' }, 'To use it everywhere on this computer, open it in another app and install it.')))
}
