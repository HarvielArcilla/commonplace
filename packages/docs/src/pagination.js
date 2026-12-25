// Pagination for paged documents.
//
// The document stays one continuous ProseMirror editor. After each change we
// measure where every block and every line of text would sit with no page
// breaks at all, then decide where pages end. Where a page runs out we insert
// an invisible spacer (a widget decoration, never part of the document or the
// CRDT) tall enough to push what follows to the top of the next page:
//
//   - between blocks, for things that can't be split (images, tables, math,
//     code, list items), and
//   - inside a paragraph or heading, right before the first line that
//     doesn't fit, so long paragraphs continue on the next page like in Word.
//
// Measuring with the spacers temporarily hidden is what keeps this stable: the
// result never depends on the spacers it produces, so it can't oscillate.
// Hiding and restoring happen in the same frame, so nothing flickers.
//
// Footnotes sit at the foot of the page they're on. A page has less room for
// words by as much as its notes take up, so a line that brings a note with it
// has to fit together with the note. The notes are drawn inside the spacer
// that ends the page (or at the end of the document), so they're in the same
// place on screen and on paper.
//
// In columns, the browser does the filling: each page is a row of columns as
// tall as the page's text area. Notes are then at the end of the document,
// and a page break starts the next column.
//
// Widow and orphan control: a paragraph never leaves a single line at the
// bottom of a page or carries a single line onto the next one, when it has
// enough lines to avoid it.

import { $t } from '@commonplace/words'
import { Extension, Node, mergeAttributes } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { pageGeometry } from './page.js'

export const paginationKey = new PluginKey('cp-pagination')

const EPS = 0.5
export const FOOT_RULE = 16 // px: the space and the line above a page's notes
const SPLITTABLE = new Set(['paragraph', 'heading'])

export const PageBreak = Node.create({
  name: 'pageBreak',
  group: 'block',
  atom: true,
  selectable: true,
  parseHTML () {
    return [
      { tag: 'div[data-type="page-break"]' },
      { tag: 'hr[data-type="page-break"]' }
    ]
  },
  renderHTML ({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'page-break', class: 'cp-manual-break', contenteditable: 'false' })]
  },
  renderMarkdown () {
    return '<div data-type="page-break"></div>'
  },
  addCommands () {
    return {
      setPageBreak: () => ({ chain }) => chain().insertContent({ type: this.name }).createParagraphNear().run()
    }
  },
  addKeyboardShortcuts () {
    return { 'Mod-Enter': () => this.editor.commands.setPageBreak() }
  }
})

// Decides where pages break.
//
// units: top-level pieces in document order, positions in natural layout
// (no spacers), relative to the top of the first page's text area:
//   { top, bottom }                  - a block that moves as a whole
//   { top, bottom, lines: [{top,bottom}] } - a paragraph that may split
//   { top, bottom, forced: true }    - a manual page break
// foot, on a unit or on one of its lines: how tall the footnotes there are.
// Returns { breaks: [{ unit, line?, height }], pages }.
// `line` (index into unit.lines) means "break inside the paragraph, before
// that line"; without it the break goes before the whole unit.
export function computeBreaks (units, geo) {
  const usable = geo.contentHeight
  const stride = geo.height + geo.gap
  const breaks = []
  let page = 0
  let shift = 0
  let force = false
  let foot = 0 // the notes on this page so far

  const withNotes = (n) => (n ? (foot || FOOT_RULE) + n : foot)

  const pageTop = () => page * stride
  const pageEnd = (notes = 0) => page * stride + usable - withNotes(notes)
  const atPageTop = (naturalTop) => naturalTop + shift <= pageTop() + EPS
  const breakBefore = (naturalTop, unit, line) => {
    page++
    foot = 0
    const height = pageTop() - (naturalTop + shift)
    if (height > 0) {
      breaks.push(line == null ? { unit, height } : { unit, line, height })
      shift += height
    }
  }
  // Content taller than a page runs onto the next sheets.
  const overflow = (naturalBottom) => {
    while (naturalBottom + shift > page * stride + usable + EPS) { page++; foot = 0 }
  }

  units.forEach((u, i) => {
    if (force) {
      force = false
      if (!atPageTop(u.top)) breakBefore(u.top, i)
    }
    if (u.forced) {
      overflow(u.bottom)
      force = true
      return
    }
    const lines = u.lines
    if (!lines || lines.length < 2) {
      const notes = u.foot ?? lines?.[0]?.foot
      if (u.bottom + shift > pageEnd(notes) + EPS && !atPageTop(u.top)) breakBefore(u.top, i)
      overflow(u.bottom)
      foot = withNotes(notes)
      return
    }
    for (let j = 0; j < lines.length; j++) {
      const ln = lines[j]
      if (ln.bottom + shift <= pageEnd(ln.foot) + EPS) { foot = withNotes(ln.foot); continue }
      if (atPageTop(ln.top)) { overflow(ln.bottom); foot = withNotes(ln.foot); continue }
      // Choose where to break: never strand one line at the bottom (orphan)
      // or carry just the last line over (widow), if there are enough lines.
      let at = j
      if (lines.length >= 3 && at === lines.length - 1) at = at - 1
      if (at === 1 && lines.length >= 2) at = 0
      if (at === 0) {
        if (atPageTop(u.top)) { overflow(ln.bottom); foot = withNotes(ln.foot); continue }
        breakBefore(u.top, i)
      } else {
        breakBefore(lines[at].top, i, at)
      }
      foot = withNotes(lines[at].foot)
      j = at // go on from the line that now starts the page
    }
    overflow(u.bottom)
  })
  return { breaks, pages: page + 1 }
}

