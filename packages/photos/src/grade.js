// Grading: what's done to a photo's colors beyond its light. One value to
// a key, like the rest (model.js), so people working on different colors
// never collide. No DOM code.
//
//   ydoc.getMap('photo.grade')
//     'red.h', 'red.s', 'red.l' ...   each hue on its own: turned, stronger
//                                     or weaker, lighter or darker (-100..100)
//     'shadows.h' (0..360), 'shadows.s' (0..100), 'shadows.l' (-100..100)
//                                     a color laid into the shadows, the
//                                     midtones ('mids'), the highlights ('highs')
//                                     and all of it ('all')
//     'balance'                       -100..100: more of it shadows, or
//                                     highlights, to those
//     'lut'                           { name, size, data }: a look from a
//                                     .cube file, as bytes in base64
//     'lutAmount'                     0..100

import { $t } from '@commonplace/words'
import { ADJUST, ADJUSTMENTS, CURVE } from './model.js'

export const GRADE = 'photo.grade'
// Each hue, where it is on the wheel, and a color to show it by.
export const HUES = [['red', $t('Reds'), 0], ['orange', $t('Oranges'), 30], ['yellow', $t('Yellows'), 60], ['green', $t('Greens'), 120], ['aqua', $t('Aquas'), 180], ['blue', $t('Blues'), 225], ['purple', $t('Purples'), 270], ['pink', $t('Pinks'), 320]]
export const TONES = [['shadows', $t('Shadows')], ['mids', $t('Midtones')], ['highs', $t('Highlights')], ['all', $t('Global')]]
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Number(n) || 0))

const RANGE = {}
for (const [h] of HUES) for (const k of 'hsl') RANGE[`${h}.${k}`] = [-100, 100]
for (const [t] of TONES) Object.assign(RANGE, { [`${t}.h`]: [0, 360], [`${t}.s`]: [0, 100], [`${t}.l`]: [-100, 100] })
RANGE.lutAmount = [0, 100]
RANGE.balance = [-100, 100]

export function readGrade (ydoc) {
  const m = ydoc.getMap(GRADE)
  const g = Object.fromEntries(Object.entries(RANGE).map(([k, [lo, hi]]) => [k, clamp(m.get(k) ?? (k === 'lutAmount' ? 100 : 0), lo, hi)]))
  const lut = m.get('lut')
  g.lut = lut && Number.isInteger(lut.size) && lut.size > 1 && lut.size <= 33 && typeof lut.data === 'string' && lut.data.length === Math.ceil(lut.size ** 3 * 3 / 3) * 4 ? lut : null
  return g
}

export function setGrade (ydoc, patch) {
  const m = ydoc.getMap(GRADE)
  ydoc.transact(() => {
    for (const [k, v] of Object.entries(patch)) {
      if (k === 'lut') { if (v) m.set('lut', v); else m.delete('lut') } else if (RANGE[k]) m.set(k, clamp(v, ...RANGE[k]))
    }
  })
}

export const isGraded = (ydoc) => { const g = readGrade(ydoc); return Boolean(g.lut && g.lutAmount) || Object.keys(RANGE).some((k) => !/\.h$|lutAmount|balance/.test(k) && g[k]) || HUES.some(([h]) => g[`${h}.h`]) }

// What the hue mix does to every hue, as 256 steps round the wheel of
// [turn, strength, lightness, 255], 128 being no change: a texture for the
// shader. Between two of the named hues it's some of each.
export function mixTable (grade) {
  const out = new Uint8Array(256 * 4)
  for (let i = 0; i < 256; i++) {
    const deg = i / 256 * 360
    let k = HUES.length - 1
    while (k > 0 && HUES[k][2] > deg) k--
    const next = HUES[(k + 1) % HUES.length]
    const span = (next[2] - HUES[k][2] + 360) % 360
    const t = (deg - HUES[k][2]) / span
    const w = t * t * (3 - 2 * t)
    'hsl'.split('').forEach((c, j) => { out[i * 4 + j] = Math.round(128 + 1.27 * (grade[`${HUES[k][0]}.${c}`] * (1 - w) + grade[`${next[0]}.${c}`] * w)) })
    out[i * 4 + 3] = 255
  }
  return out
}

