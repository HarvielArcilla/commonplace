// The captions of a video: its panel in the editor. They come from a
// subtitle file or are typed here, go over the picture, and can be saved as
// a .srt to use elsewhere.

import { $t, decimal } from '@commonplace/words'
import { setCaptions, addCaption, setCaption, removeCaption, setFrame, readCaptions, SECOND } from '@commonplace/video/model'
import { parseSubtitles, writeSrt } from '@commonplace/formats/subtitles'
import { cuesFrom } from '@commonplace/formats/speech'
import { el, toast, cleanError } from './ui.js'
import { slider } from './studio.js'
import { clock } from './video-timeline.js'

const MOST = 5000

export function captionsTab (v, ro) {
  const { captions, captionLook: look, length } = v.player.all
  const button = (label, onclick, more = {}) => el('button', { type: 'button', class: 'btn btn-quiet', disabled: ro || null, onclick, ...more }, label)
  const file = el('input', { type: 'file', accept: '.srt,.vtt,.ass,.ssa', hidden: true, onchange: async () => {
    const f = file.files[0]
    file.value = ''
    if (!f) return
    try {
      if (f.size > 10 * 1024 * 1024) throw new Error($t('This file is too large to be a subtitle file.'))
      const cues = parseSubtitles(await f.text(), f.name.split('.').pop().toLowerCase())
      if (!cues.length) throw new Error($t('This file contains no subtitles.'))
      if (cues.length > MOST) throw new Error($t('There are too many subtitles for one video.'))
      const n = setCaptions(v.ydoc, v.duration, cues)
      if (!n) toast($t('None of these subtitles fall within the edited video.'))
    } catch (err) { toast(cleanError(err)) }
  } })
  const open = button(captions.length ? $t('Open another…') : $t('Open a subtitle file…'), () => file.click())
  const add = button($t('Add caption here'), () => {
    const start = Math.min(v.player.time, length - SECOND / 2)
    const next = captions.find((c) => c.start > start)
    v.caption = addCaption(v.ydoc, { start, end: Math.min(length, start + 2 * SECOND, next?.start ?? Infinity) })
    v.redrawPanel()
    v.panel.querySelector('textarea')?.focus()
  }, { title: $t('Caption at the playhead') })
  const listen = v.listening
    ? button($t('Transcribing… {done}%. Stop', { done: Math.round(v.listening.done * 100) }), () => { v.listening.stop = true; v.redrawPanel() }, { disabled: null })
    : button($t('Generate captions'), () => fromSpeech(v), { title: $t('Transcribes the video on this computer') })
  if (!captions.length) return [el('p', { class: 'fineprint-plain' }, $t('Text shown over the video. Generate captions automatically, open a subtitle file (.srt, .vtt, .ass), or type them during playback.')), el('div', { class: 'photo-buttons' }, listen, open, add), file]

  const cur = captions.find((c) => c.id === v.caption) || captions.findLast((c) => c.start <= v.player.time) || captions[0]
  const set = (patch) => { v.caption = cur.id; setCaption(v.ydoc, cur.id, patch) }
  const words = el('textarea', { rows: '2', disabled: ro || null, 'aria-label': $t('Captions'), oninput: () => set({ text: words.value }) })
  words.value = cur.text
  const list = el('ul', { class: 'video-captions' }, ...captions.map((c) => el('li', {}, el('button', { type: 'button', 'aria-pressed': String(c.id === cur.id), onclick: () => { v.caption = c.id; v.player.pause(); v.player.seek(c.start); v.redrawPanel() } }, el('span', {}, clock(c.start)), c.text.replace(/\s+/g, ' ') || '…'))))
  // (The one being changed stays in view.)
  queueMicrotask(() => { const b = list.querySelector('[aria-pressed=true]'); if (b) list.scrollTop = b.offsetTop - list.clientHeight / 2 })
  const check = (label, on, patch) => el('label', { class: 'video-check' }, el('input', { type: 'checkbox', checked: on ? '' : null, disabled: ro || null, onchange: (e) => setFrame(v.ydoc, patch(e.target.checked)) }), label)
  return [
    list, words,
    el('div', { class: 'photo-buttons' },
      button($t('time|Start'), () => set({ start: v.player.time, end: Math.max(cur.end, v.player.time + SECOND / 2) }), { title: $t('Set start to playhead') }),
      button($t('time|End'), () => (v.player.time > cur.start ? set({ end: v.player.time }) : toast($t('The playhead is before the caption’s start.'))), { title: $t('Set end to playhead') }),
      button($t('Remove'), () => { v.caption = null; removeCaption(v.ydoc, cur.id) })),
    slider($t('Size'), look.size * 100, 2, 12, 0.5, (x) => setFrame(v.ydoc, { captionSize: x / 100 }), ro, (x) => decimal(x)),
    check($t('On a dark background'), look.plate, (on) => ({ captionPlate: on })),
    check($t('At the top of the picture'), look.top, (on) => ({ captionTop: on })),
    el('div', { class: 'photo-buttons' }, add, open, listen, button($t('Save as .srt…'), () => saveSrt(v), { disabled: null }), button($t('Remove all captions'), () => { v.caption = null; removeCaption(v.ydoc) })),
    file
  ]
}

async function fromSpeech (v) {
  const { canListen, hearFile } = await import('./speech.js')
  if (!(await canListen())) return
  const job = v.listening = { done: 0, stop: false }
  v.redrawPanel()
  try {
    const lines = await hearFile(v.src, { stopped: () => job.stop || v.gone, tell: (done) => { job.done = done; if (v.picked === 'captions') v.redrawPanel() } })
    if (job.stop || v.gone) return
    const cues = cuesFrom(lines).slice(0, MOST)
    if (!cues.length) toast($t('No speech was found.'))
    else if (!setCaptions(v.ydoc, v.duration, cues)) toast($t('No captions fall within the edited video.'))
    else toast($t('Review the captions. Names and uncommon words are often transcribed incorrectly.'), null, { timeout: 8000 })
  } catch (err) { toast(cleanError(err)) } finally { v.listening = null; if (!v.gone) v.redrawPanel() }
}

function saveSrt (v) {
  const text = writeSrt(readCaptions(v.ydoc).filter((c) => c.text.trim()).map((c) => ({ start: c.start / SECOND, end: c.end / SECOND, text: c.text })))
  const href = URL.createObjectURL(new Blob([text], { type: 'application/x-subrip' }))
  el('a', { href, download: `${v.name.replace(/\.[^.]+$/, '')}.srt` }).click()
  setTimeout(() => URL.revokeObjectURL(href), 60000)
}
