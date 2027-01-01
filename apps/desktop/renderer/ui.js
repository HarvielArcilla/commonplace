// Small UI toolkit shared by the Drive and document views: element builder,
// popover menus, dialogs and toasts. No framework; everything is plain DOM.

import { $t, listed, locale, within } from '@commonplace/words'
import { icons } from './icons.js'

export const $ = (sel, root = document) => root.querySelector(sel)

export function el (tag, attrs = {}, ...children) {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue
    if (k === 'class') node.className = v
    else if (k === 'style') node.style.cssText = v
    else if (k === 'html') node.innerHTML = v
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v)
    else node.setAttribute(k, v === true ? '' : v)
  }
  for (const c of children.flat()) if (c != null && c !== false) node.append(c)
  return node
}

export function svg (markup) {
  const span = document.createElement('span')
  span.className = 'icon'
  span.setAttribute('aria-hidden', 'true')
  span.innerHTML = markup
  return span
}

export function ago (ts) {
  if (!ts) return ''
  const s = Math.round((Date.now() - ts) / 1000)
  if (s < 45) return $t('just now')
  const m = Math.round(s / 60)
  if (m < 60) return $t('{m} min ago', { m })
  const h = Math.round(m / 60)
  if (h < 24) return $t('{h} hr ago', { h })
  const d = Math.round(h / 24)
  if (d < 7) return $t('{n, plural, one {# day} other {# days}} ago', { n: d })
  return new Date(ts).toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: d > 300 ? 'numeric' : undefined })
}

export function listNames (people) {
  const names = people.map((p) => p.name)
  return names.length <= 2 ? listed(names) : $t('{names} and {n} more', { names: names.slice(0, 2).join(', '), n: names.length - 2 })
}

export function cleanError (err) {
  return String(err?.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

let toastTimer
// action: { label, run } for a button in the toast (Undo, say). The toast
// is a popover, so it shows above any open dialog too.
export const hideToast = () => { try { $('#toast').hidePopover() } catch {} }

export function toast (msg, action = null, { timeout = null } = {}) {
  const t = $('#toast')
  const hide = () => { try { t.hidePopover() } catch {} }
  t.replaceChildren(msg)
  if (action) t.append(el('button', { type: 'button', class: 'toast-action', onclick: () => { hide(); action.run() } }, action.label))
  hide() // and show again, on top of whatever opened since
  try { t.showPopover() } catch {}
  clearTimeout(toastTimer)
  toastTimer = setTimeout(hide, timeout || (action ? 6000 : 2800))
  return hide
}

// ---- popover menus --------------------------------------------------------
// items: [{ label, hint, title, icon, onSelect, danger, disabled, checked } | { sep: true } | { heading }]

let openMenuState = null

export function closeMenu () {
  if (!openMenuState) return
  const { menu, anchor, cleanup } = openMenuState
  openMenuState = null
  cleanup()
  menu.remove()
  anchor?.setAttribute('aria-expanded', 'false')
}

// Groups of items with a line between them; those with nothing in them go.
export const grouped = (...groups) => groups.map((g) => g.filter(Boolean)).filter((g) => g.length).flatMap((g, i) => (i ? [{ sep: true }, ...g] : g))

// (An item with `items` opens those in its place, with a way back.)
export function openMenu (anchor, items, { align = 'start', label } = {}) {
  if (openMenuState?.anchor === anchor) { closeMenu(); return }
  closeMenu()
  const menu = el('div', { class: 'menu', role: 'menu', 'aria-label': label || anchor.getAttribute('aria-label') || anchor.textContent })
  const buttons = []
  // Icons on most of them, or on none: a few here and there only make the
  // words start in different places.
  const plain = items.filter((x) => x?.label && !x.back)
  const iconed = plain.filter((x) => x.icon).length * 2 > plain.length
  for (const item of items) {
    if (!item) continue
    if (item.sep) { menu.append(el('div', { class: 'menu-sep', role: 'separator' })); continue }
    if (item.heading) { menu.append(el('div', { class: 'menu-heading' }, item.heading)); continue }
    if (item.custom) { menu.append(item.custom); continue }
    const into = item.items && (() => { closeMenu(); openMenu(anchor, [{ label: item.label, icon: icons.prev, back: true, onSelect: () => openMenu(anchor, items, { align, label }) }, { sep: true }, ...item.items], { align, label: item.label }) })
    const b = el('button', {
      type: 'button',
      class: `menu-item${item.back ? ' menu-back' : ''}${item.danger ? ' danger' : ''}`,
      role: item.checked != null ? 'menuitemradio' : 'menuitem',
      'aria-checked': item.checked != null ? String(Boolean(item.checked)) : null,
      title: item.title || null,
      disabled: item.disabled || null,
      'aria-haspopup': into ? 'menu' : null,
      onclick: into || (() => { closeMenu(); item.onSelect?.() })
    },
    iconed || item.back ? svg(item.icon || '') : null,
    el('span', { class: 'menu-text' }, el('span', { class: 'menu-label' }, item.label), item.hint ? el('span', { class: 'menu-hint' }, item.hint) : null),
    into ? svg(icons.next) : null)
    buttons.push(b)
    menu.append(b)
  }
  // Inside an open dialog the rest of the page is inert, so the menu goes in
  // the dialog.
  ;(anchor.closest('dialog[open]') || document.body).append(menu)
  const r = anchor.getBoundingClientRect()
  const mw = menu.offsetWidth
  const mh = menu.offsetHeight
  let left = align === 'end' ? r.right - mw : r.left
  left = Math.max(8, Math.min(left, window.innerWidth - mw - 8))
  let top = r.bottom + 6
  if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6)
  menu.style.left = `${left}px`
  menu.style.top = `${top}px`
  anchor.setAttribute('aria-expanded', 'true')

  const onDown = (e) => { if (!menu.contains(e.target) && !anchor.contains(e.target)) closeMenu() }
  const onKey = (e) => {
    const i = buttons.indexOf(document.activeElement)
    const on = buttons[i]
    if ((e.key === 'ArrowRight' && on?.getAttribute('aria-haspopup')) || (e.key === 'ArrowLeft' && buttons[0]?.classList.contains('menu-back'))) { e.preventDefault(); (e.key === 'ArrowLeft' ? buttons[0] : on).click(); return }
    if (e.key === 'Escape') { e.preventDefault(); closeMenu(); anchor.focus() } else if (e.key === 'ArrowDown') { e.preventDefault(); buttons[(i + 1) % buttons.length]?.focus() } else if (e.key === 'ArrowUp') { e.preventDefault(); buttons[(i - 1 + buttons.length) % buttons.length]?.focus() }
  }
  setTimeout(() => document.addEventListener('mousedown', onDown), 0)
  document.addEventListener('keydown', onKey)
  window.addEventListener('blur', closeMenu)
  openMenuState = {
    menu,
    anchor,
    cleanup: () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', closeMenu)
    }
  }
  buttons.find((b) => !b.disabled)?.focus({ preventScroll: true })
  return menu
}

