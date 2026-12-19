// Membership: who may read and edit a space (docs/MODEL.md), as an
// append-only log that only the owner, and the people the owner lets share
// it (managers), can sign. A space is a document whose log this is; the
// files in it have no log of their own (spaces.js works out access and keys
// across nested spaces).
//
// Every peer holds the same log and checks every entry, so membership can't
// be forged by anyone but the owner. Entries:
//
//   create  - the document's first owner (and, for documents made before
//             membership existed, everyone already working on it); for a
//             space, its parent space and whether it's limited (only its own
//             members, not its parent's)
//   add     - give someone (or a cloud's group: `group`) a role; may carry
//             the current key, sealed to them,
//             the shared folder that gave it (folder), and when their access
//             ends (until) and what happens to their copy then (after)
//   role    - change someone's role (viewer, commenter, respondent, editor,
//             manager)
//   access  - change when someone's access ends, and what happens then
//   remove  - take someone out (after: what happens to their copy)
//   rotate  - start a new key epoch; the new key is sealed to each remaining
//             member (and, unless the space is limited, under its parent's
//             key: parentKey), and every invite link issued before it stops
//             working
//   grant   - seal a key to someone who gets it through a group, carrying
//             out a change to the cloud's roster
//   limit   - make the space limited, or not
//   rule    - roles for a path (`path`: a glob; `edit`, `comment`: who may)
//   host    - a computer that keeps the space: keep 'opened' or 'all', and
//             whether it can read (keys) or stores it sealed
//   share   - whether people may keep the space's files Open on their
//             computers ('allowed') or only Sealed ('sealed')
//   session - commonCode live sessions: allowed, and who may start and join
//   owner   - hand ownership to another member
//   revoke-invites - stop all invite links issued so far
//   retire-legacy  - stop accepting unsigned links from before roles existed
//   handover - the owner's standing promise for a file in a team drive (see
//             docs/TEAM-DRIVES.md): `to` (the drive's server) may pass
//             ownership to another member if the owner leaves the drive.
//             `to: null` withdraws it. Only the owner signs it, and it's
//             marked critical, so apps that don't know it stop syncing.
//
// Managers (shown as "Can edit and share") edit, and do what the owner does
// for everyone but the owner and other managers: invite, admit, change roles
// and when access ends, remove people, and change the key. So the file
// doesn't wait on one person's computer. Only the owner makes or removes
// managers, and transfers ownership. If two of them change access at once,
// the same fork rule as two of the owner's computers applies.
//
// Invite links carry a token signed by the owner or a manager: the role, and optionally an
// expiry (x), single use (once: the first person admitted with it uses it
// up) and approval (ask: the owner must say yes to each person). People
// holding a single-use or approval link get nothing until the owner has
// admitted them, so those links only work while the owner is online.
//
// Access that ends: a member's `until` (ms) is signed in the log like
// everything else. From then on every honest computer treats them as having
// no access, by its own clock, and the owner's computer removes them and
// moves everyone else to a new key as soon as it runs. `after` says what
// their own computer does with its copy then: 'keep' it (read-only, the
// default) or 'hide' it (delete it).
//
// What this can and can't do: once someone's access ends, honest peers stop
// sending them anything new and stop accepting their edits. A copy they
// already have can be deleted by commonplace ('hide'), but nothing can stop
// someone who saved it some other way. That is the contract.

import crypto from 'node:crypto'
import { Chain } from './chain.js'
import { sealTo } from './seal.js'
import { isHex64 } from './ids.js'

export const ROLES = ['viewer', 'commenter', 'respondent', 'editor', 'manager', 'owner']
// Roles the owner can give someone. A respondent reads the file and may add
// only their own sealed answers to a form (see respond.js).
export const GIVEN_ROLES = ['viewer', 'commenter', 'respondent', 'editor', 'manager']
export const canEdit = (role) => role === 'editor' || role === 'manager' || role === 'owner'
export const canManage = (role) => role === 'manager' || role === 'owner'
// What a manager may sign: changes to anyone but the owner and managers.
const MANAGER_TYPES = new Set(['add', 'role', 'access', 'remove', 'rotate', 'revoke-invites', 'retire-legacy', 'grant', 'limit', 'rule', 'host', 'share', 'session'])
export const canRespond = (role) => role === 'respondent'
export const canComment = (role) => role === 'commenter'
// A role a newer app gave (one this app doesn't know) counts as view-only
// here: they still get the file's key, and nothing they send is taken.
const roleHere = (role) => (GIVEN_ROLES.includes(role) ? role : 'viewer')
const isRole = (role) => typeof role === 'string' && /^[a-z-]{1,24}$/.test(role)
export const AFTER = ['keep', 'hide']
const cleanUntil = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : null)
const cleanAfter = (v) => (AFTER.includes(v) ? v : 'keep')

