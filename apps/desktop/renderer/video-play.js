// Playing a video with its edits: the clips under the playhead, each a
// <video> (or a picture) of its own, drawn through commonPhotos' renderer
// onto one canvas with the titles over them, and their sound through Web
// Audio. Clips about to start are made ready ahead, so a cut plays without
// a stall. Saving (video-media.js) draws each frame with the same `compose`.

import { $t } from '@commonplace/words'
import { readClips, readOvers, readTitles, readSounds, readFrame, readCaptions, readCaptionLook, frameSize, lengthOf, showingAt, ownTime, loudnessAt, lookOf, readDrawing, SECOND } from '@commonplace/video/model'
import { insideOf, lookAt, movedBy, nowAt, placeOf } from '@commonplace/video/place'
import { readPaths } from '@commonplace/video/paths'
import { cutAt, readCutouts } from '@commonplace/video/cutout'
import { toneOf } from '@commonplace/video/sound'
import { readEdits, outputSize, isEdited as isGraded } from '@commonplace/photos/model'
import { createPhotoRenderer } from '@commonplace/photos/render'
import { talkIn } from '@commonplace/video/talk'
import { readShape } from '@commonplace/whiteboard/model'
import { facesIn, readyShapes } from '@commonplace/design/model'
import { readMotion } from '@commonplace/design/motion'
import { openFrame } from '@commonplace/design/still'
import { faceFor, facesReady, stackOf } from './typefaces.js'
import { el } from './ui.js'

const AHEAD = 2.5 * SECOND

// Everything there is to show, read once per change.
export function readAll (ydoc, duration) {
  const clips = readClips(ydoc, duration)
  const overs = readOvers(ydoc)
  return { clips, overs, titles: readTitles(ydoc), sounds: readSounds(ydoc), captions: readCaptions(ydoc), captionLook: readCaptionLook(ydoc), frame: readFrame(ydoc), paths: readPaths(ydoc), cutouts: readCutouts(ydoc), length: lengthOf(clips), looks: new Map([...clips, ...overs].map((c) => { const look = lookOf(ydoc, c.id); return [c.id, { ...readEdits(look), asFilmed: !isGraded(look) }] })) }
}

// The size of the first clip as it's cropped, which the whole video has
// unless it's given another, and the finished size. first: its own size.
const filmedSize = (all, first) => outputSize(first.width, first.height, all.looks.get(all.clips[0].id).crop)
export const sizeOf = (all, first) => { const s = filmedSize(all, first); return frameSize(all.frame, s.width, s.height) }

// The canvas's own names for how one picture goes over another.
const OVER = { normal: 'source-over', multiply: 'multiply', screen: 'screen', overlay: 'overlay', soft: 'soft-light', hard: 'hard-light', darken: 'darken', lighten: 'lighten', add: 'lighter', difference: 'difference', color: 'color', light: 'luminosity' }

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
    ctx.save()
    if (over < 1) enter(ctx, clip, over)
    drawPicture(ctx, gl, all, clip, p, t, from, over < 1)
    ctx.restore()
    if (light < 1) dim(ctx, '#000', over * (1 - light))
    if (over < 1 && clip.how === 'white') dim(ctx, '#fff', 1 - Math.abs(over * 2 - 1))
    if (over < 1 && clip.how === 'black') dim(ctx, '#000', 1 - Math.abs(over * 2 - 1))
  }
  for (const o of all.overs) {
    if (t < o.start || t >= o.end) continue
    const fade = Math.min(1, o.fadeIn ? (t - o.start) / o.fadeIn : 1, o.fadeOut ? (o.end - t) / o.fadeOut : 1)
    ctx.save()
    ctx.globalAlpha = fade * nowAt(all, ctx.canvas, o, t).opacity
    ctx.globalCompositeOperation = OVER[o.blend]
    if (o.kind === 'grade') {
      const look = all.looks.get(o.id)
      if (!look.asFilmed) { gl.setImage(ctx.canvas); gl.draw({ ...look, crop: WHOLE }); ctx.drawImage(gl.canvas, 0, 0, W, H) }
    } else {
      const from = o.hold ?? ownTime(o, t)
      const p = pictureOf(o, from)
      if (p) drawPicture(ctx, gl, all, { ...o, opacity: 1, keys: o.keys && { ...o.keys, opacity: undefined } }, p, t, from)
      else whole = false
    }
    ctx.restore()
  }
  ctx.globalAlpha = 1
  for (const title of all.titles) if (t >= title.start && t < title.end) drawTitle(ctx, nowAt(all, ctx.canvas, title, t), t)
  const caption = all.captions.findLast((c) => t >= c.start && t < c.end)
  if (caption) drawCaption(ctx, caption.text, all.captionLook)
  return whole
}
const WHOLE = { box: { x: 0, y: 0, w: 1, h: 1 }, rotate: 0, flip: false, straighten: 0, leanX: 0, leanY: 0, bow: 0 }

