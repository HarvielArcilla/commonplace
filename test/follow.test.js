// Following what moves in a video (packages/video/src/follow.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { put, similar, undone } from '@commonplace/core/matrix'
import * as Y from 'yjs'
import { boxFollower, corners, findAgain, shrink, wholeFollower } from '@commonplace/video/follow'
import { addPath, known, namePath, PATHS, readPaths, spotOn, steadyOf } from '@commonplace/video/paths'
import { areaAt, followFrom, lookAt, nowAt, ownAt, spotAt, toFrame } from '@commonplace/video/place'
import { addTitle, lookOf, readClips, readOvers, readTitles, setClip, setTitle, splitAt, SECOND } from '@commonplace/video/model'
import { readEdits, setCrop } from '@commonplace/photos/model'

// Something to look at: soft blobs all over, the same ones each time.
const [W, H] = [320, 200]
let seed = 3
const next = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647 }
const blobs = (n, x0, y0, w, h) => Array.from({ length: n }, () => ({ x: x0 + next() * w, y: y0 + next() * h, r: 3 + next() * 9, v: 90 * (next() - 0.5) * 2 }))
const field = blobs(260, -80, -80, W + 160, H + 160)
const thing = blobs(40, 130, 80, 50, 40)
// The field seen through m, with the thing (moved by own) over it.
function picture (m, own = null) {
  const a = new Float32Array(W * H)
  const back = undone(m)
  const mine = own && undone(own)
  const at = (list, x, y) => { let v = 128; for (const b of list) { const d = ((x - b.x) ** 2 + (y - b.y) ** 2) / (b.r * b.r); if (d < 6) v += b.v * Math.exp(-d) } return v }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = mine && put(mine, [x, y])
      a[y * W + x] = p && p[0] > 130 && p[0] < 180 && p[1] > 80 && p[1] < 120 ? at(thing, ...p) : at(field, ...put(back, [x, y]))
    }
  }
  return a
}
const near = (a, b, by, why) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < by, `${why || ''} ${a.map((n) => n.toFixed(2))} for ${b.map((n) => n.toFixed(2))}`)

test('points that stand out are found again after a large step', () => {
  const m = similar({ x: 17, y: -9 })
  const [a, b] = [shrink(picture(similar({})), W, H), shrink(picture(m), W, H)]
  const points = corners(a[0], { x: 60, y: 60, w: 180, h: 80 }, 40)
  assert.ok(points.length > 20)
  const there = findAgain(a, b, points)
  const right = there.filter((q, i) => q && Math.hypot(q[0] - points[i][0] - 17, q[1] - points[i][1] + 9) < 0.3)
  assert.ok(right.length > points.length * 0.85, `${right.length} of ${points.length}`)
  assert.deepEqual(corners(shrink(new Float32Array(W * H).fill(90), W, H)[0], { x: 0, y: 0, w: W, h: H }), [], 'nothing stands out of nothing')
})

test('a shaking camera: where everything went, added up', () => {
  const follow = wholeFollower()
  for (let i = 0; i < 14; i++) {
    const real = similar({ x: 2.5 * i + 4 * Math.sin(i * 1.9), y: 3 * Math.cos(i * 2.3) - 3, k: 1 + i * 0.004, turn: 0.012 * Math.sin(i) }, W / 2, H / 2)
    // (With something else going its own way.)
    const m = follow(picture(real, similar({ x: -i * 3 })), W, H)
    for (const p of [[40, 40], [280, 160]]) near(put(m, p), put(real, p), 0.8, `picture ${i}`)
  }
})

test('a thing in a box: moved, turned and larger, over a moving background', () => {
  const follow = boxFollower({ x: 132, y: 82, w: 46, h: 36 })
  for (let i = 0; i < 16; i++) {
    const real = similar({ x: 5 * i - 30 * (i > 8 ? (i - 8) / 8 : 0), y: 2 * Math.sin(i), k: 1 + i * 0.012, turn: i * 0.02 }, 155, 100)
    const m = follow(picture(similar({ x: -2 * i }), real), W, H)
    assert.ok(m, `still there at ${i}`)
    near(put(m, [155, 100]), put(real, [155, 100]), 0.9, `picture ${i}`)
    near(put(m, [132, 82]), put(real, [132, 82]), 1.6, `corner ${i}`)
  }
})

