// Browser links in the Share dialog: for people without commonplace.

import { $t } from '@commonplace/words'
import { cleanError, confirmAction, dialog, el, selectField, toast } from './ui.js'
import { cp, when } from './state.js'
import { linkable } from './reading-view.js'

const EXPIRY = [['86400000', $t('1 day')], ['604800000', $t('7 days')], ['2592000000', $t('30 days')], ['', $t('No limit')]]
const ENDED = { expired: $t('Expired'), off: $t('Turned off'), unavailable: $t('Not available') }

// The part of the dialog about them, or null for a file they can't show.
export function webLinkSection (f, changed) {
  if (!linkable(f)) return null
  const box = el('div', { class: 'web-links' })
  const form = f.kind === 'form'
  cp.webLinks('list', f.docId).then(({ links, problem, online, looking, alwaysOn, awayOnly }) => {
    const here = links.some((l) => !l.ended && !awayOnly)
    box.replaceChildren(el('h3', {}, form ? $t('Answer in a browser') : $t('View in a browser')),
      el('p', { class: 'fineprint-plain' }, problem || (form ? $t('For people without commonplace. They can fill in this form, but not see its responses.') : $t('For people without commonplace. They can view this file, and comment if you let them, but not edit or join.'))),
      ...(links.length ? [el('ul', { class: 'people', 'aria-label': $t('Browser links') }, ...links.map((l) => row(l, changed)))] : []),
      here && !online ? el('p', { class: 'fineprint-plain' }, $t('Can’t reach the introduction servers right now, so browser links won’t open.')) : '',
      here && looking ? el('p', { class: 'fineprint-plain' }, $t('{looking, plural, one {# person is} other {# people are}} viewing it now.', { looking })) : '',
      problem ? '' : el('div', { class: 'way-actions' }, el('button', { type: 'button', class: 'btn web-link-new', onclick: () => make(f, { alwaysOn, awayOnly }, changed) }, $t('Create browser link…'))))
  }).catch(() => {})
  return box
}

// How it stands with an always-on computer.
const leftSays = (left) => !left ? null : left === 'ready' ? $t('works while your computers are off') : left === 'sending' ? $t('being copied to your always-on computer') : left === 'waiting' ? $t('waiting for your always-on computer to come online') : left.problem === 'full' ? $t('your always-on computer is full') : $t('couldn’t be copied to your always-on computer ({problem})', { problem: left.problem })

function row (l, changed) {
  const does = [l.locked ? $t('has a password') : null, l.talk ? $t('people can comment') : null, l.ask ? $t('you approve each person') : null, leftSays(l.left), l.ended ? ENDED[l.ended] : l.until ? $t('Valid until {when}', { when: when(l.until) }) : $t('No expiration'), l.opens ? $t('opened {opens, plural, one {once} other {# times}}, last {when}', { opens: l.opens, when: when(l.last) }) : $t('not opened yet')].filter(Boolean)
  return el('li', { class: `person${l.ended ? ' link-ended' : ''}` },
    el('span', { class: `presence-dot${l.ended ? '' : ' on'}`, 'aria-hidden': 'true' }),
    el('span', { class: 'person-name' }, l.name || $t('Browser link'), el('span', { class: 'person-note' }, does.join('; '))),
    l.ended ? null : el('div', { class: 'person-controls' },
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: async () => { if (await cp.webLinks('copy', l.id)) toast(l.locked ? $t('Copied. They’ll need the password you gave it.') : $t('Copied')) } }, $t('Copy')),
      el('button', { type: 'button', class: 'btn btn-quiet btn-danger', onclick: () => stop(l, changed) }, $t('Turn off…'))))
}

// alwaysOn: there's a computer of mine that can show it while the others are
// off. awayOnly: only that one may (my IP address is hidden).
async function make (f, { alwaysOn, awayOnly }, changed) {
  const form = f.kind === 'form'
  const title = f.title || $t('Untitled')
  const tick = (name, label, checked = false) => el('label', { class: 'check' }, el('input', { type: 'checkbox', name, checked, onchange: () => fit(name) }), label)
  const away = alwaysOn && !awayOnly ? tick('away', $t('Keep it working while my computers are off'), true) : null
  const talk = form || awayOnly ? null : tick('talk', $t('Let people comment'))
  const ask = form || awayOnly ? null : tick('ask', $t('I approve each person'))
  const on = (label) => label?.querySelector('input')
  // (I can only be asked while I'm here, and who comments is always asked about.)
  function fit (which) {
    if (!ask) return
    if (which === 'talk' && on(talk).checked) on(ask).checked = true
    if (which === 'ask' && !on(ask).checked) on(talk).checked = false
    if (!away) return
    if (which === 'away' && on(away).checked) on(ask).checked = on(talk).checked = false
    else if (on(ask).checked) on(away).checked = false
  }
  const res = await dialog({
    title: $t('Create a browser link'),
    body: `${form ? $t('Anyone with the link can fill in “{title}” in a browser, on a computer or phone. They don’t see anyone’s responses.', { title }) : $t('Anyone with the link can view “{title}” in a browser, on a computer or phone, and sees changes as you make them. Hidden rows, hidden slides, comments and history aren’t included.', { title })} ${alwaysOn ? '' : $t('It works while commonplace is open on one of your computers. To keep it working all the time, set up an always-on computer in Settings.')}`.trim(),
    fields: [
      selectField({ label: $t('Link expires after'), name: 'expires', value: '604800000', options: EXPIRY.map(([value, label]) => ({ value, label })) }),
      el('label', { class: 'field' }, $t('Password (optional)'), el('input', { type: 'text', name: 'password', autocomplete: 'off', spellcheck: 'false' })),
      ask,
      talk,
      away,
      away && ask ? el('p', { class: 'fineprint-plain' }, $t('You can’t approve people while your computers are off, so choose one or the other.')) : null,
      el('label', { class: 'field' }, $t('Link name'), el('input', { type: 'text', name: 'name', maxlength: '80', placeholder: form ? $t('Shown with the responses that come through it') : $t('A name to help you identify the link'), autocomplete: 'off' })),
      el('p', { class: 'fineprint-plain' }, awayOnly ? $t('Your always-on computer shows it, and can’t read it. It and the people who open the link can see each other’s IP addresses.') : $t('The browser connects to your computer directly, so you and the people who open the link can see each other’s IP addresses. Anyone who can view the file can also copy what they see.'))
    ].filter(Boolean),
    confirm: $t('Create and copy'),
    validate: (d) => (d.password && d.password.length < 8 ? $t('Use at least 8 characters, or leave this empty.') : null)
  })
  if (res?.action !== 'confirm') return
  const d = res.data
  try {
    await cp.webLinks('make', f.docId, { expiresIn: Number(d.expires) || null, password: d.password, ask: Boolean(d.ask), talk: Boolean(d.talk), away: awayOnly || Boolean(d.away), name: d.name })
    toast(d.password ? $t('Browser link copied. Send the password separately.') : $t('Browser link copied'))
  } catch (err) { toast(cleanError(err)) }
  changed()
}

async function stop (l, changed) {
  const ok = await confirmAction({ title: l.name ? $t('Turn off the link “{note}”?', { note: l.name }) : $t('Turn off this link?'), body: $t('It stops working at once, and closes the file for anyone viewing it through the link. This can’t be undone, but you can create another.'), confirm: $t('Turn off') })
  if (!ok) return
  try { await cp.webLinks('stop', l.id); toast($t('Link turned off')) } catch (err) { toast(cleanError(err)) }
  changed()
}