function dim (ctx, color, much) {
  ctx.globalAlpha = much
  ctx.fillStyle = color
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  ctx.globalAlpha = 1
}

// How a clip comes in over the one before, k of the way there. (What's drawn
// next is the clip coming in; the one before is on the canvas.)
function enter (ctx, { how }, k) {
  const { width: W, height: H } = ctx.canvas
  const eased = k * k * (3 - 2 * k)
  const only = (x, y, w, h) => { ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip() }
  const larger = (by) => { ctx.translate(W / 2, H / 2); ctx.scale(by, by); ctx.translate(-W / 2, -H / 2) }
  if (how === 'wipe-left') only(W * (1 - eased), 0, W * eased, H)
  else if (how === 'wipe-right') only(0, 0, W * eased, H)
  else if (how === 'wipe-down') only(0, 0, W, H * eased)
  else if (how === 'slide' || how === 'push') {
    if (how === 'push') { ctx.drawImage(ctx.canvas, -W * eased, 0); only(W * (1 - eased), 0, W, H) }
    ctx.translate(W * (1 - eased), 0)
  } else if (how === 'zoom') {
    ctx.globalAlpha = k
    larger(1.5 - 0.5 * eased)
  } else if (how === 'blur') {
    const r = W * 0.03 * (1 - Math.abs(k * 2 - 1))
    // (A blur fades out at the edges, so they're moved out of the frame.)
    larger(1 + (4 * r) / H)
    if (r > 0.5) { ctx.filter = `blur(${r}px)`; if (k < 0.5) ctx.drawImage(ctx.canvas, 0, 0) }
    ctx.globalAlpha = eased
  } else if (how === 'black' || how === 'white') ctx.globalAlpha = k < 0.5 ? 0 : 1
  else ctx.globalAlpha = k
}

// A clip or an overlay, in its colors and where it's put. from: the moment
// of its source. entering: over another, so what its shape leaves empty is
// black rather than the other.
function drawPicture (ctx, gl, all, item, p, t, from, entering = false) {
  const { width: W, height: H } = ctx.canvas
  if (item.cut && all.cutouts.has(item.cutBy)) p = cutOut(p, all.cutouts.get(item.cutBy), from)
  const look = all.looks.get(item.id)
  const now = nowAt(all, ctx.canvas, item, t)
  const r = placeOf(ctx.canvas, item, look, p)
  const { k, w, h, x, y } = r
  const inside = insideOf(all, item, look, p, r, t, from)
  // (Drawn as large as it's ever needed: a size that changed with every
  // frame would shimmer.)
  const most = (item.keys?.size ? Math.max(...item.keys.size.map((q) => q.value)) : item.size) * (item.camera ? item.reach : 1) * (item.steady ? 1.2 : 1)
  if (!look.asFilmed) { gl.setImage(p.image, p); gl.draw(lookAt(all, look, from), { scale: Math.min(1, k * most) }) }
  if (entering && !item.over && (w < W || h < H)) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H) }
  if (now.opacity < 1) ctx.globalAlpha *= now.opacity
  const moved = movedBy(now, ctx.canvas)
  if (moved) ctx.transform(...moved)
  if (inside) { ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.transform(...inside) }
  ctx.drawImage(look.asFilmed ? p.image : gl.canvas, x, y, w, h)
}

