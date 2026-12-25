// Reading aloud, in one of this computer's voices: the page on screen a
// sentence at a time, the word being said marked, and on to the next page.
// From Margins (github.com/HarvielArcilla/margins, MIT).

import { $t } from '@commonplace/words'
import { toast } from '../ui.js'
import { wordsIn, rangeOf, sentences } from './book-text.js'

const synth = window.speechSynthesis

export const voices = () => (synth?.getVoices() || []).sort((a, b) => (a.lang + a.name).localeCompare(b.lang + b.name))
// (They can take a moment to be known.)
export const onVoices = (fn) => { synth?.addEventListener('voiceschanged', fn); return () => synth?.removeEventListener('voiceschanged', fn) }

function sayer (s, language) {
  const all = voices()
  const voice = all.find((v) => v.name === s.voice) || all.find((v) => language && v.lang.toLowerCase().startsWith(language.slice(0, 2).toLowerCase())) || all.find((v) => v.default)
  return (text) => Object.assign(new SpeechSynthesisUtterance(text), { ...(voice ? { voice, lang: voice.lang } : {}), rate: s.voiceRate, pitch: s.voicePitch })
}

export function readingAloud (b, { onScreen, next, changed = () => {} }) {
  let run = null // this reading; another takes its place

  const mark = (contents, range) => {
    for (const c of b.contents()) c.window?.CSS.highlights.delete('cp-spoken')
    if (range) contents.window.CSS.highlights.set('cp-spoken', new contents.window.Highlight(range))
  }
  const stop = () => {
    if (!run) return
    run = null
    synth.cancel()
    mark()
    changed(false)
  }
  async function read () {
    const mine = run = {}
    const going = () => run === mine && !b.gone
    const say = sayer(b.s, b.meta?.language)
    changed(true)
    for (;;) {
      const page = await onScreen()
      if (!going()) return
      if (page) {
        const words = wordsIn(page.contents.document.body, page.range)
        for (const { text, at } of sentences(words.text)) {
          const u = say(text)
          u.onboundary = (e) => {
            if (!going() || e.name === 'sentence') return
            const from = at + e.charIndex
            mark(page.contents, rangeOf(words, from, from + (e.charLength || /^\S*/.exec(text.slice(e.charIndex))[0].length || 1)))
          }
          const said = await new Promise((resolve) => { u.onend = () => resolve(true); u.onerror = (e) => resolve(['interrupted', 'canceled'].includes(e.error)); synth.speak(u) })
          if (!going()) return
          if (!said) { stop(); toast($t('This voice couldn’t be used. Choose another in Reading settings.')); return }
        }
      }
      const was = b.location?.start?.cfi
      if (b.location?.atEnd) { stop(); return }
      await next()
      await new Promise((resolve) => setTimeout(resolve, 200))
      if (!going()) return
      if (b.location?.start?.cfi === was) { stop(); return }
    }
  }
  return {
    get on () { return Boolean(run) },
    toggle () {
      if (run) stop()
      else if (!synth || !voices().length) toast($t('This computer has no text-to-speech voices. Add one in its system settings.'))
      else read()
    },
    // You turned the page: from there.
    again () { if (!run) return; synth.cancel(); mark(); read() },
    say (text) { stop(); synth?.cancel(); synth?.speak(sayer(b.s, b.meta?.language)(text)) },
    stop,
    destroy: stop
  }
}
