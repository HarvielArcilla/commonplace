// Which files each typeface is made of, from its @fontsource package: for
// the build, which copies them (apps/desktop/build.mjs), and the window,
// which loads them (renderer/typefaces.js).

import { FACES, TWO_WEIGHTS } from './index.js'

// (Source Serif 4 is whole, from Adobe: the app's own words are set in it.)
export const WHOLE = { 'source-serif-4': { 'source-serif-4-wght-normal.woff2': 'SourceSerif4Variable-Roman.ttf.woff2', 'source-serif-4-wght-italic.woff2': 'SourceSerif4Variable-Italic.ttf.woff2' } }
// (Two of them lack something: bold italics, and letters past the first range.)
const missing = (id, subset, w, style) => (id === 'libre-caslon-text' && w === 700 && style === 'italic') || (id === 'opendyslexic' && subset !== 'latin')

// (fontsource's own ranges, so the second file is only read when it's needed.)
const RANGES = {
  latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  'latin-ext': 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF'
}

export const packageOf = (id) => `${TWO_WEIGHTS.has(id) ? '@fontsource' : '@fontsource-variable'}/${id}`

// [{ file: in its package, weight, style, range }]
export function filesOf (id) {
  const face = FACES.find((f) => f.id === id)
  if (WHOLE[id]) return Object.keys(WHOLE[id]).map((file) => ({ file, weight: face.weights.join(' '), style: file.includes('italic') ? 'italic' : 'normal', range: 'U+0-10FFFF' }))
  const out = []
  for (const [subset, range] of Object.entries(RANGES)) {
    for (const style of face.italic ? ['normal', 'italic'] : ['normal']) {
      const weights = TWO_WEIGHTS.has(id) ? face.weights : [null]
      for (const w of weights) if (!missing(id, subset, w, style)) out.push({ file: `${id}-${subset}-${w || 'wght'}-${style}.woff2`, weight: w ? String(w) : face.weights.join(' '), style, range })
    }
  }
  return out
}
