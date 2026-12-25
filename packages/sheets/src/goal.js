// Goal seek: what one number has to be for a formula to come to a value.
// Tried out on a copy, so nothing in the file moves until it's found.

import { $t } from '@commonplace/words'
import * as Y from 'yjs'
import { setCell, evaluatorFor, context } from './model.js'

// goal, change: { sheet, r, c }. Returns { value, reached } or throws
// words for why there's no answer.
export function seek (ydoc, goal, change, target) {
  const copy = new Y.Doc()
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(ydoc))
  const ctx = context(copy, change.sheet)
  const off = (x) => {
    setCell(copy, change.sheet, change.r, change.c, String(x), ctx)
    const got = evaluatorFor(copy)(goal.sheet, goal.r, goal.c)
    return typeof got === 'number' && Number.isFinite(got) ? got - target : NaN
  }
  const now = evaluatorFor(ydoc)(change.sheet, change.r, change.c)
  const start = typeof now === 'number' ? now : 0
  const near = Math.max(1e-9, Math.abs(target) * 1e-10)
  const done = (x, y) => ({ value: Math.abs(x) > 1e-12 ? Number(x.toPrecision(15)) : 0, reached: target + y })
  try {
    const f0 = off(start)
    if (Number.isNaN(f0)) throw new Error($t('The formula cell doesn’t produce a number.'))
    if (Math.abs(f0) <= near) return done(start, f0)
    // Look outward from what's there now for two values the answer is between.
    let a = null
    let b = null
    let moved = false
    let [lo, flo, hi, fhi] = [start, f0, start, f0]
    for (let step = Math.max(Math.abs(start) * 0.01, 0.01), i = 0; i < 90 && a == null; i++, step *= 1.7) {
      for (const x of [start + step, start - step]) {
        const y = off(x)
        if (Number.isNaN(y)) continue
        if (y !== f0) moved = true
        const [px, py] = x > start ? [hi, fhi] : [lo, flo]
        if (py * y <= 0) { a = [px, py]; b = [x, y]; break }
        if (x > start) { hi = x; fhi = y } else { lo = x; flo = y }
      }
    }
    if (!moved) throw new Error($t('Changing the input cell doesn’t affect the result.'))
    if (a == null) throw new Error($t('No input value reaches this target.'))
    // Then close in (a secant step where it helps, halving where it doesn't).
    for (let i = 0; i < 200; i++) {
      let x = b[0] - (b[1] * (b[0] - a[0])) / (b[1] - a[1])
      const mid = (a[0] + b[0]) / 2
      if (!Number.isFinite(x) || x <= Math.min(a[0], b[0]) || x >= Math.max(a[0], b[0]) || i % 3 === 2) x = mid
      const y = off(x)
      if (Number.isNaN(y)) throw new Error($t('No input value reaches this target.'))
      if (Math.abs(y) <= near) return done(x, y)
      if (a[1] * y <= 0) b = [x, y]; else a = [x, y]
      if (Math.abs(a[0] - b[0]) <= Math.abs(x) * 1e-15) break
    }
    const best = Math.abs(a[1]) < Math.abs(b[1]) ? a : b
    // (It jumps over the target: a step, not a slope.)
    if (Math.abs(best[1]) > Math.max(1e-6, Math.abs(target) * 1e-6)) throw new Error($t('The result skips the target without reaching it.'))
    return done(...best)
  } finally { copy.destroy() }
}
