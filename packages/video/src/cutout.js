// What a clip is of, cut out from what's behind it: how much of each pixel
// is subject, for ten pictures a second of the file it's from. Found once
// (video-follow.js) and kept in the video's file, small, so everyone has it.
// Like paths.js it's in the time of the file, so cutting, moving or slowing
// a clip changes nothing. No DOM code.
//
//   ydoc.getMap('video.cutouts')  '<id>.<field>'
//     source   '' for this video, or the file it's from
//     w, h     how large each picture is
//     frames   for each: when (milliseconds) and how many bytes follow (32
//              bits each), then runs of pixels: a number, seven bits a byte,
//              whose last four bits are how solid they are (0 to 15), and
//              the rest how many there are
//
// What a clip does with one: cutBy (its id) and cut (whether it's used).

import { drop, gather, put } from '@commonplace/core/fields'
import { newId } from '@commonplace/core/ids'

export const CUTOUTS = 'video.cutouts'
export const PER_SECOND = 10
export const MOST_SECONDS = 60 // of a clip: a picture's about 3 KB
export const SIDE = 320 // its longer side
const MOST = 8 * 1024 * 1024

// One picture (0..255 for each pixel) as runs, and back.
export function pack (mask) {
  const out = []
  for (let i = 0; i < mask.length;) {
    const level = Math.round(mask[i] / 17)
    let n = 1
    while (i + n < mask.length && Math.round(mask[i + n] / 17) === level) n++
    let x = n * 16 + level
    while (x > 127) { out.push((x & 127) | 128); x = Math.floor(x / 128) }
    out.push(x)
    i += n
  }
  return Uint8Array.from(out)
}
export function unpack (bytes, size) {
  const out = new Uint8Array(size)
  for (let i = 0, at = 0; i < bytes.length && at < size;) {
    let [x, by] = [0, 1]
    for (let more = true; more && i < bytes.length && by < 2 ** 40; by *= 128) { const b = bytes[i++]; x += (b & 127) * by; more = b > 127 }
    const n = Math.floor(x / 16)
    out.fill((x % 16) * 17, at, Math.min(size, at + n))
    at += n
  }
  return out
}

const opened = new WeakMap() // bytes -> [{ at, bytes }], or null for what makes no sense
function open (bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 9 || bytes.length > MOST) return null
  if (!opened.has(bytes)) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
    const list = []
    let i = 0
    while (i + 8 <= bytes.length) {
      const [at, n] = [view.getUint32(i), view.getUint32(i + 4)]
      if (i + 8 + n > bytes.length || (list.length && at <= list.at(-1).at)) break
      list.push({ at, bytes: bytes.subarray(i + 8, i + 8 + n) })
      i += 8 + n
    }
    opened.set(bytes, i === bytes.length ? list : null)
  }
  return opened.get(bytes)
}

// Map(id -> { id, source, w, h, frames: [{ at (ms), bytes }] }).
export function readCutouts (ydoc) {
  const out = new Map()
  const side = (n) => Number.isInteger(n) && n > 0 && n <= 1024
  for (const [id, f] of gather(ydoc.getMap(CUTOUTS), 'frames')) {
    const frames = open(f.frames)
    if (frames && side(f.w) && side(f.h)) out.set(id, { id, source: typeof f.source === 'string' ? f.source : '', w: f.w, h: f.h, frames })
  }
  return out
}

// masks: [{ at (microseconds), mask }]. Returns its id.
export function addCutout (ydoc, { source = '', w, h, masks }) {
  const packed = masks.map(({ at, mask }) => ({ at: Math.round(at / 1000), bytes: pack(mask) }))
  const all = new Uint8Array(packed.reduce((n, p) => n + 8 + p.bytes.length, 0))
  const view = new DataView(all.buffer)
  let i = 0
  for (const { at, bytes } of packed) { view.setUint32(i, at); view.setUint32(i + 4, bytes.length); all.set(bytes, i + 8); i += 8 + bytes.length }
  const id = newId()
  ydoc.transact(() => put(ydoc.getMap(CUTOUTS), id, { source, w, h, frames: all }))
  return id
}
export const removeCutout = (ydoc, id) => ydoc.transact(() => drop(ydoc.getMap(CUTOUTS), id))

// From when to when it's known, in microseconds of its source.
export const covered = ({ frames }) => [frames[0].at * 1000, frames.at(-1).at * 1000]

// How much of each pixel is subject at a moment of its source: between two
// pictures, as much of each. (The last few that were unpacked are kept.)
const recent = new WeakMap() // frame -> pixels
let kept = []
function pixels (frame, size) {
  if (!recent.has(frame)) {
    recent.set(frame, unpack(frame.bytes, size))
    kept = [...kept, frame]
    if (kept.length > 8) recent.delete(kept.shift())
  }
  return recent.get(frame)
}
export function cutAt ({ frames, w, h }, us, out = new Uint8ClampedArray(w * h)) {
  const ms = us / 1000
  let [lo, hi] = [0, frames.length - 1]
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (frames[mid].at <= ms) lo = mid; else hi = mid }
  const k = hi === lo ? 0 : Math.max(0, Math.min(1, (ms - frames[lo].at) / (frames[hi].at - frames[lo].at)))
  const a = pixels(frames[lo], w * h)
  const b = pixels(frames[hi], w * h)
  for (let i = 0; i < out.length; i++) out[i] = a[i] + (b[i] - a[i]) * k
  return out
}
