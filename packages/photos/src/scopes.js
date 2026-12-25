// How a picture's light and color are spread, drawn the way a colorist reads
// them. Each takes RGBA bytes (a small copy of the picture is plenty) and
// gives counts; drawScope puts them on a canvas. No DOM code but the canvas.

import { $t } from '@commonplace/words'

export const SCOPES = [['tones', $t('Tones')], ['wave', $t('Waveform')], ['parade', $t('Red, green, blue')], ['vector', $t('Color wheel')]]

const LEVELS = 128
const lum = (d, i) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]

// Brightness (or one color), column by column across the picture: how many
// points of each column are at each level. Float32Array(columns * LEVELS).
export function waveform (d, w, h, columns, channel = -1) {
  const out = new Float32Array(columns * LEVELS)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      if (d[i + 3] < 8) continue
      const v = channel < 0 ? lum(d, i) : d[i + channel]
      out[Math.floor((x / w) * columns) * LEVELS + Math.min(LEVELS - 1, Math.floor((v / 256) * LEVELS))]++
    }
  }
  return out
}

// Where each color is on the wheel, side by side points: gray in the middle,
// stronger further out. The angle is the hue, red at the right.
export function vectorscope (d, side) {
  const out = new Float32Array(side * side)
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) continue
    const [x, y] = wheelPlace(d[i], d[i + 1], d[i + 2])
    const px = Math.floor((x + 1) / 2 * (side - 1) + 0.5)
    const py = Math.floor((1 - y) / 2 * (side - 1) + 0.5)
    out[py * side + px]++
  }
  return out
}
// A color (0..255 each) as a place on the wheel, -1..1, y up.
export function wheelPlace (r, g, b) {
  const x = (2 * r - g - b) / 510
  const y = (Math.sqrt(3) * (g - b)) / 510
  return [x, y]
}

const INKS = [[205, 88, 76], [84, 160, 110], [88, 128, 196]]

function plot (c, counts, columns, x0, width, H, [r, g, b]) {
  const img = c.createImageData(width, H)
  const most = Math.max(1, counts.reduce((a, n) => Math.max(a, n), 0))
  for (let px = 0; px < width; px++) {
    const col = Math.floor((px / width) * columns)
    for (let py = 0; py < H; py++) {
      const n = counts[col * LEVELS + Math.min(LEVELS - 1, Math.floor((1 - (py + 0.5) / H) * LEVELS))]
      if (!n) continue
      const i = (py * width + px) * 4
      img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b
      img.data[i + 3] = 255 * Math.min(1, 0.18 + (n / most) ** 0.45)
    }
  }
  c.putImageData(img, x0, 0)
}

// kind: one of SCOPES but 'tones' (photo-grade.js draws that).
export function drawScope (canvas, kind, { data, width, height }) {
  const c = canvas.getContext('2d')
  const [W, H] = [canvas.width, canvas.height]
  c.clearRect(0, 0, W, H)
  const ink = getComputedStyle(canvas).color.match(/\d+/g)?.slice(0, 3).map(Number) || [40, 38, 34]
  const rule = `rgba(${ink.join(',')},.16)`
  if (kind === 'vector') {
    const side = Math.min(W, H)
    const counts = vectorscope(data, side)
    const most = Math.max(1, counts.reduce((a, n) => Math.max(a, n), 0))
    const img = c.createImageData(side, side)
    for (let i = 0; i < counts.length; i++) {
      if (!counts[i]) continue
      const [x, y] = [(i % side) / (side - 1) * 2 - 1, 1 - Math.floor(i / side) / (side - 1) * 2]
      const h = Math.atan2(y, x)
      const s = Math.min(1, Math.hypot(x, y) * 1.4 + 0.25)
      for (let k = 0; k < 3; k++) img.data[i * 4 + k] = 255 * (0.62 + 0.38 * s * Math.cos(h - (k * 2 * Math.PI) / 3))
      img.data[i * 4 + 3] = 255 * Math.min(1, 0.25 + (counts[i] / most) ** 0.4)
    }
    const x0 = Math.floor((W - side) / 2)
    c.putImageData(img, x0, 0)
    c.strokeStyle = rule
    c.beginPath()
    c.arc(x0 + side / 2, side / 2, side / 2 - 1, 0, Math.PI * 2)
    c.moveTo(x0 + side / 2, 0); c.lineTo(x0 + side / 2, side)
    c.moveTo(x0, side / 2); c.lineTo(x0 + side, side / 2)
    // (Where skin sits, whoever's it is: only how strong it is differs.)
    const a = 0.36
    c.moveTo(x0 + side / 2, side / 2); c.lineTo(x0 + side / 2 + Math.cos(a) * side / 2, side / 2 - Math.sin(a) * side / 2)
    c.stroke()
    return
  }
  if (kind === 'parade') INKS.forEach((color, i) => { const w = Math.floor(W / 3); plot(c, waveform(data, width, height, w, i), w, i * w, w - 4, H, color) })
  else plot(c, waveform(data, width, height, W), W, 0, W, H, ink)
  c.strokeStyle = rule
  c.beginPath()
  for (let i = 1; i < 4; i++) { c.moveTo(0, H * i / 4 + 0.5); c.lineTo(W, H * i / 4 + 0.5) }
  c.stroke()
}
