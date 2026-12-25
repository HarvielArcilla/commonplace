// The photo editor's panel: light, color, curves and effects in parts that
// fold, looks, the crop, spots and layers. A video's clips use the same one
// (video-view.js), on a stand-in for a photo.

import { $t } from '@commonplace/words'
import { readCrop, readEdits, setAdjust, setCurve, setEffects, curveTable, ADJUSTMENTS, CHANNELS } from '@commonplace/photos/model'
import { autoLight, grayFrom, setGrade, HUES, TONES } from '@commonplace/photos/grade'
import { SCOPES, drawScope } from '@commonplace/photos/scopes'
import * as Y from 'yjs'
import { el } from './ui.js'
import { icons } from './icons.js'
import { section, slider, note, press, inUse } from './studio.js'
import { countTones, drawTones, looksTab, hueTools, wheelTools } from './photo-grade.js'
import { cropTab } from './photo-crop.js'
import { spotsTab, pickColor, toHex } from './photo-places.js'
import { layersTab } from './photo-layers.js'

export const PHOTO_TOOLS = [['adjust', $t('Adjust'), icons.light], ['looks', $t('Presets'), icons.looks], ['crop', $t('Crop'), icons.crop], ['spots', $t('Heal'), icons.heal], ['layers', $t('Layers'), icons.layers]]

export const edits = (v) => (v.before ? { ...readEdits(v.plain ||= new Y.Doc()), crop: readCrop(v.ydoc) } : readEdits(v.ydoc))

export function syncPanel (v, rebuild = false) {
  const body = v.panel.querySelector('.photo-tab-body')
  if (!body) return
  // (Don't rebuild under what somebody's dragging or typing in.)
  if (!rebuild && (v.held || inUse(body))) return
  if (!rebuild && v.tab === 'looks' && v.lookShown === Boolean(readEdits(v.ydoc).grade.lut)) return // (each is drawn, and none has changed)
  const ro = !v.writable()
  const e = edits(v)
  const fmt = (k) => (x) => (k === 'exposure' ? `${x > 0 ? '+' : ''}${Number(x).toFixed(2)}` : `${x > 0 ? '+' : ''}${Math.round(x)}`)
  const at = body.scrollTop
  if (v.tab === 'looks') {
    if (!v.image) return
    v.lookShown = Boolean(e.grade.lut)
    body.replaceChildren(...looksTab(v, ro))
  } else if (v.tab === 'adjust') body.replaceChildren(...adjustTab(v, e, ro, fmt))
  else if (v.tab === 'crop') body.replaceChildren(...cropTab(v, e, ro))
  else if (v.tab === 'spots') {
    if (!e.spots.some((x) => x.id === v.spot)) v.spot = null
    body.replaceChildren(...spotsTab(v, e, ro))
  } else if (v.tab === 'layers') body.replaceChildren(...layersTab(v, e, ro, fmt))
  body.scrollTop = at
  if (rebuild) v.redraw() // (what the pointer does may have changed)
}