// A cloud's group as a member: "<roster ID>/<group ID>".
export const GROUP_KEY = /^[0-9a-f]{64}\/[a-z0-9-]{1,32}$/
export const RANK = { viewer: 0, commenter: 1, respondent: 1, editor: 2, manager: 3, owner: 4 }
export const higher = (a, b) => (a == null ? b : b == null ? a : RANK[b] > RANK[a] ? b : a)
const OPEN = ['sealed', 'allowed']
const KEEP = ['opened', 'all']
// Who a rule lets do something: nobody, at least a role, or some groups.
const cleanWho = (w) => {
  if (w === 'nobody') return 'nobody'
  if (w && typeof w === 'object' && GIVEN_ROLES.includes(w.min)) return { min: w.min }
  if (w && typeof w === 'object' && Array.isArray(w.groups)) return { groups: w.groups.filter((g) => GROUP_KEY.test(String(g))).slice(0, 16) }
  return null
}
const cleanPath = (p) => (typeof p === 'string' && p.length > 0 && p.length <= 200 && !p.includes('\0') ? p : null)

function emptyState (docId) {
  return {
    docId,
    parent: null, // the space this one is nested in
    limited: false, // only its own members, not its parent's
    groups: new Map(), // group key -> { role }
    parentKeys: new Map(), // epoch -> { parentEpoch, sealed }: this epoch's key under the parent's
    rules: new Map(), // path glob -> { edit, comment }
    hosts: new Map(), // userId -> { keep, keys }: computers that keep the space
    open: 'sealed', // whether its files may be Open on people's computers
    session: { live: false, start: 'editor', join: 'editor' },
    owner: null,
    owners: new Set(), // everyone who has ever been owner (their invites stay valid)
    members: new Map(), // userId -> { role, enc, folder, until, after }
    removed: new Map(), // userId -> { after, at }
    epoch: 0,
    grants: new Map(), // userId -> Map(epoch -> sealed key)
    invitesValidFrom: 0,
    usedInvites: new Map(), // single-use invite id -> userId it admitted
    legacyLinks: true // pre-membership invite links (no signature) still work
  }
}

function maySign (s, e) {
  if (e.by === s.owner) return e.type !== 'owner' || e.userId !== e.by
  // The handover's delegate may pass ownership on, to someone else.
  if (e.type === 'owner' && s.handover?.to === e.by) return e.userId !== e.by
  if (s.members.get(e.by)?.role !== 'manager' || !MANAGER_TYPES.has(e.type)) return false
  if (e.group !== undefined) return e.role !== 'manager' && e.role !== 'owner'
  if (e.type === 'add' || e.type === 'role') {
    if (e.role === 'manager' || e.role === 'owner') return false
  }
  if (e.userId !== undefined) {
    const target = s.members.get(e.userId)
    if (e.userId === s.owner || (target?.role === 'manager' && e.userId !== e.by)) return false
  }
  return true
}

function parentKey (s, epoch, k) {
  if (!k || !Number.isInteger(k.epoch) || typeof k.sealed !== 'string') throw new Error('bad parent key')
  s.parentKeys.set(epoch, { parentEpoch: k.epoch, sealed: k.sealed })
}

function grant (s, userId, epoch, sealed) {
  if (!sealed) return
  if (!s.grants.has(userId)) s.grants.set(userId, new Map())
  s.grants.get(userId).set(epoch, sealed)
}

