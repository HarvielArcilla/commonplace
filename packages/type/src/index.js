// The typefaces that come with commonplace, so a design, a publication or a
// book looks the same on everybody's computer. All are free to use and pass
// on (SIL Open Font License, or Apache for Roboto Slab). The list is
// Margins' (github.com/HarvielArcilla/margins, MIT). No DOM code: the
// window's side is renderer/typefaces.js, and the build's is files.js.
//
//   [id, name, kind, what it's like, weights, has italics]
// A face with a range of weights has every one between.

const LIST = [
  ['literata', 'Literata', 'serif', 'Made for long reading on screens', [200, 900], true],
  ['merriweather', 'Merriweather', 'serif', 'Sturdy, and clear when small', [300, 900], true],
  ['lora', 'Lora', 'serif', 'Warm, with a brush in it', [400, 700], true],
  ['eb-garamond', 'EB Garamond', 'serif', 'The classic book face', [400, 800], true],
  ['crimson-pro', 'Crimson Pro', 'serif', 'Elegant, for novels', [200, 900], true],
  ['source-serif-4', 'Source Serif 4', 'serif', 'Crisp and neutral', [200, 900], true],
  ['libre-baskerville', 'Libre Baskerville', 'serif', 'Baskerville, made for screens', [400, 700], true],
  ['libre-caslon-text', 'Libre Caslon Text', 'serif', 'Bookish', [400, 700], true],
  ['noto-serif', 'Noto Serif', 'serif', 'Plain, for many languages', [100, 900], true],
  ['pt-serif', 'PT Serif', 'serif', 'Quietly modern', [400, 700], true],
  ['spectral', 'Spectral', 'serif', 'Light and elegant', [400, 700], true],
  ['alegreya', 'Alegreya', 'serif', 'Lively, for literature', [400, 900], true],
  ['vollkorn', 'Vollkorn', 'serif', 'Dark and hearty', [400, 900], true],
  ['cormorant-garamond', 'Cormorant Garamond', 'serif', 'Fine, for large sizes', [300, 700], true],
  ['newsreader', 'Newsreader', 'serif', 'For the news, at length', [200, 800], true],
  ['fraunces', 'Fraunces', 'serif', 'Soft, with character', [100, 900], true],
  ['ibm-plex-serif', 'IBM Plex Serif', 'serif', 'Engineered', [400, 700], true],
  ['gentium-book-plus', 'Gentium Book Plus', 'serif', 'Scholarly', [400, 700], true],
  ['playfair-display', 'Playfair Display', 'serif', 'Dramatic, for headlines', [400, 900], true],
  ['bitter', 'Bitter', 'slab', 'Slab serif for screens', [100, 900], true],
  ['roboto-slab', 'Roboto Slab', 'slab', 'Geometric slab serif', [100, 900], false],
  ['inter', 'Inter', 'sans', 'Neutral', [100, 900], true],
  ['source-sans-3', 'Source Sans 3', 'sans', 'Clean, with a hand in it', [200, 900], true],
  ['ibm-plex-sans', 'IBM Plex Sans', 'sans', 'Technical, with personality', [100, 700], true],
  ['fira-sans', 'Fira Sans', 'sans', 'Open', [400, 700], true],
  ['nunito', 'Nunito', 'sans', 'Rounded and friendly', [200, 1000], true],
  ['atkinson-hyperlegible-next', 'Atkinson Hyperlegible Next', 'clear', 'Letters nobody can mix up', [200, 800], true],
  ['lexend', 'Lexend', 'clear', 'Wide, and easy on the eyes', [100, 900], false],
  ['opendyslexic', 'OpenDyslexic', 'clear', 'Heavy at the foot, for dyslexic readers', [400, 700], true],
  ['andika', 'Andika', 'clear', 'For people learning to read', [400, 700], true],
  ['jetbrains-mono', 'JetBrains Mono', 'mono', 'Every letter as wide as the next', [100, 800], true]
]
// (These come as two weights rather than a range.)
export const TWO_WEIGHTS = new Set(['libre-caslon-text', 'pt-serif', 'spectral', 'ibm-plex-serif', 'gentium-book-plus', 'fira-sans', 'opendyslexic', 'andika'])

export const FACES = LIST.map(([id, name, kind, blurb, weights, italic]) => ({ id, name, kind, blurb, weights, italic }))
export const KINDS = { serif: 'Serif', slab: 'Slab serif', sans: 'Sans serif', clear: 'Easy to read', mono: 'Monospace' }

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
const WAS = { serif: LETTERS, sans: 'Inter', display: 'Playfair Display', mono: 'JetBrains Mono', hand: 'Fraunces' }
export const lettersIn = (font) => (Object.hasOwn(WAS, font) ? WAS[font] : plainName(font) || LETTERS)
