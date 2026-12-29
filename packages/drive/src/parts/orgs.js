// The Drive's side of organizations (orgs.js): the ones I'm in, running one
// as an admin, and keeping its folders' people in step with it.
//
// Keeping in step ("tending") is done by admins' computers, whichever is on:
// what an organization says is signed by nobody but its admins, and so are
// the entries in each folder's log that carry it out. Doing it twice changes
// nothing, and two admins doing it at once are sorted out like any two
// people changing who has access (core/chain.js).

import { $t } from '@commonplace/words'
import crypto from 'node:crypto'
import { encodeInvite, sealTo, isOwnerRole, RANK, isDocId, isHex64, PEOPLE } from '@commonplace/core'
import { careOf } from './org-care.js'
import { choose, outdated, forget } from '../choices.js'
import { readOrg, whoGets, DECIDED, cleanRule, cleanOrgName, isGroupId, isSubject, orgLevelOf, ORG_ROLES, ORG_RULES } from '../orgs.js'

const TEND_MS = 400
const WAIT_MS = 8000 // how long an admin's computer leaves it to the first one
const DAY = 864e5
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16)

export class Orgs {
  _watchOrgs () {
    this._tending = new Map() // org -> timer
    const soon = (docId) => {
      const org = this.files.get(docId)?.type === 'org' ? docId : this.orgOf(docId)
      if (org) this._tendSoon(org)
    }
    this.engine.on('members', soon)
    this.engine.on('update', (docId, update, origin) => { if (this.files.get(docId)?.type === 'org' && origin !== 'disk') this._tendSoon(docId) })
  }

  _stopOrgs () { for (const t of this._tending.values()) clearTimeout(t); this._tending.clear() }

  _orgEntries () { return this.ofType('org').filter((e) => !e.ended) }
  _org (orgId) {
    const doc = this.files.get(orgId)?.type === 'org' && this.engine.getDoc(orgId)
    if (!doc) throw new Error($t('This organization doesn’t exist.'))
    return doc
  }

  // The organization a file or folder belongs to, or null.
  orgOf (docId) {
    const orgs = this._orgEntries()
    if (!orgs.length) return null
    const seen = new Set()
    for (let id = docId; id && !seen.has(id); id = this.shared.spaceOf(id)) {
      seen.add(id)
      const org = orgs.find((o) => { const said = this.engine.getDoc(o.docId) && readOrg(this.engine.getDoc(o.docId).ydoc); return said && (said.folders.has(id) || said.queues.has(id)) })
      if (org) return org.docId
    }
    return null
  }

  _orgSummary (docId) {
    const id = this.orgOf(docId)
    return id ? { id, name: this.files.get(id).title } : null
  }

  orgRules (orgId) { return readOrg(this._org(orgId).ydoc).rules }

  // What people in my organizations are known by, for names I haven't met.
  _orgName (userId) {
    for (const e of this._orgEntries()) { const n = this.engine.getDoc(e.docId)?.ydoc.getMap('names').get(userId); if (typeof n === 'string') return n.slice(0, 40) }
    return null
  }