// A tone's color as what it adds to red, green and blue, and its lightness.
export function toneTint (grade, tone) {
  const s = grade[`${tone}.s`] / 100
  const h = grade[`${tone}.h`] / 60
  const c = (n) => { const k = (n + h) % 6; return Math.max(0, Math.min(1, Math.min(k, 4 - k))) }
  const rgb = [c(5), c(3), c(1)].map((x) => 1 - x)
  const grey = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
  return [...rgb.map((x) => (x - grey) * s * 0.32 + 0), grade[`${tone}.l`] / 100 * 0.25]
}

// ---- looks ---------------------------------------------------------------------------

const S = (points) => ({ rgb: points })
export const LOOKS = [
  { name: $t('Warm print'), adjust: { warmth: 12, contrast: 8, vibrance: 12, fade: 18 }, grade: { 'highs.h': 42, 'highs.s': 22, 'shadows.h': 20, 'shadows.s': 12 } },
  { name: $t('Morning'), adjust: { exposure: 0.2, shadows: 24, highlights: -20, warmth: -6, vibrance: 14 }, grade: { 'shadows.h': 215, 'shadows.s': 18, 'highs.h': 48, 'highs.s': 14 } },
  { name: $t('Dusk'), adjust: { contrast: 14, vibrance: 8 }, grade: { 'shadows.h': 195, 'shadows.s': 38, 'highs.h': 28, 'highs.s': 34, 'blue.h': -18, 'orange.s': 12 } },
  { name: $t('Faded'), adjust: { contrast: -12, saturation: -22, fade: 48, grain: 18 }, grade: { 'shadows.h': 230, 'shadows.s': 12 } },
  { name: $t('Garden'), adjust: { shadows: 14, vibrance: 22, clarity: 14 }, grade: { 'green.h': -14, 'green.s': 10, 'green.l': -10, 'yellow.h': 8 } },
  { name: $t('Black and white'), adjust: { saturation: -100, contrast: 14, clarity: 16 }, grade: {} },
  { name: $t('Ink'), adjust: { saturation: -100, clarity: 30, grain: 26 }, grade: {}, curve: S([[0, 0], [0.25, 0.14], [0.72, 0.84], [1, 1]]) },
  { name: $t('Silver'), adjust: { saturation: -100, fade: 26, shadows: 18 }, grade: { 'shadows.h': 28, 'shadows.s': 14, 'highs.h': 40, 'highs.s': 8 } }
]

// A look put on, in place of the light and color there were (not the crop
// or the layers). null: none.
export function setLook (ydoc, look) {
  ydoc.transact(() => {
    for (const name of [ADJUST, CURVE, GRADE]) { const m = ydoc.getMap(name); for (const k of [...m.keys()]) m.delete(k) }
    if (!look) return
    for (const [k, v] of Object.entries(look.adjust)) if (ADJUSTMENTS.some((a) => a[0] === k)) ydoc.getMap(ADJUST).set(k, v)
    for (const [k, v] of Object.entries(look.curve || {})) ydoc.getMap(CURVE).set(k, v)
    setGrade(ydoc, look.grade)
  })
}

