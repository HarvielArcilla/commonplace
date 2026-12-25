// A list to pick from beside something: type to narrow it, arrows and Enter
// to choose. For a table's cells; one choice, or several ticked in turn.

import { $t } from '@commonplace/words'
import { el } from './ui.js'

let shown = null
export function closePick () { const s = shown; shown = null; if (s) { s.stop(); s.box.remove(); s.onClose?.() } }

// items: [{ id, name, note, color, icon (a node) }], or a function of what's typed.
// chosen: ids. onPick(id, on): one was picked or unpicked. create(name): what
// a name that isn't there becomes, when it can be made (returns its id).
export function pickList (anchor, { items, chosen = [], many = false, onPick, create = null, createLabel = (n) => $t('Add “{n}”', { n }), placeholder = $t('Find…'), none = null, onClose = null }) {
  closePick()
  const on = new Set(chosen)
  const find = el('input', { type: 'text', class: 'choose-find', placeholder, 'aria-label': placeholder, spellcheck: 'false', autocomplete: 'off' })
  const list = el('div', { class: 'choose-options', role: 'listbox', 'aria-multiselectable': String(many) })
  const box = el('div', { class: 'chooser' }, find, list)
  let at = 0
  let options = []
  const pick = (o) => {
    const id = o.make ? create(o.make) : o.id
    if (id === undefined) return
    const now = !on.has(id)
    if (many) { if (now) on.add(id); else on.delete(id) }
    onPick(id, now)
    if (!many) { closePick(); return }
    find.value = ''
    draw()
    find.focus()
  }
  const draw = () => {
    const q = find.value.trim().toLowerCase()
    const all = typeof items === 'function' ? items(q) : items.filter((x) => !q || x.name.toLowerCase().includes(q))
    options = all.slice(0, 100)
    if (none && !q && !many) options = [{ id: null, name: none, quiet: true }, ...options]
    if (create && q && !all.some((x) => x.name.toLowerCase() === q)) options.push({ make: find.value.trim(), name: createLabel(find.value.trim()) })
    at = Math.max(0, Math.min(at, options.length - 1))
    list.replaceChildren(...options.map((o, i) => el('button', { type: 'button', class: `choose-option${i === at ? ' active' : ''}${o.quiet ? ' quiet' : ''}`, role: 'option', 'aria-selected': String(on.has(o.id)), onmousedown: (e) => { e.preventDefault(); pick(o) } },
      o.icon || (o.color ? el('span', { class: `opt-dot opt-${o.color}` }) : null), el('span', { class: 'choose-name' }, o.name), o.note ? el('span', { class: 'choose-note' }, o.note) : null, on.has(o.id) ? el('span', { class: 'choose-on', 'aria-hidden': 'true' }, '✓') : null)),
    ...(options.length ? [] : [el('p', { class: 'choose-empty' }, $t('No results.'))]))
    list.children[at]?.scrollIntoView?.({ block: 'nearest' })
  }
  find.addEventListener('input', () => { at = 0; draw() })
  find.addEventListener('keydown', (e) => {
    e.stopPropagation()
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % Math.max(1, options.length); draw() } else if (e.key === 'Enter') { e.preventDefault(); if (options[at]) pick(options[at]) } else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); closePick(); anchor.focus?.() }
  })
  ;(anchor.closest('dialog[open]') || document.body).append(box)
  draw()
  const r = anchor.getBoundingClientRect()
  box.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - box.offsetWidth - 8))}px`
  box.style.top = `${r.bottom + 4 + box.offsetHeight > window.innerHeight - 8 ? Math.max(8, r.top - box.offsetHeight - 4) : r.bottom + 4}px`
  const down = (e) => { if (!box.contains(e.target)) closePick() }
  setTimeout(() => document.addEventListener('mousedown', down, true), 0)
  shown = { box, onClose, stop: () => document.removeEventListener('mousedown', down, true) }
  find.focus({ preventScroll: true })
}
