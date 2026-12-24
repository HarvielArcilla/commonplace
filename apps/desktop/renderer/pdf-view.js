// PDFs drawn by commonplace itself (pdf.js), as pages on the desk like a
// document's, rather than in a viewer of its own: the file streams from
// disk as pages come into view, the text can be selected and searched with
// the window's find, and zoom lives in the app's toolbar.
//
// Highlights are places in a page's text: { page, start, end }, counted in
// characters of the page's text as pdf.js lays it out, so they land in the
// same place at any zoom and on every computer.

import * as pdfjs from 'pdfjs-dist'
import { el } from './ui.js'

pdfjs.GlobalWorkerOptions.workerSrc = 'dist/pdf.worker.js'

const GAP = 24

// onState({ page, pages, zoom }) as you scroll and zoom; onMarkClick(id)
// when a highlight is clicked.
// at: where another view of it was (place()), to open at the same spot.
export function mountPdf ({ parent, src, data = null, at = null, onPoint = null, onState = () => {}, onError = () => {}, onMarkClick = () => {}, onReady = () => {} }) {
  // Pages open at their own size (as a document's do), smaller if the
  // window is narrow; "fit" makes them as wide as the window.
  const v = { zoom: at?.fit === false ? at.zoom : null, fit: at ? at.fit : 'page', pages: [], doc: null, gone: false, marks: [], onMarkClick }
  v.scroller = el('div', { class: 'pdf-pages' })
  parent.replaceChildren(v.scroller)

  const task = pdfjs.getDocument({ ...(data ? { data } : { url: src }), isEvalSupported: false, disableAutoFetch: true, rangeChunkSize: 256 * 1024, enableXfa: false })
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
  // A click (not a selection) on a highlight. (The text is on top, so the
  // highlights under it are found by where the click was.)
  v.scroller.addEventListener('click', (e) => {
    if (!window.getSelection()?.isCollapsed) return
    for (const d of v.scroller.querySelectorAll('.pdf-mark')) {
      const r = d.getBoundingClientRect()
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) { v.onMarkClick(d.dataset.id, e); return }
    }
  })
  // A double click, as a place on its page: { page, x, y } in the PDF's own
  // points, from the top left.
  if (onPoint) v.scroller.addEventListener('dblclick', (e) => {
    const box = e.target.closest?.('.pdf-page')
    if (!box) return
    const r = box.getBoundingClientRect()
    onPoint({ page: box.pdfPage.n, x: (e.clientX - r.left) / v.zoom, y: (e.clientY - r.top) / v.zoom })
  })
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
      if (i === 1) layout(v, v.fit ? null : v.zoom)
      else size(v, p)
      io.observe(p.box)
    }
    if (at) v.scroller.scrollTop = at.top
    onReady()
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
    place: () => ({ fit: v.fit, zoom: v.zoom, top: v.scroller.scrollTop }),
    // To the first page with these words, once it's open.
    async find (words) {
      const want = words.toLowerCase().replace(/\s+/g, ' ')
      for (let i = 0; i < 50 && !v.pages.length; i++) await new Promise((resolve) => setTimeout(resolve, 100))
      for (const [i, p] of v.pages.entries()) {
        const { items } = await p.page.getTextContent()
        if (items.map((x) => x.str + (x.hasEOL ? ' ' : '')).join('').replace(/\s+/g, ' ').toLowerCase().includes(want)) { this.goTo(i + 1); return }
      }
    },
    goTo (n) { v.pages[n - 1]?.box.scrollIntoView({ block: 'start' }) },
    // The selected text, as a place: { page, start, end, text } or null.
    selection: () => selectionPlace(v),
    // Highlights to show: [{ id, page, start, end (or rects, in PDF points),
    // color, mine?, active?, inFile? (drawn by the PDF itself) }].
    setMarks (marks) {
      v.marks = marks
      for (const p of v.pages) paint(v, p)
    },
    // Scrolls to a highlight and makes it stand out for a moment.
    reveal (place) {
      const p = v.pages[place.page - 1]
      if (!p) return
      // (To the words themselves: a page can be taller than the window.)
      const [first] = p.drawn != null ? rangeRects(v, p, place) : []
      v.scroller.scrollTo({ top: p.box.offsetTop + (first ? first[1] : 0) - v.scroller.clientHeight / 3, behavior: 'smooth' })
      p.flash = place
      setTimeout(() => { p.flash = null; paint(v, p) }, 1600)
      paint(v, p)
    },
    // Points at a box ({ page, x, y, w, h }, from the page's top left).
    point ({ page, x, y, w, h }) {
      const p = v.pages[page - 1]
      if (!p) return
      v.scroller.scrollTo({ top: p.box.offsetTop + y * v.zoom - v.scroller.clientHeight / 3, behavior: 'smooth' })
      const mark = el('div', { class: 'pdf-point', style: `left:${(x - 4) * v.zoom}px;top:${(y - 2) * v.zoom}px;width:${(w + 8) * v.zoom}px;height:${(h + 4) * v.zoom}px` })
      p.box.append(mark)
      setTimeout(() => mark.remove(), 1600)
    },
    // Where a place is on the page, in PDF points from the page's bottom
    // left (for writing highlights into a PDF): [[x1, y1, x2, y2], ...].
    async pdfRects (place) {
      const p = v.pages[place.page - 1]
      if (!p) return []
      if (p.drawn == null) await draw(v, p, true)
      return rangeRects(v, p, place).map(([x, y, w, h]) => {
        const vp = p.base.clone({ scale: v.zoom })
        const [x1, y1] = vp.convertToPdfPoint(x, y + h)
        const [x2, y2] = vp.convertToPdfPoint(x + w, y)
        return [x1, y1, x2, y2]
      })
    },
    // The same as fractions of the page as seen: [{ page, x, y, w, h }].
    async boxes (place) {
      const p = v.pages[place.page - 1]
      if (!p) return []
      if (p.drawn == null) await draw(v, p, true)
      const { width, height } = p.box.getBoundingClientRect()
      return rangeRects(v, p, place).map(([x, y, w, h]) => ({ page: place.page, x: x / width, y: y / height, w: w / width, h: h / height }))
    },
    // Where a page is drawn, to put something over it.
    boxOf: (n) => v.pages[n - 1]?.box,
    // A page to keep as a picture: { canvas, width, height (in points, as
    // seen), text: [{ s, x, y, size, width }] }, its level text and where
    // it is from the top left.
    async picture (n, dpi = 200) {
      const { page } = v.pages[n - 1]
      const one = page.getViewport({ scale: 1 })
      const vp = page.getViewport({ scale: Math.min(dpi / 72, 6000 / Math.max(one.width, one.height)) })
      const canvas = el('canvas', { width: String(Math.ceil(vp.width)), height: String(Math.ceil(vp.height)) })
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise
      const text = []
      for (const i of (await page.getTextContent()).items) {
        if (!i.str?.trim()) continue
        const [a, b, , , x, y] = pdfjs.Util.transform(one.transform, i.transform)
        if (Math.abs(b) < 0.01 * Math.abs(a) && a > 0) text.push({ s: i.str, x, y, size: Math.hypot(i.transform[2], i.transform[3]), width: i.width })
      }
      return { canvas, width: one.width, height: one.height, text }
    },
    // A small picture of a page, as a data URL.
    async thumb (n, width = 150) {
      const p = v.pages[n - 1]
      if (!p) return null
      const vp = p.base.clone({ scale: width / p.base.width })
      const canvas = el('canvas', { width: String(Math.ceil(vp.width)), height: String(Math.ceil(vp.height)) })
      await p.page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport: vp }).promise
      return canvas.toDataURL('image/png')
    },
    get pages () { return v.pages.length },
    // Where a point on screen is: { page, x, y } as fractions of the page as
    // seen, from its top left; null when it's not on a page.
    pointAt (clientX, clientY) {
      for (const p of v.pages) {
        const r = p.box.getBoundingClientRect()
        if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) return { page: p.n, x: (clientX - r.left) / r.width, y: (clientY - r.top) / r.height, box: r }
      }
      return null
    },
    get scroller () { return v.scroller },
    // The text of a page (as highlights count it).
    async pageText (n) {
      const p = v.pages[n - 1]
      if (!p) return ''
      const content = await p.page.getTextContent()
      return content.items.map((i) => i.str + (i.hasEOL ? '\n' : '')).join('')
    },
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
async function draw (v, p, offscreen = false) {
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
  const marks = el('div', { class: 'pdf-marks' })
  p.box.replaceChildren(canvas, marks, text)
  p.text = text
  p.marksLayer = marks
  try { await new pdfjs.TextLayer({ textContentSource: p.page.streamTextContent(), container: text, viewport: vp }).render() } catch {}
  paint(v, p)
}

