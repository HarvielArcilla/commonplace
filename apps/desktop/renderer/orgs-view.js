// Settings → Organization: the people, groups and folders of an
// organization, its rules, and what's happened in it (drive/orgs.js).
// Admins change it here; everyone else in it sees who's who.

import { $, el, svg, toast, dialog, promptText, confirmAction, openMenu, selectField, cleanError, plural } from './ui.js'
import { icons } from './icons.js'
import { state, cp, ROLE_LABEL, when } from './state.js'
import { checkMark, checkPerson, loadChecked, logLine, saveLog } from './access-view.js'
import { swapDialog } from './swap-view.js'
import { shareDialog } from './share.js'

const TABS = [['people', 'People'], ['groups', 'Groups'], ['folders', 'Folders'], ['rules', 'Rules'], ['log', 'Activity']]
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
      el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': `More for ${org.name}`, onclick: (e) => orgMenu(e.currentTarget, org, orgs) }, svg(icons.more))),
    ...(org.waiting
      ? [el('p', { class: 'fineprint-plain' }, 'You’ve asked to join. Its folders appear by themselves once an admin lets you in.')]
      : [el('div', { class: 'org-tabs', role: 'tablist' }, ...TABS.filter(([k]) => k !== 'log' || org.admin).map(([k, l]) => tab(k, l))),
          el('div', { role: 'tabpanel' }, ...await PANELS[shown.tab](org))]))
  if (focus) box.querySelector(`[data-tab="${focus}"]`)?.focus()
}

function none () {
  return [
    el('h2', {}, 'Organization'),
    el('p', { class: 'fineprint-plain' }, 'For a company, a class or a club. Put people in groups and give folders to a group: whoever joins the group gets them, and whoever leaves loses them, all at once.'),
    el('p', { class: 'fineprint-plain' }, 'It runs on its people’s own computers, like everything here. Its admins look after its folders. They can’t see anyone’s own Drive.'),
    el('div', { class: 'computer-actions' },
      el('button', { type: 'button', class: 'btn btn-primary', onclick: startOne }, 'Start an organization…'),
      el('button', { type: 'button', class: 'btn', onclick: () => { $('#profile-dialog').close(); $('[data-action="join"]').click() } }, 'Join with an invite'))
  ]
}

async function startOne () {
  const name = await promptText({ title: 'Start an organization', label: 'Name', confirm: 'Start', body: 'You’ll be its first admin. Make someone else an admin too, so it never depends on one person.' })
  if (!name) return
  const id = await act('createOrg', name)
  if (id) { shown = { org: id, tab: 'people' }; refresh() }
}

function orgMenu (anchor, org, orgs) {
  openMenu(anchor, [
    ...(orgs.length > 1 ? [...orgs.map((o) => ({ label: o.name, checked: o.id === org.id, onSelect: () => { shown = { org: o.id, tab: 'people' }; renderOrgs() } })), { sep: true }] : []),
    org.admin ? { label: 'Rename…', onSelect: async () => { const name = await promptText({ title: 'Rename the organization', label: 'Name', value: org.name, confirm: 'Rename' }); if (name) { await act('renameOrg', org.id, name); refresh() } } } : null,
    { label: 'Start another organization…', onSelect: startOne }
  ], { label: org.name })
}

const PANELS = { people, groups, folders, rules, log }
const head = (text, ...actions) => el('div', { class: 'org-bar' }, el('p', { class: 'fineprint-plain' }, text), ...actions)
const button = (label, onclick, cls = 'btn') => el('button', { type: 'button', class: cls, onclick }, label)

// ---- people ---------------------------------------------------------------------

