// What a brush is: a shape, how it's laid along a stroke, and what the hand
// changes about it. A painting keeps each brush it was painted with, named
// after what it says, so a stroke looks the same on every computer and never
// changes when somebody changes their brush. No DOM code.

import { $t } from '@commonplace/words'

export const BRUSHES = 'paint.brushes' // id -> a brush, never changed

// name: [least, most, otherwise]
const NUMBERS = {
  hard: [0, 1, 1], // how sharp the edge of a round tip is
  round: [0.05, 1, 1], angle: [-180, 180, 0],
  gap: [0.02, 3, 0.08], // between two touches, in brush widths
  scatter: [0, 3, 0], count: [1, 8, 1],
  flow: [0.01, 1, 1], // how much one touch lays down
  taper: [0, 1, 0], // how thin the ends are
  pressSize: [0, 1, 0], pressFlow: [0, 1, 0], tilt: [0, 1, 0],
  varySize: [0, 1, 0], varyFlow: [0, 1, 0], varyAngle: [0, 1, 0], varyHue: [0, 1, 0], varyLight: [0, 1, 0],
  depth: [0, 1, 0], grainSize: [0.25, 6, 1],
  smooth: [0, 1, 0.4], // of the hand, as it's drawn
  size: [1, 400, 14] // to start with
}
export const TIPS = { round: $t('Round'), square: $t('Square'), bristle: $t('Bristles'), chalk: $t('Chalk'), splatter: $t('Splatter'), image: $t('Image') }
export const GRAINS = { none: $t('None'), paper: $t('Paper'), canvas: $t('Canvas'), rough: $t('Rough') }
export const LAYS = { normal: $t('Normal'), multiply: $t('Multiply') }
export const MAX_TIP = 256 // pixels on a side

// A brush as it can be painted with, whoever made it.
export function soundBrush (b) {
  const out = { name: String(b?.name || $t('Brush')).slice(0, 60), tip: Object.hasOwn(TIPS, b?.tip) ? b.tip : 'round', grain: Object.hasOwn(GRAINS, b?.grain) ? b.grain : 'none', lay: Object.hasOwn(LAYS, b?.lay) ? b.lay : 'normal', follow: Boolean(b?.follow) }
  for (const [k, [lo, hi, or]] of Object.entries(NUMBERS)) { const n = Number(b?.[k] ?? or); out[k] = Number.isFinite(n) ? Math.round(Math.max(lo, Math.min(hi, n)) * 1000) / 1000 : or }
  out.count = Math.round(out.count)
  if (out.tip === 'image') {
    const { w, h, a } = b.img || {}
    if (Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w <= MAX_TIP && h <= MAX_TIP && typeof a === 'string' && a.length === Math.ceil(w * h / 3) * 4 && /^[A-Za-z0-9+/]*=*$/.test(a)) out.img = { w, h, a }
    else out.tip = 'round'
  }
  return out
}
export const limits = (k) => NUMBERS[k]

// Named after what it says: the same brush has the same name everywhere.
export function brushId (b) {
  let [x, y] = [0x811c9dc5, 0x9e3779b9]
  for (const c of JSON.stringify(b)) { const n = c.charCodeAt(0); x = Math.imul(x ^ n, 0x01000193); y = Math.imul(y ^ n, 0x85ebca6b); y ^= y >>> 13 }
  return `b${(x >>> 0).toString(36)}${(y >>> 0).toString(36)}`
}

// Puts a brush in the painting, if it isn't there, for a stroke to name.
export function useBrush (ydoc, brush) {
  const b = soundBrush(brush)
  const id = brushId(b)
  const map = ydoc.getMap(BRUSHES)
  if (!map.has(id)) map.set(id, b)
  return id
}
const PLAIN = soundBrush({})
export function readBrush (ydoc, id) {
  const b = ydoc.getMap(BRUSHES).get(id)
  return b && typeof b === 'object' ? soundBrush(b) : PLAIN
}

// ---- the ones that come with it ------------------------------------------------------

