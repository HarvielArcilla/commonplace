// Go to anything: one box, from anywhere (Ctrl+K or ⌘K), that finds files,
// folders and tasks by name, words inside files (drive/words.js), and
// things to do ("new spreadsheet", a page of the settings). It belongs to
// the shell, so it's the same over the Drive and over any file.

import { $t } from '@commonplace/words'
import { el, svg, ago, cleanError, toast } from './ui.js'
import { icons, kindIcon } from './icons.js'
import { state, cp } from './state.js'

export const KEY = cp.platform === 'darwin' ? '⌘K' : $t('Ctrl K')
const FEW = 8
const RECENT = 7

let hooks = { open: () => {}, folder: () => {}, commands: () => [], all: () => {} }
export function initGo (h) { hooks = h }

let box = null
export function openGo (start = '') {
  if (box) { box.close(); return }
  const input = el('input', { type: 'text', class: 'go-input', placeholder: $t('Search files, their contents and commands'), 'aria-label': $t('Search and commands'), role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'go-list', autocomplete: 'off', spellcheck: 'false', value: start, oninput: () => draw() })
  const list = el('div', { id: 'go-list', class: 'go-list', role: 'listbox', 'aria-label': $t('Results') })
  const d = box = el('dialog', { class: 'go', 'aria-label': $t('Search and commands') }, el('div', { class: 'go-head' }, svg(icons.search), input), list)
  const before = document.activeElement
  let items = [] // { node, run(how) }
  let on = 0
  let inside = { q: null, hits: [] }
  let asked = 0

  const choose = (n) => {
    if (!items.length) return
    on = (n + items.length) % items.length
    items.forEach((x, i) => x.node.setAttribute('aria-selected', String(i === on)))
    items[on].node.scrollIntoView({ block: 'nearest' })
    input.setAttribute('aria-activedescendant', items[on].node.id)
  }
  const run = async (x, how) => {
    d.close()
    try { await x.run(how) } catch (err) { toast(cleanError(err)) }
  }
  const row = ({ icon, name, note = '', words = null, run: go }) => {
    const x = { run: go }
    x.node = el('div', { class: 'go-item', role: 'option', id: `go-${items.length}`, onmousemove: () => { if (items[on] !== x) choose(items.indexOf(x)) }, onclick: (e) => run(x, how(e)) },
      icon, el('span', { class: 'go-text' }, el('span', { class: 'go-name' }, name), words ? el('span', { class: 'go-words' }, ...words) : null), el('span', { class: 'go-note' }, note))
    items.push(x)
    return x.node
  }

  const fileRow = (f, extra = {}) => {
    const icon = svg(kindIcon(f.kind, f.thumb?.kind))
    icon.classList.add(`kind-${f.kind}`)
    return row({ icon, name: f.title || $t('Untitled'), note: placeOf(f), run: (how) => hooks.open(f.docId, { how }), ...extra })
  }

  function draw () {
    const q = input.value.trim()
    items = []
    const out = []
    const group = (name, nodes) => { if (nodes.length) out.push(el('p', { class: 'go-heading', role: 'presentation' }, name), ...nodes) }
    if (!q) {
      group($t('Recent'), state.files.filter(seen).sort((a, b) => (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0)).slice(0, RECENT).map((f) => fileRow(f, { note: ago(f.lastOpenedAt || f.lastActivityAt) })))
      group($t('Actions'), hooks.commands().slice(0, 4).map(commandRow))
    } else {
      const names = best(q, [
        ...state.files.filter(shown).map((f) => ({ id: f.docId, name: f.title || $t('Untitled'), at: f.lastActivityAt, less: f.kind === 'task' ? 12 : 0, make: () => fileRow(f) })),
        ...state.folders.filter((f) => !f.project).map((f) => ({ name: f.name, at: f.createdAt, make: () => row({ icon: svg(f.shared ? icons.sharedFolder : icons.folder), name: f.name, note: $t('Folder'), run: () => hooks.folder(f.id) }) }))
      ])
      const top = names.slice(0, FEW)
      group($t('Names'), top.map((x) => x.make()))
      if (inside.q !== q) look(q)
      group($t('File contents'), (inside.q && q.startsWith(inside.q) ? inside.hits : []).map((h) => { const f = state.files.find((x) => x.docId === h.docId); return f && shown(f) && !top.some((x) => x.id === f.docId) ? fileRow(f, { words: marked(h), run: (how) => hooks.open(f.docId, { how, find: h.word }) }) : null }).filter(Boolean))
      group($t('Actions'), best(q, hooks.commands().map((c) => ({ ...c, name: c.name, also: c.words, make: () => commandRow(c) }))).slice(0, 5).map((x) => x.make()))
      if (names.length > FEW) group('', [row({ icon: svg(icons.list), name: $t('All {namesCount} with “{q}” in their name', { namesCount: names.length, q }), run: () => hooks.all(q) })])
      if (!items.length) out.push(el('p', { class: 'go-none' }, inside.q === q ? $t('No results for “{q}”.', { q }) : $t('Checking…')))
    }
    list.replaceChildren(...out)
    choose(0)
  }
  const commandRow = (c) => row({ icon: typeof c.icon === 'string' ? svg(c.icon) : c.icon, name: c.name, note: c.note || '', run: c.run })

  async function look (q) {
    const n = ++asked
    await new Promise((resolve) => setTimeout(resolve, 90)) // (not at every letter)
    if (n !== asked || !d.open) return
    const hits = await cp.findWords(q).catch((err) => { console.warn('find:', err); return [] })
    if (n !== asked || !d.open) return
    inside = { q, hits }
    const at = on
    draw()
    choose(Math.min(at, items.length - 1))
  }

  d.addEventListener('keydown', (e) => {
    if (e.isComposing) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); choose(on + (e.key === 'ArrowDown' ? 1 : -1)) }
    if (e.key === 'Enter' && items[on]) { e.preventDefault(); run(items[on], how(e)) }
  })
  d.addEventListener('mousedown', (e) => { if (e.target === d) d.close() })
  d.addEventListener('close', () => { box = null; asked++; d.remove(); before?.focus?.({ preventScroll: true }) })
  document.body.append(d)
  d.showModal()
  input.focus()
  draw()
}

