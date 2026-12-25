// A web page, shown as a page: from its own origin (cppage://, see the
// app's page-scheme.js), where its scripts run but can't reach the app, the
// internet, or anything outside its folder. A link out of it is offered:
// one click opens it in the browser.

import { $t } from '@commonplace/words'
import { el, toast } from './ui.js'
import { cp } from './state.js'
import { shell } from './shell.js'

export const isPageName = (name) => /\.(html?|xhtml)$/i.test(String(name || ''))

const shown = () => [...document.querySelectorAll('iframe.page-frame')] // the pages on screen

export function offer (url) {
  let host = url
  try { const u = new URL(url); host = u.protocol === 'mailto:' ? u.pathname : u.host } catch {}
  toast($t('This page links to {host}.', { host }), { label: $t('Open in browser'), run: () => cp.openLink(url) }, { timeout: 8000 })
}

window.addEventListener('message', (e) => {
  // What a page keeps for next time (its localStorage).
  const kept = e.data?.commonplaceKeep
  if (kept) { const f = shown().find((x) => x.contentWindow === e.source); if (f) cp.keepForPage(f.page, kept).catch(() => {}); return }
  const url = e.data?.commonplaceLink
  if (typeof url !== 'string' || !/^(https?:|mailto:)/i.test(url)) return
  if (shown().some((f) => f.contentWindow === e.source)) offer(url)
})

// The window stopped a page leaving (main.js): bring the page back, and offer the link.
cp.onPageLink?.((url) => {
  if (shell && !shell.shows(window)) return // (another tab's)
  for (const f of shown()) f.reload?.()
  offer(url)
})

export function pageFrame (docId, title = $t('Page')) {
  let n = 0
  const frame = el('iframe', {
    class: 'page-frame',
    title,
    src: `cppage://${docId}/`,
    sandbox: 'allow-scripts allow-forms', // (no origin: page-scheme.js says why)
    referrerpolicy: 'no-referrer'
  })
  frame.page = docId
  frame.reload = () => { frame.src = `cppage://${docId}/?v=${++n}` }
  return { frame, reload: frame.reload }
}

export const isPageFile = (f) => (f.kind === 'code' && isPageName(f.title)) || (f.kind === 'file' && isPageName(f.upload?.name || f.title))