async function people (org) {
  const groupName = (id) => org.groups.find((g) => g.id === id)?.name
  const row = (p) => el('li', { class: 'person' },
    el('span', { class: `presence-dot${p.online ? ' on' : ''}`, title: p.online ? 'Online' : 'Offline', 'aria-hidden': 'true' }),
    el('span', { class: 'person-name' }, el('span', {}, p.me ? `${p.name} (you)` : p.name, p.me ? null : checkMark(p)), el('span', { class: 'person-note' }, p.groups.map(groupName).join(', ') || 'In no group')),
    el('div', { class: 'person-controls' },
      p.admin ? el('span', { class: 'person-role' }, 'Admin') : null,
      org.admin || !p.me ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': `More for ${p.name}`, onclick: (e) => personMenu(e.currentTarget, org, p) }, svg(icons.more)) : null))
  return [
    head(org.admin ? 'Everyone in it can see who else is, and which groups they’re in.' : 'Admins look after who’s in it and what they get.', org.admin ? button('Invite people…', () => invite(org), 'btn btn-primary') : null),
    ...(org.requests.length
      ? [el('h4', { class: 'settings-sub' }, 'Asking to join'), el('ul', { class: 'people' }, ...org.requests.map((r) => el('li', { class: 'person' },
          el('span', { class: 'person-name' }, r.name),
          el('div', { class: 'person-controls' },
            button('Let in', async () => { await act('approveRequest', org.id, r.userId); refresh() }, 'btn btn-primary'),
            button('Decline', async () => { await act('declineRequest', org.id, r.userId); refresh() }, 'btn btn-quiet btn-danger'))))), el('h4', { class: 'settings-sub' }, 'Members')]
      : []),
    el('ul', { class: 'people', 'aria-label': 'People' }, ...org.people.filter((p) => !org.kept.some((k) => k.server === p.userId)).map(row)),
    ...(org.admin || org.kept.length ? await keptRunning(org) : [])
  ]
}

// An always-on computer as one of its admins: it lets people in, and gives
// and takes back folders, whoever's away.
async function keptRunning (org) {
  const mine = org.admin ? (await cp.alwaysOn()).filter((c) => !c.self) : []
  const row = (name, k, control) => el('li', { class: 'person' },
    el('span', { class: `presence-dot${k?.online ? ' on' : ''}`, 'aria-hidden': 'true' }),
    el('span', { class: 'person-name' }, name, el('span', { class: 'person-note' }, !k ? 'Not doing it' : k.still ? 'Getting ready…' : k.online ? 'Doing it' : 'Offline now')), control)
  const turn = (c, k) => button(k ? 'Stop' : 'Have it do this', async () => {
    if (!k && !await confirmAction({ title: `Have ${c.name} run ${org.name}?`, body: `It becomes an admin: it has every folder of ${org.name}, can read them, and carries out what the people who are admins decide. Whoever runs that computer could read them too.`, confirm: 'Make it an admin', danger: false })) return
    await act('setKept', org.id, c.key, k ? null : 'full')
    refresh()
  }, 'btn btn-quiet')
  const able = mine.filter((c) => c.reads)
  const rows = [...able.map((c) => { const k = org.kept.find((x) => x.key === c.key); return row(c.name, k, turn(c, k)) }), ...org.kept.filter((k) => !able.some((c) => c.key === k.key)).map((k) => row(k.name, k, null))]
  return [
    el('h4', { class: 'settings-sub' }, 'While the admins are away'),
    el('p', { class: 'fineprint-plain' }, rows.length ? 'Letting people in and giving them folders needs an admin’s computer on. An always-on one can do it at any hour.' : 'Letting people in and giving them folders needs an admin’s computer on. An always-on computer that keeps full copies can do it at any hour: add one under Always-on computers.'),
    rows.length ? el('ul', { class: 'people', 'aria-label': 'Always-on computers' }, ...rows) : null
  ].filter(Boolean)
}

function personMenu (anchor, org, p) {
  openMenu(anchor, [
    org.admin && org.groups.length ? { label: 'Groups…', onSelect: () => personGroups(org, p) } : null,
    org.admin ? { label: p.admin ? 'Stop being an admin' : 'Make an admin…', onSelect: () => setAdmin(org, p) } : null,
    p.me ? null : { label: 'Check it’s really them…', onSelect: () => checkPerson(p, renderOrgs) },
    org.admin && !p.me ? { label: 'They have a new identity…', onSelect: () => swapDialog(p, refresh) } : null,
    org.admin && !p.me ? { sep: true } : null,
    org.admin && !p.me ? { label: `Remove from ${org.name}…`, danger: true, onSelect: () => leave(org, p) } : null
  ], { label: p.name })
}

const checks = (items, on) => items.map((x) => el('label', { class: 'check' }, el('input', { type: 'checkbox', name: x.id, checked: on(x) ? '' : null }), x.name))

async function personGroups (org, p) {
  const res = await dialog({ title: `${p.name}’s groups`, fields: [el('div', { class: 'org-checks' }, ...checks(org.groups, (g) => p.groups.includes(g.id)))], confirm: 'Save' })
  if (res?.action !== 'confirm') return
  for (const g of org.groups) if (Boolean(res.data[g.id]) !== p.groups.includes(g.id)) await act('setInGroup', org.id, g.id, p.userId, Boolean(res.data[g.id]))
  refresh()
}

async function setAdmin (org, p) {
  const ok = await confirmAction(p.admin
    ? { title: p.me ? 'Stop being an admin?' : `Take ${p.name} off the admins?`, body: `${p.me ? 'You keep' : 'They keep'} what ${p.me ? 'your' : 'their'} groups are given, and nothing more.`, confirm: 'Stop being an admin' }
    : { title: `Make ${p.name} an admin?`, body: `${p.name} gets every folder of ${org.name}, and can add and remove anyone, including you.`, confirm: 'Make an admin', danger: false })
  if (ok) { await act('setOrgAdmin', org.id, p.userId, !p.admin); refresh() }
}

async function leave (org, p) {
  const ok = await confirmAction({
    title: `Remove ${p.name} from ${org.name}?`,
    body: `${p.name} is taken out of every group and every folder of ${org.name}, and commonplace removes their copies. What they put in those folders stays, and so does their own Drive, which was never ${org.name}’s. A copy they saved some other way can’t be taken back.`,
    confirm: 'Remove'
  })
  if (ok && await act('removeFromOrg', org.id, p.userId)) { toast(`${p.name} is out of ${org.name}`); refresh() }
}

async function invite (org) {
  const max = org.rules.linkDays
  const days = [1, 7, 30].filter((d) => !max || d <= max)
  const res = await dialog({
    title: `Invite people to ${org.name}`,
    body: 'Send one link to everyone. Each person who opens it joins as a member; you choose their groups after.',
    fields: [
      selectField({ label: 'The link works for', name: 'days', value: '7', options: days.map((d) => ({ value: String(d), label: plural(d, 'day') })) }),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'ask', checked: '' }), 'I approve each person')
    ],
    confirm: 'Copy link'
  })
  if (res?.action === 'confirm' && await act('orgInvite', org.id, { ask: Boolean(res.data.ask), expiresIn: Number(res.data.days) * 864e5 })) toast('Link copied. They open it with Join with invite.')
}

