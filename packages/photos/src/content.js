// What a layer puts on a picture: text, or another picture. It's placed on
// the picture as it was taken, so cropping doesn't move it, but stays the
// right way up however the picture is turned.

import { fromSource } from './model.js'

export const FAMILY = {
  serif: '"Source Serif 4 Variable", Charter, Georgia, serif',
  sans: '"Inter Variable", system-ui, sans-serif',
  display: '"Instrument Serif", "Didot", "Bodoni 72", Georgia, serif',
  mono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
  hand: '"Bradley Hand", "Segoe Print", "Comic Sans MS", cursive'
}
export const FAMILY_NAMES = { serif: 'Serif', sans: 'Plain', display: 'Display', mono: 'Monospace', hand: 'Handwriting' }

// How large one width of the picture is in what's shown, in its pixels.
const widthOf = (crop, W, H) => (crop.rotate % 180 ? H : W) / crop.box.w

function setFont (c, l, px) { c.font = `${l.weight} ${px}px ${FAMILY[l.font]}` }

// Where it is in what's shown (W by H): its middle, size and turn.
export function contentBox (c, l, { crop }, W, H, image) {
  const [x, y] = fromSource(crop, [l.x, l.y], image.width, image.height)
  const one = widthOf(crop, W, H)
  if (l.kind === 'picture') return { x: x * W, y: y * H, w: l.w * one, h: (l.w * one) / l.ratio, turn: l.turn }
  const px = l.size * one
  setFont(c, l, px)
  const lines = (l.text || ' ').split('\n')
  return { x: x * W, y: y * H, w: Math.max(px * 0.3, ...lines.map((t) => c.measureText(t).width)), h: lines.length * px * 1.2, turn: l.turn, px, lines }
}

// pictureOf(src): a decoded picture, or null while it isn't yet.
export function drawContent (c, l, edits, W, H, image, pictureOf) {
  c.clearRect(0, 0, W, H)
  const b = contentBox(c, l, edits, W, H, image)
  c.save()
  c.translate(b.x, b.y)
  c.rotate((b.turn * Math.PI) / 180)
  if (l.kind === 'picture') {
    const p = pictureOf(l.src)
    if (l.shadow) { c.shadowColor = `rgba(0,0,0,${0.7 * l.shadow / 100})`; c.shadowBlur = b.w * 0.05; c.shadowOffsetY = b.w * 0.012 }
    c.imageSmoothingQuality = 'high'
    if (p) c.drawImage(p, -b.w / 2, -b.h / 2, b.w, b.h)
  } else {
    setFont(c, l, b.px)
    c.textAlign = l.align
    c.textBaseline = 'middle'
    const x = l.align === 'left' ? -b.w / 2 : l.align === 'right' ? b.w / 2 : 0
    const each = (draw) => b.lines.forEach((t, i) => draw(t, x, (i - (b.lines.length - 1) / 2) * b.px * 1.2))
    if (l.shadow) { c.shadowColor = `rgba(0,0,0,${0.85 * l.shadow / 100})`; c.shadowBlur = b.px * 0.22; c.shadowOffsetY = b.px * 0.03 }
    if (l.outline) {
      // (Dark around light letters, and light around dark ones.)
      const [r, g, bl] = [1, 3, 5].map((i) => parseInt(l.color.slice(i, i + 2), 16))
      c.strokeStyle = 0.2126 * r + 0.7152 * g + 0.0722 * bl > 128 ? '#141311' : '#fff'
      c.lineJoin = 'round'
      c.lineWidth = b.px * 0.24 * (l.outline / 100)
      each((t, tx, ty) => c.strokeText(t, tx, ty))
      c.shadowColor = 'transparent'
    }
    c.fillStyle = l.color
    each((t, tx, ty) => c.fillText(t, tx, ty))
  }
  c.restore()
}
