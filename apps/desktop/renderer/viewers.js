// Viewers for kinds of file the window reads through the app (its
// viewers.js): databases and Parquet files as tables, TIFF and HEIC
// pictures, notebooks (cells and saved outputs; nothing runs), comics,
// the preview inside Apple's Pages, Numbers and Keynote files, and fonts.
// source: { docId } for an upload, { rootId, rel } for a file on this
// computer. Read-only.

import { marked } from 'marked'
import { el, cleanError } from './ui.js'
import { cp } from './state.js'
import { createCodeViewer } from '@commonplace/code/editor'

const failed = (box, err) => box.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, 'This file couldn’t be shown'), el('p', {}, cleanError(err))))

// Fills box with the viewer for `view`; returns { destroy }.
export function mountViewer (box, view, source, name) {
  box.replaceChildren(el('p', { class: 'file-note view-wait' }, 'Opening…'))
  const go = { table: tables, picture, notebook, comic, apple, font }[view]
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
  box.replaceChildren(el('div', { class: 'file-stage-media' }, el('img', { src: p.src, alt: name || '' })))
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

async function apple (box, source) {
  const { src } = await cp.viewApple(source)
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
