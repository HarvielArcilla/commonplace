// Typing @ in a box: offers people and files by name, and puts the one
// picked in the words.

import { el, svg } from './ui.js'
import { kindIcon } from './icons.js'
import { state } from './state.js'

const MOST = 7

// people(): who can be mentioned ([{ userId, name }]). onFile(f): a file was
// picked; what it returns goes in the words ("@name" without it).
export function atMenu (box, { people = () => [], onFile = () => null }) {
  if (box.dataset.at) return
  box.dataset.at = '1'
  let menu = null
  const close = () => { menu?.remove(); menu = null }
  const query = () => {
    const before = box.value.slice(0, box.selectionStart)
    const m = /(?:^|\s)@([^\s@]{0,30})$/u.exec(before)
    return m ? { text: m[1].toLowerCase(), start: before.length - m[1].length - 1 } : null
  }
  const put = (q, words) => {
    box.value = `${box.value.slice(0, q.start)}${words} ${box.value.slice(box.selectionStart)}`
    const at = q.start + words.length + 1
    box.setSelectionRange(at, at)
    close()
    box.focus()
    box.dispatchEvent(new Event('input', { bubbles: true }))
  }
  box.addEventListener('input', () => {
    const q = query()
    close()
    if (!q) return
    const who = people().filter((p) => p.name.toLowerCase().startsWith(q.text)).slice(0, 4)
    const what = filesNamed(q.text).slice(0, MOST - who.length)
    if (!who.length && !what.length) return
    const option = (icon, name, run) => el('button', { type: 'button', role: 'option', class: 'mention-option', onmousedown: (e) => { e.preventDefault(); run() } }, icon, name)
    menu = el('div', { class: 'mention-menu', role: 'listbox' },
      ...who.map((p) => option(null, p.name, () => put(q, `@${p.name}`))),
      ...what.map((f) => option(kindOf(f), f.title, () => put(q, onFile(f) || `@${f.title}`))))
    menu.firstChild.classList.add('active')
    box.after(menu)
  })
  box.addEventListener('keydown', (e) => {
    if (!menu) return
    const options = [...menu.children]
    const i = options.findIndex((b) => b.classList.contains('active'))
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      options[i].classList.remove('active')
      options[(i + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length].classList.add('active')
    } else if (e.key === 'Enter' || e.key === 'Tab') options[i].dispatchEvent(new MouseEvent('mousedown'))
    else if (e.key === 'Escape') close()
    else return
    e.preventDefault()
    e.stopImmediatePropagation()
  }, { capture: true })
  box.addEventListener('blur', () => setTimeout(close, 150))
}

// Files with a word that starts so, the ones changed lately first.
function filesNamed (text) {
  const has = (f) => ` ${f.title.toLowerCase()}`.includes(` ${text}`)
  return state.files.filter((f) => f.title && !f.trashedAt && f.kind !== 'folder' && has(f)).sort((a, b) => (b.lastChangeAt || 0) - (a.lastChangeAt || 0))
}

function kindOf (f) { const icon = svg(kindIcon(f.kind, f.thumb?.kind)); icon.classList.add(`kind-${f.kind}`); return icon }
