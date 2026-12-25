// Settings → Organization: the people, groups and folders of an
// organization, its rules, and what's happened in it (drive/orgs.js).
// Admins change it here; everyone else in it sees who's who.

import { $t, locale } from '@commonplace/words'
import { $, el, svg, toast, dialog, promptText, confirmAction, openMenu, selectField, cleanError } from './ui.js'
import { icons } from './icons.js'
import { state, cp, ROLE_LABEL, when } from './state.js'
import { checkMark, checkPerson, loadChecked, logLine, saveLog } from './access-view.js'
import { swapDialog } from './swap-view.js'
import { shareDialog } from './share.js'

const TABS = [['people', $t('People')], ['groups', $t('Groups')], ['folders', $t('Folders')], ['rules', $t('Rules')], ['log', $t('Activity')]]
const GIVES = ['manager', 'editor', 'commenter', 'viewer']
let shown = { org: null, tab: 'people' }

const act = async (method, ...args) => {
  try { return await cp.org(method, ...args) ?? true } catch (err) { toast(cleanError(err)); return null }
}
const refresh = async () => { state.orgs = await cp.org('orgs'); renderOrgs() }

export function openOrg (id = null, tab = 'people') {
  if (id) shown = { org: id, tab }
  window.dispatchEvent(new CustomEvent('commonplace:settings', { detail: { page: 'organization' } }))
}

let levels = null
export async function renderOrgs () {
  const box = $('#org-page')
  await loadChecked()
  levels ||= await cp.org('levels')
  const orgs = state.orgs || []
  const org = orgs.find((o) => o.id === shown.org) || orgs[0]
  if (!org) { box.replaceChildren(...none()); return }
  shown.org = org.id
  if (!org.admin && shown.tab === 'log') shown.tab = 'people'
  const focus = document.activeElement?.dataset?.tab
  const tab = (key, label) => el('button', { type: 'button', role: 'tab', 'data-tab': key, 'aria-selected': String(key === shown.tab), onclick: () => { shown.tab = key; renderOrgs() } }, label, key === 'people' && org.requests.length ? el('span', { class: 'org-count' }, String(org.requests.length)) : null)
  box.replaceChildren(
    el('div', { class: 'org-head' },
      el('h2', {}, org.name),
      el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('More for {name}', { name: org.name }), onclick: (e) => orgMenu(e.currentTarget, org, orgs) }, svg(icons.more))),
    ...(org.waiting
      ? [el('p', { class: 'fineprint-plain' }, $t('You’ve asked to join. Its folders appear automatically after an admin approves you.'))]
      : [el('div', { class: 'org-tabs', role: 'tablist' }, ...TABS.filter(([k]) => k !== 'log' || org.admin).map(([k, l]) => tab(k, l))),
          el('div', { role: 'tabpanel' }, ...await PANELS[shown.tab](org))]))
  if (focus) box.querySelector(`[data-tab="${focus}"]`)?.focus()
}

function none () {
  return [
    el('h2', {}, $t('Organization')),
    el('p', { class: 'fineprint-plain' }, $t('For a company, a class or a club. Add people to groups and give each group its folders. People get access when they join a group and lose it when they leave.')),
    el('p', { class: 'fineprint-plain' }, $t('It runs on its members’ own computers, like everything in commonplace. Admins manage its folders. They can’t see anyone’s personal Drive.')),
    el('div', { class: 'computer-actions' },
      el('button', { type: 'button', class: 'btn btn-primary', onclick: startOne }, $t('Create an organization…')),
      el('button', { type: 'button', class: 'btn', onclick: () => { $('#profile-dialog').close(); $('[data-action="join"]').click() } }, $t('Join with an invite')))
  ]
}

async function startOne () {
  const name = await promptText({ title: $t('Create an organization'), label: $t('Name'), confirm: $t('Create'), body: $t('You’ll be its first admin. Make someone else an admin too, so it doesn’t depend on one person.') })
  if (!name) return
  const id = await act('createOrg', name)
  if (id) { shown = { org: id, tab: 'people' }; refresh() }
}

