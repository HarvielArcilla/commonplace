// The world that comes with the app: coastlines, borders and the names of
// countries (Natural Earth, public domain; as world-atlas has them), and how
// it's drawn, flat or as a globe. Needs no network.

import { lineOf, placed, trace } from './map-lines.js'
import { RAD, X, Y } from './map-math.js'
import { zoomOf } from './map-plan.js'
import { colors } from './map-style.js'
import { locale } from '@commonplace/words'

// Countries by number, as in the outlines, and by letters, as Intl has names for.
const ISO = '4AF 8AL 10AQ 12DZ 16AS 20AD 24AO 28AG 31AZ 32AR 36AU 40AT 44BS 48BH 50BD 51AM 52BB 56BE 60BM 64BT 68BO 70BA 72BW 76BR 84BZ 86IO 90SB 92VG 96BN 100BG 104MM 108BI 112BY 116KH 120CM 124CA 132CV 136KY 140CF 144LK 148TD 152CL 156CN 158TW 170CO 174KM 178CG 180CD 184CK 188CR 191HR 192CU 196CY 203CZ 204BJ 208DK 212DM 214DO 218EC 222SV 226GQ 231ET 232ER 233EE 234FO 238FK 239GS 242FJ 246FI 248AX 250FR 258PF 260TF 262DJ 266GA 268GE 270GM 275PS 276DE 288GH 296KI 300GR 304GL 308GD 316GU 320GT 324GN 328GY 332HT 334HM 336VA 340HN 344HK 348HU 352IS 356IN 360ID 364IR 368IQ 372IE 376IL 380IT 384CI 388JM 392JP 398KZ 400JO 404KE 408KP 410KR 414KW 417KG 418LA 422LB 426LS 428LV 430LR 434LY 438LI 440LT 442LU 446MO 450MG 454MW 458MY 462MV 466ML 470MT 478MR 480MU 484MX 492MC 496MN 498MD 499ME 500MS 504MA 508MZ 512OM 516NA 520NR 524NP 528NL 531CW 533AW 534SX 540NC 548VU 554NZ 558NI 562NE 566NG 570NU 574NF 578NO 580MP 583FM 584MH 585PW 586PK 591PA 598PG 600PY 604PE 608PH 612PN 616PL 620PT 624GW 626TL 630PR 634QA 642RO 643RU 646RW 652BL 654SH 659KN 660AI 662LC 663MF 666PM 670VC 674SM 678ST 682SA 686SN 688RS 690SC 694SL 702SG 703SK 704VN 705SI 706SO 710ZA 716ZW 724ES 728SS 729SD 732EH 740SR 748SZ 752SE 756CH 760SY 762TJ 764TH 768TG 776TO 780TT 784AE 788TN 792TR 795TM 796TC 800UG 804UA 807MK 818EG 826GB 831GG 832JE 833IM 834TZ 840US 850VI 854BF 858UY 860UZ 862VE 876WF 882WS 887YE 894ZM'

let world = null // { land, borders, names }
let coming = null

// Resolves once it's here.
export const loadWorld = () => (coming ||= load())

async function load () {
  const [{ feature, mesh }, topo] = await Promise.all([import('topojson-client'), import('world-atlas/countries-50m.json')])
  const data = topo.default || topo
  const { land, countries } = data.objects
  const rings = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [])
  world = {
    land: feature(data, land).features.flatMap((f) => rings(f.geometry)).flat().map((r) => lineOf(r, { closed: true, degrees: true })),
    borders: mesh(data, countries, (a, b) => a !== b).coordinates.map((l) => lineOf(l, { degrees: true })),
    names: naming(countries.geometries.map((g) => ({ id: g.id, name: g.properties.name, rings: rings(feature(data, g).geometry).map((p) => p[0]) })))
  }
  return world
}

// Towns, largest first: [name, x, y] (GeoNames, CC BY 4.0; also cities.js).
// Says whether that was news.
export const TOWNS_FROM = 3.4 // the zoom from which any are shown
let towns = null
export async function loadTowns () {
  if (towns) return false
  const { cities } = (await import('./data/cities.json')).default
  towns = cities.split('\n').map((line) => { const [name, , , lat, lon] = line.split('|'); return [name, X(Number(lon)), Y(Number(lat))] })
  return true
}

