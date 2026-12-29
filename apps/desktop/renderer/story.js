// How commonplace works, told as a story in pictures: where files are, what
// happens when people miss each other, and what a computer that's always on
// does about it. Asked for in Settings, or opened at one picture where it
// answers a question ("Why is this waiting?"). welcome.js begins with the
// first two.
//
// Each picture shows the thing happening. A computer that's always on is
// drawn as a desktop; as a home server it has the file open on its screen,
// and as a relay it's a box with a slot (nobody can see in). The same two shapes are
// its icons (icons.js).

import { $t } from '@commonplace/words'
import { el } from './ui.js'
import { cp } from './state.js'
import { makeBackup } from './recovery-view.js'

const settings = (page) => window.dispatchEvent(new CustomEvent('commonplace:settings', { detail: { page } }))

// ---- what the pictures are made of ----------------------------------------------------

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const label = (x, y, text, cls = 'st-name') => `<text class="${cls}" x="${x}" y="${y}" text-anchor="middle">${esc(text)}</text>`
const line = (d) => `<path class="st-line" d="${d}"/>`
const way = (a, b, y) => `<path class="st-way" d="M${a} ${y}H${b}"/>`
const arrow = (a, b, y) => { const d = b > a ? 1 : -1; return `<path class="st-go" d="M${a} ${y}H${b}M${b - 6 * d} ${y - 5}L${b} ${y}L${b - 6 * d} ${y + 5}"/>` }
const page = (x, y, cls = '') => `<g class="${cls}"><g transform="translate(${x} ${y})"><rect class="st-page" x="-8" y="-10" width="16" height="20" rx="2"/><path class="st-ink" d="M-4 -4H4M-4 0H4M-4 4H1"/></g></g>`
const sealed = (x, y, cls = '') => `<g class="${cls}"><g transform="translate(${x} ${y})"><rect class="st-page" x="-13" y="-9" width="26" height="18" rx="2"/><path class="st-ink" d="M-13 -7L0 2L13 -7"/><circle class="st-seal" cy="3" r="3.5"/></g></g>`
const laptop = (x, y, name, on = true) => `<rect class="${on ? 'st-on' : 'st-off'}" x="${x - 34}" y="${y - 22}" width="68" height="44" rx="4"/>${line(`M${x - 42} ${y + 27}H${x + 42}`)}${on ? '' : label(x, y + 4, $t('off'), 'st-small')}${label(x, y + 46, name)}`
const desktop = (x, y, name) => `<rect class="st-always" x="${x - 46}" y="${y - 28}" width="60" height="44" rx="4"/><rect class="st-always" x="${x + 21}" y="${y - 27}" width="20" height="54" rx="3"/>${line(`M${x - 16} ${y + 16}V${y + 26}M${x - 30} ${y + 27}H${x - 2}M${x + 27} ${y - 19}H${x + 35}`)}<circle class="st-light" cx="${x + 31}" cy="${y + 19}" r="2.5"/>${label(x, y + 46, name)}`
const relay = (x, y, name) => `<rect class="st-always" x="${x - 42}" y="${y - 27}" width="84" height="54" rx="10"/><path class="st-slot" d="M${x - 24} ${y - 17}H${x + 24}"/><circle class="st-light" cx="${x + 32}" cy="${y + 18}" r="2.5"/>${label(x, y + 46, name)}`
const openOn = (x, y) => `<rect class="st-page" x="${x - 37}" y="${y - 22}" width="42" height="32" rx="2"/><path class="st-ink" d="M${x - 31} ${y - 14}H${x - 1}M${x - 31} ${y - 8}H${x - 1}M${x - 31} ${y - 2}H${x - 1}M${x - 31} ${y + 4}H${x - 14}"/>`
const stack = (x, y) => [0, 1, 2].map((i) => page(x - 4 + i * 4, y - 14 + i * 12)).join('')
const parts = (morning, evening) => `<svg viewBox="0 0 320 196"><circle class="st-sun" cx="14" cy="12" r="5"/><text class="st-small" x="26" y="16">${esc($t('Morning'))}</text><path class="st-moon" d="M17 106a6.5 6.5 0 1 0 3.5 9a5.5 5.5 0 0 1 -3.5 -9z"/><text class="st-small" x="26" y="115">${esc($t('Evening'))}</text><path class="st-line" d="M0 97H320" opacity=".35"/>${morning}${evening}</svg>`
const wide = (inner) => `<svg viewBox="0 0 320 124">${inner}</svg>`
// (Smaller, for the two halves of a day.)
const small = (x, y, inner) => `<g transform="translate(${x} ${y}) scale(.72)">${inner}</g>`

