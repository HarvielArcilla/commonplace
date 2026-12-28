// The layers' panel in the photo editor (and, for a clip, in the video
// editor): what's in the pile, where the picked one shows, and what it does.

import { $t } from '@commonplace/words'
import { addLayer, updateLayer, removeLayer, moveLayer, copyLayer, clearStrokes, isPartial, LAYER_RANGES, BLENDS, BLURS, MAX_LAYERS } from '@commonplace/photos/model'
import { faceChoice } from './face-picker.js'
import { el, toast, openMenu } from './ui.js'
import { slider, choice, section } from './studio.js'
import { cp } from './state.js'
import { toKeep } from './canvas-images.js'
import { pickColor, toHex } from './photo-places.js'
import { lookFor, subjectOf } from './subject.js'

const percent = (x) => `${Math.round(x)}%`
const HINTS = {
  line: $t('Drag on the photo from where the effect should be strongest to where it should end.'),
  round: $t('Drag on the photo from the center outward.'),
  paint: $t('Paint where this should apply. Hold Alt (or Option) to erase.'),
  erase: $t('Paint where this shouldn’t apply.'),
  loop: $t('Draw around the area this should apply to. Hold Alt (or Option) to exclude an area.'),
  place: $t('Drag to move. Use the corner to resize and the ring to rotate.')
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
  // A layer that shows only on what the photo is of (or only around it).
  const onSubject = async (fields, otherwise) => { const shape = await subjectIn(v, otherwise && (() => { add({ ...fields, ...otherwise }) })); if (shape) add({ ...fields, shape }) }
  const adding = (ev) => openMenu(ev.currentTarget, [
    ...(v.moving
      ? []
      : [{ heading: $t('Subject and background') },
          { label: $t('Remove the background'), onSelect: () => onSubject({ kind: 'cut' }) },
          { label: $t('Replace the background with a color'), onSelect: () => onSubject({ kind: 'fill', name: $t('Background'), color: '#ffffff', flipped: true }) },
          { label: $t('Blur the background'), onSelect: () => onSubject({ name: $t('Blurred background'), blur: 45, blurKind: 'lens', flipped: true }, { area: round() }) },
          { label: $t('Adjust the subject'), onSelect: () => onSubject({ name: $t('Subject'), exposure: 0.3 }) },
          { label: $t('Adjust the background'), onSelect: () => onSubject({ name: $t('Background'), exposure: -0.5, flipped: true }) }]),
    { heading: $t('Adjust an area') },
    { label: $t('Brush'), onSelect: () => add({ exposure: 0.5 }, 'paint') },
    { label: $t('Lasso'), onSelect: () => add({ exposure: 0.5 }, 'loop') },
    { label: $t('Linear gradient'), onSelect: () => add({ name: $t('Gradient'), exposure: 0.5, area: { kind: 'line', x1: 0.5, y1: 0, x2: 0.5, y2: 0.5 } }) },
    { label: $t('Radial gradient'), onSelect: () => add({ name: $t('Circle'), exposure: 0.5, area: round() }) },
    { label: $t('Color range…'), hint: $t('Then click the color in the photo'), onSelect: () => { add({ name: $t('Color range'), saturation: 20 }); likePicker(v) } },
    v.moving ? { label: $t('Blur the background'), onSelect: () => add({ name: $t('Blurred background'), blur: 45, blurKind: 'lens', area: round(), flipped: true }) } : null,
    { sep: true },
    { heading: $t('Add a layer') },
    // (Over a video these are titles and overlays, which have a time.)
    v.moving ? null : { label: $t('Text'), onSelect: () => add({ kind: 'text', text: $t('Text'), x: 0.5, y: 0.5, size: 0.09, shadow: 40 }) },
    v.moving ? null : { label: $t('An image…'), onSelect: () => addPicture(add) },
    { label: $t('A color or gradient'), onSelect: () => add({ kind: 'fill', color: '#1d1c1a', color2: '#d9b38c', blend: 'soft', opacity: 60 }) }
  ], { label: $t('Add a layer') })

  return [
    el('div', { class: 'photo-buttons' },
      ro || layers.length >= MAX_LAYERS ? null : el('button', { type: 'button', class: 'btn', onclick: adding }, $t('Add a layer')),
      cur ? el('label', { class: 'check photo-reveal' }, el('input', { type: 'checkbox', checked: v.reveal ? '' : null, onchange: (ev) => { v.reveal = ev.target.checked; v.redraw() } }), $t('Mask')) : null),
    // (The top of the list is the top of the pile.)
    el('ul', { class: 'photo-layers' }, ...[...layers].reverse().map((l, i, list) => el('li', { class: l.id === v.layer ? 'on' : '' },
      el('input', { type: 'checkbox', checked: l.visible ? '' : null, disabled: ro || null, 'aria-label': $t('Show {name}', { name: l.name }), onchange: (ev) => updateLayer(v.ydoc, l.id, { visible: ev.target.checked }) }),
      el('button', { type: 'button', class: 'link-button', onclick: () => pick(l) }, l.kind === 'text' && l.text.trim() ? l.text.trim().split('\n')[0] : l.name),
      ro || l.id !== v.layer
        ? null
        : el('span', { class: 'photo-layer-tools' },
          iconButton('↑', $t('Move {name} up', { name: l.name }), !i, () => moveLayer(v.ydoc, l.id, list[i - 2]?.id || null)),
          iconButton('↓', $t('Move {name} down', { name: l.name }), i === list.length - 1, () => moveLayer(v.ydoc, l.id, list[i + 1].id)),
          iconButton('⧉', $t('Duplicate {name}', { name: l.name }), layers.length >= MAX_LAYERS, () => { v.layer = copyLayer(v.ydoc, l.id); again() }),
          iconButton('×', $t('Remove {name}', { name: l.name }), false, () => removeLayer(v.ydoc, l.id)))))),
    ...(cur ? layerPanel(v, cur, ro, fmt, again) : [el('p', { class: 'fineprint-plain' }, $t('Layers apply on top of the photo: adjust only the sky, blur the background, or add text. The original photo isn’t changed.'))])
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

const likePicker = (v) => pickColor(v, $t('Click the color this should apply to.'), (rgb) => updateLayer(v.ydoc, v.layer, { like: toHex(rgb) }))

function layerPanel (v, l, ro, fmt, again) {
  const set = (patch) => updateLayer(v.ydoc, l.id, patch)
  const slide = (key, label, lo, hi, home = 0, show = percent) => slider(label, l[key], lo, hi, 1, (x) => set({ [key]: x }), ro, show, home)
  const chooser = (label, list, key) => choice(label, list, l[key], (x) => set({ [key]: x }), ro)
  const swatch = (label, key) => el('label', { class: 'photo-slider photo-choice' }, el('span', {}, label), el('input', { type: 'color', value: l[key] || '#000000', disabled: ro || null, oninput: (ev) => set({ [key]: ev.target.value }) }))
  const tool = (id, label) => el('button', { type: 'button', class: 'btn btn-quiet', 'aria-pressed': String(v.brush.tool === id), onclick: () => { v.brush.tool = v.brush.tool === id ? toolFor(l) : id; again() } }, label)
  const { tool: now } = v.brush
  const brushes = now === 'paint' || now === 'erase'
  const hint = HINTS[now === 'area' ? l.area?.kind : now]

  const own = l.kind === 'text'
    ? [textBox(l, ro, set),
        faceChoice(l.font, (x) => set({ font: x }), ro),
        choice($t('Weight'), [[300, $t('weight|Light')], [400, $t('Regular')], [600, $t('Semibold')], [700, $t('Bold')], [900, $t('weight|Black')]], l.weight, (x) => set({ weight: Number(x) }), ro),
        chooser($t('Align'), [['left', $t('Left')], ['center', $t('Center')], ['right', $t('Right')]], 'align'),
        swatch($t('Color'), 'color'),
        slider($t('Size'), l.size * 100, 1, 60, 0.5, (x) => set({ size: x / 100 }), ro, (x) => Math.round(x), 8),
        slide('outline', $t('letters|Outline'), 0, 100), slide('shadow', $t('Shadow'), 0, 100)]
    : l.kind === 'picture'
      ? [slider($t('Size'), l.w * 100, 2, 200, 1, (x) => set({ w: x / 100 }), ro, percent, 40), slide('shadow', $t('Shadow'), 0, 100)]
      : l.kind === 'cut' ? null : l.kind === 'fill'
        ? [swatch($t('Color'), 'color'),
            el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: l.color2 ? '' : null, disabled: ro || null, onchange: (ev) => { set({ color2: ev.target.checked ? '#d9b38c' : '' }); again() } }), $t('Gradient to a second color')),
            ...(l.color2 ? [swatch($t('Second color'), 'color2'), chooser($t('Direction'), [['line', $t('Linear')], ['round', $t('Radial')]], 'style'), l.style === 'line' ? slide('turn', $t('Angle'), -180, 180, 0, (x) => `${Math.round(x)}°`) : null] : [])]
        : [...Object.entries(LAYER_RANGES).filter(([k]) => k !== 'blurTurn').map(([k, [lo, hi, step, label]]) => slider(label, l[k], lo, hi, step, (x) => { const was = l.blur; set({ [k]: x }); if (k === 'blur' && Boolean(was) !== Boolean(x)) l.blur = x }, ro, k === 'hue' ? (x) => `${Math.round(x)}°` : fmt(k))),
            chooser($t('Blur type'), BLURS, 'blurKind'),
            l.blurKind === 'motion' ? slide('blurTurn', $t('Angle'), -180, 180, 0, (x) => `${Math.round(x)}°`) : null]

  return [
    own && section('layer', { text: $t('Text'), picture: $t('Image'), fill: $t('Color') }[l.kind] || $t('Light, color and blur'), () => own),
    section('blend', l.kind === 'cut' ? $t('Strength') : $t('Blend mode'), () => [
      l.kind === 'text' || l.kind === 'picture' ? slide('turn', $t('Rotation'), -180, 180, 0, (x) => `${Math.round(x)}°`) : null,
      slide('opacity', $t('Strength'), 0, 100, 100),
      l.kind === 'cut' ? null : chooser($t('Blend mode'), BLENDS, 'blend')], { changed: l.opacity !== 100 || l.blend !== 'normal' }),
    section('where', $t('Mask'), () => [
      ro
        ? null
        : el('div', { class: 'photo-buttons' },
          l.area ? tool('area', l.area.kind === 'line' ? $t('Gradient') : $t('Circle')) : null,
          toolFor(l) === 'place' ? tool('place', $t('Move')) : null,
          tool('paint', $t('Paint')), tool('erase', $t('Erase')), tool('loop', $t('Lasso')),
          el('button', { type: 'button', class: 'btn btn-quiet', 'aria-pressed': String(Boolean(v.picking) || Boolean(l.like)), onclick: () => (l.like ? (set({ like: '' }), again()) : likePicker(v)) }, $t('Color range')),
          v.moving ? null : el('button', { type: 'button', class: 'btn btn-quiet', 'aria-pressed': String(Boolean(l.shape)), onclick: async () => { const shape = l.shape ? '' : await subjectIn(v); if (shape != null) { set({ shape }); again() } } }, $t('Subject'))),
      v.picking ? el('p', { class: 'fineprint-plain' }, v.picking.say) : hint ? el('p', { class: 'fineprint-plain' }, hint) : null,
      brushes
        ? slider($t('Brush size'), Math.round(v.brush.size * 100), 1, 30, 1, (x) => { v.brush.size = x / 100 }, false, percent, 6)
        : null,
      brushes || now === 'loop' ? slider($t('Feather'), Math.round(v.brush.soft * 100), 0, 100, 1, (x) => { v.brush.soft = x / 100 }, false, percent, 60) : null,
      brushes && !v.moving ? el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: v.brush.keep ? '' : null, onchange: (ev) => { v.brush.keep = ev.target.checked } }), $t('Limit to the starting color')) : null,
      now === 'area' && l.area?.kind === 'round' ? slider($t('Feather'), Math.round(l.area.soft * 100), 0, 100, 1, (x) => set({ area: { soft: x / 100 } }), ro, percent, 60) : null,
      l.area?.kind === 'round' && v.things?.().length ? choice($t('Follow'), [['', $t('None')], ...v.things().map((p) => [p.id, p.name])], v.things().some((p) => p.id === l.follows) ? l.follows : '', (x) => set({ area: v.areaNow(l), follows: x, followFrom: v.moment() }), ro) : null,
      l.like ? el('div', { class: 'photo-like' }, swatch($t('Color'), 'like'), slide('likeReach', $t('Tolerance'), 0, 100, 25), slide('likeSoft', $t('Smoothness'), 0, 100, 30)) : null,
      slide('darkest', $t('Lighter areas only'), 0, 100), slide('lightest', $t('Darker areas only'), 0, 100, 100),
      isPartial(l) ? el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: l.flipped ? '' : null, disabled: ro || null, onchange: (ev) => set({ flipped: ev.target.checked }) }), $t('Invert')) : null,
      l.strokes.length && !ro ? el('div', { class: 'photo-buttons' }, el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => clearStrokes(v.ydoc, l.id) }, $t('Clear mask'))) : null
    ], { changed: isPartial(l) })
  ].filter(Boolean)
}

// What the photo is of, as a mask.
const subjectIn = (v, none) => lookFor(() => subjectOf(v.healedPicture()), none)

function textBox (l, ro, set) {
  const t = el('textarea', { rows: '3', disabled: ro || null, 'aria-label': $t('Text'), oninput: () => set({ text: t.value }) })
  t.value = l.text
  return t
}