function apply (s, e, i) {
  switch (e.type) {
    case 'create':
      if (i !== 0) throw new Error('create must come first')
      s.owner = e.owner
      s.owners.add(e.owner)
      for (const m of e.members || []) if (m.userId !== e.owner) s.members.set(m.userId, { role: m.role === 'viewer' ? 'viewer' : 'editor', enc: m.enc || null })
      s.members.set(e.owner, { role: 'owner', enc: e.ownerEnc || null })
      if (e.legacy === false) s.legacyLinks = false
      if (e.parent != null) {
        if (!/^[0-9a-f]{32}$/.test(String(e.parent)) || e.parent === s.docId) throw new Error('bad parent')
        s.parent = e.parent
        s.limited = Boolean(e.limited)
        if (e.parentKey) parentKey(s, 0, e.parentKey)
      }
      break
    case 'add': {
      if (e.group !== undefined) {
        if (!GROUP_KEY.test(String(e.group)) || !GIVEN_ROLES.includes(e.role) || e.role === 'manager') throw new Error('bad group')
        s.groups.set(e.group, { role: e.role })
        break
      }
      if (!isRole(e.role) || (e.role === 'owner' && e.userId !== s.owner)) throw new Error('bad role')
      // Adding someone again (to hand them a new key) keeps when their
      // access ends unless the entry says otherwise.
      const prev = s.members.get(e.userId)
      const owner = e.userId === s.owner
      s.members.set(e.userId, {
        role: owner ? 'owner' : roleHere(e.role),
        enc: e.enc || prev?.enc || null,
        folder: typeof e.folder === 'string' ? e.folder : null,
        until: owner ? null : 'until' in e ? cleanUntil(e.until) : prev?.until ?? null,
        after: 'after' in e ? cleanAfter(e.after) : prev?.after || 'keep'
      })
      s.removed.delete(e.userId)
      if (e.key) grant(s, e.userId, e.key.epoch, e.key.sealed)
      if (typeof e.via === 'string' && !s.usedInvites.has(e.via)) s.usedInvites.set(e.via, e.userId)
      break
    }
    case 'access': {
      const m = s.members.get(e.userId)
      if (!m || e.userId === s.owner) throw new Error('bad access change')
      m.until = cleanUntil(e.until)
      m.after = cleanAfter(e.after)
      break
    }
    case 'role':
      if (e.group !== undefined) {
        if (!s.groups.has(e.group) || !GIVEN_ROLES.includes(e.role) || e.role === 'manager') throw new Error('bad group role')
        s.groups.get(e.group).role = e.role
        break
      }
      if (!s.members.has(e.userId) || e.userId === s.owner || !isRole(e.role) || e.role === 'owner') throw new Error('bad role change')
      s.members.get(e.userId).role = roleHere(e.role)
      break
    case 'remove':
      if (e.group !== undefined) {
        if (!s.groups.delete(e.group)) throw new Error('no such group')
        break
      }
      s.hosts.delete(e.userId)
      if (e.userId === s.owner) throw new Error('the owner cannot be removed')
      s.removed.set(e.userId, { after: cleanAfter(e.after || s.members.get(e.userId)?.after), at: e.at || 0, seq: i })
      s.members.delete(e.userId)
      break
    case 'rotate':
      if (e.epoch !== s.epoch + 1) throw new Error('epochs must increase by one')
      s.epoch = e.epoch
      for (const [userId, sealed] of Object.entries(e.keys || {})) grant(s, userId, e.epoch, sealed)
      if (e.parentKey) parentKey(s, e.epoch, e.parentKey)
      s.invitesValidFrom = i + 1 // links made before this entry stop working
      s.legacyLinks = false
      break
    case 'owner':
      if (!s.members.has(e.userId) || e.userId === s.owner) throw new Error('new owner must be a member')
      s.members.get(s.owner).role = 'editor'
      s.owner = e.userId
      s.owners.add(e.userId)
      Object.assign(s.members.get(e.userId), { role: 'owner', until: null })
      s.handover = null // the new owner hasn't promised anything
      break
    case 'handover':
      if (e.to != null && !isHex64(String(e.to))) throw new Error('bad handover')
      s.handover = e.to ? { to: e.to, drive: typeof e.drive === 'string' ? e.drive.slice(0, 64) : null } : null
      break
    case 'grant':
      if (!isHex64(e.userId) || !Number.isInteger(e.epoch) || e.epoch > s.epoch || typeof e.sealed !== 'string') throw new Error('bad grant')
      grant(s, e.userId, e.epoch, e.sealed)
      break
    case 'limit':
      if (!s.parent) throw new Error('only a nested space can be limited')
      s.limited = Boolean(e.limited)
      break
    case 'rule': {
      const path = cleanPath(e.path)
      if (!path) throw new Error('bad rule')
      if (e.edit == null && e.comment == null) s.rules.delete(path)
      else s.rules.set(path, { edit: cleanWho(e.edit), comment: cleanWho(e.comment) })
      break
    }
    case 'host':
      if (!isHex64(e.userId)) throw new Error('bad host')
      if (e.keep == null) s.hosts.delete(e.userId)
      else s.hosts.set(e.userId, { keep: KEEP.includes(e.keep) ? e.keep : 'all', keys: e.keys !== false })
      break
    case 'share':
      s.open = OPEN.includes(e.open) ? e.open : 'sealed'
      break
    case 'session':
      s.session = { live: Boolean(e.live), start: GIVEN_ROLES.includes(e.start) ? e.start : 'editor', join: GIVEN_ROLES.includes(e.join) ? e.join : 'editor' }
      break
    case 'revoke-invites':
      s.invitesValidFrom = i + 1
      s.legacyLinks = false
      break
    case 'retire-legacy':
      s.legacyLinks = false
      break
    default:
      // An entry from a newer app. Ignoring it is safe unless it limits
      // who may do what (the newer app marks those `critical`); then this
      // app stops syncing the file until it's updated, rather than let in
      // someone the owner kept out.
      if (typeof e.type !== 'string') throw new Error('bad entry')
      if (e.critical) s.needsNewer = true
      s.unknown = (s.unknown || 0) + 1
  }
}