test('says when it’s lost, and doesn’t make one up', () => {
  const follow = boxFollower({ x: 132, y: 82, w: 46, h: 36 })
  assert.ok(follow(picture(similar({}), similar({})), W, H))
  assert.ok(follow(picture(similar({}), similar({ x: 3 })), W, H))
  assert.equal(follow(new Float32Array(W * H).fill(20), W, H), null)
  assert.equal(follow(picture(similar({}), similar({ x: 6 })), W, H), null, 'and stays so')
  assert.equal(boxFollower({ x: 10, y: 10, w: 40, h: 40 })(new Float32Array(W * H).fill(20), W, H), null, 'nothing to go by')
})

// ---- what's done with it ----

const RATIO = 16 / 9
const FRAME = { width: 1600, height: 900 }
const LONG = 6 * SECOND
const film = (fn, fps = 30) => Array.from({ length: (LONG / SECOND) * fps + 1 }, (_, i) => ({ at: Math.round((i / fps) * SECOND), m: fn(i / fps) }))
const readAll = (d) => { const clips = readClips(d, LONG); return { clips, overs: readOvers(d), titles: readTitles(d), paths: readPaths(d), looks: new Map(clips.map((c) => [c.id, readEdits(lookOf(d, c.id))])) } }

test('a path is kept small, and read back; nonsense isn’t', () => {
  const d = new Y.Doc()
  const id = addPath(d, { kind: 'thing', name: 'Cup', x: 0.4, y: 0.2, ratio: RATIO, steps: film((t) => similar({ x: t * 0.05, turn: t * 1.2 }, 0.4, 0.2)) })
  const p = readPaths(d).get(id)
  assert.deepEqual(known(p).map(Math.round), [0, LONG])
  const s = spotOn(p, 2.01 * SECOND)
  assert.ok(Math.abs(s.x - 0.5005) < 1e-4 && Math.abs(s.y - 0.2) < 1e-4)
  assert.ok(Math.abs(spotOn(p, LONG).turn - 7.2) < 0.01, 'on past a whole turn')
  assert.ok(d.getMap(PATHS).get(`${id}.steps`).length < 4000)
  namePath(d, id, 'Mug'); namePath(d, 'nobody', 'x')
  assert.deepEqual([...readPaths(d).values()].map((q) => q.name), ['Mug'])
  d.getMap(PATHS).set('bad.steps', new Uint8Array(39)); d.getMap(PATHS).set('worse.steps', 'x'); d.getMap(PATHS).set('worst.steps', new Uint8Array(new Float32Array([5, 0, 0, 0, 0, 1, 0, 0, NaN, 0]).buffer))
  assert.equal(readPaths(d).size, 2)
})

test('steadied: smooth, its edges never showing, and still when asked to be', () => {
  const d = new Y.Doc()
  const mid = [0.5, 0.5 / RATIO]
  const shake = (t) => similar({ x: 0.02 * t + 0.012 * Math.sin(t * 23), y: 0.01 * Math.cos(t * 31), k: 1 + 0.004 * Math.sin(t * 17), turn: 0.01 * Math.sin(t * 19) }, ...mid)
  const id = addPath(d, { kind: 'whole', x: mid[0], y: mid[1], ratio: RATIO, steps: film(shake) })
  const p = readPaths(d).get(id)
  // (At pictures' own times.) Where what was in the middle is, once it's steadied.
  const way = (much) => { const fn = steadyOf(p, much, 0, LONG); return Array.from({ length: 91 }, (_, i) => put(fn((i / 15) * SECOND), put(shake(i / 15), mid))) }
  const jerk = (list) => list.slice(2).reduce((n, q, i) => n + Math.hypot(q[0] - 2 * list[i + 1][0] + list[i][0], q[1] - 2 * list[i + 1][1] + list[i][1]), 0)
  const as = jerk(Array.from({ length: 91 }, (_, i) => put(shake(i / 15), mid)))
  assert.ok(jerk(way(40)) < as / 8, 'much smoother')
  const still = way(100)
  assert.ok(Math.max(...still.map((q) => Math.hypot(q[0] - still[0][0], q[1] - still[0][1]))) < 1e-3)
  const fn = steadyOf(p, 40, 0, LONG)
  assert.ok(fn.closer > 1 && fn.closer < 1.2)
  for (let i = 0; i <= 90; i++) for (const c of [[0, 0], [1, 0], [0, 1 / RATIO], [1, 1 / RATIO]]) { const [x, y] = put(undone(fn((i / 15) * SECOND)), c); assert.ok(x > -0.001 && x < 1.001 && y > -0.001 && y < 1 / RATIO + 0.001, `edge at ${i / 15}`) }
  assert.equal(steadyOf(p, 40, 0, LONG), fn, 'worked out once')
})

