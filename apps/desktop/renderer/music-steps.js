// commonMusic's drum editor: a row for each drum, a box for each step. A
// click puts one in or takes it out, and dragging does the same along the
// way. Up or down on one makes it louder or quieter.

import { $t } from '@commonplace/words'
import { BAR, BEAT, TPQ } from '@commonplace/music/time'
import { DRUMS, drumOf } from '@commonplace/music/theory'
import { toggleStep, setNotes, setClip, removeNotes, addNotes } from '@commonplace/music/model'
import { PATTERNS, lengthOf } from '@commonplace/music/patterns'
import { el, openMenu, svg } from './ui.js'
import { icons } from './icons.js'

const FINE = [[TPQ / 2, '1/8'], [TPQ / 4, '1/16'], [TPQ / 6, '1/16 triplet'], [TPQ / 8, '1/32']]

export function createSteps (v) {
  const grid = el('div', { class: 'mu-steps', role: 'grid', 'aria-label': $t('Drum steps') })
  const root = el('div', { class: 'mu-steps-box' }, grid)
  let [id, each, sig, cells] = [null, TPQ / 4, '', new Map()]
  const clip = () => (id ? v.clip(id)?.clip : null)
  const body = () => { const c = clip(); return c.every || c.from + c.length }

  function draw () {
    const c = clip()
    if (!c) return
    const n = Math.min(256, Math.round(body() / each))
    const beat = Math.round(BEAT(v.song) / each)
    const now = `${id}|${n}|${each}|${beat}|${v.ro}`
    if (now !== sig) {
      sig = now
      cells = new Map()
      grid.style.setProperty('--n', String(n))
      grid.replaceChildren(...DRUMS.map(([pitch, name], r) => el('div', { class: 'mu-steps-row', role: 'row' },
        el('button', { type: 'button', class: 'mu-drum', onpointerdown: () => v.engine.press(v.clip(id).track.id, pitch, 0.8) }, name),
        ...Array.from({ length: n }, (_, i) => {
          const cell = el('button', { type: 'button', class: `mu-step${Math.floor(i / beat) % 2 ? ' odd' : ''}`, role: 'gridcell', tabindex: r === 0 && i === 0 ? '0' : '-1', 'aria-pressed': 'false', 'aria-label': $t('{name}, step {i}', { name, i: i + 1 }), disabled: v.ro || null, 'data-at': `${r}.${i}` }, el('i'))
          cells.set(`${pitch}|${i}`, cell)
          return cell
        }))))
    }
    const on = new Map()
    for (const x of c.notes) { const i = Math.round(x.at / each); if (Math.abs(x.at - i * each) < each / 2.1) on.set(`${drumOf(x.pitch)}|${i}`, x) }
    for (const [key, cell] of cells) {
      const x = on.get(key)
      cell.setAttribute('aria-pressed', String(Boolean(x)))
      cell.style.setProperty('--hard', x ? String(x.velocity / 127) : '0')
    }
    light()
  }

  // The step that's playing.
  let lit = -1
  function light () {
    const c = clip()
    let i = -1
    if (c && v.playing) { const t = v.engine.at() - c.start; if (t >= 0 && t < c.length) i = Math.floor(((t + c.from) % body()) / each) }
    if (i === lit) return
    for (const [pitch] of DRUMS) { cells.get(`${pitch}|${lit}`)?.classList.remove('now'); cells.get(`${pitch}|${i}`)?.classList.add('now') }
    lit = i
  }

  const whatIs = (node) => { const [r, i] = node.dataset.at.split('.').map(Number); return { pitch: DRUMS[r][0], at: i * each, node } }
  grid.addEventListener('pointerdown', (e) => {
    const cell = e.target.closest('.mu-step')
    if (!cell || v.ro || e.button !== 0) return
    e.preventDefault()
    cell.focus()
    const first = whatIs(cell)
    const was = clip().notes.find((x) => drumOf(x.pitch) === first.pitch && Math.abs(x.at - first.at) < each / 2)
    v.step()
    if (!was) { toggleStep(v.ydoc, id, first.at, first.pitch, true); if (!v.playing) v.engine.press(v.clip(id).track.id, first.pitch, 0.8) }
    let how = null
    let last = cell
    const move = (m) => {
      const [dx, dy] = [m.clientX - e.clientX, m.clientY - e.clientY]
      if (!how && Math.max(Math.abs(dx), Math.abs(dy)) > 6) how = Math.abs(dy) > Math.abs(dx) ? 'hard' : 'along'
      if (how === 'hard') {
        const x = clip().notes.find((n) => drumOf(n.pitch) === first.pitch && Math.abs(n.at - first.at) < each / 2)
        if (x) setNotes(v.ydoc, id, [{ ...x, velocity: Math.max(8, Math.min(127, Math.round((was?.velocity || 100) - dy))) }])
      }
      if (how === 'along') {
        const under = document.elementFromPoint(m.clientX, e.clientY)?.closest('.mu-step')
        if (under && under !== last && grid.contains(under)) { last = under; const w = whatIs(under); toggleStep(v.ydoc, id, w.at, first.pitch, !was); if (was) toggleStep(v.ydoc, id, first.at, first.pitch, false) }
      }
    }
    const up = () => { window.removeEventListener('pointermove', move); if (was && !how) toggleStep(v.ydoc, id, first.at, first.pitch, false); v.step() }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up, { once: true })
  })
  grid.addEventListener('keydown', (e) => {
    const cell = e.target.closest('.mu-step')
    if (!cell) return
    const [r, i] = cell.dataset.at.split('.').map(Number)
    const [dr, di] = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key] || []
    if (dr != null) { e.preventDefault(); e.stopPropagation(); grid.querySelector(`[data-at="${r + dr}.${i + di}"]`)?.focus() }
    if ((e.key === 'Enter' || e.key === ' ') && !v.ro) { e.preventDefault(); e.stopPropagation(); v.step(); const w = whatIs(cell); toggleStep(v.ydoc, id, w.at, w.pitch, cell.getAttribute('aria-pressed') !== 'true') }
  })

  // ---- its tools ---------------------------------------------------------------------------------------------

  const fine = el('select', { class: 'tool-select', 'aria-label': $t('Steps'), title: $t('Length of each step'), onchange: () => { each = Number(fine.value); draw() } }, ...FINE.map(([value, name]) => el('option', { value: String(value), selected: value === each ? '' : null }, name)))
  const bars = el('select', { class: 'tool-select', 'aria-label': $t('Length'), title: $t('Pattern length before it repeats'), onchange: () => {
    const c = clip()
    const n = Number(bars.value) * BAR(v.song)
    v.step()
    setClip(v.ydoc, id, { every: n < c.length ? n : null, ...(n > c.length ? { length: n } : {}), from: null })
  } }, ...[1, 2, 4, 8].map((n) => el('option', { value: String(n) }, $t('{n, plural, one {# bar} other {# bars}}', { n }))))
  const start = el('button', { type: 'button', class: 'btn', onclick: () => openMenu(start, [
    ...PATTERNS.filter((p) => p.kind === 'drums').map((p) => ({ label: p.name, onSelect: () => { v.step(); const c = clip(); v.ydoc.transact(() => { removeNotes(v.ydoc, id, c.notes.map((x) => x.id)); addNotes(v.ydoc, id, p.notes()); const every = lengthOf(p); setClip(v.ydoc, id, { every: every < c.length ? every : null, from: null, ...(every > c.length ? { length: every } : {}) }) }); v.step() } })),
    { sep: true },
    { label: $t('Clear all steps'), onSelect: () => { v.step(); removeNotes(v.ydoc, id, clip().notes.map((x) => x.id)) } }
  ], { label: $t('Patterns') }) }, $t('Presets'), svg(icons.chevron))
  return {
    root,
    show (next) { id = next; draw() },
    draw,
    light,
    tools: () => { bars.value = String(Math.round(body() / BAR(v.song))); fine.disabled = bars.disabled = start.disabled = v.ro; return [fine, bars, start] },
    focus: () => grid.querySelector('.mu-step')?.focus({ preventScroll: true })
  }
}
