// Paper: a texture laid under the page (so it turns with the page), and the
// fold between two pages. From Margins (github.com/HarvielArcilla/margins,
// MIT).
//
// Textures are generated, not shipped: each is a seamless tile drawn once
// per paper type and light/dark theme and cached. They carry their own
// transparency (dark fibers and light flecks), so they work on any page
// color without blend modes, which keeps them cheap to draw.

import { $t } from '@commonplace/words'

export const PAPERS = [
  { id: 'smooth', name: $t('Plain') },
  { id: 'grain', name: $t('Fine grain') },
  { id: 'cotton', name: $t('Cotton') },
  { id: 'laid', name: $t('Laid') },
  { id: 'linen', name: $t('Linen') },
  { id: 'vellum', name: $t('Vellum') },
  { id: 'recycled', name: $t('Recycled') },
  { id: 'newsprint', name: $t('Newsprint') },
  { id: 'parchment', name: $t('Parchment') },
  { id: 'coldpress', name: $t('Cold press') },
  { id: 'custom', name: $t('Your image') }
]

const TILE = 256 // css px
const cache = new Map()

// ---------- seamless noise ----------
function rng (seed) {
  let s = seed >>> 0 || 1
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296 }
}

// Periodic value noise over a size×size field, wrapping at the edges.
function noiseField (size, cells, seed) {
  const r = rng(seed)
  const g = Array.from({ length: cells * cells }, r)
  const at = (x, y) => g[((y % cells) + cells) % cells * cells + (((x % cells) + cells) % cells)]
  const f = new Float32Array(size * size)
  const k = cells / size
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fx = x * k; const fy = y * k
      const x0 = Math.floor(fx); const y0 = Math.floor(fy)
      let tx = fx - x0; let ty = fy - y0
      tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty)
      const a = at(x0, y0); const b = at(x0 + 1, y0); const c = at(x0, y0 + 1); const d = at(x0 + 1, y0 + 1)
      f[y * size + x] = a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty
    }
  }
  return f
}

function fbm (size, octaves, base, seed) {
  const out = new Float32Array(size * size)
  let amp = 1; let total = 0
  for (let o = 0; o < octaves; o++) {
    const n = noiseField(size, base << o, seed + o * 101)
    for (let i = 0; i < out.length; i++) out[i] += n[i] * amp
    total += amp
    amp *= 0.5
  }
  for (let i = 0; i < out.length; i++) out[i] /= total
  return out
}

// ---------- tiles ----------
// dark: rgb used for darker marks; light: for lighter marks. Values are
// alpha in 0..1 per pixel: positive darkens, negative lightens.
function render (type, dark) {
  const S = TILE * 2 // drawn at 2× for sharp screens
  const c = document.createElement('canvas')
  c.width = c.height = S
  const g = c.getContext('2d')
  const img = g.createImageData(S, S)
  const shade = new Float32Array(S * S) // + darker, - lighter
  const r = rng(type.length * 7919 + 17)
  const add = (field, k, bias = 0.5) => { for (let i = 0; i < shade.length; i++) shade[i] += (field[i] - bias) * k }
  const speck = (n, size, k, minLen = 0, maxLen = 0) => {
    for (let i = 0; i < n; i++) {
      const x0 = r() * S; const y0 = r() * S
      const len = minLen + r() * (maxLen - minLen)
      const ang = r() * Math.PI
      const steps = Math.max(1, Math.round(len))
      const v = k * (0.5 + r())
      for (let j = 0; j <= steps; j++) {
        const x = Math.round(x0 + Math.cos(ang) * j + (r() - 0.5) * 0.6)
        const y = Math.round(y0 + Math.sin(ang) * j + (r() - 0.5) * 0.6)
        for (let dy = 0; dy < size; dy++) {
          for (let dx = 0; dx < size; dx++) {
            const xi = (((x + dx) % S) + S) % S; const yi = (((y + dy) % S) + S) % S
            shade[yi * S + xi] += v
          }
        }
      }
    }
  }

  switch (type) {
    case 'grain':
      for (let i = 0; i < shade.length; i++) shade[i] += (r() - 0.5) * 0.10
      add(fbm(S, 3, 16, 3), 0.06)
      break
    case 'cotton':
      add(fbm(S, 4, 8, 11), 0.10)
      for (let i = 0; i < shade.length; i++) shade[i] += (r() - 0.5) * 0.05
      speck(260, 1, 0.05, 6, 28)
      speck(140, 1, -0.06, 4, 20)
      break
    case 'laid': {
      add(fbm(S, 3, 12, 5), 0.06)
      for (let i = 0; i < shade.length; i++) shade[i] += (r() - 0.5) * 0.04
      // fine laid lines across, chain lines down
      for (let y = 0; y < S; y++) {
        const laid = Math.sin((y / S) * Math.PI * 2 * 64) * 0.035
        for (let x = 0; x < S; x++) {
          const chain = Math.max(0, 1 - Math.abs(((x / S) * 4) % 1 - 0.5) * 2 * 30) * 0.05
          shade[y * S + x] += laid + chain
        }
      }
      break
    }
    case 'linen': {
      const n = fbm(S, 2, 24, 9)
      for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
          const i = y * S + x
          const warp = Math.sin((x / S) * Math.PI * 2 * 90 + n[i] * 3) * 0.045
          const weft = Math.sin((y / S) * Math.PI * 2 * 90 + n[i] * 3) * 0.045
          shade[i] += Math.max(warp, weft) + (r() - 0.5) * 0.04
        }
      }
      break
    }
    case 'vellum':
      add(fbm(S, 5, 4, 21), 0.12)
      for (let i = 0; i < shade.length; i++) shade[i] += (r() - 0.5) * 0.025
      break
    case 'recycled':
      add(fbm(S, 4, 8, 31), 0.08)
      for (let i = 0; i < shade.length; i++) shade[i] += (r() - 0.5) * 0.08
      speck(900, 1, 0.16)
      speck(120, 2, 0.12)
      speck(160, 1, 0.08, 3, 10)
      break
    case 'newsprint':
      add(fbm(S, 3, 24, 41), 0.08)
      for (let i = 0; i < shade.length; i++) shade[i] += (r() - 0.5) * 0.14
      speck(400, 1, 0.06, 3, 12)
      break
    case 'parchment': {
      const m = fbm(S, 5, 3, 51)
      for (let i = 0; i < shade.length; i++) shade[i] += Math.pow(Math.max(0, m[i] - 0.35), 1.6) * 0.5 + (r() - 0.5) * 0.03
      add(fbm(S, 3, 20, 52), 0.05)
      break
    }
    case 'coldpress': {
      const b = fbm(S, 4, 10, 61)
      // emboss the bumps: light from the top left
      for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
          const i = y * S + x
          const dx = b[i] - b[y * S + ((x + 2) % S)]
          const dy = b[i] - b[((y + 2) % S) * S + x]
          shade[i] += (dx + dy) * 1.4 + (r() - 0.5) * 0.03
        }
      }
      break
    }
    default:
      return null
  }

  const darkInk = dark ? [0, 0, 0] : [70, 52, 30]
  const lightInk = dark ? [255, 255, 255] : [255, 252, 240]
  const strength = dark ? 0.8 : 1
  for (let i = 0, p = 0; i < shade.length; i++, p += 4) {
    const v = shade[i] * strength
    const col = v >= 0 ? darkInk : lightInk
    img.data[p] = col[0]; img.data[p + 1] = col[1]; img.data[p + 2] = col[2]
    img.data[p + 3] = Math.min(255, Math.round(Math.abs(v) * 255 * 1.6))
  }
  g.putImageData(img, 0, 0)
  return c.toDataURL('image/png')
}

