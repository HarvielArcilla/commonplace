// LaTeX beside its pages: its words and maths drawn as you type (rendered.js)
// until it's typeset, then the real pages, made by the TeX on this computer
// (src/tex) and made again a moment after each change. Double-click a page
// to go to its line; a mistake goes to its place in the text.

import { el, toast, cleanError } from './ui.js'
import { cp } from './state.js'
import { renderedPane } from './rendered.js'
import { mountPdf } from './pdf-view.js'

const AFTER_MS = 1000

// getText(): the document now. goTo({ file, line }): file null is this one.
export function typesetPane ({ docId, name, getText, goTo, onState = () => {} }) {
  const sketch = renderedPane(getText, name, name)
  const pages = el('div', { class: 'tex-pages' })
  const says = el('ul', { class: 'tex-says', 'aria-label': 'What TeX said' })
  const by = el('span', {})
  const save = el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => cp.texSave(docId).then((saved) => saved && toast(`Saved ${saved}`)).catch((err) => toast(cleanError(err))) }, 'Save the PDF…')
  const foot = el('footer', { class: 'tex-foot' }, by, save)
  const frame = el('div', { class: 'page-frame tex-pane' }, sketch.frame)
  let on = false
  let busy = false
  let again = false
  let timer = 0
  let viewer = null
  let gone = false

  const line = (m, cls) => el('li', { class: cls }, el('button', { type: 'button', disabled: m.line == null && !m.file, onclick: () => goTo({ file: m.file, line: m.line || 1 }) },
    el('span', { class: 'tex-line' }, m.file ? `${m.file}${m.line ? `, ${m.line}` : ''}` : m.line ? `Line ${m.line}` : ''), m.says))

  async function typeset () {
    clearTimeout(timer)
    if (busy) { again = true; return }
    busy = true
    onState({ busy, on })
    try {
      const r = await cp.texRun(docId, getText(), name)
      if (gone || !r) return
      on = true
      says.replaceChildren(...r.mistakes.map((m) => line(m, 'tex-mistake')), ...r.warnings.map((w) => line(w, 'tex-warning')))
      says.hidden = !r.mistakes.length && !r.warnings.length
      by.textContent = `${r.pdf ? `Typeset by ${r.with}${r.root ? `, as part of ${r.root}` : ''}` : pages.isConnected && viewer ? 'Showing the pages as they last came out' : 'No pages came out'}${r.mistakes.length ? `, ${r.mistakes.length} mistake${r.mistakes.length === 1 ? '' : 's'}` : ''}`
      save.hidden = !r.pdf && !viewer
      if (r.pdf) {
        // (The new pages take the old ones' place once they're there, where
        // you were in them.)
        const at = viewer?.place() || null
        const holder = el('div', { class: 'tex-holder' })
        const old = viewer
        pages.append(holder)
        const next = mountPdf({ parent: holder, data: r.pdf, at, onPoint: async (p) => { const to = await cp.texLine(docId, p); if (to) goTo(to) }, onReady: () => { old?.destroy(); for (const x of [...pages.children]) if (x !== holder) x.remove() } })
        viewer = next
      }
      frame.replaceChildren(pages, says, foot)
    } catch (err) {
      toast(cleanError(err), null, { timeout: 9000 })
    } finally {
      busy = false
      onState({ busy, on })
      if (again && !gone) { again = false; typeset() }
    }
  }

  return {
    frame,
    typeset,
    reload () { if (!on) { sketch.reload(); return } clearTimeout(timer); timer = setTimeout(typeset, AFTER_MS) },
    // Where a line of the text came out.
    async show (n) {
      if (!on) return
      const place = await cp.texPlace(docId, n)
      if (place) viewer?.point(place); else toast('This line isn’t on a page.')
    },
    get on () { return on },
    destroy () { gone = true; clearTimeout(timer); viewer?.destroy(); if (on || busy) cp.texClose(docId) }
  }
}
