// commonBooks, whole: the book, its line along the foot, "How it reads",
// finding, and the keys. The same for a book in the Drive (file-view.js) and
// one opened from a folder (local-file.js), which has no highlights or
// bookmarks, as there's nowhere of its own to keep them.

import { $t, locale } from '@commonplace/words'
import { el, toast, promptText, cleanError } from '../ui.js'
import { cp } from '../state.js'
import { icons } from '../icons.js'
import { paceOf } from '@commonplace/drive/reading'
import { mountBook } from './book-view.js'
import { bookBar } from './book-bar.js'
import { bookPanel } from './book-panel.js'
import { bookFind } from './book-find.js'
import { isDark, themeOf } from './themes.js'
import { minutes } from './book-length.js'
import { withWords, placeOver } from './book-notes.js'
import { showReading } from './reading-view.js'

const PLACES = 'commonplace.books.places' // (of books opened from folders)
const keptPlace = (name) => { try { return JSON.parse(localStorage.getItem(PLACES) || '{}')[name] || null } catch { return null } }
function keepPlace (name, cfi) {
  try {
    const all = JSON.parse(localStorage.getItem(PLACES) || '{}')
    delete all[name]
    localStorage.setItem(PLACES, JSON.stringify(Object.fromEntries([...Object.entries(all).slice(-199), [name, cfi]])))
  } catch {}
}