// Groups the client rects of a block's text into line boxes.
function lineBoxes (dom, toLocal) {
  const range = document.createRange()
  range.selectNodeContents(dom)
  const rects = [...range.getClientRects()].filter((r) => r.width > 0 || r.height > 0)
  range.detach?.()
  rects.sort((a, b) => a.top - b.top)
  const lines = []
  for (const r of rects) {
    const top = toLocal(r.top)
    const bottom = toLocal(r.bottom)
    const last = lines[lines.length - 1]
    // Same line if it overlaps vertically with the line so far.
    if (last && top < last.bottom - 2) {
      last.top = Math.min(last.top, top)
      last.bottom = Math.max(last.bottom, bottom)
    } else {
      lines.push({ top, bottom })
    }
  }
  return lines
}

// Finds the document position where a given line of a textblock starts.
function lineStartPos (view, blockPos, node, lineTop, toLocal) {
  let lo = blockPos + 1
  let hi = blockPos + node.nodeSize - 1
  let found = hi
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    let top
    try { top = toLocal(view.coordsAtPos(mid, 1).top) } catch { top = -Infinity }
    if (top >= lineTop - 2) { found = mid; hi = mid - 1 } else lo = mid + 1
  }
  return found
}

// The notes on each page, and where they go: { page: { notes, tall } }.
// notes: [{ y, tall, unit, line }], y in natural layout.
export function footOf (notes, breaks, geo) {
  const stride = geo.height + geo.gap
  const pages = new Map()
  for (const n of notes) {
    const shift = breaks.filter((b) => b.unit < n.unit || (b.unit === n.unit && (b.line == null || b.line <= (n.line ?? 0)))).reduce((sum, b) => sum + b.height, 0)
    const page = Math.max(0, Math.floor((n.y + shift) / stride))
    if (!pages.has(page)) pages.set(page, { notes: [], tall: FOOT_RULE })
    const p = pages.get(page)
    p.notes.push(n)
    p.tall += n.tall
  }
  return pages
}

const sameFoot = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null)

function sameBreaks (a, b) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i].pos !== b[i].pos || a[i].inline !== b[i].inline || Math.abs(a[i].height - b[i].height) > 0.5 || !sameFoot(a[i].foot, b[i].foot)) return false
  }
  return true
}

