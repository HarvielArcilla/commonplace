// A book's line along the top: contents, how it reads, where you are, and
// saving highlights out.

import { el, toast, cleanError, openMenu } from '../ui.js'
import { state, cp } from '../state.js'
import { THEMES } from './themes.js'
import { FONTS } from './book-style.js'

export function bookBar (v) {
  const b = v.book
  const s = v.bookState || {}
  return el('div', { class: 'file-bar-pdf book-bar' },
    el('button', { type: 'button', class: 'btn btn-quiet', 'aria-haspopup': 'menu', disabled: !b?.toc.length || null, onclick: (e) => contentsMenu(v, e.currentTarget) }, 'Contents'),
    el('button', { type: 'button', class: 'btn btn-quiet book-aa', 'aria-haspopup': 'dialog', title: 'How the book reads', onclick: (e) => readingPanel(v, e.currentTarget) }, 'Aa'),
    el('span', { class: 'pdf-at book-at' }, [s.chapter, s.percent != null ? `${Math.round(s.percent * 100)}%` : ''].filter(Boolean).join(' · ')),
    el('button', { type: 'button', class: 'btn btn-quiet', 'aria-haspopup': 'menu', onclick: (e) => openMenu(e.currentTarget, [
      { label: 'Save highlights as Markdown…', onSelect: () => exportHighlights(v, 'md') },
      { label: 'Save highlights as Web Annotations…', hint: 'W3C JSON-LD, for annotation tools', onSelect: () => exportHighlights(v, 'json') }
    ], { label: 'Highlights' }) }, 'Highlights'))
}

function contentsMenu (v, anchor) {
  openMenu(anchor, v.book.toc.slice(0, 200).map((t) => ({
    label: `${'  '.repeat(Math.min(3, t.depth))}${t.label || 'Untitled'}`,
    checked: v.bookState?.chapter === t.label,
    onSelect: () => v.book.goTo(t.href)
  })), { label: 'Contents' })
}