  // The organizations I'm in, with everything their page shows.
  orgs () {
    return this._orgEntries().map((e) => {
      const doc = this.engine.getDoc(e.docId)
      const me = this.identity.userId
      const org = doc ? readOrg(doc.ydoc) : { groups: new Map(), folders: new Map(), queues: new Map(), rules: {} }
      const online = new Set((this.engine.status(e.docId)?.peers || []).map((p) => p.userId))
      const people = this.engine.membersDetailed(e.docId).map((m) => ({
        userId: m.userId,
        name: this._nameIn(e.docId, m.userId),
        admin: isOwnerRole(m.role),
        me: m.userId === me,
        online: m.userId === me || online.has(m.userId),
        signIn: doc ? this.orgSignedIn(e.docId, m.userId) : null,
        groups: [...org.groups.values()].filter((g) => g.people.has(m.userId)).map((g) => g.id)
      })).sort((a, b) => b.admin - a.admin || a.name.localeCompare(b.name))
      const admin = people.some((p) => p.me && p.admin)
      const ids = people.map((p) => p.userId)
      const admins = new Set(people.filter((p) => p.admin).map((p) => p.userId))
      return {
        id: e.docId,
        name: e.type && doc?.meta.get('title') ? e.title : $t('Joining…'),
        waiting: !this.engine.access(e.docId)?.role || Boolean(this.engine.access(e.docId)?.waitingForApproval),
        admin,
        people,
        requests: admin ? this.engine.requests(e.docId).map((r) => ({ userId: r.userId, name: r.name || $t('Someone') })) : [],
        groups: [...org.groups.values()].map((g) => ({ id: g.id, name: g.name, people: [...g.people].filter((u) => ids.includes(u)) })).sort((a, b) => a.name.localeCompare(b.name)),
        folders: [...org.folders.values()].map((f) => ({
          id: f.id,
          here: this.files.has(f.id),
          name: this.files.get(f.id)?.title || null,
          access: Object.fromEntries(f.access),
          people: whoGets(org, f, ids, admins).size,
          outside: this.engine.membersDetailed(f.id).filter((m) => !ids.includes(m.userId)).map((m) => ({ userId: m.userId, name: this._nameIn(f.id, m.userId), role: m.role, until: m.until }))
        })).filter((f) => f.here).sort((a, b) => a.name.localeCompare(b.name)),
        queues: [...org.queues.values()].filter((q) => this.files.has(q.id)).map((q) => ({ id: q.id, group: q.group, name: this.files.get(q.id).title })).sort((a, b) => a.name.localeCompare(b.name)),
        kept: this.keptBy(e.docId),
        rules: org.rules,
        level: orgLevelOf(org.rules),
        ...(doc ? careOf(this, e.docId) : { signIn: { asked: false, ok: true }, company: null, held: [] })
      }
    }).sort((a, b) => a.name.localeCompare(b.name))
  }

  // ---- running one (admins) ------------------------------------------------------

  async createOrg (name) { return this.create('org', cleanOrgName(name) || $t('Organization')) }

  // fn(set, doc): set(map, key, value) decides something; null takes it back.
  _run (orgId, fn) {
    const doc = this._org(orgId)
    if (!doc.members.owns(this.identity.userId)) throw new Error($t('Only the organization’s admins can change this.'))
    doc.ydoc.transact(() => fn((map, key, value) => choose(doc.ydoc.getMap(map), key, value, this.identity.userId), doc), 'local')
    this._tend(orgId)
    this._changed()
  }

  // A link to join it. Nobody comes in as an admin with a link.
  orgInvite (orgId, { ask = true, expiresIn = 7 * DAY, note = '' } = {}) { return this.invite(orgId, 'viewer', { ask, expiresIn, note }) }

  renameOrg (orgId, name) { this._run(orgId, (set, doc) => doc.meta.set('title', cleanOrgName(name) || $t('Organization'))) }

  // One more admin, or one fewer. It always keeps its owner, who is one.
  setOrgAdmin (orgId, userId, admin) {
    const doc = this._org(orgId)
    if (!doc.members.owns(this.identity.userId)) throw new Error($t('Only the organization’s admins can change this.'))
    const m = doc.members.member(userId)
    if (!m) throw new Error($t('This person isn’t in the organization.'))
    if (isOwnerRole(m.role) === Boolean(admin)) return
    if (!admin && doc.members.detailed().filter((x) => isOwnerRole(x.role)).length < 2) throw new Error($t('An organization needs at least one admin. Make someone else an admin first.'))
    const heir = m.role === 'owner' ? this._heir(doc, userId) : null
    this.engine.changeMembers(orgId, { owner: heir, roles: [{ userId, role: admin ? 'coowner' : 'viewer' }] })
    this._tend(orgId)
    this._changed()
  }

  // Who takes over from someone: me, or if that's me, another admin.
  _heir (doc, userId) {
    return userId !== this.identity.userId ? this.identity.userId : doc.members.detailed().find((x) => x.role === 'coowner')?.userId || null
  }