const own = (set, list) => ({ set, brushes: list.map(([name, b]) => soundBrush({ name, ...b })) })
export const SETS = [
  own($t('Drawing'), [
    [$t('Pencil'), { size: 4, pressSize: 0.25, tilt: 0.8, grain: 'paper', depth: 0.75, flow: 0.9, gap: 0.1, hard: 0.7, smooth: 0.3 }],
    [$t('Soft pencil'), { size: 14, tip: 'chalk', pressSize: 0.3, pressFlow: 0.7, tilt: 1, grain: 'paper', depth: 0.8, flow: 0.55, gap: 0.12, varyAngle: 1 }],
    [$t('Charcoal'), { size: 40, tip: 'chalk', round: 0.5, pressFlow: 0.8, tilt: 1, grain: 'rough', depth: 0.85, flow: 0.6, gap: 0.08, varyAngle: 0.15 }],
    [$t('Pastel'), { size: 46, tip: 'chalk', pressFlow: 0.4, grain: 'canvas', depth: 0.6, flow: 0.8, gap: 0.1, varyAngle: 1, varyLight: 0.12 }]
  ]),
  own($t('Inking'), [
    [$t('Ink'), { size: 14, pressSize: 0.85, smooth: 0.45 }],
    [$t('Fineliner'), { size: 5, smooth: 0.55 }],
    [$t('Calligraphy pen'), { size: 26, round: 0.18, angle: -40, pressSize: 0.2, gap: 0.03, smooth: 0.6 }],
    [$t('Brush pen'), { size: 30, pressSize: 1, taper: 0.7, smooth: 0.6 }],
    [$t('Dry ink'), { size: 26, tip: 'bristle', follow: true, pressSize: 0.6, taper: 0.4, gap: 0.03, grain: 'rough', depth: 0.45, smooth: 0.5 }]
  ]),
  own($t('Painting'), [
    [$t('Marker'), { size: 28, tip: 'square', round: 0.45, angle: -35, lay: 'multiply', gap: 0.04, smooth: 0.4 }],
    [$t('Airbrush'), { size: 90, hard: 0, flow: 0.1, pressFlow: 0.9, gap: 0.08, smooth: 0.3 }],
    [$t('Gouache'), { size: 50, tip: 'bristle', follow: true, pressSize: 0.3, flow: 0.9, gap: 0.03, varyLight: 0.05, grain: 'paper', depth: 0.25 }],
    [$t('Oil'), { size: 64, tip: 'bristle', follow: true, flow: 0.55, pressFlow: 0.4, gap: 0.03, varyLight: 0.22, varyHue: 0.04, grain: 'canvas', depth: 0.3, taper: 0.15 }],
    [$t('Watercolor'), { size: 80, hard: 0.72, flow: 0.07, pressSize: 0.4, pressFlow: 0.3, gap: 0.06, varySize: 0.25, scatter: 0.06, grain: 'paper', depth: 0.5, lay: 'multiply' }]
  ]),
  own($t('Texture'), [
    [$t('Splatter'), { size: 120, tip: 'splatter', gap: 0.7, scatter: 0.6, varySize: 0.7, varyAngle: 1, count: 2 }],
    [$t('Spray'), { size: 90, tip: 'splatter', gap: 0.15, varyAngle: 1, varySize: 0.3, flow: 0.35, pressFlow: 0.6, scatter: 0.2 }],
    [$t('Sponge'), { size: 90, tip: 'chalk', gap: 0.35, scatter: 0.25, varyAngle: 1, varySize: 0.4, flow: 0.5, grain: 'rough', depth: 0.8, varyLight: 0.12 }],
    [$t('Confetti'), { size: 26, tip: 'square', gap: 1.6, scatter: 2.4, count: 2, varyAngle: 1, varySize: 0.6, varyHue: 1, round: 0.6 }]
  ])
]
export const INK = SETS[1].brushes[0]
export const SOFT = SETS[2].brushes[1]
export const byKey = { b: INK, p: SETS[0].brushes[0], m: SETS[2].brushes[0], a: SOFT }

// ---- Photoshop's ---------------------------------------------------------------------

