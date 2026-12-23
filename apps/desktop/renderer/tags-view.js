// Tags in the window: the ones a file has, choosing them, and every tag in
// use. (drive/parts/tags.js says what they are.)

import { el, svg, toast, dialog, promptText, confirmAction, cleanError, openMenu, plural } from './ui.js'
import { icons } from './icons.js'
import { state, cp, can } from './state.js'

const EVERYONE = 'commonplace.tags.everyone' // which kind was made last
const same = (a, b) => a.toLowerCase() === b.toLowerCase()

// Every tag in use: [{ name, files }], by name.
export function allTags () {
  const out = new Map()
  for (const f of state.files) {
    if (f.trashedAt) continue
    for (const t of f.tags || []) { const k = t.name.toLowerCase(); out.set(k, { name: out.get(k)?.name || t.name, files: (out.get(k)?.files || 0) + 1 }) }
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))
}

// As small text after a file's name: the first two, and how many more.
export function tagMarks (f) {
  const tags = f.tags || []
  if (!tags.length) return null
  const rest = tags.slice(2)
  return el('span', { class: 'tag-marks', title: tags.map((t) => `${t.name} (${t.mine ? 'only you see it' : 'everyone with the file sees it'})`).join('\n') },
    ...tags.slice(0, 2).map((t) => el('span', { class: 'tag-mark' }, `#${t.name}`)), rest.length ? `+${rest.length}` : null)
}

export async function tagsDialog (docId) {
  const file = () => state.files.find((f) => f.docId === docId)
  const f = file()
  if (!f) return
  const others = (f.members || []).length > 1 || f.inSpace
  const mayShare = can(f, 'edit')
  let everyone = false
  try { everyone = mayShare && others && localStorage.getItem(EVERYONE) === '1' } catch {}
  let tags = f.tags || []
  const box = el('div', { class: 'tag-box' })
  const known = el('div', { class: 'tag-known' })
  const input = el('input', { name: 'tag', maxlength: '32', autocomplete: 'off', spellcheck: 'false', placeholder: 'A tag, then Enter' })
  const change = async (name, on, mine) => {
    try { await cp.setTag(docId, name, on, { mine }) } catch (err) { toast(cleanError(err)); return }
    tags = tags.filter((t) => !same(t.name, name))
    if (on) tags = [...tags, { name: name.trim().replace(/^#+\s*/, ''), mine }]
    draw()
  }
  const add = () => { const name = input.value.trim().replace(/^#+/, ''); if (name) change(name, true, !everyone); input.value = '' }
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && input.value.trim()) { e.preventDefault(); add() } })
  input.addEventListener('input', () => draw())
  function draw () {
    box.replaceChildren(...(tags.length ? tags : []).map((t) => el('span', { class: 'tag-chip' }, `#${t.name}`,
      others ? el('button', { type: 'button', class: 'tag-who', disabled: !mayShare || null, title: t.mine ? 'Only you see it. Choose to show it to everyone with the file.' : 'Everyone with the file sees it. Choose to keep it to yourself.', onclick: () => change(t.name, true, !t.mine) }, t.mine ? 'only you' : 'everyone') : null,
      el('button', { type: 'button', class: 'tag-off', 'aria-label': `Take off ${t.name}`, onclick: () => change(t.name, false) }, '×'))))
    const q = input.value.trim().replace(/^#+/, '').toLowerCase()
    const more = allTags().filter((t) => !tags.some((x) => same(x.name, t.name)) && t.name.toLowerCase().includes(q)).slice(0, 12)
    known.replaceChildren(...more.map((t) => el('button', { type: 'button', class: 'tag-chip tag-add', onclick: () => { input.value = ''; change(t.name, true, !everyone) } }, `#${t.name}`)))
  }
  draw()
  await dialog({
    title: `Tags on “${f.title || 'Untitled'}”`,
    fields: [box, el('label', { class: 'field' }, 'Add a tag', input), known,
      others && mayShare ? el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: everyone ? '' : null, onchange: (e) => { everyone = e.target.checked; try { localStorage.setItem(EVERYONE, everyone ? '1' : '0') } catch {} } }), 'New tags are for everyone who has this file') : null].filter(Boolean),
    confirm: 'Done',
    cancel: null,
    validate: () => { if (input.value.trim()) add(); return null }
  })
}

export function tagMenu (anchor, name, gone) {
  openMenu(anchor, [
    { label: 'Rename…', onSelect: async () => { const to = await promptText({ title: `Rename #${name}`, label: 'Name', value: name, confirm: 'Rename' }); if (to) { left(await cp.renameTag(name, to)); gone(to) } } },
    { label: 'Take it off every file…', danger: true, onSelect: async () => { if (await confirmAction({ title: `Take #${name} off every file?`, body: 'The files stay as they are. On files where everyone sees it, it goes for everyone.', confirm: 'Take it off' })) { left(await cp.renameTag(name, '')); gone(null) } } }
  ], { label: `#${name}` })
}
const left = (n) => { if (n) toast(`${plural(n, 'file')} kept it: you can only view ${n === 1 ? 'it' : 'them'}`) }

export const tagIcon = () => svg(icons.tag)
