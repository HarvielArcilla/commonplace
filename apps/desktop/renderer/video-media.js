// Reading and writing video files (Mediabunny over the browser's own
// decoders and encoders): small pictures and loudness for the timeline, and
// the finished video. Loaded when a video is edited.

import { $t } from '@commonplace/words'
import { Conversion, Input, UrlSource, ALL_FORMATS, CanvasSink, AudioBufferSink, Output, StreamTarget, Mp4OutputFormat, MovOutputFormat, WebMOutputFormat, MkvOutputFormat, CanvasSource, AudioSampleSource, AudioSample, Quality, getFirstEncodableVideoCodec, getFirstEncodableAudioCodec } from 'mediabunny'
import { SECOND, lengthOf, showingAt, ownTime } from '@commonplace/video/model'
import { mix, atRate } from '@commonplace/video/sound'
import { talkIn, PEAKS } from '@commonplace/video/talk'
import { createPhotoRenderer } from '@commonplace/photos/render'
import { faceFor } from './typefaces.js'
import { readAll, captionFace, compose, openDrawing, sizeOf } from './video-play.js'

const RATE = 48000

export const openMedia = (src) => new Input({ source: new UrlSource(src, { getRetryDelay: () => null }), formats: ALL_FORMATS })

export async function durationOf (src) {
  const input = openMedia(src)
  try { return Math.round((await input.computeDuration()) * SECOND) } finally { input.dispose() }
}

// ---- for the timeline ----------------------------------------------------------------------------

// Small pictures of a video at given moments (seconds), one at a time as
// they're ready.
export function thumbnails (src, height) {
  const input = openMedia(src)
  const sink = input.getPrimaryVideoTrack().then((track) => track && new CanvasSink(track, { height, poolSize: 0 }))
  return {
    async * at (seconds) { const s = await sink; if (s) for await (const w of s.canvasesAtTimestamps(seconds)) yield w?.canvas || null },
    close: () => input.dispose()
  }
}

// Pictures of a file at moments of it (microseconds, one after another), for
// as long as `each(picture, at)` takes with them.
export async function picturesAt (src, moments, each) {
  const input = openMedia(src)
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track || !(await track.canDecode())) throw new Error($t('This computer can’t decode this type of video.'))
    const sink = new CanvasSink(track, { width: Math.min(640, await track.getDisplayWidth()), poolSize: 1 })
    let i = 0
    for await (const got of sink.canvasesAtTimestamps(moments.map((t) => t / SECOND))) { if (got) await each(got.canvas, moments[i]); i++ }
  } finally { input.dispose() }
}

// Every picture of a video between two moments (microseconds), small: { at,
// rgba, w, h }. back: the last first (read a second at a time, since a video
// can only be read forward).
export async function * smallPictures (src, { from, to, width, back = false }) {
  const input = openMedia(src)
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track || !(await track.canDecode())) throw new Error($t('This computer can’t decode this type of video.'))
    const sink = new CanvasSink(track, { width: Math.min(width, await track.getDisplayWidth()), poolSize: 2 })
    const read = async function * (a, b) {
      for await (const { canvas, timestamp } of sink.canvases(a / SECOND, b / SECOND)) {
        const at = Math.round(timestamp * SECOND)
        const [w, h] = [canvas.width, canvas.height]
        yield { at, w, h, rgba: canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data }
      }
    }
    if (!back) { yield * read(from, to); return }
    let last = Infinity
    for (let b = to; b > from; b -= SECOND) {
      const some = []
      for await (const p of read(Math.max(from, b - SECOND), b)) if (p.at < last) some.push(p)
      if (some.length) last = some[0].at
      yield * some.reverse()
    }
  } finally { input.dispose() }
}

// How loud a file is, over and over: PEAKS values (0..1) for each second,
// told as they're found.
export async function loudness (src, tell, stopped = () => false) {
  const input = openMedia(src)
  try {
    const track = await input.getPrimaryAudioTrack()
    if (!track || !(await track.canDecode())) return
    const out = new Float32Array(Math.ceil((await input.computeDuration()) * PEAKS) + 1)
    let n = 0
    for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers()) {
      if (stopped()) return
      const data = buffer.getChannelData(0)
      for (let i = 0; i < data.length; i += 4) {
        const k = Math.floor((timestamp + i / buffer.sampleRate) * PEAKS)
        if (k >= 0 && k < out.length && Math.abs(data[i]) > out[k]) out[k] = Math.abs(data[i])
      }
      if (++n % 400 === 0) { tell(out); await new Promise((resolve) => setTimeout(resolve)) }
    }
    tell(out)
  } finally { input.dispose() }
}

