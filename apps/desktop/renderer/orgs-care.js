// Settings → Organization, what an organization asks beyond who has what:
// signing in with a company account, who opened what, and removed files that
// are kept (drive/parts/org-care.js).

import { $t, locale } from '@commonplace/words'
import { cleanError, confirmAction, dialog, el, toast } from './ui.js'
import { cp, when } from './state.js'
import { saveLog } from './access-view.js'

const date = (at) => new Date(at).toLocaleDateString(locale(), { month: 'long', day: 'numeric', year: 'numeric' })

// ---- signing in --------------------------------------------------------------------------

export async function companySignIn (org, done = () => {}) {
  toast($t('Continue in your browser.'), null, { timeout: 8000 })
  try {
    const { email } = await cp.org('signIn', org.id)
    toast(email ? $t('Signed in as {email}', { email }) : $t('You’re signed in'))
    done()
    return true
  } catch (err) { toast(cleanError(err)); return false }
}

// At the top of the organization's page, for whoever still has to.
export function signInPart (org, refresh) {
  const { asked, ok, signed, due, email } = org.signIn
  if (!asked) return null
  const soon = due - Date.now() < 2 * 864e5
  return el('div', { class: `org-signin${signed && !soon ? '' : ' wanted'}` },
    el('p', {}, signed && !soon
      ? $t('Signed in as {email}. You’ll be asked again on {date}.', { email: email || $t('your company account'), date: date(due) })
      : ok ? $t('{name} asks you to sign in with your company account by {date}.', { name: org.name, date: date(due) })
        : $t('{name} asks you to sign in with your company account. Its files stay closed until you do.', { name: org.name })),
    el('button', { type: 'button', class: `btn${signed && !soon ? '' : ' btn-primary'}`, onclick: () => companySignIn(org, refresh) }, signed ? $t('Sign in again') : $t('Sign in…')))
}

export const signInNote = (org, p) => (!org.company || !p.signIn ? null : p.signIn.signed ? p.signIn.email : $t('Not signed in with a company account'))

async function companyDialog (org) {
  const c = org.company
  const field = (label, name, value, more = {}, hint = null) => el('label', { class: 'field' }, label, el('input', { name, value: value || '', autocomplete: 'off', spellcheck: 'false', ...more }), hint ? el('span', { class: 'person-note' }, hint) : null)
  const res = await dialog({
    title: $t('Sign in with a company account'),
    wide: true,
    body: $t('Works with Microsoft Entra, Google Workspace, Okta and any service that supports OpenID Connect. Register commonplace there as a desktop app with the return address http://127.0.0.1:47811/ (for Microsoft, http://localhost).'),
    fields: [
      field($t('Address of the sign-in service'), 'issuer', c?.issuer, { placeholder: 'https://login.microsoftonline.com/…/v2.0' }),
      field($t('Application ID'), 'client', c?.client),
      field($t('Application secret (only if the service gives one)'), 'secret', '', { placeholder: c?.hasSecret ? $t('Saved. Leave empty to remove it.') : '' }, $t('For desktop apps this isn’t confidential. Members’ computers store it.')),
      field($t('Email domain (optional)'), 'domain', c?.domain, { placeholder: 'example.com' }),
      el('label', { class: 'field' }, $t('People sign in again every'), el('select', { name: 'days' }, ...[1, 7, 14, 30].map((n) => el('option', { value: String(n), selected: n === (c?.days || 7) || null }, $t('{n, plural, one {# day} other {# days}}', { n })))))
    ],
    extraActions: c ? [{ label: $t('Turn off'), value: 'off', danger: true }] : [],
    confirm: $t('Save'),
    doing: (d) => cp.org('setOrgCompany', org.id, d)
  })
  if (res?.action === 'off' && await confirmAction({ title: $t('Stop asking for a company account?'), body: $t('People keep the access their groups give them, whether or not they still have an account.'), confirm: $t('Turn off') })) {
    try { await cp.org('setOrgCompany', org.id, null) } catch (err) { toast(cleanError(err)) }
  }
}

// The rules' rows about all this. row, tick, days: how rules are drawn.
export const careRows = (org, { row, tick, days, refresh }) => [
  row($t('Sign in with a company account'), org.company
    ? $t('Through {host}. Members who can’t sign in anymore lose the organization’s folders three days after their last sign-in expires.', { host: new URL(org.company.issuer).hostname })
    : $t('Members confirm regularly that they still have their company account. Someone who leaves the company loses access.'),
  org.admin ? el('button', { type: 'button', class: 'btn', onclick: async () => { await companyDialog(org); refresh() } }, org.company ? $t('Change…') : $t('Set up…')) : el('span', { class: 'person-role' }, org.company ? $t('On') : $t('Off'))),
  row($t('Record who opens files'), $t('Each time someone opens one of the organization’s files, admins can see who, which file and when. Members can see that this is on.'), tick('records', true, $t('Record who opens files'))),
  row($t('Keep files removed from folders'), $t('Admins’ computers keep a file for this long after someone takes it out of a folder, and can put it back.'), days('keepDays', $t('Don’t keep'), [0, 30, 90, 365, 2555]))
]

// ---- who opened what ---------------------------------------------------------------------------

export async function openedLog (org) {
  const all = await cp.org('orgOpened', org.id).catch(() => [])
  const rows = all.map((x) => ({ at: x.at, text: $t('{name} opened “{title}”', { name: x.byName, title: x.title || $t('Untitled') }), place: '' }))
  const list = el('ol', { class: 'access-log org-log' })
  const find = el('input', { type: 'search', class: 'settings-find', placeholder: $t('Search people and files'), 'aria-label': $t('Search people and files'), oninput: () => draw() })
  const draw = () => {
    const q = find.value.trim().toLowerCase()
    const hits = rows.filter((r) => r.text.toLowerCase().includes(q))
    list.replaceChildren(...hits.slice(0, 200).map((r) => el('li', {}, el('time', { datetime: new Date(r.at).toISOString(), title: new Date(r.at).toLocaleString(locale()) }, when(r.at)), el('span', {}, r.text))),
      ...(hits.length ? [] : [el('li', {}, el('span', {}), el('span', { class: 'person-note' }, rows.length ? $t('Nothing matches.') : $t('Nothing yet. Members’ computers send this when an admin’s computer is online.')))]))
  }
  find.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault() })
  draw()
  return [
    el('div', { class: 'org-bar' }, el('p', { class: 'fineprint-plain' }, $t('Reported by each member’s app, and kept on this computer for a year.')), rows.length ? el('button', { type: 'button', class: 'btn', onclick: () => saveLog(org.id, rows, true) }, $t('Save as .csv…')) : null),
    find, list
  ]
}

// ---- removed files ----------------------------------------------------------------------------------

export function heldPart (org, refresh) {
  if (!org.held?.length) return []
  return [
    el('h4', { class: 'settings-sub' }, $t('Removed, but kept')),
    el('ul', { class: 'people', 'aria-label': $t('Removed, but kept') }, ...org.held.map((f) => el('li', { class: 'person' },
      el('span', { class: 'person-name' }, f.title, el('span', { class: 'person-note' }, $t('Removed from {folder} {when}. Kept until {date}.', { folder: f.folder, when: when(f.at), date: date(f.until) }))),
      el('div', { class: 'person-controls' }, el('button', { type: 'button', class: 'btn', onclick: async () => { try { await cp.org('putBackHeld', org.id, f.id); toast($t('“{title}” is back in {folder}.', { title: f.title, folder: f.folder })) } catch (err) { toast(cleanError(err)) } refresh() } }, $t('Put back'))))))
  ]
}
