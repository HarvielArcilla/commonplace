// Cropping, turning and straightening: the panel for it, and the box on the
// picture. A video's clips are cropped with the same (video-view.js), and
// the shapes on offer are the ones a whole video can have.

import { $t } from '@commonplace/words'
import { readCrop, setCrop, insideBox, outputSize } from '@commonplace/photos/model'
import { RATIOS, WHOLE, ratioOf, boxShape, boxOf, dragBox } from '@commonplace/photos/crop'
import { el } from './ui.js'
import { slider, note, press } from './studio.js'

// Tiles for each shape. now: the one that's on, as text ('' for any,
// 'own' for the picture's own); custom: a shape typed in.
export function ratioTiles ({ now, first, ro, onPick }) {
  const tile = (value, name, title, ratio) => {
    const [w, h] = ratio >= 1 ? [20, 20 / ratio] : [20 * ratio, 20]
    return el('button', { type: 'button', role: 'radio', 'aria-checked': String(value === now), title, disabled: ro || null, onclick: () => onPick(value) },
      el('span', { class: 'ratio-shape' }, ratio ? el('i', { style: `width:${Math.max(3, w)}px;height:${Math.max(3, h)}px` }) : el('i', { class: 'any' })), name)
  }
  const typed = now && !first.some(([v]) => v === now) && !RATIOS.some(([v]) => v === now)
  const own = el('input', { type: 'text', class: 'num', placeholder: '1080 × 1350', value: typed ? now.replace(':', ' : ') : '', disabled: ro || null, 'aria-label': $t('Custom ratio: width by height') })
  own.addEventListener('change', () => { if (ratioOf(own.value)) onPick(own.value.trim().replace(/\s*[x×/:]\s*/i, ':').replace(/^([^:]+)$/, '$1:1')); else own.value = '' })
  own.addEventListener('keydown', (e) => { if (e.key === 'Enter') own.blur(); e.stopPropagation() })
  return [
    el('div', { class: 'ratio-tiles', role: 'radiogroup', 'aria-label': $t('Shape') }, ...first.map(([value, name, title, ratio]) => tile(value, name, title, ratio)), ...RATIOS.map(([text, title]) => tile(text, text, title, ratioOf(text)))),
    el('label', { class: 'photo-slider photo-choice' }, el('span', {}, $t('Custom')), own)
  ]
}

export function cropTab (v, e, ro) {
  const size = v.full || v.image || { width: 1, height: 1 }
  const { crop } = e
  const set = (patch) => setCrop(v.ydoc, patch)
  const reshape = (text) => {
    v.ratio = text
    const ratio = text === 'own' ? size.width / size.height : ratioOf(text)
    if (ratio) set({ box: boxOf(boxShape(ratio, size.width, size.height, text === 'own' ? 0 : crop.rotate), crop.box) })
    v.syncPanel(true)
  }
  const turn = (by) => {
    // (A shape that's held turns with the picture.)
    const [a, b] = String(v.ratio || '').split(':')
    if (b) v.ratio = `${b}:${a}`
    set({ rotate: crop.rotate + by })
    v.syncPanel(true)
  }
  const out = outputSize(size.width, size.height, crop)
  return [
    ...ratioTiles({ now: v.ratio || '', first: [['', $t('Free'), $t('Drag the box to any shape'), 0], ['own', $t('Original'), $t('The original aspect ratio'), size.width / size.height]], ro, onPick: reshape }),
    note($t('Output: {width} × {height}. Drag the corners and sides to resize, or drag inside to move.', { width: Math.round(out.width), height: Math.round(out.height) })),
    slider($t('Straighten'), crop.straighten, -45, 45, 0.1, (x) => set({ straighten: x }), ro, (x) => `${Number(x).toFixed(1)}°`),
    ...[['leanY', $t('Vertical perspective')], ['leanX', $t('Horizontal perspective')], ['bow', $t('Lens distortion')]].map(([k, label]) => slider(label, crop[k], -100, 100, 1, (x) => set({ [k]: x }), ro, (x) => Math.round(x))),
    ro
      ? null
      : el('div', { class: 'photo-buttons' },
        press($t('Rotate left'), () => turn(-90)), press($t('Rotate right'), () => turn(90)),
        press($t('Flip'), () => set({ flip: !crop.flip }), { 'aria-pressed': String(crop.flip) }),
        press($t('Reset crop'), () => { v.ratio = ''; set({ box: { ...WHOLE } }); v.syncPanel(true) }),
        crop.straighten || crop.leanX || crop.leanY || crop.bow ? press($t('Crop out empty corners'), () => { v.ratio = ''; set({ box: insideBox(crop, size.width, size.height) }) }) : null)
  ].filter(Boolean)
}

export const isCropped = ({ crop: c }) => Boolean(c.rotate || c.flip || c.straighten || c.leanX || c.leanY || c.bow) || c.box.w < 1 || c.box.h < 1
export const uncrop = (ydoc) => setCrop(ydoc, { box: { ...WHOLE }, rotate: 0, flip: false, straighten: 0, leanX: 0, leanY: 0, bow: 0 })

// The box on the picture. It stays the same one while it's dragged (a new
// one would let go of the pointer).
export function drawCrop (v, { box: b }) {
  let box = v.overlay.firstElementChild
  if (!box?.classList.contains('photo-crop')) {
    box = el('div', { class: 'photo-crop' }, ...['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((h) => el('span', { class: `photo-crop-handle h-${h}`, 'data-h': h })))
    v.overlay.replaceChildren(box)
    wire(box)
  }
  box.of = v // (a video's box goes on to the next clip)
  Object.assign(box.style, { left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` })
}

function wire (box) {
  box.addEventListener('pointerdown', (ev) => {
    const v = box.of
    if (ev.button !== 0 || !v.writable()) return
    ev.preventDefault()
    ev.stopPropagation()
    const how = ev.target.dataset.h || 'move'
    const crop = readCrop(v.ydoc)
    const size = v.full || v.image
    const held = v.ratio === 'own' ? size.width / size.height : ratioOf(v.ratio)
    // (With Shift, the shape it has now.)
    const k = held ? boxShape(held, size.width, size.height, v.ratio === 'own' ? 0 : crop.rotate) : null
    const r = v.overlay.getBoundingClientRect()
    box.setPointerCapture(ev.pointerId)
    v.held = true
    const move = (e) => setCrop(v.ydoc, { box: dragBox(crop.box, how, (e.clientX - ev.clientX) / r.width, (e.clientY - ev.clientY) / r.height, k || (e.shiftKey ? crop.box.w / crop.box.h : null)) })
    const up = () => { v.held = false; box.removeEventListener('pointermove', move); box.removeEventListener('lostpointercapture', up); v.syncPanel(true) }
    box.addEventListener('pointermove', move)
    box.addEventListener('lostpointercapture', up)
  })
}
