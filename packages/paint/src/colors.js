// Colors that go together, by where they are round the wheel. No DOM code.

import { $t } from '@commonplace/words'

export const rgbOf = (hex) => { const n = parseInt(String(hex).slice(1), 16) || 0; return [n >> 16 & 255, n >> 8 & 255, n & 255] }
export const hexOf = (rgb) => `#${rgb.map((n) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0')).join('')}`

// Hue 0..360, saturation and brightness 0..1.
export function hsvOf (hex) {
  const [r, g, b] = rgbOf(hex).map((n) => n / 255)
  const [hi, lo] = [Math.max(r, g, b), Math.min(r, g, b)]
  const d = hi - lo
  const h = !d ? 0 : hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, hi ? d / hi : 0, hi]
}
export function fromHsv (h, s, v) {
  const f = (n) => { const k = (n + (((h % 360) + 360) % 360) / 60) % 6; return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) }
  return hexOf([f(5), f(3), f(1)])
}

export const HARMONIES = {
  complement: [$t('Complementary'), [180]],
  split: [$t('Split complementary'), [150, 210]],
  analogous: [$t('Analogous'), [-30, 30]],
  triad: [$t('Triadic'), [120, 240]],
  tetrad: [$t('Tetradic'), [90, 180, 270]],
  shades: [$t('Shades'), []]
}
// The others that go with a color.
export function harmony (hex, how) {
  const [h, s, v] = hsvOf(hex)
  if (how === 'shades') return [0.25, 0.45, 0.65, 0.85, 1].map((x) => fromHsv(h, x < v ? s : s * (1 - (x - v) * 0.8), x))
  return (HARMONIES[how] || HARMONIES.complement)[1].map((by) => fromHsv(h + by, s, v))
}