// How the book reads: kept on this computer, for every book.
function readingPanel (v, anchor) {
  document.querySelector('.book-reading')?.remove()
  const set = (patch) => { v.book.setSettings(patch); draw() }
  const panel = el('div', { class: 'book-reading', role: 'dialog', 'aria-label': 'How the book reads' })
  const range = (label, key, min, max, step, fmt = (x) => x) => el('label', { class: 'book-range' },
    el('span', {}, label), el('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(v.book.settings[key]), oninput: (e) => { e.target.nextSibling.textContent = fmt(Number(e.target.value)) }, onchange: (e) => set({ [key]: Number(e.target.value) }) }), el('output', {}, fmt(v.book.settings[key])))
  const seg = (label, key, options) => el('div', { class: 'book-seg' }, el('span', {}, label), el('div', { class: 'seg' }, ...options.map(([value, name]) => el('button', { type: 'button', 'aria-pressed': String(v.book.settings[key] === value), onclick: () => set({ [key]: value }) }, name))))
  function draw () {
    const now = v.book.settings
    panel.replaceChildren(
      el('div', { class: 'book-themes', role: 'radiogroup', 'aria-label': 'Colours' }, ...THEMES.map((t) => el('button', {
        type: 'button', role: 'radio', 'aria-checked': String(now.theme === t.id), title: t.name, 'aria-label': t.name,
        class: 'book-theme', style: `--bg:${t.bg};--fg:${t.fg}`, onclick: () => set({ theme: t.id })
      }, 'A'))),
      el('label', { class: 'book-range' }, el('span', {}, 'Face'), el('select', { onchange: (e) => set({ font: e.target.value }) }, ...FONTS.map((f) => el('option', { value: f.id, selected: now.font === f.id || null }, f.name)))),
      range('Size', 'fontSize', 12, 34, 1, (x) => `${x}px`),
      range('Lines', 'lineHeight', 1.1, 2.2, 0.05, (x) => x.toFixed(2)),
      range('Line length', 'lineLength', 40, 130, 2, (x) => (x >= 130 ? 'Any' : `${x} letters`)),
      range('Margins', 'marginH', 16, 160, 4, (x) => `${x}px`),
      seg('Turn', 'flow', [['paginated', 'Pages'], ['scrolled', 'Scroll']]),
      seg('Pages', 'spread', [['auto', 'Two when they fit'], ['none', 'One']]),
      seg('Book’s styles', 'publisherStyles', [['respect', 'Keep'], ['mix', 'Mix'], ['override', 'Mine']]),
      el('p', { class: 'fineprint-plain' }, 'Just for you, on this computer, for every book.'))
  }
  draw()
  document.body.append(panel)
  const r = anchor.getBoundingClientRect()
  panel.style.top = `${r.bottom + 6}px`
  panel.style.left = `${Math.max(8, Math.min(window.innerWidth - panel.offsetWidth - 8, r.left))}px`
  const away = (e) => { if (!panel.contains(e.target) && e.target !== anchor) { panel.remove(); document.removeEventListener('pointerdown', away) } }
  setTimeout(() => document.addEventListener('pointerdown', away), 0)
}

async function exportHighlights (v, format) {
  const f = state.files.find((x) => x.docId === v.o.docId)
  const title = v.book.meta.title || f?.title || 'Book'
  const nameOf = (userId) => (userId === state.me.userId ? state.me.name : f?.members?.find((m) => m.userId === userId)?.name) || 'Someone'
  const { shared, mine } = v.bookNotes.all()
  const all = [
    ...shared.map((t) => ({ cfi: t.anchor.cfi, chapter: t.anchor.chapter || v.book.chapterAt(t.anchor.cfi), quote: t.quote, at: t.at, by: nameOf(t.userId), text: t.messages.filter((m) => m.text).map((m) => (t.messages.length > 1 ? `${nameOf(m.userId)}: ${m.text}` : m.text)).join('\n') })),
    ...mine.map((m) => ({ cfi: m.anchor.cfi, chapter: m.anchor.chapter || v.book.chapterAt(m.anchor.cfi), quote: m.quote, at: m.at, by: state.me.name, text: m.text || '', mine: true }))
  ].sort((a, b) => v.book.compare(a.cfi, b.cfi))
  if (!all.length) { toast('There are no highlights to save yet.'); return }
  let content
  if (format === 'md') {
    const out = [`# ${title}`, v.book.meta.creator ? `*${v.book.meta.creator}*` : '', '']
    let chapter = null
    for (const h of all) {
      if (h.chapter !== chapter) { out.push(`## ${h.chapter || 'Untitled section'}`, ''); chapter = h.chapter }
      out.push(...h.quote.split('\n').map((l) => `> ${l}`), '')
      if (h.text) out.push(h.text, '')
      out.push(`— ${h.by}${h.mine ? ' (private)' : ''}, ${new Date(h.at).toLocaleDateString()}`, '')
    }
    content = out.join('\n')
  } else {
    content = JSON.stringify({
      '@context': 'http://www.w3.org/ns/anno.jsonld',
      type: 'AnnotationCollection',
      label: `Highlights: ${title}`,
      total: all.length,
      first: {
        type: 'AnnotationPage',
        items: all.map((h, i) => ({
          id: `urn:commonplace:${v.o.docId}:${i + 1}`,
          type: 'Annotation',
          motivation: h.text ? 'commenting' : 'highlighting',
          created: new Date(h.at).toISOString(),
          creator: { type: 'Person', name: h.by },
          ...(h.text ? { body: { type: 'TextualBody', value: h.text, format: 'text/plain' } } : {}),
          target: {
            source: f?.upload?.name || `${title}.epub`,
            selector: [
              { type: 'FragmentSelector', conformsTo: 'http://www.idpf.org/epub/linking/cfi/epub-cfi.html', value: h.cfi.replace(/^epubcfi\((.*)\)$/, '$1') },
              { type: 'TextQuoteSelector', exact: h.quote }
            ]
          }
        }))
      }
    }, null, 2)
  }
  try {
    const saved = await cp.saveText(`${title.replace(/[\\/:*?"<>|]+/g, '').slice(0, 80)} highlights.${format === 'md' ? 'md' : 'jsonld'}`, content)
    if (saved) toast(`Saved ${saved}`)
  } catch (err) { toast(cleanError(err)) }
}
