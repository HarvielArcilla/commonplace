// Publications in commonDesign: their pages in the margin, how they're set
// up, the styles their words are in, and the stories running through them.
// What a publication is, is @commonplace/design's book.js and story.js.

import * as Y from 'yjs'
import { CONTENT_FIELD } from '@commonplace/docs'
import { toMarkdown } from '@commonplace/docs/markdown-out'
import { SHAPES } from '@commonplace/whiteboard/model'
import { addMaster, addPage, columnsOf, inBook, inMargins, mastersIn, movePage, pagesIn, setBook, setMaster, PAGE_SIZES } from '@commonplace/design/book'
import { ALIGNS, STYLE_NAMES, continueIn, framesOf, newStory, readStyles, setStyle, setWords, storyFrom, storyText } from '@commonplace/design/story'
import { addUntilFits, copyShapes, placed, removeShapes, settle } from '@commonplace/design/model'
import { el, svg, openMenu, plural, toast, cleanError } from './ui.js'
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
    head('Pages', () => { const id = newPage(v, now?.no != null ? now.id : null); if (id) show(v.shapeOf(id)) }, 'Add a page after this one'),
    el('div', { class: `bk-pages${facing ? ' facing' : ''}` }, ...pages.map((p) => box(p, `Page ${p.no}`))),
    head('Masters', () => { const id = addMaster(v.ydoc); render(v); show(v.shapeOf(id)) }, 'Add a master page'),
    el('div', { class: 'bk-pages' }, ...masters.map((m) => box(m, m.name || 'Master')))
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
  if (p.no != null && list.length < 2) { toast('A publication has at least one page.'); return }
  settle(v.ydoc)
  removeShapes(v.ydoc, [p.id])
  settle(v.ydoc)
  toast(p.no != null ? `Deleted page ${p.no}` : `Deleted ${p.name || 'the master'}`, { label: 'Undo', run: () => v.undo.undo() })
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
    p.no != null ? { label: 'Add a page after it', onSelect: () => newPage(v, p.id) } : null,
    { label: 'Duplicate', onSelect: () => again(v, p) },
    ...(p.no != null ? [{ sep: true }, { heading: 'Made from' }, { label: 'No master', checked: !p.from, onSelect: () => setMaster(v.ydoc, p.id, null) }, ...mastersIn(v.shapes).map((m) => ({ label: m.name || 'Master', checked: p.from === m.id, onSelect: () => setMaster(v.ydoc, p.id, m.id) }))] : []),
    { sep: true },
    { label: 'Delete', danger: true, onSelect: () => takeOut(v, p) }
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
    if (s.laid?.over > 0) out.push(`<text x="${s.x + s.w}" y="${s.y + s.h + 15 * k}" text-anchor="end" class="guide-over" font-size="${12 * k}">${plural(s.laid.over, 'word').replace(/^\d+/, (n) => Number(n).toLocaleString())} more than fit</text>`)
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
    section('Pages',
      row('Size', choice(size?.[0] || '', [...PAGE_SIZES.map(([n]) => [n, n]), ...(size ? [] : [['', 'Its own']])], (n) => { const s = PAGE_SIZES.find(([x]) => x === n); if (s) set({ w: s[1] * 96 / 25.4, h: s[2] * 96 / 25.4 }) }, 'Page size')),
      grid(row('W', num(book.w, (n) => set({ w: n }), { min: 10 / (per / 3.78), per, step, label: `Width, ${name}` })), row('H', num(book.h, (n) => set({ h: n }), { min: 10 / (per / 3.78), per, step, label: `Height, ${name}` }))),
      tick('Pages face each other', book.facing, (on) => set({ facing: on })),
      row('Starts at page', num(book.first, (n) => set({ first: Math.round(n) }), { min: 0, label: 'Number of the first page' }))),
    section(`Margins, ${name}`,
      grid(edge('Top', 'top'), edge('Foot', 'bottom')),
      grid(edge(book.facing ? 'Fold' : 'Left', 'inside'), edge(book.facing ? 'Out' : 'Right', 'outside')),
      grid(row('Cols', num(book.cols, (n) => set({ cols: Math.round(n) }), { min: 1, max: 12, label: 'Columns' })), row('Gap', num(book.gutter, (n) => set({ gutter: n }), { min: 0, per, step, label: `Between columns, ${name}` }))),
      grid(row('Bleed', num(book.bleed, (n) => set({ bleed: n }), { min: 0, per, step, label: `Bleed, ${name}` })), row('Grid', num(book.grid, (n) => set({ grid: n }), { min: 0, per: POINT, label: 'Baseline grid, in points (0 for none)' }))),
      note('Bleed is how far color runs past the edge, to be trimmed off. Grid lines up the lines of every column.')),
    styles(c)
  ]
}