function orgMenu (anchor, org, orgs) {
  openMenu(anchor, [
    ...(orgs.length > 1 ? [...orgs.map((o) => ({ label: o.name, checked: o.id === org.id, onSelect: () => { shown = { org: o.id, tab: 'people' }; renderOrgs() } })), { sep: true }] : []),
    org.admin ? { label: $t('Rename…'), onSelect: async () => { const name = await promptText({ title: $t('Rename the organization'), label: $t('Name'), value: org.name, confirm: $t('Rename') }); if (name) { await act('renameOrg', org.id, name); refresh() } } } : null,
    { label: $t('Create another organization…'), onSelect: startOne }
  ], { label: org.name })
}

const PANELS = { people, groups, folders, rules, log }
const head = (text, ...actions) => el('div', { class: 'org-bar' }, el('p', { class: 'fineprint-plain' }, text), ...actions)
const button = (label, onclick, cls = 'btn') => el('button', { type: 'button', class: cls, onclick }, label)

// ---- people ---------------------------------------------------------------------

async function people (org) {
  const groupName = (id) => org.groups.find((g) => g.id === id)?.name
  const row = (p) => el('li', { class: 'person' },
    el('span', { class: `presence-dot${p.online ? ' on' : ''}`, title: p.online ? $t('Online') : $t('Offline'), 'aria-hidden': 'true' }),
    el('span', { class: 'person-name' }, el('span', {}, p.me ? $t('{name} (you)', { name: p.name }) : p.name, p.me ? null : checkMark(p)), el('span', { class: 'person-note' }, p.groups.map(groupName).join(', ') || $t('No group'))),
    el('div', { class: 'person-controls' },
      p.admin ? el('span', { class: 'person-role' }, $t('Admin')) : null,
      org.admin || !p.me ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('More for {name}', { name: p.name }), onclick: (e) => personMenu(e.currentTarget, org, p) }, svg(icons.more)) : null))
  return [
    head(org.admin ? $t('Members can see who else belongs, and which groups they’re in.') : $t('Admins manage members and their access.'), org.admin ? button($t('Invite people…'), () => invite(org), 'btn btn-primary') : null),
    ...(org.requests.length
      ? [el('h4', { class: 'settings-sub' }, $t('Requests to join')), el('ul', { class: 'people' }, ...org.requests.map((r) => el('li', { class: 'person' },
          el('span', { class: 'person-name' }, r.name),
          el('div', { class: 'person-controls' },
            button($t('Approve'), async () => { await act('approveRequest', org.id, r.userId); refresh() }, 'btn btn-primary'),
            button($t('Decline'), async () => { await act('declineRequest', org.id, r.userId); refresh() }, 'btn btn-quiet btn-danger'))))), el('h4', { class: 'settings-sub' }, $t('Members'))]
      : []),
    el('ul', { class: 'people', 'aria-label': $t('People') }, ...org.people.filter((p) => !org.kept.some((k) => k.server === p.userId)).map(row)),
    ...(org.admin || org.kept.length ? await keptRunning(org) : [])
  ]
}

