// Publications in commonDesign: their pages in the margin, how they're set
// up, the styles their words are in, and the stories running through them.
// What a publication is, is @commonplace/design's book.js and story.js.

import { $parts, $t, locale } from '@commonplace/words'
import * as Y from 'yjs'
import { CONTENT_FIELD } from '@commonplace/docs'
import { toMarkdown } from '@commonplace/docs/markdown-out'
import { SHAPES } from '@commonplace/whiteboard/model'
import { addMaster, addPage, columnsOf, inBook, inMargins, mastersIn, movePage, pagesIn, setBook, setMaster, PAGE_SIZES } from '@commonplace/design/book'
import { ALIGNS, STYLE_NAMES, continueIn, framesOf, newStory, readStyles, setStyle, setWords, storyFrom, storyText } from '@commonplace/design/story'
import { addUntilFits, copyShapes, placed, removeShapes, settle } from '@commonplace/design/model'
import { el, svg, openMenu, toast, cleanError } from './ui.js'
import { icons, kindIcon } from './icons.js'
import { state, cp, openFile } from './state.js'
import { bindText } from './bind-text.js'
import { pickList } from './pick-list.js'
import { facePicker } from './face-picker.js'
import { finishCreate, freeSpot, render, setTool, shareSelf, showBox } from './canvas-view.js'
import { button, choice, color, grid, note, num, row, section, tick } from './insp-parts.js'

// Sizes on paper: inches where they're used, millimeters elsewhere.
const INCHES = /^(en-US|en-LR|my)/.test(navigator.language)
export const PAPER = INCHES ? { per: 96, name: 'in', step: 0.05 } : { per: 96 / 25.4, name: 'mm', step: 1 }
export const POINT = 96 / 72

const go = (v, ids) => { v.selected = new Set(ids); shareSelf(v); render(v) }
const pageOf = (v, s) => { for (let p = s, n = 0; p && n < 40; p = v.shapeOf(p.parent), n++) if (inBook(p)) return p; return null }
// The page being worked on: where what's selected is, or the first.
const here = (v) => pageOf(v, v.shapeOf([...v.selected][0])) || null

// ---- pages in the margin ---------------------------------------------------------------------

