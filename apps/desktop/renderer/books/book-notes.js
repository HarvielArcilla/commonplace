// Highlights, notes and bookmarks in a book. Highlights are for everyone or
// just for me (as on PDFs: see pdf-notes.js): shared ones are comment threads
// anchored to a place in the book ({ kind: 'epub', cfi, color, style });
// private ones, and bookmarks ({ kind: 'bookmark', cfi }), live in my notes in
// My Drive, as does where I am in the book.

import { $t, within } from '@commonplace/words'
import { addThread, readThreads } from '@commonplace/core/threads'
import { el, toast, cleanError } from '../ui.js'
import { state, cp, can } from '../state.js'
import { showThread, newComment } from '../comments-view.js'
import { saveHighlights } from './book-export.js'
import { HIGHLIGHT_COLORS, HIGHLIGHT_STYLES, colorHex } from './themes.js'

const MODE_KEY = 'commonplace.books.private'

export function bookNotes (o) {
  const n = { o, book: null, shared: [], mine: [], bookmarks: [], pop: null, private: false, find: () => {}, redraw: () => {} }
  try { n.private = localStorage.getItem(MODE_KEY) === '1' } catch {}
  const file = () => state.files.find((f) => f.docId === o.docId)
  const canShare = () => can(file(), 'comment')
  const mineOnly = () => n.private || !canShare()

  const show = () => {
    o.refreshMargin?.()
    n.book?.setMarks([
      ...n.shared.map((t) => ({ id: `t:${t.id}`, cfi: t.anchor.cfi, color: t.anchor.color, style: t.anchor.style })),
      ...n.mine.map((m) => ({ id: `n:${m.id}`, cfi: m.anchor.cfi, color: m.color, style: m.style, mine: true }))
    ])
  }
  const loadMine = async () => {
    const all = await cp.myNotes(o.docId).catch(() => [])
    const of = (kind) => all.filter((m) => m.anchor?.kind === kind && m.anchor.cfi)
    n.mine = of('epub')
    n.bookmarks = of('bookmark').sort((a, b) => n.book?.compare(a.anchor.cfi, b.anchor.cfi) || 0)
    show()
    n.redraw()
  }
  const off = cp.onMyNotes?.((fileId) => { if (fileId === o.docId) loadMine() })

  const hide = () => { n.pop?.remove(); n.pop = null }
  const onDoc = (e) => { if (n.pop && !n.pop.contains(e.target)) hide() }
  document.addEventListener('pointerdown', onDoc)

  const place = (rect) => placeOver(n.pop, rect)

  const save = async (sel, color, style) => {
    const s = n.book.settings.values
    color ||= s.highlightColor
    style ||= s.highlightStyle
    n.book.settings.set({ highlightColor: color, highlightStyle: style })
    sel.clear()
    hide()
    const chapter = n.book.chapterAt(sel.cfi)
    try {
      if (mineOnly()) {
        const id = await cp.addMyNote(o.docId, { anchor: { kind: 'epub', cfi: sel.cfi, chapter }, color, style, quote: sel.text })
        await loadMine()
        return { mine: true, id }
      }
      return { mine: false, id: addThread(o.ydoc, { quote: sel.text.slice(0, 300), anchor: { kind: 'epub', cfi: sel.cfi, color, style, chapter }, userId: state.me.userId, text: '' }) }
    } catch (err) { toast(cleanError(err)) }
  }

  // The bar over a selection: colors, styles, a note, whose it is, and what
  // else can be done with the words.
  const onSelect = (sel) => {
    hide()
    const shared = canShare()
    n.pop = el('div', { class: 'book-pop', role: 'toolbar', 'aria-label': $t('Highlight') },
      el('div', { class: 'book-pop-row' }, ...HIGHLIGHT_COLORS.map((c) => el('button', {
        type: 'button', class: 'swatch', style: `--mark:${c.hex}`, 'aria-label': $t('Highlight in {name}', { name: within(c.name) }), title: c.name,
        onmousedown: (e) => e.preventDefault(), onclick: () => save(sel, c.id, null)
      }))),
      el('div', { class: 'book-pop-row' }, ...HIGHLIGHT_STYLES.map((st) => el('button', {
        type: 'button', class: `style-btn st-${st.id}`, style: `--mark:${colorHex(n.book.settings.values.highlightColor)}`, title: st.name, 'aria-label': st.name,
        onmousedown: (e) => e.preventDefault(), onclick: () => save(sel, null, st.id)
      }, el('span', {}, $t('Ab'))))),
      el('div', { class: 'book-pop-row book-pop-actions' },
        shared ? el('button', {
          type: 'button', class: `btn btn-quiet book-who${n.private ? ' on' : ''}`, 'aria-pressed': String(n.private),
          title: n.private ? $t('New highlights are visible only to you') : $t('New highlights are visible to everyone with the book'),
          onmousedown: (e) => e.preventDefault(),
          onclick: (e) => { n.private = !n.private; try { localStorage.setItem(MODE_KEY, n.private ? '1' : '0') } catch {} e.currentTarget.classList.toggle('on', n.private); e.currentTarget.textContent = n.private ? $t('Only me') : $t('Everyone') }
        }, n.private ? $t('Only me') : $t('Everyone')) : el('span', { class: 'fineprint-plain' }, $t('Only visible to you')),
        shared ? el('button', { type: 'button', class: 'btn btn-quiet', onmousedown: (e) => e.preventDefault(), onclick: () => { hide(); n.pendingComment = sel; newComment() } }, $t('Comment')) : null,
        el('button', { type: 'button', class: 'btn btn-quiet', onmousedown: (e) => e.preventDefault(), onclick: async () => { const r = await save(sel, null, null); if (r?.mine) openMine(r.id, sel.rect) } }, $t('Note')),
        el('button', { type: 'button', class: 'btn btn-quiet', onmousedown: (e) => e.preventDefault(), onclick: () => { cp.copyText(cite(sel.text)); toast($t('Copied with citation')); hide() } }, $t('Cite'))),
      withWords(n.book, sel.text, { find: n.find, done: hide }))
    place(sel.rect)
  }

  const cite = (text) => {
    const meta = n.book.meta
    return `“${text}”\n— ${meta.creator ? `${meta.creator}, ` : ''}${meta.title || file()?.title || ''}`
  }

  // One of my own: its color, style, note, or deleting or sharing it.
  const openMine = (id, rect) => {
    hide()
    const m = n.mine.find((x) => x.id === id)
    if (!m) return
    const text = el('textarea', { rows: '3', placeholder: $t('Private note'), 'aria-label': $t('Note') })
    text.value = m.text || ''
    const keep = () => { if (text.value !== (m.text || '')) cp.updateMyNote(o.docId, id, { text: text.value }).catch((err) => toast(cleanError(err))) }
    n.pop = el('div', { class: 'book-pop book-note', role: 'dialog', 'aria-label': $t('Your highlight') },
      el('p', { class: 'pdf-note-quote' }, `“${m.quote}”`),
      el('div', { class: 'book-pop-row' }, ...HIGHLIGHT_COLORS.map((c) => el('button', { type: 'button', class: `swatch${m.color === c.id ? ' on' : ''}`, style: `--mark:${c.hex}`, 'aria-label': $t('Change to {name}', { name: within(c.name) }), onclick: () => cp.updateMyNote(o.docId, id, { color: c.id }).then(loadMine) }))),
      el('div', { class: 'book-pop-row' }, ...HIGHLIGHT_STYLES.map((st) => el('button', { type: 'button', class: `style-btn st-${st.id}${(m.style || 'highlight') === st.id ? ' on' : ''}`, style: `--mark:${colorHex(m.color)}`, title: st.name, 'aria-label': st.name, onclick: () => cp.updateMyNote(o.docId, id, { style: st.id }).then(loadMine) }, el('span', {}, $t('Ab'))))),
      el('p', { class: 'fineprint-plain' }, $t('Visible only to you, on each of your computers.')),
      text,
      el('div', { class: 'pdf-note-actions' },
        canShare() ? el('button', {
          type: 'button', class: 'btn btn-quiet', title: $t('Visible to everyone with the book, as a comment'),
          onclick: async () => {
            keep()
            addThread(o.ydoc, { quote: m.quote.slice(0, 300), anchor: { kind: 'epub', cfi: m.anchor.cfi, color: m.color, style: m.style || 'highlight', chapter: m.anchor.chapter || '' }, userId: state.me.userId, text: text.value.trim() })
            await cp.removeMyNote(o.docId, id)
            hide()
            toast($t('Shared with everyone who has the book'))
          }
        }, $t('Share')) : null,
        el('button', { type: 'button', class: 'btn btn-quiet', onclick: async () => { await cp.removeMyNote(o.docId, id); hide() } }, $t('Delete')),
        el('button', { type: 'button', class: 'btn', onclick: () => { keep(); hide() } }, $t('Done'))))
    text.addEventListener('blur', keep)
    place(rect)
    text.focus()
  }

  const made = {
    attach (book, { find, redraw }) { Object.assign(n, { book, find, redraw }); loadMine() },
    onSelect,
    click (id, rect) {
      if (id?.startsWith('t:')) showThread(id.slice(2))
      else if (id?.startsWith('n:')) openMine(id.slice(2), rect)
    },
    bookmarks: () => n.bookmarks,
    async bookmark ({ cfi, chapter, text }) { await cp.addMyNote(o.docId, { anchor: { kind: 'bookmark', cfi, chapter }, quote: text }); await loadMine() },
    async unmark (ids) { for (const id of ids) await cp.removeMyNote(o.docId, id); await loadMine() },
    exports: () => [['md', $t('Save highlights as Markdown…')], ['json', $t('Save highlights for other tools…'), $t('Web Annotations')]].map(([format, label, hint]) => ({ label, hint, onSelect: () => saveHighlights({ book: n.book, docId: o.docId, notes: made.all(), format }) })),
    // Everything highlighted.
    all () {
      const shared = readThreads(o.ydoc).filter((t) => t.anchor?.kind === 'epub' && t.anchor.cfi)
      return { shared, mine: n.mine }
    },
    // A highlight, to go to: it's shown, and its note or comment opened.
    go (id) {
      const t = id.startsWith('t:') ? n.shared.find((x) => x.id === id.slice(2)) : null
      const m = id.startsWith('n:') ? n.mine.find((x) => x.id === id.slice(2)) : null
      const cfi = (t || m)?.anchor.cfi
      if (cfi) n.book?.reveal(cfi)
    },
    comments: {
      current () {
        const sel = n.pendingComment
        n.pendingComment = null
        return sel ? { anchor: { kind: 'epub', cfi: sel.cfi, color: n.book.settings.values.highlightColor, style: n.book.settings.values.highlightStyle, chapter: n.book.chapterAt(sel.cfi) }, label: sel.text.slice(0, 300) } : null
      },
      label: (a, t) => (a?.kind === 'epub' ? $t('{hasChapter, select, true {{chapter}: } other {}}{hasQuote, select, true {“{quote}”} other {In the book}}', { chapter: a.chapter ? a.chapter : '', hasChapter: Boolean(a.chapter), quote: (t?.quote) ? t.quote : '', hasQuote: Boolean(t?.quote) }) : $t('This book')),
      reveal: (a) => { if (a?.kind === 'epub' && a.cfi) n.book?.reveal(a.cfi) },
      mark (threads) {
        n.shared = threads.filter((t) => t.anchor?.kind === 'epub' && t.anchor.cfi)
        show()
      }
    },
    destroy () {
      hide()
      off?.()
      document.removeEventListener('pointerdown', onDoc)
    }
  }
  return made
}

