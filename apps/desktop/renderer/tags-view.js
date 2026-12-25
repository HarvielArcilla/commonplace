// Tags in the window: the ones a file has, choosing them, and every tag in
// use. (drive/parts/tags.js says what they are.)

import { $t } from '@commonplace/words'
import { el, toast, dialog, promptText, confirmAction, cleanError, openMenu } from './ui.js'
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
  return el('span', { class: 'tag-marks', title: tags.map((t) => $t('{name} ({hasMine, select, true {visible only to you} other {everyone with the file sees it}})', { name: t.name, hasMine: Boolean(t.mine) })).join('\n') },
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
  const input = el('input', { name: 'tag', maxlength: '32', autocomplete: 'off', spellcheck: 'false', placeholder: $t('Type a tag, then press Enter') })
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
      others ? el('button', { type: 'button', class: 'tag-who', disabled: !mayShare || null, title: t.mine ? $t('Visible only to you. Select to show it to everyone with the file.') : $t('Visible to everyone with the file. Select to make it private.'), onclick: () => change(t.name, true, !t.mine) }, t.mine ? $t('only you') : $t('everyone')) : null,
      el('button', { type: 'button', class: 'tag-off', 'aria-label': $t('Remove {name}', { name: t.name }), onclick: () => change(t.name, false) }, '×'))))
    const q = input.value.trim().replace(/^#+/, '').toLowerCase()
    const more = allTags().filter((t) => !tags.some((x) => same(x.name, t.name)) && t.name.toLowerCase().includes(q)).slice(0, 12)
    known.replaceChildren(...more.map((t) => el('button', { type: 'button', class: 'tag-chip tag-add', onclick: () => { input.value = ''; change(t.name, true, !everyone) } }, `#${t.name}`)))
  }
  draw()
  await dialog({
    title: $t('Tags on “{title}”', { title: f.title || $t('Untitled') }),
    fields: [box, el('label', { class: 'field' }, $t('Add a tag'), input), known,
      others && mayShare ? el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: everyone ? '' : null, onchange: (e) => { everyone = e.target.checked; try { localStorage.setItem(EVERYONE, everyone ? '1' : '0') } catch {} } }), $t('Show new tags to everyone who has this file')) : null].filter(Boolean),
    confirm: $t('Done'),
    cancel: null,
    validate: () => { if (input.value.trim()) add(); return null }
  })
}

export function tagMenu (anchor, name, gone) {
  openMenu(anchor, [
    { label: $t('Rename…'), onSelect: async () => { const to = await promptText({ title: $t('Rename #{name}', { name }), label: $t('Name'), value: name, confirm: $t('Rename') }); if (to) { left(await cp.renameTag(name, to)); gone(to) } } },
    { label: $t('Remove from all files…'), danger: true, onSelect: async () => { if (await confirmAction({ title: $t('Remove #{name} from all files?', { name }), body: $t('The files themselves aren’t changed. Where the tag is visible to everyone, it’s removed for everyone.'), confirm: $t('Remove') })) { left(await cp.renameTag(name, '')); gone(null) } } }
  ], { label: `#${name}` })
}
const left = (n) => { if (n) toast($t('{n, plural, one {# file} other {# files}} not changed: you can only view {n, plural, one {it} other {them}}', { n })) }

