// A PDF on this computer, worked on where it is: highlights and notes are
// written into the file itself, as the kind every PDF reader shows, and
// its pages, forms and signature are changed in place. What it was before
// is in its earlier versions.

import { $t } from '@commonplace/words'
import { mountPdf, MARK_COLORS } from './pdf-view.js'
import { pdfToolsButton } from './pdf-tools-view.js'
import { el, toast, cleanError } from './ui.js'
import { cp } from './state.js'

export function mountLocalPdf ({ stage, info, target, near, made }) {
  const v = { o: { docId: target, local: true, name: info.name }, viewer: null, near, made, marks: [], bar: null, pop: null, gone: false, work: Promise.resolve() }
  const level = el('button', { type: 'button', class: 'btn btn-quiet pdf-zoom-level', title: $t('Fit page width'), onclick: () => v.viewer?.fitWidth() }, $t('Fit'))
  const page = el('span', { class: 'pdf-at' })
  const tools = el('div', { class: 'file-bar-pdf' },
    el('button', { type: 'button', class: 'btn btn-quiet pdf-zoom', 'aria-label': $t('Zoom out'), onclick: () => v.viewer?.zoomOut() }, '−'), level,
    el('button', { type: 'button', class: 'btn btn-quiet pdf-zoom', 'aria-label': $t('Zoom in'), onclick: () => v.viewer?.zoomIn() }, '+'), page, pdfToolsButton(v))

  const hide = () => { v.bar?.remove(); v.pop?.remove(); v.bar = v.pop = null }
  const put = (box, r) => {
    document.body.append(box)
    box.style.left = `${Math.max(8, Math.min(window.innerWidth - box.offsetWidth - 8, r.left + (r.width || 0) / 2 - box.offsetWidth / 2))}px`
    box.style.top = `${Math.max(8, Math.min(window.innerHeight - box.offsetHeight - 8, r.bottom + 8))}px`
  }

  const loadMarks = async () => {
    try { v.marks = await cp.pdfHighlights(target) } catch { v.marks = [] }
    v.viewer?.setMarks(v.marks.map((m, i) => ({ id: String(i), page: m.page, rects: m.rects, color: m.color, inFile: true })))
  }

  // The file is read as its pages come into view, so once it changes it's
  // opened again, at the same place, and swapped in when it's ready.
  const open = () => {
    const at = v.viewer?.place() || null
    const [was, wasHolder] = [v.viewer, v.holder]
    const holder = el('div', { class: 'file-stage-pdf' })
    if (was) holder.classList.add('pdf-next')
    stage.append(holder)
    v.holder = holder
    v.viewer = mountPdf({
      parent: holder,
      src: `${info.src}?${Date.now()}`,
      at,
      onState: (s) => { page.textContent = $t('{page} of {pages}', { page: s.page, pages: s.pages }); level.textContent = s.zoom ? `${Math.round(s.zoom * 72 / 96 * 100)}%` : $t('Fit') },
      onMarkClick: (id, e) => openMark(Number(id), e),
      onReady: () => { was?.destroy(); wasHolder?.remove(); holder.classList.remove('pdf-next'); loadMarks() },
      onError: () => holder.replaceChildren(el('p', { class: 'file-note' }, $t('This PDF couldn’t be displayed. Open it in another app.')))
    })
    holder.addEventListener('mouseup', () => setTimeout(onSelect, 0))
    holder.addEventListener('scroll', hide, true)
  }
  v.after = open

  // One change at a time, each on top of the last.
  const change = (fn) => {
    hide()
    v.work = v.work.then(async () => { try { await fn(); if (!v.gone) open() } catch (err) { toast(cleanError(err)) } })
    return v.work
  }

  const onSelect = () => {
    hide()
    const place = v.viewer?.selection()
    if (!place) return
    const rect = window.getSelection().getRangeAt(0).getBoundingClientRect()
    const mark = (color, then) => change(async () => {
      const rects = await v.viewer.pdfRects(place)
      window.getSelection()?.removeAllRanges()
      if (rects.length) await cp.pdfHighlight(target, { page: place.page, rects, color, text: then || '' })
    })
    v.bar = el('div', { class: 'pdf-mark-bar', role: 'toolbar', 'aria-label': $t('Highlight') },
      ...MARK_COLORS.map((color) => el('button', { type: 'button', class: 'swatch', style: `--mark:var(--mark-${color})`, 'aria-label': $t('Highlight in {color}', { color }), onmousedown: (e) => e.preventDefault(), onclick: () => mark(color) })),
      el('button', { type: 'button', class: 'btn btn-quiet', onmousedown: (e) => e.preventDefault(), onclick: () => { hide(); note({ quote: place.text, rect, save: (text, color) => mark(color, text) }) } }, $t('Note')))
    put(v.bar, { left: rect.left, width: rect.width, bottom: rect.top > 60 ? rect.top - 52 : rect.bottom })
  }

  // A note being written: on words just selected, or a highlight there.
  const note = ({ quote = '', text = '', by = '', color = 'yellow', rect, save, remove = null }) => {
    let pick = color
    const area = el('textarea', { rows: '3', placeholder: $t('Add a note'), 'aria-label': $t('Note') })
    area.value = text
    const swatches = MARK_COLORS.map((c) => el('button', { type: 'button', class: `swatch${c === pick ? ' on' : ''}`, style: `--mark:var(--mark-${c})`, 'aria-label': $t('Change to {c}', { c }), onclick: () => { pick = c; swatches.forEach((s, i) => s.classList.toggle('on', MARK_COLORS[i] === c)) } }))
    v.pop = el('div', { class: 'pdf-note-pop', role: 'dialog', 'aria-label': $t('Note') },
      quote ? el('p', { class: 'pdf-note-quote' }, `“${quote}”`) : null,
      by ? el('p', { class: 'fineprint-plain' }, by) : null,
      area,
      el('div', { class: 'pdf-note-actions' }, ...swatches,
        remove ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: remove }, $t('Delete')) : null,
        el('button', { type: 'button', class: 'btn btn-quiet', onclick: hide }, $t('Cancel')),
        el('button', { type: 'button', class: 'btn', onclick: () => save(area.value.trim(), pick) }, $t('Save'))))
    put(v.pop, rect)
    area.focus()
  }

  const openMark = (i, e) => {
    const m = v.marks[i]
    if (!m) return
    hide()
    const which = { page: m.page, index: m.index }
    note({
      text: m.text,
      by: m.author,
      color: m.color,
      rect: { left: e.clientX, width: 0, bottom: e.clientY },
      save: (text, color) => (text === m.text && color === m.color ? hide() : change(() => cp.pdfChangeHighlight(target, which, { text, color }))),
      remove: () => change(() => cp.pdfChangeHighlight(target, which, null))
    })
  }

  const onKey = (e) => { if (e.key === 'Escape') hide() }
  document.addEventListener('keydown', onKey)
  open()
  return { foot: [tools], destroy () { v.gone = true; hide(); document.removeEventListener('keydown', onKey); v.viewer?.destroy() } }
}