export function tileUrl (type, dark) {
  const key = `${type}|${dark ? 1 : 0}`
  if (!cache.has(key)) cache.set(key, render(type, dark))
  return cache.get(key)
}

// ---------- the crease ----------
// A gutter is a page curving down into the binding: light falls off slowly,
// then quickly into a narrow dark line, with a faint highlight where the
// paper turns toward you before it dips. Drawn once per setting into a tile
// (with a touch of fixed noise, so the long faint falloff doesn't band) and
// repeated down the spread. Deterministic, so the hidden page renderer draws
// exactly the same crease.
const CREASE_TILE = 128
const creases = new Map()
function creaseUrl (width, d, dark) {
  const key = `${width}|${d}|${dark}`
  if (creases.has(key)) return creases.get(key)
  const k = 2 // drawn at 2x
  const w = width * k; const h = CREASE_TILE * k
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const g = c.getContext('2d')
  const img = g.createImageData(w, h)
  const r = rng(7331)
  const peak = dark ? 0.35 + d * 0.6 : 0.12 + d * 0.62
  const ink = dark ? [0, 0, 0] : [38, 24, 10]
  const profile = new Float32Array(w)
  for (let x = 0; x < w; x++) {
    const u = Math.abs((x + 0.5) / w * 2 - 1) // 0 at the fold, 1 at the edges
    const fade = Math.pow(1 - u, 2.4)
    const shadow = peak * (0.6 * Math.exp(-u * 8) * (1 - u) + 0.4 * fade)
    const hl = dark ? 0 : 0.07 * d * Math.exp(-Math.pow((u - 0.3) / 0.09, 2))
    profile[x] = shadow - hl
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4
      const v = profile[x] + (r() - 0.5) * (1.2 / 255)
      const col = v >= 0 ? ink : [255, 253, 246]
      img.data[p] = col[0]; img.data[p + 1] = col[1]; img.data[p + 2] = col[2]
      img.data[p + 3] = Math.max(0, Math.min(255, Math.round(Math.abs(v) * 255)))
    }
  }
  g.putImageData(img, 0, 0)
  if (creases.size > 8) creases.clear() // (a slider draws one for every step)
  creases.set(key, c.toDataURL('image/png'))
  return creases.get(key)
}

// Lays both on a page. own: your picture, for the paper that is one.
export function dressPaper ({ paper, spine }, s, dark, { cols, own = null }) {
  const strength = s.paperTexture / 100
  const mine = s.paperType === 'custom'
  const url = strength <= 0 || s.paperType === 'smooth' ? null : mine ? own : tileUrl(s.paperType, dark)
  paper.hidden = !url
  Object.assign(paper.style, {
    backgroundImage: url ? `url("${url}")` : '',
    backgroundSize: !mine ? `${TILE * s.paperScale}px` : s.paperScale !== 1 ? `${Math.round(s.paperScale * 100)}% auto` : 'cover',
    // (A picture blends in by how strong it is; a texture is drawn faint.)
    opacity: String(mine ? strength : Math.min(1, strength * 1.15))
  })
  spine.hidden = !s.crease || cols !== 2
  if (spine.hidden) return
  const width = Math.round(50 + s.creaseWidth * 2.2)
  Object.assign(spine.style, {
    width: `${width}px`,
    left: `calc(50% - ${width / 2}px)`,
    backgroundImage: `url("${creaseUrl(width, s.creaseDepth / 100, dark)}")`,
    backgroundSize: `${width}px ${CREASE_TILE}px`
  })
}
