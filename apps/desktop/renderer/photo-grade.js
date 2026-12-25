// The grading half of the photo editor's panel (photo-view.js): looks, how
// the brightness falls, each hue on its own, and the wheels that lay a
// color into the shadows, midtones and highlights.

import { $t, within } from '@commonplace/words'
import * as Y from 'yjs'
import { readGrade, setGrade, setLook, readCube, HUES, TONES, LOOKS } from '@commonplace/photos/grade'
import { readEdits } from '@commonplace/photos/model'
import { createPhotoRenderer } from '@commonplace/photos/render'
import { el, toast, cleanError } from './ui.js'
import { slider } from './studio.js'

const signed = (x) => `${x > 0 ? '+' : ''}${Math.round(x)}`

// How many of a picture's points have each brightness, and each color:
// { l, r, g, b }, 256 counts each. source: a canvas or picture.
export function countTones (source) {
  const k = Math.min(1, 256 / Math.max(source.width, source.height))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(source.width * k))
  c.height = Math.max(1, Math.round(source.height * k))
  const g = c.getContext('2d', { willReadFrequently: true })
  g.drawImage(source, 0, 0, c.width, c.height)
  const d = g.getImageData(0, 0, c.width, c.height).data
  const out = { l: new Array(256).fill(0), r: new Array(256).fill(0), g: new Array(256).fill(0), b: new Array(256).fill(0) }
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) continue
    out.r[d[i]]++; out.g[d[i + 1]]++; out.b[d[i + 2]]++
    out.l[Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2])]++
  }
  return out
}

export function drawTones (canvas, counts) {
  const [W, H] = [canvas.width, canvas.height]
  const g = canvas.getContext('2d')
  g.clearRect(0, 0, W, H)
  // (A few very common tones would flatten the rest.)
  const most = Math.max(1, ...['r', 'g', 'b'].map((k) => [...counts[k]].sort((a, b) => b - a)[4])) * 1.1
  g.globalCompositeOperation = 'source-over'
  for (const [k, color] of [['r', '#c0564a'], ['g', '#4f9a6a'], ['b', '#5079b8']]) {
    g.beginPath()
    g.moveTo(0, H)
    for (let i = 0; i < 256; i++) g.lineTo(i / 255 * W, H - Math.min(1, counts[k][i] / most) * (H - 2))
    g.lineTo(W, H)
    g.globalAlpha = 0.45
    g.fillStyle = color
    g.fill()
  }
  g.globalAlpha = 1
}

// Every look, tried on this photo.
export function looksTab (v, ro) {
  const grid = el('div', { class: 'photo-looks' })
  const small = document.createElement('canvas')
  const k = Math.min(1, 220 / Math.max(v.image.width, v.image.height))
  small.width = Math.max(1, Math.round(v.image.width * k))
  small.height = Math.max(1, Math.round(v.image.height * k))
  small.getContext('2d').drawImage(v.image, 0, 0, small.width, small.height)
  const gl = createPhotoRenderer(document.createElement('canvas'))
  gl.setImage(small)
  for (const look of [null, ...LOOKS]) {
    const trial = new Y.Doc()
    setLook(trial, look)
    const out = gl.draw(readEdits(trial))
    trial.destroy()
    const shown = el('canvas', { width: String(out.width), height: String(out.height), 'aria-hidden': 'true' })
    shown.getContext('2d').drawImage(gl.canvas, 0, 0)
    grid.append(el('button', { type: 'button', disabled: ro || null, onclick: () => setLook(v.ydoc, look) }, shown, look?.name || $t('Original')))
  }
  gl.destroy()
  const g = readGrade(v.ydoc)
  const file = el('input', { type: 'file', accept: '.cube', hidden: true, onchange: async () => {
    const f = file.files[0]
    file.value = ''
    if (!f) return
    try {
      if (f.size > 60 * 1024 * 1024) throw new Error($t('This LUT file is too large.'))
      setGrade(v.ydoc, { lut: readCube(await f.text(), f.name.replace(/\.cube$/i, '')), lutAmount: 100 })
    } catch (err) { toast(cleanError(err)) }
  } })
  return [grid, file,
    g.lut ? slider(g.lut.name, g.lutAmount, 0, 100, 1, (x) => setGrade(v.ydoc, { lutAmount: x }), ro, (x) => `${Math.round(x)}%`) : null,
    ro ? null : el('div', { class: 'photo-buttons' },
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => file.click() }, $t('Import a .cube LUT…')),
      g.lut ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => setGrade(v.ydoc, { lut: null }) }, $t('Remove {name}', { name: g.lut.name })) : null)
  ].filter(Boolean)
}