  // Makes a group, or renames one. Returns its id.
  setOrgGroup (orgId, name, id = crypto.randomBytes(4).toString('hex')) {
    if (!isGroupId(id)) throw new Error($t('This group doesn’t exist.'))
    if (!cleanOrgName(name)) throw new Error($t('Enter a group name.'))
    this._run(orgId, (set) => set('groups', id, cleanOrgName(name)))
    return id
  }

  removeOrgGroup (orgId, id) {
    this._run(orgId, (set) => set('groups', id, null)) // (who was in it and what it was given go unread)
  }

  setInGroup (orgId, groupId, userId, on) {
    this._run(orgId, (set, doc) => {
      if (!readOrg(doc.ydoc).groups.has(groupId) || !isHex64(userId)) throw new Error($t('This group doesn’t exist.'))
      if (on && !doc.members.member(userId)) throw new Error($t('This person isn’t in the organization.'))
      set('in', `${groupId}/${userId}`, on ? true : null)
    })
  }

  // A new folder of the organization's. Until someone's given it, only the
  // admins have it.
  async createOrgFolder (orgId, name) {
    if (!this._org(orgId).members.owns(this.identity.userId)) throw new Error($t('Only the organization’s admins can add a folder to it.'))
    const id = await this.createSharedFolder(name)
    this.addOrgFolder(orgId, id)
    return id
  }

  // Makes a shared folder of mine the organization's: its admins co-own it.
  addOrgFolder (orgId, folderId) {
    if (!this.shared.isFolder(folderId)) throw new Error($t('Only a shared folder can belong to an organization.'))
    if (this.shared.spaceOf(folderId)) throw new Error($t('Move this folder out of its parent folder first.'))
    if (this.orgOf(folderId)) throw new Error($t('This folder already belongs to an organization.'))
    if (!this.engine.access(folderId)?.owns) throw new Error($t('Only the folder’s owner can add it to an organization.'))
    this._run(orgId, (set) => set('folders', folderId, true))
  }

  // Gives a group a queue: everyone in the organization can ask it for
  // things, and the group handles them. Returns its id.
  async createOrgQueue (orgId, groupId) {
    const org = this._org(orgId)
    if (!org.members.owns(this.identity.userId)) throw new Error($t('Only the organization’s admins can do this.'))
    const { groups, queues } = readOrg(org.ydoc)
    if (!groups.has(groupId)) throw new Error($t('This group doesn’t exist.'))
    if ([...queues.values()].some((q) => q.group === groupId)) throw new Error($t('This group already accepts requests.'))
    const id = await this.createQueue(`${groups.get(groupId).name} requests`)
    this._run(orgId, (set) => set('queues', id, groupId))
    return id
  }

  // It goes back to being an ordinary shared folder of mine: the people who
  // had it through the organization don't any more. (A queue, too.)
  removeOrgFolder (orgId, folderId) {
    const log = this.engine.membership(folderId)
    const people = new Set(this._org(orgId).members.detailed().map((m) => m.userId))
    this._run(orgId, (set, { ydoc }) => {
      for (const subject of readOrg(ydoc).folders.get(folderId)?.access.keys() || []) set('access', `${folderId}/${subject}`, null)
      set('folders', folderId, null)
      set('queues', folderId, null)
      const sent = ydoc.getMap('sent')
      for (const key of [...sent.keys()]) if (key.startsWith(`${folderId}/`)) sent.delete(key)
    })
    const out = (log?.detailed() || []).filter((m) => m.org === orgId && people.has(m.userId) && m.userId !== this.identity.userId).map((m) => m.userId)
    const mine = log?.owner !== this.identity.userId ? this.identity.userId : null
    if (out.length || mine) this.engine.changeMembers(folderId, { owner: mine, out, after: 'hide' })
  }

  // Who gets a folder: subject is 'all', 'g:<group>' or 'p:<userId>'.
  setOrgAccess (orgId, folderId, subject, role) {
    if (!isSubject(subject)) throw new Error($t('This group doesn’t exist.'))
    if (role && !ORG_ROLES.includes(role)) throw new Error($t('Unknown role.'))
    this._run(orgId, (set, { ydoc }) => {
      if (!readOrg(ydoc).folders.has(folderId)) throw new Error($t('This folder doesn’t exist.'))
      set('access', `${folderId}/${subject}`, role || null)
    })
  }

