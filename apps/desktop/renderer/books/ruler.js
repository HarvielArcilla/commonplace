// A reading ruler: a line, a band or a spotlight that follows the pointer, or
// the up and down arrows. From Margins (github.com/HarvielArcilla/margins, MIT).

export function readingRuler (b, { turn }) {
  const mark = Object.assign(document.createElement('div'), { className: 'book-ruler', hidden: true })
  b.el.stage.append(mark)
  let y = null // where it is, in the window
  const line = () => b.s.fontSize * b.s.lineHeight
  const on = () => b.s.ruler !== 'off'

  const draw = () => {
    const { s, layout: L } = b
    mark.hidden = !on() || y == null || !L
    if (mark.hidden) return
    const stage = b.el.stage.getBoundingClientRect()
    const thin = s.ruler === 'line'
    const h = thin ? 3 : line() * s.rulerLines
    mark.dataset.mode = s.ruler
    Object.assign(mark.style, { left: `${L.padX + L.inset - (thin ? 0 : 10)}px`, right: `${stage.width - L.padX - L.width + L.inset - (thin ? 0 : 10)}px`, top: `${(thin ? y + line() * 0.45 : y - h / 2) - stage.top}px`, height: `${h}px` })
    mark.style.setProperty('--ruler-by', String(s.rulerOpacity / 100))
  }

  return {
    get on () { return on() },
    draw,
    to (at) { if (on()) { y = at; draw() } },
    // By lines; past the page's edge, the page turns.
    by (lines) {
      const stage = b.el.stage.getBoundingClientRect()
      const [top, bottom] = [stage.top + b.layout.padY, stage.bottom - b.layout.padY]
      y = (y ?? top) + lines * line()
      if (y > bottom) { turn(1); y = top + line() / 2 } else if (y < top) { turn(-1); y = bottom - line() / 2 }
      draw()
    },
    destroy () { mark.remove() }
  }
}
