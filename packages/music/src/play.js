// What's heard when, worked out from a song: each track's notes and
// recordings in seconds, in order. The app plays them (music-engine.js).

import { swung } from './time.js'
import { playedNotes, MASTER } from './model.js'

export function eventsOf (track, song) {
  const { seconds } = song.clock
  if (track.kind === 'audio') return track.clips.filter((c) => !c.mute && c.source).map((c) => ({ at: seconds(c.start), length: c.lasts / 1e6, clip: c }))
  const out = []
  for (const c of track.clips) {
    if (c.mute || c.source) continue
    for (const n of playedNotes(c)) {
      const at = seconds(swung(n.at, song.swing))
      out.push({ at, length: Math.max(0.01, seconds(swung(n.at + n.length, song.swing)) - at), pitch: n.pitch, velocity: n.velocity / 127 })
    }
  }
  return out.sort((a, b) => a.at - b.at || a.pitch - b.pitch)
}

// The ones that start from `from` up to `to`, of a list in order.
export function between (events, from, to) {
  let [lo, hi] = [0, events.length]
  while (lo < hi) { const mid = (lo + hi) >> 1; events[mid].at < from ? (lo = mid + 1) : (hi = mid) }
  const out = []
  for (let i = lo; i < events.length && events[i].at < to; i++) out.push(events[i])
  return out
}

// Which tracks are heard: not muted, and if any is soloed only those (and
// the buses they go through, and what goes through a bus that is).
export function heard (song) {
  const all = song.tracks
  const solo = new Set(all.filter((t) => t.solo).map((t) => t.id))
  const through = new Set(all.filter((t) => solo.has(t.id)).map((t) => t.out))
  return new Set(all.filter((t) => !t.mute && (!solo.size || solo.has(t.id) || solo.has(t.out) || (t.kind === 'bus' && through.has(t.id)))).map((t) => t.id).concat(MASTER))
}

// A curve as straight lines between moments from one time to another:
// [[seconds, value]], for a parameter that follows it.
export function curveBetween (points, song, from, to) {
  return points.map((p) => [song.clock.seconds(p.at), p.value]).filter(([at]) => at > from && at <= to)
}