  setOrgRules (orgId, patch) {
    const before = this.orgRules(orgId)
    this._run(orgId, (set) => { for (const k of Object.keys(patch)) if (k in ORG_RULES) set('rules', k, cleanRule(k, patch[k])) })
    // (A rule that's on is kept to by tending; one just turned off is undone here.)
    const now = this.orgRules(orgId)
    for (const id of readOrg(this._org(orgId).ydoc).folders.keys()) {
      if (!this.engine.access(id)?.owns) continue
      if (!before.copying && now.copying) this.engine.setTake(id, true)
      if (!before.asFiles && now.asFiles) this.setFolderOpen(id, true)
    }
    this._changed()
  }

  // Someone leaves the organization: out of it, its groups and every folder
  // of its, on whichever admin's computer is on. What they put in its folders
  // stays. Their own Drive is theirs, and nothing here touches it.
  removeFromOrg (orgId, userId) {
    if (userId === this.identity.userId) throw new Error($t('Another admin has to remove you.'))
    const doc = this._org(orgId)
    const m = doc.members.member(userId)
    if (!m) return
    this._run(orgId, (set, { ydoc }) => {
      for (const [map, key] of this._givenTo(ydoc, userId)) set(map, key, null)
      const names = ydoc.getMap('names')
      if (!names.has(userId)) names.set(userId, this._nameIn(orgId, userId))
    })
    this.engine.changeMembers(orgId, { owner: m.role === 'owner' ? this.identity.userId : null, out: [userId], after: 'hide' })
    this._tend(orgId)
    this._changed()
  }

  // Someone back with a new identity (swapPerson): in every group, and with
  // everything given to them by name, that the old one had.
  _swapInOrgs (oldId, newId) {
    for (const e of this._orgEntries()) {
      const doc = this.engine.getDoc(e.docId)
      if (!doc?.members.owns(this.identity.userId) || !doc.members.member(newId)) continue
      this._run(e.docId, (set) => {
        for (const [map, key, v] of this._givenTo(doc.ydoc, oldId)) { set(map, key.slice(0, -64) + newId, v); set(map, key, null) }
      })
    }
  }

  // The groups someone's in and what they've been given by name, as
  // [map, key, value].
  _givenTo (ydoc, userId) {
    const { groups, folders } = readOrg(ydoc)
    return [
      ...[...groups.values()].filter((g) => g.people.has(userId)).map((g) => ['in', `${g.id}/${userId}`, true]),
      ...[...folders.values()].filter((f) => f.access.has(`p:${userId}`)).map((f) => ['access', `${f.id}/p:${userId}`, f.access.get(`p:${userId}`)])
    ]
  }

  // Something I decided while another admin, without knowing, decided
  // otherwise a little later: theirs counts, and I'm told once.
  _tellOutdated (orgId) {
    const doc = this.engine.getDoc(orgId)
    const me = this.identity.userId
    if (!doc?.members.owns(me)) return
    const org = readOrg(doc.ydoc)
    const names = doc.ydoc.getMap('names')
    const person = (u) => (u === me ? this.identity.name : names.get(u) || $t('Someone'))
    const folder = (id) => `“${this.files.get(id)?.title || $t('a folder')}”`
    const subject = (s) => (s === 'all' ? 'everyone' : s.startsWith('g:') ? org.groups.get(s.slice(2))?.name || $t('a group') : person(s.slice(2)))
    const about = {
      groups: (id) => $t('the group {name}', { name: org.groups.get(id)?.name || '' }).trim(),
      in: (key) => { const [g, u] = key.split('/'); return $t('{person}’s membership of {name}', { person: person(u), name: org.groups.get(g)?.name || $t('a group') }) },
      folders: (id) => $t('the ownership of {folder}', { folder: folder(id) }),
      queues: (id) => $t('who handles {folder}', { folder: folder(id) }),
      access: (key) => { const [id, s] = key.split('/'); return $t('{subject}’s access to {folder}', { subject: subject(s), folder: folder(id) }) },
      rules: (key) => ORG_RULES[key]?.about || $t('the rules'),
      signin: () => $t('signing in with a company account')
    }
    const news = []
    doc.ydoc.transact(() => {
      for (const map of DECIDED) {
        for (const { what, mine, theirs } of outdated(doc.ydoc.getMap(map), me)) {
          forget(doc.ydoc.getMap(map), what, me)
          if (mine.v !== theirs.v) news.push({ by: theirs.by, byName: person(theirs.by), at: theirs.at, about: about[map](what) })
        }
      }
    }, 'local')
    for (const n of news) this.activity.overruled(orgId, n)
  }