// A file's membership log, as a kind of chain (chain.js).
const MEMBERS = {
  prefix: 'commonplace/members/v1',
  empty: emptyState,
  maySign: (s, e, i) => (i === 0 ? e.type === 'create' && e.by === e.owner : maySign(s, e)),
  apply
}

export class Membership extends Chain {
  constructor (docId, entries = []) {
    super(MEMBERS, docId, entries)
  }

  get owner () { return this.state.owner }
  get epoch () { return this.state.epoch }
  get acceptsLegacyLinks () { return this.state.legacyLinks }
  // { to, drive } while the owner's handover stands, else null.
  get handover () { return this.state.handover || null }
  // The log has an entry only a newer app understands, and it limits access.
  get needsNewer () { return Boolean(this.state.needsNewer) }

  // ---- the space ---------------------------------------------------------------

  get parent () { return this.state.parent }
  get limited () { return this.state.limited }
  get open () { return this.state.open }
  get session () { return { ...this.state.session } }
  groups () { return [...this.state.groups].map(([group, g]) => ({ group, role: g.role })) }
  hosts () { return [...this.state.hosts].map(([userId, h]) => ({ userId, ...h })) }
  rules () { return [...this.state.rules].map(([path, r]) => ({ path, ...r })) }
  // { parentEpoch, sealed }: this epoch's key sealed under the parent's.
  parentKeyFor (epoch) { return this.state.parentKeys.get(epoch) || null }

  // Starts a log. `members` lets a document made before membership keep
  // everyone who was already working on it. For a nested space: `parent`
  // (its docId), `limited`, and `parentKey` ({ epoch, sealed }: its root
  // secret sealed under the parent's current key, unless limited).
  static create (identity, docId, { members = [], parent = null, limited = false, parentKey = null } = {}) {
    const m = new Membership(docId)
    const nest = parent ? { parent, limited: limited || undefined, parentKey: limited ? undefined : parentKey || undefined } : {}
    m.start(identity, { type: 'create', owner: identity.userId, ownerEnc: identity.encPublic, members, legacy: false, ...nest })
    return m
  }

  // Whether this person may change who has access (owner or manager).
  mayManage (userId) {
    return canManage(this.member(userId)?.role) && !this.hasEnded(userId)
  }

  // Appends an entry signed by the owner or a manager.
  append (identity, body) {
    if (!this.mayManage(identity.userId)) throw new Error('Only the owner and people who can share can change who has access.')
    return super.append(identity, body)
  }

  member (userId) {
    return this.state.members.get(userId) || null
  }

  isRemoved (userId) {
    return this.state.removed.has(userId)
  }

  // { after, at } for someone taken out, or null.
  removal (userId) {
    return this.state.removed.get(userId) || null
  }

  // Whether someone's access has run out (they're still in the log until
  // the owner's computer removes them).
  hasEnded (userId, now = Date.now()) {
    const m = this.member(userId)
    return Boolean(m?.until) && now >= m.until
  }

  // Members whose access has run out, for the owner to remove.
  lapsed (now = Date.now()) {
    return [...this.state.members].filter(([userId]) => this.hasEnded(userId, now)).map(([userId, m]) => ({ userId, after: m.after }))
  }

  // The soonest end of anyone's access still to come, or null.
  nextEnd (now = Date.now()) {
    let next = null
    for (const m of this.state.members.values()) if (m.until && m.until > now && (next == null || m.until < next)) next = m.until
    return next
  }

