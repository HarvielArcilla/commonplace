// A file as a page to read in any browser: what it shows, drawn from its
// contents (it needn't be open), for src/reading-page.js to put in a web
// page. That page is saved ("Web page"), or shown through a browser link
// (web-links.js).

import { $t } from '@commonplace/words'
import * as Y from 'yjs'
import { htmlOf } from '@commonplace/docs/html-out'
import { shownSlides, WIDTH } from '@commonplace/slides/model'
import { readSheet, sheetList } from '@commonplace/sheets/model'
import { allCells, language } from '@commonplace/notebook/model'
import { outputsOf } from '@commonplace/notebook/outputs'
import { openPdf } from './pdf-open.js'
import { el, toast, dialog, cleanError } from './ui.js'
import { state, cp } from './state.js'
import { pageWith } from './printable.js'
import { openSource } from './embed-sources.js'
import { renderSlide, scaled } from './slide-render.js'

const MOST_PAGES = 300

const DRAWN = ['whiteboard', 'design', 'paint', 'map', 'table', 'project'] // (as embed-sources.js draws them)
const KINDS = new Set(['markdown', 'paged', 'sheet', 'slides', 'code', 'notebook', ...DRAWN])
// (Files kept as they came, by what's in them.)
const IN_FILES = new Set(['document', 'spreadsheet', 'presentation', 'text', 'image', 'raw', 'map', 'pdf', 'notebook'])

// Whether this file can be made into one.
export const readable = (f) => KINDS.has(f?.kind) || (f?.kind === 'file' && IN_FILES.has(f.thumb?.kind))

// Whether it can be shown through a browser link, which takes more: a form
// to answer, a video or a sound to play (web-media.js).
export const linkable = (f) => readable(f) || f?.kind === 'form' || f?.kind === 'music' || (f?.kind === 'file' && ['video', 'audio'].includes(f.thumb?.kind))
export const plays = (f) => linkable(f) && !readable(f) && f.kind !== 'form'

// { html }, { text }, { pages: [{ src, text }] } or
// { tables: [{ name, rows, more }] }.
export async function drawn (f) {
  if (f.kind === 'file' && f.thumb.kind === 'pdf') {
    const src = (await cp.previewFile(f.docId))?.src
    if (!src) throw new Error($t('This file isn’t on this computer yet.'))
    return { pages: await pagesOf(new Uint8Array(await (await fetch(src)).arrayBuffer())) }
  }
  if (f.kind === 'file' && ['image', 'raw', 'map'].includes(f.thumb.kind)) return partsOf(f, await openSource(f))
  if (f.kind === 'file' && f.thumb.kind === 'notebook') return { html: await notebookPage(await cp.viewNotebook({ docId: f.docId })) }
  const { kind, state: contents, text } = await cp.docShown(f.docId)
  if (text !== undefined) return { text }
  const ydoc = new Y.Doc()
  try {
    Y.applyUpdate(ydoc, contents)
    if (kind === 'sheet') return { tables: sheetList(ydoc).map((s) => ({ name: s.name, rows: rowsShown(readSheet(ydoc, s.id)) })).filter((s) => s.rows.length) }
    if (kind === 'markdown' || kind === 'paged') return { html: await documentHtml(htmlOf(ydoc)) }
    if (kind === 'notebook') return { html: await notebookPage({ lang: language(ydoc), cells: allCells(ydoc).map((c) => ({ ...c, source: c.text, outputs: outputsOf(c.outputs) })) }) }
    if (kind === 'slides') {
      const slides = shownSlides(ydoc).map((id) => el('div', { class: 'print-slide' }, scaled(renderSlide(ydoc, id), 1280 / WIDTH)))
      return { pages: await pagesOf(new Uint8Array(await cp.pagePdf(f.docId, { kind, page: await pageWith(el('div', { class: 'slides-print' }, ...slides), 'printing-slides') }))) }
    }
  } finally { ydoc.destroy() }
  return partsOf({ ...f, kind }, await openSource({ ...f, kind }, contents))
}