// Each country's name, in the app's language, at the middle of its largest
// part, and how wide and how large that is.
function naming (countries) {
  const letters = new Map(ISO.split(' ').map((s) => [Number(s.slice(0, -2)), s.slice(-2)]))
  let say = null
  try { say = new Intl.DisplayNames(locale(), { type: 'region', style: 'short' }) } catch {}
  return countries.map(({ id, name, rings }) => {
    const code = id ? letters.get(Number(id)) : name === 'Kosovo' ? 'XK' : null
    if (!code) return null
    let best = null
    for (const r of rings) {
      const l = lineOf(r, { degrees: true })
      let [area, cx, cy] = [0, 0, 0]
      for (let i = 1; i < l.n; i++) {
        const cross = l.mx[i - 1] * l.my[i] - l.mx[i] * l.my[i - 1]
        area += cross; cx += (l.mx[i - 1] + l.mx[i]) * cross; cy += (l.my[i - 1] + l.my[i]) * cross
      }
      // (As large as it is, not as Mercator has it.)
      const size = Math.abs(area) * Math.cos(Math.asin(l.mid[2])) ** 2
      if (area && (!best || size > best.size)) best = { size, x: cx / 3 / area, y: cy / 3 / area, wide: l.x1 - l.x0 }
    }
    return best && { ...best, name: say?.of(code) || name }
  }).filter(Boolean).sort((a, b) => b.size - a.size)
}

// The sea, the land and its borders; on a globe, the globe.
export function drawWorld (g, cam, dark) {
  const c = colors(dark)
  const { W, H, R, flat } = cam
  const whole = flat < 1
  if (whole) { g.beginPath(); g.arc(W / 2, H / 2, R * (1 + 2 * flat), 0, 7); g.fillStyle = c.water; g.fill() } else { g.fillStyle = c.water; g.fillRect(0, 0, W, H) }
  if (whole) glint(g, cam, dark ? 0.24 : 0.75)
  if (world) {
    g.lineJoin = 'round'
    g.beginPath()
    for (const l of world.land) trace(g, l, cam)
    g.fillStyle = c.paper
    g.fill('evenodd')
    g.strokeStyle = c.shore
    g.lineWidth = 0.75
    g.stroke()
    g.beginPath()
    for (const l of world.borders) trace(g, l, cam)
    g.strokeStyle = c.border
    g.lineWidth = 0.6
    g.stroke()
  }
  if (flat > 0.6) return
  // (Land shines too, but far less than water.)
  glint(g, cam, dark ? 0.05 : 0.12)
  // Round: a little darker all the way around the edge. (The same on every
  // side: it's what's round about it, not the light.)
  const edge = g.createRadialGradient(W / 2, H / 2, R * 0.6, W / 2, H / 2, R)
  const shade = (much) => (dark ? `rgba(0,0,0,${much * 1.6})` : `rgba(20,30,40,${much})`)
  edge.addColorStop(0, shade(0))
  edge.addColorStop(0.6, shade(0.05))
  edge.addColorStop(1, shade(0.18))
  g.globalAlpha = Math.max(0, 1 - flat / 0.6)
  g.beginPath(); g.arc(W / 2, H / 2, R, 0, 7); g.fillStyle = edge; g.fill()
  g.strokeStyle = c.shore; g.lineWidth = 1; g.stroke()
  g.globalAlpha = 1
}

