// A web page, shown as a page: from its own origin (cppage://, see the
// app's page-scheme.js), where its scripts run but can't reach the app, the
// internet, or anything outside its folder. A link out of it is offered:
// one click opens it in the browser.

import { el, toast } from './ui.js'
import { cp } from './state.js'

export const isPageName = (name) => /\.(html?|xhtml)$/i.test(String(name || ''))

const shown = () => [...document.querySelectorAll('iframe.page-frame')] // the pages on screen

export function offer (url) {
  let host = url
  try { const u = new URL(url); host = u.protocol === 'mailto:' ? u.pathname : u.host } catch {}
  toast(`This page links to ${host}.`, { label: 'Open in browser', run: () => cp.openLink(url) }, { timeout: 8000 })
}

window.addEventListener('message', (e) => {
  const url = e.data?.commonplaceLink
  if (typeof url !== 'string' || !/^(https?:|mailto:)/i.test(url)) return
  if (shown().some((f) => f.contentWindow === e.source)) offer(url)
})

// The window stopped a page leaving (main.js): bring the page back, and offer the link.
cp.onPageLink?.((url) => {
  for (const f of shown()) f.reload?.()
  offer(url)
})

export function pageFrame (docId, title = 'Page') {
  let n = 0
  const frame = el('iframe', {
    class: 'page-frame',
    title,
    src: `cppage://${docId}/`,
    sandbox: 'allow-scripts allow-same-origin allow-forms',
    referrerpolicy: 'no-referrer'
  })
  // (Its own origin, not the app's: allow-same-origin only lets it keep
  // its own storage and load the files beside it.)
  frame.reload = () => { frame.src = `cppage://${docId}/?v=${++n}` }
  return { frame, reload: frame.reload }
}

// The Drive's quick look at a web page: the page, big, over the Drive,
// with the way into commonCode. (Opening it there is the editor; this is
// just to see it.)
export function previewPage (f, { open, edit }) {
  const upload = f.kind === 'file'
  const ready = !upload || f.upload?.ready
  const page = ready ? pageFrame(f.docId, f.title) : null
  const close = () => d.close()
  const d = el('dialog', { class: 'page-preview', 'aria-label': `Preview of ${f.title}` },
    el('header', { class: 'page-preview-head' },
      el('h2', {}, f.title || 'Untitled'),
      el('span', { class: 'spacer' }),
      upload
        ? el('button', { type: 'button', class: 'btn', title: 'Makes a copy you edit together', onclick: () => { close(); edit() } }, 'Edit in commonCode')
        : el('button', { type: 'button', class: 'btn btn-primary', onclick: () => { close(); open() } }, 'Open in commonCode'),
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: close }, 'Close')),
    page ? page.frame : el('p', { class: 'page-preview-wait' }, 'This page isn’t on this computer yet. It downloads when someone who has it is online.'))
  d.addEventListener('close', () => d.remove())
  d.addEventListener('click', (e) => { if (e.target === d) close() }) // (a click outside it)
  document.body.append(d)
  d.showModal()
}

export const isPageFile = (f) => (f.kind === 'code' && isPageName(f.title)) || (f.kind === 'file' && isPageName(f.upload?.name || f.title))
