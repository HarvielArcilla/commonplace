// A frame that moves, as a file: a video, one with nothing behind it to lay
// over another (.webm, the kind that keeps what's see-through), or a GIF.
// Loaded when one is saved.

import { $t, decimal } from '@commonplace/words'
import { Output, BufferTarget, CanvasSource, EncodedPacket, EncodedVideoPacketSource, Quality, WebMOutputFormat } from 'mediabunny'
import { GIFEncoder, quantize, applyPalette } from 'gifenc'
import { movingFrame } from './motion-draw.js'
import { choose } from './video-media.js'
import { toast } from './ui.js'

const FPS = 30
const even = (n) => Math.max(2, Math.round(n / 2) * 2)

export async function saveMoving (what, format) {
  const f = what.shapes.find((s) => s.id === what.frame)
  const [most, least] = format === 'gif' ? [800, 0] : [1920, 720]
  const side = Math.max(f.w, f.h)
  const scale = side > most ? most / side : side < least ? least / side : 1
  const moving = await movingFrame({ ...what, scale, clear: format === 'webm' })
  return saveFrames(moving, format, { loops: f.loops !== false, name: what.name })
}

// Anything that can draw itself at a time: { width, height, lasts, every?
// (how long each picture of a GIF is), draw(ctx, t), close() }.
export async function saveFrames (moving, format, { loops = true, name } = {}) {
  toast($t('Creating…'), null, { timeout: 120000 })
  try {
    const bytes = await (format === 'gif' ? gif(moving, loops) : video(moving, format))
    return { payload: { bytes: bytes.bytes, ext: bytes.ext, name }, note: $t('{n} seconds', { n: decimal(moving.lasts / 1000) }) }
  } finally { moving.close() }
}

const bitsFor = ({ width, height }) => Math.max(2e6, Math.min(30e6, width * height * FPS * 0.12))
const framesOf = (moving) => Math.max(1, Math.round((moving.lasts / 1000) * FPS))

async function video (moving, format) {
  const canvas = new OffscreenCanvas(even(moving.width), even(moving.height))
  if (format === 'webm') return seeThrough(moving, canvas)
  const ctx = canvas.getContext('2d', { alpha: false })
  const how = await choose('mp4', { width: canvas.width, height: canvas.height })
  const output = new Output({ format: how.format, target: new BufferTarget() })
  const picture = new CanvasSource(canvas, { codec: how.video, quality: new Quality({ bitrate: bitsFor(canvas) }), keyFrameInterval: 2 })
  output.addVideoTrack(picture, { frameRate: FPS })
  await output.start()
  for (let n = 0; n < framesOf(moving); n++) {
    await moving.draw(ctx, (n / FPS) * 1000)
    await picture.add(n / FPS, 1 / FPS)
  }
  picture.close()
  await output.finalize()
  return { bytes: new Uint8Array(output.target.buffer), ext: how.ext }
}

// A .webm keeps two pictures for each frame: its colors, and how much each
// point shows, as grays. (Mediabunny makes them in a worker of its own from
// text, which this app's rules don't let any code do; so they're made here.)
async function seeThrough (moving, canvas) {
  const { width, height } = canvas
  const config = { codec: 'vp09.00.40.08', width, height, bitrate: bitsFor(canvas), framerate: FPS, latencyMode: 'quality' }
  if (!(await VideoEncoder.isConfigSupported(config)).supported) throw new Error($t('This computer can’t create that type of video.'))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const made = [[], []] // the chunks of each, in order
  let about = null
  let failed = null
  const encoders = made.map((list, i) => {
    const e = new VideoEncoder({ output: (chunk, meta) => { list.push(chunk); if (!i && meta?.decoderConfig) about = meta }, error: (err) => { failed = err } })
    e.configure({ ...config, bitrate: i ? config.bitrate / 3 : config.bitrate })
    return e
  })
  const add = (e, data, format, n) => { const f = new VideoFrame(data, { format, codedWidth: width, codedHeight: height, timestamp: Math.round((n / FPS) * 1e6), duration: Math.round(1e6 / FPS) }); e.encode(f, { keyFrame: n % (FPS * 2) === 0 }); f.close() }
  for (let n = 0; n < framesOf(moving) && !failed; n++) {
    ctx.clearRect(0, 0, width, height)
    await moving.draw(ctx, (n / FPS) * 1000)
    const { data } = ctx.getImageData(0, 0, width, height)
    // (Readers take the brightness as it's written, 0 to 255: so it's put
    // there as brightness, not turned into it from a gray.)
    const shows = new Uint8Array(width * height * 1.5).fill(128)
    for (let i = 0; i < width * height; i++) shows[i] = data[i * 4 + 3]
    add(encoders[0], data, 'RGBX', n)
    add(encoders[1], shows, 'I420', n)
    while (encoders[0].encodeQueueSize > 8) await new Promise((resolve) => setTimeout(resolve, 5))
  }
  await Promise.all(encoders.map((e) => e.flush()))
  for (const e of encoders) e.close()
  if (failed) throw failed
  const output = new Output({ format: new WebMOutputFormat(), target: new BufferTarget() })
  const track = new EncodedVideoPacketSource('vp9')
  output.addVideoTrack(track, { frameRate: FPS })
  await output.start()
  for (const [i, chunk] of made[0].entries()) {
    const alpha = new Uint8Array(made[1][i].byteLength)
    made[1][i].copyTo(alpha)
    await track.add(EncodedPacket.fromEncodedChunk(chunk, { alpha }), i ? undefined : about)
  }
  await output.finalize()
  return { bytes: new Uint8Array(output.target.buffer), ext: 'webm' }
}

// (A GIF counts time in hundredths of a second, and has 256 colors a frame.)
async function gif (moving, loops) {
  const EACH = moving.every || 50
  const canvas = new OffscreenCanvas(moving.width, moving.height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const out = GIFEncoder()
  const frames = Math.max(1, Math.round(moving.lasts / EACH))
  for (let n = 0; n < frames; n++) {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    await moving.draw(ctx, n * EACH)
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const palette = quantize(data, 256)
    out.writeFrame(applyPalette(data, palette), canvas.width, canvas.height, { palette, delay: EACH, repeat: loops ? 0 : -1 })
    if (n % 4 === 0) await new Promise((resolve) => setTimeout(resolve))
  }
  out.finish()
  return { bytes: out.bytes(), ext: 'gif' }
}
