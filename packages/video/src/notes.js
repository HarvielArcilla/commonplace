// Where a comment about a moment of a video is. One made on a clip stays
// with what it's about: { kind: 'time', at, clip, own }, `own` being the
// moment of the clip's source, so moving, trimming or slowing the clip
// takes it along. `at` is where it was in the finished video, for when the
// clip is gone. No DOM code.

import { showingAt, lengthOf } from './model.js'

const reach = (c) => (c.end - c.start) * c.speed

export function noteAt (clips, time) {
  const s = showingAt(clips, time).at(-1)
  return { kind: 'time', at: Math.round(time), ...(s ? { clip: s.clip.id, own: s.into } : {}) }
}

// ...and its moment in the video as it is now. A clip split in two keeps
// its comments in whichever part has the moment.
export function timeOfNote (clips, a) {
  const at = Number.isFinite(a?.at) ? a.at : 0
  if (!clips) return at
  if (Number.isFinite(a.own)) {
    const has = (c) => a.own >= c.in && a.own < c.in + reach(c)
    const one = clips.find((c) => c.id === a.clip)
    const c = one && has(one) ? one : one && clips.find((o) => o.source === one.source && has(o))
    if (c) return Math.round(c.start + (a.own - c.in) / c.speed)
  }
  return Math.max(0, Math.min(at, lengthOf(clips)))
}