// The text nodes of a page's text layer, in order, with where each starts.
function textNodes (p) {
  const out = []
  if (!p.text) return out
  const walk = document.createTreeWalker(p.text, NodeFilter.SHOW_TEXT)
  let at = 0
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    out.push({ node: n, at })
    at += n.data.length
  }
  return out
}

function selectionPlace (v) {
  const sel = window.getSelection()
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null
  const range = sel.getRangeAt(0)
  const p = v.pages.find((x) => x.text?.contains(range.startContainer))
  if (!p) return null
  const nodes = textNodes(p)
  const offset = (container, off, end) => {
    const hit = nodes.find((n) => n.node === container)
    if (hit) return hit.at + off
    // (A selection that ends outside this page's text: up to its end.)
    if (!p.text.contains(container)) return end ? (nodes.at(-1)?.at ?? 0) + (nodes.at(-1)?.node.data.length ?? 0) : 0
    const r = document.createRange()
    r.setStart(p.text, 0)
    r.setEnd(container, off)
    return r.toString().length
  }
  const start = offset(range.startContainer, range.startOffset, false)
  const end = offset(range.endContainer, range.endOffset, true)
  if (end <= start) return null
  const text = nodes.map((n) => n.node.data).join('').slice(start, end).replace(/\s+/g, ' ').trim()
  return text ? { page: p.n, start, end, text } : null
}

