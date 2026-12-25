// "A page to read in any browser": what an open file looks like, for
// src/reading-page.js to put in a web page.

import { $t } from '@commonplace/words'
import { openPdf } from './pdf-open.js'
import { el, toast, dialog, cleanError } from './ui.js'
import { state, cp } from './state.js'
import { printable } from './printable.js'

const MOST_PAGES = 300

// Whether this file can be made into one.
export const readable = (o) => ['markdown', 'paged', 'sheet', 'slides', 'design', 'code'].includes(o.kind) || (o.kind === 'file' && /^(pdf|png|jpe?g|webp|gif)$/.test(o.view?.readingKind?.() || ''))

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
    const saved = await cp.saveReadingPage(o.docId, await contents(o), res.data.password)
    if (saved) toast($t('Saved {saved}', { saved }))
  } catch (err) { toast(cleanError(err)) }
}

async function contents (o) {
  if (o.kind === 'markdown') return { html: await documentHtml(o.editor) }
  if (o.kind === 'file') {
    const src = await o.view.readingSource()
    if (!src) throw new Error($t('This file isn’t on this computer yet.'))
    if (o.view.readingKind() !== 'pdf') return { pages: [{ src: await asData(await (await fetch(src)).blob()), text: '' }] }
    return { pages: await pagesOf(new Uint8Array(await (await fetch(src)).arrayBuffer())) }
  }
  if (['paged', 'slides', 'design'].includes(o.kind)) {
    const { payload, print } = await o.view.exportPayload('pdf', { plain: true })
    const unprint = print?.()
    try { return { pages: await pagesOf(new Uint8Array(await cp.pagePdf(o.docId, { ...payload, page: await printable() }))) } } finally { unprint?.() }
  }
  return {}
}

// A document as plain HTML: its words as the editor writes them, with
// formulas as the MathML every browser draws, and what's only suggested
// left as it was.
async function documentHtml (editor) {
  const box = new DOMParser().parseFromString(`<main>${editor.getHTML()}</main>`, 'text/html').querySelector('main')
  const { default: katex } = await import('katex')
  for (const n of box.querySelectorAll('[data-latex], [data-type*="math" i]')) {
    const tex = n.getAttribute('data-latex') || n.textContent
    try { n.innerHTML = katex.renderToString(tex, { output: 'mathml', throwOnError: false, displayMode: /block/i.test(n.dataset.type || '') || n.tagName === 'DIV' }) } catch { n.textContent = tex }
  }
  for (const n of box.querySelectorAll('ins')) n.replaceWith()
  for (const n of box.querySelectorAll('del')) n.replaceWith(...n.childNodes)
  for (const img of box.querySelectorAll('img')) {
    if (img.src.startsWith('data:')) continue
    try { img.src = await asData(await (await fetch(img.src)).blob()) } catch { img.remove() }
  }
  for (const n of box.querySelectorAll('script, style, iframe, object, embed, link, meta, form')) n.remove()
  for (const n of box.querySelectorAll('*')) for (const a of [...n.attributes]) if (/^on/i.test(a.name) || a.name === 'contenteditable') n.removeAttribute(a.name)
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