// An always-on computer as one of its admins: it lets people in, and gives
// and takes back folders, whoever's away.
async function keptRunning (org) {
  const mine = org.admin ? (await cp.alwaysOn()).filter((c) => !c.self) : []
  const row = (name, k, control) => el('li', { class: 'person' },
    el('span', { class: `presence-dot${k?.online ? ' on' : ''}`, 'aria-hidden': 'true' }),
    el('span', { class: 'person-name' }, name, el('span', { class: 'person-note' }, !k ? $t('Turned off') : k.still ? $t('Preparing…') : k.online ? $t('Active') : $t('Offline now'))), control)
  const turn = (c, k) => button(k ? $t('Stop') : $t('Use for this'), async () => {
    if (!k && !await confirmAction({ title: $t('Allow {name} to run {name2}?', { name: c.name, name2: org.name }), body: $t('It becomes an admin. It has every folder of {name}, can read them, and carries out the decisions of the people who are admins. Whoever runs that computer could read them too.', { name: org.name }), confirm: $t('Make admin'), danger: false })) return
    await act('setKept', org.id, c.key, k ? null : 'full')
    refresh()
  }, 'btn btn-quiet')
  const able = mine.filter((c) => c.reads)
  const rows = [...able.map((c) => { const k = org.kept.find((x) => x.key === c.key); return row(c.name, k, turn(c, k)) }), ...org.kept.filter((k) => !able.some((c) => c.key === k.key)).map((k) => row(k.name, k, null))]
  return [
    el('h4', { class: 'settings-sub' }, $t('When admins are offline')),
    el('p', { class: 'fineprint-plain' }, rows.length ? $t('Adding people and giving them folders requires an admin’s computer to be online. An always-on computer can do it at any time.') : $t('Adding people and giving them folders requires an admin’s computer to be online. An always-on computer that keeps full copies can do it at any time. Add one under Always-on computers.')),
    rows.length ? el('ul', { class: 'people', 'aria-label': $t('Always-on computers') }, ...rows) : null
  ].filter(Boolean)
}

function personMenu (anchor, org, p) {
  openMenu(anchor, [
    org.admin && org.groups.length ? { label: $t('Groups…'), onSelect: () => personGroups(org, p) } : null,
    org.admin ? { label: p.admin ? $t('Step down as admin') : $t('Make admin…'), onSelect: () => setAdmin(org, p) } : null,
    p.me ? null : { label: $t('Verify identity…'), onSelect: () => checkPerson(p, renderOrgs) },
    org.admin && !p.me ? { label: $t('Replace with their new identity…'), onSelect: () => swapDialog(p, refresh) } : null,
    org.admin && !p.me ? { sep: true } : null,
    org.admin && !p.me ? { label: $t('Remove from {name}…', { name: org.name }), danger: true, onSelect: () => leave(org, p) } : null
  ], { label: p.name })
}

const checks = (items, on) => items.map((x) => el('label', { class: 'check' }, el('input', { type: 'checkbox', name: x.id, checked: on(x) ? '' : null }), x.name))

async function personGroups (org, p) {
  const res = await dialog({ title: $t('{name}’s groups', { name: p.name }), fields: [el('div', { class: 'org-checks' }, ...checks(org.groups, (g) => p.groups.includes(g.id)))], confirm: $t('Save') })
  if (res?.action !== 'confirm') return
  for (const g of org.groups) if (Boolean(res.data[g.id]) !== p.groups.includes(g.id)) await act('setInGroup', org.id, g.id, p.userId, Boolean(res.data[g.id]))
  refresh()
}

async function setAdmin (org, p) {
  const ok = await confirmAction(p.admin
    ? { title: p.me ? $t('Step down as admin?') : $t('Remove {name} as an admin?', { name: p.name }), body: $t('{hasMe, select, true {You keep} other {They keep}} what {hasMe, select, true {your} other {their}} groups are given, and nothing more.', { hasMe: Boolean(p.me) }), confirm: $t('Step down as admin') }
    : { title: $t('Make {name} an admin?', { name: p.name }), body: $t('{name} gets every folder of {name2}, and can add and remove anyone, including you.', { name: p.name, name2: org.name }), confirm: $t('Make admin'), danger: false })
  if (ok) { await act('setOrgAdmin', org.id, p.userId, !p.admin); refresh() }
}

async function leave (org, p) {
  const ok = await confirmAction({
    title: $t('Remove {name} from {name2}?', { name: p.name, name2: org.name }),
    body: $t('{name} is removed from every group and folder of {name2}, and commonplace deletes their copies. Files they added to those folders stay, and their personal Drive isn’t affected, because it never belonged to {name2}. Copies they saved in other ways can’t be deleted.', { name: p.name, name2: org.name }),
    confirm: $t('Remove')
  })
  if (ok && await act('removeFromOrg', org.id, p.userId)) { toast($t('{name} was removed from {name2}', { name: p.name, name2: org.name })); refresh() }
}

