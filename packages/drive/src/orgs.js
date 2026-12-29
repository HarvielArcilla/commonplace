// Organizations: a list of people, in groups, and the shared folders that
// belong to them all (docs/MODEL.md). An organization is a document (type
// 'org') that syncs between its people like any other:
//
//   - Its membership log says who's in it. Admins are its owner and
//     co-owners, everyone else a viewer, so only admins can change what it
//     says, and every computer checks that.
//   - Its content says which groups there are, which folders are the
//     organization's, and who gets each one: everyone, a group, or a person.
//   - Each folder is an ordinary shared folder (a space) with its own log.
//     The admins co-own it, and their computers keep its people in step with
//     what the organization says (parts/orgs.js). So access to a folder never
//     depends on having read the organization first, and nothing here is a
//     second way of deciding who may do what.
//
// What admins decide, each thing on its own, the newest decision counting
// (choices.js):
//   groups  id -> its name
//   in      "<group>/<userId>" -> true
//   folders docId -> true
//   queues  docId -> the group that handles the requests in it; everyone in
//           the organization can ask there (parts/requests.js)
//   access  "<folder>/all", "<folder>/g:<group>", "<folder>/p:<userId>" -> role
//   rules   see ORG_RULES
//   signin  "company" -> how people sign in with the company's account
// And what their computers note, as plain maps:
//   sent    "<folder>/<userId>" -> the folder's invite, sealed to that person
//   names   userId -> name (what admins' computers know them by)
//   proved  userId -> when they last signed in with the company's account

import { $t } from '@commonplace/words'
import { isDocId, isHex64, GIVEN_ROLES, higher } from '@commonplace/core'
import { choices, nextAt } from './choices.js'

export const DECIDED = ['groups', 'in', 'folders', 'access', 'rules', 'queues', 'signin']

export const orgApp = {
  type: 'org',
  kind: 'org',
  name: $t('Organization'),
  description: $t('People, groups and their shared folders.'),
  hidden: true, // shown in Settings and beside its folders, not as a file
  schemaVersion: 1,
  initContent () {},
  preview () { return '' },
  thumbnail () { return null },
  history: { roots: [] }
}

// Roles an organization gives in a folder.
export const ORG_ROLES = ['manager', 'editor', 'commenter', 'viewer']

// What an organization can ask of its folders and of the people in it.
//   outside     who may bring in people from outside: 'managers' of a folder
//               (whoever can share it), or 'admins' only. Held to by every
//               computer: with 'admins', nobody else gets the right to share.
//   linkDays    the longest an invite link works (0: as long as you like)
//   outsideDays when access from a link ends at the latest (0: never)
//   copying     whether people who can only view or comment may copy, print
//               and export
//   asFiles     whether people's computers may keep the folders as real files
//   passphrase  people are asked to lock commonplace before opening its files
//   records     admins are told who opens which file (parts/org-care.js)
//   keepDays    how long admins' computers keep a file taken out of a folder
export const ORG_RULES = {
  outside: { about: $t('who can invite people from outside'), default: 'managers', options: ['managers', 'admins'] },
  linkDays: { about: $t('how long links work'), default: 30, max: 365 },
  outsideDays: { about: $t('when access from a link ends'), default: 0, max: 3650 },
  copying: { about: $t('copying, printing and exporting'), default: true },
  asFiles: { about: $t('keeping folders as ordinary files'), default: true },
  passphrase: { about: $t('requiring a passphrase'), default: false },
  records: { about: $t('recording who opens files'), default: false },
  keepDays: { about: $t('how long removed files are kept'), default: 0, max: 3650 }
}
export const ORG_LEVELS = {
  open: { name: $t('Relaxed'), says: $t('Anyone who can share a folder can invite people. Best for small groups who know each other.'), values: { outside: 'managers', linkDays: 0, outsideDays: 0, copying: true, asFiles: true, passphrase: false } },
  standard: { name: $t('Standard'), says: $t('Like Relaxed, but links expire after 30 days.'), values: { outside: 'managers', linkDays: 30, outsideDays: 0, copying: true, asFiles: true, passphrase: false } },
  strict: { name: $t('Strict'), says: $t('Only admins can invite people from outside, for up to 90 days. Files stay inside commonplace, protected by a passphrase.'), values: { outside: 'admins', linkDays: 7, outsideDays: 90, copying: false, asFiles: false, passphrase: true } }
}
export const orgLevelOf = (rules) => Object.keys(ORG_LEVELS).find((id) => Object.entries(ORG_LEVELS[id].values).every(([k, v]) => rules[k] === v)) || null