const how = (e) => (e.metaKey || e.ctrlKey ? 'behind' : e.shiftKey ? 'beside' : null)
const shown = (f) => !f.trashedAt && f.kind !== 'folder' && f.supported && !f.waitingForPeer && !(f.kind === 'requests' && f.org)
const seen = (f) => shown(f) && f.kind !== 'task'

// The folder it's in, or the project for a task.
function placeOf (f) {
  if (f.kind === 'task') return f.projects?.find((p) => !p.linked)?.title || $t('Task')
  if (f.kind === 'project') return $t('Project')
  return state.folders.find((x) => x.id === f.folderId)?.name || ''
}

const simple = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')

// Those with every word of q in their name: a name that starts with it
// first, then words that do; what's been used lately before what hasn't.
export function best (q, all, now = Date.now()) {
  const words = simple(q).split(/\s+/).filter(Boolean)
  const whole = words.join(' ')
  const out = []
  for (const x of all) {
    const name = simple(x.name)
    const also = simple(x.also)
    let score = name === whole ? 60 : name.startsWith(whole) ? 40 : 0
    let ok = true
    for (const w of words) {
      const at = name.indexOf(w)
      if (at < 0 && !also.includes(w)) { ok = false; break }
      if (at === 0 || (at > 0 && !/[\p{L}\p{N}]/u.test(name[at - 1]))) score += 14
      else if (at > 0) score += 4
    }
    if (!ok) continue
    const days = x.at ? Math.max(0, (now - x.at) / 864e5) : 90
    out.push({ ...x, score: score + 16 / (1 + days / 7) - Math.min(8, name.length / 12) - (x.less || 0) })
  }
  return out.sort((a, b) => b.score - a.score)
}

// Some words around a hit, with what was looked for marked.
const marked = ({ before, word, after }) => [before, el('mark', {}, word), after]
