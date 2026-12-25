// Screws and what they go through, in millimeters: from the standards
// (ISO 261, 273, 4032, 4762, 7089, 10642 and DIN 974; ASME B18 for the ones
// in inches). Columns are what each row has, in order.

import { $t } from '@commonplace/words'

const COLUMNS = ['size', 'd', 'pitch', 'tap', 'close', 'normal', 'loose', 'head', 'bore', 'sink', 'flats', 'nut', 'key', 'washer', 'thick']
// size, thread, pitch, drill to tap; holes it goes through: close, normal,
// loose; a cap screw's head, the bore for it, a countersunk head; a nut's
// flats and height; the key; a washer's width and thickness.
const ROWS = [
  ['M2', 2, 0.4, 1.6, 2.2, 2.4, 2.6, 3.8, 4.4, 4.48, 4, 1.6, 1.5, 5, 0.3],
  ['M2.5', 2.5, 0.45, 2.05, 2.7, 2.9, 3.1, 4.5, 5.5, 5.6, 5, 2, 2, 6, 0.5],
  ['M3', 3, 0.5, 2.5, 3.2, 3.4, 3.6, 5.5, 6.5, 6.72, 5.5, 2.4, 2.5, 7, 0.5],
  ['M4', 4, 0.7, 3.3, 4.3, 4.5, 4.8, 7, 8, 8.96, 7, 3.2, 3, 9, 0.8],
  ['M5', 5, 0.8, 4.2, 5.3, 5.5, 5.8, 8.5, 10, 11.2, 8, 4.7, 4, 10, 1],
  ['M6', 6, 1, 5, 6.4, 6.6, 7, 10, 11, 13.44, 10, 5.2, 5, 12, 1.6],
  ['M8', 8, 1.25, 6.8, 8.4, 9, 10, 13, 15, 17.92, 13, 6.8, 6, 16, 1.6],
  ['M10', 10, 1.5, 8.5, 10.5, 11, 12, 16, 18, 22.4, 16, 8.4, 8, 20, 2],
  ['M12', 12, 1.75, 10.2, 13, 13.5, 14.5, 18, 20, 26.88, 18, 10.8, 10, 24, 2.5],
  ['M16', 16, 2, 14, 17, 17.5, 18.5, 24, 26, 33.6, 24, 14.8, 14, 30, 3],
  ['M20', 20, 2.5, 17.5, 21, 22, 24, 30, 33, 40.32, 30, 18, 17, 37, 3],
  ['M24', 24, 3, 21, 25, 26, 28, 36, 40, 53.76, 36, 21.5, 19, 44, 4],
  ['M30', 30, 3.5, 26.5, 31, 33, 35, 45, 50, 67.2, 46, 25.6, 22, 56, 4],
  ['#4-40', 2.845, 0.635, 2.261, 2.946, 3.264, 3.658, 4.648, 5.556, 6.477, 6.35, 2.489, 2.381, 7.938, 0.813],
  ['#6-32', 3.505, 0.794, 2.705, 3.658, 3.912, 4.394, 5.740, 7.144, 7.874, 7.938, 2.896, 2.778, 9.525, 1.245],
  ['#8-32', 4.166, 0.794, 3.454, 4.318, 4.699, 5.105, 6.858, 7.938, 9.119, 8.731, 3.302, 3.572, 11.113, 1.245],
  ['#10-24', 4.826, 1.058, 3.797, 5.055, 5.309, 5.791, 7.925, 9.525, 10.439, 9.525, 3.302, 3.969, 12.7, 1.245],
  ['1/4-20', 6.35, 1.27, 5.105, 6.756, 7.144, 7.541, 9.525, 11.113, 13.487, 11.113, 5.558, 4.763, 15.875, 1.651],
  ['5/16-18', 7.938, 1.411, 6.528, 8.334, 8.731, 9.525, 11.913, 13.494, 16.662, 12.7, 6.747, 6.35, 17.463, 1.651],
  ['3/8-16', 9.525, 1.588, 7.938, 9.922, 10.319, 11.113, 14.275, 15.875, 19.837, 14.288, 8.334, 7.938, 20.638, 1.651],
  ['1/2-13', 12.7, 1.954, 10.716, 13.494, 14.288, 15.081, 19.05, 20.638, 26.187, 19.05, 10.716, 9.525, 26.988, 2.413]
]
export const SCREWS = ROWS.map((r) => Object.fromEntries(COLUMNS.map((c, i) => [c, r[i]])))
export const screw = (size) => SCREWS.find((s) => s.size === size) || null
export const isInch = (s) => !s.size.startsWith('M')
// The sizes a file in that unit wants first.
export const sizesFor = (unit) => { const inch = unit === 'in' || unit === 'ft'; return [...SCREWS].sort((a, b) => (isInch(a) !== inch) - (isInch(b) !== inch)).map((s) => s.size) }