// Its cells as they're shown, up to the last row and column with something
// in them, without the rows that are hidden.
function rowsShown (sheet) {
  let [rows, cols] = [0, 0]
  for (const [r, c] of sheet.filled()) if (sheet.get(r, c)?.text) { rows = Math.max(rows, r + 1); cols = Math.max(cols, c + 1) }
  return Array.from({ length: rows }, (_, r) => r).filter((r) => !sheet.hidden.has(r)).map((r) => Array.from({ length: cols }, (_, c) => sheet.get(r, c)?.text ?? ''))
}

// What a file has to take from it (embed-sources.js): of a design, every
// frame; of a table, its first view; of anything else, all of it at once.
async function partsOf (f, from) {
  try {
    const parts = from.groups().flatMap((g) => g.parts)
    const shown = f.kind === 'table' ? parts.filter((p, i) => parts.findIndex((x) => x.part.table === p.part.table) === i) : f.kind === 'design' ? parts : parts.slice(0, 1)
    const made = []
    for (const p of shown.slice(0, MOST_PAGES)) made.push({ what: p.what, ...await from.take(p.part) })
    const tables = made.filter((m) => m.form === 'table').map((m) => ({ name: m.what, rows: m.rows.map((r) => r.map((c) => c.text)), more: Boolean(m.more) }))
    return tables.length ? { tables } : { pages: made.map((m) => ({ src: m.src, text: m.alt || m.what })) }
  } finally { from.close() }
}

async function notebookPage (nb) {
  const { notebookBox } = await import('./notebook-page.js')
  const box = await notebookBox(nb)
  onlyShown(box)
  return box.innerHTML
}

export async function readingPageDialog () {
  const o = state.open
  if (!o) return
  const res = await dialog({
    title: $t('Web page'),
    body: $t('Creates one file that you can send any way you like. It opens in any browser, on a computer or phone, without commonplace. It’s a copy as of now, so it won’t update and can’t be withdrawn.'),
    fields: [
      el('label', { class: 'field' }, $t('Password (optional)'), el('input', { type: 'text', name: 'password', autocomplete: 'off', spellcheck: 'false' })),
      el('p', { class: 'fineprint-plain' }, $t('With a password, the entire page is encrypted, including its title. Send the password separately.'))
    ],
    confirm: $t('Create page…'),
    validate: (d) => (d.password && d.password.length < 8 ? $t('Use at least 8 characters, or leave this empty.') : null)
  })
  if (res?.action !== 'confirm') return
  try {
    toast($t('Creating the page…'))
    const saved = await cp.saveReadingPage(o.docId, await drawn(state.files.find((f) => f.docId === o.docId)), res.data.password)
    if (saved) toast($t('Saved {saved}', { saved }))
  } catch (err) { toast(cleanError(err)) }
}

// What a page keeps of a document: these elements, and these of what they
// say about themselves. Whatever isn't here (which comment some words have,
// which file a chip is, who suggested what) stays in commonplace.
const TAGS = new Set('p h1 h2 h3 h4 ul ol li blockquote pre code hr br strong b em i u s del sub sup mark a img span div table colgroup col thead tbody tr td th label input nav'.split(' '))
const MATH = new Set('math semantics mrow mi mo mn ms mtext mspace msup msub msubsup mfrac msqrt mroot munder mover munderover mtable mtr mtd mstyle mpadded mphantom menclose mglyph'.split(' '))
const STYLES = ['text-align', 'color', 'background-color', 'font-size', 'font-family', 'line-height', 'margin-left', 'width']
const KEPT = { a: ['href'], img: ['src', 'alt', 'width', 'height'], td: ['colspan', 'rowspan'], th: ['colspan', 'rowspan'], ol: ['start'], ul: ['data-type'], input: ['type', 'checked', 'disabled'] }
const MATH_KEPT = ['display', 'mathvariant', 'stretchy', 'fence', 'separator', 'accent', 'accentunder', 'width', 'height', 'depth', 'lspace', 'rspace', 'minsize', 'maxsize', 'linethickness', 'columnalign', 'rowspacing', 'columnspacing', 'displaystyle', 'scriptlevel', 'notation']