// ---- groups ------------------------------------------------------------------------

function groups (org) {
  const name = (u) => org.people.find((p) => p.userId === u)?.name
  const gets = (g) => org.folders.filter((f) => f.access[`g:${g.id}`]).map((f) => f.name)
  return [
    head('Give a folder to a group, and everyone in it has it.', org.admin ? button('New group…', () => newGroup(org), 'btn btn-primary') : null),
    el('ul', { class: 'people', 'aria-label': 'Groups' }, ...(org.groups.length
      ? org.groups.map((g) => el('li', { class: 'person' },
        el('span', { class: 'person-name' }, g.name,
          el('span', { class: 'person-note' }, g.people.length ? g.people.map(name).join(', ') : 'Nobody yet'),
          gets(g).length ? el('span', { class: 'person-note' }, `Gets ${gets(g).join(', ')}`) : null,
          org.queues.some((q) => q.group === g.id) ? el('span', { class: 'person-note' }, 'Takes requests from everyone here') : null),
        org.admin
          ? el('div', { class: 'person-controls' }, button('People…', () => groupPeople(org, g)),
            el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': `More for ${g.name}`, onclick: (e) => openMenu(e.currentTarget, [
              { label: 'Rename…', onSelect: async () => { const n = await promptText({ title: 'Rename the group', label: 'Name', value: g.name, confirm: 'Rename' }); if (n) { await act('setOrgGroup', org.id, n, g.id); refresh() } } },
              queueItem(org, g),
              { sep: true },
              { label: 'Delete group…', danger: true, onSelect: async () => { if (await confirmAction({ title: `Delete “${g.name}”?`, body: 'People lose the folders they only had through it. Nobody leaves the organization.', confirm: 'Delete group' })) { await act('removeOrgGroup', org.id, g.id); refresh() } } }
            ], { label: g.name }) }, svg(icons.more)))
          : null))
      : [el('li', { class: 'fineprint-plain' }, 'No groups yet.')]))
  ]
}

