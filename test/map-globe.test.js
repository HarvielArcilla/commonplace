// Maps as a globe and flat (apps/desktop/renderer/map-lines.js): the land is
// where it should be from every side, places go to the sheet and back, and a
// simplified line stays where it was.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { feature } from 'topojson-client'
import { camera, lineOf, placed, spotAt, trace } from '../apps/desktop/renderer/map-lines.js'
import { X, Y } from '../apps/desktop/renderer/map-math.js'
import { glintAt } from '../apps/desktop/renderer/map-world.js'

const topo = JSON.parse(fs.readFileSync(createRequire(import.meta.url).resolve('world-atlas/countries-50m.json')))
const land = feature(topo, topo.objects.land).features.flatMap((f) => f.geometry.coordinates).flat().map((r) => lineOf(r, { closed: true, degrees: true }))
const [W, H] = [1200, 800]
const looking = (lon, lat, R, flat) => camera({ x: X(lon), y: Y(lat), k: R * 2 * Math.PI * Math.cos(lat * Math.PI / 180) }, W, H, flat)

// What a canvas would have as its path, and whether a spot is inside it.
function pathOf (lines, cam) {
  const paths = []
  const g = {
    moveTo: (x, y) => paths.push([[x, y]]),
    lineTo: (x, y) => { if (paths.length) paths.at(-1).push([x, y]); else paths.push([[x, y]]) },
    arc: (cx, cy, r, a, b) => { for (let i = 0; i <= 60; i++) g.lineTo(cx + r * Math.cos(a + (b - a) * i / 60), cy + r * Math.sin(a + (b - a) * i / 60)) },
    closePath () {}
  }
  for (const l of lines) trace(g, l, cam)
  const inside = (x, y) => {
    let odd = false
    for (const p of paths) for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) odd = !odd
    return odd
  }
  return { paths, inside }
}

const KNOWN = [
  [-100, 45, 1], [-60, -10, 1], [20, 0, 1], [25, 25, 1], [90, 60, 1], [135, -25, 1], [105, 35, 1], [78, 22, 1], [-42, 72, 1], [0, -82, 1], [140, -80, 1], [172, 66, 1], [-176, 66.5, 1], [47, -19, 1],
  [-40, 30, 0], [-150, 0, 0], [170, 20, 0], [180, -30, 0], [80, -30, 0], [0, 88, 0], [-20, -40, 0], [51, 42, 0], [5, 38, 0], [90, 0, 0], [-140, -60, 0]
]

test('Land and sea are where they are, from every side', () => {
  for (let lon = -180; lon < 180; lon += 30) {
    for (const lat of [-83, -45, -10, 20, 60, 83]) {
      const cam = looking(lon, lat, 380, 0)
      const { inside } = pathOf(land, cam)
      for (const [a, b, dry] of KNOWN) {
        const at = placed(cam, X(a), Math.abs(b) > 85 ? null : Y(b))
        if (Math.abs(b) > 85 || !at || Math.hypot(at[0] - W / 2, at[1] - H / 2) > 365) continue
        assert.equal(inside(...at), Boolean(dry), `${a},${b} seen from ${lon},${lat}`)
      }
    }
  }
})

test('Half opened out, and flat, across the date line too', () => {
  for (const flat of [0.3, 0.7, 1]) {
    for (const [lon, lat] of [[10, 45], [179, 65], [-179, -17], [100, 40], [-75, -10]]) {
      const cam = looking(lon, lat, 1700, flat)
      const { inside } = pathOf(land, cam)
      for (const [a, b, dry] of KNOWN) {
        const at = Math.abs(b) < 85 && placed(cam, X(a), Y(b))
        if (!at || at[0] < 0 || at[1] < 0 || at[0] > W || at[1] > H) continue
        assert.equal(inside(...at), Boolean(dry), `${a},${b} seen from ${lon},${lat} at ${flat}`)
      }
    }
  }
})

test('From the sheet to the world and back', () => {
  for (const flat of [0, 0.25, 0.8, 1]) {
    const cam = looking(-122, 47, flat ? 1500 : 400, flat)
    for (const [a, b] of [[600, 400], [500, 300], [720, 610], [400, 420]]) {
      const back = placed(cam, ...spotAt(cam, a, b))
      assert.ok(Math.hypot(back[0] - a, back[1] - b) < 0.5, `${a},${b} at ${flat}: ${back}`)
    }
  }
  assert.equal(spotAt(looking(0, 0, 300, 0), 5, 5), null, 'beside the globe there is nothing')
})

test('A long route is drawn with few points, and in the right place', () => {
  const pts = Array.from({ length: 50000 }, (_, i) => [0.5 + i / 5e6, 0.35 + Math.sin(i / 4000) / 2000])
  const l = lineOf(pts)
  const cam = camera({ x: 0.505, y: 0.35, k: 100000 }, W, H, 1)
  const { paths } = pathOf([l], cam)
  assert.ok(paths[0].length < 200, `${paths[0].length} points`)
  for (let i = 0; i < pts.length; i += 997) {
    const [x, y] = placed(cam, ...pts[i])
    const near = Math.min(...paths[0].slice(1).map((q, j) => { const p = paths[0][j]; const [dx, dy] = [q[0] - p[0], q[1] - p[1]]; const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(x - p[0] - t * dx, y - p[1] - t * dy) }))
    assert.ok(near < 1.5, `${near} px off`)
  }
})

test('The light on the globe moves as it is turned, and is never out of sight', () => {
  const at = (lon, lat) => glintAt(looking(lon, lat, 380, 0))
  let last = at(-180, 20)
  for (let lon = -179; lon <= 180; lon++) {
    const now = at(lon, 20)
    assert.ok(now[2] > 0, `behind the globe from ${lon}`)
    // (Smooth, but where it's opposite: there it's too faint to see.)
    if (now[2] > 0.25) assert.ok(Math.hypot(now[0] - last[0], now[1] - last[1]) < 0.05, `jumps at ${lon}`)
    last = now
  }
  assert.ok(at(-80, 20)[0] > 0.2 && at(0, 20)[0] < -0.2, 'to the right of America, to the left of Europe')
})
