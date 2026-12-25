// Keeping a book smooth: work in the background waits for a quiet moment, and
// for anything that's moving to finish. From Margins
// (github.com/HarvielArcilla/margins, MIT).

let moving = 0
const waiting = []

export const animating = () => moving > 0

// Runs an animation; what waits for quiet goes on after it.
export async function animation (fn) {
  moving++
  try { return await fn() } finally {
    if (!--moving) setTimeout(() => { while (waiting.length && !moving) waiting.shift()() }, 120)
  }
}

// Resolves once nothing is going on. Long jobs wait for this between steps.
export const idle = (timeout = 400) => new Promise((resolve) => {
  const go = () => {
    if (moving) waiting.push(go)
    else requestIdleCallback(() => (moving ? waiting.push(go) : resolve()), { timeout })
  }
  go()
})

export const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))
export const nextPaint = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))

// At most once a frame, with the last of what it was called with.
export function perFrame (fn) {
  let raf = 0
  let args = null
  return (...a) => { args = a; raf ||= requestAnimationFrame(() => { raf = 0; fn(...args) }) }
}