const base64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 8190) s += btoa(String.fromCharCode(...bytes.subarray(i, i + 8190))); return s }

// How much of each pixel a tip covers (0..255), as an image tip, made smaller
// if it has to be and cut to what's there. null if there's nothing.
export function tipFrom (alpha, w, h) {
  let [x0, y0, x1, y1] = [w, h, -1, -1]
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (alpha[y * w + x] > 4) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
  if (x1 < x0) return null
  const [cw, ch] = [x1 - x0 + 1, y1 - y0 + 1]
  const k = Math.min(1, MAX_TIP / Math.max(cw, ch))
  const [tw, th] = [Math.max(1, Math.round(cw * k)), Math.max(1, Math.round(ch * k))]
  const out = new Uint8Array(tw * th)
  // (Each pixel is the middle value of all it was made from.)
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
    const [ax, ay] = [x0 + Math.floor(x / k), y0 + Math.floor(y / k)]
    const [bx, by] = [Math.max(ax + 1, Math.min(x1 + 1, x0 + Math.floor((x + 1) / k))), Math.max(ay + 1, Math.min(y1 + 1, y0 + Math.floor((y + 1) / k)))]
    let [sum, n] = [0, 0]
    for (let j = ay; j < by; j++) for (let i = ax; i < bx; i++) { sum += alpha[j * w + i] || 0; n++ }
    out[y * tw + x] = sum / n
  }
  return { w: tw, h: th, a: base64(out) }
}

// A Photoshop brush file, read by ag-psd, as brushes: { brushes, left } (how
// many are kinds that can't be). What a brush has that isn't here (a second
// tip, a pattern of its own) is left out of it.
export function fromAbr (abr) {
  const tips = new Map()
  for (const s of abr.samples || []) if (s.alpha?.length >= s.bounds.w * s.bounds.h) tips.set(s.id, tipFrom(s.alpha, s.bounds.w, s.bounds.h))
  const by = (d, what) => (d?.control === what ? 1 - (d.minimum || 0) : 0)
  const brushes = []
  let left = 0
  for (const b of abr.brushes || []) {
    const s = b.shape || {}
    const img = s.type === 'sampled' ? tips.get(s.sampledData) : null
    if (s.type === 'sampled' ? !img : s.type !== 'computed') { left++; continue }
    tips.set(`used ${s.sampledData}`, true)
    const d = b.shapeDynamics
    const across = d?.angleDynamics
    brushes.push(soundBrush({
      name: b.name || s.name,
      ...(img ? { tip: 'image', img } : { tip: 'round', hard: s.hardness }),
      size: s.size, angle: -(s.angle || 0), round: s.roundness, gap: s.spacingOn === false ? 0.1 : (s.spacing ?? b.spacing ?? 0.25),
      pressSize: by(d?.sizeDynamics, 'pen pressure'), tilt: by(d?.sizeDynamics, 'pen tilt'), varySize: d?.sizeDynamics?.jitter,
      varyAngle: across?.jitter, follow: across?.control === 'direction',
      scatter: b.scatter?.scatterDynamics?.jitter, count: b.scatter?.count,
      varyHue: b.colorDynamics?.hue, varyLight: b.colorDynamics?.brightness,
      flow: b.toolOptions?.flow ?? 1, pressFlow: Math.max(by(b.transfer?.flowDynamics, 'pen pressure'), by(b.transfer?.opacityDynamics, 'pen pressure')), varyFlow: Math.max(b.transfer?.flowDynamics?.jitter || 0, b.transfer?.opacityDynamics?.jitter || 0),
      grain: b.texture ? 'rough' : 'none', depth: b.texture?.depth,
      smooth: 0.4
    }))
  }
  // (Older files have tips and nothing about them.)
  let n = 0
  for (const s of abr.samples || []) if (tips.get(s.id) && !tips.has(`used ${s.id}`)) brushes.push(soundBrush({ name: $t('Brush {n}', { n: ++n }), tip: 'image', img: tips.get(s.id), size: Math.max(s.bounds.w, s.bounds.h), gap: 0.25 }))
  return { brushes, left }
}