test('a title goes along with a thing: through a crop, cuts, a slower clip and a steadied one', () => {
  const d = new Y.Doc()
  const id = addPath(d, { kind: 'thing', x: 0.3, y: 0.25, ratio: RATIO, steps: film((t) => similar({ x: t * 0.05, k: 1 + t * 0.1, turn: t * 0.05 }, 0.3, 0.25)) })
  const title = addTitle(d, { text: 'Hi', start: 0, end: LONG, x: 0.4, y: 0.3, size: 0.1 })
  setCrop(lookOf(d, 'first'), { box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }, flip: true })
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-3, `${a} for ${b}`)
  const check = () => {
    const all = readAll(d)
    const it = all.titles[0]
    for (const t of [0.5, 2, 3.7, 5].map((x) => x * SECOND)) {
      const [s, now] = [spotAt(all, FRAME, all.paths.get(id), t), nowAt(all, FRAME, it, t)]
      // (As far from it, for its size.)
      near(Math.hypot((now.x - s.x) * 1600, (now.y - s.y) * 900) / s.k / 1000, Math.hypot((0.4 - it.followX) * 1600, (0.3 - it.followY) * 900) / it.followK / 1000)
      near(now.size / s.k, 0.1 / it.followK)
      const own = ownAt(all, FRAME, it, t, { x: now.x, y: now.y, size: now.size, turn: now.turn })
      near(own.x, 0.4); near(own.y, 0.3); near(own.size, 0.1); near(own.turn, 0)
    }
  }
  const all = readAll(d)
  setTitle(d, title, { follows: id, ...followFrom(spotAt(all, FRAME, all.paths.get(id), SECOND)) })
  const at = nowAt(readAll(d), FRAME, readTitles(d)[0], SECOND)
  near(at.x, 0.4); near(at.y, 0.3)
  check()
  setTitle(d, title, { followSpin: true })
  check()
  splitAt(d, LONG, 3 * SECOND)
  check()
  const shake = addPath(d, { kind: 'whole', x: 0.5, y: 0.5 / RATIO, ratio: RATIO, steps: film((t) => similar({ x: 0.01 * Math.sin(t * 20) }, 0.5, 0.28)) })
  setClip(d, LONG, 'first', { steady: 60, steadyBy: shake, speed: 0.5, x: 0.6, size: 1.3, turn: 20 })
  check()
  // Nobody's path: where it is by itself.
  assert.equal(nowAt({ ...readAll(d), paths: new Map() }, FRAME, readTitles(d)[0], SECOND).x, 0.4)
})

test('from the frame to what was filmed, and a circle that goes along', () => {
  const d = new Y.Doc()
  const all = readAll(d)
  const m = toFrame(all, FRAME, all.clips[0], { width: 1920, height: 1080 }, 0, 0)
  assert.deepEqual(put(m, [0.5, 0.5 / RATIO]).map(Math.round), [800, 450])
  const id = addPath(d, { kind: 'thing', x: 0.5, y: 0.2, ratio: RATIO, steps: film((t) => similar({ x: t * 0.05, k: 2 ** (t / 2) }, 0.5, 0.2)) })
  const { paths } = readAll(d)
  const layer = { follows: id, followFrom: SECOND, area: { kind: 'round', x: 0.55, y: 0.2 * RATIO, rx: 0.1, ry: 0.2, soft: 0.5 } }
  const a = areaAt({ paths }, layer, 3 * SECOND)
  assert.ok(Math.abs(a.x - 0.65) < 1e-4 && Math.abs(a.y - 0.2 * RATIO) < 1e-4 && Math.abs(a.rx - 0.2) < 1e-4 && Math.abs(a.ry - 0.4) < 1e-4)
  const look = { layers: [{ area: null, follows: '' }] }
  assert.equal(lookAt({ paths }, look, 0), look, 'nothing following: the same one')
})
