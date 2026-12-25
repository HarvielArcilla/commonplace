// commonDocs: the editor for markdown and paged documents, their toolbar,
// links, math, tables, images and page setup. The document window
// (doc-view.js) hosts it through the view interface returned by mountDocs.

import { $t, locale } from '@commonplace/words'
import { markChanges } from '@commonplace/docs/change-marks'
import { createOutline } from './doc-outline.js'
import { attachWiki, renderPageList, pageListDialog } from './wiki-view.js'
import { readSafely } from '@commonplace/docs/markdown-safe'
import { frontMatter, readProps } from '@commonplace/docs/wiki'
import * as Y from 'yjs'
import * as awarenessProtocol from 'y-protocols/awareness'
import katex from 'katex'
import { createDocsEditor, activeFormats, setBlock, pageGeometry, readPage, readLook, normalizePage, PAGE_SIZES, isSuggesting, withoutSuggestions, suggestionList, commentAnchors, wordCount, footnotesOf, fillPageLine, lineOn, MOST_COLUMNS, pagePlaces, placed } from '@commonplace/docs/editor'
import { fontStack } from '@commonplace/docs/marks'
import { $, el, svg, toast, openMenu, dialog, selectField, cleanError } from './ui.js'
import { icons } from './icons.js'
import { compareWith, mailMerge } from './docs-more.js'
import { embedsIn, refreshEmbeds, replaceEmbed, detachEmbed, tableOf } from '@commonplace/docs/embeds'
import { embedBar, embedsMenu, pickEmbed, watchEmbeds } from './embed.js'
import { chartPicture, imageOf } from './embed-sources.js'
import { onlyPicture, picturesIn, readPicture } from './clip.js'
import { state, cp } from './state.js'
import { toolButton, sep, swatchMenu, showValue, setToolbar, TEXT_COLORS } from './toolbar.js'
import { attachReview, recordMySuggestions, newComment, reviewFor, reviewsText } from './comments-view.js'
import { attachChipMenu, openChip, sendToTasks } from './doc-chips.js'
import { META } from '@commonplace/core/container'

// Fonts that ship with both macOS and Windows (plus Office's), so a document
// looks the same on everyone's computer.
const FONTS = [
  { label: 'Georgia', value: 'Georgia, serif' },
  { label: 'Times New Roman', value: '"Times New Roman", Times, serif' },
  { label: $t('Palatino'), value: '"Palatino Linotype", Palatino, serif' },
  { label: $t('Garamond'), value: 'Garamond, "EB Garamond", serif' },
  { label: $t('Arial'), value: 'Arial, Helvetica, sans-serif' },
  { label: $t('Calibri'), value: 'Calibri, Carlito, sans-serif' },
  { label: $t('Verdana'), value: 'Verdana, sans-serif' },
  { label: 'Courier New', value: '"Courier New", Courier, monospace' }
]
const SIZES = [8, 9, 10, 10.5, 11, 12, 13, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72]
const ZOOMS = [50, 75, 90, 100, 110, 125, 150, 200]
const ZOOM_KEY = 'commonplace.doc.zoom'
const loadZoom = () => { try { return localStorage.getItem(ZOOM_KEY) || 'fit' } catch { return 'fit' } }
const saveZoom = (v) => { try { localStorage.setItem(ZOOM_KEY, v) } catch {} }
const HIGHLIGHTS = [
  [$t('Yellow'), '#fff3a3'], [$t('Green'), '#d4efd9'], [$t('Blue'), '#d6e4fb'], [$t('Pink'), '#f8d7e3'], [$t('Gray'), '#e6e7ea']
]

// ---- the view -------------------------------------------------------------------

const tool = (id, label, icon, run, opts) => toolButton(id, label, icon, (b) => { const e = state.open?.editor; if (e) run(e, b) }, opts)

