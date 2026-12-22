// When someone's talking in a video, so music can be quieter then: from how
// loud its clips are, PEAKS values (0..1) for each second. No DOM code.

import { SECOND, lengthOf, loudnessAt } from './model.js'

export const PEAKS = 25
const BEFORE = 11 // quieter by the first word, easing and all
const AFTER = 15 // and not back up between two words
const EASE = 6

// loudnessOf(source): that file's values, or null while they aren't known.
// Gives how much of it is talk at a time, 0..1, easing between.
export function talkIn (clips, loudnessOf) {
  const n = Math.ceil((lengthOf(clips) / SECOND) * PEAKS) + 1
  const loud = new Float32Array(n)
  clips.forEach((c, i) => {
    const values = c.kind === 'video' && loudnessOf(c.source)
    if (!values) return
    const last = Math.min(n - 1, Math.floor((c.end / SECOND) * PEAKS))
    for (let k = Math.ceil((c.start / SECOND) * PEAKS); k <= last; k++) {
      const t = (k / PEAKS) * SECOND
      const v = (values[Math.floor(((c.in + (t - c.start) * c.speed) / SECOND) * PEAKS)] || 0) * loudnessAt(c, t, clips[i + 1])
      if (v > loud[k]) loud[k] = v
    }
  })
  // Talk stands well out of what's around it: measured against the loud
  // parts of this video, so a quiet recording counts too.
  const heard = loud.filter((x) => x > 0.01).sort()
  const enough = Math.max(0.03, (heard[Math.floor(heard.length * 0.95)] || 0) * 0.2)
  const on = new Float32Array(n)
  for (let k = 0; k < n; k++) if (loud[k] > enough) on.fill(1, Math.max(0, k - BEFORE), Math.min(n, k + AFTER + 1))
  const eased = new Float32Array(n)
  let sum = 0
  for (let k = -EASE; k < n; k++) {
    sum += (on[Math.min(n - 1, k + EASE)] || 0) - (k - EASE - 1 >= 0 ? on[k - EASE - 1] : 0)
    if (k >= 0) eased[k] = sum / (2 * EASE + 1)
  }
  return (t) => {
    const x = Math.max(0, Math.min(n - 1, (t / SECOND) * PEAKS))
    const k = Math.floor(x)
    return eased[k] + ((eased[k + 1] ?? eased[k]) - eased[k]) * (x - k)
  }
}