// Over some words, or under them where there's no room.
export function placeOver (pop, rect) {
  document.body.append(pop)
  const { offsetWidth: w, offsetHeight: h } = pop
  const top = rect.top - h - 10
  pop.style.top = `${Math.min(window.innerHeight - h - 8, top < 56 ? rect.bottom + 10 : top)}px`
  pop.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, rect.left + rect.width / 2 - w / 2))}px`
}

// What else can be done with some words: finding them again, hearing them,
// looking them up (in the browser, only when asked).
export function withWords (book, text, { find, done }) {
  const does = (label, title, run) => el('button', { type: 'button', class: 'btn btn-quiet', title, onmousedown: (e) => e.preventDefault(), onclick: () => { run(); done() } }, label)
  return el('div', { class: 'book-pop-row book-pop-actions' },
    does($t('Copy'), $t('Copy the selected text'), () => cp.copyText(text)),
    does($t('Find'), $t('Find in the book'), () => find(text.slice(0, 200))),
    does($t('Read aloud'), $t('Read the selection aloud'), () => book.say(text.slice(0, 5000))),
    does($t('Define'), $t('Look up on Wiktionary, in your browser'), () => cp.openLink(`https://en.wiktionary.org/wiki/${encodeURIComponent(text.split(/\s+/).slice(0, 3).join(' ').toLowerCase())}`)),
    does($t('Wikipedia'), $t('Look up on Wikipedia, in your browser'), () => cp.openLink(`https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(text.slice(0, 200))}`)))
}
