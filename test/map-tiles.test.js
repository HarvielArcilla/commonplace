// The streets under a map ask the service for as little as they can.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { LIMITS, MapTiles, isTile } from '../apps/desktop/src/map-tiles.js'
import { MOST, inSight, planFor, zoomOf } from '../apps/desktop/renderer/map-plan.js'
import { X, Y } from '../apps/desktop/renderer/map-math.js'

const HOST = 'https://tiles.test'
// A service that writes down what it's asked. at.once: the most at a time.
function service ({ size = 1000, status = () => 200 } = {}) {
  const asked = []
  const at = { version: 'v1', now: 0, once: 0, agents: new Set() }
  const get = async (url, { headers }) => {
    asked.push(url.slice(HOST.length))
    at.agents.add(headers['User-Agent'])
    at.once = Math.max(at.once, ++at.now)
    await new Promise((resolve) => setTimeout(resolve, 2))
    at.now--
    if (url === `${HOST}/planet`) return new Response(JSON.stringify({ tiles: [at.where || `${HOST}/planet/${at.version}/{z}/{x}/{y}.pbf`] }))
    if (!url.includes(`/${at.version}/`)) return new Response('', { status: 404 })
    const code = status(url)
    return new Response(code === 200 ? crypto.randomBytes(size) : null, { status: code })
  }
  return { asked, at, get }
}
const make = (t, s, more = {}) => {
  const dir = more.dir || fs.mkdtempSync(path.join(os.tmpdir(), 'cp-maps-'))
  if (!more.dir) t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return new MapTiles({ key: crypto.createHash('sha256').update('key').digest(), version: '1.2.3', server: HOST, get: s.get, ...more, dir })
}
const some = (n, z = 14) => Array.from({ length: n }, (_, i) => [z, 100 + i, 200])

test('opening a file again asks for nothing, on another day either', async (t) => {
  const s = service()
  const maps = make(t, s)
  assert.equal(await maps.keep(some(10)), 10)
  assert.equal(s.asked.length, 11, 'and once where the map is')
  assert.ok(s.at.once <= 4, 'their rule: four at a time')
  assert.deepEqual([...s.at.agents], ['commonplace/1.2.3 (+https://github.com/HarvielArcilla/commonplace)'])
  const again = make(t, s, { dir: maps.dir })
  assert.equal(await again.keep(some(10)), 0)
  assert.equal((await again.tile([14, 105, 200], { ask: true })).length, 1000)
  assert.equal(s.asked.length, 11)
  // Half a year on, streets may have changed.
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + LIMITS.fresh + 1000 })
  assert.equal(await make(t, s, { dir: maps.dir }).keep(some(10)), 10)
})

test('looking around writes nothing down, and holds only so much', async (t) => {
  const s = service({ size: 900 * 1024 })
  const maps = make(t, s)
  for (const tile of some(40)) await maps.tile(tile, { ask: true })
  assert.deepEqual(fs.readdirSync(maps.dir), ['where.json'])
  assert.ok(maps.heldBytes <= LIMITS.held)
  const n = s.asked.length
  await maps.tile([14, 139, 200], { ask: true })
  assert.equal(s.asked.length, n, 'just seen: still here')
  assert.equal(await maps.tile([14, 9, 9]), null)
  assert.equal(s.asked.length, n, 'only looked for here unless told to ask')
  // Asked for by several at once, it's one request.
  await Promise.all(Array.from({ length: 5 }, () => maps.tile([14, 7, 7], { ask: true })))
  assert.equal(s.asked.length, n + 1)
})

test('a file keeps a few tiles however many are wanted, and few bytes', async (t) => {
  const small = service()
  await make(t, small).keep(some(500))
  assert.equal(small.asked.length - 1, LIMITS.file)
  const large = service({ size: 1024 ** 2 })
  await make(t, large).keep(some(40))
  assert.ok(large.asked.length - 1 <= LIMITS.fileBytes / 1024 ** 2 + LIMITS.atOnce)
})

test('off, nothing is asked; and what’s kept doesn’t say where', async (t) => {
  const s = service()
  let on = false
  const maps = make(t, s, { allowed: () => on })
  assert.equal(await maps.tile([3, 1, 1], { ask: true }), null)
  await maps.keep(some(3))
  assert.equal(s.asked.length, 0)
  on = true
  await maps.keep([[14, 8579, 5738]])
  const names = fs.readdirSync(maps.dir).filter((n) => n !== 'where.json')
  assert.equal(names.length, 1)
  assert.match(names[0], /^[0-9a-f]{32}$/)
  // (Another computer's key finds nothing, and can't read it.)
  assert.equal(await make(t, s, { dir: maps.dir, key: crypto.randomBytes(32) }).tile([14, 8579, 5738]), null)
})

test('a new edition of the map is found, a place with nothing on it is kept as that, and no answer isn’t asked for again at once', async (t) => {
  const s = service({ status: (url) => (url.includes('/9/9.') ? 204 : url.includes('/8/8.') ? 503 : 200) })
  const maps = make(t, s)
  await maps.keep(some(1))
  s.at.version = 'v2'
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 120e3 })
  assert.equal((await maps.tile([14, 1, 1], { ask: true })).length, 1000)
  assert.equal((await maps.tile([14, 9, 9], { ask: true })).length, 0)
  const n = s.asked.length
  assert.equal(await maps.tile([14, 8, 8], { ask: true }), null)
  assert.equal(await maps.tile([14, 2, 2], { ask: true }), null)
  assert.equal(s.asked.length, n + 1)
})

test('it can’t be sent elsewhere, or be made to take something huge', async (t) => {
  const away = service()
  away.at.where = 'https://elsewhere.test/{z}/{x}/{y}'
  assert.equal(await make(t, away).tile([1, 0, 0], { ask: true }), null)
  assert.deepEqual(away.asked, ['/planet'])
  const huge = service({ size: LIMITS.each + 1 })
  assert.equal(await make(t, huge).tile([1, 0, 0], { ask: true }), null)
  for (const bad of [null, [15, 0, 0], [1, 2, 0], [1, -1, 0], [1, 0.5, 0], ['1', 0, 0], [1, 0], '../..']) assert.equal(isTile(bad), false)
})

test('what a file needs: what’s in sight, then its way, closer and closer', () => {
  const [W, H] = [1300, 560]
  const way = Array.from({ length: 200 }, (_, i) => [X(8.54 + i * 0.0003), Y(47.378 - i * 0.0002)])
  const view = { x: X(8.57), y: Y(47.358), k: 512 * 2 ** 12.6 }
  const plan = planFor([way], view, W, H)
  assert.ok(plan.length <= MOST && plan.every(isTile))
  assert.equal(new Set(plan.map(String)).size, plan.length)
  assert.deepEqual(plan.slice(0, inSight(view, W, H).length), inSight(view, W, H))
  assert.deepEqual([...new Set(plan.map(([z]) => z))], [12, 13, 14])
  // A route across a continent: what's in sight, and no more than fits.
  const far = [[X(-9), Y(38)], [X(30), Y(60)]]
  const wide = { x: X(10), y: Y(50), k: 512 * 2 ** 5.2 }
  assert.ok(planFor([far], wide, W, H).length <= MOST)
  // The whole world: the app's own coastlines do.
  assert.deepEqual(planFor([far], { x: 0.5, y: 0.5, k: 1300 }, W, H), [])
  assert.ok(zoomOf(512) === 0)
})