// Builds the editor for an open document `o` (see doc-view.js) and returns
// its view: what the document window needs from any kind of file.
export function mountDocs (o, { initialContent } = {}) {
  const { kind, ydoc, awareness } = o
  const desk = $('#desk')
  const host = el('div', { class: 'editor', id: 'editor' })
  if (kind === 'paged') {
    o.paper = el('div', { class: 'paper' }, el('div', { class: 'sheets', 'aria-hidden': 'true' }), host)
    desk.replaceChildren(o.paper)
  } else {
    desk.replaceChildren(host)
  }
  o.embeds = embedsOf(o)
  o.editor = createDocsEditor({
    kind,
    element: host,
    ydoc,
    awareness,
    user: state.me,
    onUpdate: () => { if (state.open === o) { syncToolbar(); o.refreshMargin() } },
    onEditMath: (m) => { if (state.open === o) mathDialog(m) },
    onEditFootnote: (n) => { if (state.open === o && o.editor?.isEditable) footnoteDialog(n) },
    onOpenLink: (href) => cp.openLink(href),
    onOpenChip: (attrs, target) => { if (state.open === o) openChip(o, attrs, target) },
    renderPageList: renderPageList(o),
    renderEmbed: (from) => embedBar(o, from),
    onPicture: (data, pos) => takePictures(o, data, pos),
    getPageSetup: () => readPage(ydoc),
    getLook: () => readLook(ydoc),
    getZoom: () => o.zoom || 1,
    getMaxImageWidth: () => (kind === 'paged' ? pageGeometry(readPage(ydoc)).contentWidth : 680),
    onLayout: ({ pages, geometry }) => { if (state.open !== o) return; o.pages = pages; drawSheets(o.paper, pages, geometry); o.refreshMargin() },
    onNewSuggestion: (ids) => { if (state.open === o) recordMySuggestions(o, ids) }
  })
  watchEmbeds(o)
  attachReview(o)
  attachChipMenu(o)
  attachWiki(o)
  const outline = createOutline(o)
  const onFindKey = (e) => {
    if (state.open !== o || !(e.metaKey || e.ctrlKey) || e.altKey) return
    const k = e.key.toLowerCase()
    // (With nothing selected, it goes to another file instead: tab.js.)
    if (k === 'k' && !e.shiftKey && o.editor.isEditable && (!o.editor.state.selection.empty || o.editor.isActive('link'))) { e.preventDefault(); linkDialog(); return }
    if (k === 'f' && !e.shiftKey) { e.preventDefault(); openFind(o) } else if (k === 'h' || (k === 'f' && e.shiftKey)) { e.preventDefault(); openFind(o, { replace: true }) } else if (k === 'g') { e.preventDefault(); e.shiftKey ? o.editor.commands.findPrevious() : o.editor.commands.findNext(); syncFind(o) }
  }
  document.addEventListener('keydown', onFindKey, true)
  o.cleanup.push(() => { document.removeEventListener('keydown', onFindKey, true); o.find?.remove() })

  if (kind === 'paged') {
    applyPageGeometry()
    const pageMap = ydoc.getMap('page')
    const onPage = () => { applyPageGeometry(); o.editor.storage.pagination?.refresh() }
    pageMap.observe(onPage)
    // Shrink pages to fit narrow windows instead of scrolling sideways.
    const fit = new ResizeObserver(() => requestAnimationFrame(() => { if (state.open === o && fitPaper()) o.editor.storage.pagination?.refresh() }))
    fit.observe(desk)
    o.cleanup.push(() => pageMap.unobserve(onPage), () => fit.disconnect())
  }
  renderToolbar()
  if (initialContent?.value) {
    // Imported file: load it into the (empty) shared document once.
    setTimeout(() => {
      const { value, type } = initialContent
      o.editor.commands.setContent(type === 'markdown' ? readSafely(value, (md) => o.editor.storage.markdown.manager.parse(md)) : value)
    }, 0)
  }

  return {
    comments: true,
    more: () => [
      embedsMenu(o),
      reviewsText(o) && o.editor.isEditable ? { label: $t('Compare with…'), hint: $t('Shows differences from another version as suggestions'), onSelect: () => compareWith(o) } : null,
      { label: $t('Mail merge…'), hint: $t('A letter for each row of a spreadsheet'), onSelect: () => mailMerge(o) }
    ],
    sight: { surface: () => o.paper || o.editor.view.dom },
    margin: outline, // (its outline is the navigator)
    find: (text) => openFind(o, { text }),
    markChanges: (changes) => markChanges(o.editor, new Map(changes.filter((c) => c.index != null).map((c) => [c.index, c.what]))),
    goToChange: (c) => o.editor.view.dom.querySelectorAll('.cp-since')[o.since.changes.filter((x) => x.index != null).sort((a, b) => a.index - b.index).indexOf(c)]?.scrollIntoView({ block: 'center', behavior: 'smooth' }),
    focus: () => o.editor.commands.focus('start'),
    setEditable (writable) { if (o.editor.isEditable === writable) return; o.editor.setEditable(writable); o.embeds.refresh() },
    notes () {
      if (isSuggesting(o.editor)) return [{ text: $t('Suggesting: your edits appear as suggestions that others can accept.'), cls: 'live' }]
      const words = wordCount(o.editor.state).words
      const minutes = Math.round(words / 230)
      const count = { text: $t('{words} {words2, plural, one {word} other {words}}, {isMinutes, select, true {under a minute} other {{minutes, plural, one {1 minute} other {{minutes} minutes}}}} read', { words: words.toLocaleString(locale()), words2: words, minutes, isMinutes: minutes < 1 }), action: { label: $t('Details'), run: () => wordCountDialog(o) } }
      return kind === 'paged' ? [{ text: $t('{n, plural, one {# page} other {# pages}}', { n: o.pages }) }, count] : [count]
    },
    // Marks the paragraphs that have an open conflict.
    showConflicts (conflicts) {
      const keys = conflicts.filter((c) => c.kind === 'block').map((c) => c.unit)
      const sig = keys.join(',')
      if (o.conflictSig !== sig) { o.conflictSig = sig; o.editor.commands.setConflicts(keys) }
    },
    preview: (update) => previewDocs(o, update),
    // Exports leave out suggestions nobody has accepted yet, but for Word,
    // which has them (and comments) too.
    async exportPayload (format) {
      if (format === 'docx') {
        const { tr, schema } = o.editor.state
        const review = reviewFor(o)
        for (const [id, a] of commentAnchors(o.editor)) tr.addMark(a.from, a.to, schema.marks.comment.create({ id }))
        return { payload: { json: tr.doc.toJSON(), review }, note: suggestionList(o.editor).length ? $t('with suggestions as tracked changes') : null }
      }
      const json = withoutSuggestions(o.editor)
      const note = suggestionList(o.editor).length ? $t('without pending suggestions') : null
      if (format === 'md') return { payload: { markdown: frontMatter(readProps(o.ydoc)) + withContents(withNotes(o.editor.storage.markdown.manager.serialize(json), json), json) }, note }
      if (format === 'odt') return { payload: { json }, note }
      return { payload: {}, note, print: () => { document.body.classList.add('printing'); return () => document.body.classList.remove('printing') } }
    },
    exportFormats: { md: $t('Markdown (.md)'), docx: $t('Word document (.docx)'), odt: $t('OpenDocument text (.odt)'), pdf: 'PDF' },
    exportHints: {
      md: kind === 'paged' ? 'Keeps text and structure; drops page layout and fonts' : null,
      docx: kind === 'paged' ? $t('Keeps pages, margins, fonts and alignment') : $t('Opens in Word, Pages and Google Docs'),
      odt: $t('Opens in LibreOffice and other OpenDocument apps'),
      pdf: $t('Exactly as the pages appear here')
    },
    destroy () { o.editor.destroy(); o.editor = null }
  }
}