// Each hue on its own.
export function hueTools (v, ro) {
  const g = readGrade(v.ydoc)
  const hue = v.hue ||= 'red'
  const [, name] = HUES.find((h) => h[0] === hue)
  return [
    el('div', { class: 'photo-hues', role: 'radiogroup', 'aria-label': $t('Color') }, ...HUES.map(([id, label, deg]) => el('button', {
      type: 'button',
      role: 'radio',
      'aria-checked': String(id === hue),
      title: label,
      'aria-label': label,
      class: ['h', 's', 'l'].some((c) => g[`${id}.${c}`]) ? 'used' : null,
      style: `--hue:hsl(${deg} 62% 52%)`,
      onclick: () => { v.hue = id; v.syncPanel(true) }
    }))),
    ...[['h', `${name}: rotate`], ['s', $t('Strength')], ['l', $t('Lightness')]].map(([c, label]) => slider(label, g[`${hue}.${c}`], -100, 100, 1, (x) => setGrade(v.ydoc, { [`${hue}.${c}`]: x }), ro, signed))
  ]
}

// A color laid into the shadows, midtones, highlights, and all of it.
export function wheelTools (v, ro) {
  const g = readGrade(v.ydoc)
  return [
    el('div', { class: 'photo-wheels' }, ...TONES.map(([t, label]) => wheel(v, g, t, label, ro))),
    slider($t('Balance'), g.balance, -100, 100, 1, (x) => setGrade(v.ydoc, { balance: x }), ro, signed)
  ]
}

function wheel (v, g, tone, label, ro) {
  const S = 104
  let [h, s] = [g[`${tone}.h`], g[`${tone}.s`]]
  const puck = el('i', {})
  const place = () => { const a = h * Math.PI / 180; puck.style.left = `${50 + Math.cos(a) * s / 2}%`; puck.style.top = `${50 - Math.sin(a) * s / 2}%` }
  place()
  const set = (nh, ns) => { h = (nh + 360) % 360; s = Math.max(0, Math.min(100, ns)); place(); setGrade(v.ydoc, { [`${tone}.h`]: Math.round(h), [`${tone}.s`]: Math.round(s) }) }
  const face = el('div', {
    class: 'photo-wheel',
    role: 'slider',
    tabindex: ro ? null : '0',
    'aria-label': $t('Color of the {label}', { label: within(label) }),
    'aria-valuemin': '0',
    'aria-valuemax': '100',
    'aria-valuenow': String(Math.round(s)),
    'aria-valuetext': `${Math.round(h)}°, ${Math.round(s)}%`,
    title: $t('{label}: drag toward a color. Double-click to reset.', { label })
  }, puck)
  if (!ro) {
    const from = (e) => { const r = face.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width * 2 - 1; const y = 1 - (e.clientY - r.top) / r.height * 2; set(Math.atan2(y, x) * 180 / Math.PI, Math.hypot(x, y) * 100) }
    face.addEventListener('pointerdown', (e) => { face.setPointerCapture(e.pointerId); v.held = true; from(e) })
    face.addEventListener('pointermove', (e) => { if (v.held && face.hasPointerCapture(e.pointerId)) from(e) })
    face.addEventListener('pointerup', () => { v.held = false })
    face.addEventListener('dblclick', () => set(h, 0))
    face.addEventListener('keydown', (e) => {
      const by = { ArrowLeft: [6, 0], ArrowRight: [-6, 0], ArrowUp: [0, 4], ArrowDown: [0, -4] }[e.key]
      if (by) { e.preventDefault(); set(h + by[0], s + by[1]) }
    })
  }
  const light = el('input', { type: 'range', min: '-100', max: '100', step: '1', value: String(g[`${tone}.l`]), disabled: ro ? '' : null, 'aria-label': $t('Lightness of the {label}', { label: within(label) }), title: $t('Lightness') })
  light.addEventListener('input', () => setGrade(v.ydoc, { [`${tone}.l`]: Number(light.value) }))
  light.addEventListener('dblclick', () => { light.value = '0'; setGrade(v.ydoc, { [`${tone}.l`]: 0 }) })
  return el('div', { style: `--wheel:${S}px` }, face, light, el('span', {}, label))
}