async function invite (org) {
  const max = org.rules.linkDays
  const days = [1, 7, 30].filter((d) => !max || d <= max)
  const res = await dialog({
    title: $t('Invite people to {name}', { name: org.name }),
    body: $t('Send the same link to everyone. Each person who opens it joins as a member, and you can assign groups afterward.'),
    fields: [
      selectField({ label: $t('Link expires after'), name: 'days', value: '7', options: days.map((d) => ({ value: String(d), label: $t('{n, plural, one {# day} other {# days}}', { n: d }) })) }),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'ask', checked: '' }), $t('I approve each person'))
    ],
    confirm: $t('Copy link')
  })
  if (res?.action === 'confirm' && await act('orgInvite', org.id, { ask: Boolean(res.data.ask), expiresIn: Number(res.data.days) * 864e5 })) toast($t('Link copied. They open it with Join with an invite.'))
}

// ---- groups ------------------------------------------------------------------------

function groups (org) {
  const name = (u) => org.people.find((p) => p.userId === u)?.name
  const gets = (g) => org.folders.filter((f) => f.access[`g:${g.id}`]).map((f) => f.name)
  return [
    head($t('Everyone in a group gets the folders you give it.'), org.admin ? button($t('New group…'), () => newGroup(org), 'btn btn-primary') : null),
    el('ul', { class: 'people', 'aria-label': $t('Groups') }, ...(org.groups.length
      ? org.groups.map((g) => el('li', { class: 'person' },
        el('span', { class: 'person-name' }, g.name,
          el('span', { class: 'person-note' }, g.people.length ? g.people.map(name).join(', ') : $t('No one yet')),
          gets(g).length ? el('span', { class: 'person-note' }, $t('Has {gets}', { gets: gets(g).join(', ') })) : null,
          org.queues.some((q) => q.group === g.id) ? el('span', { class: 'person-note' }, $t('Accepts requests from everyone here')) : null),
        org.admin
          ? el('div', { class: 'person-controls' }, button($t('People…'), () => groupPeople(org, g)),
            el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('More for {name}', { name: g.name }), onclick: (e) => openMenu(e.currentTarget, [
              { label: $t('Rename…'), onSelect: async () => { const n = await promptText({ title: $t('Rename the group'), label: $t('Name'), value: g.name, confirm: $t('Rename') }); if (n) { await act('setOrgGroup', org.id, n, g.id); refresh() } } },
              queueItem(org, g),
              { sep: true },
              { label: $t('Delete group…'), danger: true, onSelect: async () => { if (await confirmAction({ title: $t('Delete “{name}”?', { name: g.name }), body: $t('People lose folders they had only through this group. No one is removed from the organization.'), confirm: $t('Delete group') })) { await act('removeOrgGroup', org.id, g.id); refresh() } } }
            ], { label: g.name }) }, svg(icons.more)))
          : null))
      : [el('li', { class: 'fineprint-plain' }, $t('No groups yet.'))]))
  ]
}

// Whether a group takes requests: a queue everyone in the organization can
// ask, and the group handles.
function queueItem (org, g) {
  const q = org.queues.find((x) => x.group === g.id)
  if (!q) return { label: $t('Accept requests'), hint: $t('Everyone in {name} can send requests to {name2}', { name: org.name, name2: g.name }), onSelect: async () => { await act('createOrgQueue', org.id, g.id); toast($t('Everyone in {name} can now send requests to {name2}, under Requests', { name: org.name, name2: g.name })); refresh() } }
  return { label: $t('Stop accepting requests…'), onSelect: async () => { if (await confirmAction({ title: $t('Stop accepting requests for {name}?', { name: g.name }), body: $t('No one can send new requests, and people lose access to the ones they sent. You keep the queue and everything in it.'), confirm: $t('Stop accepting requests') })) { await act('removeOrgFolder', org.id, q.id); refresh() } } }
}