  // ---- keeping its folders in step ------------------------------------------------

  // The first admin online (by ID) does it at once, others a little later
  // if it still needs doing, so they don't all sign the same thing.
  _tendSoon (orgId, wait = TEND_MS) {
    if (this._tending.has(orgId) || this.stopped) return
    const timer = setTimeout(() => {
      this._tending.delete(orgId)
      if (this.stopped || !this.files.has(orgId)) return
      try {
        this._takeFromOrg(orgId)
        this._tellOutdated(orgId)
        if (wait === TEND_MS && !this._firstAdmin(orgId)) this._tendSoon(orgId, WAIT_MS)
        else this._tend(orgId)
      } catch (err) { this.emit('error', err) }
    }, wait)
    timer.unref?.()
    this._tending.set(orgId, timer)
  }

  _firstAdmin (orgId) {
    const members = this.engine.membership(orgId)
    const online = (this.engine.status(orgId)?.peers || []).map((p) => p.userId).filter((u) => members?.owns(u))
    return online.every((u) => u >= this.identity.userId)
  }

  _tend (orgId) {
    const doc = this.engine.getDoc(orgId)
    const me = this.identity.userId
    if (!doc?.members.owns(me)) return
    const org = readOrg(doc.ydoc)
    const people = new Map(doc.members.detailed().map((m) => [m.userId, m]))
    const admins = new Set([...people.values()].filter((m) => isOwnerRole(m.role)).map((m) => m.userId))
    const names = doc.ydoc.getMap('names')
    const known = [...people.keys()].map((u) => [u, u === me ? this.identity.name : doc.ydoc.getMap(PEOPLE).get(u)?.name || this.files.get(orgId)?.names?.[u]]).filter(([u, n]) => n && names.get(u) !== n)
    if (known.length) doc.ydoc.transact(() => { for (const [u, n] of known) names.set(u, String(n).slice(0, 40)) }, 'local')
    const wants = new Map([...org.folders.values(), ...org.queues.values()].map((f) => [f.id, whoGets(org, f, [...people.keys()].filter((u) => this._staysIn(orgId, u, admins)), admins)]))
    for (const [id, want] of wants) this._tendFolder(orgId, id, want, { people, admins, rules: org.rules, sent: doc.ydoc.getMap('sent') })
    // Shared folders inside those have their people from them: only who
    // co-owns them, and anyone who's left, is seen to.
    for (const e of this.shared.folders()) if (!wants.has(e.docId) && this.orgOf(e.docId) === orgId) this._tendFolder(orgId, e.docId, null, { people, admins, rules: org.rules })
  }