// The boxes a place covers on its page, in page pixels at the current zoom:
// [[x, y, w, h], ...], one per line.
function rangeRects (v, p, { start, end }) {
  const nodes = textNodes(p)
  if (!nodes.length) return []
  const box = p.box.getBoundingClientRect()
  const range = document.createRange()
  const find = (at) => nodes.findLast((n) => n.at <= at) || nodes[0]
  const a = find(start)
  const b = find(Math.max(start, end - 1))
  try {
    range.setStart(a.node, Math.min(a.node.data.length, start - a.at))
    range.setEnd(b.node, Math.min(b.node.data.length, end - b.at))
  } catch { return [] }
  const lines = []
  for (const r of range.getClientRects()) {
    if (r.width < 1 || r.height < 1) continue
    const x = r.left - box.left
    const y = r.top - box.top
    // (Pieces of one line become one box.)
    const line = lines.find((l) => Math.abs(l[1] - y) < r.height / 2 && Math.abs(l[3] - r.height) < r.height / 2)
    if (line) { const right = Math.max(line[0] + line[2], x + r.width); line[0] = Math.min(line[0], x); line[2] = right - line[0] } else lines.push([x, y, r.width, r.height])
  }
  return lines
}

const COLORS = { yellow: '#ffd84d', green: '#8fdc7a', blue: '#8cc4ff', pink: '#ff9ccf' }
export const MARK_COLORS = Object.keys(COLORS)

function paint (v, p) {
  if (!p.marksLayer) return
  const divs = []
  for (const m of v.marks) {
    if (m.page !== p.n) continue
    const flash = p.flash && p.flash.start === m.start && p.flash.end === m.end
    // (Some know their place in the PDF's own points.)
    const boxes = m.rects ? m.rects.map((r) => { const vp = p.base.clone({ scale: v.zoom }); const [[a, b], [c, d]] = [vp.convertToViewportPoint(r[0], r[1]), vp.convertToViewportPoint(r[2], r[3])]; return [Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b)] }) : rangeRects(v, p, m)
    for (const [x, y, w, h] of boxes) {
      divs.push(el('div', {
        class: `pdf-mark${m.mine ? ' pdf-mark-mine' : ''}${m.inFile ? ' pdf-mark-file' : ''}${m.active || flash ? ' pdf-mark-active' : ''}`,
        style: `left:${x - 1}px;top:${y}px;width:${w + 2}px;height:${h}px;--mark:${COLORS[m.color] || COLORS.yellow}`,
        'data-id': m.id
      }))
    }
  }
  p.marksLayer.replaceChildren(...divs)
}

// The first page, small, as a picture (for the Drive's covers).
export const firstPage = async (src, width) => (await pageCanvas(src, 1, width)).toDataURL('image/jpeg', 0.85)

// A page (from 1) as a canvas this wide.
export async function pageCanvas (src, n, width) {
  const task = pdfjs.getDocument({ url: src, isEvalSupported: false, disableAutoFetch: true, rangeChunkSize: 256 * 1024, enableXfa: false })
  try {
    const page = await (await task.promise).getPage(n)
    const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise
    return canvas
  } finally { task.destroy() }
}

export async function pageCount (src) {
  const task = pdfjs.getDocument({ url: src, isEvalSupported: false, disableAutoFetch: true, rangeChunkSize: 256 * 1024, enableXfa: false })
  try { return (await task.promise).numPages } finally { task.destroy() }
}
