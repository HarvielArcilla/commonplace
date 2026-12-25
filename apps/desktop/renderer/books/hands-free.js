// Pages that turn themselves, or a chapter that scrolls itself. From Margins
// (github.com/HarvielArcilla/margins, MIT).

export function handsFree (b, { turn, changed = () => {} }) {
  let on = false
  let raf = 0
  let since = 0
  let carry = 0
  const bar = Object.assign(document.createElement('div'), { className: 'book-auto', hidden: true })
  b.el.view.append(bar)

  const step = (now) => {
    if (!on || b.gone) return
    raf = requestAnimationFrame(step)
    if (b.s.flow === 'paginated') {
      const done = (now - since) / (b.s.autoTurnSeconds * 1000)
      bar.style.transform = `scaleX(${Math.min(1, done)})`
      if (done >= 1) { since = now; if (b.location?.atEnd) stop(); else turn(1, { by: 'itself' }) }
      return
    }
    const box = b.rendition?.manager?.container
    carry += (b.s.autoScrollSpeed * Math.min(100, now - since)) / 1000
    since = now
    const px = Math.floor(carry)
    carry -= px
    if (!box || !px) return
    box.scrollTop += px
    // (A chapter at a time: the next one once this one is read.)
    if (b.s.flow === 'scrolled' && box.scrollTop + box.clientHeight >= box.scrollHeight - 2) { if (b.location?.atEnd) stop(); else b.rendition.next() }
  }
  const start = () => { on = true; since = performance.now(); bar.hidden = b.s.flow !== 'paginated'; raf = requestAnimationFrame(step); changed(on) }
  const stop = () => { if (!on) return; on = false; cancelAnimationFrame(raf); bar.hidden = true; changed(on) }

  return {
    get on () { return on },
    toggle () { if (on) stop(); else start(); return on },
    stop,
    // You turned a page: the time starts again (or scrolling stops).
    touched () { if (on && b.s.flow === 'paginated') since = performance.now(); else stop() },
    destroy () { stop(); bar.remove() }
  }
}