function styles (c) {
  const { v } = c
  const all = readStyles(v.ydoc)
  const at = (v.style ||= 'body')
  const st = all[at]
  const set = (patch) => setStyle(v.ydoc, at, patch)
  return section('Styles',
    row('Style', choice(at, Object.entries(STYLE_NAMES), (x) => { v.style = x; v.inspector.dataset.sig = ''; render(v) }, 'Style')),
    row('Typeface', facePicker(st.font, (x) => set({ font: x }), { class: 'insp-select' })),
    grid(row('Size', num(st.size, (n) => set({ size: n }), { min: 3, step: 0.5, per: POINT, label: 'Size, in points' })), row('Lines', num(st.leading, (n) => set({ leading: n }), { min: 0.5, max: 4, step: 0.05, label: 'Line spacing' }))),
    row('Weight', choice(st.weight, WEIGHTS, (x) => set({ weight: Number(x) }), 'Weight')),
    row('Lined up', choice(st.align, ALIGNS, (x) => set({ align: x }), 'Lined up')),
    grid(row('Above', num(st.before, (n) => set({ before: n }), { min: 0, per: POINT, label: 'Space above, in points' })), row('Below', num(st.after, (n) => set({ after: n }), { min: 0, per: POINT, label: 'Space below, in points' }))),
    at === 'body'
      ? grid(row('Indent', num(st.indent, (n) => set({ indent: n }), { per: POINT, label: 'First line’s indent, in points' })), row('Initial', num(st.drop, (n) => set({ drop: Math.round(n) }), { min: 0, max: 9, label: 'How many lines deep the first letter of a story is' })))
      : row('Set in', num(st.left, (n) => set({ left: n }), { min: 0, per: POINT, label: 'Set in from the left, in points' })),
    row('Color', color(c, st.color, (x) => set({ color: x }), 'Color')),
    el('div', { class: 'insp-ticks' }, tick('Italic', st.italic, (on) => set({ italic: on })), tick('Capitals', st.caps, (on) => set({ caps: on }))))
}
export const WEIGHTS = [[300, 'Light'], [400, 'Regular'], [500, 'Medium'], [600, 'Semibold'], [700, 'Bold'], [900, 'Black']]

// ---- a page, a story, or something words go around ----------------------------------------------------------

export function pageSection ({ v, one }) {
  if (!one || !inBook(one)) return null
  const p = v.shapeOf(one.id) || one
  const masters = mastersIn(v.shapes)
  return section(p.no != null ? `Page ${p.no}` : 'Master',
    p.no != null ? row('Made from', choice(p.from || '', [['', 'No master'], ...masters.map((m) => [m.id, m.name || 'Master'])], (x) => setMaster(v.ydoc, p.id, x || null), 'Its master')) : note('What’s on a master shows on every page made from it. On left-hand pages it’s on the other side. {page}, {pages} and {heading} in its words fill themselves in.'),
    button('Duplicate', () => again(v, p)),
    button('Delete', () => takeOut(v, p)))
}

const changedSince = (from) => { const f = from && state.files.find((x) => x.docId === from.file && !x.trashedAt); return Boolean(f && (f.lastChangeAt || 0) > from.at + 1000) }

