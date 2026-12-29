// commonPaint in time: an animation, whose frames are its layers, and how
// a painting was made, from the first mark to the last.

import { $t } from '@commonplace/words'
import { addLayer, copyLayer, framesOf, making, PAINT, readLayers, readMoving, updateLayer } from '@commonplace/paint/model'
import { Painting } from '@commonplace/paint/draw'
import { el, svg } from './ui.js'
import { icons } from './icons.js'

// ---- an animation ---------------------------------------------------------------------

// The layers to see at a frame: it, what's in all of them, and with onion
// the ones beside it, faintly.
export function shownAt (list, i, onion = false) {
  const frames = framesOf(list)
  const inOne = new Set(frames.flatMap((f) => f.ids))
  const out = new Map(list.filter((l) => !inOne.has(l.id)).map((l) => [l.id, 1]))
  if (onion) for (const [by, how] of [[-1, 0.3], [1, 0.15]]) for (const id of frames[i + by]?.ids || []) out.set(id, how)
  for (const id of frames[i]?.ids || []) out.set(id, 1)
  return out
}
export const frameWith = (list, id) => framesOf(list).findIndex((f) => f.ids.includes(id))

// The frames along the foot. (Drawn again whenever the painting is.)
export function frameStrip (v) {
  const row = el('div', { class: 'pf-row', role: 'listbox', 'aria-label': $t('Frames') })
  const play = el('button', { type: 'button', class: 'nb-tool', onclick: () => (v.playing ? stop(v) : start(v)) })
  const fps = el('input', { type: 'number', min: '1', max: '30', class: 'pf-fps', 'aria-label': $t('Frames per second'), onchange: () => v.ydoc.getMap(PAINT).set('fps', Math.max(1, Math.min(30, Number(fps.value) || 8))) })
  const onion = el('input', { type: 'checkbox', checked: v.onion !== false || null, onchange: () => { v.onion = onion.checked; v.redraw() } })
  const node = el('div', { class: 'pf' }, play, row,
    v.writable ? el('button', { type: 'button', class: 'nb-tool', title: $t('Add a frame'), 'aria-label': $t('Add a frame'), onclick: () => { v.layer = addLayer(v.ydoc, { name: $t('Frame {n}', { n: framesOf(v.p.list).length + 1 }), after: v.layer }); v.on = 'marks'; v.redrawPanel() } }, svg(icons.plus)) : null,
    v.writable ? el('button', { type: 'button', class: 'nb-tool', title: $t('Copy the frame'), 'aria-label': $t('Copy the frame'), onclick: () => { v.layer = copyLayer(v.ydoc, v.layer); v.redrawPanel() } }, svg(icons.front)) : null,
    el('label', { class: 'pf-set' }, fps, $t('per second')),
    el('label', { class: 'paint-check pf-set', title: $t('Shows the frames before and after, faintly') }, onion, $t('Onion skin')))
  node.draw = () => {
    const { fps: now } = readMoving(v.ydoc)
    if (document.activeElement !== fps) fps.value = String(now)
    play.replaceChildren(svg(v.playing ? icons.pause : icons.play))
    play.title = v.playing ? $t('Pause') : $t('Play')
    play.setAttribute('aria-label', play.title)
    const frames = framesOf(v.p.list)
    const k = 44 / Math.max(v.p.page.w, v.p.page.h) * 2
    while (row.children.length > frames.length) row.lastChild.remove()
    frames.forEach((f, i) => {
      let b = row.children[i]
      if (!b) row.append(b = el('button', { type: 'button', class: 'pf-frame', role: 'option' }, el('canvas', {}), el('span', {})))
      b.onclick = () => { stop(v); v.layer = f.id; v.on = 'marks'; v.redrawPanel(); v.redraw() }
      b.setAttribute('aria-selected', String(i === v.frame))
      b.title = $t('Frame {n}', { n: i + 1 })
      b.lastChild.textContent = f.hold > 1 ? $t('{n}×', { n: f.hold }) : String(i + 1)
      if (v.playing) return
      const c = b.firstChild
      c.width = Math.round(v.p.page.w * k); c.height = Math.round(v.p.page.h * k)
      const g = c.getContext('2d')
      g.fillStyle = v.p.page.paper || '#fff'
      g.fillRect(0, 0, c.width, c.height)
      for (const id of f.ids) { const from = v.p.canvasOf(id); if (from) g.drawImage(from, 0, 0, c.width, c.height) }
    })
    if (!v.playing) row.children[v.frame]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  return node
}

// Which frame it is at a moment: [frame, whether it has ended].
const timing = (list) => framesOf(list).flatMap((f, i) => Array(f.hold).fill(i))
export function start (v) {
  if (framesOf(v.p.list).length < 2) return
  const from = performance.now() - timing(v.p.list).indexOf(v.frame) * 1000 / readMoving(v.ydoc).fps
  v.playing = true
  const tick = () => {
    if (!v.playing || v.gone) return
    const beats = timing(v.p.list)
    const i = beats[Math.floor((performance.now() - from) / 1000 * readMoving(v.ydoc).fps) % beats.length]
    if (i !== v.frame) { v.frame = i; v.redraw() }
    requestAnimationFrame(tick)
  }
  v.redraw()
  tick()
}
export function stop (v) { if (!v.playing) return; v.playing = false; v.frame = Math.max(0, frameWith(v.p.list, v.layer)); v.redraw() }

const settled = async (p) => { for (let i = 0; p.waiting && i < 400; i++) { await new Promise((resolve) => setTimeout(resolve, 25)); p.update() } }
const scaled = (p, most) => { const k = Math.min(1, most / Math.max(p.page.w, p.page.h)); return { width: Math.round(p.page.w * k), height: Math.round(p.page.h * k) } }
// (Onto something no paper was put on: a video has no see-through.)
const putDown = (p, full, ctx, how) => {
  p.compose(full.getContext('2d'), how)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(full, 0, 0, ctx.canvas.width, ctx.canvas.height)
}

// The animation, to save (motion-save.js).
export async function animation (ydoc, using, most) {
  const p = new Painting(ydoc, using)
  p.update()
  await settled(p)
  const { fps } = readMoving(ydoc)
  const beats = timing(p.list)
  const full = new OffscreenCanvas(p.page.w, p.page.h)
  return { ...scaled(p, most), every: Math.round(100 / fps) * 10, lasts: Math.max(1, beats.length) * 1000 / fps, draw (ctx, t) { putDown(p, full, ctx, { only: shownAt(p.list, beats[Math.min(beats.length - 1, Math.floor(t / 1000 * fps + 0.001))]) }) }, close () {} }
}

// ---- how it was made --------------------------------------------------------------------

export async function lapse (ydoc, using, most = 1920) {
  const p = new Painting(ydoc, using)
  p.update()
  await settled(p)
  const steps = making(readLayers(ydoc))
  const all = steps.reduce((n, s) => n + s.work, 0)
  const lasts = Math.max(5000, Math.min(30000, all * 14))
  const full = new OffscreenCanvas(p.page.w, p.page.h)
  const still = 1200 // on the finished one
  let live = null
  return {
    ...scaled(p, most),
    lasts: lasts + still,
    steps: steps.length,
    draw (ctx, t) {
      let work = all * Math.min(1, t / lasts)
      const counts = new Map()
      let trial = {}
      for (const [i, s] of steps.entries()) {
        const key = `${s.id} ${s.where}`
        if (work < s.work) {
          if (s.m.t === 'stroke') {
            const points = s.m.points.slice(0, Math.max(1, Math.floor(s.m.points.length / 3 * work / s.work)) * 3)
            if (live?.i !== i || live.n > points.length) live = { i, n: 0, laid: {} }
            live.n = points.length
            trial = { extra: { ...s.m, points }, extraOn: s.id, extraIn: s.where, live: live.laid }
          }
          break
        }
        work -= s.work
        counts.set(key, s.n + 1)
      }
      p.update((id, where) => counts.get(`${id} ${where}`) || 0)
      putDown(p, full, ctx, trial)
    },
    close () {}
  }
}

// Plays it over again, in a window of its own.
export async function watch (ydoc, using) {
  const m = await lapse(ydoc, using, 1400)
  const c = el('canvas', { width: String(m.width), height: String(m.height), class: 'lapse' })
  const at = el('input', { type: 'range', min: '0', max: '1000', value: '0', 'aria-label': $t('Time') })
  const ctx = c.getContext('2d')
  let [t, last, going] = [0, performance.now(), m.steps > 0]
  const show = () => { m.draw(ctx, t); at.value = String(Math.round(t / m.lasts * 1000)); at.style.setProperty('--to', `${at.value / 10}%`) }
  const button = el('button', { type: 'button', class: 'nb-tool', onclick: () => { going = !going; if (going && t >= m.lasts) t = 0; label() } })
  const label = () => { button.replaceChildren(svg(going ? icons.pause : icons.play)); button.title = going ? $t('Pause') : $t('Play'); button.setAttribute('aria-label', button.title) }
  at.addEventListener('input', () => { going = false; t = at.value / 1000 * m.lasts; label(); show() })
  const d = el('dialog', { class: 'dialog dialog-wide lapse-dialog' }, el('form', { method: 'dialog' }, el('h2', {}, $t('How it was painted')), c, el('div', { class: 'lapse-bar' }, button, at),
    el('div', { class: 'dialog-actions' }, el('span', { class: 'person-note' }, $t('To save it as a video, choose Export, then Time-lapse.')), el('span', { class: 'spacer' }), el('button', { class: 'btn', value: 'done' }, $t('Done')))))
  d.addEventListener('close', () => d.remove())
  document.body.append(d)
  d.showModal()
  label()
  show()
  const tick = (now) => {
    if (!d.isConnected) return
    if (going) { t = Math.min(m.lasts, t + now - last); show(); if (t >= m.lasts) { going = false; label() } }
    last = now
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

// What a layer can be in an animation, for its menu.
export const frameItems = (v, l) => (readMoving(v.ydoc).on
  ? [{ label: $t('In every frame'), checked: l.still, onSelect: () => updateLayer(v.ydoc, l.id, { still: !l.still }) }, ...(l.still ? [] : [{ label: $t('Hold longer'), hint: $t('Now {n, plural, one {# frame} other {# frames}}', { n: l.hold }), onSelect: () => updateLayer(v.ydoc, l.id, { hold: l.hold + 1 }) }, ...(l.hold > 1 ? [{ label: $t('Hold less'), onSelect: () => updateLayer(v.ydoc, l.id, { hold: l.hold - 1 }) }] : [])])]
  : [])
