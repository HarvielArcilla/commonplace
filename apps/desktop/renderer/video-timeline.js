// The timeline under a video being edited: titles, what's over the clips,
// the clips with small pictures and how loud they are, and sounds, each in
// a row with its name. Drag a clip to move it, an end to trim it, a title
// or a sound along; click to pick one, or an empty place to pick none.

import { $t } from '@commonplace/words'
import { trimClip, moveClip, setTitle, setSound, setOver, SECOND } from '@commonplace/video/model'
import { PEAKS } from '@commonplace/video/talk'
import { el, svg } from './ui.js'
import { icons } from './icons.js'

const LEFT = 114 // for the rows' names
const RIGHT = 18
const CLIP_H = 58
const ROW = 26 // of a lane where things can lie over each other
const KEEP = 500 // small pictures kept

export const clock = (t, exact = false) => {
  const s = Math.max(0, t) / SECOND
  const m = Math.floor(s / 60)
  const rest = s - m * 60
  const h = Math.floor(m / 60)
  const two = (n) => String(n).padStart(2, '0')
  return `${h ? `${h}:${two(m % 60)}` : m}:${exact ? rest.toFixed(2).padStart(5, '0') : two(Math.floor(rest))}`
}

// e: { ydoc, duration, player, media, writable, picked, pick(id | null),
// snapping, pins(x): comments, along the ruler }.
// loud: how loud the files are (video-loud.js).
// media(): the module video-media.js, once it's here. lengthOfSource: how
// long another file is, if it's known.
export function createTimeline (e) {
  let zoom = 0 // pixels a second
  let fitted = true // all of it shows, until someone zooms
  let held = false // dragging
  const pictures = new Map() // `source|second` -> canvas, or null while it's being made
  const sources = new Map() // source -> { thumbs, wanted: Set, busy }
  let gone = false

  const named = (icon, name) => el('span', { class: 'vt-name' }, svg(icon), name)
  const names = { titles: named(icons.text, $t('Titles')), overs: named(icons.layers, $t('Overlay')), clips: named(icons.clip, $t('Clips')), sounds: named(icons.loud, $t('Sound')) }
  const corner = el('span', { class: 'vt-name' })
  const ruler = el('div', { class: 'vt-ruler' })
  const titles = el('div', { class: 'vt-lane vt-titles' })
  const overs = el('div', { class: 'vt-lane vt-overs' })
  const strip = el('canvas', { class: 'vt-strip', 'aria-hidden': 'true' })
  const clips = el('div', { class: 'vt-lane vt-clips' })
  const sounds = el('div', { class: 'vt-lane vt-sounds' })
  const head = el('div', { class: 'vt-head', 'aria-hidden': 'true' })
  const mark = el('div', { class: 'vt-mark', hidden: true })
  const inner = el('div', { class: 'vt-inner' }, ruler, titles, overs, clips, sounds, mark, head)
  const root = el('div', { class: 'vt', tabindex: '0', role: 'group', 'aria-label': $t('Timeline') }, inner)

  const wide = (t) => (t / SECOND) * zoom
  const x = (t) => LEFT + wide(t)
  const toTime = (px) => Math.round(((px - LEFT) / zoom) * SECOND)
  const timeAt = (ev) => toTime(ev.clientX - inner.getBoundingClientRect().left)
  const fitZoom = () => Math.max(0.05, (root.clientWidth - LEFT - RIGHT) / (e.player.all.length / SECOND))

  // ---- drawing ----

  function draw () {
    if (gone || !root.clientWidth) return
    if (fitted) zoom = Math.min(120, fitZoom())
    const { all } = e.player
    inner.style.width = `${Math.max(root.clientWidth, x(all.length) + RIGHT)}px`
    drawRuler()
    rows(titles, names.titles, all.titles, (t) => block(t, 'title', t.text.split('\n')[0] || $t('Title')))
    rows(overs, names.overs, all.overs, (o) => block(o, 'over', o.kind === 'grade' ? $t('Adjustment clip') : o.name))
    clips.replaceChildren(names.clips, strip, ...all.clips.map((c) => block(c, 'clip', [c.name, c.speed !== 1 ? `${c.speed}×` : ''].filter(Boolean).join(' '))))
    rows(sounds, names.sounds, all.sounds, (s) => block(s, 'sound', s.name))
    drawStrip()
    moveHead()
  }

  // A lane of things that can be on at the same time: each in the first row
  // with room for it. (What's over what, the higher row is on top.)
  function rows (lane, name, list, make) {
    lane.hidden = !list.length
    const place = rowsOf(list)
    const many = Math.max(0, ...place.values()) + 1
    lane.style.height = `${many * ROW}px`
    lane.replaceChildren(name, ...list.map((item) => { const b = make(item); b.style.top = `${(lane === overs ? many - 1 - place.get(item.id) : place.get(item.id)) * ROW}px`; return b }))
  }
  function rowsOf (list) {
    const ends = []
    return new Map([...list].map((item) => {
      let r = ends.findIndex((end) => end <= item.start)
      if (r < 0) r = ends.length
      ends[r] = item.end
      return [item.id, r]
    }))
  }

  function block (item, kind, label) {
    const w = Math.max(3, x(item.end) - x(item.start))
    const b = el('button', {
      type: 'button',
      class: `vt-block vt-${kind}`,
      'aria-pressed': String(e.picked === item.id),
      'aria-label': $t('{label}, {clock} to {clock2}', { label: label || kind, clock: clock(item.start), clock2: clock(item.end) }),
      title: label || null,
      style: `left:${x(item.start)}px;width:${w}px`,
      onfocus: () => { if (e.picked !== item.id && !held) e.pick(item.id) }
    }, el('span', { class: 'vt-label' }, label))
    if (item.dissolve) b.append(el('i', { class: 'vt-dissolve', style: `width:${wide(item.dissolve)}px` }))
    if (item.fadeIn) b.append(el('i', { class: 'vt-fade in', style: `width:${wide(item.fadeIn)}px` }))
    if (item.fadeOut) b.append(el('i', { class: 'vt-fade out', style: `width:${wide(item.fadeOut)}px` }))
    if (e.picked === item.id && item.keys) for (const at of new Set(Object.values(item.keys).flat().map((k) => k.at))) b.append(el('i', { class: 'vt-key', style: `left:${wide((at - (item.in || 0)) / (item.speed || 1))}px` }))
    if (e.writable()) b.append(el('i', { class: 'vt-end in' }), el('i', { class: 'vt-end out' }))
    b.addEventListener('pointerdown', (ev) => grab(ev, item, kind, b))
    return b
  }

  function drawRuler () {
    const { length } = e.player.all
    const steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600]
    const step = steps.find((s) => s * zoom >= 64) || 3600
    const from = Math.max(0, Math.floor(root.scrollLeft / zoom / step))
    const to = Math.min(Math.ceil(length / SECOND / step), Math.ceil((root.scrollLeft + root.clientWidth) / zoom / step))
    const marks = []
    for (let i = from; i <= to; i++) marks.push(el('span', { style: `left:${x(i * step * SECOND)}px` }, step < 1 ? (i * step).toFixed(1) : clock(i * step * SECOND)))
    ruler.replaceChildren(corner, ...marks, ...e.pins((t) => `${x(t)}px`))
  }

  // The pictures and loudness, for the part in view.
  function drawStrip () {
    const dpr = window.devicePixelRatio || 1
    const W = root.clientWidth
    strip.style.left = `${root.scrollLeft}px`
    strip.style.width = `${W}px`
    strip.width = Math.round(W * dpr)
    strip.height = Math.round(CLIP_H * dpr)
    const c = strip.getContext('2d')
    c.scale(dpr, dpr)
    const css = getComputedStyle(root)
    const [ink, desk] = [css.getPropertyValue('--accent'), css.getPropertyValue('--desk')]
    const seen = new Set()
    for (const clip of e.player.all.clips) {
      const [a, b] = [x(clip.start) - root.scrollLeft, x(clip.end) - root.scrollLeft]
      if (b < 0 || a > W) continue
      c.save()
      c.beginPath()
      c.roundRect(a, 0, Math.max(2, b - a - 1), CLIP_H, 4)
      c.clip()
      c.fillStyle = desk
      c.fillRect(a, 0, b - a, CLIP_H)
      const wide = clip.wide || (sources.get(clip.source)?.ratio || 16 / 9) * CLIP_H
      // (One for each stretch as wide as a picture, from a moment rounded so
      // zooming and trimming find the ones made before.)
      const slot = (wide / zoom) * clip.speed
      const round = 2 ** Math.floor(Math.log2(Math.max(0.1, slot)))
      for (let i = Math.max(0, Math.floor(-a / wide)); a + i * wide < Math.min(b, W); i++) {
        const at = clip.kind === 'picture' ? 0 : Math.max(0, Math.round((clip.in / SECOND + i * slot) / round) * round)
        const key = `${clip.source}|${at}`
        const p = pictures.get(key)
        if (p) c.drawImage(p, a + i * wide, 0, wide, CLIP_H)
        else if (p === undefined) want(clip, at)
        seen.add(key)
      }
      drawPeaks(c, clip, a, b, W, ink)
      c.restore()
    }
    // (The oldest not in view are let go.)
    if (pictures.size > KEEP) for (const key of pictures.keys()) { if (pictures.size <= KEEP * 0.8) break; if (!seen.has(key) && pictures.get(key)) pictures.delete(key) }
  }

  function drawPeaks (c, item, a, b, W, ink) {
    if (item.kind === 'picture') return
    const values = e.loud.of(item.source)
    if (!values) return
    const H = 18
    c.fillStyle = 'rgba(20, 19, 17, .42)'
    c.fillRect(a, CLIP_H - H, b - a, H)
    c.fillStyle = 'rgba(255, 255, 255, .85)'
    for (let px = Math.max(0, Math.floor(a)); px < Math.min(b, W); px += 2) {
      const at = (sec) => Math.floor((item.in / SECOND + (sec / zoom) * item.speed) * PEAKS)
      let top = 0
      for (let i = at(px - a); i <= at(px + 2 - a) && i < values.length; i++) if (values[i] > top) top = values[i]
      const h = Math.max(1, Math.min(1, top * item.volume) * (H - 3))
      c.fillRect(px, CLIP_H - h, 1.2, h)
    }
  }

  // Asks for a small picture; they're made in batches, in order of time.
  function want (clip, at) {
    const key = `${clip.source}|${at}`
    pictures.set(key, null)
    let s = sources.get(clip.source)
    if (!s) sources.set(clip.source, (s = { wanted: new Set(), busy: false }))
    s.wanted.add(at)
    if (!s.busy) { s.busy = true; setTimeout(() => fetchPictures(clip, s), 30) }
  }

  async function fetchPictures (clip, s) {
    try {
      const src = await e.url(clip.source)
      if (!src) return
      if (clip.kind === 'picture') {
        const b = await createImageBitmap(await (await fetch(src)).blob(), { resizeHeight: CLIP_H * 2, resizeQuality: 'medium' })
        s.ratio = b.width / b.height
        for (const at of s.wanted) pictures.set(`${clip.source}|${at}`, b)
        s.wanted.clear()
        return
      }
      s.thumbs ||= (await e.media()).thumbnails(src, CLIP_H * 2)
      while (s.wanted.size && !gone) {
        const batch = [...s.wanted].sort((a, b) => a - b)
        s.wanted.clear()
        let i = 0
        for await (const canvas of s.thumbs.at(batch)) {
          if (gone) return
          if (canvas) s.ratio = canvas.width / canvas.height
          pictures.set(`${clip.source}|${batch[i++]}`, canvas || undefined)
          if (i % 4 === 0) soon()
        }
      }
    } catch (err) { console.warn('timeline:', err) } finally { s.busy = false; if (!gone) soon() }
  }

  let later = 0
  const soon = () => { if (!later) later = requestAnimationFrame(() => { later = 0; if (!gone) drawStrip() }) }

  function moveHead () {
    const at = x(e.player.time)
    head.style.transform = `translateX(${at}px)`
    // (Playing off the edge turns the page.)
    if (e.player.playing && !held && (at > root.scrollLeft + root.clientWidth - 20 || at < root.scrollLeft + LEFT)) root.scrollLeft = at - LEFT - 40
  }

  // ---- by hand ----

  // Near the playhead or a cut, exactly there.
  function snap (t, ...skip) {
    if (!e.snapping) return t
    const { all, time } = e.player
    let best = t
    let by = (7 / zoom) * SECOND
    for (const at of [0, time, ...[...all.clips, ...all.overs, ...all.titles].flatMap((c) => [c.start, c.end])]) {
      if (skip.includes(at)) continue
      if (Math.abs(at - t) < by) { by = Math.abs(at - t); best = at }
    }
    return best
  }

  function follow (ev, move, end = () => {}) {
    held = true
    const target = root
    target.setPointerCapture(ev.pointerId)
    const m = (e2) => move(e2)
    const up = () => { held = false; target.removeEventListener('pointermove', m); end() }
    target.addEventListener('pointermove', m)
    target.addEventListener('lostpointercapture', up, { once: true })
  }

  root.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 || ev.target.closest('.vt-block, .vt-name') || ev.offsetY > root.clientHeight + root.scrollTop) return
    ev.preventDefault()
    root.focus({ preventScroll: true })
    if (!ev.target.closest('.vt-ruler')) e.pick(null)
    e.player.pause()
    const to = (e2) => e.player.seek(timeAt(e2))
    to(ev)
    follow(ev, to)
  })

  function grab (ev, item, kind, b) {
    if (ev.button !== 0) return
    ev.preventDefault()
    ev.stopPropagation()
    const end = ev.target.classList.contains('vt-end') ? (ev.target.classList.contains('in') ? 'in' : 'out') : null
    held = true // (so picking it doesn't draw it again under the pointer)
    e.pick(item.id)
    root.focus({ preventScroll: true })
    const from = ev.clientX
    const by = (e2) => Math.round(((e2.clientX - from) / zoom) * SECOND)
    if (!e.writable()) { held = false; return }
    e.player.pause()
    if (kind === 'clip' && end) {
      const longest = item.kind === 'picture' ? Infinity : e.longest(item.source)
      follow(ev, (e2) => {
        if (end === 'in') trimClip(e.ydoc, e.duration, item.id, { from: item.in + by(e2) * item.speed })
        else trimClip(e.ydoc, e.duration, item.id, { to: item.in + (snap(item.end + by(e2), item.end) - item.start) * item.speed }, longest)
        const c = e.player.all.clips.find((y) => y.id === item.id)
        if (c) e.player.seek(end === 'in' ? c.start : c.end - SECOND / 60)
      }, draw)
    } else if (kind === 'clip') {
      let to
      follow(ev, (e2) => {
        if (to === undefined && Math.abs(e2.clientX - from) < 6) return
        const t = timeAt(e2)
        const list = e.player.all.clips
        const before = list.find((c) => t < (c.start + c.end) / 2)
        to = before?.id || null
        b.style.transform = `translateX(${e2.clientX - from}px)`
        b.classList.add('moving')
        mark.hidden = false
        mark.style.left = `${x(before ? before.start : list.at(-1).end)}px`
      }, () => {
        mark.hidden = true
        if (to === undefined) e.player.seek(Math.max(item.start, Math.min(timeAt(ev), item.end - 1)))
        else moveClip(e.ydoc, e.duration, item.id, to)
        draw()
      })
    } else {
      const set = { title: setTitle, sound: setSound, over: setOver }[kind]
      const speed = item.speed || 1
      const longest = kind === 'sound' || (kind === 'over' && item.kind === 'video' && item.hold == null) ? e.longest(item.source) : Infinity
      const long = item.end - item.start
      follow(ev, (e2) => {
        const d = by(e2)
        if (!end) { const start = Math.max(0, snap(item.start + d, item.start, item.end)); set(e.ydoc, item.id, kind === 'title' ? { start, end: start + long } : { start }) } else if (kind === 'title') {
          if (end === 'in') set(e.ydoc, item.id, { start: Math.max(0, Math.min(snap(item.start + d), item.end - SECOND / 5)) })
          else set(e.ydoc, item.id, { end: Math.max(item.start + SECOND / 5, snap(item.end + d)) })
        } else if (end === 'in') {
          // (A picture has no beginning to run out of.)
          const k = Math.max(longest === Infinity ? -Infinity : -item.in / speed, -item.start, Math.min(d, long - SECOND / 5))
          set(e.ydoc, item.id, longest === Infinity ? { start: item.start + k, out: item.out - k } : { start: item.start + k, in: item.in + k * speed })
        } else set(e.ydoc, item.id, { out: Math.min(longest, Math.max(item.in + SECOND / 5, item.in + (snap(item.end + d, item.start, item.end) - item.start) * speed)) })
      }, draw)
    }
  }

  root.addEventListener('scroll', () => { drawRuler(); drawStrip() })
  // Pinch, or the wheel with Ctrl or ⌘: zoom around the pointer.
  root.addEventListener('wheel', (ev) => {
    if (!ev.ctrlKey && !ev.metaKey) return
    ev.preventDefault()
    zoomTo(zoom * Math.exp(-ev.deltaY * 0.01), ev.clientX - root.getBoundingClientRect().left)
  }, { passive: false })
  const size = new ResizeObserver(draw)
  size.observe(root)

  function zoomTo (to, at = x(e.player.time) - root.scrollLeft) {
    const t = (root.scrollLeft + at - LEFT) / zoom
    fitted = false
    zoom = Math.max(Math.min(fitZoom(), 1), Math.min(400, to))
    draw()
    root.scrollLeft = t * zoom + LEFT - at
  }

  // Where something dragged here would go: { time, over, before, on } (see
  // video-library.js).
  function where (ev, thing) {
    const time = Math.max(0, snap(timeAt(ev)))
    const list = e.player.all.clips
    const t = timeAt(ev)
    const row = clips.getBoundingClientRect()
    if (thing.kind === 'transition') return { time, on: (list.slice(1).sort((a, b) => Math.abs(a.start - t) - Math.abs(b.start - t))[0] || {}).id }
    if (thing.kind === 'title' || thing.kind === 'grade' || thing.kind === 'sound') return { time }
    if (ev.clientY < row.top) return { time, over: true }
    return { time, before: list.find((c) => t < (c.start + c.end) / 2)?.id || null }
  }
  function showDrop (at) {
    mark.hidden = !at
    root.classList.toggle('over-top', Boolean(at?.over))
    if (!at) return
    const { clips: list } = e.player.all
    const to = at.on ? list.find((c) => c.id === at.on).start : 'before' in at ? (list.find((c) => c.id === at.before)?.start ?? list.at(-1).end) : at.time
    mark.style.left = `${x(to)}px`
  }

  return {
    root,
    where,
    showDrop,
    draw: () => { if (held) { drawHeld() } else draw() },
    moveHead,
    drawRuler,
    soon,
    zoomBy: (k) => zoomTo(zoom * k),
    fit: () => { fitted = true; draw() },
    get held () { return held },
    destroy () { gone = true; size.disconnect(); for (const s of sources.values()) s.thumbs?.close() }
  }

  // While something's dragged its own element stays, so only places change.
  function drawHeld () {
    const { all } = e.player
    inner.style.width = `${Math.max(parseFloat(inner.style.width) || 0, x(all.length) + RIGHT)}px`
    for (const [lane, list] of [[titles, all.titles], [overs, all.overs], [clips, all.clips], [sounds, all.sounds]]) {
      const blocks = [...lane.querySelectorAll('.vt-block')]
      if (blocks.length !== list.length) continue
      list.forEach((item, i) => { blocks[i].style.left = `${x(item.start)}px`; blocks[i].style.width = `${Math.max(3, x(item.end) - x(item.start))}px` })
    }
    drawStrip()
    moveHead()
  }
}