// An earlier version, read-only, in place of the live document.
function previewDocs (o, update) {
  const ydoc = new Y.Doc()
  Y.applyUpdate(ydoc, update)
  const awareness = new awarenessProtocol.Awareness(ydoc)
  const desk = $('#desk')
  const live = desk.firstElementChild
  const host = el('div', { class: 'editor' })
  let paper = null
  if (o.kind === 'paged') {
    paper = el('div', { class: 'paper', style: `zoom:${o.zoom || 1}` }, el('div', { class: 'sheets', 'aria-hidden': 'true' }), host)
    setPaperGeometry(paper, readPage(ydoc), readLook(ydoc))
  }
  live.hidden = true
  desk.append(paper || host)
  const editor = createDocsEditor({
    kind: o.kind,
    element: host,
    ydoc,
    awareness,
    user: state.me,
    editable: false,
    onOpenLink: (href) => cp.openLink(href),
    getPageSetup: () => readPage(ydoc),
    getLook: () => readLook(ydoc),
    getZoom: () => o.zoom || 1,
    getMaxImageWidth: () => (o.kind === 'paged' ? pageGeometry(readPage(ydoc)).contentWidth : 680),
    onLayout: ({ pages, geometry }) => { if (paper) drawSheets(paper, pages, geometry) }
  })
  return {
    title: ydoc.getMap(META).get('title') || '',
    close () {
      editor.destroy()
      awareness.destroy()
      ydoc.destroy()
      ;(paper || host).remove()
      live.hidden = false
      o.editor?.storage.pagination?.refresh()
    }
  }
}

// ---- paged layout -------------------------------------------------------------------

function applyPageGeometry () {
  const o = state.open
  if (!o?.paper) return
  setPaperGeometry(o.paper, readPage(o.ydoc), readLook(o.ydoc))
  fitPaper()
}

function setPaperGeometry (paper, setup, look) {
  const g = pageGeometry(setup)
  const s = paper.style
  s.setProperty('--page-w', `${g.width}px`)
  s.setProperty('--page-h', `${g.height}px`)
  s.setProperty('--m-top', `${g.margins.top}px`)
  s.setProperty('--m-right', `${g.margins.right}px`)
  s.setProperty('--m-bottom', `${g.margins.bottom}px`)
  s.setProperty('--m-left', `${g.margins.left}px`)
  s.setProperty('--page-gap', `${g.gap}px`)
  s.setProperty('--columns', g.columns)
  s.setProperty('--column-gap', `${g.columnGap}px`)
  paper.classList.toggle('in-columns', g.columns > 1)
  // A document from a Word file looks the way its styles say.
  paper.classList.toggle('styled', Boolean(look))
  for (const [k, l] of Object.entries(look || {})) {
    const set = { font: fontStack(l.font || 'Georgia'), size: `${l.size}pt`, color: l.color ? `#${l.color}` : '#1f2430', weight: l.bold ? 700 : 400, slant: l.italic ? 'italic' : 'normal', before: `${l.before}pt`, after: `${l.after}pt`, line: Math.round(l.line * 120) / 100 }
    for (const [name, v] of Object.entries(set)) s.setProperty(`--${k}-${name}`, v)
  }
}

// Pages are drawn at real size: 96 pixels per inch and text in points, so
// 12 pt text on a Letter page has the same proportions as on paper. Zoom
// scales both together. "Fit" uses 100% unless the window is too narrow.
function fitPaper () {
  const o = state.open
  if (!o?.paper) return false
  const g = pageGeometry(readPage(o.ydoc))
  const pref = loadZoom()
  // The visible width, not the desk's: the desk grows with the page.
  const room = $('.sheet').clientWidth - $('#doc-margin').offsetWidth - 64
  const zoom = pref === 'fit' ? Math.max(0.3, Math.min(1, room / g.width)) : Number(pref) / 100
  syncZoomControl(pref, zoom)
  if (Math.abs(zoom - o.zoom) < 0.005) return false
  o.zoom = zoom
  o.paper.style.zoom = String(zoom)
  return true
}

function syncZoomControl (pref, zoom) {
  const sel = $('[data-cmd="zoom"]')
  if (!sel) return
  const fit = sel.querySelector('option[value="fit"]')
  if (fit) fit.textContent = $t('Fit ({zoom}%)', { zoom: Math.round(zoom * 100) })
  if (document.activeElement !== sel) sel.value = pref
}

// The pages behind the text, with their header and footer lines.
function drawSheets (paper, pages, g) {
  const sheets = paper.querySelector('.sheets')
  const title = state.open?.ydoc.getMap(META).get('title') || ''
  const geo = JSON.stringify([g.width, g.height, g.header, g.footer, g.first, title, pages])
  if (sheets.dataset.geo !== geo) {
    sheets.dataset.geo = geo
    const line = (name, i, where) => {
      const text = lineOn(g, name, i + 1)
      if (!text) return null
      const said = pagePlaces(text)
      return el('div', { class: 'page-line', style: `${where}:${Math.max(8, g.margins[where] / 2 - 8)}px` }, ...['left', 'center', 'right'].map((k) => el('span', {}, fillPageLine(said[k], { page: i + 1, pages, title }))))
    }
    sheets.replaceChildren(...Array.from({ length: pages }, (_, i) => el('div', {
      class: 'page-sheet',
      style: `top:${i * (g.height + g.gap)}px`
    }, line('header', i, 'top'), line('footer', i, 'bottom'))))
  }
  paper.style.minHeight = `${pages * (g.height + g.gap) - g.gap}px`
}

// ---- toolbar ---------------------------------------------------------------------------