export function storySection ({ v, one, set }) {
  if (one?.type !== 'story') return null
  const now = v.shapeOf(one.id) || one
  const list = framesOf(v.shapes, one.story)
  const from = storyFrom(v.ydoc, one.story)
  const over = list.at(-1)?.laid?.over || 0
  const own = (patch) => { if (now.fills) set({ cols: now.cols, gutter: now.gutter, x: now.x, y: now.y, w: now.w, h: now.h, fills: false, ...patch }); else set(patch) }
  const bring = button('Bring in a document…', () => bringDocument(v, one.story, bring))
  return section('Story',
    button('Edit the words', () => editStory(v, one.story)),
    bring,
    from ? el('p', { class: 'insp-note' }, 'From ', el('button', { type: 'button', class: 'link-button', onclick: () => openFile(from.file) }, from.name), changedSince(from) ? ', which has changed since. ' : '.', changedSince(from) ? el('button', { type: 'button', class: 'link-button', onclick: () => bringFrom(v, one.story, from.file) }, 'Bring in what it says now') : null) : null,
    over ? note(`${plural(over, 'word').replace(/^\d+/, over.toLocaleString())} more than fit.`) : null,
    over ? button('Add pages for them', () => { const n = addUntilFits(v.ydoc, one.story, v.measure); toast(n ? `Added ${plural(n, 'page')}` : 'They don’t fit however many pages there are: the frames are too small for a line.') }) : null,
    button('Go on in another frame', () => goOn(v, now)),
    list.length > 1 ? note(`Frame ${list.findIndex((s) => s.id === one.id) + 1} of ${list.length}.`) : null,
    row('Columns', num(now.cols || 1, (n) => own({ cols: Math.round(n) }), { min: 1, max: 12, label: 'Columns' })),
    (now.cols || 1) > 1 ? row('Between', num(now.gutter || 0, (n) => own({ gutter: n }), { min: 0, per: PAPER.per, step: PAPER.step, label: 'Between columns' })) : null,
    (now.cols || 1) < 2 ? row('Sits', choice(now.lined || 'top', [['top', 'At the top'], ['center', 'In the middle'], ['bottom', 'At the foot']], (x) => set({ lined: x }), 'Where the words sit')) : null,
    pageOf(v, now) ? tick('As large as the margins leave', Boolean(now.fills), (on) => (on ? set({ fills: true }) : own({}))) : null)
}

export function aroundSection ({ v, one, set }) {
  if (!v.book || !one || one.type === 'story' || inBook(one) || !v.app.boxes.has(one.type)) return null
  const on = Number.isFinite(one.around)
  return section('Words around it',
    tick('Stories go around it', on, (yes) => { if (yes) set({ around: PAPER.per * (INCHES ? 0.125 : 3) }); else v.ydoc.transact(() => v.ydoc.getMap(SHAPES).get(one.id)?.delete('around')) }),
    on ? row('Keeping away', num(one.around, (n) => set({ around: n }), { min: 0, per: PAPER.per, step: PAPER.step, label: `How far, ${PAPER.name}` })) : null)
}

// The next frame of a story: on this page beside or under it if there's
// room, else where you draw it.
function goOn (v, s) {
  const p = pageOf(v, s)
  const at = p ? { x: Math.min(p.x + p.w - s.w, s.x + 24), y: Math.min(p.y + p.h - 60, s.y + 24) } : freeSpot(v, s.w, s.h)
  const id = continueIn(v.ydoc, s.story, { ...at, w: s.w, h: Math.min(s.h, 200), cols: s.cols || 1, gutter: s.gutter || 16 })
  finishCreate(v, id)
  toast('Drag it to where the story goes on.')
}

// ---- writing a story ----------------------------------------------------------------------------------------

const LEAD = { body: '', title: '# ', heading: '## ', subheading: '### ', quote: '> ', list: '- ' }

