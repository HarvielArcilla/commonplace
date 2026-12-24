// The layers' panel in the photo editor (and, for a clip, in the video
// editor): what's in the pile, where the picked one shows, and what it does.

import { addLayer, updateLayer, removeLayer, moveLayer, copyLayer, clearStrokes, isPartial, LAYER_RANGES, BLENDS, BLURS, MAX_LAYERS } from '@commonplace/photos/model'
import { FAMILY_NAMES } from '@commonplace/photos/content'
import { el, toast, openMenu } from './ui.js'
import { cp } from './state.js'
import { toKeep } from './canvas-images.js'
import { pickColor, toHex } from './photo-places.js'

const percent = (x) => `${Math.round(x)}%`
const HINTS = {
  line: 'Drag on the picture from where it should be strongest to where it should end.',
  round: 'Drag on the picture from the middle outward.',
  paint: 'Paint where this should show. Hold Alt (or Option) to rub out.',
  erase: 'Paint where this shouldn’t show.',
  loop: 'Draw round what this should show on. With Alt (or Option), what it shouldn’t.',
  place: 'Drag it to move it. The corner makes it larger; the ring turns it.'
}

export function layersTab (v, e, ro, fmt) {
  const { layers } = e
  const again = () => v.syncPanel(true)
  if (!layers.some((l) => l.id === v.layer)) { v.layer = layers.at(-1)?.id || null; v.brush.tool = toolFor(layers.at(-1)) }
  const cur = layers.find((l) => l.id === v.layer)
  const pick = (l) => { v.layer = l.id; v.brush.tool = toolFor(l); again() }
  const add = (fields, tool) => {
    try {
      v.layer = addLayer(v.ydoc, fields)
      v.brush.tool = tool || toolFor(fields)
      again()
    } catch (err) { toast(err.message) }
  }
  const round = () => ({ kind: 'round', x: 0.5, y: 0.5, rx: 0.25, ry: Math.min(0.5, (0.25 * v.image.width) / v.image.height), soft: 0.6 })
  const adding = (ev) => openMenu(ev.currentTarget, [
    { heading: 'Change part of it' },
    { label: 'Where I paint', onSelect: () => add({ exposure: 0.5 }, 'paint') },
    { label: 'Inside a loop', onSelect: () => add({ exposure: 0.5 }, 'loop') },
    { label: 'A gradient', onSelect: () => add({ name: 'Gradient', exposure: 0.5, area: { kind: 'line', x1: 0.5, y1: 0, x2: 0.5, y2: 0.5 } }) },
    { label: 'A circle', onSelect: () => add({ name: 'Circle', exposure: 0.5, area: round() }) },
    { label: 'One color…', hint: 'Then click it in the picture', onSelect: () => { add({ name: 'One color', saturation: 20 }); likePicker(v) } },
    { label: 'Blur the background', onSelect: () => add({ name: 'Blurred background', blur: 45, blurKind: 'lens', area: round(), flipped: true }) },
    { sep: true },
    { heading: 'Put something on it' },
    // (Over a video these are titles and overlays, which have a time.)
    v.moving ? null : { label: 'Text', onSelect: () => add({ kind: 'text', text: 'Text', x: 0.5, y: 0.5, size: 0.09, shadow: 40 }) },
    v.moving ? null : { label: 'A picture…', onSelect: () => addPicture(add) },
    { label: 'A color or a gradient', onSelect: () => add({ kind: 'fill', color: '#1d1c1a', color2: '#d9b38c', blend: 'soft', opacity: 60 }) }
  ], { label: 'Add a layer' })

  return [
    el('div', { class: 'photo-buttons' },
      ro || layers.length >= MAX_LAYERS ? null : el('button', { type: 'button', class: 'btn', onclick: adding }, 'Add a layer'),
      cur ? el('label', { class: 'check photo-reveal' }, el('input', { type: 'checkbox', checked: v.reveal ? '' : null, onchange: (ev) => { v.reveal = ev.target.checked; v.redraw() } }), 'Show where') : null),
    // (The top of the list is the top of the pile.)
    el('ul', { class: 'photo-layers' }, ...[...layers].reverse().map((l, i, list) => el('li', { class: l.id === v.layer ? 'on' : '' },
      el('input', { type: 'checkbox', checked: l.visible ? '' : null, disabled: ro || null, 'aria-label': `Show ${l.name}`, onchange: (ev) => updateLayer(v.ydoc, l.id, { visible: ev.target.checked }) }),
      el('button', { type: 'button', class: 'link-button', onclick: () => pick(l) }, l.kind === 'text' && l.text.trim() ? l.text.trim().split('\n')[0] : l.name),
      ro || l.id !== v.layer
        ? null
        : el('span', { class: 'photo-layer-tools' },
          iconButton('↑', `Move ${l.name} up`, !i, () => moveLayer(v.ydoc, l.id, list[i - 2]?.id || null)),
          iconButton('↓', `Move ${l.name} down`, i === list.length - 1, () => moveLayer(v.ydoc, l.id, list[i + 1].id)),
          iconButton('⧉', `Copy ${l.name}`, layers.length >= MAX_LAYERS, () => { v.layer = copyLayer(v.ydoc, l.id); again() }),
          iconButton('×', `Remove ${l.name}`, false, () => removeLayer(v.ydoc, l.id)))))),
    ...(cur ? layerPanel(v, cur, ro, fmt, again) : [el('p', { class: 'fineprint-plain' }, 'Layers go over the picture: change just the sky, blur behind someone, add words. The picture under them stays as it is.')])
  ]
}