// name: what the book goes by here; title: what it's called. docId: its file
// in the Drive, or null. notes: bookNotes(), or null. at: where to open it.
export function bookReader ({ parent, src, convert = null, name, title = () => '', docId = null, notes = null, at = null, onState = () => {}, onError = () => {}, onFull = () => {} }) {
  let over = null // the panel open over the page: { kind, root, close }
  let rows = []
  const book = mountBook({
    parent,
    src,
    convert,
    book: name,
    at: at || (docId ? null : keptPlace(name)),
    onState (s) { bar.draw(s); if (!docId) keepPlace(name, s.cfi); onState(s) },
    onSelect: (sel) => (notes || plain).onSelect(sel),
    onMarkClick: (id, rect) => notes?.click(id, rect),
    onMenu: () => { if (over) over.close(); else show('settings') },
    onRead: (more) => cp.logReading(docId, { title: book.meta.title || title(), ...more }).catch(() => {}),
    onError
  })
  // (Nowhere to keep a highlight: just what can be done with the words.)
  let pop = null
  const away = (e) => { if (!pop?.contains(e?.target)) { pop?.remove(); pop = null } }
  const plain = { onSelect (sel) { away(); pop = el('div', { class: 'book-pop' }, withWords(book, sel.text, { find, done: away })); placeOver(pop, sel.rect) } }
  if (!notes) document.addEventListener('pointerdown', away)

  function show (kind) {
    const same = over?.kind === kind
    over?.close()
    if (same) return
    const made = (kind === 'settings' ? bookPanel : bookFind)(book, { onClose: () => { over = null; parent.querySelector('.book-view')?.focus({ preventScroll: true }) } })
    over = { kind, ...made }
    parent.append(made.root)
    if (kind === 'find') made.look()
  }
  const find = (phrase) => { if (over?.kind !== 'find') show('find'); over.look(phrase) }

  const marked = () => (notes?.bookmarks() || []).filter((m) => book.onPage(m.anchor.cfi))
  async function bookmark () {
    const here = marked()
    try {
      if (here.length) await notes.unmark(here.map((m) => m.id))
      else await notes.bookmark(book.here())
    } catch (err) { toast(cleanError(err)) }
    bar.draw()
  }
  async function goSomewhere () {
    const to = await promptText({ title: $t('Go to'), label: $t('Position, in percent'), value: String(Math.round((book.state?.percent || 0) * 100)), confirm: $t('Go') })
    const n = parseFloat(to)
    if (Number.isFinite(n) && !book.goToPercent(n / 100)) toast($t('Page numbers are still being calculated. Try again in a moment.'))
  }
  const set = (patch) => book.settings.set(patch)
  const values = () => book.settings.values
  const night = () => set({ customColors: null, theme: isDark(themeOf(values())) ? 'paper' : 'night' })
  const reading = () => showReading(values().goalMinutes)
  const byItself = () => { const on = book.byItself(); toast(!on ? $t('Stopped') : values().flow === 'paginated' ? $t('Turning a page every {autoTurnSeconds} seconds', { autoTurnSeconds: values().autoTurnSeconds }) : $t('Auto-scroll on')) }
  const faster = (by) => {
    if (values().flow === 'paginated') set({ autoTurnSeconds: Math.max(3, Math.min(300, values().autoTurnSeconds - by * 2)) })
    else set({ autoScrollSpeed: Math.max(5, Math.min(400, values().autoScrollSpeed + by * 5)) })
    toast(values().flow === 'paginated' ? $t('Turning a page every {autoTurnSeconds} seconds', { autoTurnSeconds: values().autoTurnSeconds }) : $t('{autoScrollSpeed} px per second', { autoScrollSpeed: values().autoScrollSpeed }))
  }

  const bar = bookBar(book, {
    settings: () => show('settings'),
    find: () => show('find'),
    bookmark: notes ? bookmark : null,
    marked: () => marked().length > 0,
    more: () => [
      { label: $t('Search…'), hint: 'G', onSelect: goSomewhere },
      { label: isDark(themeOf(values())) ? $t('Light') : $t('Dark'), hint: 'C', onSelect: night },
      { label: $t('Reading statistics…'), icon: icons.clock, onSelect: reading },
      ...(notes?.exports() || []),
      { sep: true },
      { heading: about() }
    ]
  })
  const about = () => {
    const { creator, publisher, pubdate } = book.meta
    const words = book.length
    return [creator, publisher, /^\d{4}/.exec(pubdate || '')?.[0], words && $t('{words} words, about {minutes}', { words: words.toLocaleString(locale()), minutes: minutes(words / (paceOf(rows, docId) || values().wpm)) })].filter(Boolean).join(' · ') || 'commonBooks'
  }

  // Single keys, as in Margins. (The ones that turn pages are turn-input.js's.)
  const KEYS = {
    ',': () => show('settings'),
    '/': () => show('find'),
    b: () => notes && bookmark(),
    f: onFull,
    g: goSomewhere,
    c: night,
    v: () => book.aloud(),
    p: byItself,
    '[': () => faster(-1),
    ']': () => faster(1),
    x: () => set({ fixation: !values().fixation }),
    r: () => { const all = ['off', 'line', 'band', 'spotlight']; set({ ruler: all[(all.indexOf(values().ruler) + 1) % all.length] }) },
    '+': () => set({ fontSize: Math.min(48, values().fontSize + 1) }),
    '=': () => KEYS['+'](),
    '-': () => set({ fontSize: Math.max(10, values().fontSize - 1) }),
    0: () => set({ fontSize: 19 })
  }
  function onKey (e) {
    if (e.defaultPrevented || e.target.closest?.('input, textarea, select, [contenteditable], dialog, [role="menu"]')) return
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') { e.preventDefault(); find(); return }
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (e.key === 'Escape' && over) { over.close(); return }
    const does = KEYS[e.key.toLowerCase()]
    if (!does) return
    e.preventDefault()
    does()
  }
  book.onKey(onKey)

  notes?.attach(book, { find, redraw: () => bar.draw() })

  // Your pace, from what you've read so far.
  cp.readingLog().then((all) => { rows = all; const pace = paceOf(rows, docId); if (pace) book.pace = pace }).catch(() => {})

  return {
    book,
    foot: [bar.node],
    find,
    redraw: () => bar.draw(),
    more: () => [{ label: $t('Reading settings'), icon: icons.letters, onSelect: () => show('settings') }, { label: $t('Reading statistics'), icon: icons.clock, onSelect: reading }],
    destroy () { away(); document.removeEventListener('pointerdown', away); over?.close(); bar.destroy(); book.destroy() }
  }
}

export const sayNotABook = () => el('p', { class: 'file-note' }, $t('This book couldn’t be opened. It may not be an ePub, or it may be damaged.'))