// ---- the story ---------------------------------------------------------------------------

// [{ id, title, text, says (the picture in words), picture, more (a button) }]
export function scenes () {
  const [you, tom, always] = [$t('You'), 'Tom', $t('Always on')]
  return [
    { id: 'here', title: $t('Your files live on your computer'), text: $t('No account. Works offline.'), says: $t('Your laptop, with a file on it.'), picture: wide(laptop(160, 52, you) + page(160, 52)) },
    { id: 'share', title: $t('Share one, and Tom has it too'), text: $t('You see each other’s changes as they happen.'), says: $t('Your laptop and Tom’s, connected. Each has the file.'), picture: wide(arrow(104, 216, 46) + arrow(216, 104, 60) + laptop(50, 52, you) + page(50, 52) + laptop(270, 52, tom) + page(270, 52)) },
    {
      id: 'miss',
      title: $t('But what if you miss each other?'),
      text: $t('Your change waits until you’re both on.'),
      says: $t('In the morning you’re on and Tom is off. In the evening Tom is on and you’re off. Your change never reaches him.'),
      picture: parts(small(76, 50, laptop(0, 0, you) + page(0, 0)) + way(124, 190, 50) + small(244, 50, laptop(0, 0, tom, false)), small(76, 148, laptop(0, 0, you, false)) + way(124, 190, 148) + small(244, 148, laptop(0, 0, tom)))
    },
    {
      id: 'always',
      title: $t('Leave one computer on'),
      text: $t('It holds your change until Tom is back.'),
      says: $t('In the morning you hand your change to a desktop computer that’s always on. In the evening it hands it to Tom, though you’re off.'),
      picture: parts(small(50, 50, laptop(0, 0, you) + page(0, 0)) + arrow(88, 116, 50) + small(162, 50, desktop(0, 0, always) + sealed(-16, -6)) + small(274, 50, laptop(0, 0, tom, false)), small(50, 148, laptop(0, 0, you, false)) + small(162, 148, desktop(0, 0, always) + sealed(-16, -6)) + arrow(204, 234, 148) + small(274, 148, laptop(0, 0, tom) + page(0, 0)))
    },
    {
      id: 'home',
      title: $t('Make it your home server'),
      text: $t('It’s your own computer, so it keeps all your files. Your laptop keeps only what you use.'),
      says: $t('A desktop computer with a stack of files, and a laptop with one of them open.'),
      picture: wide(desktop(100, 48, $t('Home server')) + openOn(100, 48) + arrow(150, 210, 44) + arrow(210, 150, 60) + laptop(256, 52, you) + page(256, 52) + stack(24, 48)),
      more: [$t('Set it up…'), () => settings('computers')]
    },
    { id: 'relay', title: $t('Not your computer? Use a relay'), text: $t('On a rented or borrowed computer, it passes your files on, sealed. It can’t look inside.'), says: $t('A file goes from you into a small box with a slot. It’s sealed in there, and comes out as Tom’s file.'), picture: wide(way(94, 116, 52) + way(204, 226, 52) + laptop(50, 52, you) + relay(160, 52, $t('Relay')) + laptop(270, 52, tom) + page(50, 52) + sealed(160, 56, 'st-hold') + page(50, 52, 'st-in') + page(160, 52, 'st-out')), more: [$t('Add a relay…'), () => settings('relays')] },
    { id: 'broken', title: $t('If your computer breaks'), text: $t('Your files are still on your home server. With a relay, your recovery key brings them back.'), says: $t('A new laptop, a key, and your files coming back from the always-on computer.'), picture: wide(desktop(80, 48, always) + sealed(64, 42) + arrow(134, 206, 52) + `<g transform="translate(170 34)"><circle class="st-ink" cx="-9" r="6"/><path class="st-ink" d="M-3 0H15M9 0V5M14 0V5"/></g>` + laptop(256, 52, $t('Your new one')) + page(256, 52)), check: true },
    { id: 'room', title: $t('Running out of space?'), text: $t('Set a limit. Files you haven’t opened for a while stay on your home server or relay, and download when you open them.'), says: $t('A file leaves your laptop, which still shows its outline, and is on the always-on computer.'), picture: wide(arrow(104, 206, 50) + laptop(54, 52, you) + `<rect class="st-ghost" x="37" y="41" width="34" height="22" rx="2"/>` + desktop(262, 48, always) + `<g transform="translate(246 42)"><rect class="st-page" x="-17" y="-11" width="34" height="22" rx="2"/><path class="st-ink" d="M-12 6L-4 -4L2 3L6 -2L12 6"/></g>`), more: [$t('Set a limit…'), () => settings('storage')] }
  ]
}

