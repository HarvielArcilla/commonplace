// A sound file, shown: its shape, to go anywhere in it, and a way to make a
// song with it. A SoundFont shows the sounds in it, with keys to try them.
// Long recordings are read as they play, never all at once.

import { $t } from '@commonplace/words'
import { el, svg } from './ui.js'
import { icons } from './icons.js'
import { timeComments } from './time-comments.js'
import { createVoices } from './music-voices.js'
import { createFiles } from './music-files.js'
import { readAiff, writeWav } from '@commonplace/music/wav'
import { readParams, soundOf } from '@commonplace/music/sounds'
import { isBlack, noteName } from '@commonplace/music/theory'
import { PEAKS } from '@commonplace/video/talk'

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export function mountSound ({ src, name, facts = () => {} }) {
  const root = el('div', { class: 'sound-view' })
  let gone = false
  let off = () => {}
  let comments = null
  if (/\.sf2$/i.test(name)) off = soundFont(root, src, name)
  else ({ off, comments } = recording(root, src, name, facts, () => gone))
  return { root, comments, destroy () { gone = true; off() } }
}

function recording (root, src, name, facts, gone) {
  const audio = el('audio', { preload: 'metadata' })
  const canvas = el('canvas', { class: 'sound-shape', role: 'slider', tabindex: '0', 'aria-label': $t('Playhead'), 'aria-valuemin': '0' })
  const play = el('button', { type: 'button', class: 'sound-play', onclick: () => (audio.paused ? audio.play() : audio.pause()) })
  const time = el('span', { class: 'sound-time' }, '0:00')
  let [values, most, url, frame] = [null, 1, null, 0] // most: the loudest there is, which fills it
  const pins = el('div', { class: 'time-strip' })
  const talk = timeComments({ now: () => audio.currentTime * 1e6, say: (t) => clock(t / 1e6), go: (t) => { audio.pause(); audio.currentTime = t / 1e6; draw() }, draw: () => pins.replaceChildren(...(audio.duration ? talk.pins((t) => `${Math.min(1, t / 1e6 / audio.duration) * 100}%`) : [])) })
  audio.addEventListener('loadedmetadata', () => talk.redraw())
  root.append(el('p', { class: 'file-audio-name' }, name), el('div', { class: 'sound-shape-box' }, canvas, pins), el('div', { class: 'sound-tools' }, play, time), audio)
  const draw = () => {
    const [w, h] = [canvas.clientWidth, canvas.clientHeight]
    if (!w) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = w * dpr
    canvas.height = h * dpr
    const c = canvas.getContext('2d')
    c.scale(dpr, dpr)
    const look = getComputedStyle(canvas)
    const length = audio.duration || 0
    const at = length ? audio.currentTime / length : 0
    const n = Math.floor(w / 3)
    const per = values ? (length * PEAKS) / n : 0
    for (let i = 0; i < n; i++) {
      let top = 0
      if (values) for (let k = Math.floor(i * per); k < Math.min(values.length, Math.ceil((i + 1) * per)); k++) top = Math.max(top, values[k])
      const tall = Math.max(2, (top / most) * (h - 4))
      c.fillStyle = look.getPropertyValue(i / n < at ? '--mark' : '--ink-faint')
      c.globalAlpha = i / n < at ? 1 : 0.55
      c.fillRect(i * 3, (h - tall) / 2, 2, tall)
    }
    time.textContent = `${clock(audio.currentTime)} / ${clock(length)}`
    canvas.setAttribute('aria-valuemax', String(Math.round(length)))
    canvas.setAttribute('aria-valuenow', String(Math.round(audio.currentTime)))
    canvas.setAttribute('aria-valuetext', clock(audio.currentTime))
  }
  const state = () => { play.replaceChildren(svg(audio.paused ? icons.play : icons.pause)); play.setAttribute('aria-label', audio.paused ? $t('Play') : $t('Pause')); cancelAnimationFrame(frame); const run = () => { draw(); if (!audio.paused && !gone()) frame = requestAnimationFrame(run) }; run() }
  for (const what of ['play', 'pause', 'ended', 'loadedmetadata', 'seeked']) audio.addEventListener(what, state)
  audio.addEventListener('error', () => { if (audio.src) { canvas.hidden = true; time.textContent = $t('This can’t be played here. Open it in another app, or save a copy.'); play.hidden = true } })
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId)
    const to = (m) => { const r = canvas.getBoundingClientRect(); if (audio.duration) { audio.currentTime = Math.max(0, Math.min(1, (m.clientX - r.left) / r.width)) * audio.duration; draw() } }
    to(e)
    canvas.addEventListener('pointermove', to)
    canvas.addEventListener('lostpointercapture', () => canvas.removeEventListener('pointermove', to), { once: true })
  })
  const onKey = (e) => {
    if (e.target.closest('input, textarea, button, [contenteditable]') || document.querySelector('.menu, dialog[open]')) return
    const does = { ' ': () => play.click(), ArrowLeft: () => { audio.currentTime -= 5 }, ArrowRight: () => { audio.currentTime += 5 } }[e.key]
    if (does && !e.metaKey && !e.ctrlKey) { e.preventDefault(); does() }
  }
  document.addEventListener('keydown', onKey)
  const seen = new ResizeObserver(draw)
  seen.observe(canvas)
  const shape = async (from) => {
    const m = await import('./video-media.js')
    await m.loudness(from, (v) => { values = v; most = Math.max(0.05, v.reduce((a, b) => Math.max(a, b), 0)); draw() }, gone)
  }
  const begin = async () => {
    // (Browsers don't play .aif: it's put in a .wav first.)
    if (/\.aiff?$/i.test(name)) {
      const aiff = readAiff(new Uint8Array(await (await fetch(src)).arrayBuffer()))
      if (aiff) url = URL.createObjectURL(new Blob([writeWav(aiff.channels.slice(0, 2), aiff.rate, 24)], { type: 'audio/wav' }))
      if (aiff) facts(`${aiff.rate / 1000} kHz`)
    }
    if (gone()) return
    audio.src = url || src
    await shape(url || src).catch(() => {})
  }
  begin()
  state()
  return { comments: talk.comments, off: () => { audio.pause(); audio.removeAttribute('src'); document.removeEventListener('keydown', onKey); seen.disconnect(); cancelAnimationFrame(frame); if (url) URL.revokeObjectURL(url) } }
}

