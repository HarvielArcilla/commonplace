// How books read: what's set for every book, and what's set for one. Kept on
// this computer. From Margins (github.com/HarvielArcilla/margins, MIT).

export const DEFAULTS = {
  // The text
  font: 'publisher', // the book's own, until you choose one
  fontSize: 19,
  fontWeight: 400,
  boldWeight: 700,
  strokes: 0, // px: thicker strokes, for thin faces on dark pages
  lineHeight: 1.6,
  letterSpacing: 0, // em
  wordSpacing: 0, // em
  paragraphSpacing: 0.4, // em
  paragraphIndent: 1.4, // em
  textAlign: 'publisher', // publisher | left | justify | center
  wordBreaks: 'book', // auto | book | never
  headingFont: 'same', // same | publisher | a face
  headingScale: 1,
  smallCapsHeadings: false,
  dropCaps: false,
  publisherStyles: 'respect', // respect | mix (your face and spacing for the text) | override
  ligatures: true,
  oldStyleNumbers: false,

  // The page
  flow: 'paginated', // paginated | scrolled (a chapter at a time) | continuous
  spread: 'auto', // auto | none | always
  marginH: 72,
  marginV: 36,
  lineLength: 66, // letters; 130: as long as fits
  columnGap: 64,
  deskX: 0, // the desk either side of the page, % of the window
  deskY: 0, // and above and below it
  pageRadius: 0, // px, with a desk
  crease: true, // the fold between two pages
  creaseDepth: 45,
  creaseWidth: 50,
  covers: true, // a cover shown as a closed book
  imageFit: 'contain', // contain | width | original

  // Colors and paper
  theme: 'paper',
  customColors: null, // { bg, fg, link, accent } over the theme's
  darkTheme: '', // the colors to use while the app is dark ('': the same)
  keepPublisherColors: true, // on light pages
  deskColor: '', // '': a shade darker than the page
  paperType: 'smooth', // paper.js
  paperTexture: 35, // %
  paperScale: 1,
  brightness: 100,
  warmth: 0,
  vignette: 0,
  dimImages: 0,
  invertImagesInDark: false,

  // Turning
  pageAnimation: 'curl', // turning.js
  animationMs: 280,
  curlFrom: 'auto', // auto (nearest the click) | top | middle | bottom
  clickZones: 'thirds', // turn-input.js
  invertZones: false,
  wheelTurns: true,
  wheelInvert: false,
  swipeTurns: true,
  keyVim: false,
  keyWasd: false,
  keyMedia: true,
  gamepad: true,
  autoTurnSeconds: 30,
  autoScrollSpeed: 40, // px a second

  // Along the foot
  facts: ['chapter', 'page', 'percent'],
  scrubber: true,

  // Help with reading
  ruler: 'off', // off | line | band | spotlight
  rulerLines: 3,
  rulerOpacity: 30,
  fixation: false, // the ends of words dimmed, so the eye lands on their starts
  fixationStrength: 45,
  voice: '',
  voiceRate: 1,
  voicePitch: 1,

  // Highlights
  highlightColor: 'yellow',
  highlightStyle: 'highlight',
  highlightOpacity: 45,

  // Reading time
  goalMinutes: 30,
  idleSeconds: 90,
  wpm: 250, // until your own pace is known

  // Your own presets (presets.js): [{ id, name, values }]
  ownText: [],
  ownColors: [],
  ownPages: []
}

// The same for every book, always.
const EVERYWHERE = new Set(['ownText', 'ownColors', 'ownPages', 'goalMinutes', 'idleSeconds', 'wpm', 'highlightColor', 'highlightStyle'])

const ALL = 'commonplace.books'
const ONE = 'commonplace.books.one' // book -> { at, set }
const MOST_BOOKS = 300

// (Only what's understood is taken: these are kept outside the app's own files.)
const like = (value, was) => (Array.isArray(was) ? Array.isArray(value) : was === null ? value === null || typeof value === 'object' : typeof value === typeof was && (typeof was !== 'number' || Number.isFinite(value)))
export const understood = (set) => Object.fromEntries(Object.entries(set || {}).filter(([k, v]) => k in DEFAULTS && like(v, DEFAULTS[k])))

const read = (key) => { try { return JSON.parse(localStorage.getItem(key) || '{}') || {} } catch { return {} } }
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)) } catch {} }

export class BookSettings {
  // book: which one (null for a look at one, which keeps nothing).
  constructor (book) {
    this.book = book
    this.all = understood(read(ALL))
    this.one = book ? understood(read(ONE)[book]?.set) : {}
    this.watching = new Set()
    this.values = { ...DEFAULTS, ...this.all, ...this.one }
  }

  get justThis () { return Object.keys(this.one).length > 0 }

  on (fn) { this.watching.add(fn); return () => this.watching.delete(fn) }

  // scope: 'all', 'one', or wherever each is set now.
  set (patch, scope = null) {
    const changed = Object.keys(patch).filter((k) => JSON.stringify(this.values[k]) !== JSON.stringify(patch[k]))
    for (const k of Object.keys(patch)) {
      const here = !EVERYWHERE.has(k) && this.book && (scope === 'one' || (scope !== 'all' && this.forOne))
      const to = here ? this.one : this.all
      to[k] = patch[k]
      if (!here && this.one[k] !== undefined) delete this.one[k]
    }
    this._keep()
    if (changed.length) this._now(changed)
  }

  // Changes go to this book only, or to every book.
  get forOne () { return this._forOne ?? this.justThis }
  scope (one) {
    this._forOne = one
    if (one || !this.justThis) return
    const changed = Object.keys(this.one)
    this.one = {}
    this._keep()
    this._now(changed)
  }

  reset (keys = Object.keys(DEFAULTS).filter((k) => !/^own[A-Z]/.test(k))) { this.set(Object.fromEntries(keys.map((k) => [k, DEFAULTS[k]]))) }

  _keep () {
    const kept = (set) => Object.fromEntries(Object.entries(set).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(DEFAULTS[k])))
    write(ALL, kept(this.all))
    if (!this.book) return
    const books = read(ONE)
    if (this.justThis) books[this.book] = { at: Date.now(), set: this.one }; else delete books[this.book]
    const old = Object.entries(books).sort((a, b) => b[1].at - a[1].at).slice(MOST_BOOKS)
    for (const [k] of old) delete books[k]
    write(ONE, books)
  }

  _now (changed) {
    this.values = { ...DEFAULTS, ...this.all, ...this.one }
    for (const fn of [...this.watching]) fn(changed)
  }
}
