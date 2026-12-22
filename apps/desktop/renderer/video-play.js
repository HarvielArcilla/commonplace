// Playing a video with its edits: the clips under the playhead, each a
// <video> (or a picture) of its own, drawn through commonPhotos' renderer
// onto one canvas with the titles over them, and their sound through Web
// Audio. Clips about to start are made ready ahead, so a cut plays without
// a stall. Saving (video-save.js) draws each frame with the same `compose`.

import { readClips, readTitles, readSounds, readFrame, readCaptions, readCaptionLook, frameSize, lengthOf, showingAt, viewAt, loudnessAt, lookOf, SECOND } from '@commonplace/video/model'
import { readEdits, outputSize, isEdited as isGraded } from '@commonplace/photos/model'
import { createPhotoRenderer } from '@commonplace/photos/render'
import { talkIn } from '@commonplace/video/talk'
import { el } from './ui.js'

const AHEAD = 2.5 * SECOND

// Everything there is to show, read once per change.
export function readAll (ydoc, duration) {
  const clips = readClips(ydoc, duration)
  return { clips, titles: readTitles(ydoc), sounds: readSounds(ydoc), captions: readCaptions(ydoc), captionLook: readCaptionLook(ydoc), frame: readFrame(ydoc), length: lengthOf(clips), looks: new Map(clips.map((c) => { const look = lookOf(ydoc, c.id); return [c.id, { ...readEdits(look), asFilmed: !isGraded(look) }] })) }
}

// The size of the finished video. first: the first clip's own size.
export const sizeOf = (all, first) => { const s = outputSize(first.width, first.height, all.looks.get(all.clips[0].id).crop); return frameSize(all.frame, s.width, s.height) }

// Where a clip's picture goes on the finished one, before any camera:
// { k (its scale), w, h, x, y }.
export function placeOf ({ width: W, height: H }, clip, look, p) {
  const own = outputSize(p.width, p.height, look.crop)
  const k = Math[clip.fill ? 'max' : 'min'](W / own.width, H / own.height)
  const [w, h] = [own.width * k, own.height * k]
  return { k, w, h, x: (W - w) / 2, y: (H - h) / 2 }
}

// One finished frame. pictureOf(clip, from): { image, width, height } of a
// clip at a moment in it, or null when there's none yet.
export function compose (ctx, gl, all, t, pictureOf) {
  const { width: W, height: H } = ctx.canvas
  ctx.globalAlpha = 1
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, W, H)
  let whole = true
  for (const { clip, from, over, light } of showingAt(all.clips, t)) {
    const p = pictureOf(clip, from)
    if (!p) { whole = false; continue }
    const look = all.looks.get(clip.id)
    const { k, w, h, x, y } = placeOf(ctx.canvas, clip, look, p)
    // (Drawn as large as the camera ever needs it: a size that changed with
    // every frame would shimmer.)
    if (!look.asFilmed) { gl.setImage(p.image, p); gl.draw(look, { scale: Math.min(1, k * (clip.camera ? clip.reach : 1)) }) }
    ctx.globalAlpha = over
    if (over < 1 && (w < W || h < H)) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H) }
    const image = look.asFilmed ? p.image : gl.canvas
    if (clip.camera) {
      const [iw, ih] = look.asFilmed ? [p.width, p.height] : [image.width, image.height]
      const view = viewAt(clip, t)
      ctx.drawImage(image, view.x * iw, view.y * ih, view.w * iw, view.w * ih, x, y, w, h)
    } else ctx.drawImage(image, x, y, w, h)
    if (light < 1) { ctx.globalAlpha = over * (1 - light); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H) }
  }
  ctx.globalAlpha = 1
  for (const title of all.titles) if (t >= title.start && t < title.end) drawTitle(ctx, title, t)
  const caption = all.captions.findLast((c) => t >= c.start && t < c.end)
  if (caption) drawCaption(ctx, caption.text, all.captionLook)
  return whole
}

const FACES = { serif: '"Source Serif 4 Variable", Georgia, serif', sans: '"Inter Variable", system-ui, sans-serif' }
const TITLE_FADE = SECOND / 4

function layTitle (ctx, title) {
  const { width: W, height: H } = ctx.canvas
  const px = title.size * H
  ctx.font = `${title.font === 'sans' ? 600 : 500} ${px}px ${FACES[title.font]}`
  const lines = (title.text || ' ').split('\n')
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width))
  const step = px * 1.2
  return { lines, px, step, w: w + px * 0.7, h: lines.length * step + px * 0.3, x: title.x * W, y: title.y * H }
}

// Where a title is, in the frame: { x, y, w, h }, 0..1.
export function titleBox (ctx, title) {
  const { width: W, height: H } = ctx.canvas
  ctx.save()
  const b = layTitle(ctx, title)
  ctx.restore()
  return { x: (b.x - b.w / 2) / W, y: (b.y - b.h / 2) / H, w: b.w / W, h: b.h / H }
}