// Whether a group takes requests: a queue everyone in the organization can
// ask, and the group handles.
function queueItem (org, g) {
  const q = org.queues.find((x) => x.group === g.id)
  if (!q) return { label: 'Take requests', hint: `Everyone in ${org.name} can ask ${g.name} for things`, onSelect: async () => { await act('createOrgQueue', org.id, g.id); toast(`Everyone in ${org.name} can now ask ${g.name}, under Requests`); refresh() } }
  return { label: 'Stop taking requests…', onSelect: async () => { if (await confirmAction({ title: `Stop taking requests for ${g.name}?`, body: 'Nobody can ask any more, and people lose what they asked. You keep the queue and everything in it.', confirm: 'Stop taking requests' })) { await act('removeOrgFolder', org.id, q.id); refresh() } } }
}

async function newGroup (org) {
  const name = await promptText({ title: 'New group', label: 'Name', placeholder: 'Design', confirm: 'Choose people…' })
  if (!name) return
  const id = await act('setOrgGroup', org.id, name)
  if (id) { await groupPeople(org, { id, name, people: [] }); refresh() }
}

async function groupPeople (org, g) {
  const res = await dialog({ title: `Who’s in ${g.name}`, fields: [el('div', { class: 'org-checks' }, ...checks(org.people.map((p) => ({ id: p.userId, name: p.name })), (p) => g.people.includes(p.id)))], confirm: 'Save' })
  if (res?.action !== 'confirm') return
  for (const p of org.people) if (Boolean(res.data[p.userId]) !== g.people.includes(p.userId)) await act('setInGroup', org.id, g.id, p.userId, Boolean(res.data[p.userId]))
  refresh()
}

// ---- folders ---------------------------------------------------------------------------

const subjectName = (org, s) => (s === 'all' ? 'Everyone' : s.startsWith('g:') ? org.groups.find((g) => g.id === s.slice(2))?.name : org.people.find((p) => p.userId === s.slice(2))?.name)
const givenTo = (org, f) => Object.entries(f.access).map(([s, r]) => [subjectName(org, s), r]).filter(([n]) => n).map(([n, r]) => `${n} ${ROLE_LABEL[r].toLowerCase()}`)