function renderToolbar () {
  const o = state.open
  const paged = o.kind === 'paged'

  const blockSelect = el('select', { class: 'tool-select', 'data-cmd': 'block', 'aria-label': $t('Text style'), onchange: (e) => setBlock(o.editor, e.target.value) },
    el('option', { value: 'p' }, $t('Normal text')),
    el('option', { value: 'h1' }, $t('Heading 1')),
    el('option', { value: 'h2' }, $t('Heading 2')),
    el('option', { value: 'h3' }, $t('Heading 3')),
    el('option', { value: 'code' }, $t('Code block')))

  const groups = [[blockSelect]]
  if (paged) {
    groups[0].push(
      el('select', { class: 'tool-select tool-font', 'data-cmd': 'font', 'aria-label': $t('Font'), onchange: (e) => { const v = e.target.value; if (v && v !== 'mixed') o.editor.chain().focus().setFontFamily(v).run() } },
        ...FONTS.map((f) => el('option', { value: f.value }, f.label))),
      el('select', { class: 'tool-select tool-size', 'data-cmd': 'size', 'aria-label': $t('Font size'), onchange: (e) => { const v = e.target.value; if (v && v !== 'mixed') o.editor.chain().focus().setFontSize(`${v}pt`).run() } },
        ...SIZES.map((n) => el('option', { value: String(n) }, String(n)))))
  }
  groups.push([
    tool('bold', $t('Bold'), el('b', {}, 'B'), (e) => e.chain().focus().toggleBold().run(), { key: 'Mod-B' }),
    tool('italic', $t('Italic'), el('i', {}, 'I'), (e) => e.chain().focus().toggleItalic().run(), { key: 'Mod-I' }),
    tool('underline', $t('Underline'), el('u', {}, 'U'), (e) => e.chain().focus().toggleUnderline().run(), { key: 'Mod-U' }),
    tool('strike', $t('Strikethrough'), el('s', {}, 'S'), (e) => e.chain().focus().toggleStrike().run()),
    paged
      ? tool('color', $t('Text color'), icons.color, (e, b) => colorMenu(b))
      : tool('code', $t('Inline code'), el('code', {}, '</>'), (e) => e.chain().focus().toggleCode().run(), { key: 'Mod-E' }),
    paged ? tool('highlight', $t('Highlight'), icons.highlight, (e, b) => highlightMenu(b)) : null
  ].filter(Boolean))
  groups.push([
    tool('link', $t('Link'), icons.link, () => linkDialog(), { key: 'Mod-K' }),
    tool('math', $t('Math (LaTeX)'), icons.math, () => mathDialog({ display: false, latex: '' }))
  ])
  if (paged) {
    groups[groups.length - 1].push(tool('align', $t('Alignment'), icons.alignLeft, (e, b) => alignMenu(b)))
  }
  groups.push([
    tool('bulletList', $t('Bulleted list'), icons.bullets, (e) => e.chain().focus().toggleBulletList().run()),
    tool('orderedList', $t('Numbered list'), icons.numbers, (e) => e.chain().focus().toggleOrderedList().run()),
    tool('taskList', $t('Checklist'), icons.checks, (e) => e.chain().focus().toggleTaskList().run()),
    tool('blockquote', $t('Quote'), icons.quote, (e) => e.chain().focus().toggleBlockquote().run())
  ])
  groups.push([
    tool('table', $t('Table'), icons.table, (e, b) => tableMenu(b)),
    tool('image', $t('Image or content from another file'), icons.image, (e, b) => openMenu(b, [
      { label: $t('Image from this computer…'), onSelect: () => insertImage() },
      { label: $t('From another file…'), hint: $t('A chart, cells, a slide, a drawing, a photo or tasks'), onSelect: () => insertEmbed() }
    ], { label: $t('Insert') })),
    tool('rule', $t('Divider'), icons.rule, (e) => e.chain().focus().setHorizontalRule().run()),
    tool('footnote', $t('Footnote'), icons.footnote, () => footnoteDialog({ text: '', pos: null }), { key: 'Mod-Alt-F' }),
    tool('toc', $t('Table of contents'), icons.toc, (e) => e.chain().focus().insertTableOfContents().run()),
    paged ? tool('pageBreak', $t('Page break'), icons.pageBreak, (e) => e.chain().focus().setPageBreak().run(), { key: 'Mod-Enter' }) : null
  ].filter(Boolean))
  groups.push([
    reviewsText(o) ? tool('comment', $t('Comment on selection'), icons.comment, () => newComment(), { key: 'Mod-Alt-M' }) : null,
    tool('chip', $t('Insert a person, file or date (or type @)'), icons.at, (e) => e.chain().focus().insertContent('@').run()),
    tool('pageLink', $t('Link to a page (or type [[)'), el('span', { class: 'tool-text' }, '[[ ]]'), (e) => e.chain().focus().insertContent('[[').run()),
    tool('pageList', $t('A list of pages, filtered by their properties'), el('span', { class: 'tool-text' }, '≣'), async (e) => { const attrs = await pageListDialog(); if (attrs) e.chain().focus().insertPageList(attrs).run() }),
    tool('props', $t('Page properties'), el('span', { class: 'tool-text' }, $t('Aa:')), () => o.wiki?.show()),
    tool('sendTasks', $t('Send the selected lines to a project'), icons.tasks, () => sendToTasks(o)),
    tool('find', $t('Find and replace'), icons.search, () => openFind(o, { replace: true }), { key: 'Mod-F' })
  ].filter(Boolean))
  groups.push([
    tool('undo', $t('Undo your last change'), icons.undo, (e) => e.chain().focus().undo().run(), { key: 'Mod-Z' }),
    tool('redo', $t('Redo'), icons.redo, (e) => e.chain().focus().redo().run(), { key: 'Mod-Shift-Z' })
  ])

  const children = []
  groups.forEach((g, i) => { if (i) children.push(sep()); children.push(...g) })
  children.push(el('span', { class: 'tool-spacer' }))
  if (reviewsText(o)) children.push(
    el('select', {
      class: 'tool-select tool-mode',
      'data-cmd': 'mode',
      'aria-label': $t('Editing or suggesting'),
      title: $t('Suggesting turns your edits into suggestions others can accept or reject'),
      onchange: (e) => { o.editor.chain().focus().setSuggesting(e.target.value === 'suggesting').run(); o.refreshMargin() }
    }, el('option', { value: 'editing' }, $t('Editing')), el('option', { value: 'suggesting' }, $t('Suggesting'))))
  if (paged) {
    children.push(
      el('select', {
        class: 'tool-select tool-zoom',
        'data-cmd': 'zoom',
        'aria-label': $t('Zoom'),
        onchange: (e) => { saveZoom(e.target.value); if (fitPaper()) state.open?.editor.storage.pagination?.refresh() }
      }, el('option', { value: 'fit' }, $t('Fit')), ...ZOOMS.map((z) => el('option', { value: String(z) }, `${z}%`))))
  }
  setToolbar(children)
  $('[data-action="page-setup"]').hidden = !paged
  syncToolbar()
}