// What a coarse thread on a shaft of some width would be, or a guess at it.
export function pitchFor (d) {
  const s = SCREWS.filter((x) => !isInch(x)).sort((a, b) => Math.abs(a.d - d) - Math.abs(b.d - d))[0]
  return Math.abs(s.d - d) < s.d * 0.08 ? s.pitch : Number((d * 0.13).toFixed(2))
}

// Materials: g/cm³, and a color to show them in.
export const MATERIALS = {
  '': ['', 0, null],
  steel: [$t('Steel'), 7.85, '#8f959c'], stainless: [$t('Stainless steel'), 8.0, '#b4b8bb'], aluminum: [$t('Aluminum'), 2.70, '#c3c7ca'], brass: [$t('Brass'), 8.5, '#c9a75a'], copper: [$t('Copper'), 8.96, '#c07a52'], titanium: [$t('Titanium'), 4.5, '#9a9a98'], iron: [$t('Cast iron'), 7.2, '#5b5e61'],
  pla: ['PLA', 1.24, '#e6e1d6'], petg: ['PETG', 1.27, '#a9c4c0'], abs: ['ABS', 1.04, '#d8d4c8'], nylon: [$t('Nylon'), 1.14, '#e8e4da'], acrylic: [$t('Acrylic'), 1.18, '#bcd4dc'], rubber: [$t('Rubber'), 1.2, '#3a3a3a'], resin: [$t('Resin'), 1.18, '#9aa3a8'],
  oak: [$t('Oak'), 0.75, '#b98f5e'], pine: [$t('Pine'), 0.5, '#d9b98a'], plywood: [$t('Plywood'), 0.6, '#cda977'], glass: [$t('Glass'), 2.5, '#c9dcd8'], concrete: [$t('Concrete'), 2.4, '#a5a39d']
}

// One tooth's worth of a gear after another: an involute spur gear, as
// curves (curves.js) round the middle. module: its size, as gears are sold;
// press: how the teeth lean on each other, in degrees.
export function gearCurves ({ module, teeth, press = 20 }) {
  const a = press * Math.PI / 180
  const r = module * teeth / 2
  const [base, tip, root] = [r * Math.cos(a), r + module, Math.max(module * 0.5, r - 1.25 * module)]
  const lean = (x) => Math.tan(x) - x
  // (Half a tooth's angle where they meet, and from there back to the base.)
  const half = Math.PI / (2 * teeth) + lean(a)
  const from = Math.max(base, root)
  const flank = Array.from({ length: 7 }, (_, i) => { const q = from + (tip - from) * i / 6; const t = Math.acos(Math.min(1, base / q)); return [q, half - lean(t)] })
  const put = (q, t) => [q * Math.cos(t), q * Math.sin(t)]
  const out = []
  const step = 2 * Math.PI / teeth
  for (let n = 0; n < teeth; n++) {
    const m = n * step
    const up = flank.map(([q, t]) => put(q, m - t))
    const down = [...flank].reverse().map(([q, t]) => put(q, m + t))
    if (root < from - 1e-6) out.push({ k: 'line', a: put(root, m - flank[0][1]), b: up[0] })
    out.push({ k: 'pts', pts: up }, { k: 'arc', c: [0, 0], r: tip, from: m - flank.at(-1)[1], turn: 2 * flank.at(-1)[1] }, { k: 'pts', pts: down })
    if (root < from - 1e-6) out.push({ k: 'line', a: down.at(-1), b: put(root, m + flank[0][1]) })
    out.push({ k: 'arc', c: [0, 0], r: Math.min(root, from), from: m + flank[0][1], turn: step - 2 * flank[0][1] })
  }
  return out
}