  sealedKeyFor (userId, epoch) {
    return this.state.grants.get(userId)?.get(epoch) || null
  }

  // What a peer may do: { role, pending, gated } or null for no access.
  // `invite` is the token they joined with, if any. pending: not in the log
  // yet. gated: they hold a single-use or approval link, so they get nothing
  // until the owner admits them.
  roleOf (userId, invite, now = Date.now()) {
    if (!this.exists) return { role: 'editor', pending: false, gated: false } // no membership yet: invite link = editor
    const m = this.member(userId)
    if (m) return this.hasEnded(userId, now) ? null : { role: m.role, pending: false, gated: false, until: m.until || null }
    // Someone taken out can't come back with a link made before that: only
    // with a new one (or by being added again).
    const removed = this.removal(userId)
    if (removed && !(Number(invite?.q) > removed.seq)) return null
    if (this.validInvite(invite, { userId, now })) return { role: invite.r, pending: true, gated: Boolean(invite.once || invite.ask) }
    if (!invite && this.state.legacyLinks) return { role: 'editor', pending: true, gated: false }
    return null
  }

  // Why a token can't be used, or null if it can. `userId` is who is using it.
  inviteProblem (token, { userId = null, now = Date.now() } = {}) {
    if (!token || typeof token !== 'object') return 'invalid'
    const { sig, ...body } = token
    if (body.d !== this.docId || !GIVEN_ROLES.includes(body.r)) return 'invalid'
    const signer = this.state.owners.has(body.by) || (this.member(body.by)?.role === 'manager' && body.r !== 'manager')
    if (!signer || !this.verify(body.by, body, sig)) return 'invalid'
    if (!(body.q >= this.state.invitesValidFrom)) return 'revoked'
    if (body.x != null && !(now < body.x)) return 'expired'
    if (body.u != null && !(now < body.u)) return 'expired' // the access it gives has ended
    if (body.once) {
      const usedBy = this.state.usedInvites.get(body.i)
      if (usedBy && usedBy !== userId) return 'used'
    }
    return null
  }

  validInvite (token, opts) {
    return this.inviteProblem(token, opts) === null
  }

  // options: { expiresAt (ms), once, ask }. The owner's name rides along so
  // the person joining knows whose file it is before anything arrives.
  // relays: always-on relays the file uses, so a joiner can fetch it from
  // one even when nobody who has it is online.
  // until, after: when the access it gives ends, and what happens then.
  // guest: this is a guest link (see drive/guests.js): access only while
  // the owner is online.
  createInvite (identity, role, { expiresAt = null, once = false, ask = false, relays = [], until = null, after = 'keep', guest = false } = {}) {
    if (!this.mayManage(identity.userId)) throw new Error('Only the owner and people who can share can invite people.')
    if (role === 'manager' && identity.userId !== this.state.owner) throw new Error('Only the owner can let people share.')
    const body = {
      d: this.docId,
      r: GIVEN_ROLES.includes(role) ? role : 'editor',
      q: this.entries.length,
      i: crypto.randomBytes(6).toString('hex'),
      by: identity.userId,
      n: identity.name,
      x: expiresAt ? Math.floor(expiresAt) : undefined,
      once: once || undefined,
      ask: ask || undefined,
      h: relays.length ? relays.slice(0, 4) : undefined,
      u: cleanUntil(until) || undefined,
      a: (until || guest) && after === 'hide' ? 'hide' : undefined,
      g: guest ? 1 : undefined
    }
    return { ...body, sig: this.sign(identity, body) }
  }

  // ---- owner actions (each returns the entries appended) -----------------

  // Admits someone with a role, sealing the current key to them if needed.
  // `via` is the id of the single-use invite this uses up, if any; `folder`
  // the shared folder whose members get this file, if that's why.
  // `until`, `after`: when their access ends and what happens then
  // (leave both out to keep what they had).
  admit (identity, { userId, role, enc, epochSecret, via, folder, until, after }) {
    if (userId !== this.state.owner && !GIVEN_ROLES.includes(role)) throw new Error('Unknown role.')
    const key = this.state.epoch > 0 && enc && epochSecret
      ? { epoch: this.state.epoch, sealed: sealTo(enc, epochSecret) }
      : undefined
    const ends = until !== undefined ? { until: cleanUntil(until), after: cleanAfter(after) } : {}
    return [this.append(identity, { type: 'add', userId, role: userId === this.state.owner ? 'owner' : role, enc, key, via, folder, ...ends })]
  }