// A .cube file (Resolve, Premiere, Lightroom and most others write them),
// as { name, size, data }, no finer than 33 steps a side.
export function readCube (text, name = $t('Appearance')) {
  let size = 0
  let title = name
  let [lo, hi] = [[0, 0, 0], [1, 1, 1]]
  const rows = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const [word, ...rest] = line.split(/\s+/)
    if (word === 'TITLE') title = /"(.*)"/.exec(line)?.[1] || title
    else if (word === 'LUT_3D_SIZE') size = Number(rest[0])
    else if (word === 'LUT_1D_SIZE') throw new Error($t('This .cube file contains only 1D curves, which aren’t supported. Export a 3D LUT.'))
    else if (word === 'DOMAIN_MIN') lo = rest.map(Number)
    else if (word === 'DOMAIN_MAX') hi = rest.map(Number)
    else if (/^[-+.\d]/.test(word)) rows.push([word, ...rest].slice(0, 3).map(Number))
    if (rows.length > 130 ** 3) break
  }
  if (!(size > 1 && size <= 129) || rows.length !== size ** 3 || rows.some((r) => r.length < 3 || !r.every(Number.isFinite))) throw new Error($t('This .cube file is incomplete or damaged.'))
  if ([...lo, ...hi].some((x, i) => x !== (i < 3 ? 0 : 1))) throw new Error($t('This LUT is designed for camera footage with its own input range, so it wouldn’t look right on a photo.'))
  const n = Math.min(33, size)
  const at = (r, g, b) => rows[r + size * (g + size * b)]
  const bytes = new Uint8Array(n ** 3 * 3)
  let p = 0
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    const f = [r, g, b].map((x) => x / (n - 1) * (size - 1))
    const f0 = f.map((x) => Math.min(size - 2, Math.floor(x)))
    const t = f.map((x, i) => x - f0[i])
    for (let c = 0; c < 3; c++) {
      let sum = 0
      for (let k = 0; k < 8; k++) {
        const d = [k & 1, (k >> 1) & 1, k >> 2]
        const w = d.reduce((a, x, i) => a * (x ? t[i] : 1 - t[i]), 1)
        if (w) sum += w * at(f0[0] + d[0], f0[1] + d[1], f0[2] + d[2])[c]
      }
      bytes[p++] = Math.round(Math.max(0, Math.min(1, sum)) * 255)
    }
  }
  let bin = ''
  for (let i = 0; i < bytes.length; i += 8190) bin += String.fromCharCode(...bytes.subarray(i, i + 8190))
  return { name: String(title).slice(0, 60), size: n, data: btoa(bin) }
}
export const lutBytes = (lut) => Uint8Array.from(atob(lut.data), (c) => c.charCodeAt(0))

// ---- by itself ------------------------------------------------------------------------

// Light that suits a photo, from how its brightness falls (256 counts):
// the darkest and lightest brought near the ends, the middle near the middle.
export function autoLight (counts) {
  const total = counts.reduce((a, b) => a + b, 0) || 1
  const at = (share) => { let n = 0; for (let i = 0; i < 256; i++) { n += counts[i]; if (n >= total * share) return i / 255 } return 1 }
  const [dark, mid, light] = [at(0.01), at(0.5), at(0.99)]
  const exposure = clamp(Math.log2((0.46 / Math.max(0.05, mid)) ** 1.1), -1, 1)
  return {
    exposure: Math.round(exposure * 20) / 20,
    contrast: Math.round(clamp((0.92 - (light - dark)) * 60, -10, 35)),
    highlights: light > 0.97 ? -Math.round(20 + 10 * Math.max(0, exposure)) : 0,
    shadows: dark < 0.04 ? 18 : 0,
    vibrance: 12
  }
}

// The warmth and tint that make a color ([r, g, b], 0..255, as it was taken)
// gray: what an eyedropper on a white wall wants. The same sums as the
// shader's, the other way.
export function grayFrom (rgb) {
  const [r, g, b] = rgb.map((x) => Math.max(0.004, x / 255) ** 2.2)
  const w = clamp((b - r) / (0.26 * r + 0.3 * b), -1, 1)
  const out = [r * (1 + 0.26 * w), g * (1 + 0.02 * w), b * (1 - 0.3 * w)].map((x) => x ** (1 / 2.2))
  const t = clamp((1 - (out[0] + out[2]) / 2 / out[1]) / 0.2, -1, 1)
  return { warmth: Math.round(w * 100), tint: Math.round(t * 100) }
}
