// What the panel beside a design is made of: rows, numbers, sliders, choices
// and colors. (design-inspector.js and design-book.js put them together.)

import { $t } from '@commonplace/words'
import { addColor } from '@commonplace/design/colors'
import { el, openMenu } from './ui.js'

export const section = (title, ...rows) => el('section', { class: 'insp-section' }, el('h3', {}, title), ...rows.filter(Boolean))
export const row = (label, control) => el('label', { class: 'insp-row' }, el('span', {}, label), control)
export const grid = (...rows) => el('div', { class: 'insp-grid' }, ...rows.filter(Boolean))
export const button = (label, onclick, extra = {}) => el('button', { type: 'button', class: 'insp-button', onclick, ...extra }, label)
export const buttons = (...list) => el('div', { class: 'insp-buttons' }, ...list)
export const tick = (label, on, onPick) => el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: on ? '' : null, onchange: (e) => onPick(e.target.checked) }), label)
export const note = (words) => el('p', { class: 'insp-note' }, words)

// A number, typed, or nudged with the arrows (Shift: by ten). per: how many
// canvas units to one of what's shown (a millimeter, a point).
export function num (value, onChange, { min, max, step = 1, label, per = 1 } = {}) {
  const [lo, hi] = [min ?? -Infinity, max ?? Infinity]
  const shown = value == null ? '' : String(Math.round(value / per * 100) / 100)
  const held = (n) => Math.max(lo, Math.min(hi, n))
  const say = (n) => { if (Number.isFinite(n)) onChange(held(n) * per) }
  return el('input', {
    type: 'number', class: 'insp-num', value: shown, min, max, step: 'any', 'aria-label': label,
    onchange: (e) => say(e.target.value === '' ? NaN : Number(e.target.value)),
    onkeydown: (e) => {
      if (e.key === 'Enter') e.target.blur()
      const by = { ArrowUp: 1, ArrowDown: -1 }[e.key]
      if (by) { e.preventDefault(); const n = held(Math.round((Number(e.target.value) + by * step * (e.shiftKey ? 10 : 1)) * 100) / 100); e.target.value = String(n); say(n) }
    }
  })
}

export function slide (value, lo, hi, onInput, label) {
  return el('input', { type: 'range', class: 'insp-slide', min: String(lo), max: String(hi), value: String(value), 'aria-label': label, oninput: (e) => onInput(Number(e.target.value)) })
}

export function choice (value, options, onChange, label) {
  const s = el('select', { class: 'insp-select', 'aria-label': label, onchange: (e) => onChange(e.target.value) }, ...options.map(([val, name]) => el('option', { value: String(val) }, name)))
  s.value = String(value)
  return s
}

// A color of its own, or one of the design's; and picked up from anywhere on
// the screen. none: whether it can have none at all. c: { v, colors }.
export function color (c, value, onChange, label, { none = false } = {}) {
  const shared = c.colors.find((x) => value === `use:${x.id}`)
  const now = shared?.value || (/^#[0-9a-f]{6}$/i.test(value || '') ? value : '#ffffff')
  const input = el('input', { type: 'color', class: `insp-color${value === 'none' ? ' none' : ''}`, value: now, 'aria-label': label, onchange: (e) => onChange(e.target.value) })
  const more = (e) => {
    e.preventDefault()
    openMenu(e.currentTarget, [
      window.EyeDropper ? { label: $t('Pick color from screen…'), onSelect: async () => { try { onChange((await new window.EyeDropper().open()).sRGBHex) } catch {} } } : null,
      none ? { label: $t('None'), onSelect: () => onChange('none') } : null,
      { sep: true },
      { heading: c.colors.length ? $t('Document colors') : $t('This design has no colors of its own yet') },
      ...c.colors.map((x) => ({ label: x.name, hint: x.value, onSelect: () => onChange(`use:${x.id}`) })),
      { label: $t('Save to my colors'), disabled: value === 'none' || Boolean(shared), onSelect: () => onChange(`use:${addColor(c.v.ydoc, now)}`) }
    ], { label })
  }
  return el('span', { class: 'insp-pair' }, input, el('button', { type: 'button', class: 'insp-more', title: shared ? shared.name : $t('More color options'), 'aria-label': $t('{label}: more color options', { label }), onclick: more }, shared ? shared.name : '▾'))
}