export const Pagination = Extension.create({
  name: 'pagination',

  addOptions () {
    return {
      getSetup: () => null, // returns the current page setup
      getZoom: () => 1, // CSS zoom applied to the pages (measured boxes are divided by it)
      onEditNote: () => {}, // ({ text, pos }): a footnote was clicked
      onLayout: () => {} // ({ pages, geometry }) after each layout pass
    }
  },

  addStorage () {
    return { refresh: () => {}, pages: 1 }
  },

  addProseMirrorPlugins () {
    const ext = this
    const noteLine = (note) => {
      const p = document.createElement('p')
      const n = document.createElement('sup')
      n.textContent = String(note.n)
      p.append(n, ` ${note.text || $t('Empty note')}`)
      if (!note.text) p.classList.add('empty')
      return p
    }
    // One page's notes, from the spacer they're in: down and across.
    const footBox = (f) => {
      const box = document.createElement('section')
      box.className = 'cp-foot'
      box.setAttribute('role', 'doc-footnotes')
      box.style.cssText = `--top:${f.top}px;--left:${f.left}px;width:${f.width}px`
      for (const note of f.notes) {
        const p = noteLine(note)
        p.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); ext.options.onEditNote({ text: note.text, pos: note.pos }) })
        box.append(p)
      }
      return box
    }
    return [new Plugin({
      key: paginationKey,
      state: {
        init: () => ({ breaks: [] }),
        apply (tr, prev) {
          const meta = tr.getMeta(paginationKey)
          if (meta) return meta
          if (!tr.docChanged) return prev
          return { breaks: prev.breaks.map((b) => ({ ...b, pos: tr.mapping.map(b.pos, -1) })) }
        }
      },
      props: {
        decorations (state) {
          const { breaks } = paginationKey.getState(state)
          if (!breaks.length) return DecorationSet.empty
          return DecorationSet.create(state.doc, breaks.map((b) => Decoration.widget(b.pos, () => {
            const el = document.createElement(b.inline ? 'span' : 'div')
            el.className = b.inline ? 'cp-pagebreak cp-pagebreak-inline' : 'cp-pagebreak'
            el.style.height = `${b.height}px`
            el.setAttribute('contenteditable', 'false')
            // (A class for it: `:has` isn't looked at again for paper.)
            if (b.foot) { el.classList.add('with-notes'); el.append(...b.foot.map(footBox)) } else el.setAttribute('aria-hidden', 'true')
            if (b.end) el.classList.add('cp-pagebreak-end')
            return el
          }, { side: b.end ? 1 : -1, key: `pb:${b.end ? 'e' : b.inline ? 'i' : 'b'}:${b.pos}:${Math.round(b.height * 2)}:${b.foot ? JSON.stringify(b.foot) : ''}`, ignoreSelection: true })))
        }
      },
      view (view) {
        let frame = 0
        // How tall a note is, written across the page.
        const ruler = document.createElement('div')
        ruler.className = 'cp-foot cp-foot-ruler'
        ruler.setAttribute('aria-hidden', 'true')
        const heights = new Map()
        const tallOf = (note, width, zoom) => {
          const key = `${width}|${note.n > 99 ? 3 : note.n > 9 ? 2 : 1}|${note.text}`
          if (!heights.has(key)) {
            if (heights.size > 2000) heights.clear()
            if (!ruler.isConnected) view.dom.parentNode?.append(ruler)
            ruler.style.width = `${width}px`
            ruler.replaceChildren(noteLine(note))
            heights.set(key, ruler.firstChild.getBoundingClientRect().height / zoom)
          }
          return heights.get(key)
        }
        const measure = () => {
          frame = 0
          if (view.isDestroyed) return
          const geo = pageGeometry(ext.options.getSetup())
          const zoom = ext.options.getZoom() || 1
          if (geo.columns > 1) {
            // (Pages are rows of columns: as many as there are is how tall it is.)
            if (paginationKey.getState(view.state).breaks.length) view.dispatch(view.state.tr.setMeta(paginationKey, { breaks: [] }).setMeta('addToHistory', false))
            const tall = view.dom.getBoundingClientRect().height / zoom - geo.margins.top - geo.margins.bottom
            const pages = Math.max(1, Math.round((tall + geo.height + geo.gap - geo.contentHeight) / (geo.height + geo.gap)))
            ext.storage.pages = pages
            ext.options.onLayout({ pages, geometry: geo })
            return
          }

          // Measure the natural layout: hide every spacer for the duration.
          const spacers = [...view.dom.querySelectorAll('.cp-pagebreak')]
          for (const s of spacers) s.style.display = 'none'
          const base = view.dom.getBoundingClientRect().top / zoom + geo.margins.top
          const toLocal = (y) => y / zoom - base
          const units = []
          const noteAt = [] // each footnote: { n, text, pos, y, tall }
          view.state.doc.descendants((node, pos) => {
            if (node.type.name !== 'footnote') return true
            const r = view.nodeDOM(pos)?.getBoundingClientRect?.()
            const note = { n: noteAt.length + 1, text: node.attrs.text || '', pos }
            // (Never so many that a page has no room for its words.)
            noteAt.push({ ...note, y: r ? toLocal((r.top + r.bottom) / 2) : 0, tall: Math.min(tallOf(note, geo.pageWidth, zoom), geo.contentHeight * 0.6) })
            return false
          })
          view.state.doc.forEach((node, offset) => {
            const dom = view.nodeDOM(offset)
            if (!(dom instanceof HTMLElement)) return
            // Lists move item by item, so long lists can span pages.
            if (['bulletList', 'orderedList', 'taskList'].includes(node.type.name) && node.childCount > 1) {
              node.forEach((child, childOffset, index) => {
                const pos = offset + 1 + childOffset
                const li = view.nodeDOM(pos)
                if (!(li instanceof HTMLElement)) return
                const r = li.getBoundingClientRect()
                // A break before the first item goes before the whole list.
                const top = index === 0 ? toLocal(dom.getBoundingClientRect().top) : toLocal(r.top)
                units.push({ pos: index === 0 ? offset : pos, top, bottom: toLocal(r.bottom) })
              })
              return
            }
            const r = dom.getBoundingClientRect()
            const unit = { pos: offset, node, top: toLocal(r.top), bottom: toLocal(r.bottom), forced: node.type.name === 'pageBreak' }
            if (SPLITTABLE.has(node.type.name) && node.textContent.length) {
              const lines = lineBoxes(dom, toLocal)
              if (lines.length > 1) unit.lines = lines
            }
            units.push(unit)
          })

          // Which piece, and which line of it, each note is in.
          let at = 0
          for (const note of noteAt) {
            while (at < units.length - 1 && units[at + 1].pos <= note.pos) at++
            const u = units[at]
            note.unit = at
            if (u.lines) { note.line = Math.max(0, u.lines.findLastIndex((l) => l.top <= note.y)); u.lines[note.line].foot = (u.lines[note.line].foot || 0) + note.tall } else u.foot = (u.foot || 0) + note.tall
          }

          const { breaks, pages } = computeBreaks(units, geo)
          const foot = footOf(noteAt, breaks, geo)
          // Turn line breaks into document positions while still measuring
          // the natural layout.
          const resolved = breaks.map((b) => {
            const u = units[b.unit]
            if (b.line == null) return { pos: u.pos, height: b.height, inline: false }
            return { pos: lineStartPos(view, u.pos, u.node, u.lines[b.line].top, toLocal), height: b.height, inline: true }
          })
          if (foot.size) {
            const end = view.state.doc.content.size
            const bottom = units.length ? Math.max(...units.map((u) => u.bottom)) : 0
            resolved.push({ pos: end, height: 0, inline: false, end: true })
            let shift = 0
            // Each page's notes are in the first spacer after it, measured from there.
            const tops = breaks.map((b) => { const top = (b.line == null ? units[b.unit].top : units[b.unit].lines[b.line].top) + shift; shift += b.height; return top })
            const pageOf = (i) => (i < breaks.length ? Math.round((tops[i] + breaks[i].height) / (geo.height + geo.gap)) - 1 : Infinity)
            for (const [page, f] of foot) {
              const i = resolved.findIndex((_b, j) => pageOf(j) >= page)
              const b = resolved[i]
              const from = b.end ? bottom + shift : tops[i]
              const el = b.inline ? view.nodeDOM(units[breaks[i].unit].pos) : null
              const left = el ? view.dom.getBoundingClientRect().left / zoom + geo.margins.left - (el.getBoundingClientRect().left / zoom) : 0
              ;(b.foot ??= []).push({ top: Math.round((page * (geo.height + geo.gap) + geo.contentHeight - f.tall - from) * 2) / 2, left: Math.round(left * 2) / 2, width: geo.pageWidth, notes: f.notes.map(({ n, text, pos }) => ({ n, text, pos })) })
            }
          }
          for (const s of spacers) s.style.display = ''

          const current = paginationKey.getState(view.state).breaks
          if (!sameBreaks(current, resolved)) {
            view.dispatch(view.state.tr.setMeta(paginationKey, { breaks: resolved }).setMeta('addToHistory', false))
          }
          ext.storage.pages = pages
          ext.options.onLayout({ pages, geometry: geo })
        }
        const schedule = () => { if (!frame) frame = requestAnimationFrame(measure) }
        ext.storage.refresh = schedule
        const resize = new ResizeObserver(schedule)
        resize.observe(view.dom)
        // Images change height when they finish loading; fonts too.
        const onLoad = (e) => { if (e.target instanceof HTMLImageElement) schedule() }
        view.dom.addEventListener('load', onLoad, true)
        document.fonts?.addEventListener?.('loadingdone', schedule)
        schedule()
        return {
          update (v, prev) { if (!v.state.doc.eq(prev.doc)) schedule() },
          destroy () {
            resize.disconnect()
            ruler.remove()
            view.dom.removeEventListener('load', onLoad, true)
            document.fonts?.removeEventListener?.('loadingdone', schedule)
            if (frame) cancelAnimationFrame(frame)
          }
        }
      }
    })]
  }
})
