// The storage limit, as it's shown: setting it (Settings → Storage), what's
// said when it's near and when it's reached, and choosing files to remove
// from this computer. What it does by itself is in drive/src/room.js.

import { $t, listed } from '@commonplace/words'
import { $, el, toast, ago, dialog, confirmAction, cleanError } from './ui.js'
import { cp, state, formatBytes } from './state.js'
import { openStory } from './story.js'

const GB = 1024 ** 3
const SIZES = [5, 10, 25, 50, 100, 250, 500]
const QUIET = 'commonplace.room.quiet' // "Don't show again", for the first notice
const settings = (page) => window.dispatchEvent(new CustomEvent('commonplace:settings', { detail: { page } }))
const link = (label, onclick) => el('button', { type: 'button', class: 'link-button', onclick }, label)

// How much commonplace may use: a list to pick from. (r: what cp.room() says.)
export const limitPicker = (r, more = {}, ...others) => el('select', { class: 'tool-select', 'aria-label': $t('Storage limit'), ...more },
  el('option', { value: '0', selected: r.limit == null || null }, $t('No limit')),
  ...[...new Set([...SIZES.map((n) => n * GB).filter((n) => n >= r.lowest), ...(r.limit != null ? [r.limit] : [])])].sort((a, b) => a - b).map((n) => el('option', { value: String(n), selected: n === r.limit || null }, formatBytes(n))),
  ...others)

// ---- Settings → Storage ----------------------------------------------------------------

export async function renderRoom () {
  const [r, home] = await Promise.all([cp.room(), cp.home()])
  if (home.on) {
    $('#storage-limit').replaceChildren(el('p', { class: 'fineprint-plain' }, $t('This computer is your home server, so it keeps all of your files and has no limit. It always leaves some of the disk free.')))
    return
  }
  const on = r.limit != null
  const pick = limitPicker(r, { onchange: () => (pick.value === 'other' ? other() : set(Number(pick.value))) }, el('option', { value: 'other' }, $t('Other…')))
  const set = async (bytes) => { try { await cp.setRoomLimit(bytes) } catch (err) { toast(cleanError(err)) } renderRoom() }
  const other = async () => {
    const res = await dialog({
      title: $t('Storage limit'),
      body: $t('The lowest you can set right now is {lowest}.', { lowest: formatBytes(r.lowest) }),
      fields: [el('label', { class: 'field' }, $t('Limit in GB'), el('input', { name: 'gb', type: 'number', min: '1', step: '1', value: String(Math.round((r.limit || 50 * GB) / GB)) }))],
      confirm: $t('Set limit'),
      validate: (d) => (Number(d.gb) * GB >= r.lowest ? null : $t('The lowest you can set right now is {lowest}.', { lowest: formatBytes(r.lowest) }))
    })
    if (res?.action === 'confirm') set(Number(res.data.gb) * GB); else renderRoom()
  }
  const part = on ? Math.min(1, r.used / r.limit) : 0
  $('#storage-limit').replaceChildren(...[
    el('div', { class: 'space-limit-row' }, el('span', {}, $t('commonplace may use')), pick),
    on ? el('div', { class: `space-limit-bar${part > 0.8 ? ' near' : ''}`, role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(part * 100)), 'aria-label': $t('Storage used') }, el('i', { style: `width:${part * 100}%` })) : null,
    on ? el('p', { class: 'fineprint-plain' }, $t('{used} of {limit} used.', { used: formatBytes(r.used), limit: formatBytes(r.limit) }) + (r.moved.files ? ' ' + $t('{n, plural, one {# file} other {# files}} ({bytes}) kept only on {name}.', { name: listed(r.alwaysOn.map((c) => c.name)) || $t('another computer'), n: r.moved.files, bytes: formatBytes(r.moved.bytes) }) : '')) : null,
    el('p', { class: 'fineprint-plain' }, r.alwaysOn.length
      ? $t('Near the limit, photos, videos and other uploads you haven’t opened for a while are kept only on {name}. They stay in your Drive and download when you open them. Documents always stay here.', { name: listed(r.alwaysOn.map((c) => c.name)) })
      : $t('Without a home server or a relay, commonplace never removes a file by itself. When space runs out, new files wait and you’re asked what to do.'), ' ', link($t('How it works'), () => openStory('room'))),
    el('div', { class: 'computer-actions' }, el('button', { type: 'button', class: 'btn btn-quiet', onclick: chooseFiles }, $t('Choose files to remove…')))
  ].filter(Boolean))
}

// ---- what's said ----------------------------------------------------------------------------

const REST_MS = 30 * 60e3 // once answered, not asked again for this long (files that wait still say so)
let up = false
let asked = 0
let told = false // that it's near, since the app was opened
// Called when how near it is changes. Once when it first comes near (until
// it's asked not to), and whenever something is waiting for room.
export async function roomChanged () {
  if ($('#profile-dialog')?.open) renderRoom().catch(() => {})
  if (up) return
  up = true
  try {
    const r = await cp.room()
    if (r.level === 'near' && !told && !quiet()) { told = true; await near(r) }
    if (r.level === 'full' && Date.now() - asked > REST_MS) { await full(r); asked = Date.now() }
  } finally { up = false }
}
const quiet = () => { try { return localStorage.getItem(QUIET) === '1' } catch { return false } }