export const picture = (s) => { const n = el('div', { class: 'telling-picture', role: 'img', 'aria-label': s.says }); n.innerHTML = s.picture; return n }

// Opens the story, at one of its pictures if asked.
export function openStory (id = null) {
  const all = scenes()
  let at = Math.max(0, all.findIndex((s) => s.id === id))
  const d = el('dialog', { class: 'dialog welcome telling', 'aria-label': $t('How commonplace works') })
  const step = (n) => { at = Math.min(all.length - 1, Math.max(0, n)); draw() }
  const leave = (run) => () => { d.close(); run() }
  function draw () {
    const s = all[at]
    const last = at === all.length - 1
    const extra = el('div', { class: 'telling-more' }, s.more ? el('button', { type: 'button', class: 'link-button', onclick: leave(s.more[1]) }, s.more[0]) : null)
    if (s.check) recovery(extra, () => draw())
    d.replaceChildren(
      picture(s),
      el('div', { class: 'telling-words', 'aria-live': 'polite' }, el('h2', {}, s.title), el('p', {}, s.text), extra),
      el('div', { class: 'dialog-actions' },
        el('span', { class: 'welcome-dots', role: 'img', 'aria-label': $t('Step {n} of {total}', { n: at + 1, total: all.length }) }, ...all.map((_, i) => el('i', { class: i === at ? 'now' : null }))),
        el('span', { class: 'spacer' }),
        at ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => step(at - 1) }, $t('Back')) : null,
        last ? null : el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => d.close() }, $t('Close')),
        el('button', { type: 'button', class: 'btn btn-primary', 'data-next': '', onclick: () => (last ? d.close() : step(at + 1)) }, last ? $t('Done') : $t('Next'))))
    d.querySelector('[data-next]').focus()
  }
  d.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') step(at + 1); else if (e.key === 'ArrowLeft') step(at - 1) })
  d.addEventListener('close', () => d.remove())
  document.body.append(d)
  d.showModal()
  draw()
}

// Whether that's true for this Drive yet: said, with what's missing.
async function recovery (box, again) {
  const [backup, mine] = await Promise.all([cp.backupStatus(), cp.alwaysOn()]).catch(() => [])
  if (!backup) return
  const safe = backup.safes.some((s) => s.at)
  box.append(...(safe || backup.path
    ? [el('p', { class: 'telling-ok' }, safe ? $t('✓ Recovery is set up.') : $t('✓ Recovery is set up, from your backup file.'))]
    : [el('p', { class: 'telling-not' }, mine.length ? $t('You don’t have a recovery key yet.') : $t('You don’t have an always-on computer or a backup yet.')), el('button', { type: 'button', class: 'btn', onclick: async () => { if (await makeBackup()) again() } }, $t('Set up recovery…'))]))
}