// A picture with only what it's of (video/cutout.js).
let pad = null // { mask, whole }: kept, since it's done for every frame
function cutOut (p, cut, from) {
  pad ||= { mask: new OffscreenCanvas(1, 1), whole: new OffscreenCanvas(1, 1) }
  const { mask, whole } = pad
  if (mask.width !== cut.w || mask.height !== cut.h) Object.assign(mask, { width: cut.w, height: cut.h })
  const m = mask.getContext('2d')
  const image = m.createImageData(cut.w, cut.h)
  const solid = cutAt(cut, from)
  for (let i = 0; i < solid.length; i++) image.data[i * 4 + 3] = solid[i]
  m.putImageData(image, 0, 0)
  const [w, h] = [p.image.videoWidth || p.image.displayWidth || p.image.width, p.image.videoHeight || p.image.displayHeight || p.image.height]
  Object.assign(whole, { width: w, height: h }) // (which clears it)
  const c = whole.getContext('2d')
  c.drawImage(p.image, 0, 0, w, h)
  c.globalCompositeOperation = 'destination-in'
  c.imageSmoothingQuality = 'high'
  c.drawImage(mask, 0, 0, w, h)
  return { ...p, image: whole }
}

const TITLE_FADE = SECOND / 4

function layTitle (ctx, title) {
  const { width: W, height: H } = ctx.canvas
  const px = title.size * H
  ctx.font = `${title.weight} ${px}px ${stackOf(title.font)}`
  const lines = (title.text || ' ').split('\n')
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width))
  const step = px * 1.2
  return { lines, px, step, w: w + px * 0.7, h: lines.length * step + px * 0.3, x: title.x * W, y: title.y * H }
}

// Where a title is, in the frame: { x, y, w, h }, 0..1 (before it's turned).
export function titleBox (ctx, title) {
  const { width: W, height: H } = ctx.canvas
  ctx.save()
  const b = layTitle(ctx, title)
  ctx.restore()
  return { x: (b.x - b.w / 2) / W, y: (b.y - b.h / 2) / H, w: b.w / W, h: b.h / H }
}

function drawTitle (ctx, title, t) {
  const coming = Math.min(1, (t - title.start + SECOND / 30) / TITLE_FADE)
  const near = Math.min(coming, (title.end - t) / TITLE_FADE)
  const { height: H, width: W } = ctx.canvas
  ctx.save()
  const b = layTitle(ctx, title)
  ctx.globalAlpha = title.opacity * (title.comes === 'none' || title.comes === 'type' ? 1 : Math.max(0, near))
  const away = (1 - near) ** 2
  if (title.comes === 'rise') b.y += (coming < 1 ? 1 : -1) * away * H * 0.06
  if (title.comes === 'slide') b.x += (coming < 1 ? -1 : 1) * away * W * 0.12
  if (title.comes === 'type') {
    // (Twenty letters a second, or as many as it takes to be done halfway.)
    const letters = title.text.length
    let left = Math.ceil(((t - title.start) / SECOND) * Math.max(20, (letters * 2 * SECOND) / (title.end - title.start)))
    b.widths = b.lines.map((l) => ctx.measureText(l).width)
    b.lines = b.lines.map((l) => { const some = l.slice(0, Math.max(0, left)); left -= l.length; return some })
  }
  if (title.turn) { ctx.translate(b.x, b.y); ctx.rotate((title.turn * Math.PI) / 180); ctx.translate(-b.x, -b.y) }
  drawWords(ctx, title, b)
  ctx.restore()
}

