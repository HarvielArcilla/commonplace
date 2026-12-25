// Help while a formula is typed: the functions that start with what's there,
// and what goes in the one the cursor is in.

import { functionsLike, helpOf, whereIn } from '@commonplace/sheets/function-help'
import { namesOf } from '@commonplace/sheets/names'
import { el } from './ui.js'

export function closeSuggest (v) {
  v.suggest?.node.remove()
  v.suggest = null
}

export function suggestFunctions (v, box) {
  const at = box.selectionStart === box.selectionEnd ? whereIn(box.value.slice(0, box.selectionStart)) : null
  // (Only a place's name or a function goes here, not A1.)
  const found = at?.typing && !/^[A-Za-z]{1,3}\d+$/.test(at.typing) ? [...namesOf(v.ydoc).filter((n) => n.name.startsWith(at.typing.toUpperCase())).map((n) => ({ name: n.name, about: n.says, place: true })), ...functionsLike(at.typing)] : []
  const inside = !found.length && at?.inside ? helpOf(at.inside) : null
  if (!found.length && !inside?.takes) { closeSuggest(v); return }
  const s = v.suggest ||= { node: el('div', { class: 'fn-suggest' }), at: 0 }
  s.box = box
  s.typing = at.typing
  s.found = found
  s.at = 0
  const pick = (i) => { s.at = i; take(v) }
  if (found.length) {
    s.node.replaceChildren(el('ul', { role: 'listbox' }, ...found.map((f, i) => el('li', { role: 'option', 'aria-selected': String(!i), onmousedown: (e) => { e.preventDefault(); pick(i) } },
      el('span', { class: 'fn-name' }, f.name), f.about ? el('span', { class: 'fn-about' }, f.about) : null))))
  } else {
    // The part the cursor is in stands out ("…" goes on as the last ones did).
    const parts = inside.takes ? inside.takes.split(', ') : []
    const now = parts[at.arg] && parts[at.arg] !== '…' ? at.arg : parts.length - 1 - (parts.at(-1) === '…' ? 1 : 0)
    s.node.replaceChildren(el('p', { class: 'fn-takes' }, `${inside.name}(`, ...parts.flatMap((p, i) => [i ? ', ' : '', el('span', { class: i === now ? 'now' : '' }, p)]), ')'), inside.about ? el('p', { class: 'fn-about' }, inside.about) : '')
  }
  const b = box.getBoundingClientRect()
  if (!s.node.isConnected) document.body.append(s.node)
  const below = b.bottom + 4 + s.node.offsetHeight < innerHeight
  Object.assign(s.node.style, { left: `${Math.max(8, Math.min(b.left, innerWidth - s.node.offsetWidth - 8))}px`, top: `${below ? b.bottom + 4 : b.top - s.node.offsetHeight - 4}px` })
}

function take (v) {
  const s = v.suggest
  const f = s.found[s.at]
  const { box, typing } = s
  const end = box.selectionStart
  const rest = box.value.slice(end)
  const put = f.name + (f.place || rest.startsWith('(') ? '' : '(')
  box.value = box.value.slice(0, end - typing.length) + put + rest
  box.setSelectionRange(end - typing.length + put.length, end - typing.length + put.length)
  box.dispatchEvent(new Event('input'))
}

// The arrows and Tab or Enter work on the list while there is one. Returns
// whether the key was for it.
function onKey (v, e) {
  const s = v.suggest
  if (!s?.found.length) return false
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const items = s.node.querySelectorAll('li')
    items[s.at].setAttribute('aria-selected', 'false')
    s.at = (s.at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[s.at].setAttribute('aria-selected', 'true')
  } else if (e.key === 'Tab' || (e.key === 'Enter' && s.typing.toUpperCase() !== s.found[s.at].name)) take(v)
  else if (e.key === 'Escape') closeSuggest(v)
  else return false
  e.preventDefault()
  e.stopImmediatePropagation()
  return true
}

export function wireSuggest (v, ...boxes) {
  for (const box of boxes) {
    box.addEventListener('keydown', (e) => onKey(v, e))
    box.addEventListener('input', () => suggestFunctions(v, box))
    box.addEventListener('keyup', (e) => { if (/^Arrow(Left|Right)$|^Home$|^End$/.test(e.key)) suggestFunctions(v, box) })
    box.addEventListener('click', () => suggestFunctions(v, box))
    box.addEventListener('blur', () => closeSuggest(v))
  }
}