async function newGroup (org) {
  const name = await promptText({ title: $t('New group'), label: $t('Name'), placeholder: $t('Design'), confirm: $t('Choose people…') })
  if (!name) return
  const id = await act('setOrgGroup', org.id, name)
  if (id) { await groupPeople(org, { id, name, people: [] }); refresh() }
}

async function groupPeople (org, g) {
  const res = await dialog({ title: $t('Members of {name}', { name: g.name }), fields: [el('div', { class: 'org-checks' }, ...checks(org.people.map((p) => ({ id: p.userId, name: p.name })), (p) => g.people.includes(p.id)))], confirm: $t('Save') })
  if (res?.action !== 'confirm') return
  for (const p of org.people) if (Boolean(res.data[p.userId]) !== g.people.includes(p.userId)) await act('setInGroup', org.id, g.id, p.userId, Boolean(res.data[p.userId]))
  refresh()
}

// ---- folders ---------------------------------------------------------------------------

const subjectName = (org, s) => (s === 'all' ? $t('Everyone') : s.startsWith('g:') ? org.groups.find((g) => g.id === s.slice(2))?.name : org.people.find((p) => p.userId === s.slice(2))?.name)
const givenTo = (org, f) => Object.entries(f.access).map(([s, r]) => [subjectName(org, s), r]).filter(([n]) => n).map(([n, r]) => `${n} ${ROLE_LABEL[r].toLowerCase()}`)

function folders (org) {
  const mine = state.folders.filter((f) => f.shared && !f.org && f.role === 'owner' && !state.folders.find((p) => p.id === f.parentId)?.shared)
  return [
    head(org.admin ? $t('Admins have every folder. Everyone else has the folders they’re given here.') : $t('Folders you have access to.'),
      org.admin ? button($t('Add a folder…'), (e) => (mine.length ? openMenu(e.currentTarget, [{ label: $t('New folder…'), onSelect: () => newFolder(org) }, { sep: true }, { heading: $t('A folder you already share') }, ...mine.map((f) => ({ label: f.name, onSelect: () => handOver(org, f) }))], { label: $t('Add a folder') }) : newFolder(org)), 'btn btn-primary') : null),
    el('ul', { class: 'people', 'aria-label': $t('Folders') }, ...(org.folders.length
      ? org.folders.map((f) => el('li', { class: 'person' },
        el('span', { class: 'person-name' }, f.name,
          el('span', { class: 'person-note' }, givenTo(org, f).join(' · ') || $t('Admins only')),
          f.outside.length ? el('span', { class: 'person-note' }, $t('From outside: {map}', { map: f.outside.map((p) => p.name).join(', ') })) : null),
        org.admin
          ? el('div', { class: 'person-controls' }, button($t('Manage access…'), () => give(org, f)),
            el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('More for {name}', { name: f.name }), onclick: (e) => openMenu(e.currentTarget, [
              { label: $t('Share outside the organization…'), onSelect: () => shareDialog(f.id) },
              { sep: true },
              { label: $t('Remove from {name}…', { name: org.name }), danger: true, onSelect: () => takeOut(org, f) }
            ], { label: f.name }) }, svg(icons.more)))
          : null))
      : [el('li', { class: 'fineprint-plain' }, org.admin ? $t('No folders yet.') : $t('None yet.'))]))
  ]
}

async function newFolder (org) {
  const name = await promptText({ title: $t('New folder'), label: $t('Name'), confirm: $t('Manage access…') })
  if (!name) return
  const id = await act('createOrgFolder', org.id, name)
  if (id) { await give(org, { id, name, access: {} }); refresh() }
}

async function handOver (org, f) {
  const ok = await confirmAction({ title: $t('Move “{name}” to {name2}?', { name: f.name, name2: org.name }), body: $t('Its admins will own it with you, and can change who has access. People who have access now keep it.'), confirm: $t('Move'), danger: false })
  if (ok && await act('addOrgFolder', org.id, f.id)) { await give(org, { id: f.id, name: f.name, access: {} }); refresh() }
}

