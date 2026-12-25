// The crop box: made to a shape, and dragged by its corners and sides. All
// in fractions of the picture (0..1), so a square box on a wide picture
// isn't a square in here: `k` is a shape as the box has it (boxShape). No
// DOM code.

import { $t } from '@commonplace/words'

const LEAST = 0.02
export const WHOLE = Object.freeze({ x: 0, y: 0, w: 1, h: 1 })
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))

// The shapes offered, as [text, what it's for].
export const RATIOS = [
  ['1:1', $t('Square')], ['4:5', $t('Portrait post')], ['5:4', $t('Large print')], ['3:2', $t('Most cameras')], ['2:3', $t('Portrait print')], ['4:3', $t('Classic screens')],
  ['3:4', $t('Tablet, portrait')], ['16:9', $t('Widescreen')], ['9:16', $t('Vertical: stories and reels')], ['1.85:1', $t('Cinema')], ['2.39:1', $t('Wide cinema')], ['21:9', $t('Ultrawide')]
]

// "16:9", "1080x1350", "2.39 / 1" or "1.85": how wide it is for its height,
// or null when it's no shape (or a sliver).
export function ratioOf (text) {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(?:[:x×/]\s*(\d+(?:[.,]\d+)?))?\s*$/i.exec(String(text ?? ''))
  if (!m) return null
  const [a, b] = [m[1], m[2] || '1'].map((n) => Number(n.replace(',', '.')))
  const r = a / b
  return r >= 0.05 && r <= 20 ? r : null
}

// A shape as the box has it: ratio is how the picture comes out, after it's
// been turned; width and height are the picture's own.
export const boxShape = (ratio, width, height, rotate = 0) => (ratio ? (rotate % 180 ? 1 / ratio : ratio) * height / width : null)

// The largest box of a shape, with its middle where `around` has it as far
// as there's room.
export function boxOf (k, around = WHOLE) {
  if (!k) return { ...WHOLE }
  const [w, h] = k < 1 ? [k, 1] : [1, 1 / k]
  const at = (from, size, long) => clamp(from + size / 2 - long / 2, 0, 1 - long)
  return { x: at(around.x, around.w, w), y: at(around.y, around.h, h), w, h }
}

// The box after its corner or side ('nw', 'e'...), or all of it ('move'),
// went (dx, dy) from where it was. k: the shape it keeps, or null. What's
// across from the hand stays where it is, and it never leaves the picture.
export function dragBox (was, how, dx, dy, k = null) {
  if (how === 'move') return { ...was, x: clamp(was.x + dx, 0, 1 - was.w), y: clamp(was.y + dy, 0, 1 - was.h) }
  const [w, e, n, s] = ['w', 'e', 'n', 's'].map((c) => how.includes(c))
  // (Where it's held still: a side, or the middle when it grows both ways.)
  const ax = w ? was.x + was.w : e ? was.x : was.x + was.w / 2
  const ay = n ? was.y + was.h : s ? was.y : was.y + was.h / 2
  const roomX = w ? ax : e ? 1 - ax : 2 * Math.min(ax, 1 - ax)
  const roomY = n ? ay : s ? 1 - ay : 2 * Math.min(ay, 1 - ay)
  let wide = was.w + (e ? dx : w ? -dx : 0)
  let high = was.h + (s ? dy : n ? -dy : 0)
  if (k) {
    if (!w && !e) wide = high * k
    else if (n || s) wide = Math.max(wide, high * k)
    wide = clamp(wide, Math.min(LEAST * Math.max(1, k), roomX), Math.min(roomX, roomY * k))
    high = wide / k
  } else {
    wide = w || e ? clamp(wide, Math.min(LEAST, roomX), roomX) : was.w
    high = n || s ? clamp(high, Math.min(LEAST, roomY), roomY) : was.h
  }
  return { x: w ? ax - wide : e ? ax : ax - wide / 2, y: n ? ay - high : s ? ay : ay - high / 2, w: wide, h: high }
}
