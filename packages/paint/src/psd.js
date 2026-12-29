// Photoshop files (.psd, .psb) as paintings: each layer as a layer, its
// picture as the first mark on it. ag-psd reads and writes the file; this
// turns its layers into ours and back. What a painting has no word for
// (text as text, styles, adjustment layers) comes as it looks, or is counted
// in `left`. No DOM code.

import { $t } from '@commonplace/words'
import { BLENDS } from './model.js'

const KNOWN = new Set(BLENDS.map(([b]) => b))
const ours = (b) => { const name = String(b || 'normal').replace(/ /g, '-'); return KNOWN.has(name) ? name : name === 'pass-through' ? 'normal' : null }
export const theirs = (b) => b.replace(/-/g, ' ')

// The layers with something on them, the lowest first: [{ name, visible,
// opacity, blend, x, y, width, height, data }], groups opened up.
export function layersOf (psd) {
  const out = []
  let left = 0
  const walk = (list, above) => {
    for (const l of list || []) {
      const visible = above.visible && !l.hidden
      const opacity = above.opacity * (l.opacity ?? 1)
      if (l.children) { if (ours(l.blendMode) === null) left++; walk(l.children, { visible, opacity }); continue }
      const image = l.imageData
      if (l.adjustment) { left++; continue }
      if (l.effects && !l.effects.disabled) left++
      if (!image?.width || !image.height) continue
      const blend = ours(l.blendMode)
      if (blend === null) left++
      out.push({ name: String(l.name || $t('Layer')).slice(0, 80), visible, opacity: Math.max(0, Math.min(1, opacity)), blend: blend || 'normal', x: l.left || 0, y: l.top || 0, width: image.width, height: image.height, data: masked(image, l), clips: Boolean(l.clipping) })
    }
  }
  walk(psd.children, { visible: true, opacity: 1 })
  return { layers: out, left }
}

// A layer's mask, taken out of its picture.
function masked (image, l) {
  const m = l.mask
  if (!m?.imageData || m.disabled) return image.data
  const data = Uint8ClampedArray.from(image.data)
  const other = m.defaultColor ?? 0
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const [mx, my] = [x + (l.left || 0) - (m.left || 0), y + (l.top || 0) - (m.top || 0)]
      const v = mx >= 0 && my >= 0 && mx < m.imageData.width && my < m.imageData.height ? m.imageData.data[(my * m.imageData.width + mx) * 4] : other
      data[(y * image.width + x) * 4 + 3] = (data[(y * image.width + x) * 4 + 3] * v) / 255
    }
  }
  return data
}
