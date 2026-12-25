// The typefaces that come with commonplace, so a design, a publication or a
// book looks the same on everybody's computer. All are free to use and pass
// on (SIL Open Font License, or Apache for Roboto Slab). The list is
// Margins' (github.com/HarvielArcilla/margins, MIT). No DOM code: the
// window's side is renderer/typefaces.js, and the build's is files.js.
//
//   [id, name, kind, what it's like, weights, has italics]
// A face with a range of weights has every one between.

import { $t } from '@commonplace/words'

const LIST = [
  ['literata', $t('Literata'), 'serif', $t('Designed for long reading on screens'), [200, 900], true],
  ['merriweather', 'Merriweather', 'serif', $t('Sturdy, and clear at small sizes'), [300, 900], true],
  ['lora', 'Lora', 'serif', $t('Warm, with calligraphic details'), [400, 700], true],
  ['eb-garamond', 'EB Garamond', 'serif', $t('The classic book typeface'), [400, 800], true],
  ['crimson-pro', 'Crimson Pro', 'serif', $t('Elegant, suited to novels'), [200, 900], true],
  ['source-serif-4', 'Source Serif 4', 'serif', $t('Crisp and neutral'), [200, 900], true],
  ['libre-baskerville', 'Libre Baskerville', 'serif', $t('Baskerville, optimized for screens'), [400, 700], true],
  ['libre-caslon-text', $t('Libre Caslon Text'), 'serif', $t('Bookish'), [400, 700], true],
  ['noto-serif', 'Noto Serif', 'serif', $t('Plain, with wide language support'), [100, 900], true],
  ['pt-serif', 'PT Serif', 'serif', $t('Quietly modern'), [400, 700], true],
  ['spectral', 'Spectral', 'serif', $t('Light and elegant'), [400, 700], true],
  ['alegreya', 'Alegreya', 'serif', $t('Lively, designed for literature'), [400, 900], true],
  ['vollkorn', 'Vollkorn', 'serif', $t('Dark and sturdy'), [400, 900], true],
  ['cormorant-garamond', 'Cormorant Garamond', 'serif', $t('Delicate, for large sizes'), [300, 700], true],
  ['newsreader', 'Newsreader', 'serif', $t('Designed for long news articles'), [200, 800], true],
  ['fraunces', 'Fraunces', 'serif', $t('Soft, with character'), [100, 900], true],
  ['ibm-plex-serif', 'IBM Plex Serif', 'serif', $t('Engineered'), [400, 700], true],
  ['gentium-book-plus', $t('Gentium Book Plus'), 'serif', $t('Scholarly'), [400, 700], true],
  ['playfair-display', 'Playfair Display', 'serif', $t('Dramatic, for headlines'), [400, 900], true],
  ['bitter', 'Bitter', 'slab', $t('Slab serif for screens'), [100, 900], true],
  ['roboto-slab', 'Roboto Slab', 'slab', $t('Geometric slab serif'), [100, 900], false],
  ['inter', $t('Inter'), 'sans', $t('Neutral'), [100, 900], true],
  ['source-sans-3', $t('Source Sans 3'), 'sans', $t('Clean and humanist'), [200, 900], true],
  ['ibm-plex-sans', 'IBM Plex Sans', 'sans', $t('Technical, with personality'), [100, 700], true],
  ['fira-sans', 'Fira Sans', 'sans', $t('Open'), [400, 700], true],
  ['nunito', 'Nunito', 'sans', $t('Rounded and friendly'), [200, 1000], true],
  ['atkinson-hyperlegible-next', $t('Atkinson Hyperlegible Next'), 'clear', $t('Highly distinguishable letters'), [200, 800], true],
  ['lexend', 'Lexend', 'clear', $t('Wide, and designed for readability'), [100, 900], false],
  ['opendyslexic', 'OpenDyslexic', 'clear', $t('Weighted at the bottom, for readers with dyslexia'), [400, 700], true],
  ['andika', 'Andika', 'clear', $t('Designed for people learning to read'), [400, 700], true],
  ['jetbrains-mono', 'JetBrains Mono', 'mono', $t('Every character has the same width'), [100, 800], true]
]
// (These come as two weights rather than a range.)
export const TWO_WEIGHTS = new Set(['libre-caslon-text', 'pt-serif', 'spectral', 'ibm-plex-serif', 'gentium-book-plus', 'fira-sans', 'opendyslexic', 'andika'])

export const FACES = LIST.map(([id, name, kind, blurb, weights, italic]) => ({ id, name, kind, blurb, weights, italic }))
export const KINDS = { serif: $t('Serif'), slab: $t('Slab serif'), sans: $t('Sans serif'), clear: $t('Accessible'), mono: $t('Monospace') }

// What stands in while a face loads, or for letters it doesn't have.
const BEHIND = {
  serif: 'Georgia, "Times New Roman", serif',
  slab: 'Rockwell, Georgia, serif',
  sans: 'system-ui, "Segoe UI", sans-serif',
  clear: 'Verdana, sans-serif',
  mono: 'ui-monospace, Menlo, Consolas, monospace'
}

const byName = new Map(FACES.map((f) => [f.name, f]))
export const faceNamed = (name) => byName.get(name) || null
// A font-family for a face, ours or one installed on a computer. (A name can
// come from somebody else's file: quotes and the like are left out of it.)
export const plainName = (name) => String(name || '').replace(/["'\\<>;{}()\u0000-\u001f]/g, '').slice(0, 80)
export function stackOf (name, kind = 'serif') {
  const ours = byName.get(name)
  return ours ? `"${ours.name}", ${BEHIND[ours.kind]}` : `"${plainName(name)}", ${BEHIND[kind] || BEHIND.serif}`
}

// The face for letters on a picture, a video or a painting. (They had a few
// of their own at first, by these names.)
export const LETTERS = 'Source Serif 4'
const WAS = { serif: LETTERS, sans: $t('Inter'), display: 'Playfair Display', mono: 'JetBrains Mono', hand: 'Fraunces' }
export const lettersIn = (font) => (Object.hasOwn(WAS, font) ? WAS[font] : plainName(font) || LETTERS)
