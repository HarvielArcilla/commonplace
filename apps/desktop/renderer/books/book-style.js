// How a book's page is dressed: the reading stylesheet put into each page, and
// highlights and other marks drawn with the CSS Custom Highlight API (so the
// book's own markup, and the places saved against it, are never touched).
// Used by the book on screen and by the hidden window that draws the pages
// either side, so both dress a page the same. From Margins
// (github.com/HarvielArcilla/margins, MIT).

import { cssFor, faceNamed, stackOf } from '../typefaces.js'
import { rgba, mix, isDark, colorHex } from './themes.js'

// A book that names no face, or only asks for "serif", gets a good one.
const STAND_IN = 'Literata'
const PLAIN_SERIF = new Set(['serif', 'times', 'times new roman', 'tinos', 'liberation serif'])

const oneOf = (value, of, or) => (of.includes(value) ? value : or)

export function buildContentCss (s, theme) {
  const dark = isDark(theme)
  const imp = '!important'
  const own = s.font === 'publisher'
  const body = own ? null : stackOf(s.font)
  const headingFace = s.headingFont === 'same' ? s.font : s.headingFont
  const heading = headingFace === 'publisher' ? null : stackOf(headingFace)
  const mode = s.publisherStyles
  const text = 'p, li, blockquote, dd, dt, figcaption, td, th, div'
  const hyphens = { auto: 'auto', book: 'manual', never: 'none' }[s.wordBreaks] || 'manual'
  const align = oneOf(s.textAlign, ['left', 'justify', 'center'], null)
  const out = [cssFor([s.font, headingFace, own ? STAND_IN : null].filter((f) => f && faceNamed(f)))]
  // (On the root and not !important, so any face the book names still wins.)
  if (own) out.push(`html { font-family: ${stackOf(STAND_IN)}; }\n  html[data-cp-serif] body { font-family: ${stackOf(STAND_IN)} ${imp}; }`)
  // (color-scheme: always light, to match the frame, or an opaque backdrop flashes in.)
  out.push(`:root { color-scheme: light; }
  html { text-rendering: optimizeLegibility; }
  html, body { background: transparent ${imp}; }
  body {
    font-size: ${s.fontSize}px ${imp};
    ${mode !== 'respect' ? `line-height: ${s.lineHeight} ${imp};` : ''}
    ${body && mode !== 'respect' ? `font-family: ${body} ${imp};` : ''}
    font-weight: ${s.fontWeight} ${imp};
    letter-spacing: ${s.letterSpacing}em ${imp};
    word-spacing: ${s.wordSpacing}em ${imp};
    hyphens: ${hyphens} ${imp};
    ${hyphens === 'auto' ? 'hyphenate-limit-chars: 6 3 2;' : ''}
    font-variant-ligatures: ${s.ligatures ? 'common-ligatures' : 'none'};
    font-variant-numeric: ${s.oldStyleNumbers ? 'oldstyle-nums' : 'normal'};
    ${s.strokes ? `-webkit-text-stroke: ${s.strokes}px currentColor;` : ''}
    overflow-wrap: break-word;
  }
  ${hyphens === 'none' ? `body * { hyphens: none ${imp}; word-break: normal ${imp}; }` : ''}
  b, strong { font-weight: ${s.boldWeight} ${imp}; }`)
  // The book's own colors are kept on a light page. On a dark one they'd
  // mostly be dark ink on a dark page.
  if (!s.keepPublisherColors || dark) {
    out.push(`body { color: ${theme.fg} ${imp}; }
  body *:not(a):not(a *) { color: inherit ${imp}; }
  body * { background-color: transparent ${imp}; border-color: ${rgba(theme.fg, 0.25)} ${imp}; }
  a, a * { color: ${theme.link} ${imp}; }
  hr { border-color: ${rgba(theme.fg, 0.3)} ${imp}; }`)
  } else out.push(`body { color: ${theme.fg}; }\n  a { color: ${theme.link}; }`)
  if (mode !== 'respect') {
    const scope = mode === 'override' ? 'body *:not(code):not(pre):not(kbd):not(samp):not(tt)' : text
    out.push(`${scope} {
    ${body ? `font-family: ${body} ${imp};` : ''}
    line-height: ${s.lineHeight} ${imp};
    letter-spacing: inherit ${imp};
    word-spacing: inherit ${imp};
  }
  ${mode === 'override' ? `${scope}:not(h1):not(h2):not(h3):not(h4):not(h5):not(h6):not(sup):not(sub):not(small) { font-size: 1em ${imp}; }
  body *:not(b):not(strong):not(h1):not(h2):not(h3):not(h4):not(h5):not(h6):not(th) { font-weight: inherit ${imp}; }` : ''}
  p { margin-top: 0 ${imp}; margin-bottom: ${s.paragraphSpacing}em ${imp}; text-indent: ${s.paragraphIndent}em ${imp}; }
  h1 + p, h2 + p, h3 + p, h4 + p, h5 + p, h6 + p, hr + p, blockquote + p, figure + p, p:first-child,
  p[class*="center" i], p[class*="noindent" i], p[class*="no-indent" i], p[class*="first" i] { text-indent: 0 ${imp}; }`)
  }
  if (align) {
    out.push(`${text} { text-align: ${align} ${imp}; }
  [class*="center" i], [style*="center" i], [align="center" i] { text-align: center ${imp}; }
  [class*="right" i] { text-align: right ${imp}; }`)
  }
  out.push(`h1, h2, h3, h4, h5, h6 {
    ${heading ? `font-family: ${heading} ${imp};` : ''}
    ${s.headingScale !== 1 ? `zoom: ${s.headingScale};` : ''}
    ${s.smallCapsHeadings ? `font-variant: small-caps ${imp}; letter-spacing: 0.04em ${imp};` : ''}
    line-height: 1.25 ${imp};
    hyphens: ${hyphens === 'auto' ? 'manual' : hyphens} ${imp};
    text-align: ${align === 'justify' ? 'center' : 'inherit'};
  }`)
  if (s.dropCaps) {
    out.push(`h1 + p::first-letter, h2 + p::first-letter, h3 + p::first-letter, figure + p::first-letter,
  section > p:first-of-type::first-letter, body > p:first-of-type::first-letter {
    initial-letter: 3; margin-right: 0.12em; color: ${theme.accent} ${imp}; font-weight: ${Math.max(500, s.fontWeight)};
  }`)
  }
  const pictures = [s.dimImages ? `brightness(${1 - s.dimImages / 100})` : '', dark && s.invertImagesInDark ? 'invert(1) hue-rotate(180deg)' : ''].filter(Boolean).join(' ')
  out.push(`img, svg, video { max-width: 100% ${imp}; ${pictures ? `filter: ${pictures};` : ''} }
  ${s.imageFit === 'width' ? `img { width: 100% ${imp}; height: auto ${imp}; }` : ''}
  ${s.imageFit === 'original' ? `img { max-height: none ${imp}; }` : ''}
  ::selection { background: ${rgba(theme.accent, dark ? 0.45 : 0.3)}; }
  pre, code { white-space: pre-wrap ${imp}; }
  ::highlight(cp-word-ends) { color: ${mix(theme.fg, theme.bg, 0.5 - s.fixationStrength / 400)}; }
  ::highlight(cp-found) { background-color: ${rgba(theme.accent, 0.35)}; }
  ::highlight(cp-spoken) { background-color: ${rgba(theme.link, dark ? 0.45 : 0.28)}; }
  ::highlight(cp-flash) { background-color: ${rgba(theme.accent, 0.5)}; }`)
  return out.join('\n')
}

