// How a turning page keeps pace. Every press is one page; only the motion
// adapts, by how far the page on screen has moved when the next turn is asked
// for. From Margins (github.com/HarvielArcilla/margins, MIT). No drawing here:
// turning.js and cover-turn.js draw, and tell this how they're getting on.

// cubic-bezier(x1, y1, x2, y2), like CSS.
export function bezier (x1, y1, x2, y2) {
  const cx = 3 * x1; const bx = 3 * (x2 - x1) - cx; const ax = 1 - cx - bx
  const cy = 3 * y1; const by = 3 * (y2 - y1) - cy; const ay = 1 - cy - by
  const X = (t) => ((ax * t + bx) * t + cx) * t
  const Y = (t) => ((ay * t + by) * t + cy) * t
  const dX = (t) => (3 * ax * t + 2 * bx) * t + cx
  return (x) => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    let t = x
    for (let i = 0; i < 6; i++) { const e = X(t) - x; const d = dX(t); if (Math.abs(e) < 1e-5 || Math.abs(d) < 1e-6) break; t -= e / d }
    return Y(Math.min(1, Math.max(0, t)))
  }
}
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

const lengthOf = (a) => a.effect?.getTiming?.().duration || 0

export class Motion {
  constructor () {
    this.motion = false // is a page visibly moving right now?
    this.hurry = false // the one moving jumps to its end
    this.handover = false // another waits: no quiet moment to settle, no fading out
    this.rushing = false // a cover turn: the parts still to come go quickly
    this.clock = null // the frame loop's: { start, dur, ease, rushAt, rushFrom, rushMs }
    this.liveAnims = null // a picture slide's running animations
    this.rig = null // the moving covers' holder (cover-turn.js)
    this.rigStart = 0
    this.rigDur = 1
    this.rigged = () => [] // everything moving with it
    // How long a turn takes, from 0 (quick, the pace a hurried turn goes at)
    // to 1 (its own length).
    this.pace = 1
    this.ownFull = 0
    this.ownQuick = 0
  }

  // A turn's length. (On a log scale between quick and its own: equal steps in
  // pace are equal ratios of length, as quick and slow are felt.)
  paced (quick, own) {
    this.ownFull = Math.max(quick, own)
    this.ownQuick = quick
    return quick * (this.ownFull / quick) ** this.pace
  }

  clockAt (now) {
    const c = this.clock
    if (c.rushAt != null) return Math.min(1, c.rushFrom + (1 - c.rushFrom) * ((now - c.rushAt) / c.rushMs))
    return Math.min(1, (now - c.start) / c.dur)
  }

  // How far the page has visibly moved, 0..1. (After easing, not how much of
  // its time has passed: a page settling at the end already looks turned.)
  progress () {
    if (!this.motion) return 1
    const now = performance.now()
    if (this.clock) { const x = this.clockAt(now); return this.clock.ease ? this.clock.ease(x) : x }
    const a = this.liveAnims?.[0]
    if (a) return a.effect?.getComputedTiming?.().progress ?? Math.min(1, (a.currentTime || 0) / (lengthOf(a) || 1))
    return this.rig ? Math.min(1, (now - this.rigStart) / this.rigDur) : 0.5
  }

  // How long it would still take at its own pace (ms).
  remaining () {
    if (!this.motion) return 0
    const now = performance.now()
    const c = this.clock
    if (c) return Math.max(0, c.rushAt != null ? c.rushMs - (now - c.rushAt) : c.dur - (now - c.start))
    const a = this.liveAnims?.[0]
    if (a) return Math.max(0, lengthOf(a) - (a.currentTime || 0)) / (a.playbackRate || 1)
    return this.rig ? Math.max(0, this.rigDur - (now - this.rigStart)) : 0
  }

  // The rest of it in `ms`, rather than stopping it.
  rush (ms) {
    if (!this.motion) return
    if (this.clock && this.clock.rushAt == null) {
      const now = performance.now()
      Object.assign(this.clock, { rushFrom: this.clockAt(now), rushAt: now, rushMs: ms })
    }
    const speed = (a) => { const left = Math.max(0, lengthOf(a) - (a.currentTime || 0)); if (left > ms) a.updatePlaybackRate(left / ms) }
    this.liveAnims?.forEach(speed)
    if (this.rig) { this.rushing = true; for (const node of this.rigged()) node?.getAnimations().forEach(speed) }
  }

  // The one on screen stops where it is. (The book is on its new page
  // underneath already.)
  stop () {
    this.hurry = true
    if (this.rig) for (const node of this.rigged()) node?.getAnimations().forEach((x) => x.finish())
  }

  // Another turn asked for while one is moving: both go at one speed, so the
  // page keeps one pace from one turn into the next. A press early on means
  // hurry; the later it comes the closer to the ordinary pace, rising steeply
  // at first and levelling off, so late presses feel much alike. Returns the
  // next turn's pace.
  chain () {
    if (!this.motion || !this.ownFull) return 1
    const p = Math.max(0, Math.min(1, this.progress()))
    const pace = 1 - (1 - p) ** 1.5
    const length = this.ownQuick * (this.ownFull / this.ownQuick) ** pace
    const finish = Math.max(60, (1 - p) * length)
    if (this.remaining() > finish + 10) this.rush(finish)
    return pace
  }
}
