// The controls in "How it reads" (book-panel.js). Each writes a setting as
// it's moved, and the open book follows.

import { $t } from '@commonplace/words'
import { el } from '../ui.js'

export const px = (v) => `${v}px`
export const em = (v) => `${v.toFixed(2)}em`
export const pct = (v) => `${v}%`

export function parts (settings, redraw) {
  const now = (key) => settings.values[key]
  const id = (key) => `book-set-${key}`
  // The book's own styles step aside when you set the face or the spacing.
  const YOURS = new Set(['font', 'lineHeight', 'paragraphSpacing', 'paragraphIndent'])
  const set = (patch) => {
    if (now('publisherStyles') === 'respect' && Object.keys(patch).some((k) => YOURS.has(k))) patch.publisherStyles = 'mix'
    settings.set(patch)
  }
  const hint = (text) => (text ? el('p', { class: 'set-hint' }, text) : null)

  return {
    set,
    section: (title, ...inside) => el('section', { class: 'set-part' }, title ? el('h3', {}, title) : null, ...inside),
    hint,
    range (key, label, min, max, step, says = String, about = '') {
      const out = el('output', { for: id(key) }, says(now(key)))
      const input = el('input', { type: 'range', id: id(key), min: String(min), max: String(max), step: String(step), value: String(now(key)), oninput: () => go(Number(input.value)) })
      const go = (v) => { out.textContent = says(v); set({ [key]: v }) }
      const by = (n) => { const v = Math.round(Math.max(min, Math.min(max, Number(input.value) + n * step)) * 1000) / 1000; input.value = String(v); go(v) }
      return el('div', { class: 'set-row set-range' },
        el('label', { for: id(key) }, label),
        el('span', { class: 'set-steps' },
          el('button', { type: 'button', 'aria-label': $t('{label}: less', { label }), onclick: () => by(-1) }, '−'), out,
          el('button', { type: 'button', 'aria-label': $t('{label}: more options', { label }), onclick: () => by(1) }, '+')),
        input, hint(about))
    },
    select: (key, label, options, about = '') => el('div', { class: 'set-row' },
      el('label', { for: id(key) }, label),
      el('select', { id: id(key), onchange: (e) => { set({ [key]: e.target.value }); redraw() } }, ...options.map(([value, name]) => el('option', { value, selected: now(key) === value ? '' : null }, name))),
      hint(about)),
    choice: (key, label, options, about = '') => el('div', { class: 'set-row' },
      el('span', { class: 'set-label', id: id(key) }, label),
      el('div', { class: 'seg', role: 'group', 'aria-labelledby': id(key) }, ...options.map(([value, name]) => el('button', { type: 'button', 'aria-pressed': String(now(key) === value), onclick: () => { set({ [key]: value }); redraw() } }, name))),
      hint(about)),
    toggle: (key, label, about = '') => el('label', { class: 'set-row set-toggle' },
      el('span', {}, label, hint(about)),
      el('input', { type: 'checkbox', checked: now(key) ? '' : null, onchange: (e) => { set({ [key]: e.target.checked }); redraw() } })),
    // One of a few colors, any other, or worked out from the page's.
    color (key, label, about = '') {
      const some = ['#e4ded3', '#c9c2b6', '#8a8174', '#5b5b5f', '#2b2b2e', '#2f3a33', '#33384a']
      const dot = (value, name) => el('button', { type: 'button', class: 'set-dot', style: `--dot:${value}`, title: name, 'aria-label': `${label}: ${name}`, 'aria-pressed': String(now(key) === value), onclick: () => { set({ [key]: value }); redraw() } })
      return el('div', { class: 'set-row' },
        el('span', { class: 'set-label' }, label),
        el('div', { class: 'set-dots' },
          el('button', { type: 'button', class: 'set-auto', 'aria-pressed': String(!now(key)), title: $t('Calculated from the page color'), onclick: () => { set({ [key]: '' }); redraw() } }, $t('Auto')),
          ...some.map((c) => dot(c, c)),
          el('input', { type: 'color', 'aria-label': $t('{label}: custom', { label }), title: $t('Other'), value: now(key) || '#888888', oninput: (e) => set({ [key]: e.target.value }), onchange: redraw })),
        hint(about))
    },
    reset: (keys, label) => el('button', { type: 'button', class: 'btn btn-quiet set-reset', onclick: () => { settings.reset(keys); redraw() } }, label)
  }
}