// ---- lighter copies (video-light.js) --------------------------------------------------------------

const LIGHT = 960 // the longer side
const HEAVY = { pixels: 2000 * 1100, bits: 30e6 }

// Whether a video is a lot to play while it's edited, and how big it is.
export async function weigh (src) {
  const input = openMedia(src)
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track || !(await track.canDecode())) return { heavy: false }
    const [width, height] = [await track.getDisplayWidth(), await track.getDisplayHeight()]
    const { averageBitrate } = await track.computePacketStats(200)
    return { width, height, heavy: width * height > HEAVY.pixels || averageBitrate > HEAVY.bits }
  } finally { input.dispose() }
}

export async function planLight (src) {
  const input = openMedia(src)
  const track = await input.getPrimaryVideoTrack()
  const [w, h] = [await track.getDisplayWidth(), await track.getDisplayHeight()]
  const k = Math.min(1, LIGHT / Math.max(w, h))
  const size = { width: Math.round((w * k) / 2) * 2, height: Math.round((h * k) / 2) * 2 }
  const made = await choose('mp4', size)
  const bits = 2.5e6
  return { input, size, bits, ...made, bytes: Math.round(((bits + 128e3) * (await input.computeDuration())) / 8) }
}

export async function makeLight ({ input, size, bits, format, video, audio }, { write, tell, signal }) {
  const output = new Output({ format, target: new StreamTarget(new WritableStream({ write: (c) => write(c.position, c.data) }), { chunked: true, chunkSize: 4 * 1024 * 1024 }) })
  try {
    // (Whole pictures often, so going anywhere in it is quick.)
    const work = await Conversion.init({ input, output, tracks: 'primary', showWarnings: false, video: { ...size, fit: 'fill', codec: video, quality: new Quality({ bitrate: bits }), keyFrameInterval: 0.5, forceTranscode: true }, audio: audio ? { codec: audio, quality: new Quality({ bitrate: 128e3 }) } : { discard: true } })
    if (!work.isValid) throw new Error($t('A proxy can’t be created for this type of video.'))
    work.onProgress = tell
    signal.addEventListener('abort', () => work.cancel(), { once: true })
    await work.execute()
    if (signal.aborted) throw new Error($t('Stopped.'))
  } finally { input.dispose() }
}

// ---- the finished video ----------------------------------------------------------------------------

const KINDS = { mp4: Mp4OutputFormat, m4v: Mp4OutputFormat, mov: MovOutputFormat, webm: WebMOutputFormat, mkv: MkvOutputFormat }
export const canWrite = (ext) => ext in KINDS

// What this computer can make, for a kind of file (or the one that opens in
// the most places).
export async function choose (ext, size) {
  const wanted = ext in KINDS ? ext : 'mp4'
  for (const kind of new Set([wanted, 'mp4', 'webm'])) {
    const format = new KINDS[kind]()
    const video = await getFirstEncodableVideoCodec(format.getSupportedVideoCodecs().filter((c) => ['avc', 'vp9', 'av1', 'vp8'].includes(c)), size)
    const audio = await getFirstEncodableAudioCodec(format.getSupportedAudioCodecs().filter((c) => ['aac', 'opus'].includes(c)), { numberOfChannels: 2, sampleRate: RATE })
    // (A .mov or .mp4 without H.264 opens in few places: better a .webm.)
    if (video && (video === 'avc' || kind === 'webm' || kind === wanted)) return { ext: kind, format, video, audio }
  }
  throw new Error($t('This computer has no video encoder available.'))
}