  // Changes when someone's access ends (null: never) and what happens then.
  setAccess (identity, userId, { until = null, after = 'keep' } = {}) {
    return [this.append(identity, { type: 'access', userId, until: cleanUntil(until), after: cleanAfter(after) })]
  }

  setRole (identity, userId, role) {
    if (!GIVEN_ROLES.includes(role)) throw new Error('Unknown role.')
    return [this.append(identity, { type: 'role', userId, role })]
  }

  // Removes someone and moves everyone else to a fresh key.
  // after: what their computer does with its copy ('keep' or 'hide').
  // (extra, parentKey: as for rotate.)
  remove (identity, userId, newEpochSecret, { after, ...rotation } = {}) {
    const out = [this.append(identity, { type: 'remove', userId, after: after ? cleanAfter(after) : undefined })]
    out.push(this.rotate(identity, newEpochSecret, rotation))
    return out
  }

  // Members whose access has ended don't get the new key. extra: people who
  // get it through a group (userId -> enc). parentKey: { epoch, sealed },
  // the new key under the parent's current one (a nested, unlimited space).
  rotate (identity, newEpochSecret, { extra = {}, parentKey = null } = {}) {
    const keys = {}
    for (const [id, m] of this.state.members) if (m.enc && !this.hasEnded(id) && this.state.hosts.get(id)?.keys !== false) keys[id] = sealTo(m.enc, newEpochSecret)
    for (const [id, enc] of Object.entries(extra)) if (!keys[id] && isHex64(enc)) keys[id] = sealTo(enc, newEpochSecret)
    const nested = this.state.parent && !this.state.limited && parentKey ? { parentKey } : {}
    return this.append(identity, { type: 'rotate', epoch: this.state.epoch + 1, keys, ...nested })
  }

  // ---- space actions (each returns the entries appended) ----------------------

  addGroup (identity, group, role) { return [this.append(identity, { type: 'add', group, role })] }
  setGroupRole (identity, group, role) { return [this.append(identity, { type: 'role', group, role })] }
  removeGroup (identity, group) { return [this.append(identity, { type: 'remove', group })] }

  // A key for someone who joined one of the space's groups.
  grantKey (identity, userId, enc, epoch, epochSecret) {
    return [this.append(identity, { type: 'grant', userId, epoch, sealed: sealTo(enc, epochSecret) })]
  }

  // Limiting a space shuts its parent's people out, who know its key: so
  // it moves to a new key too.
  setLimited (identity, limited, newEpochSecret, opts) {
    const out = [this.append(identity, { type: 'limit', limited: Boolean(limited) })]
    if (limited) out.push(this.rotate(identity, newEpochSecret, opts))
    return out
  }

  // who: 'nobody', { min: role } or { groups: [...] }; both null clears it.
  setRule (identity, path, { edit = null, comment = null } = {}) {
    return [this.append(identity, { type: 'rule', path, edit, comment })]
  }

  // A computer that keeps the space (keep: null stops it).
  setHost (identity, userId, { keep = 'all', keys = true } = {}) {
    return [this.append(identity, { type: 'host', userId, keep, keys })]
  }

  setOpen (identity, open) { return [this.append(identity, { type: 'share', open })] }
  setSession (identity, { live, start, join }) { return [this.append(identity, { type: 'session', live, start, join })] }

  // By the owner, or by the handover's delegate (to someone else).
  transfer (identity, userId) {
    return [this.append(identity, { type: 'owner', userId })]
  }

  // The owner's handover to a team drive's server (to: null withdraws it).
  setHandover (identity, { to = null, drive = null } = {}) {
    if (identity.userId !== this.state.owner) throw new Error('Only the owner can promise a handover.')
    return [this.append(identity, to ? { type: 'handover', to, drive, critical: true } : { type: 'handover', to: null, critical: true })]
  }

  revokeInvites (identity) {
    return [this.append(identity, { type: 'revoke-invites' })]
  }

  retireLegacyLinks (identity) {
    return this.state.legacyLinks ? [this.append(identity, { type: 'retire-legacy' })] : []
  }

  list () {
    return [...this.state.members].map(([userId, m]) => ({ userId, role: m.role }))
  }

  // With each member's encryption key and the shared folder that added them.
  detailed () {
    return [...this.state.members].map(([userId, m]) => ({ userId, role: m.role, enc: m.enc, folder: m.folder || null, until: m.until || null, after: m.after || 'keep' }))
  }
}
