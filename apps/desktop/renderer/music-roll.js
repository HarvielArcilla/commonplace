// commonMusic's note editor: a piano on its side, notes along the beats, and
// how hard each is played underneath. A click adds a note, a drag moves or
// stretches one, and dragging over an empty place picks several.

import { $t } from '@commonplace/words'
import { BAR, BEAT, TPQ, GRIDS, gridOf, snap, snapDown } from '@commonplace/music/time'
import { addNotes, setNotes, removeNotes, setClip } from '@commonplace/music/model'
import { isBlack, noteName, inScale, chordName, quantize, humanize, transpose, legato, backwards, arpeggio, toScale } from '@commonplace/music/theory'
import { el, openMenu, svg } from './ui.js'
import { icons } from './icons.js'

const KEYS = 58
const HARD = 58 // how hard, at the bottom

export function createRoll (v) {
  const canvas = el('canvas', { class: 'mu-roll', tabindex: '0', 'aria-label': $t('Notes') })
  const root = el('div', { class: 'mu-roll-box' }, canvas)
  const picked = new Set()
  const s = { clip: null, k: 0.11, x: 0, y: 0, tall: 13, grid: TPQ / 4, last: TPQ / 2, box: null, hover: null }
  const c = canvas.getContext('2d')

  const clip = () => (s.clip ? v.clip(s.clip)?.clip : null)
  const body = () => { const now = clip(); return now ? (now.every || now.length + now.from) : 0 }
  const step = () => gridOf(v.song, s.grid)
  const h = () => canvas.clientHeight - HARD
  const xOf = (t) => KEYS + t * s.k - s.x
  const yOf = (pitch) => (127 - pitch) * s.tall - s.y
  const at = (e) => { const r = canvas.getBoundingClientRect(); return { px: e.clientX - r.left, py: e.clientY - r.top, t: (e.clientX - r.left - KEYS + s.x) / s.k, pitch: 127 - Math.floor((e.clientY - r.top + s.y) / s.tall) } }

  // Shows a clip, from where its notes are.
  function show (id) {
    if (s.clip === id) return draw()
    s.clip = id
    picked.clear()
    const now = clip()
    if (!now) return
    s.k = Math.max(0.03, Math.min(0.35, (canvas.clientWidth - KEYS - 20) / Math.max(BAR(v.song), Math.min(body(), BAR(v.song) * 4))))
    s.x = 0
    const pitches = now.notes.map((n) => n.pitch)
    const middle = pitches.length ? (Math.min(...pitches) + Math.max(...pitches)) / 2 : 60
    s.y = (127 - middle) * s.tall - h() / 2
    bound()
    draw()
  }
  function bound () { s.y = Math.max(0, Math.min(128 * s.tall - h(), s.y)); s.x = Math.max(0, Math.min(Math.max(0, (body() + BAR(v.song)) * s.k - canvas.clientWidth + KEYS), s.x)) }

  function draw () {
    const now = clip()
    const [w, high] = [root.clientWidth, root.clientHeight]
    if (!now || w < 20) return
    const dpr = window.devicePixelRatio || 1
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(high * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(high * dpr); canvas.style.width = `${w}px`; canvas.style.height = `${high}px` }
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    const look = getComputedStyle(root)
    const [ink, desk, paper, faint, rule] = ['--ink', '--desk', '--paper', '--ink-faint', '--rule'].map((n) => look.getPropertyValue(n))
    const color = v.clip(s.clip).track.color
    c.fillStyle = desk
    c.fillRect(0, 0, w, high)
    // The rows: the scale's notes lighter.
    const [top, bottom] = [127 - Math.floor(s.y / s.tall), 127 - Math.floor((s.y + h()) / s.tall)]
    for (let p = Math.min(127, top); p >= Math.max(0, bottom); p--) {
      const y = yOf(p)
      if (inScale(p, v.song.key, v.song.scale)) { c.globalAlpha = 0.045; c.fillStyle = ink; c.fillRect(KEYS, y, w, s.tall) }
      c.globalAlpha = p % 12 === v.song.key ? 0.16 : 0.05
      c.fillStyle = ink
      c.fillRect(KEYS, y + s.tall - 1, w, 1)
    }
    // The beats.
    const [bar, beat, g] = [BAR(v.song), BEAT(v.song), step()]
    const fine = g && g * s.k > 7 ? g : beat * s.k > 7 ? beat : bar
    const shift = now.start % bar
    for (let t = Math.floor(s.x / s.k / fine) * fine; xOf(t) < w; t += fine) {
      const on = Math.round(t + (now.every ? 0 : shift - now.from))
      c.globalAlpha = on % bar === 0 ? 0.28 : on % beat === 0 ? 0.13 : 0.055
      c.fillRect(Math.round(xOf(t)), 0, 1, high)
    }
    // What isn't heard: past the end, or cut off the beginning.
    c.globalAlpha = 0.35
    c.fillStyle = '#000'
    const [a, b] = now.every ? [0, now.every] : [now.from, now.from + now.length]
    if (xOf(a) > KEYS) c.fillRect(KEYS, 0, xOf(a) - KEYS, high)
    if (xOf(b) < w) c.fillRect(Math.max(KEYS, xOf(b)), 0, w, high)
    // Other people's places in it.
    for (const o of v.others.values()) if (o.clip === s.clip && o.at != null) { c.globalAlpha = 0.9; c.fillStyle = o.color; c.fillRect(xOf(o.at), 0, 1.5, h()) }

    for (const n of now.notes) {
      const [x, y, wide] = [xOf(n.at), yOf(n.pitch), Math.max(3, n.length * s.k - 1)]
      if (x > w || x + wide < KEYS) continue
      const on = picked.has(n.id)
      if (y > -s.tall && y < h()) {
        c.globalAlpha = 0.4 + (n.velocity / 127) * 0.6
        c.fillStyle = on ? ink : color
        c.beginPath(); c.roundRect(x, y + 1, wide, s.tall - 2, 2.5); c.fill()
        if (wide > 26 && s.tall > 11) { c.globalAlpha = 0.85; c.fillStyle = '#10110f'; c.font = '9.5px Inter, sans-serif'; c.fillText(noteName(n.pitch), x + 4, y + s.tall - 3.5) }
      }
      const tall = (n.velocity / 127) * (HARD - 12)
      c.globalAlpha = on ? 1 : 0.75
      c.fillStyle = on ? ink : color
      c.fillRect(x, high - tall, 2, tall)
      c.beginPath(); c.arc(x + 1, high - tall, 3, 0, 7); c.fill()
    }
    c.globalAlpha = 1
    c.fillStyle = rule
    c.fillRect(0, h(), w, 1)
    // The keys.
    c.fillStyle = paper
    c.fillRect(0, 0, KEYS, high)
    for (let p = Math.min(127, top); p >= Math.max(0, bottom); p--) {
      const y = yOf(p)
      const line = p % 12 === 0 || p % 12 === 5 // (between B and C, and E and F)
      c.fillStyle = s.held === p && !isBlack(p) ? color : '#d9d7d1'
      c.fillRect(0, y, KEYS - 4, s.tall - (line ? 1 : 0))
      if (isBlack(p)) { c.fillStyle = s.held === p ? color : '#101011'; c.fillRect(0, y, KEYS * 0.6, s.tall); c.fillStyle = '#a5a39d'; c.fillRect(KEYS * 0.6, y + s.tall / 2, KEYS * 0.4 - 4, 1) }
      if (p % 12 === 0 || s.hover === p) { c.fillStyle = isBlack(p) ? '#d9d7d1' : '#3a3936'; c.font = '9.5px Inter, sans-serif'; c.fillText(noteName(p), isBlack(p) ? 6 : KEYS - 27, y + s.tall - 3.5) }
    }
    c.fillStyle = paper
    c.fillRect(0, h() + 1, KEYS, HARD)
    c.fillStyle = faint
    c.font = '11px Inter, sans-serif'
    c.fillText($t('Velocity'), 6, h() + 16)
    if (s.box) { c.strokeStyle = ink; c.lineWidth = 1; c.globalAlpha = 0.8; c.strokeRect(s.box[0], s.box[1], s.box[2] - s.box[0], s.box[3] - s.box[1]); c.globalAlpha = 1 }
    if (v.playing) { const t = v.engine.at() - now.start + now.from; if (t >= 0 && t < now.length + now.from) { c.fillStyle = '#ff6b57'; c.fillRect(xOf(now.every ? t % now.every : t), 0, 1.5, high) } }
    tell()
  }

  const over = (p) => clip().notes.findLast((n) => p.pitch === n.pitch && p.t >= n.at - 3 / s.k && p.t <= n.at + Math.max(n.length, 5 / s.k))

  // ---- by hand ----------------------------------------------------------------------------------------------

  let letGo = () => {}
  const hear = (pitch, velocity = 0.75) => { letGo(); letGo = v.playing ? () => {} : v.engine.press(v.clip(s.clip).track.id, pitch, velocity) }
  canvas.addEventListener('pointerdown', (e) => {
    const now = clip()
    if (!now || e.button === 1) return
    canvas.focus({ preventScroll: true })
    const p = at(e)
    if (p.px < KEYS) {
      if (p.py > h()) return
      canvas.setPointerCapture(e.pointerId)
      const down = (pitch) => { if (s.held === pitch) return; s.held = pitch; hear(pitch, 0.35 + Math.min(1, p.px / KEYS) * 0.6); draw() }
      down(p.pitch)
      const move = (m) => down(at(m).pitch)
      canvas.addEventListener('pointermove', move)
      canvas.addEventListener('lostpointercapture', () => { canvas.removeEventListener('pointermove', move); s.held = null; letGo(); draw() }, { once: true })
      return
    }
    if (v.ro) return
    const hard = p.py > h()
    const on = hard ? null : over(p)
    if (e.button === 2) { if (on) { v.step(); const ids = picked.has(on.id) ? [...picked] : [on.id]; removeNotes(v.ydoc, s.clip, ids); ids.forEach((id) => picked.delete(id)) } return }
    canvas.setPointerCapture(e.pointerId)
    let move = null
    let moved = false
    const g = (m) => (m.metaKey || m.ctrlKey ? 0 : step())
    if (hard) {
      // Drawn along: each note gets as hard as the line is high there.
      v.step()
      const chosen = picked.size > 1 ? picked : null
      move = (m) => {
        const q = at(m)
        const velocity = Math.max(1, Math.min(127, Math.round(((canvas.clientHeight - q.py) / (HARD - 12)) * 127)))
        const notes = clip().notes.filter((n) => Math.abs(xOf(n.at) - q.px) < 6 && (!chosen || chosen.has(n.id)))
        if (notes.length) setNotes(v.ydoc, s.clip, notes.map((n) => ({ ...n, velocity })))
      }
      move(e)
    } else if (e.shiftKey && !on) {
      const were = new Set(picked)
      move = (m) => {
        const q = at(m)
        s.box = [Math.min(p.px, q.px), Math.min(p.py, q.py), Math.max(p.px, q.px), Math.max(p.py, q.py)]
        const [t0, t1] = [p.t, q.t].sort((a, b) => a - b)
        const [p0, p1] = [p.pitch, q.pitch].sort((a, b) => a - b)
        picked.clear()
        for (const id of were) picked.add(id)
        for (const n of clip().notes) if (n.at < t1 && n.at + n.length > t0 && n.pitch >= p0 && n.pitch <= p1) picked.add(n.id)
        draw()
      }
    } else {
      let id = on?.id
      if (on && e.shiftKey) { picked.has(id) ? picked.delete(id) : picked.add(id); draw(); return }
      let ends = on && p.t > on.at + on.length - Math.min(8 / s.k, on.length / 3)
      if (!on) {
        if (p.t < 0) return
        v.step()
        ;[id] = addNotes(v.ydoc, s.clip, [{ at: snapDown(p.t, step()), length: s.last, pitch: p.pitch, velocity: 100 }])
        const right = snapDown(p.t, step()) + s.last
        if (!now.every && right > now.from + now.length) setClip(v.ydoc, s.clip, { length: Math.ceil((right - now.from) / BEAT(v.song)) * BEAT(v.song) })
        picked.clear()
        ends = false
        moved = true
      }
      if (!picked.has(id)) { picked.clear(); picked.add(id) }
      hear(p.pitch)
      const were = clip().notes.filter((n) => picked.has(n.id))
      const held = were.find((n) => n.id === id)
      let last = ''
      move = (m) => {
        const q = at(m)
        if (!moved && Math.hypot(q.px - p.px, q.py - p.py) < 4) return
        if (!moved) { moved = true; v.step(); if (m.altKey && !ends) addNotes(v.ydoc, s.clip, were.map(({ id: _was, ...n }) => n)) }
        let next = null
        if (ends) {
          const length = Math.max(g(m) || 10, snap(held.at + held.length + q.t - p.t, g(m)) - held.at)
          next = were.map((n) => ({ ...n, length: Math.max(10, n.length + length - held.length) }))
          s.last = length
        } else {
          const by = Math.max(-Math.min(...were.map((n) => n.at)), snap(held.at + q.t - p.t, g(m)) - held.at)
          const up = Math.max(-Math.min(...were.map((n) => n.pitch)), Math.min(127 - Math.max(...were.map((n) => n.pitch)), q.pitch - p.pitch))
          next = were.map((n) => ({ ...n, at: n.at + by, pitch: n.pitch + up }))
        }
        const sig = JSON.stringify(next.map((n) => [n.at, n.pitch, n.length]))
        if (sig === last) return
        const pitch = next.find((n) => n.id === id).pitch
        if (pitch !== (s.heard ?? held.pitch)) { s.heard = pitch; hear(pitch) }
        last = sig
        setNotes(v.ydoc, s.clip, next)
      }
    }
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('lostpointercapture', () => {
      canvas.removeEventListener('pointermove', move)
      letGo()
      s.heard = null
      if (!moved && on) { s.last = on.length; if (picked.size > 1) { picked.clear(); picked.add(on.id) } }
      s.box = null
      v.step()
      draw()
    }, { once: true })
    draw()
  })
  canvas.addEventListener('contextmenu', (e) => e.preventDefault())
  canvas.addEventListener('pointermove', (e) => {
    const p = at(e)
    const on = p.px > KEYS && p.py < h() && clip() ? over(p) : null
    canvas.style.cursor = p.px < KEYS ? 'pointer' : p.py > h() ? 'ns-resize' : on ? (p.t > on.at + on.length - Math.min(8 / s.k, on.length / 3) ? 'ew-resize' : 'grab') : v.ro ? 'default' : 'crosshair'
    if (s.hover !== p.pitch) { s.hover = p.pitch; if (!e.buttons) draw() }
    v.here(s.clip, Math.round(p.t))
  })
  canvas.addEventListener('pointerleave', () => { s.hover = null; v.here(s.clip, null); draw() })
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault()
    if (e.ctrlKey || e.metaKey) { const p = at(e); s.k = Math.max(0.02, Math.min(1.5, s.k * Math.exp(-e.deltaY * 0.004))); s.x = p.t * s.k - (p.px - KEYS) } else if (e.shiftKey) s.x += e.deltaY; else { s.x += e.deltaX; s.y += e.deltaY }
    bound()
    draw()
  }, { passive: false })

  const chosen = () => { const all = clip()?.notes || []; const some = all.filter((n) => picked.has(n.id)); return some.length ? some : all }
  // Changes what's picked, or all of it when nothing is.
  function change (fn, anew = false) {
    const were = chosen()
    if (!were.length || v.ro) return
    v.step()
    v.ydoc.transact(() => {
      if (anew) { removeNotes(v.ydoc, s.clip, were.map((n) => n.id)); picked.clear(); for (const id of addNotes(v.ydoc, s.clip, fn(were))) picked.add(id) } else setNotes(v.ydoc, s.clip, fn(were))
    })
    v.step()
  }
  canvas.addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey
    const g = step() || 10
    const arrows = { ArrowUp: () => change((l) => transpose(l, e.shiftKey ? 12 : 1)), ArrowDown: () => change((l) => transpose(l, e.shiftKey ? -12 : -1)), ArrowLeft: () => change((l) => l.map((n) => ({ ...n, at: Math.max(0, n.at - g) }))), ArrowRight: () => change((l) => l.map((n) => ({ ...n, at: n.at + g }))) }
    const does = mod
      ? { a: () => { for (const n of clip().notes) picked.add(n.id); draw() }, c: copy, x: () => { copy(); take() }, v: paste, d: () => { copy(); paste() } }[e.key.toLowerCase()]
      : { Delete: take, Backspace: take, Escape: () => { if (!picked.size) return false; picked.clear(); draw() }, q: () => change((l) => quantize(l, step() || TPQ / 4)), ...(picked.size ? arrows : {}) }[e.key]
    if (!does || does() === false) return
    e.preventDefault()
    e.stopPropagation()
  })
  const take = () => { if (!picked.size) return false; if (v.ro) return; v.step(); removeNotes(v.ydoc, s.clip, [...picked]); picked.clear(); draw() }
  let copied = []
  const copy = () => { copied = (clip()?.notes || []).filter((n) => picked.has(n.id)).map(({ id: _was, ...n }) => n) }
  const paste = () => {
    if (!copied.length || v.ro) return
    const [a, b] = [Math.min(...copied.map((n) => n.at)), Math.max(...copied.map((n) => n.at + n.length))]
    const by = snap(b - a, step() || 1) || step() || 1
    copied = copied.map((n) => ({ ...n, at: n.at + by }))
    v.step()
    picked.clear()
    for (const id of addNotes(v.ydoc, s.clip, copied)) picked.add(id)
    draw()
  }

  // ---- its tools --------------------------------------------------------------------------------------------------

  const said = el('span', { class: 'mu-said' })
  const tell = () => { const now = clip(); const some = now.notes.filter((n) => picked.has(n.id)); const chord = chordName(some.map((n) => n.pitch)); said.textContent = some.length ? [`${some.length} picked`, chord].filter(Boolean).join(' · ') : $t('{n, plural, one {# note} other {# notes}}', { n: now.notes.length }) }
  const grid = el('select', { class: 'tool-select', 'aria-label': $t('Grid'), title: $t('Snap notes to this grid'), onchange: () => { s.grid = grid.value === 'bar' ? 'bar' : Number(grid.value); draw() } }, ...GRIDS.map(([value, name]) => el('option', { value: String(value), selected: value === s.grid ? '' : null }, name)))
  const more = el('button', { type: 'button', class: 'btn', onclick: () => openMenu(more, [
    { label: $t('Quantize'), hint: 'Q', onSelect: () => change((l) => quantize(l, step() || TPQ / 4)) },
    { label: $t('Quantize 50%'), onSelect: () => change((l) => quantize(l, step() || TPQ / 4, { strength: 0.5 })) },
    { label: $t('Quantize lengths too'), onSelect: () => change((l) => quantize(l, step() || TPQ / 4, { ends: true })) },
    { label: $t('Humanize'), onSelect: () => change((l) => humanize(l)) },
    { sep: true },
    { label: $t('Fit to scale'), onSelect: () => change((l) => l.map((n) => ({ ...n, pitch: toScale(n.pitch, v.song.key, v.song.scale) }))) },
    { label: $t('Up one octave'), hint: $t('Shift ↑'), onSelect: () => change((l) => transpose(l, 12)) },
    { label: $t('Down one octave'), hint: $t('Shift ↓'), onSelect: () => change((l) => transpose(l, -12)) },
    { sep: true },
    { label: $t('Legato'), onSelect: () => change(legato) },
    { label: $t('Reverse'), onSelect: () => change(backwards) },
    { label: $t('Arpeggio, up'), hint: $t('Arpeggio'), onSelect: () => change((l) => arpeggio(l, step() || TPQ / 4), true) },
    { label: $t('Arpeggio, up and down'), onSelect: () => change((l) => arpeggio(l, step() || TPQ / 4, 'both'), true) },
    { sep: true },
    { label: $t('Double speed'), onSelect: () => change((l) => l.map((n) => ({ ...n, at: n.at / 2, length: Math.max(1, n.length / 2) }))) },
    { label: $t('Half speed'), onSelect: () => change((l) => l.map((n) => ({ ...n, at: n.at * 2, length: n.length * 2 }))) }
  ], { label: $t('Notes') }) }, $t('Edit notes'), svg(icons.chevron))
  new ResizeObserver(() => { bound(); draw() }).observe(root)

  return { root, show, draw, tools: () => { grid.disabled = more.disabled = v.ro; return [said, grid, more] }, get clip () { return s.clip }, focus: () => canvas.focus({ preventScroll: true }), change }
}