const toolFor = (l) => (l?.kind === 'text' || l?.kind === 'picture' ? 'place' : l?.area ? 'area' : null)
const iconButton = (sign, label, off, onclick) => el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': label, title: label, disabled: off || null, onclick }, sign)

async function addPicture (add) {
  try {
    const picked = await cp.pickImage()
    const kept = picked && await toKeep(picked.src)
    if (kept) add({ kind: 'picture', src: kept.src, ratio: kept.w / kept.h, w: 0.4, x: 0.5, y: 0.5 })
  } catch (err) { toast(err.message) }
}

const likePicker = (v) => pickColor(v, 'Click the color this should show on.', (rgb) => updateLayer(v.ydoc, v.layer, { like: toHex(rgb) }))

function layerPanel (v, l, ro, fmt, again) {
  const set = (patch) => updateLayer(v.ydoc, l.id, patch)
  const slide = (key, label, lo, hi, home = 0, show = percent) => v.slider(label, l[key], lo, hi, 1, (x) => set({ [key]: x }), ro, show, home)
  const chooser = (label, list, key) => choice(label, list, l[key], (x) => set({ [key]: x }), ro)
  const swatch = (label, key) => el('label', { class: 'photo-slider photo-choice' }, el('span', {}, label), el('input', { type: 'color', value: l[key] || '#000000', disabled: ro || null, oninput: (ev) => set({ [key]: ev.target.value }) }))
  const tool = (id, label) => el('button', { type: 'button', class: 'btn btn-quiet', 'aria-pressed': String(v.brush.tool === id), onclick: () => { v.brush.tool = v.brush.tool === id ? toolFor(l) : id; again() } }, label)
  const { tool: now } = v.brush
  const brushes = now === 'paint' || now === 'erase'
  const hint = HINTS[now === 'area' ? l.area?.kind : now]

  const own = l.kind === 'text'
    ? [textBox(l, ro, set),
        chooser('Letters', Object.entries(FAMILY_NAMES), 'font'),
        choice('Weight', [[300, 'Light'], [400, 'Regular'], [600, 'Semibold'], [700, 'Bold'], [900, 'Black']], l.weight, (x) => set({ weight: Number(x) }), ro),
        chooser('Lines', [['left', 'To the left'], ['center', 'In the middle'], ['right', 'To the right']], 'align'),
        swatch('Color', 'color'),
        v.slider('Size', l.size * 100, 1, 60, 0.5, (x) => set({ size: x / 100 }), ro, (x) => Math.round(x), 8),
        slide('outline', 'Outline', 0, 100), slide('shadow', 'Shadow', 0, 100)]
    : l.kind === 'picture'
      ? [v.slider('Size', l.w * 100, 2, 200, 1, (x) => set({ w: x / 100 }), ro, percent, 40), slide('shadow', 'Shadow', 0, 100)]
      : l.kind === 'fill'
        ? [swatch('Color', 'color'),
            el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: l.color2 ? '' : null, disabled: ro || null, onchange: (ev) => { set({ color2: ev.target.checked ? '#d9b38c' : '' }); again() } }), 'Into another color'),
            ...(l.color2 ? [swatch('To', 'color2'), chooser('Goes', [['line', 'Across'], ['round', 'Outward']], 'style'), l.style === 'line' ? slide('turn', 'Direction', -180, 180, 0, (x) => `${Math.round(x)}°`) : null] : [])]
        : [...Object.entries(LAYER_RANGES).filter(([k]) => k !== 'blurTurn').map(([k, [lo, hi, step, label]]) => v.slider(label, l[k], lo, hi, step, (x) => { const was = l.blur; set({ [k]: x }); if (k === 'blur' && Boolean(was) !== Boolean(x)) l.blur = x }, ro, k === 'hue' ? (x) => `${Math.round(x)}°` : fmt(k))),
            chooser('Blur is', BLURS, 'blurKind'),
            l.blurKind === 'motion' ? slide('blurTurn', 'Direction', -180, 180, 0, (x) => `${Math.round(x)}°`) : null]

  return [
    el('div', { class: 'photo-layer' },
      ...own.filter(Boolean),
      l.kind === 'text' || l.kind === 'picture' ? slide('turn', 'Turned', -180, 180, 0, (x) => `${Math.round(x)}°`) : null,
      slide('opacity', 'Strength', 0, 100, 100),
      chooser('Blend', BLENDS, 'blend')),
    el('p', { class: 'margin-heading photo-part' }, 'Where it shows'),
    ro
      ? null
      : el('div', { class: 'photo-buttons' },
        l.area ? tool('area', l.area.kind === 'line' ? 'Gradient' : 'Circle') : null,
        toolFor(l) === 'place' ? tool('place', 'Move') : null,
        tool('paint', 'Paint'), tool('erase', 'Erase'), tool('loop', 'Loop'),
        el('button', { type: 'button', class: 'btn btn-quiet', 'aria-pressed': String(Boolean(v.picking) || Boolean(l.like)), onclick: () => (l.like ? (set({ like: '' }), again()) : likePicker(v)) }, 'One color')),
    v.picking ? el('p', { class: 'fineprint-plain' }, v.picking.say) : hint ? el('p', { class: 'fineprint-plain' }, hint) : null,
    brushes
      ? v.slider('Brush size', Math.round(v.brush.size * 100), 1, 30, 1, (x) => { v.brush.size = x / 100 }, false, percent, 6)
      : null,
    brushes || now === 'loop' ? v.slider('Softness', Math.round(v.brush.soft * 100), 0, 100, 1, (x) => { v.brush.soft = x / 100 }, false, percent, 60) : null,
    brushes && !v.moving ? el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: v.brush.keep ? '' : null, onchange: (ev) => { v.brush.keep = ev.target.checked } }), 'Keep to the color I start on') : null,
    now === 'area' && l.area?.kind === 'round' ? v.slider('Softness', Math.round(l.area.soft * 100), 0, 100, 1, (x) => set({ area: { soft: x / 100 } }), ro, percent, 60) : null,
    l.like ? el('div', { class: 'photo-like' }, swatch('The color', 'like'), slide('likeReach', 'How near', 0, 100, 25), slide('likeSoft', 'Softly', 0, 100, 30)) : null,
    slide('darkest', 'Not darker', 0, 100), slide('lightest', 'Not lighter', 0, 100, 100),
    isPartial(l) ? el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: l.flipped ? '' : null, disabled: ro || null, onchange: (ev) => set({ flipped: ev.target.checked }) }), 'Everywhere else instead') : null,
    l.strokes.length && !ro ? el('div', { class: 'photo-buttons' }, el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => clearStrokes(v.ydoc, l.id) }, 'Clear the paint')) : null
  ].filter(Boolean)
}

function textBox (l, ro, set) {
  const t = el('textarea', { rows: '3', disabled: ro || null, 'aria-label': 'What it says', oninput: () => set({ text: t.value }) })
  t.value = l.text
  return t
}

export function choice (label, options, now, onPick, ro) {
  return el('label', { class: 'photo-slider photo-choice' }, el('span', {}, label), el('select', { class: 'tool-select', disabled: ro || null, onchange: (e) => onPick(e.target.value) }, ...options.map(([value, text]) => el('option', { value: String(value), selected: String(value) === String(now) ? '' : null }, text))))
}