export function editStory (v, story) {
  const words = storyText(v.ydoc, story)
  if (!words || !v.writable) return
  closeStory(v)
  const box = el('textarea', { class: 'story-box', spellcheck: 'true', 'aria-label': 'The story’s words', placeholder: 'Write here, and it runs through every frame the story has.' })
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
  const style = el('select', { class: 'insp-select', 'aria-label': 'Style', onchange: () => { as(style.value) } }, ...Object.entries(STYLE_NAMES).map(([k, name]) => el('option', { value: k }, name)))
  const where = () => { const line = box.value.slice(box.value.lastIndexOf('\n', box.selectionStart - 1) + 1); style.value = Object.keys(LEAD).findLast((k) => LEAD[k] && line.startsWith(LEAD[k])) || 'body' }
  for (const e of ['keyup', 'click', 'focus']) box.addEventListener(e, where)
  const more = el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => openMenu(more, [
    { label: 'Go to the next column', hint: '{next column}', onSelect: () => insert('{next column}') },
    { label: 'Go to the next page', hint: '{next page}', onSelect: () => insert('{next page}') },
    { label: 'Contents', hint: 'Every title and heading, with its page', onSelect: () => insert('{contents}') }
  ], { label: 'Insert' }) }, 'Insert')
  const panel = el('aside', { class: 'design-story', 'aria-label': 'Story' },
    el('div', { class: 'story-head' }, style, el('button', { type: 'button', class: 'tool', title: 'Bold', 'aria-label': 'Bold', onclick: () => wrap('**') }, el('b', {}, 'B')), el('button', { type: 'button', class: 'tool', title: 'Italic', 'aria-label': 'Italic', onclick: () => wrap('*') }, el('i', {}, 'I')), more, el('span', { class: 'spacer' }), el('button', { type: 'button', class: 'btn btn-small', onclick: () => closeStory(v) }, 'Done')),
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
    if (!words.trim()) throw new Error(`There’s nothing in “${f.title || 'Untitled'}” yet.`)
    setWords(v.ydoc, story, words, { file: docId, name: f.title || 'Untitled', at: Date.now() })
    v.undo.stopCapturing()
    toast(`Brought in “${f.title || 'Untitled'}”`)
  } catch (err) { toast(cleanError(err)) }
}
function bringDocument (v, story, anchor) {
  pickList(anchor, {
    items: state.files.filter((f) => ['markdown', 'paged'].includes(f.kind) && !f.trashedAt && f.mayTake !== false && !f.waitingForPeer).sort((a, b) => (b.lastChangeAt || 0) - (a.lastChangeAt || 0)).map((f) => ({ id: f.docId, name: f.title || 'Untitled', icon: svg(kindIcon(f.kind)) })),
    placeholder: 'Find a document…',
    onPick: (id) => bringFrom(v, story, id)
  })
}

// ---- the toolbar -----------------------------------------------------------------------------------------------------

export function pagesMenu (v, anchor) {
  openMenu(anchor, [
    { label: 'Add a page', hint: 'After this one', disabled: !v.writable, onSelect: () => { const p = here(v); const id = newPage(v, p?.no != null ? p.id : null); go(v, [id]); showBox(v, v.shapeOf(id)) } },
    { label: 'Add a master page', disabled: !v.writable, onSelect: () => { const id = addMaster(v.ydoc); render(v); go(v, [id]); showBox(v, v.shapeOf(id)) } },
    { label: v.bare ? 'Show margins and columns' : 'Hide margins and columns', onSelect: () => { v.bare = !v.bare; render(v) } },
    { label: 'Draw a story’s frame', hint: 'W, then drag', disabled: !v.writable, onSelect: () => setTool(v, 'story') }
  ], { label: 'Pages' })
}
// A frame just drawn: a story of its own, ready to write.
export const storyStyle = (v) => ({ color: 'none', story: newStory(v.ydoc), at: 1, cols: 1, gutter: v.book?.gutter || 16 })