async function takeOut (org, f) {
  const ok = await confirmAction({ title: $t('Remove “{name}” from {name2}?', { name: f.name, name2: org.name }), body: $t('It becomes an ordinary shared folder that you own. People who had access through the organization lose it, and commonplace deletes their copies.'), confirm: $t('Remove') })
  if (ok) { await act('removeOrgFolder', org.id, f.id); refresh() }
}

// Everyone, then each group, then people one by one: what each may do.
async function give (org, f) {
  const row = (subject, name, note) => el('div', { class: 'option' },
    el('div', { class: 'option-label' }, name, note ? el('span', { class: 'person-note' }, note) : null),
    el('div', { class: 'option-control' }, el('select', { class: 'tool-select', name: subject, 'aria-label': name }, el('option', { value: '' }, $t('No access')), ...GIVES.map((r) => el('option', { value: r, selected: f.access[subject] === r || null }, ROLE_LABEL[r])))))
  const someone = el('details', { class: 'way-options' }, el('summary', {}, $t('Individual people')), ...org.people.filter((p) => !p.admin).map((p) => row(`p:${p.userId}`, p.name)))
  someone.open = Object.keys(f.access).some((s) => s.startsWith('p:'))
  const res = await dialog({
    title: $t('Who has access to “{name}”', { name: f.name }),
    wide: true,
    body: $t('If someone has access in more than one way, the higher level applies. Admins always have access.'),
    fields: [el('div', { class: 'org-give' }, row('all', $t('Everyone in {name}', { name: org.name }), $t('Including people who join later')), ...org.groups.map((g) => row(`g:${g.id}`, g.name, $t('{n, plural, one {# person} other {# people}}', { n: g.people.length }))), someone)],
    confirm: $t('Save')
  })
  if (res?.action !== 'confirm') return
  for (const [subject, role] of Object.entries(res.data)) if ((f.access[subject] || '') !== role) await act('setOrgAccess', org.id, f.id, subject, role || null)
  refresh()
}

// ---- rules -----------------------------------------------------------------------------

function rules (org) {
  const r = org.rules
  const set = async (patch) => { await act('setOrgRules', org.id, patch); refresh() }
  const days = (key, none, list) => el('select', { class: 'tool-select', 'aria-label': none, disabled: org.admin ? null : '', onchange: (e) => set({ [key]: Number(e.target.value) }) },
    ...[...new Set([...list, r[key]])].sort((a, b) => a - b).map((n) => el('option', { value: String(n), selected: n === r[key] || null }, n ? $t('{n, plural, one {# day} other {# days}}', { n }) : none)))
  const tick = (key, on, label) => el('input', { type: 'checkbox', 'aria-label': label, checked: r[key] === on ? '' : null, disabled: org.admin ? null : '', onchange: (e) => set({ [key]: e.target.checked ? on : key === 'outside' ? 'managers' : !on }) })
  const row = (label, hint, control) => el('div', { class: 'option' }, el('div', { class: 'option-label' }, label, el('span', { class: 'person-note' }, hint)), el('div', { class: 'option-control' }, control))
  const ids = Object.keys(levels)
  return [
    head($t('These rules apply to every folder in the organization, and to everyone who has access.')),
    el('div', { class: 'safety-levels', role: 'radiogroup', 'aria-label': $t('Security level') }, ...ids.map((id) => el('button', { type: 'button', class: 'safety-level', role: 'radio', 'aria-checked': String(org.level === id), disabled: org.admin ? null : '', onclick: () => set(levels[id].values) }, el('strong', {}, levels[id].name), el('span', {}, levels[id].says)))),
    el('div', { class: 'org-rules' },
      row($t('Only admins can invite people from outside'), $t('No one else can share outside, whatever access their group has.'), tick('outside', 'admins', $t('Only admins can invite people from outside'))),
      row($t('Maximum lifetime of invite links'), $t('People who already joined with a link keep access.'), days('linkDays', $t('No limit'), [0, 1, 7, 30, 90])),
      row($t('Maximum access for people from outside'), $t('After that, commonplace deletes their copy. Applies to links created from now on.'), days('outsideDays', $t('No limit'), [0, 7, 30, 90, 365])),
      row($t('Prevent people who can only view or comment from copying, printing and exporting'), $t('commonplace enforces this in the app. It can’t prevent photos of the screen.'), tick('copying', false, $t('No copying by viewers'))),
      row($t('Keep files inside commonplace only'), $t('Folders can’t also be kept as ordinary files on members’ computers. Existing ones are removed.'), tick('asFiles', false, $t('Keep files inside commonplace only'))),
      row($t('Require a passphrase on every computer'), $t('commonplace won’t open the organization’s files on a computer without one.'), tick('passphrase', true, $t('Require a passphrase on every computer'))))
  ]
}