function drawTitle (ctx, title, t) {
  ctx.save()
  ctx.globalAlpha = Math.min(1, (t - title.start + SECOND / 30) / TITLE_FADE, (title.end - t) / TITLE_FADE)
  drawWords(ctx, title, layTitle(ctx, title))
  ctx.restore()
}

// A caption along the bottom (or the top), its long lines broken to fit.
function drawCaption (ctx, text, { size, plate, top }) {
  if (!text.trim()) return
  const { width: W, height: H } = ctx.canvas
  // (On a tall picture its width is what's short.)
  const title = { size: Math.min(size, (size * W * 1.2) / H), font: 'sans', color: '#ffffff', plate, x: 0.5, y: 0.5 }
  ctx.save()
  layTitle(ctx, { ...title, text })
  const lines = []
  for (const line of text.split('\n')) {
    let now = ''
    for (const word of line.split(/\s+/)) {
      const more = now ? `${now} ${word}` : word
      if (now && ctx.measureText(more).width > W * 0.84) { lines.push(now); now = word } else now = more
    }
    lines.push(now)
  }
  const b = layTitle(ctx, { ...title, text: lines.join('\n') })
  b.y = top ? H * 0.05 + b.h / 2 : H * 0.95 - b.h / 2
  drawWords(ctx, title, b)
  ctx.restore()
}

function drawWords (ctx, title, b) {
  if (title.plate) {
    ctx.fillStyle = 'rgba(20, 19, 17, .72)'
    ctx.beginPath()
    ctx.roundRect(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, b.px * 0.14)
    ctx.fill()
  } else {
    ctx.shadowColor = 'rgba(0, 0, 0, .55)'
    ctx.shadowBlur = b.px * 0.22
    ctx.shadowOffsetY = b.px * 0.03
  }
  ctx.fillStyle = title.color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  b.lines.forEach((l, i) => ctx.fillText(l, b.x, b.y + (i - (b.lines.length - 1) / 2) * b.step + b.px * 0.03))
}

// ---- the player --------------------------------------------------------------------------------