function sheet (doc, id, css) {
  let tag = doc.getElementById(id)
  if (css == null) { tag?.remove(); return }
  if (!tag) { tag = doc.createElement('style'); tag.id = id; doc.head.append(tag) }
  if (tag.textContent !== css) tag.textContent = css
}

// Dresses a page. blankFirst: the part after the cover, which opens on a
// right-hand page; endOnLeft: a page's width, for the part before the back
// cover, which ends on a left-hand one; expand(): there are more pages now.
export function applyPageCss (contents, s, theme, { blankFirst = false, endOnLeft = 0, expand = () => {} } = {}) {
  const doc = contents.document
  sheet(doc, 'cp-reader-style', buildContentCss(s, theme))
  doc.documentElement.toggleAttribute('data-cp-serif', s.font === 'publisher' && Boolean(doc.body) && families(doc).every((f) => PLAIN_SERIF.has(f)))
  lead(doc, blankFirst || Boolean(endOnLeft && contents.cpLead))
  contents.cpEven = endOnLeft ? evenOut(contents, endOnLeft, expand) : Promise.resolve()
  if (!endOnLeft) contents.cpLead = false
}
function families (doc) {
  doc.documentElement.removeAttribute('data-cp-serif')
  return doc.defaultView.getComputedStyle(doc.body).fontFamily.toLowerCase().replace(/["']/g, '').split(',').map((f) => f.trim()).filter((f) => f !== STAND_IN.toLowerCase() && f !== 'georgia')
}

// A blank first page: an empty first column (a ::before, so the book's own
// elements, and places saved against them, stay as they are). The view is
// as wide as from the text's first page to its last, so there's a mark in a
// column of its own after the text too, past all the book's elements.
function lead (doc, on) {
  sheet(doc, 'cp-blank-first', on ? 'body::before { content: ""; display: block; height: 1px; break-after: column; }' : null)
  const tail = doc.getElementById('cp-blank-tail')
  if (!on) tail?.remove()
  else if (!tail && doc.body) {
    const d = doc.createElement('div')
    d.id = 'cp-blank-tail'
    d.setAttribute('aria-hidden', 'true')
    d.style.cssText = 'break-before: column; height: 1px; margin: 0; padding: 0;'
    doc.body.append(d)
  }
}

// Pages are shown in pairs, so when the text before the back cover would end
// on a right-hand page, this part starts on one instead (after a blank, as
// printed books often begin a chapter), which moves its end to the left.
async function evenOut (contents, pageW, expand) {
  const doc = contents.document
  const win = doc.defaultView
  const twoFrames = () => new Promise((resolve) => win.requestAnimationFrame(() => win.requestAnimationFrame(resolve)))
  try {
    await doc.fonts?.ready
    await twoFrames()
    const had = Boolean(doc.getElementById('cp-blank-first'))
    const pages = Math.round(contents.textWidth() / pageW) - (had ? 1 : 0)
    contents.cpLead = pages % 2 === 0
    if (contents.cpLead === had) return
    lead(doc, contents.cpLead)
    await twoFrames()
    expand()
    await twoFrames()
  } catch { /* the page has gone */ }
}

// The ends of words, dimmed, so the eye lands on their starts.
const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’]*/gu
const MOST_WORDS = 60000 // (in one part of a book; past this it isn't drawn)
export function dimWordEnds (contents, s) {
  const win = contents.window
  const doc = contents.document
  const marks = win?.CSS?.highlights
  if (!marks) return
  if (!s.fixation) { marks.delete('cp-word-ends'); return }
  if (contents.cpDimmed === s.fixationStrength && marks.has('cp-word-ends')) return
  contents.cpDimmed = s.fixationStrength
  const keep = 0.25 + (s.fixationStrength / 100) * 0.4 // how much of each word stays as it is
  const all = new win.Highlight()
  all.priority = 0
  const walker = doc.createTreeWalker(doc.body, win.NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement?.closest('script,style,code,pre,svg') ? 2 : 1) })
  let n = 0
  for (let node = walker.nextNode(); node && n < MOST_WORDS; node = walker.nextNode()) {
    for (const m of node.data.matchAll(WORD)) {
      const start = Math.max(1, Math.ceil(m[0].length * keep))
      if (start >= m[0].length) continue
      all.add(new win.StaticRange({ startContainer: node, startOffset: m.index + start, endContainer: node, endOffset: m.index + m[0].length }))
      n++
    }
  }
  marks.set('cp-word-ends', all)
}

