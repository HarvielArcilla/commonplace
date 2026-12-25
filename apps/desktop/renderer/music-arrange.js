// commonMusic's arrangement: the tracks down the side, their clips along the
// bars, the ruler with its marks and loop, and curves drawn over a track.

import { $t } from '@commonplace/words'
import { BAR, BEAT, snap, snapDown } from '@commonplace/music/time'
import { playedNotes, addClip, copyClip, removeClip, setClip, setTrack, trimClip, moveTrack, setSong, setMark, setTempoAt, setCurvePoint, CURVE_OF, valueAt, gainOf } from '@commonplace/music/model'
import { el, svg, openMenu, promptText } from './ui.js'
import { icons } from './icons.js'

export const HEAD = 208 // the tracks' names
const MARGIN = 4 // of a clip in its track
export const FOR = 'application/x-commonplace-music' // dragged from the library

// v: the studio (music-view.js).
export function createArrange (v) {
  const inner = el('div', { class: 'mu-inner' })
  const ruler = el('div', { class: 'mu-ruler' })
  const numbers = el('canvas', { class: 'mu-numbers' })
  const loop = el('div', { class: 'mu-loop' }, el('i', { class: 'in' }), el('i', { class: 'out' }))
  const marks = el('div', { class: 'mu-marks' })
  const corner = el('div', { class: 'mu-corner' }, v.addButton())
  ruler.append(corner, el('div', { class: 'mu-ruler-lane' }, loop, numbers, marks))
  const rows = el('div', { class: 'mu-rows' })
  const lines = el('canvas', { class: 'mu-lines', 'aria-hidden': 'true' })
  const head = el('div', { class: 'mu-head', 'aria-hidden': 'true' })
  const drop = el('div', { class: 'mu-drop', hidden: '' })
  const empty = el('div', { class: 'mu-empty' })
  inner.append(ruler, lines, rows, empty, head, drop)
  const root = el('div', { class: 'mu-arrange', tabindex: '0', 'aria-label': $t('Arrangement') }, inner)
  const kept = new Map() // track -> its nodes
  let k = v.zoom // pixels a tick

  const x = (t) => t * k
  const tickAt = (e) => (e.clientX - inner.getBoundingClientRect().left - HEAD) / k
  const grid = () => { const [bar, beat] = [BAR(v.song), BEAT(v.song)]; return !v.snapping ? 0 : x(beat / 4) > 13 ? beat / 4 : x(beat) > 11 ? beat : bar }
  const trackAt = (e) => { const y = e.clientY - rows.getBoundingClientRect().top; const i = Math.floor(y / v.tall); return y < 0 ? null : v.song.tracks[i] || null }

  // ---- drawing ------------------------------------------------------------------------------------------

  function draw () {
    k = v.zoom
    const end = Math.max(v.song.end + BAR(v.song) * 8, (root.clientWidth - HEAD) / k, BAR(v.song) * 32)
    inner.style.width = `${HEAD + x(end)}px`
    inner.style.setProperty('--tall', `${v.tall}px`)
    drawLines()
    const seen = new Set()
    v.song.tracks.forEach((t, i) => {
      seen.add(t.id)
      if (!kept.has(t.id)) kept.set(t.id, makeRow(t.id))
      const row = kept.get(t.id)
      if (rows.children[i] !== row.node) rows.insertBefore(row.node, rows.children[i] || null)
      row.draw(t)
    })
    for (const [id, row] of kept) if (!seen.has(id)) { row.node.remove(); kept.delete(id) }
    empty.hidden = v.song.tracks.length > 0
    if (!v.song.tracks.length && empty.dataset.ro !== String(v.ro)) { empty.dataset.ro = String(v.ro); empty.replaceChildren(...v.welcome()) }
    loop.classList.toggle('on', v.song.loop)
    loop.style.left = `${x(v.song.loopFrom)}px`
    loop.style.width = `${x(v.song.loopTo - v.song.loopFrom)}px`
    marks.replaceChildren(
      ...v.song.marks.map((m) => el('button', { type: 'button', class: 'mu-mark', style: `left:${x(m.at)}px`, title: $t('Double-click to rename'), onpointerdown: (e) => e.stopPropagation(), onclick: () => v.go(m.at), ondblclick: () => markAt(m.at, m.name) }, m.name)),
      ...v.song.tempos.map((c) => el('button', { type: 'button', class: 'mu-mark tempo', style: `left:${x(c.at)}px`, title: $t('Tempo change. Double-click to edit.'), onpointerdown: (e) => e.stopPropagation(), onclick: () => v.go(c.at), ondblclick: () => tempoAt(c.at) }, `♩ ${c.bpm}`)),
      ...v.talk.pins((t) => `${x(t)}px`))
    place()
  }

  // The bars: only what's on screen is drawn.
  function drawLines () {
    const [w, h] = [root.clientWidth - HEAD, Math.max(root.clientHeight, inner.scrollHeight)]
    if (w < 10) return
    const dpr = window.devicePixelRatio || 1
    const look = getComputedStyle(root)
    const at = root.scrollLeft
    const [bar, beat] = [BAR(v.song), BEAT(v.song)]
    const every = [1, 2, 4, 8, 16, 32, 64].find((n) => x(bar) * n > 46) || 128
    for (const [canvas, tall] of [[lines, root.clientHeight], [numbers, 26]]) {
      canvas.width = w * dpr
      canvas.height = tall * dpr
      canvas.style.width = `${w}px`
      canvas.style.height = `${tall}px`
      canvas.style.transform = canvas === lines ? `translate(${at}px, ${root.scrollTop}px)` : `translateX(${at}px)`
      const c = canvas.getContext('2d')
      c.scale(dpr, dpr)
      c.font = '10.5px Inter, sans-serif'
      const step = x(beat) > 9 ? beat : bar
      for (let t = Math.floor(at / k / step) * step; x(t) < at + w; t += step) {
        const isBar = Math.abs(t % bar) < 0.5
        const n = Math.round(t / bar)
        const p = Math.round(x(t) - at) + 0.5
        if (canvas === lines) {
          c.strokeStyle = look.getPropertyValue('--ink')
          c.globalAlpha = isBar ? (n % every === 0 ? 0.13 : 0.075) : 0.03
          c.beginPath(); c.moveTo(p, 0); c.lineTo(p, h); c.stroke()
        } else if (isBar && n % every === 0) {
          c.globalAlpha = 1
          c.fillStyle = look.getPropertyValue('--ink-faint')
          c.fillText(String(n + 1), p + 5, 11)
          c.fillRect(p - 0.5, 2, 1, 11)
        }
      }
    }
  }

  function place () {
    const at = x(v.playing ? v.engine.at() : v.at)
    head.style.transform = `translateX(${HEAD + at}px)`
    // (It keeps up with what's playing.)
    if (v.playing && v.following) {
      const [from, wide] = [root.scrollLeft, root.clientWidth - HEAD]
      if (at < from || at > from + wide - 30) root.scrollLeft = Math.max(0, at - 40)
    }
  }

  // ---- a track ----------------------------------------------------------------------------------------------

  function makeRow (id) {
    const get = () => v.song.tracks.find((t) => t.id === id)
    const name = el('input', { type: 'text', class: 'mu-name', 'aria-label': $t('Track name'), spellcheck: 'false', onchange: () => setTrack(v.ydoc, id, { name: name.value.trim() || null }), onkeydown: (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') name.blur() } })
    const toggle = (what, label, letter) => el('button', { type: 'button', class: `mu-toggle ${what}`, title: label, 'aria-label': label, 'aria-pressed': 'false', disabled: v.ro || null, onclick: (e) => { e.stopPropagation(); v.step(); setTrack(v.ydoc, id, { [what]: !get()[what] || null }) } }, letter)
    const [mute, solo] = [toggle('mute', $t('Mute'), 'M'), toggle('solo', $t('Solo (along with other soloed tracks)'), 'S')]
    const arm = el('button', { type: 'button', class: 'mu-toggle arm', title: $t('Arm for recording'), 'aria-label': $t('Arm for recording'), onclick: (e) => { e.stopPropagation(); v.arm(v.armed === id ? null : id) } }, '●')
    const icon = el('span', { class: 'mu-kind' })
    const volume = el('input', { type: 'range', class: 'mu-volume', min: '0', max: '1', step: '0.005', 'aria-label': $t('Volume'), oninput: () => setTrack(v.ydoc, id, { volume: v.fromFader(Number(volume.value)) }), ondblclick: () => setTrack(v.ydoc, id, { volume: 0 }) })
    const meter = el('i', { class: 'mu-meter' })
    const side = el('div', { class: 'mu-side', draggable: v.ro ? null : 'true', onclick: () => v.pick({ track: id }), oncontextmenu: (e) => { e.preventDefault(); v.pick({ track: id }); v.trackMenu(e, get()) } },
      icon, el('div', { class: 'mu-side-top' }, name, mute, solo, arm), el('div', { class: 'mu-side-low' }, volume), meter)
    side.addEventListener('dragstart', (e) => { if (e.target !== side) return; e.dataTransfer.setData('application/x-commonplace-track', id); e.dataTransfer.effectAllowed = 'move' })
    side.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('application/x-commonplace-track')) { e.preventDefault(); const r = side.getBoundingClientRect(); side.dataset.drop = e.clientY < r.top + r.height / 2 ? 'above' : 'below' } })
    side.addEventListener('dragleave', () => { delete side.dataset.drop })
    side.addEventListener('drop', (e) => {
      const from = e.dataTransfer.getData('application/x-commonplace-track')
      const below = side.dataset.drop === 'below'
      delete side.dataset.drop
      if (!from || from === id) return
      e.preventDefault()
      const list = v.song.tracks
      const to = below ? list[list.findIndex((t) => t.id === id) + 1]?.id || null : id
      if (to !== from) { v.step(); moveTrack(v.ydoc, from, to) }
    })
    const lane = el('div', { class: 'mu-lane' })
    const node = el('div', { class: 'mu-row' }, side, lane)
    const clips = new Map()
    const curve = createCurve(v, id, () => k)
    const row = {
      node,
      meter,
      draw (t) {
        node.style.setProperty('--c', t.color)
        node.classList.toggle('picked', v.picked.track === id)
        node.classList.toggle('quiet', !v.heard.has(id))
        if (document.activeElement !== name) name.value = t.name
        name.readOnly = v.ro
        const what = v.iconOf(t)
        if (icon.dataset.is !== what[0]) { icon.dataset.is = what[0]; icon.replaceChildren(svg(what[1])) }
        mute.setAttribute('aria-pressed', String(t.mute))
        solo.setAttribute('aria-pressed', String(t.solo))
        arm.setAttribute('aria-pressed', String(v.armed === id))
        arm.hidden = t.kind === 'bus' || v.ro
        const now = v.toFader(v.volumeOf(t))
        if (document.activeElement !== volume) volume.value = String(now)
        volume.style.setProperty('--to', `${now * 100}%`)
        volume.disabled = v.ro || Boolean(t.curves.volume)
        volume.title = t.curves.volume ? $t('Its volume is automated') : ''
        const seen = new Set()
        for (const c of t.clips) {
          seen.add(c.id)
          if (!clips.has(c.id)) { const made = makeClip(c.id); clips.set(c.id, made); lane.append(made.node) }
          clips.get(c.id).draw(c, t)
        }
        for (const [cid, c] of clips) if (!seen.has(cid)) { c.node.remove(); clips.delete(cid) }
        curve.draw(t, lane)
      },
      redraw (cid) { const t = get(); const c = t?.clips.find((x) => x.id === cid); if (c) clips.get(cid)?.draw(c, t) }
    }
    return row
  }

  // ---- a clip -------------------------------------------------------------------------------------------------

  function makeClip (id) {
    const canvas = el('canvas', { 'aria-hidden': 'true' })
    const label = el('span', { class: 'mu-clip-name' })
    const node = el('button', { type: 'button', class: 'mu-clip', 'data-clip': id }, canvas, label, el('i', { class: 'mu-end in' }), el('i', { class: 'mu-end out' }), el('i', { class: 'mu-again', title: $t('Drag to loop') }))
    node.addEventListener('pointerdown', (e) => grab(e, id, node))
    node.addEventListener('dblclick', (e) => { e.stopPropagation(); v.edit(id) })
    node.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); v.pick({ track: v.clip(id).track.id, clips: [id] }); v.edit(id) } })
    node.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!v.picked.clips.has(id)) v.pick({ track: v.clip(id).track.id, clips: [id] }); v.clipMenu(e, id) })
    let sig = ''
    return {
      node,
      draw (c, t) {
        const wide = Math.max(3, x(c.length) - 1)
        node.style.left = `${x(c.start)}px`
        node.style.width = `${wide}px`
        node.setAttribute('aria-pressed', String(v.picked.clips.has(id)))
        node.setAttribute('aria-label', $t('{name}, bar {start}', { name: c.name || t.name, start: Math.floor(c.start / BAR(v.song)) + 1 }))
        node.classList.toggle('muted', c.mute)
        node.classList.toggle('repeats', Boolean(c.every))
        node.classList.toggle('recorded', Boolean(c.source))
        c.color ? node.style.setProperty('--c', c.color) : node.style.removeProperty('--c')
        const who = v.others.get(id)
        node.style.outlineColor = who ? who.color : ''
        node.classList.toggle('theirs', Boolean(who))
        label.textContent = c.name || t.name
        // (Drawn again only when what's in it, or its size, isn't the same.)
        const f = c.source ? v.files.file(c.source) : null
        const now = c.source ? JSON.stringify([wide, v.tall, c.in, c.out, c.backwards, c.gain, c.fadeIn, c.fadeOut, f.state]) : JSON.stringify([wide, v.tall, c.from, c.every, c.notes])
        if (now === sig) return
        sig = now
        c.source ? drawWave(canvas, c, f, wide) : drawNotes(canvas, c, t, wide)
        node.classList.toggle('away', f?.state === 'away' || f?.state === 'broken')
        node.title = f?.state === 'away' ? $t('This recording isn’t on this computer yet.') : f?.state === 'broken' ? $t('This recording can’t be read.') : ''
      }
    }
  }

  function sized (canvas, wide) {
    const [w, h] = [Math.min(4000, wide), v.tall - MARGIN * 2 - 2]
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    canvas.style.width = `${wide}px`
    canvas.style.height = `${h}px`
    const c = canvas.getContext('2d')
    c.scale(canvas.width / wide, dpr)
    c.fillStyle = '#fff'
    return [c, h]
  }
  function drawNotes (canvas, clip, t, wide) {
    const [c, h] = sized(canvas, wide)
    const notes = playedNotes(clip)
    if (!notes.length) return
    let [lo, hi] = [127, 0]
    for (const n of notes) { lo = Math.min(lo, n.pitch); hi = Math.max(hi, n.pitch) }
    const span = Math.max(10, hi - lo + 2)
    const from = lo - (span - (hi - lo)) / 2
    const [top, tall] = [17, h - 20]
    const each = Math.max(1.5, Math.min(4, tall / span))
    for (const n of notes) {
      c.globalAlpha = 0.45 + (n.velocity / 127) * 0.55
      c.fillRect(x(n.at - clip.start), top + tall - ((n.pitch - from) / span) * tall - each, Math.max(1.5, t.kind === 'drums' ? 2 : x(n.length) - 0.7), each)
    }
    if (clip.every) { c.globalAlpha = 0.35; for (let at = clip.every - clip.from; at < clip.length; at += clip.every) c.fillRect(x(at), 0, 1, h) }
  }
  function drawWave (canvas, clip, f, wide) {
    const [c, h] = sized(canvas, wide)
    if (!f.peaks) return
    const { PEAKS } = v.files
    const [top, tall] = [16, h - 17]
    const mid = top + tall / 2
    const level = Math.min(2, gainOf(clip.gain))
    const [from, to] = [(clip.in / 1e6) * PEAKS, (clip.out / 1e6) * PEAKS]
    c.globalAlpha = 0.8
    c.beginPath()
    const each = Math.max(1, wide / 4000)
    for (let p = 0; p < wide; p += each) {
      const at = (n) => { const u = (p + n) / wide; return clip.backwards ? to - u * (to - from) : from + u * (to - from) }
      const [a, b] = [at(0), at(each)].sort((m, n) => m - n)
      let v1 = 0
      for (let i = Math.floor(a); i <= Math.min(Math.floor(b), Math.floor(a) + 400); i++) if (f.peaks[i] > v1) v1 = f.peaks[i]
      const us = (p / wide) * clip.lasts
      const fade = Math.min(1, clip.fadeIn ? us / clip.fadeIn : 1, clip.fadeOut ? (clip.lasts - us) / clip.fadeOut : 1)
      const r = Math.max(0.5, Math.min(tall / 2, v1 * level * fade * (tall / 2)))
      c.rect(p, mid - r, each, r * 2)
    }
    c.fill()
  }

  // Taken hold of: moved (Alt leaves a copy), an end pulled, or repeated.
  function grab (e, id, node) {
    if (e.button !== 0) return
    e.stopPropagation()
    root.focus({ preventScroll: true })
    const { clip, track } = v.clip(id)
    if (e.shiftKey || e.metaKey || e.ctrlKey) { const next = new Set(v.picked.clips); next.has(id) ? next.delete(id) : next.add(id); v.pick({ track: track.id, clips: [...next] }); return }
    if (!v.picked.clips.has(id)) v.pick({ track: track.id, clips: [id] })
    if (v.ro) return
    const what = e.target.closest('.mu-end.in') ? 'in' : e.target.closest('.mu-end.out') ? 'out' : e.target.closest('.mu-again') ? 'again' : 'move'
    const from = tickAt(e)
    const were = [...v.picked.clips].map((cid) => { const c = v.clip(cid); return { id: cid, start: c.clip.start, track: c.track, kind: c.track.kind } })
    let [moved, last] = [false, '']
    node.setPointerCapture(e.pointerId)
    const move = (m) => {
      const now = tickAt(m)
      if (!moved && Math.abs(m.clientX - e.clientX) < 4 && trackAt(m)?.id === track.id) return
      if (!moved) { moved = true; v.step(); if (what === 'move' && m.altKey) for (const w of were) copyClip(v.ydoc, w.id, {}); inner.classList.add('moving') }
      const g = m.metaKey || m.ctrlKey ? 0 : grid()
      if (what === 'move') {
        const start = Math.max(0, snap(clip.start + now - from, g))
        const by = Math.max(start - clip.start, -Math.min(...were.map((w) => w.start)))
        const on = trackAt(m)
        const list = v.song.tracks
        const down = on ? list.findIndex((t) => t.id === on.id) - list.findIndex((t) => t.id === track.id) : 0
        const to = (w) => list[list.findIndex((t) => t.id === w.track.id) + down]
        const fits = were.every((w) => to(w)?.kind === w.kind)
        const sig = `${by}|${fits ? down : 0}`
        if (sig === last) return
        last = sig
        v.ydoc.transact(() => { for (const w of were) setClip(v.ydoc, w.id, { start: w.start + by, ...(fits ? { track: to(w).id } : {}) }) })
      } else if (what === 'again') {
        const body = clip.every || clip.length
        const length = Math.max(body, g ? Math.max(1, Math.round((now - clip.start) / body)) * body : Math.round(now - clip.start))
        if (String(length) === last) return
        last = String(length)
        setClip(v.ydoc, id, { length, every: length > body ? body : null })
      } else {
        const at = snap(now, g)
        const [a, b] = [clip.start, clip.start + clip.length]
        const next = what === 'in' ? { start: Math.min(at, b - 1) } : { end: Math.max(at, a + 1) }
        const limit = clip.source && v.files.file(clip.source).buffer?.duration * 1e6
        if (limit && next.end) next.end = Math.min(next.end, a + ((limit - clip.in) / (clip.out - clip.in)) * clip.length)
        const sig = JSON.stringify(next)
        if (sig === last) return
        last = sig
        trimClip(v.ydoc, id, next)
      }
    }
    node.addEventListener('pointermove', move)
    node.addEventListener('lostpointercapture', () => {
      node.removeEventListener('pointermove', move)
      inner.classList.remove('moving')
      if (moved) v.step()
      else if (what === 'move') v.pick({ track: track.id, clips: [id] })
    }, { once: true })
  }

  // ---- an empty place, the ruler ------------------------------------------------------------------------------------

  rows.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.target.closest('.mu-lane')) return
    const t = trackAt(e)
    root.focus({ preventScroll: true })
    v.pick({ track: t?.id || null })
    v.go(snap(Math.max(0, tickAt(e)), grid()))
  })
  rows.addEventListener('dblclick', (e) => {
    const t = trackAt(e)
    if (v.ro || !t || t.kind === 'bus' || !e.target.closest('.mu-lane') || e.target.closest('.mu-curve')) return
    const start = snapDown(Math.max(0, tickAt(e)), BAR(v.song))
    if (t.kind === 'audio') return v.bringSound(t.id, start)
    v.step()
    const next = t.clips.find((c) => c.start > start)
    const id = addClip(v.ydoc, t.id, { start, length: Math.min(BAR(v.song) * 4, (next?.start ?? Infinity) - start) })
    v.pick({ track: t.id, clips: [id] })
    v.edit(id)
  })
  // Along the top: where it plays from. The upper half: what goes round.
  ruler.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.mu-corner')) return
    const end = e.target.closest('.mu-loop i')
    const at = tickAt(e)
    ruler.setPointerCapture(e.pointerId)
    const upper = end || e.clientY < ruler.getBoundingClientRect().top + 15
    const g = v.snapping ? Math.max(grid(), BEAT(v.song)) : 0
    const whole = e.target.closest('.mu-loop') && !end && upper ? { from: v.song.loopFrom, to: v.song.loopTo } : null
    let moved = false
    const move = (m) => {
      const now = Math.max(0, tickAt(m))
      if (!upper) return v.go(snap(now, m.shiftKey ? 0 : grid()))
      if (!moved && Math.abs(m.clientX - e.clientX) < 4) return
      if (v.ro) return
      moved = true
      if (whole) { const by = Math.max(-whole.from, snap(now - at, g)); setSong(v.ydoc, { loopFrom: whole.from + by, loopTo: whole.to + by }) } else {
        const fixed = end ? (end.classList.contains('in') ? v.song.loopTo : v.song.loopFrom) : snapDown(at, g)
        const [a, b] = [fixed, snap(now, g)].sort((p, q) => p - q)
        if (b > a) setSong(v.ydoc, { loopFrom: a, loopTo: b, loop: true })
      }
    }
    move(e)
    ruler.addEventListener('pointermove', move)
    ruler.addEventListener('lostpointercapture', () => {
      ruler.removeEventListener('pointermove', move)
      if (upper && !moved) { if (whole && !v.ro) setSong(v.ydoc, { loop: !v.song.loop }); else v.go(snap(Math.max(0, at), grid())) }
    }, { once: true })
  })
  ruler.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.mu-corner')) return
    e.preventDefault()
    if (v.ro) return
    const at = snap(Math.max(0, tickAt(e)), grid())
    const near = (list) => list.find((m) => Math.abs(x(m.at - at)) < 8)
    const [mark, tempo] = [near(v.song.marks), near(v.song.tempos)]
    openMenu(v.pointAt(e), [
      { label: mark ? $t('Rename section…') : $t('Add a section marker here…'), icon: icons.tag, onSelect: () => markAt(mark?.at ?? at, mark?.name) },
      mark ? { label: $t('Remove section marker'), onSelect: () => setMark(v.ydoc, mark.at, null) } : null,
      { label: tempo ? $t('Edit tempo change…') : $t('Add a tempo change here…'), icon: icons.clock, onSelect: () => tempoAt(tempo?.at ?? at) },
      tempo ? { label: $t('Remove tempo change'), onSelect: () => setTempoAt(v.ydoc, tempo.at, null) } : null
    ].filter(Boolean), { label: $t('Ruler') })
  })
  async function markAt (at, name = '') {
    if (v.ro) return
    const said = await promptText({ title: $t('Section name'), label: $t('Name'), value: name || '', placeholder: $t('Chorus'), confirm: $t('Save') })
    if (said?.trim()) setMark(v.ydoc, at, said.trim().slice(0, 60))
  }
  async function tempoAt (at) {
    if (v.ro) return
    const said = await promptText({ title: $t('Tempo change'), label: $t('Beats per minute'), value: String(v.song.clock.bpm(at)), confirm: $t('Save') })
    const bpm = parseFloat(said)
    if (bpm >= 20 && bpm <= 400) setTempoAt(v.ydoc, at, bpm)
  }

  // ---- dropped from the library, or from a folder on the computer -----------------------------------------------------

  const wants = (e) => !v.ro && (e.dataTransfer.types.includes(FOR) || e.dataTransfer.types.includes('Files'))
  root.addEventListener('dragover', (e) => {
    if (!wants(e)) return
    e.preventDefault()
    const at = snapDown(Math.max(0, tickAt(e)), BAR(v.song))
    const t = trackAt(e)
    const i = t ? v.song.tracks.indexOf(t) : v.song.tracks.length
    drop.hidden = false
    drop.style.cssText = `left:${HEAD + x(at)}px;top:${i * v.tall + 34}px;width:${x(BAR(v.song))}px;height:${v.tall - MARGIN * 2}px`
  })
  root.addEventListener('dragleave', (e) => { if (!root.contains(e.relatedTarget)) drop.hidden = true })
  root.addEventListener('drop', (e) => {
    if (!wants(e)) return
    e.preventDefault()
    drop.hidden = true
    const [at, on] = [snapDown(Math.max(0, tickAt(e)), BAR(v.song)), trackAt(e)]
    const what = e.dataTransfer.getData(FOR)
    if (what) v.dropped(JSON.parse(what), on, at)
    else v.droppedFiles([...e.dataTransfer.files], on, at)
  })

  // ---- moving about ----------------------------------------------------------------------------------------------------

  root.addEventListener('scroll', () => { drawLines() }, { passive: true })
  root.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    zoomTo(v.zoom * Math.exp(-e.deltaY * 0.004), e.clientX - root.getBoundingClientRect().left - HEAD)
  }, { passive: false })
  function zoomTo (to, about = (root.clientWidth - HEAD) / 2) {
    const at = (root.scrollLeft + about) / k
    v.zoom = Math.max(0.0015, Math.min(0.6, to))
    draw()
    root.scrollLeft = at * v.zoom - about
    drawLines()
  }

  return {
    root,
    draw,
    place,
    lines: drawLines,
    zoomTo,
    // As it opens: all of a short song, the beginning of a long one.
    settle () { const all = (root.clientWidth - HEAD - 24) / Math.max(1, v.song.end); if (v.song.end) zoomTo(Math.max(Math.min(v.zoom, 0.05), Math.min(0.12, all))) },
    fit: () => zoomTo((root.clientWidth - HEAD - 24) / Math.max(v.song.end, BAR(v.song) * 4)),
    grid,
    faders () { for (const t of v.song.tracks) if (t.curves.volume) kept.get(t.id)?.draw(t) },
    meters (level) { for (const [id, row] of kept) row.meter.style.setProperty('--level', level(id)) },
    remove () { v.step(); v.ydoc.transact(() => { for (const id of v.picked.clips) removeClip(v.ydoc, id) }); v.pick({ track: v.picked.track }) }
  }
}

