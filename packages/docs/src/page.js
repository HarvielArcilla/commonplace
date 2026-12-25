// Page setup for paged documents. Stored in the document itself
// (ydoc.getMap('page').get('setup')), so every collaborator sees the same pages.
// Pure data, no DOM: used by the editor, the PDF printer and the .docx exporter.

import { $t, locale } from '@commonplace/words'

export const PAGE_SIZES = {
  letter: { label: $t('Letter (8.5 × 11 in)'), width: 8.5, height: 11, pdf: $t('Letter') },
  a4: { label: 'A4 (210 × 297 mm)', width: 8.27, height: 11.69, pdf: 'A4' },
  legal: { label: $t('Legal (8.5 × 14 in)'), width: 8.5, height: 14, pdf: $t('Legal') }
}

export const DEFAULT_PAGE = {
  size: 'letter',
  orientation: 'portrait',
  margins: { top: 1, right: 1, bottom: 1, left: 1 }, // inches
  // A line of text at the top and bottom of every page. {page}, {pages},
  // {title} and {date} are filled in.
  header: '',
  footer: '{page}',
  // The first page's own, if it has them: { header, footer }.
  first: null,
  columns: 1 // the words run down one, then the next
}
export const MOST_COLUMNS = 3
export const COLUMN_GAP = 0.4 // inches

// A header or footer in its three places. It's kept as Word has it, with
// tabs between: 'left\tmiddle\tright'; one with no tabs is in the middle.
export function pagePlaces (text) {
  const [a = '', b, ...more] = String(text || '').split('\t')
  return b === undefined ? { left: '', center: a.trim(), right: '' } : { left: a.trim(), center: b.trim(), right: more.join(' ').trim() }
}
export const placed = ({ left = '', center = '', right = '' }) => { const [l, c, r] = [left, center, right].map((x) => String(x || '').replace(/\s+/g, ' ').trim()); return l || r ? [l, c, r].join('\t') : c }
// What a page (counted from 1) has at the top or the bottom.
export const lineOn = (setup, where, page) => (page === 1 && setup.first ? setup.first : setup)[where] || ''

// Splits header or footer text into text and fields:
// 'Page {page} of {pages}' -> ['Page ', { field: 'page' }, ' of ', { field: 'pages' }]
export function pageLine (text) {
  return String(text || '').split(/(\{(?:page|pages|title|date)\})/).filter(Boolean).map((part) => {
    const m = /^\{(page|pages|title|date)\}$/.exec(part)
    return m ? { field: m[1] } : part
  })
}

// Fills in a header or footer for one page.
export function fillPageLine (text, { page, pages, title = '', date = new Date() }) {
  return pageLine(text).map((p) => typeof p === 'string' ? p : { page: String(page), pages: String(pages), title, date: date.toLocaleDateString(locale()) }[p.field]).join('')
}

export const PX_PER_INCH = 96
export const PAGE_GAP = 28 // px between sheets on screen

export function normalizePage (setup) {
  const s = { ...DEFAULT_PAGE, ...(setup || {}) }
  s.margins = { ...DEFAULT_PAGE.margins, ...(setup?.margins || {}) }
  if (!PAGE_SIZES[s.size]) s.size = DEFAULT_PAGE.size
  if (s.orientation !== 'landscape') s.orientation = 'portrait'
  for (const k of ['top', 'right', 'bottom', 'left']) {
    const v = Number(s.margins[k])
    s.margins[k] = Number.isFinite(v) ? Math.min(Math.max(v, 0.25), 3) : 1
  }
  // Files from before headers and footers had only "page numbers: yes/no".
  if (setup && setup.footer == null && 'pageNumbers' in setup) s.footer = setup.pageNumbers ? '{page}' : ''
  s.header = String(s.header || '').slice(0, 300)
  s.footer = String(s.footer || '').slice(0, 300)
  s.first = s.first && typeof s.first === 'object' ? { header: String(s.first.header || '').slice(0, 300), footer: String(s.first.footer || '').slice(0, 300) } : null
  s.columns = Math.min(MOST_COLUMNS, Math.max(1, Math.round(Number(s.columns)) || 1))
  s.pageNumbers = /\{page\}/.test(s.footer) || /\{page\}/.test(s.header)
  return s
}

// Page dimensions in inches, with orientation applied.
export function pageInches (setup) {
  const s = normalizePage(setup)
  const { width, height } = PAGE_SIZES[s.size]
  return s.orientation === 'landscape' ? { width: height, height: width } : { width, height }
}

// Everything the on-screen layout needs, in CSS pixels.
export function pageGeometry (setup) {
  const s = normalizePage(setup)
  const { width, height } = pageInches(s)
  const px = (inches) => Math.round(inches * PX_PER_INCH)
  const m = { top: px(s.margins.top), right: px(s.margins.right), bottom: px(s.margins.bottom), left: px(s.margins.left) }
  const wide = px(width) - m.left - m.right
  const columnGap = px(COLUMN_GAP)
  return {
    width: px(width),
    height: px(height),
    margins: m,
    columns: s.columns,
    columnGap,
    pageWidth: wide,
    // (How wide a line of words is.)
    contentWidth: Math.floor((wide - columnGap * (s.columns - 1)) / s.columns),
    contentHeight: px(height) - m.top - m.bottom,
    gap: PAGE_GAP,
    pageNumbers: s.pageNumbers,
    header: s.header,
    footer: s.footer,
    first: s.first
  }
}

export function readPage (ydoc) {
  return normalizePage(ydoc.getMap('page').get('setup'))
}

// How text looks when nothing is said about it: what the editor shows, and
// what a new Word file says. A document opened from a Word file has the
// file's own (docx/read.js).
export const DEFAULT_LOOK = (() => {
  const p = { font: 'Georgia', size: 12, color: '', bold: false, italic: false, before: 0, after: 8, line: 1.25 }
  const h = (size, before, after) => ({ ...p, size, bold: true, color: '1F2430', before, after, line: 1.2 })
  return { p, h1: h(20, 18, 6), h2: h(16, 14, 5), h3: h(13, 12, 4) }
})()

export const readLook = (ydoc) => ydoc.getMap('page').get('look') || null