function syncToolbar () {
  const o = state.open
  if (!o?.editor || o.editor.isDestroyed) return
  const f = activeFormats(o.editor)
  const press = (id, on) => { const b = $(`.tool[data-cmd="${id}"]`); if (b) b.setAttribute('aria-pressed', String(Boolean(on))) }
  for (const k of ['bold', 'italic', 'underline', 'strike', 'code', 'link', 'bulletList', 'orderedList', 'taskList', 'blockquote', 'table']) press(k, f[k])
  press('color', f.color)
  press('highlight', f.highlight)
  const align = $('.tool[data-cmd="align"]')
  if (align && align.dataset.align !== f.align) {
    align.dataset.align = f.align
    align.replaceChildren(svg(ALIGN_ICONS[f.align]))
  }
  const block = $('[data-cmd="block"]')
  if (block && document.activeElement !== block) block.value = f.block
  // Font and size always show what the text really uses, defaults included.
  const font = $('[data-cmd="font"]')
  if (font && document.activeElement !== font) {
    const known = FONTS.find((x) => x.label.toLowerCase() === String(f.font).toLowerCase())
    showValue(font, f.font === 'mixed' ? 'mixed' : (known?.value || f.font), f.font === 'mixed' ? $t('Mixed') : f.font)
  }
  const size = $('[data-cmd="size"]')
  if (size && document.activeElement !== size) showValue(size, String(f.size), f.size === 'mixed' ? $t('Mixed') : String(f.size))
  const zoomSel = $('[data-cmd="zoom"]')
  if (zoomSel) syncZoomControl(loadZoom(), o.zoom || 1)
  const mode = $('[data-cmd="mode"]')
  if (mode && document.activeElement !== mode) mode.value = isSuggesting(o.editor) ? 'suggesting' : 'editing'
}

const ALIGN_ICONS = { left: icons.alignLeft, center: icons.alignCenter, right: icons.alignRight, justify: icons.alignJustify }

function alignMenu (anchor) {
  const e = state.open.editor
  const current = activeFormats(e).align
  const mac = cp.platform === 'darwin'
  openMenu(anchor, [
    ...[['left', $t('Align left')], ['center', $t('Center')], ['right', $t('Align right')], ['justify', $t('Justify')]]
      .map(([value, label]) => ({ label, icon: ALIGN_ICONS[value], checked: current === value, onSelect: () => e.chain().focus().setTextAlign(value).run() })),
    { sep: true },
    { label: $t('Increase indent'), hint: $t('Tab'), onSelect: () => e.chain().focus().indent().run() },
    { label: $t('Decrease indent'), hint: mac ? '\u21e7 Tab' : 'Shift+Tab', onSelect: () => e.chain().focus().outdent().run() }
  ], { label: $t('Alignment and indent') })
}

function colorMenu (anchor) {
  const e = state.open.editor
  swatchMenu(anchor, $t('Text color'), TEXT_COLORS, (c) => e.chain().focus().setColor(c).run(), () => e.chain().focus().unsetColor().run(), $t('Default color'))
}

function highlightMenu (anchor) {
  const e = state.open.editor
  swatchMenu(anchor, $t('Highlight'), HIGHLIGHTS, (c) => e.chain().focus().setHighlight({ color: c }).run(), () => e.chain().focus().unsetHighlight().run(), $t('No highlight'))
}

