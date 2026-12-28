// Browser links in Share: for people without commonplace.

import { $t } from '@commonplace/words'
import { cleanError, confirmAction, el, toast } from './ui.js'
import { cp, when } from './state.js'
import { option } from './pages-dialog.js'

const EXPIRY = [['86400000', $t('1 day')], ['604800000', $t('7 days')], ['2592000000', $t('30 days')], ['', $t('No limit')]]
const ENDED = { expired: $t('Expired'), off: $t('Turned off'), unavailable: $t('Not available') }

// Their two pages in Share (pages-dialog.js): the links there are, and a new
// one. refresh() draws them, and resolves to how it stands in a few words.
export function webLinkPages (f, pages, changed) {
  const form = f.kind === 'form'
  const list = el('div', { class: 'web-links' })
  pages.page('web', form ? $t('Answer in a browser') : $t('View in a browser'), list)
  let how = null // the computers there are to show it, as the new link's page was made for
  let fresh = null
  return {
    async refresh () {
      let x
      try { x = await cp.webLinks('list', f.docId) } catch { return '' }
      const { links, problem, online, looking, alwaysOn, awayOnly } = x
      const on = links.filter((l) => !l.ended).length
      const now = `${alwaysOn} ${awayOnly}`
      if (how !== now) { how = now; fresh?.remove(); fresh = el('div', {}, ...newLink(f, { alwaysOn, awayOnly }, () => { pages.show('web'); changed() })); pages.page('weblink', $t('New browser link'), fresh) }
      list.replaceChildren(
        el('p', { class: 'share-says' }, problem || (form ? $t('For people without commonplace. They can fill in this form, but not see its responses.') : $t('For people without commonplace. They can view this file, and comment if you let them, but not edit or join.'))),
        ...(links.length ? [el('ul', { class: 'people', 'aria-label': $t('Browser links') }, ...links.map((l) => row(l, changed)))] : []),
        on && !awayOnly && !online ? el('p', { class: 'fineprint-plain' }, $t('Can’t reach the introduction servers right now, so browser links won’t open.')) : '',
        problem ? '' : el('div', { class: 'way-actions' }, el('button', { type: 'button', class: `btn${on ? '' : ' btn-primary'}`, onclick: () => pages.show('weblink') }, $t('New browser link…'))))
      return looking ? $t('{looking, plural, one {# person is} other {# people are}} viewing it now', { looking }) : on ? $t('{on, plural, =0 {none on} other {# on}}', { on }) : $t('No links')
    }
  }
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

// The page a link is made on. alwaysOn: there's a computer of mine that can
// show it while the others are off. awayOnly: only that one may (my IP
// address is hidden).
function newLink (f, { alwaysOn, awayOnly }, made) {
  const form = f.kind === 'form'
  const tick = (name, label, checked = false) => el('input', { type: 'checkbox', checked, 'aria-label': label, onchange: () => fit(name) })
  const [saysTalk, saysAsk, saysAway] = [$t('Let people comment'), $t('I approve each person'), $t('Keep it working while my computers are off')]
  const away = alwaysOn && !awayOnly ? tick('away', saysAway, true) : null
  const talk = form || awayOnly ? null : tick('talk', saysTalk)
  const ask = form || awayOnly ? null : tick('ask', saysAsk)
  const expires = el('select', { class: 'tool-select', 'aria-label': $t('Link expires after') }, ...EXPIRY.map(([value, label]) => el('option', { value, selected: value === '604800000' }, label)))
  const password = el('input', { class: 'relay-input plain-input', placeholder: $t('Optional'), 'aria-label': $t('Link password'), autocomplete: 'off', spellcheck: 'false' })
  const name = el('input', { class: 'relay-input plain-input', placeholder: $t('Optional'), 'aria-label': $t('Link name'), maxlength: '80', autocomplete: 'off' })
  // (I can only be asked while I'm here, and who comments is always asked about.)
  function fit (which) {
    if (!ask) return
    if (which === 'talk' && talk.checked) ask.checked = true
    if (which === 'ask' && !ask.checked) talk.checked = false
    if (!away) return
    if (which === 'away' && away.checked) ask.checked = talk.checked = false
    else if (ask.checked) away.checked = false
  }
  async function create (e) {
    if (password.value && password.value.length < 8) { toast($t('Use at least 8 characters, or leave this empty.')); password.focus(); return }
    const b = e.currentTarget
    b.disabled = true
    try {
      await cp.webLinks('make', f.docId, { expiresIn: Number(expires.value) || null, password: password.value, ask: Boolean(ask?.checked), talk: Boolean(talk?.checked), away: awayOnly || Boolean(away?.checked), name: name.value })
      toast(password.value ? $t('Browser link copied. Send the password separately.') : $t('Browser link copied'))
      password.value = name.value = ''
      made()
    } catch (err) { toast(cleanError(err)) }
    b.disabled = false
  }
  return [
    el('p', { class: 'share-says' }, form ? $t('Anyone with the link can fill in the form. They don’t see anyone’s responses.') : $t('Anyone with the link sees the file as it is now, and changes as you make them. Hidden rows, hidden slides, comments and history aren’t included.')),
    talk ? option(saysTalk, $t('Beside the file. You approve each person first.'), talk) : null,
    ask ? option(saysAsk, $t('You need to be online.'), ask) : null,
    away ? option(saysAway, form ? $t('Your always-on computer shows it. It can’t read the form or its responses.') : $t('Your always-on computer shows it. It can’t read it, or ask you to approve people.'), away) : null,
    option($t('Link expires after'), null, expires),
    option($t('Password'), $t('At least 8 characters. Send it separately.'), password),
    option($t('Link name'), form ? $t('Shown with the responses that come through it.') : $t('Only visible to you.'), name),
    el('div', { class: 'way-actions' }, el('button', { type: 'button', class: 'btn btn-primary', onclick: create }, $t('Create and copy'))),
    el('p', { class: 'fineprint-plain' }, awayOnly ? $t('Your always-on computer and the people who open the link can see each other’s IP addresses.') : alwaysOn ? $t('You and the people who open the link can see each other’s IP addresses.') : $t('It works while commonplace is open on one of your computers. You and the people who open the link can see each other’s IP addresses.'))
  ].filter(Boolean)
}

async function stop (l, changed) {
  const ok = await confirmAction({ title: l.name ? $t('Turn off the link “{note}”?', { note: l.name }) : $t('Turn off this link?'), body: $t('It stops working at once, and closes the file for anyone viewing it through the link. This can’t be undone, but you can create another.'), confirm: $t('Turn off') })
  if (!ok) return
  try { await cp.webLinks('stop', l.id); toast($t('Link turned off')) } catch (err) { toast(cleanError(err)) }
  changed()
}