export function cleanRule (key, v) {
  const r = ORG_RULES[key]
  if (!r) return undefined
  if (r.options) return r.options.includes(v) ? v : r.default
  if (typeof r.default === 'boolean') return typeof v === 'boolean' ? v : r.default
  return Number.isFinite(v) ? Math.min(r.max, Math.max(0, Math.round(v))) : r.default
}

export const cleanOrgName = (v, max = 60) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
export const isGroupId = (v) => /^[0-9a-f]{8}$/.test(String(v))
// "all", "g:<group>" or "p:<userId>".
export const isSubject = (s) => s === 'all' || (String(s).startsWith('g:') && isGroupId(s.slice(2))) || (String(s).startsWith('p:') && isHex64(s.slice(2)))

// What an organization's document says, checked. (It's asked for each file
// shown, so it's read again only when the document has changed, or when a
// time in it has come. Look, don't change.)
const read = new WeakMap() // ydoc -> { org, until }
export function readOrg (ydoc) {
  const known = read.get(ydoc)
  if (known && Date.now() < known.until) return known.org
  if (!known) ydoc.on('update', () => { read.get(ydoc).until = 0 })
  const org = parse(ydoc)
  read.set(ydoc, { org, until: Math.min(...DECIDED.map((name) => nextAt(ydoc.getMap(name)))) })
  return org
}

function parse (ydoc) {
  const [named, within, listed, given, set, asked] = DECIDED.map((name) => choices(ydoc.getMap(name)))
  const groups = new Map()
  for (const [id, { v }] of named) if (isGroupId(id)) groups.set(id, { id, name: cleanOrgName(v) || $t('Group'), people: new Set() })
  for (const key of within.keys()) {
    const [g, userId] = key.split('/')
    if (isHex64(userId)) groups.get(g)?.people.add(userId)
  }
  const folders = new Map()
  for (const id of listed.keys()) if (isDocId(id)) folders.set(id, { id, access: new Map() })
  for (const [key, { v: role }] of given) {
    const [id, subject] = key.split('/')
    if (ORG_ROLES.includes(role) && isSubject(subject) && (!subject.startsWith('g:') || groups.has(subject.slice(2)))) folders.get(id)?.access.set(subject, role)
  }
  const rules = Object.fromEntries(Object.keys(ORG_RULES).map((k) => [k, cleanRule(k, set.get(k)?.v)]))
  // (A queue's access follows from whose it is, so nobody sets it.)
  const queues = new Map()
  for (const [id, { v: group }] of asked) if (isDocId(id) && isGroupId(group)) queues.set(id, { id, group, access: new Map([['all', 'respondent'], [`g:${group}`, 'editor']]) })
  return { groups, folders, queues, rules }
}

// Who should have a folder, and as what: userId -> role. people: those in
// the organization, admins: those of them who run it.
export function whoGets (org, folder, people, admins) {
  const out = new Map()
  for (const userId of people) {
    let role = folder.access.get('all') || null
    for (const g of org.groups.values()) if (g.people.has(userId)) role = higher(role, folder.access.get(`g:${g.id}`) || null)
    role = higher(role, folder.access.get(`p:${userId}`) || null)
    if (role === 'manager' && org.rules.outside === 'admins') role = 'editor'
    if (admins.has(userId)) role = 'coowner'
    if (GIVEN_ROLES.includes(role)) out.set(userId, role)
  }
  return out
}
