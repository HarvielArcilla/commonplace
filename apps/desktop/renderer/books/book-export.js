// A book's highlights and notes, saved to a file: as Markdown to read, or as
// Web Annotations (W3C JSON-LD) for other tools.

import { toast, cleanError } from '../ui.js'
import { state, cp } from '../state.js'

// format: 'md' or 'json'. notes: { shared, mine } (book-notes.js).
export async function saveHighlights ({ book, docId, notes, format }) {
  const f = state.files.find((x) => x.docId === docId)
  const title = book.meta.title || f?.title || 'Book'
  const nameOf = (userId) => (userId === state.me.userId ? state.me.name : f?.members?.find((m) => m.userId === userId)?.name) || 'Someone'
  const { shared, mine } = notes
  const all = [
    ...shared.map((t) => ({ cfi: t.anchor.cfi, chapter: t.anchor.chapter || book.chapterAt(t.anchor.cfi), quote: t.quote, at: t.at, by: nameOf(t.userId), text: t.messages.filter((m) => m.text).map((m) => (t.messages.length > 1 ? `${nameOf(m.userId)}: ${m.text}` : m.text)).join('\n') })),
    ...mine.map((m) => ({ cfi: m.anchor.cfi, chapter: m.anchor.chapter || book.chapterAt(m.anchor.cfi), quote: m.quote, at: m.at, by: state.me.name, text: m.text || '', mine: true }))
  ].sort((a, b) => book.compare(a.cfi, b.cfi))
  if (!all.length) { toast('There are no highlights to save yet.'); return }
  let content
  if (format === 'md') {
    const out = [`# ${title}`, book.meta.creator ? `*${book.meta.creator}*` : '', '']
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
          id: `urn:commonplace:${docId}:${i + 1}`,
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
