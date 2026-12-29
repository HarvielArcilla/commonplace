// What the window is told of each file: its place, people, access and how
// it's syncing, and what's shown of it without opening it.

import { $t } from '@commonplace/words'
import { PEOPLE, readMeta, signatureStatus } from '@commonplace/core'
import { readSignoff, SIGNOFF } from '@commonplace/core/signoff'
import { openThreadCount, readThreads } from '@commonplace/core/threads'
import { readKept } from './always-on.js'
import { openConflicts } from './conflicts.js'
import { sharedTags } from './tags.js'

// (All files are described again this often, whatever is known to differ.)
const ALL_AGAIN_MS = 60e3
const LOOKS = 6 // raised when what a glance holds changes (glance, _look)
const NO_GLANCE = { people: {}, preview: '', thumb: null, review: { comments: 0, suggestions: 0 }, conflicts: [], kept: [] }

function safeCall (fn, fallback) {
  try { return fn() } catch { return fallback }
}

function safePreview (app, ydoc) {
  try {
    return app.preview ? String(app.preview(ydoc)).slice(0, 160) : ''
  } catch {
    return ''
  }
}

export class Describing {
  list () { return this._listBy((id) => this.describe(id)) }

  _listBy (describe) {
    // Organizations show in Settings, not as files; a file's own
    // small space is part of the file.
    return [...this.files.values()]
      .filter((e) => !['org', 'share', 'chat', 'talk', 'notes'].includes(e.type) && !(e.keptFor && !e.lastOpenedAt && !e.contributed))
      .map((e) => describe(e.docId))
      .sort((a, b) => (b.lastActivityAt || 0) - (a.lastActivityAt || 0))
  }

  // The same list for the window, which asks after every change: only what
  // may read differently is described again. Most changes are to one file
  // (someone typing), and say so to _changed; any other means all of them.
  // That this comes to the same is proofs/Dirty.lean, as long as every
  // change that shows in another file's description says it's more than one
  // file's (test/list-changes.test.js looks for one that doesn't). In any
  // case they're all described again after a while.
  listAgain () {
    const kept = this._told
    const all = this._mayAll || !kept || Date.now() - kept.at > ALL_AGAIN_MS
    const now = new Map()
    const files = this._listBy((id) => {
      const d = (!all && !this._mayDiffer.has(id) && kept.files.get(id)) || this.describe(id)
      now.set(id, d)
      return d
    })
    this._told = { files: now, at: all ? Date.now() : kept.at }
    this._mayAll = false
    this._mayDiffer.clear()
    return files
  }

  // Every entry of a type. Sorted out once per change to the list, since
  // it's asked for each file shown.
  ofType (type) {
    if (!this._byType) {
      this._byType = new Map()
      for (const e of this.files.values()) this._byType.has(e.type) ? this._byType.get(e.type).push(e) : this._byType.set(e.type, [e])
    }
    return this._byType.get(type) || []
  }

