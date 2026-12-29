// A form to fill in, the same in the app and on the page a browser loads: a
// page of it at a time, with only the questions that are asked. The app and
// that page each give their own way to make things (el) and words.

import { isBlank, pagesIn, shown, wrongIn } from './flow.js'

export const MOST_LETTERS = 10000
export const MOST_FILE = 25 * 1024 * 1024
export const MOST_FILES = 5

// words: { answer, choose, required, back, next, page(n, of), up, down,
//   addFile, remove, needsApp, wrong(what, q) }.
// answers: filled in place. head: what's above the first page. foot(): what's
// under the last. files: whether they can be attached here.
// Returns { node, check() (true, or shows what isn't right), answered() }.
export function fillIn ({ el, words, questions: all, answers, head = null, foot = () => null, disabled = false, files = true, changed = () => {} }) {
  const questions = files ? all : all.map((q) => (q.type === 'file' ? { ...q, required: false } : q))
  const pages = pagesIn(questions)
  const cards = new Map()
  const off = disabled || null
  let at = 0
  const node = el('div', { class: 'form-page' })

  const on = () => shown(questions, answers)
  const open = (ids = on()) => pages.map((_p, i) => i).filter((i) => (!pages[i].page || ids.has(pages[i].page.id)) && (pages[i].questions.some((q) => ids.has(q.id)) || pages[i].page))
  const set = (q, v) => { answers[q.id] = v; mark(q.id, null); changed(); refresh() }

  function mark (id, what) {
    const c = cards.get(id)
    if (!c) return
    c.classList.toggle('missing', Boolean(what))
    c.querySelector('.q-wrong').textContent = what ? words.wrong(what, questions.find((q) => q.id === id)) : ''
  }
  // Only what's asked now, without drawing any of it again.
  function refresh () {
    const ids = on()
    for (const [id, c] of cards) c.hidden = !ids.has(id)
    const list = open(ids)
    const i = list.indexOf(at)
    nav.hidden = list.length < 2
    back.hidden = i <= 0
    next.hidden = i >= list.length - 1
    count.textContent = words.page(i + 1, list.length)
    end.hidden = i < list.length - 1
  }
  function go (i) {
    at = i
    const { page, questions: list } = pages[at]
    cards.clear()
    for (const q of list) cards.set(q.id, card(q))
    node.replaceChildren(...[
      open()[0] === at ? head : null,
      page ? el('div', { class: 'form-card form-part' }, el('h2', {}, page.title || ''), page.help ? el('p', { class: 'form-description' }, page.help) : null) : null,
      ...cards.values(), nav, end
    ].filter(Boolean))
    refresh()
  }
  // Shows the first thing that isn't right, among these (or all).
  function check (some = questions) {
    const bad = wrongIn(questions, answers)
    const first = some.find((q) => bad.has(q.id))
    if (!first) return true
    const i = pages.findIndex((p) => p.questions.includes(first))
    if (i !== at) go(i)
    for (const q of pages[i].questions) mark(q.id, bad.get(q.id))
    const c = cards.get(first.id)
    c.scrollIntoView({ block: 'center', behavior: 'smooth' })
    c.querySelector('input, textarea, select, button')?.focus({ preventScroll: true })
    return false
  }
  const turn = (by) => {
    if (by > 0 && !disabled && !check(pages[at].questions)) return
    const list = open()
    go(list[Math.max(0, Math.min(list.length - 1, list.indexOf(at) + by))])
    node.firstElementChild?.scrollIntoView({ block: 'nearest' })
  }
  const back = el('button', { type: 'button', class: 'btn plain', onclick: () => turn(-1) }, words.back)
  const next = el('button', { type: 'button', class: 'btn', onclick: () => turn(1) }, words.next)
  const count = el('span', { class: 'form-fine' })
  const nav = el('div', { class: 'form-turn' }, back, next, count)
  const end = el('div', { class: 'form-end' }, foot())

  function card (q) {
    const id = `q-${q.id}`
    const group = !['short', 'long', 'email', 'number', 'date', 'time', 'dropdown'].includes(q.type)
    const title = [q.title, q.required ? el('span', { class: 'req', 'aria-label': ` ${words.required}` }, ' *') : null].filter(Boolean)
    const rest = [q.help ? el('p', { class: 'q-help' }, q.help) : null, input(q, id), el('p', { class: 'q-wrong', role: 'alert' })]
    return group ? el('fieldset', { class: 'form-card', 'data-q': q.id }, el('legend', { class: 'q-title' }, ...title), ...rest) : el('div', { class: 'form-card', 'data-q': q.id }, el('label', { class: 'q-title', for: id }, ...title), ...rest)
  }

  function input (q, id) {
    const was = answers[q.id]
    const typed = (type, more = {}) => el('input', { id, type, class: 'a-text', disabled: off, value: was ?? null, oninput: (e) => set(q, e.target.value), ...more })
    const pick = (type, value, label, checked, onchange) => el('label', { class: 'a-option' }, el('input', { type, name: id, value, disabled: off, checked: checked || null, onchange }), el('span', {}, label))
    switch (q.type) {
      case 'long': return el('textarea', { id, class: 'a-text', rows: '3', maxlength: String(MOST_LETTERS), disabled: off, placeholder: words.answer, oninput: (e) => set(q, e.target.value) }, was || '')
      case 'date': return typed('date', { class: 'a-date' })
      case 'time': return typed('time', { class: 'a-date' })
      case 'email': return typed('email', { placeholder: words.email, autocomplete: 'email', maxlength: '254' })
      case 'number': return typed('text', { class: 'a-text a-number', inputmode: 'decimal', oninput: (e) => set(q, e.target.value.trim() === '' ? null : Number.isFinite(Number(e.target.value.replace(',', '.'))) ? Number(e.target.value.replace(',', '.')) : e.target.value) })
      case 'choice': return el('div', { class: 'a-options' }, ...q.options.map((o) => pick('radio', o, o, was === o, () => set(q, o))))
      case 'checkboxes': return el('div', { class: 'a-options' }, ...q.options.map((o) => pick('checkbox', o, o, was?.includes(o), (e) => set(q, q.options.filter((x) => (x === o ? e.target.checked : answers[q.id]?.includes(x)))))))
      case 'dropdown': return el('select', { id, class: 'tool-select a-select', disabled: off, onchange: (e) => set(q, e.target.value || null) }, el('option', { value: '' }, words.choose), ...q.options.map((o) => el('option', { value: o, selected: o === was || null }, o)))
      case 'scale': return el('div', { class: 'a-scale' }, q.lowLabel ? el('span', { class: 'scale-label' }, q.lowLabel) : null, ...Array.from({ length: q.high - q.low + 1 }, (_, i) => q.low + i).map((n) => el('label', { class: 'scale-step' }, el('span', {}, String(n)), el('input', { type: 'radio', name: id, disabled: off, checked: was === n || null, onchange: () => set(q, n) }))), q.highLabel ? el('span', { class: 'scale-label' }, q.highLabel) : null)
      case 'rating': {
        const stars = Array.from({ length: q.high }, (_, i) => el('label', { class: 'a-star' }, el('input', { type: 'radio', name: id, disabled: off, checked: was === i + 1 || null, 'aria-label': `${i + 1} / ${q.high}`, onchange: () => { set(q, i + 1); light(i + 1) } }), el('span', { 'aria-hidden': 'true' }, '★')))
        const light = (n) => stars.forEach((s, i) => s.classList.toggle('on', i < n))
        light(was || 0)
        return el('div', { class: 'a-stars' }, ...stars)
      }
      case 'grid': return el('div', { class: 'a-grid' }, el('table', {}, el('thead', {}, el('tr', {}, el('td', {}), ...q.options.map((o) => el('th', { scope: 'col' }, o)))), el('tbody', {}, ...q.rows.map((r, i) => el('tr', {}, el('th', { scope: 'row' }, r), ...q.options.map((o) => el('td', {}, el('input', { type: 'radio', name: `${id}-${i}`, disabled: off, 'aria-label': `${r}: ${o}`, checked: was?.[r] === o || null, onchange: () => set(q, { ...answers[q.id], [r]: o }) }))))))))
      case 'ranking': return ranking(q)
      case 'file': return files ? attaching(q) : el('p', { class: 'q-help' }, words.needsApp)
      default: return typed('text', { placeholder: words.answer, maxlength: String(MOST_LETTERS) })
    }
  }

  // In order, the first one first. (It's an answer once something's moved, or
  // the order that's there is said to be right.)
  function ranking (q) {
    const box = el('ol', { class: 'a-ranking' })
    const draw = () => {
      const list = answers[q.id] || q.options
      const move = (i, by) => { const n = [...list]; [n[i], n[i + by]] = [n[i + by], n[i]]; set(q, n); draw(); box.children[i + by].querySelectorAll('button')[by > 0 ? 1 : 0]?.focus() }
      box.classList.toggle('unset', isBlank(answers[q.id]))
      box.replaceChildren(...list.map((o, i) => el('li', {}, el('span', {}, o),
        el('button', { type: 'button', class: 'btn btn-quiet btn-icon plain', disabled: off || i === 0 || null, 'aria-label': words.up(o), title: words.up(o), onclick: () => move(i, -1) }, '↑'),
        el('button', { type: 'button', class: 'btn btn-quiet btn-icon plain', disabled: off || i === list.length - 1 || null, 'aria-label': words.down(o), title: words.down(o), onclick: () => move(i, 1) }, '↓'))))
    }
    draw()
    return box
  }

  function attaching (q) {
    const box = el('div', { class: 'a-files' })
    const draw = () => {
      const list = answers[q.id] || []
      const chooser = el('input', { type: 'file', multiple: true, hidden: true, onchange: () => { const all = [...list, ...chooser.files]; const fit = all.filter((f) => f.size <= MOST_FILE).slice(0, MOST_FILES); set(q, fit); draw(); if (fit.length < all.length) box.append(el('p', { class: 'q-wrong' }, words.tooBig)) } })
      box.replaceChildren(...list.map((f, i) => el('div', { class: 'a-file' }, el('span', {}, f.name), el('button', { type: 'button', class: 'btn btn-quiet plain', onclick: () => { set(q, list.filter((_x, k) => k !== i)); draw() } }, words.remove))), list.length < MOST_FILES ? el('button', { type: 'button', class: 'btn', disabled: off, onclick: () => chooser.click() }, words.addFile) : '', chooser)
    }
    draw()
    return box
  }

  go(open()[0] ?? 0)
  return {
    node,
    check: () => check(),
    show (id) { const i = pages.findIndex((p) => p.page?.id === id || p.questions.some((q) => q.id === id)); if (i >= 0 && i !== at) go(i) },
    // Only what was asked and answered.
    answered () { const ids = on(); return Object.fromEntries(questions.filter((q) => q.type !== 'page' && ids.has(q.id) && !isBlank(answers[q.id])).map((q) => [q.id, answers[q.id]])) }
  }
}
