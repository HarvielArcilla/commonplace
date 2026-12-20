// How a book's page is dressed: the reading stylesheet put into each page,
// and highlights drawn with the CSS Custom Highlight API (so the book's own
// markup, and the places saved against it, are never touched). From
// Margins (github.com/HarvielArcilla/margins, MIT), with its font catalog
// replaced by the faces this computer already has.

import { rgba, mix, isDark, colorHex } from './themes.js'

// The faces to read in. 'publisher' keeps the book's own.
export const FONTS = [
  { id: 'publisher', name: 'The book’s own', stack: null },
  { id: 'serif', name: 'Serif', stack: '"Iowan Old Style", "Charter", "Sitka Text", "Cambria", Georgia, serif' },
  { id: 'oldstyle', name: 'Old style', stack: '"Palatino Linotype", Palatino, "Book Antiqua", "URW Palladio L", Georgia, serif' },
  { id: 'sans', name: 'Sans serif', stack: '-apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif' },
  { id: 'accessible', name: 'Easy to read', stack: '"Atkinson Hyperlegible", Verdana, Tahoma, sans-serif' },
  { id: 'mono', name: 'Monospace', stack: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace' }
]
const fontStack = (id) => FONTS.find((f) => f.id === id)?.stack || null

export const DEFAULTS = {
  theme: 'paper',
  font: 'publisher',
  fontSize: 19,
  lineHeight: 1.6,
  paragraphSpacing: 0.4,
  paragraphIndent: 1.4,
  textAlign: 'publisher', // publisher | left | justify
  publisherStyles: 'mix', // respect | mix | override
  flow: 'paginated', // paginated | scrolled
  spread: 'auto', // auto | none
  marginH: 64,
  lineLength: 66, // characters a line; 130: no limit
  highlightColor: 'yellow',
  highlightStyle: 'highlight',
  highlightOpacity: 45
}

export function buildContentCss (s, theme) {
  const dark = isDark(theme)
  const body = fontStack(s.font)
  const imp = '!important'
  const mode = s.publisherStyles
  const text = 'p, li, blockquote, dd, dt, figcaption, td, th, div'
  const out = []
  // A book that names no font gets a good book face rather than Times.
  out.push(`:root { color-scheme: light; }
  html { font-family: ${fontStack('serif')}; text-rendering: optimizeLegibility; }
  html, body { background: transparent ${imp}; }
  body {
    font-size: ${s.fontSize}px ${imp};
    ${mode !== 'respect' ? `line-height: ${s.lineHeight} ${imp};` : ''}
    ${body && mode !== 'respect' ? `font-family: ${body} ${imp};` : ''}
    hyphens: manual ${imp};
    overflow-wrap: break-word;
    color: ${theme.fg} ${imp};
  }
  body *:not(a):not(a *) { color: inherit ${imp}; }
  body * { background-color: transparent ${imp}; border-color: ${rgba(theme.fg, 0.25)} ${imp}; }
  a, a * { color: ${theme.link} ${imp}; }
  hr { border-color: ${rgba(theme.fg, 0.3)} ${imp}; }`)
  if (mode !== 'respect') {
    const scope = mode === 'override' ? 'body *:not(code):not(pre):not(kbd):not(samp):not(tt)' : text
    out.push(`${scope} {
      ${body ? `font-family: ${body} ${imp};` : ''}
      line-height: ${s.lineHeight} ${imp};
    }
    p { margin-top: 0 ${imp}; margin-bottom: ${s.paragraphSpacing}em ${imp}; text-indent: ${s.paragraphIndent}em ${imp}; }
    h1 + p, h2 + p, h3 + p, h4 + p, h5 + p, h6 + p, hr + p, blockquote + p, figure + p, p:first-child,
    p[class*="center" i], p[class*="noindent" i], p[class*="no-indent" i], p[class*="first" i] { text-indent: 0 ${imp}; }`)
  }
  if (s.textAlign !== 'publisher') {
    out.push(`${text} { text-align: ${s.textAlign} ${imp}; }
    [class*="center" i], [style*="center" i], [align="center" i] { text-align: center ${imp}; }`)
  }
  out.push(`h1, h2, h3, h4, h5, h6 { line-height: 1.25 ${imp}; }
    img, svg, video { max-width: 100% ${imp}; ${dark ? 'filter: brightness(0.85);' : ''} }
    ::selection { background: ${rgba(theme.accent, dark ? 0.45 : 0.3)}; }
    pre, code { white-space: pre-wrap ${imp}; }
    ::highlight(cp-flash) { background-color: ${rgba(theme.accent, 0.5)}; }`)
  return out.join('\n')
}

export function applyPageCss (contents, s, theme) {
  const doc = contents.document
  let tag = doc.getElementById('cp-reader-style')
  if (!tag) { tag = doc.createElement('style'); tag.id = 'cp-reader-style'; doc.head.append(tag) }
  const css = buildContentCss(s, theme)
  if (tag.textContent !== css) tag.textContent = css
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
  let tag = doc.getElementById('cp-anno-style')
  if (!tag) { tag = doc.createElement('style'); tag.id = 'cp-anno-style'; doc.head.append(tag) }
  if (tag.textContent !== css) tag.textContent = css
  return hits
}
