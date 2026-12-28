// Storage, the people whose files take space here, blocking, and this
// computer's limits. Those are drawn from the policy's own list of fields
// into the page that shows their group, so a new limit added in
// drive/policy.js shows up by itself.

import { $t, locale } from '@commonplace/words'
import { $, el, toast, confirmAction, cleanError } from './ui.js'
import { cp, state, formatBytes } from './state.js'
import { checkInto } from './connection-check.js'

const MB = 1024 * 1024
const GB = 1024 * MB

// ---- storage -------------------------------------------------------------------

export async function renderStorage () {
  const u = await cp.storageUsage()
  $('#storage-summary').textContent = $t('commonplace uses {formatBytes} on this computer ({formatBytes2} for uploaded files). {isFree, select, true {{formatBytes3} free on this disk.} other {}}', { formatBytes: formatBytes(u.used), formatBytes2: formatBytes(u.uploads), formatBytes3: u.free != null ? formatBytes(u.free) : '', isFree: u.free != null })
  const top = u.files.filter((f) => f.bytes > 0).slice(0, 6)
  $('#storage-list').replaceChildren(...top.map((f) => el('li', { class: 'person' },
    el('span', { class: 'person-name' }, f.title || $t('Untitled'), el('span', { class: 'person-note' }, $t('{formatBytes}{hasHeld, select, true { · paused} other {}}', { formatBytes: formatBytes(f.bytes), hasHeld: Boolean(f.held) }))),
    storageAction(f))))

  const people = u.people.filter((p) => !u.blocked.some((b) => b.userId === p.userId)).slice(0, 5)
  $('#storage-people-title').hidden = !people.length
  $('#storage-people').replaceChildren(...people.map((p) => el('li', { class: 'person' },
    el('span', { class: 'person-name' }, p.name, el('span', { class: 'person-note' }, $t('{formatBytes} in {files, plural, one {# file} other {# files}}', { formatBytes: formatBytes(p.bytes), files: p.files }))),
    el('button', { type: 'button', class: 'btn btn-quiet btn-danger', onclick: () => block(p) }, $t('Block')))))

  $('#storage-blocked-title').hidden = $('#storage-blocked-note').hidden = !u.blocked.length
  $('#storage-blocked').replaceChildren(...u.blocked.map((b) => el('li', { class: 'person' },
    el('span', { class: 'person-name' }, b.name, el('span', { class: 'person-note' }, $t('Blocked {value}', { value: new Date(b.at).toLocaleDateString(locale()) }))),
    el('button', { type: 'button', class: 'btn btn-quiet', onclick: async () => { await cp.unblockPerson(b.userId); toast($t('Unblocked {name}', { name: b.name })); renderStorage() } }, $t('Unblock')))))
}

function storageAction (f) {
  if (f.held && f.heldReason !== 'blocked') return el('button', { type: 'button', class: 'btn btn-quiet', onclick: async () => { try { await cp.keepSyncing(f.docId) } catch (err) { toast(cleanError(err)) } renderStorage() } }, $t('Keep syncing'))
  if (!f.contentBytes || f.mine) return null
  return el('button', { type: 'button', class: 'btn btn-quiet', onclick: async () => { await cp.removeDownloadedCopy(f.docId); toast($t('{formatBytes} freed', { formatBytes: formatBytes(f.contentBytes) })); renderStorage() } }, $t('Remove copy'))
}

async function block (p) {
  const ok = await confirmAction({
    title: $t('Block {name}?', { name: p.name }),
    body: $t('Their files stop syncing on this computer, their uploads never download, and this computer stops exchanging anything with them. Their edits to files that other people own still arrive, through other people. You can unblock them here at any time.'),
    confirm: $t('Block')
  })
  if (!ok) return
  try { await cp.blockPerson(p.userId, p.name); toast($t('Blocked {name}', { name: p.name })) } catch (err) { toast(cleanError(err)) }
  renderStorage()
}