function adjustTab (v, e, ro, fmt) {
  const { ydoc } = v
  const fx = e.effects
  const all = (patch, how) => ydoc.transact(() => { for (const [k, x] of Object.entries(patch)) how(k, x) })
  const adjust = (patch) => all(patch, (k, x) => setAdjust(ydoc, k, x))
  const parts = (part) => ADJUSTMENTS.filter((a) => a[5] === part)
  const lines = (part) => parts(part).map(([k, label, lo, hi, step]) => slider(label, e.adjust[k], lo, hi, step, (x) => setAdjust(ydoc, k, x), ro, fmt(k)))
  const effect = (label, k, lo = 0, home = 0) => slider(label, fx[k], lo, 100, 1, (x) => setEffects(ydoc, { [k]: x }), ro, (x) => Math.round(x), home)
  const picker = (label, say, done) => press(label, () => pickColor(v, say, done), { 'aria-pressed': String(v.picking?.say === say) })
  const saying = (say) => (v.picking?.say === say ? note(say) : null)
  // What a part has changed, and how to put it back.
  const undoing = (keys, get, put) => ({ changed: keys.some((k) => get(k)), reset: ro ? null : () => { put(Object.fromEntries(keys.map((k) => [k, 0]))); syncPanel(v, true) } })
  const grade = (keys) => undoing(keys, (k) => e.grade[k], (patch) => setGrade(ydoc, patch))
  const three = (ids) => ids.flatMap(([id]) => ['h', 's', 'l'].map((c) => `${id}.${c}`))
  const [GRAY, KEY] = [$t('Click an area that should be neutral gray or white.'), $t('Click the color to make transparent.')]
  const bent = (c) => e.curves[c].some(([x, y]) => Math.abs(x - y) > 0.001)
  const channel = v.channel ||= 'rgb'
  return [
    section('light', $t('Light'), () => [
      ro ? null : el('div', { class: 'photo-buttons' }, press($t('Auto'), () => { adjust(autoLight(countTones(v.image).l)); syncPanel(v, true) }, { title: $t('Adjusts the light automatically') })),
      ...lines('light')], undoing(parts('light').map((a) => a[0]), (k) => e.adjust[k], adjust)),
    section('color', $t('Color'), () => [
      ro ? null : el('div', { class: 'photo-buttons' }, picker($t('Pick neutral gray'), GRAY, (rgb) => adjust(grayFrom(rgb)))), saying(GRAY),
      ...lines('color')], undoing(parts('color').map((a) => a[0]), (k) => e.adjust[k], adjust)),
    section('wheels', $t('Color wheels'), () => wheelTools(v, ro), grade([...three(TONES), 'balance'])),
    section('curve', $t('Curve'), () => [
      el('div', { class: 'seg photo-channels', role: 'group', 'aria-label': $t('Curve for') }, ...CHANNELS.map((c) => el('button', { type: 'button', 'aria-pressed': String(c === channel), onclick: () => { v.channel = c; syncPanel(v, true) } }, { rgb: $t('All'), r: $t('Red'), g: $t('Green'), b: $t('Blue') }[c]))),
      curveEditor(v, e.curves[channel], ro, channel),
      note($t('Click to add a point. Drag a point off the graph to remove it.'))], { changed: CHANNELS.some(bent), reset: ro ? null : () => { ydoc.transact(() => { for (const c of CHANNELS) setCurve(ydoc, [[0, 0], [1, 1]], c) }); syncPanel(v, true) } }),
    section('hues', $t('HSL by color'), () => hueTools(v, ro), grade(three(HUES))),
    section('effects', $t('Haze, noise and bloom'), () => [
      effect($t('Dehaze'), 'dehaze', -100), effect($t('Noise reduction'), 'denoise'),
      effect($t('Bloom'), 'glow'), fx.glow ? effect($t('Bloom radius'), 'glowSize', 1, 30) : null], undoing(['dehaze', 'denoise', 'glow'], (k) => fx[k], (patch) => setEffects(ydoc, patch))),
    section('key', v.moving ? $t('Chroma key') : $t('Make a color transparent'), () => [
      note(v.moving ? $t('The clip below shows through where the color was.') : $t('Removes a plain background. Save as .png to keep the transparency.')),
      ro ? null : el('div', { class: 'photo-buttons' }, picker($t('Pick color'), KEY, (rgb) => setEffects(ydoc, { keyColor: toHex(rgb) }))), saying(KEY),
      ...(fx.keyColor ? [effect($t('Tolerance'), 'keyReach', 0, 30), effect($t('Smoothness'), 'keySoft', 0, 20), effect($t('Refine edges'), 'keySpill', 0, 50)] : [])], { changed: Boolean(fx.keyColor), reset: ro ? null : () => { setEffects(ydoc, { keyColor: null }); syncPanel(v, true) } })
  ]
}