function folders (org) {
  const mine = state.folders.filter((f) => f.shared && !f.org && f.role === 'owner' && !state.folders.find((p) => p.id === f.parentId)?.shared)
  return [
    head(org.admin ? 'Admins have all of them. Everyone else has what they’re given here.' : 'The ones you have.',
      org.admin ? button('Add a folder…', (e) => (mine.length ? openMenu(e.currentTarget, [{ label: 'New folder…', onSelect: () => newFolder(org) }, { sep: true }, { heading: 'One you share already' }, ...mine.map((f) => ({ label: f.name, onSelect: () => handOver(org, f) }))], { label: 'Add a folder' }) : newFolder(org)), 'btn btn-primary') : null),
    el('ul', { class: 'people', 'aria-label': 'Folders' }, ...(org.folders.length
      ? org.folders.map((f) => el('li', { class: 'person' },
        el('span', { class: 'person-name' }, f.name,
          el('span', { class: 'person-note' }, givenTo(org, f).join(' · ') || 'Only admins'),
          f.outside.length ? el('span', { class: 'person-note' }, `From outside: ${f.outside.map((p) => p.name).join(', ')}`) : null),
        org.admin
          ? el('div', { class: 'person-controls' }, button('Who gets it…', () => give(org, f)),
            el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': `More for ${f.name}`, onclick: (e) => openMenu(e.currentTarget, [
              { label: 'Share with someone outside…', onSelect: () => shareDialog(f.id) },
              { sep: true },
              { label: `Take out of ${org.name}…`, danger: true, onSelect: () => takeOut(org, f) }
            ], { label: f.name }) }, svg(icons.more)))
          : null))
      : [el('li', { class: 'fineprint-plain' }, org.admin ? 'No folders yet.' : 'None yet.')]))
  ]
}

async function newFolder (org) {
  const name = await promptText({ title: 'New folder', label: 'Name', confirm: 'Choose who gets it…' })
  if (!name) return
  const id = await act('createOrgFolder', org.id, name)
  if (id) { await give(org, { id, name, access: {} }); refresh() }
}

async function handOver (org, f) {
  const ok = await confirmAction({ title: `Give “${f.name}” to ${org.name}?`, body: `Its admins will own it with you, and can change who has it. People who have it now keep it.`, confirm: 'Give it', danger: false })
  if (ok && await act('addOrgFolder', org.id, f.id)) { await give(org, { id: f.id, name: f.name, access: {} }); refresh() }
}

async function takeOut (org, f) {
  const ok = await confirmAction({ title: `Take “${f.name}” out of ${org.name}?`, body: 'It becomes an ordinary shared folder of yours. People who had it through the organization lose it, and commonplace removes their copies.', confirm: 'Take it out' })
  if (ok) { await act('removeOrgFolder', org.id, f.id); refresh() }
}