const CAPTION = ['Inter', 600]
export const captionFace = () => faceFor(...CAPTION)
// A caption along the bottom (or the top), its long lines broken to fit.
function drawCaption (ctx, text, { size, plate, top }) {
  if (!text.trim()) return
  const { width: W, height: H } = ctx.canvas
  // (On a tall picture its width is what's short.)
  const title = { size: Math.min(size, (size * W * 1.2) / H), font: CAPTION[0], weight: CAPTION[1], align: 'center', outline: 0, shadow: 0.6, color: '#ffffff', plate, x: 0.5, y: 0.5 }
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
  } else if (title.shadow) {
    ctx.shadowColor = `rgba(0, 0, 0, ${0.92 * title.shadow})`
    ctx.shadowBlur = b.px * 0.22
    ctx.shadowOffsetY = b.px * 0.03
  }
  ctx.textBaseline = 'middle'
  // (Written letter by letter, each line starts where the whole one will.)
  const { align } = title
  const inside = b.w / 2 - b.px * 0.35
  ctx.textAlign = b.widths ? 'left' : align
  const at = (i) => (b.widths ? b.x + (align === 'left' ? -inside : align === 'right' ? inside - b.widths[i] : -b.widths[i] / 2) : align === 'left' ? b.x - inside : align === 'right' ? b.x + inside : b.x)
  const each = (draw) => b.lines.forEach((l, i) => draw(l, at(i), b.y + (i - (b.lines.length - 1) / 2) * b.step + b.px * 0.03))
  if (title.outline) {
    ctx.lineJoin = 'round'
    ctx.lineWidth = b.px * 0.24 * title.outline
    ctx.strokeStyle = parseInt(title.color.slice(3, 5), 16) > 128 ? '#141311' : '#ffffff'
    each((l, x, y) => ctx.strokeText(l, x, y))
    ctx.shadowColor = 'transparent'
  }
  ctx.fillStyle = title.color
  each((l, x, y) => ctx.fillText(l, x, y))
}

// ---- the player --------------------------------------------------------------------------------

// url(source): the address of '' (this video) or another file, a promise.
// sizeOf(source): how big it really is, when a lighter copy plays for it.
// loud: the files' loudness (video-loud.js), for music that dips under talk.
// onSize(): how big the video comes out is known, or another.
// onFrame(t): after each frame is drawn. onState(): playing or not.
// A frame of a design kept in the video, ready to be drawn at any moment, or
// null when it isn't there. (No larger than a video needs it.)
export async function openDrawing (ydoc, item) {
  const kept = readDrawing(ydoc, item.source)
  const open = kept && openFrame(kept.bytes)
  if (!open) return null
  const { movingFrame, measureWith } = await import('./motion-draw.js')
  const measure = measureWith()
  try {
    const shapes = () => readyShapes(open.ydoc, undefined, measure)
    await facesReady(facesIn(shapes()))
    measure.version = 1
    const side = Math.max(kept.w, kept.h)
    const moving = await movingFrame({ shapes: shapes(), motion: readMotion(open.ydoc), frame: open.frame, scale: side > 1920 ? 1920 / side : side < 720 ? 720 / side : 1, clear: !item.plain })
    const loops = readShape(open.ydoc, open.frame).loops !== false
    return { ...moving, when: (us) => { const t = us / 1000; return !kept.lasts ? 0 : t < moving.lasts ? t : loops ? t % moving.lasts : moving.lasts } }
  } finally { open.ydoc.destroy() }
}