// url(source): the address of '' (this video) or another file, a promise.
// loud: the files' loudness (video-loud.js), for music that dips under talk.
// onFrame(t): after each frame is drawn. onState(): playing or not.
export function createPlayer ({ ydoc, duration, url, canvas, loud, onFrame = () => {}, onState = () => {}, onMissing = () => {} }) {
  const gl = createPhotoRenderer(document.createElement('canvas'))
  const ctx = canvas.getContext('2d', { alpha: false })
  const reels = new Map() // clip or sound id -> { el, gain, image, missing }
  let all = readAll(ydoc, duration)
  let first = null // the first clip's own size
  let t = 0
  let playing = false
  let clock = 0
  let frame = 0
  let audio = null
  let room = { width: 960, height: 540 }
  let gone = false
  let only = null // (a clip shown whole, to crop it)

  // How much someone's talking, worked out again when the clips change or
  // more of their loudness is known.
  let talk = null
  function talking () {
    if (!all.sounds.some((s) => s.duck)) return null
    if (talk?.all !== all || talk.version !== loud.version) talk = { all, version: loud.version, at: talkIn(all.clips, (source) => loud.of(source)) }
    return talk.at
  }

  const wake = () => { if (!frame && !gone) frame = requestAnimationFrame(tick) }

  function reelOf (item) {
    const have = reels.get(item.id)
    if (have && have.source === item.source) return have
    if (have) letGo(item.id)
    const r = { source: item.source, el: null, image: null, missing: false }
    reels.set(item.id, r)
    url(item.source).then(async (src) => {
      if (reels.get(item.id) !== r) return
      if (!src) throw new Error('missing')
      if (item.kind === 'picture') {
        r.image = await createImageBitmap(await (await fetch(src)).blob())
        wake()
        return
      }
      const media = el(item.kind === 'sound' ? 'audio' : 'video', { crossorigin: 'anonymous', preload: 'auto', playsinline: '' })
      for (const on of ['seeked', 'loadeddata', 'canplay']) media.addEventListener(on, wake)
      media.addEventListener('error', () => { r.missing = true; onMissing(item); wake() })
      media.src = src
      if (audio) wire(r, media)
      r.el = media
      wake()
    }).catch(() => { r.missing = true; onMissing(item); wake() })
    return r
  }

  function wire (r, media) {
    r.gain = audio.createGain()
    audio.createMediaElementSource(media).connect(r.gain).connect(audio.destination)
  }

  function letGo (id) {
    const r = reels.get(id)
    reels.delete(id)
    r.image?.close()
    r.gain?.disconnect()
    if (r.el) { r.el.pause(); r.el.removeAttribute('src'); r.el.load() }
  }

  // Puts a clip's player where it should be. Returns whether it's there.
  function keep (item, want, running) {
    const r = reelOf(item)
    if (r.missing || r.image) return true
    const m = r.el
    if (!m || m.readyState < 1) return false
    const at = Math.min(want / SECOND, Math.max(0, m.duration - 0.001))
    m.playbackRate = item.speed
    if (!running) {
      if (!m.paused) m.pause()
      if (Math.abs(m.currentTime - at) > 0.004 && !m.seeking) m.currentTime = at
      return !m.seeking && m.readyState >= 2
    }
    if (Math.abs(m.currentTime - at) > (m.paused ? 0.05 : 0.3) && !m.seeking) m.currentTime = at
    if (m.paused) m.play().catch(() => {})
    return !m.seeking && m.readyState >= 3
  }

  function tick () {
    frame = 0
    const now = performance.now()
    if (playing) {
      const showing = showingAt(all.clips, t)
      // (The newest clip leads; it waits for its picture, and the rest for it.)
      const lead = showing.at(-1)
      const ready = showing.every(({ clip, from }) => keep(clip, from, true))
      if (ready) {
        const m = reels.get(lead.clip.id)?.el
        const by = (now - clock) * 1000
        const told = m && !m.ended ? lead.clip.start + (m.currentTime * SECOND - lead.clip.in) / lead.clip.speed : null
        t = told != null && Math.abs(told - (t + by)) < SECOND / 4 ? Math.max(t, told) : t + by
      }
      if (t >= all.length) { t = all.length; setPlaying(false) }
    }
    clock = now
    const on = new Set()
    for (const { clip, from } of showingAt(all.clips, t)) { on.add(clip.id); if (!playing) keep(clip, from, false) }
    for (const s of all.sounds) if (t < s.end && s.start < t + AHEAD) { on.add(s.id); keep(s, Math.max(s.in, s.in + t - s.start), playing && t >= s.start) }
    const next = all.clips.find((c) => c.start > t && c.start < t + AHEAD)
    if (next && !on.has(next.id)) { on.add(next.id); keep(next, next.in, false) }
    for (const id of [...reels.keys()]) if (!on.has(id)) letGo(id)
    if (audio) {
      all.clips.forEach((c, i) => { const g = reels.get(c.id)?.gain; if (g) g.gain.value = loudnessAt(c, t, all.clips[i + 1]) })
      for (const s of all.sounds) { const g = reels.get(s.id)?.gain; if (g) g.gain.value = loudnessAt(s, t, null, talking()) }
    }
    paint()
    onFrame(t)
    if (playing) wake()
  }

  const pictureOf = (clip) => {
    const r = reels.get(clip.id)
    if (r?.image) return { image: r.image, width: r.image.width, height: r.image.height }
    const m = r?.el
    return m && m.readyState >= 2 && m.videoWidth ? { image: m, width: m.videoWidth, height: m.videoHeight } : null
  }

  function paint () {
    const on = showingAt(all.clips, t).at(-1).clip
    const p = pictureOf(on)
    if (all.clips[0].id === on.id && p) first = { width: p.width, height: p.height }
    if (only === on.id && p) {
      // The clip on its own, uncropped.
      const look = all.looks.get(on.id)
      const k = Math.min(1, room.width / p.width, room.height / p.height)
      canvas.width = Math.round(p.width * k)
      canvas.height = Math.round(p.height * k)
      gl.setImage(p.image, p)
      gl.draw({ ...look, crop: { box: { x: 0, y: 0, w: 1, h: 1 }, rotate: 0, flip: false, straighten: look.crop.straighten } }, { scale: k })
      ctx.drawImage(gl.canvas, 0, 0, canvas.width, canvas.height)
      return
    }
    const size = sizeOf(all, first || p || { width: 1920, height: 1080 })
    const k = Math.min(1, room.width / size.width, room.height / size.height)
    const [w, h] = [Math.max(2, Math.round(size.width * k)), Math.max(2, Math.round(size.height * k))]
    // (Still finding its place: the frame before stays, not black.)
    if (!pictureOf(on) && !reels.get(on.id)?.missing) return
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
    compose(ctx, gl, all, Math.min(t, all.length - 1), pictureOf)
  }

  function setPlaying (on) {
    if (on === playing) return
    playing = on
    if (on) {
      if (t >= all.length - SECOND / 30) t = 0
      if (!audio) { audio = new AudioContext(); for (const r of reels.values()) if (r.el) wire(r, r.el) }
      audio.resume()
      clock = performance.now()
    } else for (const r of reels.values()) r.el?.pause()
    onState()
    wake()
  }

  return {
    ctx,
    get all () { return all },
    get time () { return t },
    get playing () { return playing },
    // The clip under the playhead, as it came: { image, width, height }.
    get under () { const on = showingAt(all.clips, t).at(-1); return { clip: on.clip, from: on.from, picture: pictureOf(on.clip) } },
    get first () { return first },
    seek (to) { t = Math.max(0, Math.min(to, all.length)); clock = performance.now(); wake() },
    play () { setPlaying(true) },
    pause () { setPlaying(false) },
    changed () { all = readAll(ydoc, duration); t = Math.min(t, all.length); wake() },
    setRoom (width, height) { room = { width: Math.max(80, width), height: Math.max(60, height) }; wake() },
    showWhole (id) { only = id; wake() },
    redraw: wake,
    destroy () { gone = true; cancelAnimationFrame(frame); for (const id of [...reels.keys()]) letGo(id); audio?.close(); gl.destroy() }
  }
}
