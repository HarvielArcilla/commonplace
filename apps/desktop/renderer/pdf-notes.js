// Highlights and notes on a PDF, for everyone or just for me.
//
// Shared ones are comment threads on the file, anchored to a place in a
// page's text ({ kind: 'pdf', page, start, end, color }), so they get
// replies, resolving and the comments panel, and whoever can comment can
// add them. Private ones live in my notes in My Drive (drive/parts/notes.js)
// and only I see them, on each of my computers.

import { addThread } from '@commonplace/core/threads'
import { el, toast, cleanError } from './ui.js'
import { state, cp, can } from './state.js'
import { showThread, newComment } from './comments-view.js'
import { MARK_COLORS } from './pdf-view.js'

export function pdfNotes (o) {
  const n = { o, viewer: null, shared: [], mine: [], active: null, bar: null, pop: null }
  const file = () => state.files.find((f) => f.docId === o.docId)
  const canShare = () => can(file(), 'comment')

  const show = () => {
    o.refreshMargin?.()
    n.viewer?.setMarks([
      ...n.shared.map((t) => ({ id: `t:${t.id}`, page: t.anchor.page, start: t.anchor.start, end: t.anchor.end, color: t.anchor.color, active: t.id === n.active })),
      ...n.mine.map((m) => ({ id: `n:${m.id}`, page: m.anchor.page, start: m.anchor.start, end: m.anchor.end, color: m.color, mine: true }))
    ])
  }
  const loadMine = async () => {
    try { n.mine = (await cp.myNotes(o.docId)).filter((m) => m.anchor?.kind === 'pdf') } catch { n.mine = [] }
    show()
  }
  const off = cp.onMyNotes?.((fileId) => { if (fileId === o.docId) loadMine() })

  // ---- the bar over a selection ----------------------------------------------------

  const hideBar = () => { n.bar?.remove(); n.bar = null }
  const hidePop = () => { n.pop?.remove(); n.pop = null }

  const highlight = async (place, color, { mine = !canShare() } = {}) => {
    hideBar()
    window.getSelection()?.removeAllRanges()
    const anchor = { kind: 'pdf', page: place.page, start: place.start, end: place.end }
    try {
      if (mine) {
        const id = await cp.addMyNote(o.docId, { anchor, color, quote: place.text })
        await loadMine()
        return { mine: true, id }
      }
      const id = addThread(o.ydoc, { quote: place.text.slice(0, 300), anchor: { ...anchor, color }, userId: state.me.userId, text: '' })
      return { mine: false, id }
    } catch (err) { toast(cleanError(err)) }
  }

  const onSelect = () => {
    hideBar()
    const place = n.viewer?.selection()
    if (!place) return
    const rect = window.getSelection().getRangeAt(0).getBoundingClientRect()
    const shared = canShare()
    n.bar = el('div', { class: 'pdf-mark-bar', role: 'toolbar', 'aria-label': 'Highlight' },
      ...MARK_COLORS.map((color) => el('button', {
        type: 'button',
        class: 'swatch',
        style: `--mark:var(--mark-${color})`,
        'aria-label': `Highlight in ${color}${shared ? ' for everyone' : ' for yourself'}`,
        title: shared ? 'Highlight for everyone' : 'Highlight for yourself',
        onmousedown: (e) => e.preventDefault(),
        onclick: () => highlight(place, color)
      })),
      shared ? el('button', { type: 'button', class: 'btn btn-quiet', onmousedown: (e) => e.preventDefault(), onclick: () => { hideBar(); newComment() } }, 'Comment') : null,
      el('button', {
        type: 'button',
        class: 'btn btn-quiet',
        title: 'Only you see it, on each of your computers',
        onmousedown: (e) => e.preventDefault(),
        onclick: async () => { const r = await highlight(place, 'yellow', { mine: true }); if (r) openMine(r.id, rect) }
      }, 'Private note'))
    document.body.append(n.bar)
    const w = n.bar.offsetWidth
    n.bar.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, rect.left + rect.width / 2 - w / 2))}px`
    n.bar.style.top = `${rect.top > 60 ? rect.top - n.bar.offsetHeight - 8 : rect.bottom + 8}px`
  }

  const onMouseUp = () => setTimeout(onSelect, 0)
  const onKey = (e) => { if (e.key === 'Escape') { hideBar(); hidePop() } }
  const onScroll = () => { hideBar(); hidePop() }

  // ---- a private note, open ---------------------------------------------------------

  const openMine = (id, near) => {
    hidePop()
    const m = n.mine.find((x) => x.id === id)
    if (!m) return
    const text = el('textarea', { rows: '3', placeholder: 'Add a note for yourself', 'aria-label': 'Note' })
    text.value = m.text || ''
    const save = () => { if (text.value !== (m.text || '')) cp.updateMyNote(o.docId, id, { text: text.value }).catch((err) => toast(cleanError(err))) }
    n.pop = el('div', { class: 'pdf-note-pop', role: 'dialog', 'aria-label': 'Your note' },
      el('p', { class: 'pdf-note-quote' }, `“${m.quote}”`),
      el('p', { class: 'fineprint-plain' }, 'Only you see this, on each of your computers.'),
      text,
      el('div', { class: 'pdf-note-actions' },
        ...MARK_COLORS.map((color) => el('button', { type: 'button', class: `swatch${m.color === color ? ' on' : ''}`, style: `--mark:var(--mark-${color})`, 'aria-label': `Make it ${color}`, onclick: () => cp.updateMyNote(o.docId, id, { color }).then(loadMine) })),
        canShare() ? el('button', {
          type: 'button',
          class: 'btn btn-quiet',
          title: 'Everyone with the file sees it, as a comment',
          onclick: async () => {
            save()
            addThread(o.ydoc, { quote: m.quote.slice(0, 300), anchor: { ...m.anchor, color: m.color }, userId: state.me.userId, text: text.value.trim() })
            await cp.removeMyNote(o.docId, id)
            hidePop()
            toast('Shared with everyone who has the file')
          }
        }, 'Share') : null,
        el('button', { type: 'button', class: 'btn btn-quiet', onclick: async () => { await cp.removeMyNote(o.docId, id); hidePop() } }, 'Delete'),
        el('button', { type: 'button', class: 'btn', onclick: () => { save(); hidePop() } }, 'Done')))
    text.addEventListener('blur', save)
    document.body.append(n.pop)
    const r = near || { left: window.innerWidth / 2, bottom: window.innerHeight / 3, width: 0 }
    n.pop.style.left = `${Math.max(8, Math.min(window.innerWidth - n.pop.offsetWidth - 8, r.left))}px`
    n.pop.style.top = `${Math.min(window.innerHeight - n.pop.offsetHeight - 8, r.bottom + 8)}px`
    text.focus()
  }

  return {
    // The PDF on screen (a new one each time it's shown).
    attach (viewer, holder) {
      n.viewer = viewer
      holder.addEventListener('mouseup', onMouseUp)
      holder.addEventListener('scroll', onScroll, true)
      document.addEventListener('keydown', onKey)
      loadMine()
    },
    // A highlight clicked: its comment, or my note.
    click (id, e) {
      hideBar()
      if (id?.startsWith('t:')) showThread(id.slice(2))
      else if (id?.startsWith('n:')) openMine(id.slice(2), { left: e.clientX, bottom: e.clientY, width: 0 })
    },
    // Everything highlighted, for saving out: shared threads and my notes.
    all: () => ({ shared: n.shared, mine: n.mine }),
    // A highlight, to go to.
    go (id) {
      const t = id.startsWith('t:') ? n.shared.find((x) => x.id === id.slice(2)) : null
      const m = id.startsWith('n:') ? n.mine.find((x) => x.id === id.slice(2)) : null
      const a = (t || m)?.anchor
      if (a) n.viewer?.reveal(a)
    },
    // For the comments panel (comments-view.js).
    comments: {
      current () {
        const place = n.viewer?.selection()
        hideBar()
        return place ? { anchor: { kind: 'pdf', page: place.page, start: place.start, end: place.end, color: 'yellow' }, label: place.text.slice(0, 300) } : null
      },
      label: (a, t) => (a?.kind === 'pdf' ? `Page ${a.page}${t?.quote ? `: “${t.quote}”` : ''}` : 'This file'),
      reveal: (a) => { if (a?.kind === 'pdf') n.viewer?.reveal(a) },
      mark (threads, active) {
        n.shared = threads.filter((t) => t.anchor?.kind === 'pdf' && Number.isFinite(t.anchor.page))
        n.active = active
        show()
      }
    },
    destroy () {
      hideBar()
      hidePop()
      off?.()
      document.removeEventListener('keydown', onKey)
    }
  }
}