  _tendFolder (orgId, id, want, { people, admins, rules, sent }) {
    const me = this.identity.userId
    const log = this.engine.membership(id)
    if (!log?.exists || !log.owns(me)) return // (not here yet, or another admin has to let me in)
    const left = (u) => !people.has(u) && this.engine.membership(orgId).isRemoved(u)
    const has = new Map(log.detailed().map((m) => [m.userId, m]))
    if (!want) want = new Map([...admins].map((u) => [u, 'coowner']))
    const top = Boolean(sent) // (one of its folders itself, not one inside it)
    const give = []
    const roles = []
    const out = []
    // Its owner is always an admin, and if they aren't any more, I take
    // over. (Whoever made a folder inside it owns that, until they leave.)
    const owner = admins.has(log.owner) || (!top && !left(log.owner)) ? null : me
    for (const [userId, role] of want) {
      const m = has.get(userId)
      if (userId === log.owner || userId === me) continue
      if (m && (m.role === role || (m.org !== orgId && RANK[m.role] >= RANK[role]))) continue
      give.push({ userId, role, enc: people.get(userId).enc, org: orgId, until: null })
    }
    for (const m of has.values()) {
      if (m.userId === me) continue
      if (left(m.userId) || (m.org === orgId && !want.has(m.userId))) { out.push(m.userId); continue }
      // (Given by hand, but more than the rules let anyone but admins have.)
      if (!want.has(m.userId) && isOwnerRole(m.role) && m.userId !== log.owner && top) roles.push({ userId: m.userId, role: rules.outside === 'admins' ? 'editor' : 'manager' })
      else if (rules.outside === 'admins' && m.role === 'manager' && !give.some((g) => g.userId === m.userId)) roles.push({ userId: m.userId, role: 'editor' })
      if (owner && m.userId === log.owner && !want.has(m.userId) && !out.includes(m.userId)) out.push(m.userId)
    }
    if (sent) {
      // Everyone who gets it by being in the organization is handed the
      // folder's address, sealed so that nobody else in it can read it.
      const gone = [...sent.keys()].filter((k) => k.startsWith(`${id}/`) && !want.has(k.slice(33)))
      const fresh = [...want.keys()].filter((u) => u !== me && !sent.has(`${id}/${u}`))
      if (gone.length || fresh.length) {
        const link = fresh.length && this._folderAddress(id)
        this.engine.getDoc(orgId).ydoc.transact(() => {
          for (const k of gone) sent.delete(k)
          for (const u of fresh) sent.set(`${id}/${u}`, sealTo(people.get(u).enc, Buffer.from(link)))
        }, 'local')
      }
    }
    if (give.length || roles.length || out.length || owner) this.engine.changeMembers(id, { give, owner, roles: roles.filter((r) => !out.includes(r.userId)), out, after: 'hide' })
    if (!top || !this.shared.isFolder(id)) return
    if (!rules.copying && log.take) this.engine.setTake(id, false)
    if (!rules.asFiles && log.open !== 'sealed') this.setFolderOpen(id, false)
  }

  // A link that finds the folder and lets nobody in by itself: whoever it's
  // for is in the folder's log already.
  _folderAddress (id) {
    const token = this.engine.createInvite(id, 'viewer', { ask: true, relays: this._relaysFor(id) })
    return encodeInvite(Buffer.from(this.files.get(id).secret, 'base64'), token)
  }

  // As someone in it: the folders I've been handed come into my Drive.
  _takeFromOrg (orgId) {
    const doc = this.engine.getDoc(orgId)
    if (!doc) return
    for (const [key, sealed] of doc.ydoc.getMap('sent')) {
      const [id, userId] = key.split('/')
      if (userId !== this.identity.userId || !isDocId(id) || typeof sealed !== 'string') continue
      const entry = this.files.get(id)
      // (One I had, lost and was given again arrives with a new address.)
      if (entry && (!entry.ended || entry.sentAs === hash(sealed))) continue
      const text = this.identity.openSealed(sealed)?.toString()
      if (!text) continue
      this.join(text).then((docId) => { if (docId === id) this._patch(id, { org: orgId, sentAs: hash(sealed) }) }).catch((err) => this.emit('error', err))
    }
  }

  // ---- what's happened ----------------------------------------------------------------

  // Every change to who has what, across the organization and its folders,
  // newest first (from their signed logs; see accessLog).
  orgLog (orgId) {
    const org = readOrg(this._org(orgId).ydoc)
    const ids = [orgId, ...[...org.folders.keys(), ...org.queues.keys()].filter((id) => this.files.has(id))]
    return ids.flatMap((id) => this.accessLog(id).map((e) => ({ ...e, place: this.files.get(id).title, org: id === orgId }))).sort((a, b) => b.at - a.at)
  }
}
