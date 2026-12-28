// Browser links in the Share dialog: for people without commonplace.

import { $t } from '@commonplace/words'
import { cleanError, confirmAction, dialog, el, selectField, toast } from './ui.js'
import { cp, when } from './state.js'
import { readable } from './reading-view.js'

const EXPIRY = [['86400000', $t('1 day')], ['604800000', $t('7 days')], ['2592000000', $t('30 days')], ['', $t('No limit')]]
const ENDED = { expired: $t('Expired'), off: $t('Turned off'), unavailable: $t('Not available') }

// The part of the dialog about them, or null for a file they can't show.
export function webLinkSection (f, changed) {
  if (!readable(f)) return null
  const box = el('div', { class: 'web-links' })
  cp.webLinks('list', f.docId).then(({ links, problem, online, looking }) => {
    const on = links.some((l) => !l.ended)
    box.replaceChildren(el('h3', {}, $t('View in a browser')),
      el('p', { class: 'fineprint-plain' }, problem || $t('For people without commonplace. They can view this file, but not edit, comment or join.')),
      ...(links.length ? [el('ul', { class: 'people', 'aria-label': $t('Browser links') }, ...links.map((l) => row(l, changed)))] : []),
      on && !online ? el('p', { class: 'fineprint-plain' }, $t('Can’t reach the introduction servers right now, so browser links won’t open.')) : '',
      on && looking ? el('p', { class: 'fineprint-plain' }, $t('{looking, plural, one {# person is} other {# people are}} viewing it now.', { looking })) : '',
      problem ? '' : el('div', { class: 'way-actions' }, el('button', { type: 'button', class: 'btn web-link-new', onclick: () => make(f, changed) }, $t('Create browser link…'))))
  }).catch(() => {})
  return box
}

function row (l, changed) {
  const does = [l.locked ? $t('has a password') : null, l.ask ? $t('you approve each person') : null, l.ended ? ENDED[l.ended] : l.until ? $t('Valid until {when}', { when: when(l.until) }) : $t('No expiration'), l.opens ? $t('opened {opens, plural, one {once} other {# times}}, last {when}', { opens: l.opens, when: when(l.last) }) : $t('not opened yet')].filter(Boolean)
  return el('li', { class: `person${l.ended ? ' link-ended' : ''}` },
    el('span', { class: `presence-dot${l.ended ? '' : ' on'}`, 'aria-hidden': 'true' }),
    el('span', { class: 'person-name' }, l.name || $t('Browser link'), el('span', { class: 'person-note' }, does.join('; '))),
    l.ended ? null : el('div', { class: 'person-controls' },
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: async () => { if (await cp.webLinks('copy', l.id)) toast(l.locked ? $t('Copied. They’ll need the password you gave it.') : $t('Copied')) } }, $t('Copy')),
      el('button', { type: 'button', class: 'btn btn-quiet btn-danger', onclick: () => stop(l, changed) }, $t('Turn off…'))))
}

async function make (f, changed) {
  const res = await dialog({
    title: $t('Create a browser link'),
    body: $t('Anyone with the link can view “{title}” in a browser, on a computer or phone. It works while commonplace is open on one of your computers, and shows changes as you make them. Hidden rows, hidden slides, comments and history aren’t included.', { title: f.title || $t('Untitled') }),
    fields: [
      selectField({ label: $t('Link expires after'), name: 'expires', value: '604800000', options: EXPIRY.map(([value, label]) => ({ value, label })) }),
      el('label', { class: 'field' }, $t('Password (optional)'), el('input', { type: 'text', name: 'password', autocomplete: 'off', spellcheck: 'false' })),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'ask' }), $t('I approve each person')),
      el('label', { class: 'field' }, $t('Link name'), el('input', { type: 'text', name: 'name', maxlength: '80', placeholder: $t('A name to help you identify the link'), autocomplete: 'off' })),
      el('p', { class: 'fineprint-plain' }, $t('The browser connects to this computer directly, so you and the people who open the link can see each other’s IP addresses. Anyone who can view the file can also copy what they see.'))
    ],
    confirm: $t('Create and copy'),
    validate: (d) => (d.password && d.password.length < 8 ? $t('Use at least 8 characters, or leave this empty.') : null)
  })
  if (res?.action !== 'confirm') return
  const d = res.data
  try {
    await cp.webLinks('make', f.docId, { expiresIn: Number(d.expires) || null, password: d.password, ask: Boolean(d.ask), name: d.name })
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