// ---- network -----------------------------------------------------------------------

export async function renderNetwork () {
  const n = await cp.getNetwork()
  $('#network-summary').textContent = [
    $t('Connected to {connections, plural, one {# computer} other {# computers}} right now.', { connections: n.connections }),
    n.remembered ? $t('Remembers {remembered, plural, one {# computer} other {# computers}} on the network for faster reconnection.', { remembered: n.remembered }) : null,
    n.overridden ? $t('commonplace was started with a custom bootstrap list (COMMONPLACE_BOOTSTRAP), which overrides these settings.') : null
  ].filter(Boolean).join(' ')
  $('#network-relays-only').checked = n.relaysOnly
  $('#network-without-relay').textContent = !n.withoutRelay ? $t('Computers on your own network still find each other directly.')
    : $t('{withoutRelay, plural, one {# file} other {# files}} you share {withoutRelay, plural, one {has} other {have}} no always-on computer: {hasRelaysOnly, select, true {only computers on your local network receive changes to} other {with this setting, only computers on your local network would receive changes to}} {withoutRelay, plural, one {it} other {them}}.', { withoutRelay: n.withoutRelay, hasRelaysOnly: Boolean(n.relaysOnly) }) + ' '
  $('#network-bootstrap').value = n.bootstrap.join('\n')
  $('#network-public').checked = n.publicBootstrap
  $('#network-stun').value = (n.stun || []).join('\n')
  $('#network-introducers').value = n.introducers.join('\n')
  $('#network-link-page').value = n.linkPage
}

$('#network-relays-only').addEventListener('change', async (e) => {
  try {
    await cp.setNetwork({ relaysOnly: e.target.checked })
    toast(e.target.checked ? $t('Your address is now hidden from people you share with') : $t('Direct connections are on again'))
  } catch (err) { toast(cleanError(err)) }
  renderNetwork()
})

$('#network-check').addEventListener('click', () => checkInto($('#network-findings')))

$('#network-stun-save').addEventListener('click', async () => {
  try {
    await cp.setNetwork({ stun: $('#network-stun').value })
    toast($t('Saved. Applies to new calls.'))
  } catch (err) { toast(cleanError(err)) }
  renderNetwork()
})

$('#network-links-save').addEventListener('click', async () => {
  try {
    await cp.setNetwork({ introducers: $('#network-introducers').value, linkPage: $('#network-link-page').value })
    toast($t('Saved. Applies to browser links you create from now on.'))
  } catch (err) { toast(cleanError(err)) }
  renderNetwork()
})

$('#network-save').addEventListener('click', async () => {
  try {
    await cp.setNetwork({ bootstrap: $('#network-bootstrap').value, publicBootstrap: $('#network-public').checked })
    toast($t('Saved. Applies the next time commonplace starts.'))
  } catch (err) { toast(cleanError(err)) }
  renderNetwork()
})

$('#network-forget').addEventListener('click', async () => {
  await cp.forgetNetworkNodes()
  toast($t('Cleared'))
  renderNetwork()
})

document.querySelector('#profile-network [data-goto]').addEventListener('click', () => window.dispatchEvent(new CustomEvent('commonplace:settings', { detail: { page: 'relays' } })))

// ---- limits ------------------------------------------------------------------------

export async function renderLimits () {
  const p = await cp.getPolicy()
  state.trashDays = p.values.trashDays
  for (const box of document.querySelectorAll('[data-limits]')) {
    const groups = box.dataset.limits.split(' ')
    box.replaceChildren(...groups.map((group) => el('fieldset', { class: 'limits-group' },
      groups.length > 1 ? el('legend', {}, p.groups[group]) : null,
      ...Object.entries(p.fields).filter(([, f]) => f.group === group).map(([key, f]) => fieldRow(key, f, p.values[key], p.defaults[key])))))
  }
  renderLevels(p)
}