// Light on the globe. It comes from one place out in the world, so it moves
// as the globe is turned: half as far, being halfway between where the light
// is and where we are, as it is on anything round that shines. That's also
// why there's always some of it on our side, thinner towards the edge.
const LIGHT = [-40, 22].map((d) => d * RAD) // (over the Atlantic, so it's mostly on water)
const LIT = [Math.cos(LIGHT[1]) * Math.cos(LIGHT[0]), Math.cos(LIGHT[1]) * Math.sin(LIGHT[0]), Math.sin(LIGHT[1])]
export function glintAt ({ sl, cl, sp, cp }) {
  const near = LIT[0] * cl + LIT[1] * sl
  const [x, y, z] = [LIT[1] * cl - LIT[0] * sl, LIT[2] * cp - near * sp, LIT[2] * sp + near * cp + 1]
  const len = Math.hypot(x, y, z)
  return len < 0.05 ? [0, 0, 0] : [x / len, y / len, z / len] // (right, up, towards us)
}
function glint (g, cam, much) {
  const [x, y, z] = glintAt(cam)
  const strong = much * Math.min(1, z * 1.6) * Math.max(0, 1 - cam.flat / 0.6)
  if (strong < 0.01) return
  const { W, H, R } = cam
  g.save()
  g.beginPath(); g.arc(W / 2, H / 2, R, 0, 7); g.clip()
  g.translate(W / 2 + x * R, H / 2 - y * R)
  // (Seen from the side, a round patch is narrower.)
  g.rotate(Math.atan2(-y, x))
  g.scale(Math.max(0.25, z), 1)
  const size = R * 0.8
  const shine = g.createRadialGradient(0, 0, 0, 0, 0, size)
  for (const [at, part] of [[0, 1], [0.2, 0.72], [0.45, 0.32], [0.7, 0.09], [1, 0]]) shine.addColorStop(at, `rgba(255,255,255,${strong * part})`)
  g.fillStyle = shine
  g.fillRect(-size, -size, size * 2, size * 2)
  g.restore()
}

// Names of countries with room for them. free(a, b, wide): whether nothing
// else is there (and takes the place).
export function drawNames (g, cam, dark, serif, free) {
  if (!world) return
  const c = colors(dark)
  g.textAlign = 'center'
  g.lineWidth = 3
  for (const n of world.names) {
    const wide = n.wide * cam.k
    if (wide < 34) continue
    const at = placed(cam, n.x, n.y)
    if (!at || at[0] < 0 || at[1] < 0 || at[0] > cam.W || at[1] > cam.H) continue
    // (Near the edge of the globe there's no room, whatever the country's size.)
    if (cam.flat < 0.5 && Math.hypot(at[0] - cam.W / 2, at[1] - cam.H / 2) > cam.R * 0.86) continue
    const size = Math.max(11, Math.min(19, 9 + Math.sqrt(n.size) * cam.R * 0.05))
    g.font = `italic ${size}px ${serif}`
    const w = g.measureText(n.name).width
    if (w > wide * 1.05 || !free(at[0] - w / 2, at[1], w)) continue
    g.strokeStyle = c.halo; g.strokeText(n.name, at[0], at[1] + size / 3)
    g.fillStyle = c.soft; g.fillText(n.name, at[0], at[1] + size / 3)
  }
  g.textAlign = 'start'
  const zoom = zoomOf(cam.k)
  if (!towns || zoom < TOWNS_FROM) return
  // (More of them, the closer in.)
  const most = Math.min(towns.length, 30 * 2 ** ((zoom - TOWNS_FROM) * 1.7))
  g.font = `13px ${serif}`
  for (let i = 0; i < most; i++) {
    const [name, x, y] = towns[i]
    const at = placed(cam, x, y)
    if (!at || at[0] < 0 || at[1] < 0 || at[0] > cam.W || at[1] > cam.H || !free(at[0] - 3, at[1], g.measureText(name).width + 12)) continue
    g.beginPath(); g.arc(at[0], at[1], 2, 0, 7); g.fillStyle = c.soft; g.fill()
    g.strokeStyle = c.halo; g.strokeText(name, at[0] + 6, at[1] + 4)
    g.fillStyle = c.ink; g.fillText(name, at[0] + 6, at[1] + 4)
  }
}

// The lines of the globe, every 15 degrees, fading as it opens out.
let grid = null
export function drawGrid (g, cam, dark) {
  if (cam.flat > 0.9) return
  grid ||= [
    ...Array.from({ length: 24 }, (_, i) => lineOf(Array.from({ length: 41 }, (_, j) => [i * 15 - 180, j * 4 - 80]), { degrees: true })),
    ...Array.from({ length: 11 }, (_, i) => lineOf(Array.from({ length: 91 }, (_, j) => [j * 4 - 180, i * 15 - 75]), { degrees: true }))
  ]
  g.beginPath()
  for (const l of grid) trace(g, l, cam)
  g.strokeStyle = colors(dark).ink
  g.lineWidth = 0.5
  g.globalAlpha = 0.13 * (1 - cam.flat)
  g.stroke()
  g.globalAlpha = 1
}