function soundFont (root, src, name) {
  const ctx = new AudioContext()
  const list = el('div', { class: 'sound-presets', role: 'listbox', 'aria-label': $t('Sounds in this file') }, el('p', { class: 'fineprint' }, $t('Loading…')))
  const from = 36
  const keys = Array.from({ length: 49 }, (_, i) => from + i)
  const whites = keys.filter((p) => !isBlack(p))
  const piano = el('div', { class: 'mu-keys wide' }, ...keys.map((p) => el('button', { type: 'button', tabindex: '-1', 'data-pitch': String(p), class: isBlack(p) ? 'black' : '', style: isBlack(p) ? `left:${(whites.filter((w) => w < p).length / whites.length) * 100}%` : null, 'aria-label': noteName(p) }, p % 12 === 0 ? noteName(p) : '')))
  root.append(el('p', { class: 'file-audio-name' }, name), list, piano)
  const sound = soundOf('file', 'notes')
  const track = { source: name, preset: 0, sound }
  const files = createFiles({ ctx, url: async () => src, changed: ready })
  let voices = null
  function pick (i) {
    track.preset = i
    voices?.close()
    voices = createVoices(ctx, ctx.destination, 'file', readParams(sound, {}), files.zones(track))
    for (const b of list.children) b.setAttribute('aria-selected', String(b.dataset.i === String(i)))
  }
  function ready () {
    const f = files.file(name)
    if (f.state !== 'here' || !f.font) { list.replaceChildren(el('p', { class: 'fineprint' }, $t('This SoundFont can’t be read.'))); return }
    list.replaceChildren(...f.font.presets.map((p, i) => el('button', { type: 'button', role: 'option', 'data-i': String(i), onclick: () => pick(i) }, p.name, el('small', {}, p.bank === 128 ? $t('Drums') : `${p.bank ? `${p.bank}:` : ''}${p.program + 1}`))))
    if (f.font.presets.length) pick(0)
  }
  files.file(name)
  let letGo = null
  piano.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    ctx.resume()
    let now = null
    const to = (m) => { const k = document.elementFromPoint(m.clientX, m.clientY)?.closest('[data-pitch]'); if (k === now) return; now?.classList.remove('down'); letGo?.(); now = k; letGo = k && voices ? voices.press(Number(k.dataset.pitch)) : null; k?.classList.add('down') }
    to(e)
    window.addEventListener('pointermove', to)
    window.addEventListener('pointerup', () => { window.removeEventListener('pointermove', to); now?.classList.remove('down'); letGo?.(); letGo = null }, { once: true })
  })
  return () => { voices?.close(); files.destroy(); ctx.close() }
}