// Ready-made sets of limits. One's marked while the limits are still its.
function renderLevels (p) {
  const box = $('#safety-levels')
  const had = box.contains(document.activeElement)
  const ids = Object.keys(p.levels)
  const choose = async (id) => {
    if (!p.level && !await confirmAction({ title: $t('Switch to {name}?', { name: p.levels[id].name }), body: $t('This replaces your custom limits. Other settings aren’t affected.'), confirm: $t('Change'), danger: false })) return
    await cp.setPolicy(p.levels[id].values)
    await renderLimits()
    $('#safety-levels [aria-checked="true"]')?.focus()
  }
  box.replaceChildren(...ids.map((id, i) => el('button', { type: 'button', class: 'safety-level', role: 'radio', 'aria-checked': String(p.level === id), tabindex: p.level === id || (!p.level && !i) ? '0' : '-1', onclick: () => choose(id) },
    el('strong', {}, p.levels[id].name), el('span', {}, p.levels[id].says))),
  p.level ? '' : el('p', { class: 'fineprint-plain' }, $t('You’re using custom limits, shown below.')))
  box.onkeydown = (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const all = [...box.querySelectorAll('.safety-level')]
    all[(all.indexOf(document.activeElement) + step + all.length) % all.length].focus()
  }
  if (had && !box.contains(document.activeElement)) box.querySelector('[tabindex="0"]').focus()
}

function fieldRow (key, f, value, fallback) {
  const save = async (v) => {
    try {
      const next = await cp.setPolicy({ [key]: v })
      toast(next.values[key] !== v ? $t('Must be between {describe} and {describe2}', { describe: describe(f, f.min), describe2: describe(f, f.max) }) : $t('Saved'))
      renderLimits()
    } catch (err) { toast(cleanError(err)) }
  }
  const hint = [f.hint, value !== fallback ? $t('Default: {describe}.', { describe: describe(f, fallback) }) : null].filter(Boolean).join(' ')
  if (f.kind === 'bool') {
    return el('div', { class: 'limit' },
      el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: value || null, onchange: (e) => save(e.target.checked) }), f.label),
      hint ? el('p', { class: 'limit-hint' }, hint) : null)
  }
  if (f.kind === 'count') {
    return el('div', { class: 'limit' },
      el('label', { class: 'limit-label' }, f.label,
        el('input', { type: 'number', class: 'limit-number', min: String(f.min), max: String(f.max), step: '1', value: String(value), onchange: (e) => save(Number(e.target.value)) })),
      hint ? el('p', { class: 'limit-hint' }, hint) : null)
  }
  // Bytes: a number and a unit.
  const unit = value >= GB && value % GB === 0 ? GB : MB
  const number = el('input', { type: 'number', class: 'limit-number', min: '0', step: 'any', value: String(+(value / unit).toFixed(2)), 'aria-label': $t('{label} (amount)', { label: f.label }) })
  const units = el('select', { class: 'limit-unit', 'aria-label': $t('{label} (unit)', { label: f.label }) },
    el('option', { value: String(MB), selected: unit === MB || null }, 'MB'),
    el('option', { value: String(GB), selected: unit === GB || null }, 'GB'))
  const commit = () => save(Math.round(Number(number.value) * Number(units.value)))
  number.addEventListener('change', commit)
  units.addEventListener('change', commit)
  return el('div', { class: 'limit' },
    el('label', { class: 'limit-label' }, f.label, el('span', { class: 'limit-amount' }, number, units)),
    hint ? el('p', { class: 'limit-hint' }, hint) : null)
}

const describe = (f, v) => (f.kind === 'bool' ? (v ? 'on' : 'off') : f.kind === 'count' ? String(v) : formatBytes(v))

$('#limits-reset').addEventListener('click', async () => {
  if (!await confirmAction({ title: $t('Restore the default limits?'), body: $t('People you’ve blocked stay blocked.'), confirm: $t('Restore'), danger: false })) return
  await cp.resetPolicy()
  toast($t('Default limits restored'))
  renderLimits()
})
