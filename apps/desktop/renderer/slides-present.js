// Presenting a deck: full screen on this computer, or presenter view, where
// the audience sees the slides in their own window (full screen on a second
// display when there is one) while this window shows the current and next
// slides, the speaker notes and a timer. Slides arrive with the transition
// each one asks for, and animated boxes click by click.

import { $t, locale } from '@commonplace/words'
import { slideIds, shownSlides, readSlide, WIDTH, HEIGHT } from '@commonplace/slides/model'
import { el, toast } from './ui.js'
import { stepsOf } from '@commonplace/slides/builds'
import { recorder } from './slides-record.js'
import { scaled, renderSlide, showSteps } from './slide-render.js'

const NEXT_KEYS = ['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter']
const TALK_BAR = 124 // how much room the recording's controls and the notes take
const BACK_KEYS = ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace']

// v: the slides view. onEnd(slideId): where presenting stopped.
export function present (v, { presenter = false, recording = false, onEnd }) {
  const all = slideIds(v.ydoc)
  const shown = shownSlides(v.ydoc)
  const ids = shown.length ? shown : all
  if (!ids.length) return
  // (From this slide, or the next one that isn't hidden.)
  let i = Math.max(0, ids.indexOf(all.slice(all.indexOf(v.slideId)).find((id) => ids.includes(id))))
  let last = i
  let done = 0 // clicks into this slide's animations
  const stepsAt = (n) => stepsOf(readSlide(v.ydoc, ids[n]))
  const audience = presenter ? openAudience() : null
  if (presenter && !audience) toast($t('The audience window couldn’t be opened, so the presentation is shown here.'))
  const doc = audience?.document || document
  const frame = el('div', { class: 'present-frame' })
  const counter = el('div', { class: 'present-counter', 'aria-live': 'polite' })
  const stage = el('div', { class: 'present', role: 'dialog', 'aria-label': $t('Presenting'), tabindex: '0' }, frame, counter)
  // (Where it is, not where it's arriving from.)
  const placeOf = () => { const n = frame.firstChild; return n && { left: n.offsetLeft, top: n.offsetTop, width: n.offsetWidth, height: n.offsetHeight } }
  // (While it's recorded, what records it is under the slide, not on it.)
  const talk = recording ? recorder(v.o, { slide: placeOf, finish: () => stop() }) : null
  if (talk) { stage.classList.add('recording'); stage.append(talk.bar); counter.remove() }
  const view = audience ? presenterView(v, ids, () => ({ i, done, steps: stepsAt(i) }), (d) => step(d), () => stop()) : null

  // The slide fills the audience's screen, arriving with its transition.
  const show = (fresh = false) => {
    const win = doc.defaultView
    const k = Math.min(win.innerWidth / WIDTH, (win.innerHeight - (talk ? TALK_BAR : 0)) / HEIGHT)
    const slide = scaled(showSteps(renderSlide(v.ydoc, ids[i]), stepsAt(i), done, fresh === true), k)
    const kind = readSlide(v.ydoc, ids[i])?.transition
    if (kind && kind !== 'none' && i !== last) {
      slide.classList.add(`enter-${kind}`)
      slide.style.setProperty('--dir', i > last ? '1' : '-1')
    }
    if (talk) { slide.append(talk.face); talk.notes(readSlide(v.ydoc, ids[i])?.notes) }
    frame.replaceChildren(slide)
    counter.textContent = `${i + 1} / ${ids.length}`
    last = i
    view?.draw()
  }
  const go = (n, at = 0) => { i = Math.max(0, Math.min(ids.length - 1, n)); done = at; show() }
  // The next click: what's still to come on this slide, then the next slide
  // (and back: the slide before, as it was left).
  const step = (d) => {
    if (d > 0 && done < stepsAt(i).length) { done++; show(true) } else if (d < 0 && done > 0) { done--; show() } else if (d > 0 ? i < ids.length - 1 : i > 0) go(i + d, d < 0 ? stepsAt(i + d).length : 0)
  }
  const onKey = (e) => {
    if (NEXT_KEYS.includes(e.key)) { e.preventDefault(); step(1) } else if (BACK_KEYS.includes(e.key)) { e.preventDefault(); step(-1) } else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(ids.length - 1)
    else if (e.key === 'Escape') stop()
    else if (audience && e.key.toLowerCase() === 'f') { if (doc.fullscreenElement) doc.exitFullscreen().catch(() => {}); else stage.requestFullscreen?.().catch(() => {}) }
  }

  let stopped = false
  const watch = audience ? setInterval(() => { if (audience.closed) stop() }, 500) : 0
  const stop = () => {
    if (stopped) return
    stopped = true
    v.presenting = false
    clearInterval(watch)
    document.removeEventListener('keydown', onKey, true)
    doc.defaultView.removeEventListener('resize', show)
    talk?.stop()
    if (audience) { audience.removeEventListener('keydown', onKey, true); if (!audience.closed) audience.close() }
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    stage.remove()
    view?.remove()
    onEnd(ids[i])
  }
  stage.addEventListener('click', (e) => step(e.clientX < doc.defaultView.innerWidth / 3 ? -1 : 1))
  document.addEventListener('keydown', onKey, true)
  audience?.addEventListener('keydown', onKey, true)
  doc.defaultView.addEventListener('resize', show)
  if (!audience) document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && v.presenting) stop() }, { once: true })
  v.presenting = true
  doc.body.append(stage)
  if (view) document.body.append(view.node)
  if (!audience) stage.requestFullscreen?.().catch(() => {})
  stage.focus()
  show()
}