// ---- highlights -----------------------------------------------------------------

const keyFor = (h) => `cp-a-${h.style || 'highlight'}-${colorHex(h.color).slice(1)}${h.mine ? '-m' : ''}`

function ruleFor (key, s, theme) {
  const [, , style, hex, mine] = key.split('-')
  const dark = isDark(theme)
  const c = `#${hex}`
  const alpha = (s.highlightOpacity / 100) * (dark ? 0.75 : 1) * (mine ? 0.8 : 1)
  const bg = rgba(c, alpha)
  const line = dark ? mix(c, '#ffffff', 0.15) : mix(c, '#000000', 0.15)
  const deco = (kind) => `text-decoration: underline ${kind} ${line}; text-decoration-thickness: 2px; text-underline-offset: 3px;`
  const body = {
    highlight: `background-color: ${bg};`,
    marker: `background-color: ${bg}; ${deco('solid')}`,
    underline: deco('solid'),
    wavy: `text-decoration: underline wavy ${line}; text-decoration-thickness: 1.5px; text-underline-offset: 3px;`,
    dotted: deco('dotted'),
    dashed: deco('dashed'),
    double: `text-decoration: underline double ${line}; text-underline-offset: 2px;`,
    strike: `text-decoration: line-through ${line}; text-decoration-thickness: 2px;`,
    text: `color: ${dark ? mix(c, '#ffffff', 0.2) : mix(c, '#000000', 0.35)};`,
    glow: `text-shadow: 0 0 6px ${rgba(c, 0.9)}, 0 0 1px ${rgba(c, 0.9)}; background-color: ${rgba(c, alpha * 0.35)};`
  }[style] || `background-color: ${bg};`
  return `::highlight(${key}) { ${body} }`
}

const spineOf = (cfi) => {
  try { return new window.ePub.CFI(cfi).spinePos } catch { return -1 }
}

// Draws highlights ([{ id, cfi, color, style, mine }]) into a page;
// returns [{ h, range }] for telling which one was clicked.
export function drawHighlights (contents, items, s, theme) {
  const win = contents.window
  const doc = contents.document
  const reg = win?.CSS?.highlights
  if (!reg) return []
  for (const k of [...reg.keys()]) if (k.startsWith('cp-a-')) reg.delete(k)
  const groups = new Map()
  const hits = []
  for (const h of items) {
    if (spineOf(h.cfi) !== contents.sectionIndex) continue
    let range
    try { range = contents.range(h.cfi) } catch { range = null }
    if (!range || range.collapsed) continue
    hits.push({ h, range })
    const k = keyFor(h)
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(range)
  }
  let css = ''
  for (const [k, ranges] of groups) {
    const hl = new win.Highlight(...ranges)
    hl.priority = 2
    reg.set(k, hl)
    css += ruleFor(k, s, theme) + '\n'
  }
  sheet(doc, 'cp-anno-style', css)
  return hits
}
