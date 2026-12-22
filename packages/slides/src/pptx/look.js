// What things in a PowerPoint file look like: theme colors and their
// shades, and shapes as outlines.

import { kids, kid, attr } from '@commonplace/formats/ooxml'

const hex = (v) => (/^[0-9a-f]{6}$/i.test(v || '') ? `#${v.toLowerCase()}` : null)
const num = (v, d = 0) => (v == null || v === '' || !Number.isFinite(Number(v)) ? d : Number(v))
const PRESET_COLORS = { black: '000000', white: 'ffffff', red: 'ff0000', green: '008000', blue: '0000ff', yellow: 'ffff00', gray: '808080', orange: 'ffa500', purple: '800080' }

export function readTheme (root) {
  const colors = {}
  const el = kid(root, 'a:themeElements')
  for (const c of kids(kid(el, 'a:clrScheme'))) { const v = hex(attr(kid(c, 'a:srgbClr'), 'val') || attr(kid(c, 'a:sysClr'), 'lastClr')); if (v) colors[c.name.slice(2)] = v }
  const face = (which) => attr(kid(el, 'a:fontScheme', which, 'a:latin'), 'typeface') || ''
  return { colors, minor: face('a:minorFont'), major: face('a:majorFont') }
}

// The color said by what's in a fill: its base, made lighter or darker.
// own: the color a style passes on ("phClr").
export function colorOf (node, theme, own = null) {
  for (const c of kids(node)) {
    let v = null
    if (c.name === 'a:srgbClr') v = hex(attr(c, 'val'))
    else if (c.name === 'a:sysClr') v = hex(attr(c, 'lastClr'))
    else if (c.name === 'a:prstClr') v = hex(PRESET_COLORS[attr(c, 'val')])
    else if (c.name === 'a:schemeClr') { const n = attr(c, 'val'); v = n === 'phClr' ? own : theme.colors[theme.map?.[n] || { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' }[n] || n] || null } else continue
    return v && shade(v, kids(c))
  }
  return null
}

function shade (color, changes) {
  let [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
  for (const c of changes) {
    const v = num(attr(c, 'val')) / 100000
    if (c.name === 'a:shade') [r, g, b] = [r, g, b].map((x) => x * v)
    else if (c.name === 'a:tint') [r, g, b] = [r, g, b].map((x) => 1 - (1 - x) * v)
    else if (['a:lumMod', 'a:lumOff', 'a:satMod'].includes(c.name)) {
      let [h, s, l] = toHsl(r, g, b)
      if (c.name === 'a:lumMod') l *= v; else if (c.name === 'a:lumOff') l += v; else s = Math.min(1, s * v)
      ;[r, g, b] = toRgb(h, s, Math.max(0, Math.min(1, l)))
    }
  }
  return `#${[r, g, b].map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0')).join('')}`
}

function toHsl (r, g, b) {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (!d) return [0, 0, l]
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h / 6, d / (1 - Math.abs(2 * l - 1)), l]
}

function toRgb (h, s, l) {
  const f = (n) => { const k = (n + h * 12) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)) }
  return [f(0), f(8), f(4)]
}

// A fill: its color, null for none, undefined if it says nothing.
export function fillOf (node, theme, own) {
  for (const f of kids(node)) {
    if (f.name === 'a:noFill') return null
    if (f.name === 'a:solidFill') return colorOf(f, theme, own)
    if (f.name === 'a:gradFill') return colorOf(kid(f, 'a:gsLst', 'a:gs'), theme, own)
    if (f.name === 'a:pattFill') return colorOf(kid(f, 'a:fgClr'), theme, own)
  }
  return undefined
}

// ---- outlines, in a box 1000 wide and high ------------------------------------------

export const PATHS = {
  line: 'M0 0L1000 1000',
  straightConnector1: 'M0 0L1000 1000',
  bentConnector3: 'M0 0H500V1000H1000',
  bentConnector2: 'M0 0H1000V1000',
  curvedConnector3: 'M0 0C500 0 500 1000 1000 1000',
  triangle: 'M500 0L1000 1000H0Z',
  rtTriangle: 'M0 0L1000 1000H0Z',
  diamond: 'M500 0L1000 500L500 1000L0 500Z',
  flowChartDecision: 'M500 0L1000 500L500 1000L0 500Z',
  parallelogram: 'M250 0H1000L750 1000H0Z',
  trapezoid: 'M250 0H750L1000 1000H0Z',
  pentagon: 'M500 0L1000 382L809 1000H191L0 382Z',
  hexagon: 'M250 0H750L1000 500L750 1000H250L0 500Z',
  octagon: 'M293 0H707L1000 293V707L707 1000H293L0 707V293Z',
  homePlate: 'M0 0H750L1000 500L750 1000H0Z',
  chevron: 'M0 0H750L1000 500L750 1000H0L250 500Z',
  rightArrow: 'M0 250H600V0L1000 500L600 1000V750H0Z',
  leftArrow: 'M1000 250H400V0L0 500L400 1000V750H1000Z',
  upArrow: 'M250 1000V400H0L500 0L1000 400H750V1000Z',
  downArrow: 'M250 0V600H0L500 1000L1000 600H750V0Z',
  leftRightArrow: 'M0 500L250 0V250H750V0L1000 500L750 1000V750H250V1000Z',
  star5: 'M500 0L618 382H1000L691 618L809 1000L500 764L191 1000L309 618L0 382H382Z',
  mathPlus: 'M350 0H650V350H1000V650H650V1000H350V650H0V350H350Z',
  plus: 'M250 0H750V250H1000V750H750V1000H250V750H0V250H250Z'
}

// A shape's outline: { shape } for the plain ones, { shape, path } for
// others.
export function outline (spPr) {
  const prst = attr(kid(spPr, 'a:prstGeom'), 'prst')
  if (prst === 'ellipse') return { shape: 'ellipse' }
  if (/round/i.test(prst || '')) return { shape: 'round' }
  if (PATHS[prst]) return { shape: prst, path: PATHS[prst] }
  const own = kid(spPr, 'a:custGeom', 'a:pathLst')
  if (own) { const path = kids(own, 'a:path').map(drawn).filter(Boolean).join(''); if (path) return { shape: 'drawn', path } }
  return { shape: 'rect' }
}

function drawn (p) {
  const w = num(attr(p, 'w')) || 1
  const h = num(attr(p, 'h')) || 1
  if (w === 1 && h === 1) return ''
  let at = [0, 0]
  let out = ''
  const pts = (n) => kids(n, 'a:pt').map((q) => (at = [num(attr(q, 'x')) / w * 1000, num(attr(q, 'y')) / h * 1000])).map((q) => q.map((v) => Math.round(v * 10) / 10).join(' ')).join(' ')
  for (const c of kids(p)) {
    if (c.name === 'a:moveTo') out += `M${pts(c)}`
    else if (c.name === 'a:lnTo') out += `L${pts(c)}`
    else if (c.name === 'a:cubicBezTo') out += `C${pts(c)}`
    else if (c.name === 'a:quadBezTo') out += `Q${pts(c)}`
    else if (c.name === 'a:close') out += 'Z'
    else if (c.name === 'a:arcTo') {
      const [rx, ry] = [num(attr(c, 'wR')) / w * 1000, num(attr(c, 'hR')) / h * 1000]
      const a = num(attr(c, 'stAng')) / 60000 * Math.PI / 180
      const s = num(attr(c, 'swAng')) / 60000 * Math.PI / 180
      const mid = [at[0] - rx * Math.cos(a), at[1] - ry * Math.sin(a)]
      at = [mid[0] + rx * Math.cos(a + s), mid[1] + ry * Math.sin(a + s)]
      out += `A${Math.round(rx)} ${Math.round(ry)} 0 ${Math.abs(s) > Math.PI ? 1 : 0} ${s > 0 ? 1 : 0} ${Math.round(at[0])} ${Math.round(at[1])}`
    }
  }
  return /NaN/.test(out) ? '' : out
}
