// Down the left of a model: its values, the steps it's made by, its bodies,
// and its drawings.

import { $t } from '@commonplace/words'
import { moveStep, readDrawings, removeValue, renameValue, setBody, setStep, setValue, uses } from '@commonplace/solids/model'
import { STEPS, nameOf } from '@commonplace/solids/steps'
import { shown, work } from '@commonplace/solids/sums'
import { el, svg, openMenu, promptText, toast } from './ui.js'
import { icons } from './icons.js'
import { STEP_ICONS, drawIn, dropStep, editStep, shown3, visibleSketches } from './solid-view.js'
import { numberOf } from './solid-panel.js'
import { newDrawing, openDrawing, drawingMenu } from './solid-drawing.js'

const EYE = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.200"><path d="M1.500 8S4 3.800 8 3.800 14.500 8 14.500 8 12 12.200 8 12.200 1.500 8 1.500 8z"/><circle cx="8" cy="8" r="2"/></svg>'
const SHUT = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.200" stroke-linecap="round"><path d="M1.500 7S4 11 8 11s6.500-4 6.500-4M3.500 9.500 2.300 11M8 11v2M12.500 9.500l1.200 1.500"/></svg>'
const DRAWING = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.200" stroke-linejoin="round"><path d="M2 3h12v10H2z"/><path d="M4 5.500h4v3H4zM10 5.500h2v3h-2zM9.500 11H14"/></svg>'

