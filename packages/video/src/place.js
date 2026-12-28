// Where a clip's picture goes on the finished one, and what goes along with
// something in it. No DOM code.

import { between, put, similar, through, undone, ONE } from '@commonplace/core/matrix'
import { fromSource, outputSize } from '@commonplace/photos/model'
import { movedAt, ownTime, showingAt, viewAt } from './model.js'
import { spotOn, steadyOf } from './paths.js'

const RAD = Math.PI / 180

// Before anything moves it: { k (its scale), w, h, x, y }. p: the picture's
// own size.
export function placeOf ({ width: W, height: H }, clip, look, p) {
  const own = outputSize(p.width, p.height, look.crop)
  const k = Math[clip.fill ? 'max' : 'min'](W / own.width, H / own.height)
  const [w, h] = [own.width * k, own.height * k]
  return { k, w, h, x: (W - w) / 2, y: (H - h) / 2 }
}

// From the picture as taken (in its widths) to where it's placed.
function cropped (look, p, r) {
  const wide = p.width / p.height
  const at = ([x, y]) => { const [u, w] = fromSource(look.crop, [x, y * wide], p.width, p.height); return [r.x + u * r.w, r.y + w * r.h] }
  const three = [[0, 0], [1, 0], [0, 1 / wide]]
  return between(three, three.map(at))
}

// What's done to a placed picture inside its own edges: held steady, and
// where the camera goes. null: nothing.
export function insideOf (all, clip, look, p, r, t, from) {
  let m = null
  const path = clip.steady > 0 && all.paths.get(clip.steadyBy)
  if (path) {
    const to = cropped(look, p, r)
    m = through(to, through(steadyOf(path, clip.steady, clip.in, clip.out)(from), undone(to)))
  }
  if (clip.camera) {
    const view = viewAt(clip, t)
    const k = 1 / view.w
    const camera = [k, 0, 0, k, r.x - (r.x + view.x * r.w) * k, r.y - (r.y + view.y * r.h) * k]
    m = m ? through(camera, m) : camera
  }
  return m
}

// Where something is put: its middle, how large and how turned.
export function movedBy (now, { width: W, height: H }) {
  if (now.x === 0.5 && now.y === 0.5 && now.size === 1 && !now.turn) return null
  return similar({ x: (now.x - 0.5) * W, y: (now.y - 0.5) * H, k: now.size, turn: now.turn * RAD }, W / 2, H / 2)
}

// From a picture as taken (in its widths) to the frame, with all that's done
// to it on the way. from: the moment of its source.
export function toFrame (all, frame, clip, p, t, from) {
  const look = all.looks.get(clip.id)
  const r = placeOf(frame, clip, look, p)
  return [movedBy(movedAt(clip, t), frame), insideOf(all, clip, look, p, r, t, from), cropped(look, p, r)].reduce((a, b) => (b ? through(a, b) : a), ONE)
}

// Where a thing that's followed is in the frame at t: { x, y (0..1), k,
// turn }, or null while it isn't shown.
export function spotAt (all, frame, path, t) {
  const on = showingAt(all.clips, t).findLast(({ clip }) => clip.source === path.source && clip.kind === 'video') ||
    all.overs.filter((o) => o.kind === 'video' && o.source === path.source && t >= o.start && t < o.end).map((clip) => ({ clip, from: clip.hold ?? ownTime(clip, t) })).at(-1)
  if (!on) return null
  const { clip, from } = on
  // (Its real size isn't needed, only its shape.)
  const p = { width: 10000 * path.ratio, height: 10000 }
  const m = toFrame(all, frame, clip, p, t, from)
  const s = spotOn(path, from)
  const [x, y] = put(m, [s.x, s.y])
  return { x: x / frame.width, y: y / frame.height, k: s.k * Math.hypot(m[0], m[1]) / frame.width, turn: s.turn + Math.atan2(m[1], m[0]) }
}

// What a thing over the video does from where a spot is on.
export const followFrom = (s) => ({ followX: s.x, followY: s.y, followK: s.k, followTurn: s.turn })
const since = (item, s) => ({ k: item.followSize ? s.k / (item.followK || s.k) : 1, turn: item.followSpin ? s.turn - item.followTurn : 0 })
function around ([x, y], k, turn, frame) {
  const [a, b] = [x * frame.width, y * frame.height]
  return [(a * Math.cos(turn) - b * Math.sin(turn)) * k / frame.width, (a * Math.sin(turn) + b * Math.cos(turn)) * k / frame.height]
}

// A clip, overlay or title as it is at t, with its keys and what it follows.
export function nowAt (all, frame, item, t) {
  const now = movedAt(item, t)
  const path = item.follows && all.paths.get(item.follows)
  const s = path && spotAt(all, frame, path, t)
  if (!s) return now
  const { k, turn } = since(item, s)
  const [dx, dy] = around([now.x - item.followX, now.y - item.followY], k, turn, frame)
  return { ...now, x: s.x + dx, y: s.y + dy, size: now.size * k, turn: now.turn + turn / RAD }
}
// And back: what x, y, size and turn it has of its own, to be there at t.
export function ownAt (all, frame, item, t, there) {
  const path = item.follows && all.paths.get(item.follows)
  const s = path && spotAt(all, frame, path, t)
  if (!s) return there
  const { k, turn } = since(item, s)
  const out = { ...there }
  if ('x' in there) { const [dx, dy] = around([there.x - s.x, there.y - s.y], 1 / k, -turn, frame); out.x = item.followX + dx; out.y = item.followY + dy }
  if ('size' in there) out.size = there.size / k
  if ('turn' in there) out.turn = there.turn - turn / RAD
  return out
}

// A clip's look at a moment of its source, with the circles of its layers
// that follow something where that is.
export function lookAt (all, look, from) {
  if (!look.layers.some((l) => l.follows && l.area?.kind === 'round' && all.paths.has(l.follows))) return look
  return { ...look, layers: look.layers.map((l) => (l.follows ? { ...l, area: areaAt(all, l, from) } : l)) }
}
export function areaAt (all, { area, follows, followFrom: since }, from) {
  const path = all.paths.get(follows)
  if (!path || area?.kind !== 'round') return area
  const [was, is] = [spotOn(path, since), spotOn(path, from)]
  const k = is.k / was.k
  const a = is.turn - was.turn
  const [dx, dy] = [area.x - was.x, area.y / path.ratio - was.y]
  return { ...area, x: is.x + (dx * Math.cos(a) - dy * Math.sin(a)) * k, y: (is.y + (dx * Math.sin(a) + dy * Math.cos(a)) * k) * path.ratio, rx: area.rx * k, ry: area.ry * k }
}
