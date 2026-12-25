// What the photo, video and other studio panels are built from: a rail of
// tools, parts that fold, sliders with a number to type, and choices.

import { $t } from '@commonplace/words'
import { el, svg } from './ui.js'

// The tools down the side of a studio: [[id, name, icon]].
export function rail (tools, pick) {
  const buttons = tools.map(([id, name, icon]) => el('button', { type: 'button', role: 'tab', 'data-tool': id, 'aria-selected': 'false', title: name, onclick: () => pick(id) }, svg(icon), el('span', {}, name)))
  const root = el('div', { class: 'studio-rail', role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': $t('Tools') }, ...buttons)
  root.addEventListener('keydown', (e) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!by) return
    e.preventDefault()
    const shown = buttons.filter((b) => !b.hidden)
    shown.at((shown.indexOf(document.activeElement) + by) % shown.length)?.focus()
  })
  return {
    root,
    // has: which of them there are for what's picked (all, if it isn't said).
    set (id, has = null) { for (const b of buttons) { b.setAttribute('aria-selected', String(b.dataset.tool === id)); b.hidden = Boolean(has) && !has.includes(b.dataset.tool) } }
  }
}

export const iconButton = (icon, label, onclick, more = {}) => el('button', { type: 'button', class: 'tool', title: label, 'aria-label': label, onclick, ...more }, svg(icon))

// Which parts are open, remembered on this computer.
const KEY = 'commonplace.studio.open'
const open = new Set((() => { try { return JSON.parse(localStorage.getItem(KEY)) } catch { return null } })() || ['light', 'color', 'layer', 'where', 'clip', 'place', 'in-out', 'words', 'shape'])

// A part of a panel that folds. body(): what's in it, asked for once it's
// open. changed: something in it isn't as it was, and reset() puts it back.
export function section (id, title, body, { changed = false, reset = null } = {}) {
  const inside = el('div', { class: 'studio-part-body' })
  const part = el('details', { class: `studio-part${changed ? ' changed' : ''}`, open: open.has(id) ? '' : null },
    el('summary', {}, el('span', {}, title), changed && reset ? el('button', { type: 'button', class: 'link-button', onclick: (e) => { e.preventDefault(); reset() } }, $t('Reset')) : null), inside)
  const fill = () => { if (part.open && !inside.firstChild) inside.replaceChildren(...body().filter(Boolean)) }
  part.addEventListener('toggle', () => {
    fill()
    part.open ? open.add(id) : open.delete(id)
    try { localStorage.setItem(KEY, JSON.stringify([...open])) } catch {}
  })
  fill()
  return part
}

// home: what a double-click puts it back to, and where its line starts.
export function slider (label, value, min, max, step, onInput, disabled, fmt = (x) => x, home = 0) {
  const off = disabled ? '' : null
  const input = el('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value), disabled: off, 'aria-label': label })
  const number = el('input', { type: 'text', class: 'num', inputmode: 'decimal', disabled: off, 'aria-label': $t('{label}: enter a number', { label }), value: fmt(value) })
  const at = (x) => Math.max(0, Math.min(100, ((x - min) / (max - min)) * 100))
  const show = (x) => {
    number.value = fmt(x)
    const ends = [at(home), at(x)].sort((a, b) => a - b)
    input.style.setProperty('--from', `${ends[0]}%`)
    input.style.setProperty('--to', `${ends[1]}%`)
  }
  const set = (x) => { input.value = String(x); show(Number(input.value)); onInput(Number(input.value)) }
  input.addEventListener('input', () => { show(Number(input.value)); onInput(Number(input.value)) })
  input.addEventListener('dblclick', () => set(home))
  number.addEventListener('focus', () => number.select())
  number.addEventListener('change', () => { const x = parseFloat(number.value.replace(',', '.').replace('−', '-')); Number.isFinite(x) ? set(x) : show(Number(input.value)) })
  number.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') number.blur()
    if (e.key === 'Escape') { e.stopPropagation(); show(Number(input.value)); number.blur() }
    const by = { ArrowUp: 1, ArrowDown: -1 }[e.key]
    if (by) { e.preventDefault(); set(Number(input.value) + by * step * (e.shiftKey ? 10 : 1)) }
  })
  show(Number(value))
  return el('div', { class: 'photo-slider', title: $t('Double-click the line to reset') }, el('span', {}, label), input, number)
}

export const choice = (label, options, now, onPick, ro) => el('label', { class: 'photo-slider photo-choice' }, el('span', {}, label),
  el('select', { class: 'tool-select', disabled: ro || null, onchange: (e) => onPick(e.target.value) }, ...options.map(([value, text]) => el('option', { value: String(value), selected: String(value) === String(now) ? '' : null }, text))))

export const press = (label, onclick, more = {}) => el('button', { type: 'button', class: 'btn', onclick, ...more }, label)
export const note = (text) => el('p', { class: 'fineprint-plain' }, text)

// A panel somebody's in the middle of using: under a slider, or in a box.
export const inUse = (body) => body.contains(document.activeElement) && (document.activeElement.matches('input:not([type=checkbox], [type=file]), textarea, select, .photo-wheel'))