export function createPlayer ({ ydoc, duration, url, sizeOf: realSize = () => null, canvas, loud, onFrame = () => {}, onState = () => {}, onSize = () => {}, onMissing = () => {} }) {
  const gl = createPhotoRenderer(document.createElement('canvas'), { onReady: () => wake(), face: faceFor })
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
  let only = null // (a clip shown by itself, to crop it or paint on it)
  // A smaller picture while playing, where drawing takes too long for this
  // computer to keep up. Standing still, it's always the whole of it.
  let ease = 1
  let took = 0
  let shown = { width: 0, height: 0 }

  // How much someone's talking, worked out again when the clips change or
  // more of their loudness is known.
  let talk = null
  function talking () {
    if (!all.sounds.some((s) => s.duck)) return null
    if (talk?.all !== all || talk.version !== loud.version) talk = { all, version: loud.version, at: talkIn(all.clips, (source) => loud.of(source)) }
    return talk.at
  }

  // Its words are drawn again once their typefaces are here.
  const letters = () => { for (const f of [...all.titles.map((t) => faceFor(t.font, t.weight)), all.captions.length ? captionFace() : true]) if (f !== true) f.then(() => wake()) }
  const wake = () => { if (!frame && !gone) frame = requestAnimationFrame(tick) }

  const drawnAt = (item) => readDrawing(ydoc, item.source)?.at // (another when it's brought in again)
  function reelOf (item) {
    const have = reels.get(item.id)
    const sort = item.kind === 'design' ? `${item.plain}|${drawnAt(item)}` : ''
    if (have && have.source === item.source && have.sort === sort) return have
    if (have) letGo(item.id)
    const r = { source: item.source, sort, el: null, image: null, moving: null, missing: false }
    reels.set(item.id, r)
    if (item.kind === 'design') {
      openDrawing(ydoc, item).then((moving) => {
        if (!moving) throw new Error($t('missing'))
        if (reels.get(item.id) !== r) { moving.close(); return }
        r.moving = moving
        r.canvas = Object.assign(document.createElement('canvas'), { width: moving.width, height: moving.height })
        wake()
      }).catch(() => { r.missing = true; onMissing(item); wake() })
      return r
    }
    url(item.source).then(async (src) => {
      if (reels.get(item.id) !== r) return
      if (!src) throw new Error($t('missing'))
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
    r.from = audio.createMediaElementSource(media)
    r.tone = null
    r.gain.connect(audio.destination)
  }

  // Its bass, treble and rumble, as filters between it and its loudness.
  function setTone (r, item) {
    const tone = toneOf(item)
    const sig = JSON.stringify(tone)
    if (r.tone === sig) return
    r.tone = sig
    r.from.disconnect()
    let last = r.from
    for (const f of tone) {
      const node = audio.createBiquadFilter()
      node.type = f.type
      node.frequency.value = f.frequency
      node.gain.value = f.gain
      last.connect(node)
      last = node
    }
    last.connect(r.gain)
  }

  function letGo (id) {
    const r = reels.get(id)
    reels.delete(id)
    r.image?.close()
    r.moving?.close()
    r.gain?.disconnect()
    if (r.el) { r.el.pause(); r.el.removeAttribute('src'); r.el.load() }
  }

  // Puts a clip's player where it should be. Returns whether it's there.
  function keep (item, want, running) {
    const r = reelOf(item)
    if (r.missing || r.image || r.moving) return true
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
      const ready = showing.every(({ clip, from }) => keep(clip, from, clip.hold == null))
      if (ready) {
        const m = reels.get(lead.clip.id)?.el
        const by = (now - clock) * 1000
        const told = m && !m.ended && lead.clip.hold == null ? lead.clip.start + (m.currentTime * SECOND - lead.clip.in) / lead.clip.speed : null
        t = told != null && Math.abs(told - (t + by)) < SECOND / 4 ? Math.max(t, told) : t + by
      }
      if (t >= all.length) { t = all.length; setPlaying(false) }
    }
    clock = now
    const on = new Set()
    for (const { clip, from } of showingAt(all.clips, t)) { on.add(clip.id); if (!playing) keep(clip, from, false) }
    for (const o of all.overs) if (o.kind !== 'grade' && t < o.end && o.start < t + AHEAD) { on.add(o.id); keep(o, o.hold ?? Math.max(o.in, ownTime(o, t)), playing && t >= o.start && o.hold == null) }
    for (const s of all.sounds) if (t < s.end && s.start < t + AHEAD) { on.add(s.id); keep(s, Math.max(s.in, s.in + t - s.start), playing && t >= s.start) }
    const next = all.clips.find((c) => c.start > t && c.start < t + AHEAD)
    if (next && !on.has(next.id)) { on.add(next.id); keep(next, next.hold ?? next.in, false) }
    // (The first clip says how big the video is: held until it has.)
    const head = all.clips[0]
    if (!first && !on.has(head.id)) { on.add(head.id); keep(head, head.hold ?? head.in, false) }
    for (const id of [...reels.keys()]) if (!on.has(id)) letGo(id)
    if (audio) {
      const hear = (item, next, talk) => { const r = reels.get(item.id); if (r?.gain) { r.gain.gain.value = loudnessAt(item, t, next, talk); setTone(r, item) } }
      all.clips.forEach((c, i) => hear(c, all.clips[i + 1]))
      for (const o of all.overs) hear(o)
      for (const s of all.sounds) hear(s, null, talking())
    }
    const began = performance.now()
    paint()
    if (playing) {
      took = took * 0.9 + (performance.now() - began) * 0.1
      if (took > 26 && ease > 0.35) { ease *= 0.8; took = 16 } else if (took < 7 && ease < 1) { ease = Math.min(1, ease * 1.1); took = 16 }
    }
    onFrame(t)
    if (playing) wake()
  }

  const pictureOf = (clip, from = clip.in) => {
    const r = reels.get(clip.id)
    if (r?.moving) {
      const g = r.canvas.getContext('2d')
      g.clearRect(0, 0, r.canvas.width, r.canvas.height)
      r.moving.drawNow(g, r.moving.when(from), wake)
      return { image: r.canvas, width: r.canvas.width, height: r.canvas.height }
    }
    if (r?.image) return { image: r.image, width: r.image.width, height: r.image.height }
    const m = r?.el
    return m && m.readyState >= 2 && m.videoWidth ? { image: m, width: m.videoWidth, height: m.videoHeight, ...realSize(clip.source) } : null
  }

  function paint () {
    const on = showingAt(all.clips, t).at(-1).clip
    const p = pictureOf(on)
    const head = all.clips[0].id === on.id ? p : first ? null : pictureOf(all.clips[0])
    if (head && (first?.width !== head.width || first.height !== head.height)) { first = { width: head.width, height: head.height }; onSize(); wake() }
    const alone = only && [...all.clips, ...all.overs].find((c) => c.id === only.id)
    const q = alone && (alone.kind === 'grade' ? { image: canvas, ...shown } : pictureOf(alone))
    if (alone && alone.kind !== 'grade' && q && t >= alone.start && t < alone.end) {
      // On its own: uncropped, to crop it, or as it is, to paint on.
      const look = lookAt(all, all.looks.get(alone.id), alone.hold ?? ownTime(alone, t))
      const edits = only.uncropped ? { ...look, crop: { ...look.crop, box: WHOLE.box, rotate: 0, flip: false } } : look
      const out = outputSize(q.width, q.height, edits.crop)
      const k = Math.min(room.width / out.width, room.height / out.height)
      gl.setImage(q.image, q)
      gl.draw(edits, { scale: k, ...only.more?.() })
      shown = { width: gl.canvas.width, height: gl.canvas.height }
      canvas.width = shown.width
      canvas.height = shown.height
      ctx.drawImage(gl.canvas, 0, 0)
      return
    }
    const size = sizeOf(all, first || p || { width: 1920, height: 1080 })
    const k = Math.min(room.width / size.width, room.height / size.height)
    shown = { width: Math.max(2, Math.round(size.width * k)), height: Math.max(2, Math.round(size.height * k)) }
    const [w, h] = playing ? [Math.round(shown.width * ease), Math.round(shown.height * ease)] : [shown.width, shown.height]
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

  letters()
  return {
    ctx,
    get all () { return all },
    get time () { return t },
    get playing () { return playing },
    // The clip under the playhead, as it came: { image, width, height }.
    get under () { const on = showingAt(all.clips, t).at(-1); return { clip: on.clip, from: on.from, picture: pictureOf(on.clip) } },
    get filmed () { return filmedSize(all, first || { width: 1920, height: 1080 }) },
    get first () { return first },
    // (How large it shows, whatever it's drawn at.)
    get shown () { return shown },
    pictureOf,
    seek (to) { t = Math.max(0, Math.min(to, all.length)); clock = performance.now(); wake() },
    play () { setPlaying(true) },
    pause () { setPlaying(false) },
    changed () { all = readAll(ydoc, duration); letters(); t = Math.min(t, all.length); wake() },
    setRoom (width, height) { room = { width: Math.max(80, width), height: Math.max(60, height) }; wake() },
    // One clip by itself: { id, uncropped, more(): what else to tell the
    // renderer }. null: everything.
    showAlone (what) { only = what; wake() },
    redraw: wake,
    // (What plays for a source is another file now.)
    again (source) { for (const [id, r] of [...reels]) if (r.source === source) letGo(id); wake() },
    destroy () { gone = true; cancelAnimationFrame(frame); for (const id of [...reels.keys()]) letGo(id); audio?.close(); gl.destroy() }
  }
}