function tableMenu (anchor) {
  const e = state.open.editor
  if (!e.isActive('table')) {
    openMenu(anchor, [
      { label: $t('Table'), hint: '3 × 3 table', onSelect: () => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
      { label: $t('From a spreadsheet or a table…'), onSelect: () => insertEmbed(['sheet', 'table']) }
    ], { label: $t('Table') })
    return
  }
  const run = (fn) => () => fn(e.chain().focus()).run()
  openMenu(anchor, [
    { label: $t('Add row above'), onSelect: run((c) => c.addRowBefore()) },
    { label: $t('Add row below'), onSelect: run((c) => c.addRowAfter()) },
    { label: $t('Add column left'), onSelect: run((c) => c.addColumnBefore()) },
    { label: $t('Add column right'), onSelect: run((c) => c.addColumnAfter()) },
    { sep: true },
    { label: $t('Toggle header row'), onSelect: run((c) => c.toggleHeaderRow()) },
    { label: $t('Merge or split cells'), onSelect: run((c) => c.mergeOrSplit()) },
    { sep: true },
    { label: $t('Delete row'), danger: true, onSelect: run((c) => c.deleteRow()) },
    { label: $t('Delete column'), danger: true, onSelect: run((c) => c.deleteColumn()) },
    { label: $t('Delete table'), danger: true, onSelect: run((c) => c.deleteTable()) }
  ], { label: $t('Table') })
}

// ---- pictures, and things from other files ----------------------------------------

const roomFor = (o) => (o.kind === 'paged' ? pageGeometry(readPage(o.ydoc)).contentWidth : 680)

// Fit wide pictures to the text column; docx export uses these sizes.
function fitted (o, w, h) {
  const max = roomFor(o)
  return w > max ? { width: max, height: Math.round(h * max / w) } : { width: Math.round(w), height: Math.round(h) }
}

async function putPicture (o, src, alt, pos = null) {
  const img = await imageOf(src).catch(() => null)
  const node = { type: 'image', attrs: { src, alt, ...(img ? fitted(o, img.naturalWidth, img.naturalHeight) : {}) } }
  const chain = o.editor.chain().focus()
  ;(pos == null ? chain.insertContent(node) : chain.insertContentAt(pos, node)).run()
}

async function insertImage () {
  const o = state.open
  try {
    const img = await cp.pickImage()
    if (img) await putPicture(o, img.src, img.alt)
  } catch (err) {
    toast(cleanError(err))
  }
}

// Pictures pasted or dropped into the text.
function takePictures (o, data, pos) {
  const files = picturesIn(data)
  if (!files.length || !o.editor.isEditable || !onlyPicture(data.getData('text/html'))) return false
  ;(async () => {
    try { for (const f of files) await putPicture(o, await readPicture(f), f.name === 'image.png' ? '' : f.name.replace(/\.\w+$/, ''), pos) } catch (err) { toast(cleanError(err)) }
  })()
  return true
}

// What was taken, as this document has it: a chart is a picture here, and
// cells are a table.
async function asNode (o, it, heading) {
  if (it.form === 'table') return tableOf(it, { heading, paged: o.kind === 'paged' })
  const { src, w, h, alt } = it.form === 'chart' ? await chartPicture(it) : it
  return { src, w, h, alt }
}

async function insertEmbed (only = null) {
  const o = state.open
  const got = await pickEmbed(o.docId, { only })
  if (!got || state.open !== o) return
  try {
    const node = await asNode(o, got.it, got.heading)
    const { w, h, ...picture } = node
    o.editor.chain().focus().insertContent(got.it.form === 'table' ? { ...node, attrs: { from: got.from } } : { type: 'image', attrs: { ...picture, ...fitted(o, w, h), from: got.from } }).run()
    o.lookAtEmbeds()
  } catch (err) { toast(cleanError(err)) }
}

function embedsOf (o) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  // (From the last, so the places of the others stay right.)
  const each = (from, fn) => { for (const { pos } of embedsIn(o.editor.state.doc).filter((e) => same(e.from, from)).reverse()) fn(pos) }
  return {
    editable: () => Boolean(o.editor?.isEditable),
    list: () => (o.editor ? embedsIn(o.editor.state.doc) : []),
    async replace (from, it, next, heading) { const node = await asNode(o, it, heading); each(from, (pos) => replaceEmbed(o.editor, pos, node, next)) },
    detach: (from) => each(from, (pos) => detachEmbed(o.editor, pos)),
    show (from) { const at = embedsIn(o.editor.state.doc).find((e) => same(e.from, from)); if (at) o.editor.view.nodeDOM(at.pos)?.scrollIntoView({ block: 'center', behavior: 'smooth' }) },
    refresh: () => { if (o.editor) refreshEmbeds(o.editor) }
  }
}

// ---- link and math dialogs ---------------------------------------------------------

async function linkDialog () {
  const e = state.open.editor
  const current = e.getAttributes('link').href || ''
  const { from, to, empty } = e.state.selection
  const selected = e.state.doc.textBetween(from, to, ' ')
  const url = el('input', { name: 'url', value: current, placeholder: 'https://example.com', autocomplete: 'off', spellcheck: 'false' })
  const text = el('input', { name: 'text', value: selected, placeholder: $t('Text to show'), autocomplete: 'off' })
  const res = await dialog({
    title: current ? $t('Edit link') : $t('Add link'),
    body: $t('Links open in your browser with Ctrl+click (⌘+click on a Mac).'),
    fields: [el('label', { class: 'field' }, $t('Link'), url), empty && !current ? el('label', { class: 'field' }, $t('Text'), text) : null].filter(Boolean),
    confirm: current ? $t('Update link') : $t('Add link'),
    extraActions: current ? [{ label: $t('Remove link'), value: 'remove', danger: true }] : [],
    validate: (d) => (normalizeUrl(d.url) ? null : $t('Enter a web address or an email address.'))
  })
  if (res?.action === 'remove') { e.chain().focus().extendMarkRange('link').unsetLink().run(); return }
  if (res?.action !== 'confirm') { e.commands.focus(); return }
  const href = normalizeUrl(res.data.url)
  if (empty && !current) {
    const label = res.data.text?.trim() || href.replace(/^mailto:/, '')
    e.chain().focus().insertContent({ type: 'text', text: label, marks: [{ type: 'link', attrs: { href } }] }).run()
  } else {
    e.chain().focus().extendMarkRange('link').setLink({ href }).run()
  }
}

function normalizeUrl (raw) {
  const v = String(raw || '').trim()
  if (!v) return null
  if (/^(https?:|mailto:)/i.test(v)) return v
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return `mailto:${v}`
  if (/^[^\s]+\.[^\s]{2,}/.test(v)) return `https://${v}`
  return null
}

// ---- footnotes, contents, word count, find --------------------------------------------

async function footnoteDialog ({ text, pos }) {
  const e = state.open?.editor
  if (!e) return
  const editing = pos != null
  const input = el('textarea', { name: 'text', rows: '3', placeholder: $t('Footnote text') }, text)
  const res = await dialog({
    title: editing ? $t('Edit footnote') : $t('Add a footnote'),
    body: editing ? null : $t('The number is placed at the cursor, and the note appears under Notes at the end.'),
    fields: [input],
    confirm: editing ? $t('Update') : $t('Add'),
    extraActions: editing ? [{ label: $t('Delete'), value: 'delete', danger: true }] : [],
    validate: (d) => (d.text.trim() ? null : $t('Enter the note first.'))
  })
  if (res?.action === 'delete') {
    e.chain().focus().command(({ tr }) => { const node = tr.doc.nodeAt(pos); if (node) tr.delete(pos, pos + node.nodeSize); return true }).run()
  } else if (res?.action === 'confirm') {
    const value = res.data.text.trim().slice(0, 2000)
    if (editing) e.chain().focus().setFootnote(pos, value).run()
    else e.chain().focus().insertFootnote(value).run()
  }
}