// ---- a curve over a track -------------------------------------------------------------------------------------------------

const NS = 'http://www.w3.org/2000/svg'
function createCurve (v, id, zoom) {
  const line = document.createElementNS(NS, 'svg')
  line.setAttribute('class', 'mu-curve')
  const track = () => v.song.tracks.find((t) => t.id === id)
  let what = null
  const inside = () => v.tall - 14
  const range = () => CURVE_OF[what]
  const y = (value) => { const [, lo, hi] = range(); return 7 + (1 - (what === 'volume' ? v.toFader(value) : (value - lo) / (hi - lo))) * inside() }
  const valueOf = (py) => { const [, lo, hi] = range(); const u = Math.max(0, Math.min(1, 1 - (py - 7) / inside())); return what === 'volume' ? Math.round(v.fromFader(u) * 10) / 10 : Math.round((lo + u * (hi - lo)) * 100) / 100 }
  const place = (e) => { const r = line.getBoundingClientRect(); return [Math.max(0, (e.clientX - r.left) / zoom()), e.clientY - r.top] }
  line.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || v.ro) return
    e.stopPropagation()
    e.preventDefault()
    const points = track().curves[what] || []
    const [at, py] = place(e)
    const g = v.arrange.grid()
    v.step()
    let held = points.find((p) => Math.abs((p.at - at) * zoom()) < 8 && Math.abs(y(p.value) - py) < 10)
    if (held && (e.altKey || e.detail === 2)) { setCurvePoint(v.ydoc, id, what, held.at, null); return }
    if (!held) { held = { at: Math.round(snap(at, g)), value: valueOf(py) }; setCurvePoint(v.ydoc, id, what, held.at, held.value) }
    line.setPointerCapture(e.pointerId)
    const move = (m) => {
      const [t, q] = place(m)
      const to = { at: Math.max(0, Math.round(snap(t, m.metaKey || m.ctrlKey ? 0 : g))), value: valueOf(q) }
      if (to.at === held.at && to.value === held.value) return
      v.ydoc.transact(() => { if (to.at !== held.at) setCurvePoint(v.ydoc, id, what, held.at, null); setCurvePoint(v.ydoc, id, what, to.at, to.value) })
      held = to
    }
    line.addEventListener('pointermove', move)
    line.addEventListener('lostpointercapture', () => { line.removeEventListener('pointermove', move); v.step() }, { once: true })
  })
  line.addEventListener('dblclick', (e) => e.stopPropagation())
  return {
    draw (t, lane) {
      what = v.curve
      if (!what) { line.remove(); return }
      if (!line.isConnected) lane.append(line)
      const points = t.curves[what] || []
      const wide = lane.clientWidth
      const home = what === 'volume' ? t.volume : what === 'cutoff' ? 1 : t[what]
      const value = (at) => (points.length ? valueAt(points, at) : home)
      const d = [[0, value(0)], ...points.map((p) => [p.at * zoom(), p.value]), [wide, points.length ? points.at(-1).value : home]].map(([px, val], i) => `${i ? 'L' : 'M'}${px.toFixed(1)} ${y(val).toFixed(1)}`).join('')
      line.replaceChildren()
      const add = (tag, is) => { const n = document.createElementNS(NS, tag); for (const [key, val] of Object.entries(is)) n.setAttribute(key, val); line.append(n); return n }
      add('path', { d, class: points.length ? '' : 'none' })
      for (const p of points) { const c = add('circle', { cx: p.at * zoom(), cy: y(p.value), r: 4 }); const tip = document.createElementNS(NS, 'title'); tip.textContent = $t('{range} {isVolume, select, true {{value} dB} other {{value2}}}. Double-click to remove.', { range: range()[0], value: what === 'volume' ? p.value : '', value2: !(what === 'volume') ? p.value : '', isVolume: what === 'volume' }); c.append(tip) }
    }
  }
}