export function drawPages (v) {
  const all = v.shapes
  const pages = pagesIn(all)
  const masters = mastersIn(all)
  const now = here(v)
  const { w, h, facing } = v.book
  const letter = new Map(masters.map((m, i) => [m.id, String.fromCharCode(65 + (i % 26))]))
  const show = (p) => { go(v, [p.id]); showBox(v, p) }
  const box = (p, name) => {
    const b = el('button', {
      type: 'button',
      class: `bk-page${p.side === 'left' ? ' left' : ''}`,
      style: `aspect-ratio:${w} / ${h}`,
      'aria-pressed': now?.id === p.id ? 'true' : null,
      'aria-label': name,
      title: name,
      onclick: () => show(p),
      oncontextmenu: (e) => { e.preventDefault(); show(p); pageMenu(v, b, p) },
      onkeydown: (e) => { if (v.writable && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); takeOut(v, p) } }
    }, el('span', {}, p.no ?? letter.get(p.id)), letter.has(p.from) ? el('i', {}, letter.get(p.from)) : null)
    if (!v.writable || p.no == null) return b
    b.draggable = true
    b.ondragstart = (e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-page', p.id); v.pageDragged = p.id }
    b.ondragend = () => { v.pageDragged = null }
    b.ondragover = (e) => { if (v.pageDragged && v.pageDragged !== p.id) { e.preventDefault(); const after = e.offsetX > b.offsetWidth / 2; b.classList.toggle('after', after); b.classList.toggle('before', !after) } }
    b.ondragleave = () => b.classList.remove('before', 'after')
    b.ondrop = (e) => {
      e.preventDefault()
      const rest = pages.filter((x) => x.id !== v.pageDragged)
      const at = rest.findIndex((x) => x.id === p.id) + (b.classList.contains('after') ? 1 : 0)
      settle(v.ydoc)
      movePage(v.ydoc, v.pageDragged, rest[at]?.id || null)
      settle(v.ydoc)
    }
    return b
  }
  const head = (title, add, what) => el('p', { class: 'margin-heading' }, title, v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon tb-plus', title: what, 'aria-label': what, onclick: add }, svg(icons.plus)) : null)
  return [
    head($t('Pages'), () => { const id = newPage(v, now?.no != null ? now.id : null); if (id) show(v.shapeOf(id)) }, $t('Add a page after this one')),
    el('div', { class: `bk-pages${facing ? ' facing' : ''}` }, ...pages.map((p) => box(p, $t('Page {no}', { no: p.no })))),
    head($t('Masters'), () => { const id = addMaster(v.ydoc); render(v); show(v.shapeOf(id)) }, $t('Add a master page')),
    el('div', { class: 'bk-pages' }, ...masters.map((m) => box(m, m.name || $t('Master'))))
  ]
}

export function newPage (v, after = null) {
  if (!v.writable) return null
  settle(v.ydoc)
  const id = addPage(v.ydoc, { after })
  settle(v.ydoc)
  render(v)
  return id
}
function takeOut (v, p) {
  const list = p.no != null ? pagesIn(v.shapes) : mastersIn(v.shapes)
  if (p.no != null && list.length < 2) { toast($t('A publication has at least one page.')); return }
  settle(v.ydoc)
  removeShapes(v.ydoc, [p.id])
  settle(v.ydoc)
  toast(p.no != null ? $t('Deleted page {no}', { no: p.no }) : $t('Deleted {name}', { name: p.name || $t('the master') }), { label: $t('Undo'), run: () => v.undo.undo() })
}
function again (v, p) {
  settle(v.ydoc)
  const [id] = copyShapes(v.ydoc, [p.id], 0)
  if (p.no != null) { const next = pagesIn(placed(v.ydoc)); movePage(v.ydoc, id, next[next.findIndex((x) => x.id === p.id) + 1]?.id || null) }
  settle(v.ydoc)
  render(v)
  go(v, [id])
  showBox(v, v.shapeOf(id))
}
function pageMenu (v, anchor, p) {
  if (!v.writable) return
  openMenu(anchor, [
    p.no != null ? { label: $t('Add page after'), onSelect: () => newPage(v, p.id) } : null,
    { label: $t('Duplicate'), onSelect: () => again(v, p) },
    ...(p.no != null ? [{ sep: true }, { heading: $t('Based on') }, { label: $t('No master'), checked: !p.from, onSelect: () => setMaster(v.ydoc, p.id, null) }, ...mastersIn(v.shapes).map((m) => ({ label: m.name || $t('Master'), checked: p.from === m.id, onSelect: () => setMaster(v.ydoc, p.id, m.id) }))] : []),
    { sep: true },
    { label: $t('Delete'), danger: true, onSelect: () => takeOut(v, p) }
  ].filter(Boolean), { label: p.name })
}

// ---- lines to go by --------------------------------------------------------------------------------

export function bookGuides (v) {
  if (!v.book || v.bare) return ''
  const { book } = v
  const k = 1 / v.cam.k
  const r = (b, cls) => `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" class="${cls}"/>`
  const out = []
  for (const p of [...pagesIn(v.shapes), ...mastersIn(v.shapes)]) {
    if (book.bleed) out.push(r({ x: p.x - book.bleed, y: p.y - book.bleed, w: p.w + book.bleed * 2, h: p.h + book.bleed * 2 }, 'guide-bleed'))
    for (const c of columnsOf(inMargins(book, p), book.cols, book.gutter)) out.push(r(c, 'guide'))
  }
  const picked = v.selected.size === 1 && v.shapeOf([...v.selected][0])
  for (const s of v.shapes) {
    if (s.type !== 'story') continue
    if (!s.laid?.lines.length || picked?.story === s.story) out.push(r(s, 'guide-story'))
    if (s.laid?.over > 0) out.push(`<text x="${s.x + s.w}" y="${s.y + s.h + 15 * k}" text-anchor="end" class="guide-over" font-size="${12 * k}">${$t('{n, plural, one {# word} other {# words}}', { n: s.laid.over }).replace(/^\d+/, (n) => Number(n).toLocaleString(locale()))} more than fit</text>`)
  }
  // The way a story goes, from frame to frame.
  if (picked?.type === 'story') framesOf(v.shapes, picked.story).forEach((s, i, list) => { const n = list[i + 1]; if (n) out.push(`<path d="M${s.x + s.w} ${s.y + s.h}L${n.x} ${n.y}" class="guide-way"/>`) })
  return out.join('')
}
// What a shape being dragged lines up with, besides other shapes.
export const bookLines = (v) => (v.book ? [...pagesIn(v.shapes), ...mastersIn(v.shapes)].flatMap((p) => columnsOf(inMargins(v.book, p), v.book.cols, v.book.gutter)) : [])

// ---- how it's set up (nothing's selected) ----------------------------------------------------------------

export function bookSections (c) {
  const { v } = c
  const { book } = v
  const set = (patch) => { settle(v.ydoc); setBook(v.ydoc, patch); settle(v.ydoc) }
  const { per, name, step } = PAPER
  const size = PAGE_SIZES.find(([, w, h]) => Math.abs(book.w - w * 96 / 25.4) < 1 && Math.abs(book.h - h * 96 / 25.4) < 1)
  const edge = (label, k) => row(label, num(book[k], (n) => set({ [k]: n }), { min: 0, step, per, label: `${label}, ${name}` }))
  return [
    section($t('Pages'),
      row($t('Size'), choice(size?.[0] || '', [...PAGE_SIZES.map(([n]) => [n, n]), ...(size ? [] : [['', $t('Custom')]])], (n) => { const s = PAGE_SIZES.find(([x]) => x === n); if (s) set({ w: s[1] * 96 / 25.4, h: s[2] * 96 / 25.4 }) }, $t('Page size'))),
      grid(row('W', num(book.w, (n) => set({ w: n }), { min: 10 / (per / 3.78), per, step, label: $t('Width, {name}', { name }) })), row('H', num(book.h, (n) => set({ h: n }), { min: 10 / (per / 3.78), per, step, label: $t('Height, {name}', { name }) }))),
      tick($t('Facing pages'), book.facing, (on) => set({ facing: on })),
      row($t('Starts at page'), num(book.first, (n) => set({ first: Math.round(n) }), { min: 0, label: $t('Number of the first page') }))),
    section($t('Margins, {name}', { name }),
      grid(edge($t('Top'), 'top'), edge($t('Bottom'), 'bottom')),
      grid(edge(book.facing ? $t('Inside') : $t('Left'), 'inside'), edge(book.facing ? $t('Outside') : $t('Right'), 'outside')),
      grid(row($t('Columns'), num(book.cols, (n) => set({ cols: Math.round(n) }), { min: 1, max: 12, label: $t('Columns') })), row($t('Gutter'), num(book.gutter, (n) => set({ gutter: n }), { min: 0, per, step, label: $t('Gutter between columns, {name}', { name }) }))),
      grid(row($t('Bleed'), num(book.bleed, (n) => set({ bleed: n }), { min: 0, per, step, label: $t('Bleed, {name}', { name }) })), row($t('Grid'), num(book.grid, (n) => set({ grid: n }), { min: 0, per: POINT, label: $t('Baseline grid, in points (0 for none)') }))),
      note($t('Bleed is how far color extends past the edge, to be trimmed off. The baseline grid aligns lines of text across columns.'))),
    styles(c)
  ]
}

function styles (c) {
  const { v } = c
  const all = readStyles(v.ydoc)
  const at = (v.style ||= 'body')
  const st = all[at]
  const set = (patch) => setStyle(v.ydoc, at, patch)
  return section($t('Styles'),
    row($t('Style'), choice(at, Object.entries(STYLE_NAMES), (x) => { v.style = x; v.inspector.dataset.sig = ''; render(v) }, $t('Style'))),
    row($t('Typeface'), facePicker(st.font, (x) => set({ font: x }), { class: 'insp-select' })),
    grid(row($t('Size'), num(st.size, (n) => set({ size: n }), { min: 3, step: 0.5, per: POINT, label: $t('Size, in points') })), row($t('Line spacing'), num(st.leading, (n) => set({ leading: n }), { min: 0.5, max: 4, step: 0.05, label: $t('Line spacing') }))),
    row($t('Weight'), choice(st.weight, WEIGHTS, (x) => set({ weight: Number(x) }), $t('Weight'))),
    row($t('Alignment'), choice(st.align, ALIGNS, (x) => set({ align: x }), $t('Alignment'))),
    grid(row($t('Space before'), num(st.before, (n) => set({ before: n }), { min: 0, per: POINT, label: $t('Space before, in points') })), row($t('Space after'), num(st.after, (n) => set({ after: n }), { min: 0, per: POINT, label: $t('Space after, in points') }))),
    at === 'body'
      ? grid(row($t('Indent'), num(st.indent, (n) => set({ indent: n }), { per: POINT, label: $t('First line’s indent, in points') })), row($t('Drop cap'), num(st.drop, (n) => set({ drop: Math.round(n) }), { min: 0, max: 9, label: $t('Height of a story’s first letter, in lines') })))
      : row($t('Left indent'), num(st.left, (n) => set({ left: n }), { min: 0, per: POINT, label: $t('Left indent, in points') })),
    row($t('Color'), color(c, st.color, (x) => set({ color: x }), $t('Color'))),
    el('div', { class: 'insp-ticks' }, tick($t('Italic'), st.italic, (on) => set({ italic: on })), tick($t('Capitals'), st.caps, (on) => set({ caps: on }))))
}
export const WEIGHTS = [[300, $t('weight|Light')], [400, $t('Regular')], [500, $t('weight|Medium')], [600, $t('Semibold')], [700, $t('Bold')], [900, $t('weight|Black')]]

// ---- a page, a story, or something words go around ----------------------------------------------------------

export function pageSection ({ v, one }) {
  if (!one || !inBook(one)) return null
  const p = v.shapeOf(one.id) || one
  const masters = mastersIn(v.shapes)
  return section(p.no != null ? $t('Page {no}', { no: p.no }) : $t('Master'),
    p.no != null ? row($t('Based on'), choice(p.from || '', [['', $t('No master')], ...masters.map((m) => [m.id, m.name || $t('Master')])], (x) => setMaster(v.ydoc, p.id, x || null), $t('Master page'))) : note($t('Objects on a master appear on every page that uses it, mirrored on left-hand pages. {page}, {pages} and {heading} in text are filled in automatically.', { page: '{page}', pages: '{pages}', heading: '{heading}' })),
    button($t('Duplicate'), () => again(v, p)),
    button($t('Delete'), () => takeOut(v, p)))
}

const changedSince = (from) => { const f = from && state.files.find((x) => x.docId === from.file && !x.trashedAt); return Boolean(f && (f.lastChangeAt || 0) > from.at + 1000) }

export function storySection ({ v, one, set }) {
  if (one?.type !== 'story') return null
  const now = v.shapeOf(one.id) || one
  const list = framesOf(v.shapes, one.story)
  const from = storyFrom(v.ydoc, one.story)
  const over = list.at(-1)?.laid?.over || 0
  const own = (patch) => { if (now.fills) set({ cols: now.cols, gutter: now.gutter, x: now.x, y: now.y, w: now.w, h: now.h, fills: false, ...patch }); else set(patch) }
  const bring = button($t('Import a document…'), () => bringDocument(v, one.story, bring))
  return section($t('Story'),
    button($t('Edit text'), () => editStory(v, one.story)),
    bring,
    from ? el('p', { class: 'insp-note' }, ...$parts('From {name}{newer, select, true {, which has changed since} other {}}.', { newer: Boolean(changedSince(from)), name: el('button', { type: 'button', class: 'link-button', onclick: () => openFile(from.file) }, from.name) }), ' ', changedSince(from) ? el('button', { type: 'button', class: 'link-button', onclick: () => bringFrom(v, one.story, from.file) }, $t('Update from the document')) : null) : null,
    over ? note($t('{plural} of overset text.', { plural: $t('{n, plural, one {# word} other {# words}}', { n: over }).replace(/^\d+/, over.toLocaleString(locale())) })) : null,
    over ? button($t('Add pages for them'), () => { const n = addUntilFits(v.ydoc, one.story, v.measure); toast(n ? $t('Added {n, plural, one {# page} other {# pages}}', { n }) : $t('The text can’t fit on any number of pages, because the frames are too small for a line.')) }) : null,
    button($t('Continue in another frame'), () => goOn(v, now)),
    list.length > 1 ? note($t('Frame {findIndex} of {listCount}.', { findIndex: list.findIndex((s) => s.id === one.id) + 1, listCount: list.length })) : null,
    row($t('Columns'), num(now.cols || 1, (n) => own({ cols: Math.round(n) }), { min: 1, max: 12, label: $t('Columns') })),
    (now.cols || 1) > 1 ? row($t('Gutter'), num(now.gutter || 0, (n) => own({ gutter: n }), { min: 0, per: PAPER.per, step: PAPER.step, label: $t('Gutter between columns') })) : null,
    (now.cols || 1) < 2 ? row($t('Vertical align'), choice(now.lined || 'top', [['top', $t('Top')], ['center', $t('Center')], ['bottom', $t('Bottom')]], (x) => set({ lined: x }), $t('Vertical alignment of text'))) : null,
    pageOf(v, now) ? tick($t('Full width within margins'), Boolean(now.fills), (on) => (on ? set({ fills: true }) : own({}))) : null)
}

export function aroundSection ({ v, one, set }) {
  if (!v.book || !one || one.type === 'story' || inBook(one) || !v.app.boxes.has(one.type)) return null
  const on = Number.isFinite(one.around)
  return section($t('Text wrap'),
    tick($t('Text wraps around it'), on, (yes) => { if (yes) set({ around: PAPER.per * (INCHES ? 0.125 : 3) }); else v.ydoc.transact(() => v.ydoc.getMap(SHAPES).get(one.id)?.delete('around')) }),
    on ? row($t('Offset'), num(one.around, (n) => set({ around: n }), { min: 0, per: PAPER.per, step: PAPER.step, label: $t('Offset, {name}', { name: PAPER.name }) })) : null)
}

// The next frame of a story: on this page beside or under it if there's
// room, else where you draw it.
function goOn (v, s) {
  const p = pageOf(v, s)
  const at = p ? { x: Math.min(p.x + p.w - s.w, s.x + 24), y: Math.min(p.y + p.h - 60, s.y + 24) } : freeSpot(v, s.w, s.h)
  const id = continueIn(v.ydoc, s.story, { ...at, w: s.w, h: Math.min(s.h, 200), cols: s.cols || 1, gutter: s.gutter || 16 })
  finishCreate(v, id)
  toast($t('Drag to draw the frame where the story continues.'))
}

// ---- writing a story ----------------------------------------------------------------------------------------

const LEAD = { body: '', title: '# ', heading: '## ', subheading: '### ', quote: '> ', list: '- ' }

export function editStory (v, story) {
  const words = storyText(v.ydoc, story)
  if (!words || !v.writable) return
  closeStory(v)
  const box = el('textarea', { class: 'story-box', spellcheck: 'true', 'aria-label': $t('Story text'), placeholder: $t('Write here. The text flows through every frame in the story.') })
  const untie = bindText(box, words)
  const change = (fn) => { const [a, b] = [box.selectionStart, box.selectionEnd]; const at = fn(a, b); box.dispatchEvent(new Event('input')); box.setSelectionRange(...at); box.focus() }
  // The paragraphs the cursor's in, in another style.
  const as = (style) => change((a, b) => {
    const from = box.value.lastIndexOf('\n', a - 1) + 1
    const end = box.value.indexOf('\n', b)
    const to = end < 0 ? box.value.length : end
    const lines = box.value.slice(from, to).split('\n').map((l) => (l.trim() || from === to ? LEAD[style] + l.replace(/^\s*(#{1,6}\s+|>\s?|[-*+]\s+|\d{1,4}[.)]\s+)/, '') : l)).join('\n')
    box.setRangeText(lines, from, to)
    return [from + lines.length, from + lines.length]
  })
  const wrap = (mark) => change((a, b) => { const t = box.value.slice(a, b); box.setRangeText(mark + t + mark, a, b); return [a + mark.length, b + mark.length] })
  box.addEventListener('keydown', (e) => {
    e.stopPropagation()
    if (e.key === 'Escape') { e.preventDefault(); closeStory(v); v.svg.focus({ preventScroll: true }) }
    if (e.metaKey || e.ctrlKey) { const mark = { b: '**', i: '*' }[e.key.toLowerCase()]; if (mark) { e.preventDefault(); wrap(mark) } }
  })
  const insert = (t) => change((a, b) => { box.setRangeText(`${a && box.value[a - 1] !== '\n' ? '\n' : ''}${t}\n`, a, b, 'end'); return [box.selectionEnd, box.selectionEnd] })
  const style = el('select', { class: 'insp-select', 'aria-label': $t('Style'), onchange: () => { as(style.value) } }, ...Object.entries(STYLE_NAMES).map(([k, name]) => el('option', { value: k }, name)))
  const where = () => { const line = box.value.slice(box.value.lastIndexOf('\n', box.selectionStart - 1) + 1); style.value = Object.keys(LEAD).findLast((k) => LEAD[k] && line.startsWith(LEAD[k])) || 'body' }
  for (const e of ['keyup', 'click', 'focus']) box.addEventListener(e, where)
  const more = el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => openMenu(more, [
    { label: $t('Column break'), hint: '{next column}', onSelect: () => insert('{next column}') },
    { label: $t('Page break'), hint: '{next page}', onSelect: () => insert('{next page}') },
    { label: $t('Table of contents'), hint: $t('Lists every title and heading with its page number'), onSelect: () => insert('{contents}') }
  ], { label: $t('Insert') }) }, $t('Insert'))
  const panel = el('aside', { class: 'design-story', 'aria-label': $t('Story') },
    el('div', { class: 'story-head' }, style, el('button', { type: 'button', class: 'tool', title: $t('Bold'), 'aria-label': $t('Bold'), onclick: () => wrap('**') }, el('b', {}, 'B')), el('button', { type: 'button', class: 'tool', title: $t('Italic'), 'aria-label': $t('Italic'), onclick: () => wrap('*') }, el('i', {}, 'I')), more, el('span', { class: 'spacer' }), el('button', { type: 'button', class: 'btn btn-small', onclick: () => closeStory(v) }, $t('Done'))),
    box)
  v.storyBox = { panel, untie, story }
  v.root.append(panel)
  v.root.classList.add('writing')
  box.focus()
  box.setSelectionRange(0, 0)
  where()
}
export function closeStory (v) {
  if (!v.storyBox) return
  v.storyBox.untie()
  v.storyBox.panel.remove()
  v.storyBox = null
  v.root.classList.remove('writing')
  render(v)
}

// ---- words from a document ---------------------------------------------------------------------------------------

async function wordsOf (docId) {
  const ydoc = new Y.Doc()
  try { Y.applyUpdate(ydoc, await cp.docState(docId)); return toMarkdown(ydoc.getXmlFragment(CONTENT_FIELD)) } finally { ydoc.destroy() }
}
async function bringFrom (v, story, docId) {
  const f = state.files.find((x) => x.docId === docId)
  if (!f) return
  try {
    const words = await wordsOf(docId)
    if (!words.trim()) throw new Error($t('“{title}” is empty.', { title: f.title || $t('Untitled') }))
    setWords(v.ydoc, story, words, { file: docId, name: f.title || $t('Untitled'), at: Date.now() })
    v.undo.stopCapturing()
    toast($t('Imported “{title}”', { title: f.title || $t('Untitled') }))
  } catch (err) { toast(cleanError(err)) }
}
function bringDocument (v, story, anchor) {
  pickList(anchor, {
    items: state.files.filter((f) => ['markdown', 'paged'].includes(f.kind) && !f.trashedAt && f.mayTake !== false && !f.waitingForPeer).sort((a, b) => (b.lastChangeAt || 0) - (a.lastChangeAt || 0)).map((f) => ({ id: f.docId, name: f.title || $t('Untitled'), icon: svg(kindIcon(f.kind)) })),
    placeholder: $t('Find a document…'),
    onPick: (id) => bringFrom(v, story, id)
  })
}

// ---- the toolbar -----------------------------------------------------------------------------------------------------

export function pagesMenu (v, anchor) {
  openMenu(anchor, [
    { label: $t('Add a page'), hint: $t('After this page'), disabled: !v.writable, onSelect: () => { const p = here(v); const id = newPage(v, p?.no != null ? p.id : null); go(v, [id]); showBox(v, v.shapeOf(id)) } },
    { label: $t('Add a master page'), disabled: !v.writable, onSelect: () => { const id = addMaster(v.ydoc); render(v); go(v, [id]); showBox(v, v.shapeOf(id)) } },
    { label: v.bare ? $t('Show margins and columns') : $t('Hide margins and columns'), onSelect: () => { v.bare = !v.bare; render(v) } },
    { label: $t('Draw a text frame'), hint: $t('Press W, then drag'), disabled: !v.writable, onSelect: () => setTool(v, 'story') }
  ], { label: $t('Pages') })
}
// A frame just drawn: a story of its own, ready to write.
export const storyStyle = (v) => ({ color: 'none', story: newStory(v.ydoc), at: 1, cols: 1, gutter: v.book?.gutter || 16 })