async function near (r) {
  const never = el('input', { type: 'checkbox', name: 'never' })
  const res = await dialog({
    title: $t('You’re close to your storage limit'),
    body: r.alwaysOn.length
      ? $t('commonplace uses {used} of {limit}. Files you haven’t opened for a while will move to {name}, and come back when you open them.', { used: formatBytes(r.used), limit: formatBytes(r.limit), name: (r.alwaysOn.find((c) => c.online) || r.alwaysOn[0]).name })
      : $t('commonplace uses {used} of {limit}. When it’s full, new files will wait until there’s room. Nothing is removed without asking you.', { used: formatBytes(r.used), limit: formatBytes(r.limit) }),
    fields: [el('label', { class: 'check' }, never, $t('Don’t show again'))],
    confirm: $t('OK'),
    cancel: null,
    extraActions: [{ label: $t('Storage settings'), value: 'settings' }]
  })
  if (never.checked) try { localStorage.setItem(QUIET, '1') } catch {}
  if (res?.action === 'settings') settings('storage')
}

export async function full (r = null) {
  r ||= await cp.room()
  const res = await dialog({
    title: $t('You’ve reached your {limit} limit', { limit: formatBytes(r.limit) }),
    body: $t('New files are paused until there’s room. What you type is still saved.'),
    confirm: $t('Choose files to remove…'),
    cancel: $t('Not now'),
    wide: true,
    extraActions: [{ label: $t('Raise the limit'), value: 'storage' }, ...(r.alwaysOn.length ? [] : [{ label: $t('Set up a home server'), value: 'computers' }])]
  })
  if (res?.action === 'confirm') return chooseFiles()
  if (res) settings(res.action)
}

// ---- choosing ------------------------------------------------------------------------------------

const MEANS = {
  held: (c) => $t('{name} has this. It opens from there.', { name: c.at }),
  other: (c) => $t('{name} uploaded this. You can open it again when someone who has it is online.', { name: c.by || $t('Someone else') }),
  only: () => $t('This may be the only copy. Removing it deletes it.'),
  unsent: (c) => $t('{names} {n, plural, one {doesn’t} other {don’t}} have your latest changes yet.', { names: c.with, n: c.with.includes(',') || / /.test(c.with) ? 2 : 1 })
}

export async function chooseFiles () {
  let list
  try { list = await cp.roomChoices() } catch (err) { toast(cleanError(err)); return }
  if (!list.length) { toast($t('There are no photos, videos or other uploads to remove.')); return }
  const chosen = new Set()
  const sum = el('p', { class: 'space-limit-sum', role: 'status' })
  const said = () => { sum.textContent = $t('{n, plural, =0 {Nothing selected} one {# file selected} other {# files selected}}, {bytes}', { n: chosen.size, bytes: formatBytes(list.filter((c) => chosen.has(c.docId)).reduce((n, c) => n + c.bytes, 0)) }) }
  said()
  const rows = el('ul', { class: 'space-limit-files' }, ...list.slice(0, 200).map((c, i) => {
    const box = el('input', { type: 'checkbox', id: `room-${i}`, disabled: c.how === 'unsent' || null, onchange: () => { if (box.checked) chosen.add(c.docId); else chosen.delete(c.docId); said() } })
    return el('li', {}, box, el('label', { for: `room-${i}` }, el('b', {}, c.title || $t('Untitled')), el('span', { class: c.how === 'only' ? 'only' : null }, MEANS[c.how](c)), c.lastOpenedAt ? el('span', {}, ' ' + $t('Opened {ago}.', { ago: ago(c.lastOpenedAt) })) : null), el('span', { class: 'size' }, formatBytes(c.bytes)))
  }))
  const res = await dialog({ title: $t('Choose files to remove'), body: $t('The largest first. Removing a file frees space on this computer only, unless it says it’s the only copy.'), fields: [rows, sum], confirm: $t('Remove'), wide: true, validate: () => (chosen.size ? null : $t('Select at least one file.')) })
  if (res?.action !== 'confirm') return
  const gone = list.filter((c) => chosen.has(c.docId) && c.how === 'only')
  if (gone.length && !await confirmAction({ title: $t('Delete {n, plural, one {the only copy of “{title}”} other {the only copies of # files}}?', { n: gone.length, title: gone[0].title }), body: $t('No other computer is known to have {n, plural, one {it} other {them}}. This can’t be undone.', { n: gone.length }), confirm: $t('Delete') })) return
  try { const freed = await cp.removeFromHere([...chosen]); toast($t('{bytes} freed', { bytes: formatBytes(freed) })) } catch (err) { toast(cleanError(err)) }
}

// In a file's or folder's menu.
export const keepEntry = (id, on) => ({
  label: $t('Always keep on this computer'),
  checked: Boolean(on),
  hint: $t('Never moved off to make room'),
  onSelect: async () => { try { await cp.keepHere(id, !on) } catch (err) { toast(cleanError(err)) } }
})

cp.onBringing((n, of) => { if (n != null) toast($t('Downloading first: {n} of {of}…', { n: n + 1 > of ? of : n + 1, of }), null, { timeout: 60000 }) })

// ---- once, for someone with a few files and no way back to them ---------------------------------------

const TOLD = 'commonplace.onlyhere'
export async function tellOnlyHere () {
  try { if (localStorage.getItem(TOLD)) return } catch { return }
  if (state.files.filter((f) => f.role === 'owner' && !f.trashedAt && f.kind !== 'folder').length < 5) return
  const [backup, mine, computers] = await Promise.all([cp.backupStatus(), cp.alwaysOn(), cp.listDevices()])
  if (backup.on || mine.length || computers.length > 1) return
  try { localStorage.setItem(TOLD, '1') } catch {}
  toast($t('Your files are only on this computer.'), { label: $t('Protect them…'), run: () => openStory('broken') }, { timeout: 15000 })
}