// A window for the audience. It shares this window's styles; the app puts it
// full screen on a second display when there is one.
function openAudience () {
  const win = window.open('', 'commonplace-audience')
  if (!win) return null
  const d = win.document
  d.title = 'commonplace: presenting'
  for (const n of document.querySelectorAll('link[rel="stylesheet"], style')) {
    const copy = n.cloneNode(true)
    if (copy.href) copy.href = n.href // resolved against this window
    d.head.append(copy)
  }
  d.documentElement.dataset.theme = document.documentElement.dataset.theme
  d.body.classList.add('audience')
  return win
}

// This window while presenting to another: now, next, notes and a clock.
function presenterView (v, ids, current, step, end) {
  let restart = Date.now()
  let paused = 0
  let pausedAt = 0
  const now = el('div', { class: 'presenter-now' })
  const next = el('div', { class: 'presenter-next' })
  const notes = el('div', { class: 'presenter-notes', 'aria-live': 'polite' })
  const timer = el('span', { class: 'presenter-timer', role: 'timer' })
  const clock = el('span', { class: 'presenter-clock' })
  const count = el('span', { class: 'presenter-count' })
  const pause = el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => { if (pausedAt) { paused += Date.now() - pausedAt; pausedAt = 0 } else pausedAt = Date.now(); tick() } }, $t('Pause'))
  const node = el('div', { class: 'presenter', role: 'dialog', 'aria-label': $t('Presenter view') },
    el('header', { class: 'presenter-bar' },
      timer, pause,
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => { paused = 0; pausedAt = 0; restart = Date.now(); tick() } }, $t('Restart')),
      clock,
      el('span', { class: 'spacer' }),
      count,
      el('button', { type: 'button', class: 'btn', onclick: () => step(-1), 'aria-label': $t('Previous slide') }, $t('‹ Back')),
      el('button', { type: 'button', class: 'btn btn-primary', onclick: () => step(1), 'aria-label': $t('Next slide') }, $t('Next ›')),
      el('button', { type: 'button', class: 'btn', onclick: end }, $t('End'))),
    now,
    el('aside', { class: 'presenter-side' }, el('h2', {}, $t('Next')), next, el('h2', {}, $t('Notes')), notes))
  const two = (n) => String(n).padStart(2, '0')
  const tick = () => {
    const ms = (pausedAt || Date.now()) - restart - paused
    const s = Math.max(0, Math.floor(ms / 1000))
    timer.textContent = `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)}:` : ''}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`
    pause.textContent = pausedAt ? $t('Resume') : $t('Pause')
    clock.textContent = new Date().toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
  }
  const timerId = setInterval(tick, 1000)
  const fit = (host, id, steps = [], done = 0) => {
    if (!id) { host.replaceChildren(el('p', { class: 'presenter-end' }, $t('End of the presentation'))); return }
    const box = host.getBoundingClientRect()
    const k = Math.max(0.1, Math.min(box.width / WIDTH, box.height / HEIGHT))
    host.replaceChildren(scaled(showSteps(renderSlide(v.ydoc, id), steps, done), k))
  }
  const draw = () => {
    const { i, done, steps } = current()
    fit(now, ids[i], steps, done)
    fit(next, ids[i + 1])
    notes.textContent = readSlide(v.ydoc, ids[i])?.notes || $t('No notes for this slide.')
    notes.classList.toggle('empty', !readSlide(v.ydoc, ids[i])?.notes)
    count.textContent = $t('Slide {i} of {idsCount}{isDone, select, true {, {stepsCount, plural, one {# more click} other {# more clicks}} here} other {}}', { i: i + 1, idsCount: ids.length, stepsCount: done < steps.length ? steps.length - done : '', isDone: done < steps.length })
    tick()
  }
  const onResize = () => draw()
  window.addEventListener('resize', onResize)
  return {
    node,
    draw: () => requestAnimationFrame(draw),
    remove () { clearInterval(timerId); window.removeEventListener('resize', onResize); node.remove() }
  }
}