// ---- dialogs ----------------------------------------------------------------
// Each returns a promise that resolves when the dialog closes.

// extraActions: [{ label, value, danger, saves }]; one that `saves` checks and
// returns what was filled in, as confirm does.
// confirm: null for one that only closes (its buttons are in its body).
// doing(data): what confirming does, while it stays open; what it gives back
// is the result's `did`, and if it fails the reason is shown and nothing
// that was filled in is lost.
// required: Escape doesn't close it (for something that must be read).
export function dialog ({ title, body, fields = [], confirm = $t('Save'), cancel = $t('Cancel'), danger = false, extraActions = [], validate, doing = null, wide = false, required = false }) {
  return new Promise((resolve) => {
    const error = el('p', { class: 'error', role: 'alert' })
    const form = el('form', { method: 'dialog', novalidate: true },
      el('h2', {}, title),
      body ? (typeof body === 'string' ? el('p', {}, body) : body) : null,
      ...fields,
      error,
      el('div', { class: 'dialog-actions' },
        ...extraActions.map((a) => el('button', { type: 'button', class: `btn btn-quiet${a.danger ? ' btn-danger' : ''}`, onclick: a.saves ? () => fill(a.value) : () => { result = { action: a.value }; d.close() } }, a.label)),
        el('span', { class: 'spacer' }),
        cancel ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => d.close() }, cancel) : null,
        confirm ? el('button', { type: 'submit', class: `btn ${danger ? 'btn-danger-solid' : 'btn-primary'}` }, confirm) : null))
    const d = el('dialog', { class: `dialog${wide ? ' dialog-wide' : ''}` }, form)
    let result = null
    let busy = false
    const fill = async (action) => {
      if (busy) return
      const data = Object.fromEntries(new FormData(form))
      for (const box of form.querySelectorAll('input[type=checkbox][name]')) data[box.name] = box.checked
      const problem = validate?.(data)
      if (problem) { error.textContent = problem; return }
      let did
      if (doing && action === 'confirm') {
        busy = true
        form.classList.add('doing')
        try { did = await doing(data) } catch (err) { if (d.open) error.textContent = cleanError(err); return } finally { busy = false; form.classList.remove('doing') }
        if (!d.open) return
      }
      result = { action, data, did }
      d.close()
    }
    form.addEventListener('submit', (e) => { e.preventDefault(); fill('confirm') })
    form.addEventListener('input', () => { error.textContent = '' })
    if (required) d.addEventListener('cancel', (e) => e.preventDefault())
    d.addEventListener('close', () => {
      if (required && !result) { d.showModal(); return } // the browser may let Escape through anyway
      d.remove()
      resolve(result)
    })
    document.body.append(d)
    d.showModal()
    form.querySelector('input:not([type=hidden]):not([type=radio]), textarea, select')?.focus()
  })
}

export async function promptText ({ title, label, value = '', confirm = $t('Save'), body, placeholder }) {
  const input = el('input', { name: 'value', value, placeholder, maxlength: '200', autocomplete: 'off', spellcheck: 'false' })
  const res = await dialog({
    title,
    body,
    confirm,
    fields: [el('label', { class: 'field' }, label, input)],
    validate: (d) => (d.value.trim() ? null : $t('Enter a {label} first.', { label: within(label) }))
  })
  if (res?.action !== 'confirm') return null
  return res.data.value.trim()
}

export async function confirmAction ({ title, body, confirm, cancel, danger = true }) {
  const res = await dialog({ title, body, confirm, cancel, danger })
  return res?.action === 'confirm'
}

export function selectField ({ label, name, options, value }) {
  return el('label', { class: 'field' }, label,
    el('select', { name }, ...options.map((o) => el('option', { value: o.value, selected: o.value === value || null }, o.label))))
}

// A dialog is called what its heading says, for people who hear the screen.
document.addEventListener('toggle', ({ target: d, newState }) => {
  if (newState !== 'open' || d.nodeName !== 'DIALOG' || d.hasAttribute('aria-label') || d.hasAttribute('aria-labelledby')) return
  const says = d.querySelector('h1, h2, h3') || d.querySelector('p')
  if (!says) return
  says.id ||= `d${crypto.randomUUID().slice(0, 8)}`
  d.setAttribute('aria-labelledby', says.id)
}, true)