export function drawList (v) {
  const box = v.list
  if (!v.listHeard) { v.listHeard = true; box.addEventListener('focusout', () => setTimeout(() => { if (v.listLater && !v.gone) { v.listLater = false; drawList(v) } })) }
  if (box.contains(document.activeElement) && document.activeElement.matches('input')) { v.listLater = true; return }
  const scroll = box.scrollTop
  const add = (label, onclick) => (v.writable && !v.past ? el('button', { type: 'button', class: 'solid-add', title: label, 'aria-label': label, onclick }, '+') : null)
  const part = (title, plus, ...rows) => el('section', {}, el('h3', {}, title, plus), ...rows)
  const eye = (on, label, onclick) => el('button', { type: 'button', class: `solid-eye${on ? '' : ' shut'}`, title: label, 'aria-label': label, onclick: (e) => { e.stopPropagation(); onclick() } }, svg(on ? EYE : SHUT))

  const values = v.values.map((p) => el('div', { class: `solid-value${v.valueWrong[p.name] ? ' wrong' : ''}`, title: v.valueWrong[p.name] || p.note || '' },
    el('input', { type: 'text', value: p.name, 'aria-label': $t('Name'), spellcheck: 'false', readonly: v.writable ? null : '', onchange: (e) => { const why = renameValue(v.ydoc, p.id, e.target.value.trim()); if (why) { toast(why); e.target.value = p.name } }, onkeydown: blur }),
    el('input', { type: 'text', value: p.value, 'aria-label': $t('Value of {name}', { name: p.name }), spellcheck: 'false', readonly: v.writable ? null : '', onchange: (e) => { const t = e.target.value.trim(); if (t) setValue(v.ydoc, p.id, { value: t }) }, onkeydown: (e) => { blur(e); nudge(v, p, e) } }),
    el('output', {}, /^[\d.]+$/.test(p.value) ? v.unit : v.valueWrong[p.name] ? '!' : `= ${shown(v.worked[p.name], 2)}`),
    v.writable ? el('button', { type: 'button', class: 'solid-eye', title: $t('Remove'), 'aria-label': $t('Remove {name}', { name: p.name }), onclick: () => { if (usedBy(v, p.name)) { toast($t('“{name}” is used in {usedBy}.', { name: p.name, usedBy: usedBy(v, p.name) })); return } removeValue(v.ydoc, p.id) } }, '×') : null))

  const shownSketches = new Set(v.built ? visibleSketches(v) : [])
  const others = new Map()
  for (const [id, s] of v.awareness?.getStates() || []) if (id !== v.ydoc.clientID && s.solid && s.user) others.set(s.solid, s.user)
  const steps = v.steps.map((s) => {
    const got = v.built?.steps[s.id]
    const who = others.get(s.id)
    const li = el('div', {
      class: `solid-step${v.step === s.id || v.draw?.id === s.id ? ' on' : ''}${got?.error ? ' wrong' : ''}${s.skip ? ' skipped' : ''}`, role: 'button', tabindex: '0', 'data-step': s.id, draggable: v.writable ? 'true' : null, title: got?.error || got?.note || '',
      onclick: () => editStep(v, s.id), ondblclick: () => s.type === 'sketch' && drawIn(v, s.id),
      onkeydown: (e) => { if (e.key === 'Enter' && e.target === li) { e.preventDefault(); e.stopPropagation(); editStep(v, s.id) } if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); shift(v, s, e.key === 'ArrowUp' ? -1 : 1) } },
      oncontextmenu: (e) => { e.preventDefault(); stepMenu(v, s, li) }
    }, svg(STEP_ICONS[s.type]), el('span', {}, nameOf(s) + numberOf(v, s)), who ? el('i', { class: 'solid-who', style: `--c:${who.color}`, title: $t('{name} is viewing this', { name: who.name }) }) : null, got?.error ? el('b', { 'aria-label': $t('This step has an error') }, '!') : null,
    s.type === 'sketch' ? eye(shownSketches.has(s.id), shownSketches.has(s.id) ? $t('Hide') : $t('Show'), () => { const on = shownSketches.has(s.id); v.showing.delete(s.id); v.showing.delete(`-${s.id}`); v.showing.add(on ? `-${s.id}` : s.id); drawList(v); v.paint() }) : null,
    v.writable ? el('button', { type: 'button', class: 'solid-dots', title: $t('More'), 'aria-label': $t('More for {nameOf}', { nameOf: nameOf(s) }), onclick: (e) => { e.stopPropagation(); stepMenu(v, s, e.currentTarget) } }, svg(icons.more)) : null)
    li.ondragstart = (e) => { v.moving = s.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', '') }
    li.ondragover = (e) => { if (!v.moving || v.moving === s.id) return; e.preventDefault(); const r = li.getBoundingClientRect(); li.dataset.drop = e.clientY > r.top + r.height / 2 ? 'after' : 'before' }
    li.ondragleave = () => { delete li.dataset.drop }
    li.ondrop = (e) => { e.preventDefault(); const after = li.dataset.drop === 'after'; delete li.dataset.drop; const i = v.steps.findIndex((x) => x.id === s.id); place(v, v.moving, after ? v.steps[i + 1]?.id || null : s.id); v.moving = null }
    li.ondragend = () => { v.moving = null }
    return li
  })

  const bodies = v.bodies().map((b) => el('div', { class: `solid-step${v.picked.some((p) => p.b === b.id && p.kind === 'body') ? ' on' : ''}${b.hidden ? ' skipped' : ''}`, role: 'button', tabindex: '0', onclick: (e) => { v.step = v.field = null; const p = { b: b.id, kind: 'body' }; v.picked = e.shiftKey || e.metaKey || e.ctrlKey ? [...v.picked, p] : [p]; shown3(v); v.say() } },
    el('i', { class: 'solid-swatch', style: `background:${b.color || '#cfccc3'}` }), el('span', {}, b.name), eye(!b.hidden, b.hidden ? $t('Show') : $t('Hide'), () => { setBody(v.ydoc, b.id, { hidden: b.hidden ? null : true }); shown3(v); drawList(v) })))

  const drawings = readDrawings(v.ydoc).map((d) => el('div', { class: `solid-step${v.drawing?.id === d.id ? ' on' : ''}`, role: 'button', tabindex: '0', onclick: () => openDrawing(v, d.id) }, svg(DRAWING), el('span', {}, d.name), v.writable ? el('button', { type: 'button', class: 'solid-dots', title: $t('More'), 'aria-label': $t('More for {name}', { name: d.name }), onclick: (e) => { e.stopPropagation(); drawingMenu(v, d, e.currentTarget) } }, svg(icons.more)) : null))

  box.replaceChildren(...[
    part($t('Parameters'), add($t('Add a parameter to use its name in any dimension'), async () => { const name = await promptText({ title: $t('New parameter'), label: $t('Name'), body: $t('Use the name in any dimension, including in formulas: width / 2.'), value: 'width', confirm: $t('Add') }); if (name) addNamed(v, name) }), ...values),
    part($t('Steps'), null, ...(steps.length ? steps : [el('p', { class: 'solid-none' }, $t('None yet'))])),
    bodies.length ? part($t('Bodies'), null, ...bodies) : null,
    bodies.length || drawings.length ? part($t('Drawings'), add($t('A drawing sheet with dimensions'), () => newDrawing(v)), ...drawings) : null
  ].filter(Boolean))
  box.scrollTop = scroll
}
const blur = (e) => { e.stopPropagation(); if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { e.target.value = e.target.defaultValue; e.target.blur() } }
function nudge (v, p, e) {
  const by = { ArrowUp: 1, ArrowDown: -1 }[e.key]
  if (!by || !/^-?[\d.]+$/.test(e.target.value)) return
  e.preventDefault()
  e.target.value = shown(Number(e.target.value) + by * (e.shiftKey ? 10 : 1), 4)
  setValue(v.ydoc, p.id, { value: e.target.value })
}
function addNamed (v, text) {
  const m = /^\s*(\w+)\s*(?:=\s*(.+))?$/.exec(text)
  if (!m) { toast($t('Use letters, numbers and _, starting with a letter.')); return }
  const got = m[2] ? v.named(text) : v.named(`${m[1]} = 10`)
  if (got) v.say()
}
function usedBy (v, name) {
  const word = new RegExp(`(?<![\\w.])${name}(?!\\w)`)
  const s = v.steps.find((x) => STEPS[x.type].fields.some(([key, kind]) => ['size', 'angle', 'count'].includes(kind) && word.test(String(x[key] ?? ''))) || [...(v.sketches.get(x.id)?.values() || [])].some((e) => e.t === 'size' && word.test(String(e.value))))
  return s ? nameOf(s) + numberOf(v, s) : v.values.find((p) => p.name !== name && word.test(p.value))?.name || null
}