// How the light falls, or another of the scopes, from what's drawn.
export function showScope (v, source) {
  // (As many points as it has room for, so a circle is one.)
  const [w, h] = [Math.round(v.tones.clientWidth * 2), Math.round(v.tones.clientHeight * 2)]
  if (w && h && (v.tones.width !== w || v.tones.height !== h)) { v.tones.width = w; v.tones.height = h }
  if (!v.scope || v.scope === 'tones') { drawTones(v.tones, countTones(source)); return }
  const k = Math.min(1, 240 / Math.max(source.width, source.height))
  const c = v.scoped ||= document.createElement('canvas')
  c.width = Math.max(1, Math.round(source.width * k))
  c.height = Math.max(1, Math.round(source.height * k))
  const g = c.getContext('2d', { willReadFrequently: true })
  g.drawImage(source, 0, 0, c.width, c.height)
  drawScope(v.tones, v.scope, { data: g.getImageData(0, 0, c.width, c.height).data, width: c.width, height: c.height })
}
export const scopeChooser = (v) => el('select', { class: 'photo-scope', 'aria-label': $t('Channel'), onchange: (e) => { v.scope = e.target.value; e.target.parentNode.classList.toggle('tall', v.scope === 'vector'); (v.redraw || v.player.redraw)() } }, ...SCOPES.map(([id, label]) => el('option', { value: id, selected: id === (v.scope || 'tones') ? '' : null }, label)))

// The tone curve, as a small graph to drag.
function curveEditor (v, points, ro, channel) {
  const css = getComputedStyle(document.documentElement)
  const ink = { rgb: css.getPropertyValue('--ink'), r: '#c0564a', g: '#4f9a6a', b: '#5079b8' }[channel]
  const rule = css.getPropertyValue('--rule')
  const S = 220
  const c = el('canvas', { class: 'photo-curve', width: String(S * 2), height: String(S * 2), 'aria-label': $t('Tone curve') })
  let pts = points.map((p) => [...p])
  const paint = () => {
    const g = c.getContext('2d')
    g.setTransform(2, 0, 0, 2, 0, 0)
    g.clearRect(0, 0, S, S)
    g.strokeStyle = rule
    g.lineWidth = 1
    for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo((S * i) / 4, 0); g.lineTo((S * i) / 4, S); g.moveTo(0, (S * i) / 4); g.lineTo(S, (S * i) / 4); g.stroke() }
    g.beginPath(); g.moveTo(0, S); g.lineTo(S, 0); g.strokeStyle = rule; g.setLineDash([3, 3]); g.stroke(); g.setLineDash([])
    const t = curveTable(pts)
    g.beginPath()
    for (let x = 0; x < 256; x++) g.lineTo((x / 255) * S, S - (t[x] / 255) * S)
    g.strokeStyle = ink; g.lineWidth = 2; g.stroke()
    for (const [x, y] of pts) { g.beginPath(); g.arc(x * S, S - y * S, 4.5, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill(); g.strokeStyle = ink; g.lineWidth = 1.5; g.stroke() }
  }
  paint()
  if (ro) return c
  let drag = -1
  const at = (e) => { const r = c.getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height))] }
  c.addEventListener('pointerdown', (e) => {
    const [x, y] = at(e)
    drag = pts.findIndex(([px, py]) => Math.hypot(px - x, py - y) < 0.05)
    if (drag < 0 && pts.length < 16) { pts.push([x, y]); pts.sort((a, b) => a[0] - b[0]); drag = pts.findIndex((p) => p[0] === x && p[1] === y) }
    c.setPointerCapture(e.pointerId)
    v.held = true
    setCurve(v.ydoc, pts, channel)
    paint()
  })
  c.addEventListener('pointermove', (e) => {
    if (drag < 0) return
    const [x, y] = at(e)
    const r = c.getBoundingClientRect()
    // Dragged off the side: taken away (not the ends).
    if ((e.clientX < r.left - 20 || e.clientX > r.right + 20) && drag > 0 && drag < pts.length - 1) { pts.splice(drag, 1); drag = -1 } else if (drag >= 0) {
      const lo = drag > 0 ? pts[drag - 1][0] + 0.01 : 0
      const hi = drag < pts.length - 1 ? pts[drag + 1][0] - 0.01 : 1
      pts[drag] = [drag === 0 ? 0 : drag === pts.length - 1 ? 1 : Math.max(lo, Math.min(hi, x)), y]
    }
    setCurve(v.ydoc, pts, channel)
    paint()
  })
  c.addEventListener('pointerup', () => { drag = -1; v.held = false })
  return c
}