// Markdown footnotes: [^1] where each note was, and the notes at the end.
function withNotes (markdown, json) {
  const notes = footnotesOf(json)
  if (!notes.length) return markdown
  let n = 0
  const body = markdown.replace(/\[\^cp-note\]/g, () => `[^${++n}]`)
  return `${body.trimEnd()}\n\n${notes.map((x) => `[^${x.n}]: ${x.text.replace(/\n+/g, ' ')}`).join('\n')}\n`
}

// Markdown has no table of contents: write the headings as a list.
function withContents (markdown, json) {
  const text = (n) => (n.text || '') + (n.content || []).map(text).join('')
  const list = (json.content || []).filter((n) => n.type === 'heading').map((n) => `${'  '.repeat((n.attrs?.level || 1) - 1)}- ${text(n).trim()}`).join('\n')
  return markdown.replace(/^\[\[toc\]\]$/gm, list ? `**Contents**\n\n${list}` : '')
}

function wordCountDialog (o) {
  const all = wordCount(o.editor.state)
  const sel = o.editor.state.selection.empty ? null : wordCount(o.editor.state, { selection: true })
  const row = (label, a, b) => [el('dt', {}, label), el('dd', {}, sel ? $t('{b} of {a}', { b: b.toLocaleString(locale()), a: a.toLocaleString(locale()) }) : a.toLocaleString(locale()))]
  dialog({
    title: $t('Word count'),
    body: sel ? $t('Selection / entire document') : null,
    fields: [el('dl', { class: 'details' },
      ...row($t('Words'), all.words, sel?.words),
      ...row($t('Characters (no spaces)'), all.characters, sel?.characters),
      ...row($t('Paragraphs'), all.paragraphs, sel?.paragraphs),
      ...(o.kind === 'paged' ? [el('dt', {}, $t('Pages')), el('dd', {}, String(o.pages || 1))] : []))],
    confirm: $t('Done'),
    cancel: null
  })
}

// The find bar: matches highlight as you type; Enter goes to the next.
function openFind (o, { replace = false, text = null } = {}) {
  if (!o.find) {
    const query = el('input', { class: 'find-input', type: 'search', placeholder: $t('Find'), 'aria-label': $t('Find'), spellcheck: 'false' })
    const repl = el('input', { class: 'find-input', placeholder: $t('Replace with'), 'aria-label': $t('Replace with'), spellcheck: 'false' })
    const caseBox = el('input', { type: 'checkbox', 'aria-label': $t('Match case') })
    const count = el('span', { class: 'find-count', 'aria-live': 'polite' })
    const search = () => { o.editor.commands.setSearch(query.value, { caseSensitive: caseBox.checked }); syncFind(o) }
    const next = () => { o.editor.commands.findNext(); syncFind(o) }
    const close = () => { o.editor.commands.setSearch(''); o.find.remove(); o.find = null; o.editor.commands.focus() }
    query.addEventListener('input', search)
    caseBox.addEventListener('change', search)
    query.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.shiftKey ? o.editor.commands.findPrevious() : next(); syncFind(o) } else if (e.key === 'Escape') close() })
    repl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doReplace() } else if (e.key === 'Escape') close() })
    const doReplace = () => { if (o.editor.isEditable) { o.editor.commands.replaceMatch(repl.value); syncFind(o) } }
    const doAll = () => {
      if (!o.editor.isEditable) return
      if (o.editor.commands.replaceAll(repl.value)) toast($t('Replaced {lastReplaced}', { lastReplaced: o.editor.storage.search.lastReplaced }))
      syncFind(o)
    }
    const replaceRow = el('div', { class: 'find-row find-replace' }, repl,
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: doReplace }, $t('Replace')),
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: doAll }, $t('Replace all')))
    o.find = el('div', { class: 'find-bar', role: 'search' },
      el('div', { class: 'find-row' }, query, count,
        el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Previous match'), title: $t('Previous (Shift+Enter)'), onclick: () => { o.editor.commands.findPrevious(); syncFind(o) } }, '↑'),
        el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Next match'), title: $t('Next (Enter)'), onclick: next }, '↓'),
        el('label', { class: 'find-case', title: $t('Match case') }, caseBox, $t('Aa')),
        el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Close find'), onclick: close }, '×')),
      replaceRow)
    o.find.query = query
    o.find.replaceRow = replaceRow
    o.find.count = count
    $('#desk').parentElement.append(o.find)
  }
  o.find.replaceRow.hidden = !(replace && o.editor.isEditable)
  const { from, to, empty } = o.editor.state.selection
  if (text) { o.find.query.value = text; o.find.query.dispatchEvent(new Event('input')); o.editor.commands.findNext(); syncFind(o) } else if (!empty && !o.find.query.value) { o.find.query.value = o.editor.state.doc.textBetween(from, to, ' ').slice(0, 200); o.find.query.dispatchEvent(new Event('input')) }
  o.find.query.focus()
  o.find.query.select()
}

function syncFind (o) {
  if (!o.find) return
  const s = o.editor.storage.search
  o.find.count.textContent = !s.query ? '' : s.matches.length ? $t('{current} of {matchesCount}', { current: s.current >= 0 ? s.current + 1 : 0, matchesCount: s.matches.length }) : $t('No matches')
  requestAnimationFrame(() => document.querySelector('.cp-found.current')?.scrollIntoView({ block: 'center' }))
}