// Everyone, then each group, then people one by one: what each may do.
async function give (org, f) {
  const row = (subject, name, note) => el('div', { class: 'option' },
    el('div', { class: 'option-label' }, name, note ? el('span', { class: 'person-note' }, note) : null),
    el('div', { class: 'option-control' }, el('select', { class: 'tool-select', name: subject, 'aria-label': name }, el('option', { value: '' }, 'No access'), ...GIVES.map((r) => el('option', { value: r, selected: f.access[subject] === r || null }, ROLE_LABEL[r])))))
  const someone = el('details', { class: 'way-options' }, el('summary', {}, 'One person at a time'), ...org.people.filter((p) => !p.admin).map((p) => row(`p:${p.userId}`, p.name)))
  someone.open = Object.keys(f.access).some((s) => s.startsWith('p:'))
  const res = await dialog({
    title: `Who gets “${f.name}”`,
    wide: true,
    body: 'Someone given it twice has whichever lets them do more. Admins always have it.',
    fields: [el('div', { class: 'org-give' }, row('all', `Everyone in ${org.name}`, 'Whoever joins later too'), ...org.groups.map((g) => row(`g:${g.id}`, g.name, plural(g.people.length, 'person', 'people'))), someone)],
    confirm: 'Save'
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
    ...[...new Set([...list, r[key]])].sort((a, b) => a - b).map((n) => el('option', { value: String(n), selected: n === r[key] || null }, n ? plural(n, 'day') : none)))
  const tick = (key, on, label) => el('input', { type: 'checkbox', 'aria-label': label, checked: r[key] === on ? '' : null, disabled: org.admin ? null : '', onchange: (e) => set({ [key]: e.target.checked ? on : key === 'outside' ? 'managers' : !on }) })
  const row = (label, hint, control) => el('div', { class: 'option' }, el('div', { class: 'option-label' }, label, el('span', { class: 'person-note' }, hint)), el('div', { class: 'option-control' }, control))
  const ids = Object.keys(levels)
  return [
    head('They hold in every folder of the organization, for everyone who has it.'),
    el('div', { class: 'safety-levels', role: 'radiogroup', 'aria-label': 'How careful to be' }, ...ids.map((id) => el('button', { type: 'button', class: 'safety-level', role: 'radio', 'aria-checked': String(org.level === id), disabled: org.admin ? null : '', onclick: () => set(levels[id].values) }, el('strong', {}, levels[id].name), el('span', {}, levels[id].says)))),
    el('div', { class: 'org-rules' },
      row('Only admins bring in people from outside', 'Nobody else gets the right to share, whatever their group is given.', tick('outside', 'admins', 'Only admins bring in people from outside')),
      row('Invite links work for at most', 'People who used one stay in after that.', days('linkDays', 'As long as they like', [0, 1, 7, 30, 90])),
      row('People from outside keep access for at most', 'Then commonplace removes their copy. For links made from now on.', days('outsideDays', 'No limit', [0, 7, 30, 90, 365])),
      row('No copying, printing or exporting by people who can only view or comment', 'commonplace holds them to it. It can’t stop a photo of the screen.', tick('copying', false, 'No copying by viewers')),
      row('Keep files inside commonplace', 'Folders aren’t also kept as real files on anyone’s computer. Those already there are removed.', tick('asFiles', false, 'Keep files inside commonplace')),
      row('A passphrase on every computer', 'commonplace won’t open the organization’s files on a computer without one.', tick('passphrase', true, 'A passphrase on every computer')))
  ]
}

// ---- what's happened ----------------------------------------------------------------------

// The organization's own log, in its own words: joining, leaving, admins.
const ownLine = (org, e) => ({
  made: `${e.by} started ${org.name}`,
  added: e.role === 'coowner' ? `${e.by} made ${e.who} an admin` : `${e.who} joined, let in by ${e.by}`,
  role: e.role === 'coowner' ? `${e.by} made ${e.who} an admin` : `${e.by} took ${e.who} off the admins`,
  removed: `${e.by} removed ${e.who} from ${org.name}`
})[e.what] || (e.what === 'owner' ? null : logLine(e))

async function log (org) {
  const all = await cp.org('orgLog', org.id)
  const rows = all.map((e) => ({ at: e.at, text: e.org ? ownLine(org, e) : logLine(e), place: e.org ? '' : e.place })).filter((r) => r.text)
  const list = el('ol', { class: 'access-log org-log' })
  const find = el('input', { type: 'search', class: 'settings-find', placeholder: 'Find a person or folder', 'aria-label': 'Find a person or folder', oninput: () => draw() })
  const draw = () => {
    const q = find.value.trim().toLowerCase()
    const hits = rows.filter((r) => `${r.text} ${r.place}`.toLowerCase().includes(q))
    list.replaceChildren(...hits.slice(0, 200).map((r) => el('li', {}, el('time', { datetime: new Date(r.at).toISOString(), title: new Date(r.at).toLocaleString() }, when(r.at)), el('span', {}, r.text, r.place ? el('span', { class: 'person-note' }, `In ${r.place}`) : null))),
      ...(hits.length > 200 ? [el('li', {}, el('span', {}), el('span', { class: 'person-note' }, `And ${hits.length - 200} more. Save it to see them all.`))] : []))
  }
  find.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault() })
  draw()
  return [
    head('Who was given what, and by whom, across the organization. Each line is signed, so nobody can alter it.', button('Save as .csv…', () => saveLog(org.id, rows, true))),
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
  const res = await dialog({ title: `${org.name} asks for a passphrase`, body: 'Its files open only on computers where commonplace is locked with one. You set it once, and nobody else learns it.', confirm: 'Set a passphrase…' })
  if (res?.action === 'confirm') window.dispatchEvent(new CustomEvent('commonplace:settings', { detail: { page: 'security' } }))
  return false
}