// Works out how the video will be saved: its size, frames a second, kind of
// file, and about how many bytes. url: as for the player.
export async function plan ({ ydoc, duration, url, ext = 'mp4' }) {
  const all = readAll(ydoc, duration)
  const inputs = new Map()
  const drawings = new Map() // (designs over it, each by itself)
  for (const item of [...all.clips, ...all.overs, ...all.sounds]) {
    if (inputs.has(item.source) || item.kind === 'grade') continue
    if (item.kind === 'design') {
      const moving = await openDrawing(ydoc, item)
      if (!moving) throw new Error($t('“{name}” can’t be read any more. Remove it and add it again.', { name: item.name || $t('A design') }))
      drawings.set(item.id, { moving, canvas: new OffscreenCanvas(moving.width, moving.height) })
      continue
    }
    const src = await url(item.source)
    if (!src) throw new Error($t('“{name}” isn’t on this computer, so the video can’t be exported yet.', { name: item.name || $t('A clip') }))
    inputs.set(item.source, item.kind === 'picture' ? { image: await createImageBitmap(await (await fetch(src)).blob()) } : { src, input: openMedia(src) })
  }
  let fps = 0
  let rate = 0 // bits a second for each pixel
  let first = null
  for (const c of all.clips) {
    const { image, input } = inputs.get(c.source)
    if (image) { first ||= { width: image.width, height: image.height }; continue }
    const track = await input.getPrimaryVideoTrack()
    if (!track) throw new Error($t('This file contains no video.'))
    if (!(await track.canDecode())) throw new Error($t('This computer can’t decode this type of video.'))
    const [width, height] = [await track.getDisplayWidth(), await track.getDisplayHeight()]
    first ||= { width, height }
    const stats = await track.computePacketStats(120)
    fps = Math.max(fps, stats.averagePacketRate)
    rate = Math.max(rate, stats.averageBitrate / (width * height))
  }
  // (The nearest everyday rate that loses nothing: phones only come near
  // one, and their files say an average.)
  fps = [24000 / 1001, 24, 25, 30000 / 1001, 30, 50, 60000 / 1001, 60].find((r) => r >= (fps || 30) - 0.4) || 60
  const size = sizeOf(all, first)
  const pixels = size.width * size.height
  const bits = Math.round(Math.max(1e6, Math.min(80e6, Math.max(rate * pixels, pixels * fps * 0.07))))
  return { all, inputs, drawings, fps, size, bits, ...await choose(ext, size), bytes: Math.round(((bits + 192e3) * (lengthOf(all.clips) / SECOND)) / 8), close () { for (const i of inputs.values()) { i.input?.dispose(); i.image?.close() } for (const d of drawings.values()) d.moving.close() } }
}

// A clip's sound at RATE, from its `in` to its `out`.
async function * soundOf (input, item) {
  const track = await input.getPrimaryAudioTrack()
  if (!track || !(await track.canDecode())) return
  const [from, to] = [item.in / SECOND, item.out / SECOND]
  const rate = await track.getSampleRate()
  async function * pieces () {
    let at = from
    for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers(from, to)) {
      const [l, r] = [buffer.getChannelData(0), buffer.getChannelData(Math.min(1, buffer.numberOfChannels - 1))]
      // (Silence where the file has none, and nothing twice.)
      const gap = Math.round((timestamp - at) * rate)
      if (gap > 2) yield [new Float32Array(gap), new Float32Array(gap)]
      const skip = gap < -2 ? Math.min(l.length, -gap) : 0
      if (skip < l.length) yield [l.slice(skip), r.slice(skip)]
      at = Math.max(at, timestamp + buffer.length / rate)
    }
  }
  yield * atRate(pieces(), rate, RATE)
}