async function mathDialog ({ display, latex, pos }) {
  const e = state.open.editor
  const editing = pos != null
  const preview = el('div', { class: 'math-preview', 'aria-live': 'polite' })
  const input = el('textarea', { name: 'latex', rows: '3', spellcheck: 'false', placeholder: $t('e.g. \\frac{a}{b} or \\int_0^1 x^2\\,dx') }, latex)
  const block = el('input', { type: 'checkbox', name: 'display', checked: display || null })
  const render = () => {
    try {
      katex.render(input.value || '\\square', preview, { displayMode: block.checked, throwOnError: true })
      preview.classList.remove('math-error')
    } catch (err) {
      preview.textContent = err.message.replace(/^KaTeX parse error: /, '')
      preview.classList.add('math-error')
    }
  }
  input.addEventListener('input', render)
  block.addEventListener('change', render)
  render()
  const res = await dialog({
    title: editing ? $t('Edit math') : $t('Insert math'),
    body: $t('Write LaTeX. You can also type $$x^2$$ inline, or $$$x^2$$$ on its own line.'),
    fields: [input, el('label', { class: 'check' }, block, $t('Display on its own line')), preview],
    confirm: editing ? $t('Update') : $t('Insert'),
    extraActions: editing ? [{ label: $t('Delete'), value: 'delete', danger: true }] : [],
    validate: (d) => (d.latex.trim() ? null : $t('Enter some LaTeX first.')),
    wide: true
  })
  if (res?.action === 'delete') {
    e.chain().focus().command(({ tr }) => { const node = tr.doc.nodeAt(pos); if (node) tr.delete(pos, pos + node.nodeSize); return true }).run()
    return
  }
  if (res?.action !== 'confirm') { e.commands.focus(); return }
  const value = res.data.latex.trim()
  const wantBlock = Boolean(res.data.display)
  const c = e.chain().focus()
  if (editing && wantBlock === display) {
    (display ? c.updateBlockMath({ latex: value, pos }) : c.updateInlineMath({ latex: value, pos })).run()
  } else {
    if (editing) c.command(({ tr }) => { const node = tr.doc.nodeAt(pos); if (node) tr.delete(pos, pos + node.nodeSize); return true }).setTextSelection(pos)
    ;(wantBlock ? c.insertBlockMath({ latex: value }) : c.insertInlineMath({ latex: value })).run()
  }
}

// ---- page setup -------------------------------------------------------------------

export async function pageSetupDialog () {
  const o = state.open
  const s = readPage(o.ydoc)
  const num = (name, value) => el('label', { class: 'field field-inline' }, name[0].toUpperCase() + name.slice(1),
    el('span', { class: 'unit' }, el('input', { type: 'number', name, value: String(s.margins[name]), min: '0.25', max: '3', step: '0.05' }), $t('in')))
  // A header or a footer: what's at the left, in the middle, at the right.
  const lines = (label, name, value) => {
    const said = pagePlaces(value)
    return el('fieldset', { class: 'page-places' }, el('legend', {}, label), ...[['left', $t('Left')], ['center', $t('Middle')], ['right', $t('Right')]].map(([k, says]) =>
      el('input', { name: `${name}.${k}`, value: said[k], maxlength: '90', placeholder: says, 'aria-label': `${label}, ${says.toLowerCase()}`, autocomplete: 'off' })))
  }
  const own = el('input', { type: 'checkbox', name: 'own', checked: s.first ? true : null, onchange: () => { first.hidden = !own.checked } })
  const first = el('div', { hidden: s.first ? null : true }, lines($t('First page header'), 'first.header', s.first?.header), lines($t('First page footer'), 'first.footer', s.first?.footer))
  const res = await dialog({
    title: $t('Page setup'),
    body: $t('Changes apply for everyone working on this document.'),
    fields: [
      selectField({ label: $t('Paper size'), name: 'size', value: s.size, options: Object.entries(PAGE_SIZES).map(([value, p]) => ({ value, label: p.label })) }),
      el('fieldset', { class: 'radio-row' }, el('legend', {}, $t('Orientation')),
        ...['portrait', 'landscape'].map((v) => el('label', { class: 'check' }, el('input', { type: 'radio', name: 'orientation', value: v, checked: s.orientation === v || null }), v[0].toUpperCase() + v.slice(1)))),
      el('fieldset', { class: 'margins' }, el('legend', {}, $t('Margins')), num('top', s.margins.top), num('bottom', s.margins.bottom), num('left', s.margins.left), num('right', s.margins.right)),
      selectField({ label: $t('Columns'), name: 'columns', value: String(s.columns), options: Array.from({ length: MOST_COLUMNS }, (_, i) => ({ value: String(i + 1), label: [$t('One'), $t('Two'), $t('Three')][i] })) }),
      lines($t('Header'), 'header', s.header),
      lines($t('Footer'), 'footer', s.footer),
      el('label', { class: 'check' }, own, $t('Different first page')),
      first,
      el('p', { class: 'fineprint-plain' }, $t('Write {page} for the page number, {pages} for how many there are, {title} and {date}. For example: Page {page} of {pages}.'))
    ],
    confirm: $t('Apply'),
    validate: (d) => (['top', 'right', 'bottom', 'left'].every((k) => Number(d[k]) >= 0.25 && Number(d[k]) <= 3) ? null : $t('Margins must be between 0.25 and 3 inches.'))
  })
  if (res?.action !== 'confirm') return
  const d = res.data
  const said = (name) => placed({ left: d[`${name}.left`], center: d[`${name}.center`], right: d[`${name}.right`] })
  const next = normalizePage({
    size: d.size,
    orientation: d.orientation,
    margins: { top: Number(d.top), right: Number(d.right), bottom: Number(d.bottom), left: Number(d.left) },
    columns: Number(d.columns),
    header: said('header'),
    footer: said('footer'),
    first: d.own ? { header: said('first.header'), footer: said('first.footer') } : null
  })
  o.ydoc.getMap('page').set('setup', next)
}