// ---- what's happened ----------------------------------------------------------------------

// The organization's own log, in its own words: joining, leaving, admins.
const ownLine = (org, e) => ({
  made: $t('{by} created {name}', { by: e.by, name: org.name }),
  added: e.role === 'coowner' ? $t('{by} made {who} an admin', { by: e.by, who: e.who }) : $t('{who} joined, approved by {by}', { who: e.who, by: e.by }),
  role: e.role === 'coowner' ? $t('{by} made {who} an admin', { by: e.by, who: e.who }) : $t('{by} removed {who} as an admin', { by: e.by, who: e.who }),
  removed: $t('{by} removed {who} from {name}', { by: e.by, who: e.who, name: org.name })
})[e.what] || (e.what === 'owner' ? null : logLine(e))

async function log (org) {
  const all = await cp.org('orgLog', org.id)
  const rows = all.map((e) => ({ at: e.at, text: e.org ? ownLine(org, e) : logLine(e), place: e.org ? '' : e.place })).filter((r) => r.text)
  const list = el('ol', { class: 'access-log org-log' })
  const find = el('input', { type: 'search', class: 'settings-find', placeholder: $t('Search people and folders'), 'aria-label': $t('Search people and folders'), oninput: () => draw() })
  const draw = () => {
    const q = find.value.trim().toLowerCase()
    const hits = rows.filter((r) => `${r.text} ${r.place}`.toLowerCase().includes(q))
    list.replaceChildren(...hits.slice(0, 200).map((r) => el('li', {}, el('time', { datetime: new Date(r.at).toISOString(), title: new Date(r.at).toLocaleString(locale()) }, when(r.at)), el('span', {}, r.text, r.place ? el('span', { class: 'person-note' }, $t('In {place}', { place: r.place })) : null))),
      ...(hits.length > 200 ? [el('li', {}, el('span', {}), el('span', { class: 'person-note' }, $t('And {hitsCount} more. Save the log to see all of them.', { hitsCount: hits.length - 200 })))] : []))
  }
  find.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault() })
  draw()
  return [
    head($t('All access changes across the organization. Each entry is signed, so no one can alter it.'), button($t('Save as .csv…'), () => saveLog(org.id, rows, true))),
    find, list
  ]
}

// Keeps the page current while it's on screen (not under someone's hands).
window.addEventListener('commonplace:files', () => {
  const page = $('#org-page')
  if (!$('#profile-dialog')?.open || page.hidden || page.contains(document.activeElement) && document.activeElement.matches('select, input')) return
  renderOrgs()
})

// Whether a file may be opened here: an organization can ask for a
// passphrase first.
export async function mayOpenHere (docId) {
  const org = state.files.find((f) => f.docId === docId)?.org
  if (!org || !state.orgs?.find((o) => o.id === org.id)?.rules.passphrase || (await cp.lockState()).on) return true
  const res = await dialog({ title: $t('{name} requires a passphrase', { name: org.name }), body: $t('Its files open only on computers where commonplace is protected with a passphrase. You set it once, and no one else can see it.'), confirm: $t('Set a passphrase…') })
  if (res?.action === 'confirm') window.dispatchEvent(new CustomEvent('commonplace:settings', { detail: { page: 'security' } }))
  return false
}
