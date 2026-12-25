// The captions of a video: its panel in the editor. They come from a
// subtitle file or are typed here, go over the picture, and can be saved as
// a .srt to use elsewhere.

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
      if (f.size > 10 * 1024 * 1024) throw new Error('That’s too big to be subtitles.')
      const cues = parseSubtitles(await f.text(), f.name.split('.').pop().toLowerCase())
      if (!cues.length) throw new Error('There are no subtitles in this file.')
      if (cues.length > MOST) throw new Error('That’s too many subtitles for one video.')
      const n = setCaptions(v.ydoc, v.duration, cues)
      if (!n) toast('None of these are said in what’s left of the video.')
    } catch (err) { toast(cleanError(err)) }
  } })
  const open = button(captions.length ? 'Open another…' : 'Open a subtitle file…', () => file.click())
  const add = button('Add one here', () => {
    const start = Math.min(v.player.time, length - SECOND / 2)
    const next = captions.find((c) => c.start > start)
    v.caption = addCaption(v.ydoc, { start, end: Math.min(length, start + 2 * SECOND, next?.start ?? Infinity) })
    v.redrawPanel()
    v.panel.querySelector('textarea')?.focus()
  }, { title: 'Words for what’s said at the line' })
  const listen = v.listening
    ? button(`Listening… ${Math.round(v.listening.done * 100)}%, stop`, () => { v.listening.stop = true; v.redrawPanel() }, { disabled: null })
    : button('Write them from what’s said', () => fromSpeech(v), { title: 'Listens to the video on this computer' })
  if (!captions.length) return [el('p', { class: 'fineprint-plain' }, 'What’s said, written over the picture. This computer can listen and write it down, or open a subtitle file (.srt, .vtt, .ass), or type it as it plays.'), el('div', { class: 'photo-buttons' }, listen, open, add), file]

  const cur = captions.find((c) => c.id === v.caption) || captions.findLast((c) => c.start <= v.player.time) || captions[0]
  const set = (patch) => { v.caption = cur.id; setCaption(v.ydoc, cur.id, patch) }
  const words = el('textarea', { rows: '2', disabled: ro || null, 'aria-label': 'What’s said', oninput: () => set({ text: words.value }) })
  words.value = cur.text
  const list = el('ul', { class: 'video-captions' }, ...captions.map((c) => el('li', {}, el('button', { type: 'button', 'aria-pressed': String(c.id === cur.id), onclick: () => { v.caption = c.id; v.player.pause(); v.player.seek(c.start); v.redrawPanel() } }, el('span', {}, clock(c.start)), c.text.replace(/\s+/g, ' ') || '…'))))
  // (The one being changed stays in view.)
  queueMicrotask(() => { const b = list.querySelector('[aria-pressed=true]'); if (b) list.scrollTop = b.offsetTop - list.clientHeight / 2 })
  const check = (label, on, patch) => el('label', { class: 'video-check' }, el('input', { type: 'checkbox', checked: on ? '' : null, disabled: ro || null, onchange: (e) => setFrame(v.ydoc, patch(e.target.checked)) }), label)
  return [
    list, words,
    el('div', { class: 'photo-buttons' },
      button('Starts here', () => set({ start: v.player.time, end: Math.max(cur.end, v.player.time + SECOND / 2) }), { title: 'Begin it at the line' }),
      button('Ends here', () => (v.player.time > cur.start ? set({ end: v.player.time }) : toast('The line is before where it starts.')), { title: 'End it at the line' }),
      button('Take out', () => { v.caption = null; removeCaption(v.ydoc, cur.id) })),
    slider('Size', look.size * 100, 2, 12, 0.5, (x) => setFrame(v.ydoc, { captionSize: x / 100 }), ro, (x) => Number(x).toFixed(1)),
    check('On a dark plate', look.plate, (on) => ({ captionPlate: on })),
    check('At the top', look.top, (on) => ({ captionTop: on })),
    el('div', { class: 'photo-buttons' }, add, open, listen, button('Save as .srt…', () => saveSrt(v), { disabled: null }), button('Take them all out', () => { v.caption = null; removeCaption(v.ydoc) })),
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
    if (!cues.length) toast('No words were heard in it.')
    else if (!setCaptions(v.ydoc, v.duration, cues)) toast('None of what’s said is in what’s left of the video.')
    else toast('Read them through: names and rare words are often heard wrong.', null, { timeout: 8000 })
  } catch (err) { toast(cleanError(err)) } finally { v.listening = null; if (!v.gone) v.redrawPanel() }
}

function saveSrt (v) {
  const text = writeSrt(readCaptions(v.ydoc).filter((c) => c.text.trim()).map((c) => ({ start: c.start / SECOND, end: c.end / SECOND, text: c.text })))
  const href = URL.createObjectURL(new Blob([text], { type: 'application/x-subrip' }))
  el('a', { href, download: `${v.name.replace(/\.[^.]+$/, '')}.srt` }).click()
  setTimeout(() => URL.revokeObjectURL(href), 60000)
}