// Moves a step, unless that would put it before something it's made from.
function place (v, id, before) {
  if (!id || id === before) return
  const rest = v.steps.filter((s) => s.id !== id)
  const s = v.steps.find((x) => x.id === id)
  const i = before ? rest.findIndex((x) => x.id === before) : rest.length
  const needs = uses(s)
  const late = rest.slice(i).find((x) => needs.has(x.id))
  const early = rest.slice(0, i).find((x) => uses(x).has(id))
  if (late || early) { const o = late || early; toast(late ? $t('{nameOf} depends on {nameOf2}, so it must come after it.', { nameOf: nameOf(s), nameOf2: nameOf(o) }) : $t('{nameOf} depends on {nameOf2}, so it must come after it.', { nameOf: nameOf(o), nameOf2: nameOf(s) })); return }
  moveStep(v.ydoc, id, before)
}
const shift = (v, s, by) => { const i = v.steps.findIndex((x) => x.id === s.id); if (by < 0 && i > 0) place(v, s.id, v.steps[i - 1].id); if (by > 0 && i < v.steps.length - 1) place(v, s.id, v.steps[i + 2]?.id || null) }

function stepMenu (v, s, at) {
  const later = v.steps.filter((x) => x.id !== s.id && uses(x).has(s.id))
  openMenu(at, [
    s.type === 'sketch' ? { label: $t('Edit sketch'), icon: STEP_ICONS.sketch, onSelect: () => drawIn(v, s.id) } : { label: $t('Edit'), icon: STEP_ICONS[s.type], onSelect: () => editStep(v, s.id) },
    { label: $t('Rename…'), onSelect: async () => { const name = await promptText({ title: $t('Rename'), label: $t('Name'), value: nameOf(s) }); if (name != null) setStep(v.ydoc, s.id, { name: name.trim() || null }) } },
    { label: s.skip ? $t('Unsuppress') : $t('Suppress'), hint: $t('Calculates the model without this step'), onSelect: () => setStep(v.ydoc, s.id, { skip: s.skip ? null : true }) },
    { label: $t('Move earlier'), hint: $t('Alt ↑'), disabled: v.steps[0].id === s.id, onSelect: () => shift(v, s, -1) },
    { label: $t('Move later'), hint: $t('Alt ↓'), disabled: v.steps.at(-1).id === s.id, onSelect: () => shift(v, s, 1) },
    { sep: true },
    { label: $t('Delete'), hint: later.length ? $t('{laterCount} dependent step{laterCount, plural, one { is} other {s are}}', { laterCount: later.length }) : '', danger: true, onSelect: () => dropStep(v, s.id) }
  ], { label: nameOf(s) })
  void work
}