// Makes the video. write(position, bytes) puts it on the disk, a piece at a
// time; tell(0..1) says how far along; signal stops it.
export async function make (p, { write, tell = () => {}, signal }) {
  const { all, inputs, drawings, fps, size, bits } = p
  const canvas = new OffscreenCanvas(size.width, size.height)
  const ctx = canvas.getContext('2d', { alpha: false })
  ctx.imageSmoothingQuality = 'high'
  const gl = createPhotoRenderer(document.createElement('canvas'), { maskMax: 2048, face: faceFor })
  const output = new Output({ format: p.format, target: new StreamTarget(new WritableStream({ write: (c) => write(c.position, c.data) }), { chunked: true, chunkSize: 4 * 1024 * 1024 }) })
  const picture = new CanvasSource(canvas, { codec: p.video, quality: new Quality({ bitrate: bits }), keyFrameInterval: 2 })
  output.addVideoTrack(picture, { frameRate: fps })
  const heard = p.audio && (await Promise.all([...inputs.values()].map((i) => i.input?.getPrimaryAudioTrack()))).some(Boolean)
  const sound = heard ? new AudioSampleSource({ codec: p.audio, quality: new Quality({ bitrate: 192e3 }) }) : null
  if (sound) output.addAudioTrack(sound)
  const frames = Math.max(1, Math.round((all.length / SECOND) * fps))
  const timeOf = (n) => Math.min(all.length - 1, Math.round((n / fps) * SECOND))

  // The clips and overlays with a picture at t, and where in each.
  const onAt = (t) => [...showingAt(all.clips, t), ...all.overs.filter((o) => o.kind !== 'grade' && t >= o.start && t < o.end).map((o) => ({ clip: o, from: o.hold ?? ownTime(o, t) }))]
  for (const look of all.looks.values()) await gl.ready(look)
  await Promise.all([...all.titles.map((t) => faceFor(t.font, t.weight)), all.captions.length ? captionFace() : null])

  // Each clip's frames, asked for in order, so nothing's decoded twice.
  const reels = new Map()
  async function frameOf (clip) {
    let r = reels.get(clip.id)
    if (!r) {
      const moments = function * () {
        for (let n = 0; n < frames; n++) for (const x of onAt(timeOf(n))) if (x.clip === clip) yield x.from / SECOND
      }
      const track = await inputs.get(clip.source).input.getPrimaryVideoTrack()
      r = { from: new CanvasSink(track, { poolSize: 2 }).canvasesAtTimestamps(moments()), last: null }
      reels.set(clip.id, r)
    }
    const { value } = await r.from.next()
    // (Nothing there, such as a picture that starts after the sound: the one before.)
    if (value) r.last = { image: value.canvas, width: value.canvas.width, height: value.canvas.height }
    return r.last
  }
  const stopped = () => { if (signal?.aborted) throw Object.assign(new Error($t('Stopped.')), { stopped: true }) }

  try {
    await output.start()
    const pictures = (async () => {
      for (let n = 0; n < frames; n++) {
        stopped()
        const t = timeOf(n)
        const now = new Map()
        for (const { clip, from } of onAt(t)) {
          const drawn = drawings.get(clip.id)
          if (drawn) {
            const { moving, canvas: own } = drawn
            const g = own.getContext('2d')
            g.clearRect(0, 0, own.width, own.height)
            await moving.draw(g, moving.when(from))
            now.set(clip, { image: own, width: own.width, height: own.height })
            continue
          }
          const { image } = inputs.get(clip.source)
          now.set(clip, image ? { image, width: image.width, height: image.height } : await frameOf(clip))
        }
        for (const [id, r] of reels) if ([...all.clips, ...all.overs].find((c) => c.id === id).end <= t) { await r.from.return(); reels.delete(id) }
        compose(ctx, gl, all, t, (clip) => now.get(clip))
        await picture.add(n / fps, 1 / fps)
        if (n % 5 === 0) tell(n / frames)
      }
      picture.close()
    })()
    const sounds = (async () => {
      if (!sound) return
      let at = 0
      let talk = null
      if (all.sounds.some((s) => s.duck)) {
        const loud = new Map()
        for (const { source, kind } of all.clips) if (kind === 'video' && !loud.has(source)) { loud.set(source, null); await loudness(inputs.get(source).src, (values) => loud.set(source, values), () => signal?.aborted) }
        talk = talkIn(all.clips, (source) => loud.get(source))
      }
      const open = async (item) => { const { input } = inputs.get(item.source); return input && item.hold == null ? soundOf(input, item) : null }
      for await (const [l, r] of mix({ clips: all.clips, sounds: [...all.sounds, ...all.overs.filter((o) => o.kind === 'video')], length: all.length, rate: RATE, open, talk })) {
        stopped()
        const data = new Float32Array(l.length * 2)
        data.set(l)
        data.set(r, l.length)
        const s = new AudioSample({ data, format: 'f32-planar', numberOfChannels: 2, sampleRate: RATE, timestamp: at / RATE })
        await sound.add(s)
        s.close()
        at += l.length
      }
      sound.close()
    })()
    // (Both at once: the file has them side by side.)
    await Promise.all([pictures, sounds])
    await output.finalize()
    tell(1)
  } catch (err) {
    await output.cancel().catch(() => {})
    throw err
  } finally {
    for (const r of reels.values()) await r.from.return?.()
    gl.destroy()
  }
}