  // My own folders, and the shared folders I'm in (shared: true, id = the
  // folder's docId).
  listFolders () {
    const mine = [...this.folders.values()]
      .map((f) => ({ ...f, pinned: Boolean(this.uploads.state.pins[f.id]), home: this.homeOf(f.id), project: this.projectIn(f.id)?.docId || null, parentId: this.folders.has(f.parentId) ? f.parentId : null }))
    const shared = this.shared.folders().map((e) => {
      const access = this.engine.access(e.docId) || {}
      return {
        id: e.docId,
        name: e.title || $t('Shared folder'),
        parentId: this.shared.placeOf(e.docId),
        shared: true,
        pinned: Boolean(this.uploads.state.pins[e.docId]),
        home: this.homeOf(e.docId),
        project: this.projectIn(e.docId)?.docId || null,
        org: this._orgSummary(e.docId),
        role: access.role || null,
        owner: e.owner || null,
        people: this.engine.membersDetailed(e.docId).filter((m) => !this._listed(e.docId).some((k) => k.server === m.userId)).length, // (not computers that keep it)
        removed: this.removedFrom(e.docId).length,
        createdAt: e.addedAt,
        // Kept as real files on this computer (where), whether that's
        // allowed, and whether I decide that for everyone.
        open: {
          allowed: this.openFolders.allowed(e.docId),
          at: this.openFolders.state[e.docId]?.root || null,
          manage: Boolean(access.manage)
        }
      }
    })
    return [...mine, ...shared]
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))
  }

  apps () {
    return [...this.appsByType.values()]
      .filter((a) => !a.hidden)
      .map((a) => ({ type: a.type, kind: a.kind, name: a.name, description: a.description, starts: a.starts || [] }))
  }

  // When someone else last changed it and who, and when I did.
  _lastChange (entry) {
    const recent = this._recent.get(entry.docId)
    const [now, kept] = [recent?.at || 0, entry.lastChangedAt || 0]
    return { at: Math.max(now, kept), by: now >= kept ? recent?.by || entry.lastChangedBy || null : entry.lastChangedBy, mine: entry.lastEditedAt || 0 }
  }

  describe (docId) {
    const entry = this.files.get(docId)
    if (!entry) return null
    const status = this.engine.status(docId) || { peers: [], here: [], pending: 0, active: false }
    const app = this.appsByType.get(entry.type)
    const doc = this.engine.getDoc(docId)
    const seen = this.glance(docId)
    // Names: what people wrote in the file, else what they told us when they
    // connected (remembered for when they're offline), else a placeholder.
    const nameOf = (userId, fallback) => seen.people[userId] || fallback || entry.names?.[userId] || this._orgName(userId) || $t('Someone')
    const access = this.engine.access(docId) || {}
    // A file shared on its own: whether I'm waiting, removed, or used up a
    // link is up to its small space.
    const accessId = this.shared.accessId(docId)
    const spaceAccess = accessId === docId ? access : this.engine.access(accessId) || {}
    const ownerId = access.owner || entry.owner?.userId || null
    const owner = ownerId ? { userId: ownerId, name: ownerId === this.identity.userId ? this.identity.name : nameOf(ownerId, entry.owner?.name) } : null
    const isOwner = ownerId === this.identity.userId
    const ownerOnline = isOwner || status.peers.some((p) => p.userId === ownerId)
    const { at: remoteAt, by: changeBy, mine } = this._lastChange(entry)
    const changeAt = Math.max(remoteAt, mine)
    const members = doc?.members.exists
      ? doc.members.detailed().map(({ userId, role, until, after, org }) => ({
        userId,
        org: Boolean(org), // has it by being in the organization
        role,
        until,
        after,
        name: userId === this.identity.userId ? this.identity.name : nameOf(userId),
        online: userId === this.identity.userId || status.peers.some((p) => p.userId === userId),
        // Has it through the shared folder it's in.
        via: this.shared.isFolder(entry.space) ? { folderId: entry.space, name: this.files.get(entry.space)?.title || null } : null
      }))
      : []
    // People connected with a valid invite whom the owner hasn't added yet
    // (to the file's own small space, if it's shared on its own).
    const waiting = (accessId === docId ? status : this.engine.status(accessId) || status).peers.filter((p) => p.pending && !members.some((m) => m.userId === p.userId)).map((p) => ({ userId: p.userId, role: p.role, name: nameOf(p.userId, p.name), online: true, pending: true }))
    const { done, total } = entry.type === 'project' ? this._workIn(docId) : {}
    return {
      docId,
      type: entry.type,
      title: entry.title,
      owner,
      role: access.role || (isOwner ? 'owner' : null),
      access: {
        role: access.role || null,
        pending: Boolean(spaceAccess.pending),
        removed: Boolean(spaceAccess.removed),
        waitingForKey: Boolean(access.waitingForKey || spaceAccess.waitingForKey),
        waitingForApproval: Boolean(spaceAccess.waitingForApproval),
        inviteProblem: spaceAccess.inviteProblem || null,
        managed: Boolean(access.hasMembership),
        manage: Boolean(access.manage),
        owns: Boolean(access.owns)
      },
      // Who's been asked to approve it or read it, and how that stands.
      signoff: safeCall(() => this.signoffSummary(docId), undefined),
      // The organization it belongs to: { id, name }, or null.
      org: this._orgSummary(docId),
      members: [...members, ...waiting],
      // Viewers and commenters may copy, print and export; and whether I may.
      takeAllowed: safeCall(() => this.takeAllowed(docId), true),
      mayTake: safeCall(() => this.mayTake(docId), true),
      // The always-on computers that keep it, and how (parts/always-on.js).
      kept: safeCall(() => this.keptBy(docId), []),
      // Always on this computer, whatever the storage limit (room.js).
      pinned: entry.type === 'file' && this.uploads.room.isPinned(docId),
      // People who can open it only while I'm online (I own it).
      guests: isOwner ? this.guests.list(docId) : [],
      // People with an approval link asking the owner to let them in.
      requests: access.manage ? this.engine.requests(accessId).map((r) => ({ ...r, name: nameOf(r.userId, r.name) })) : [],
      tags: this.tagsOf(docId),
      projects: this.projectsOf(docId),
      // A project: how it stands, and the folder it is ({ status, due, doneAt,
      // folderId, rooms, queue }), queue being where it takes requests.
      project: entry.type === 'project' && seen.work ? { status: seen.work.status, due: seen.work.due, doneAt: seen.work.doneAt, folderId: this.folderOfProject(docId), rooms: seen.work.rooms, queue: this.queueOf(docId), done, total } : null,
      contributed: Boolean(entry.contributed),
      contributors: entry.contributors || [],
      starred: Boolean(entry.starred),
      trashedAt: entry.trashedAt || null,
      addedAt: entry.addedAt,
      lastOpenedAt: entry.lastOpenedAt || null,
      lastSeenAt: entry.lastSeenAt || null, // (put away; parts/since.js)
      lastEditedAt: entry.lastEditedAt || null,
      // Most recent change by anyone, and who made it if it wasn't me.
      lastChangeAt: changeAt || null,
      lastChangedBy: changeAt > (entry.lastEditedAt || 0) ? changeBy : null,
      lastActivityAt: Math.max(changeAt || 0, entry.lastOpenedAt || 0, entry.addedAt || 0),
      waitingForPeer: !entry.type, // joined by invite, nothing received yet
      // Openable by this app; newerFormat: a newer app wrote it, so it opens
      // read-only here (editing could damage what this app doesn't know).
      supported: !entry.type || Boolean(app),
      newerFormat: Boolean(app && (entry.schemaVersion || 1) > app.schemaVersion) || Boolean(doc?.members.needsNewer),
      appName: app?.name || null,
      kind: app?.kind || null,
      folderId: this.shared.placeOf(docId),
      // In a shared folder for me only: someone else's file I put there.
      localOnly: this.shared.localOnly(docId),
      // Who has it is decided by the shared folder it's in, not by the file.
      inSpace: this.shared.isFolder(entry.space),
      preview: seen.preview,
      // A small picture of the start of the file, for the icon view.
      thumb: seen.thumb,
      // Open comments and pending suggestions.
      review: seen.review,
      syncMode: entry.syncMode === 'open' ? 'open' : 'always',
      // My access ended ({ at, after }), or ends at `until`.
      ended: entry.ended || null,
      accessUntil: this.engine.getDoc(accessId)?.members.member(this.identity.userId)?.until || null,
      // A guest: only while the owner is online. away: they aren't now.
      guest: entry.guest ? { after: entry.guest.after, away: Boolean(entry.guestAway) } : null,
      // Paused to protect this computer (see _guard), and why.
      held: entry.held ? { bytes: entry.heldBytes || 0, reason: entry.heldReason || 'size', folderId: entry.space && entry.space !== this.indexId ? entry.space : null } : null,
      // Uploaded files: whether the contents are here, and why not.
      upload: entry.type === 'file' ? this.uploads.status(docId) : null,
      conflicts: seen.conflicts.map((c) => ({ ...c, names: c.names.map(([userId, name]) => nameOf(userId, name)) })),
      sync: {
        active: Boolean(status.active),
        // Show peers by the name they currently use in this document.
        peers: status.peers.map((p) => ({ ...p, name: nameOf(p.userId, p.name) })),
        here: (status.here || []).map((p) => ({ ...p, name: nameOf(p.userId, p.name) })),
        live: status.peers.length > 0,
        ownerOnline,
        lastSyncedAt: status.lastSyncedAt || null,
        lastSyncedWith: status.lastSyncedWith || null,
        lastSyncedDevice: status.lastSyncedDevice || null,
        // My own other computers connected for this file.
        devices: (status.devices || []).map((d) => ({ ...d, name: this.devicesMap.get(d.id)?.called || d.name })),
        pending: status.pending,
        // People who can't sync with me until one of us updates.
        // (Someone joining a file shared on its own meets it in its space first.)
        outdated: [...new Map([...(status.outdated || []), ...(accessId === docId ? [] : this.engine.status(accessId)?.outdated || [])].map((p) => [p.userId, p])).values()].map((p) => ({ ...p, name: nameOf(p.userId, p.name) }))
      }
    }
  }

  // What's shown of a file without opening it: kept until it changes, and
  // for a file that isn't in memory, from its card on disk.
  glance (docId) {
    let g = this._glances.get(docId)
    if (g) return g
    const doc = this.engine.getDoc(docId)
    if (!doc) return NO_GLANCE
    g = (!doc._ydoc && this.engine.card(doc)?.glance) || this._look(docId)
    // (A card from before the Drive kept what it does now.)
    if (g.looks !== LOOKS) g = this._look(docId)
    this._glances.set(docId, g)
    return g
  }

  _look (docId) {
    const { ydoc } = this.engine.getDoc(docId)
    const app = this.appsByType.get(this.files.get(docId)?.type)
    return {
      looks: LOOKS,
      people: Object.fromEntries([...ydoc.getMap(PEOPLE)].map(([u, p]) => [u, p?.name]).filter(([, n]) => typeof n === 'string' && n)),
      preview: app ? safePreview(app, ydoc) : '',
      thumb: app?.thumbnail ? safeCall(() => app.thumbnail(ydoc), null) : null,
      review: app?.review ? safeCall(() => app.review(ydoc), { comments: 0, suggestions: 0 }) : { comments: safeCall(() => openThreadCount(ydoc), 0), suggestions: 0 },
      conflicts: openConflicts(ydoc).map((c) => ({ id: c.id, kind: c.kind, unit: c.unit, names: c.versions.map((v) => [v.userId, v.name]) })),
      kept: readKept(ydoc),
      tags: sharedTags(ydoc),
      signoff: ydoc.getMap(SIGNOFF).size ? readSignoff(ydoc, docId, (userId, proof, sig) => signatureStatus(userId, proof, Buffer.from(String(sig || ''), 'base64')) === 'ok') : undefined,
      // What there is to do in it, or how it stands (tasks, projects).
      work: app?.work ? safeCall(() => app.work(ydoc), null) : undefined,
      // How many comments it has, resolved or not (a task's show on its card).
      talk: this.files.get(docId)?.type === 'task' ? readThreads(ydoc).reduce((n, t) => n + t.messages.length, 0) : 0,
      typed: Boolean(readMeta(ydoc))
    }
  }
}