function onlyShown (box) {
  for (const n of [...box.querySelectorAll('*')].reverse()) {
    const tag = n.localName
    const math = MATH.has(tag)
    if (!math && !TAGS.has(tag)) { if (['annotation', 'script', 'style'].includes(tag)) n.remove(); else n.replaceWith(...n.childNodes); continue }
    const style = math ? '' : STYLES.map((k) => [k, n.style.getPropertyValue(k)]).filter(([, v]) => v && !/url|expression/i.test(v)).map(([k, v]) => `${k}:${v}`).join(';')
    const keeps = math ? MATH_KEPT : KEPT[tag] || []
    for (const a of [...n.attributes]) if (!keeps.includes(a.name)) n.removeAttribute(a.name)
    if (style) n.setAttribute('style', style)
    if (tag === 'a' && !/^(https?:|mailto:)/i.test(n.getAttribute('href') || '')) n.removeAttribute('href')
    if (tag === 'a') n.setAttribute('rel', 'noopener noreferrer')
    if (tag === 'img' && !/^data:image\//.test(n.getAttribute('src') || '')) n.remove()
    if (tag === 'input') { if (n.type === 'checkbox') n.setAttribute('disabled', ''); else n.remove() }
  }
}

// A document as plain HTML: its words as the editor writes them, with
// formulas as the MathML every browser draws, its footnotes at the end, and
// what's only suggested left as it was.
async function documentHtml (html) {
  const box = new DOMParser().parseFromString(`<main>${html}</main>`, 'text/html').querySelector('main')
  for (const n of box.querySelectorAll('[data-suggested], ins, [data-type="page-list"]')) n.remove()
  for (const n of box.querySelectorAll('del')) n.replaceWith(...n.childNodes)
  const { default: katex } = await import('katex')
  for (const n of box.querySelectorAll('[data-latex], [data-type*="math" i]')) {
    const tex = n.getAttribute('data-latex') || n.textContent
    try { n.innerHTML = katex.renderToString(tex, { output: 'mathml', throwOnError: false, displayMode: /block/i.test(n.dataset.type || '') || n.tagName === 'DIV' }) } catch { n.textContent = tex }
  }
  const notes = [...box.querySelectorAll('sup[data-type="footnote"]')].map((n, i) => { n.textContent = String(i + 1); return n.dataset.text })
  for (const toc of box.querySelectorAll('nav[data-type="toc"]')) toc.replaceChildren(el('ul', {}, ...[...box.querySelectorAll('h1, h2, h3')].map((h) => el('li', { style: `margin-left:${(Number(h.localName[1]) - 1) * 1.2}em` }, h.textContent))))
  if (notes.length) box.append(el('hr'), el('ol', {}, ...notes.map((t) => el('li', {}, t))))
  for (const img of box.querySelectorAll('img')) {
    if (img.src.startsWith('data:')) continue
    try { img.src = await asData(await (await fetch(img.src)).blob()) } catch { img.remove() }
  }
  onlyShown(box)
  return box.innerHTML
}

const asData = (blob) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r.readAsDataURL(blob) })

// A PDF's pages as pictures, with their words for screen readers.
async function pagesOf (data) {
  const task = openPdf({ data })
  try {
    const doc = await task.promise
    if (doc.numPages > MOST_PAGES) throw new Error($t('This is too long for one page. The limit is {MOSTPAGES} pages.', { MOSTPAGES: MOST_PAGES }))
    const out = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const one = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: Math.min(2, 1600 / one.width) })
      const canvas = el('canvas', { width: String(Math.ceil(viewport.width)), height: String(Math.ceil(viewport.height)) })
      await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise
      const text = (await page.getTextContent()).items.map((i) => i.str + (i.hasEOL ? '\n' : '')).join('')
      out.push({ src: canvas.toDataURL('image/jpeg', 0.86), text: $t('Page {n}. {text}', { n, text }).slice(0, 20000) })
    }
    return out
  } finally { task.destroy() }
}
