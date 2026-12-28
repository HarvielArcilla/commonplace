// The window moves by the bar over a file, as it does by the strip of tabs.
// Only the window's own page can say where it's moved by (app-region, in
// styles.css), and a file is in a frame. So over the bar of each frame that's
// shown lies a sheet that nothing is seen of and that lets every click
// through: the window moves by it, except where the bar has something to use.

import { el } from './ui.js'

const USED = 'button, input, select, a, summary, [tabindex], .doc-status, .presence'
const OVER = 'dialog[open], .menu, [popover]:popover-open' // (what may lie over the bar)

// Lays one over a frame that has loaded. Returns { draw, stop }: draw() again
// once the frame has been shown, hidden or moved.
export function dragBy (frame) {
  const doc = frame.contentDocument
  const view = doc.defaultView
  const bar = doc.querySelector('.bar')
  const sheet = el('div', { class: 'drag-sheet', 'aria-hidden': 'true' })
  frame.after(sheet)

  let due = 0
  const draw = () => { due ||= requestAnimationFrame(() => { due = 0; lay() }) }
  function lay () {
    const b = bar.getBoundingClientRect()
    sheet.hidden = frame.classList.contains('off') || !b.height
    if (sheet.hidden) return
    const inStyle = (node, x, y, w, h) => Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` })
    inStyle(sheet, frame.offsetLeft + b.x, b.y, b.width, b.height)
    const holes = [...bar.querySelectorAll(USED), ...doc.querySelectorAll(OVER)].map((n) => n.getBoundingClientRect()).filter((r) => r.width && r.height && r.top < b.bottom && r.bottom > b.top)
    sheet.replaceChildren(...holes.map((r) => { const hole = el('i'); inStyle(hole, r.x - b.x, r.y - b.y, r.width, r.height); return hole }))
  }

  const sized = new view.ResizeObserver(draw)
  const watchSizes = () => { sized.disconnect(); for (const n of [bar, ...bar.querySelectorAll(USED)]) sized.observe(n) }
  const inBar = new view.MutationObserver(() => { watchSizes(); draw() })
  inBar.observe(bar, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class'] })
  const onPage = new view.MutationObserver(draw) // (menus and dialogs)
  onPage.observe(doc.body, { childList: true, attributes: true, attributeFilter: ['class'] })
  doc.addEventListener('toggle', draw, true)
  watchSizes()
  draw()
  return {
    draw,
    stop () { cancelAnimationFrame(due); sized.disconnect(); inBar.disconnect(); onPage.disconnect(); sheet.remove() }
  }
}
