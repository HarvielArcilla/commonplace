// PDFs drawn by commonplace itself (pdf.js), as pages on the desk like a
// document's, rather than in a viewer of its own: the file streams from
// disk as pages come into view, the text can be selected and searched with
// the window's find, and zoom lives in the app's toolbar.

import * as pdfjs from 'pdfjs-dist'
import { el } from './ui.js'

pdfjs.GlobalWorkerOptions.workerSrc = 'dist/pdf.worker.js'

const GAP = 24

// onState({ page, pages, zoom }) as you scroll and zoom.
export function mountPdf ({ parent, src, onState = () => {}, onError = () => {} }) {
  // Pages open at their own size (as a document's do), smaller if the
  // window is narrow; "fit" makes them as wide as the window.
  const v = { zoom: null, fit: 'page', pages: [], doc: null, gone: false }
  v.scroller = el('div', { class: 'pdf-pages' })
  parent.replaceChildren(v.scroller)

  const task = pdfjs.getDocument({ url: src, isEvalSupported: false, disableAutoFetch: true, rangeChunkSize: 256 * 1024, enableXfa: false })
  // Pages are drawn as they come near, and let go once they're far away,
  // so a long PDF holds only a few pages' pictures at once.
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const p = e.target.pdfPage
      if (e.isIntersecting) draw(v, p)
      else if (p.drawn != null) { p.task?.cancel(); p.drawn = null; p.box.replaceChildren() }
    }
    report()
  }, { root: v.scroller, rootMargin: '800px 0px' })

  const report = () => {
    if (!v.pages.length) return
    const mid = v.scroller.scrollTop + v.scroller.clientHeight / 3
    const at = v.pages.findIndex((p) => p.box.offsetTop + p.box.offsetHeight > mid)
    onState({ page: (at < 0 ? v.pages.length - 1 : at) + 1, pages: v.pages.length, zoom: v.zoom })
  }
  v.scroller.addEventListener('scroll', report, { passive: true })
  const resize = new ResizeObserver(() => { if (v.fit) layout(v, null) })
  resize.observe(v.scroller)

  task.promise.then(async (doc) => {
    if (v.gone) return doc.destroy()
    v.doc = doc
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      if (v.gone) return
      const base = page.getViewport({ scale: 1 })
      const p = { n: i, page, base, box: el('div', { class: 'pdf-page' }), drawn: null }
      p.box.pdfPage = p
      v.pages.push(p)
      v.scroller.append(p.box)
      if (i === 1) layout(v, null)
      else size(v, p)
      io.observe(p.box)
    }
    report()
  }).catch((err) => { if (!v.gone) onError(err) })

  function layout (v, zoom) {
    if (!v.pages.length) return
    if (zoom == null) {
      const widest = Math.max(...v.pages.map((p) => p.base.width))
      const fit = (v.scroller.clientWidth - 2 * GAP) / widest
      // (pdf.js's scale 1 is 72 per inch; the window's is 96.)
      zoom = Math.max(0.25, v.fit === 'width' ? Math.min(4, fit) : Math.min(96 / 72, fit))
    }
    v.zoom = zoom
    for (const p of v.pages) size(v, p)
    for (const p of v.pages) if (p.drawn != null && near(v, p)) draw(v, p)
    report()
  }

  return {
    zoomIn () { v.fit = false; layout(v, Math.min(4, (v.zoom || 1) * 1.2)) },
    zoomOut () { v.fit = false; layout(v, Math.max(0.25, (v.zoom || 1) / 1.2)) },
    fitWidth () { v.fit = v.fit === 'width' ? 'page' : 'width'; layout(v, null) },
    goTo (n) { v.pages[n - 1]?.box.scrollIntoView({ block: 'start' }) },
    destroy () {
      v.gone = true
      io.disconnect()
      resize.disconnect()
      for (const p of v.pages) p.task?.cancel()
      task.destroy()
    }
  }
}

function size (v, p) {
  const vp = p.base.clone({ scale: v.zoom || 1 })
  p.box.style.width = `${Math.floor(vp.width)}px`
  p.box.style.height = `${Math.floor(vp.height)}px`
}

function near (v, p) {
  const top = p.box.offsetTop - v.scroller.scrollTop
  return top < v.scroller.clientHeight + 600 && top + p.box.offsetHeight > -600
}

// Draws a page at the current zoom (sharp on high-density screens), with
// its text on top to select.
async function draw (v, p) {
  if (p.drawn === v.zoom || v.gone) return
  p.drawn = v.zoom
  p.task?.cancel()
  const vp = p.base.clone({ scale: v.zoom })
  const ratio = window.devicePixelRatio || 1
  const canvas = el('canvas', { width: String(Math.floor(vp.width * ratio)), height: String(Math.floor(vp.height * ratio)) })
  canvas.style.width = `${Math.floor(vp.width)}px`
  canvas.style.height = `${Math.floor(vp.height)}px`
  const text = el('div', { class: 'textLayer' })
  text.style.setProperty('--scale-factor', String(v.zoom))
  text.style.setProperty('--total-scale-factor', String(v.zoom))
  p.task = p.page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport: vp, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : null })
  try {
    await p.task.promise
  } catch { return } // cancelled: zoomed again meanwhile
  if (p.drawn !== v.zoom) return
  p.box.replaceChildren(canvas, text)
  try { await new pdfjs.TextLayer({ textContentSource: p.page.streamTextContent(), container: text, viewport: vp }).render() } catch {}
}
