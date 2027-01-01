// commonDrive: the list of files you own or collaborate on, and the glue that
// keeps every one of them syncing in the background.
//
// Drive only ever reads a file's container metadata (type, title, owner,
// contributors). Content belongs to the app registered for that type, so new
// apps (commonSheets, commonSlides) plug in without changes here. (Projects
// and My work gather from other files: parts/projects.js.)

import { $t } from '@commonplace/words'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import * as Y from 'yjs'
import { FileStore, SyncEngine, SwarmTransport, LanTransport, RelayClient, loadOrCreateIdentity, canEdit, newDocSecret, deriveDocKeys, encodeInvite, parseInvite, initContainer, readMeta, updatePerson, History, restoreContent, BlobStore, directory, META, PEOPLE, AUTHORS, isHex64, isDocId, mixParts, readSaved, writeSaved, writeWhole } from '@commonplace/core'
import { Words } from './words.js'
import { Files, filesApp } from './files.js'
import { Policy } from './policy.js'
import { Guests } from './guests.js'
import { FarFolders } from './far-folders.js'
import { OpenFolders } from './open-folders.js'
import { SharedFolders, folderApp, shareApp, ITEMS } from './shared-folders.js'
import { Activity } from './activity.js'
import { Templates } from './templates.js'
import { NetworkSettings } from './network.js'
import { Access } from './parts/access.js'
import { Conflicts } from './parts/conflicts.js'
import { Folders } from './parts/folders.js'
import { Limits } from './parts/limits.js'
import { AlwaysOnComputers, KEPT, MINE } from './parts/always-on.js'
import { VersionHistory } from './parts/history.js'
import { SinceLast } from './parts/since.js'
import { Computers } from './parts/computers.js'
import { HomeServer, HAVE, homeKeys } from './parts/home.js'
import { Whether } from './parts/whether.js'
import { Chat, chatApp } from './parts/chat.js'
import { Messages, talkApp } from './parts/messages.js'
import { Notes, notesApp } from './parts/notes.js'
import { Orgs } from './parts/orgs.js'
import { OrgCare } from './parts/org-care.js'
import { Projects } from './parts/projects.js'
import { Requests } from './parts/requests.js'
import { Signoffs } from './parts/signoff.js'
import { TaskLinks } from './parts/task-links.js'
import { Tasks } from './parts/tasks.js'
import { Dates } from './parts/dates.js'
import { copyWork } from '@commonplace/projects/model'
import { Describing } from './parts/describing.js'
import { Meeting } from './parts/meeting.js'
import { Summary } from './parts/summary.js'
import { Tags } from './parts/tags.js'
import { WebLinks } from './parts/web-links.js'
import { orgApp } from './orgs.js'

// How long a guest waits for the owner before treating them as offline.
const GUEST_GRACE_MS = 60e3
const guestOf = (token) => (token?.g ? { after: token.a === 'hide' ? 'hide' : 'keep' } : null)

import { HANDOVER_ID } from './move.js'
export { sendDrive, receiveDrive } from './move.js'
export { Backups, findInSafe, readBackupFile, restoreBackup, newRecoveryKey, normalizeRecoveryKey } from './backup.js'
export { MAX_FILE_BYTES, fileKind, safeFileName, formatBytes, filesApp } from './files.js'
export { Policy, POLICY_FIELDS, POLICY_GROUPS, POLICY_LEVELS, levelOf, DEFAULT_POLICY, normalizePolicy } from './policy.js'
export { NetworkSettings, parseNodes } from './network.js'
export { orgApp, ORG_RULES, ORG_LEVELS } from './orgs.js'

// A checkpoint is saved once edits pause for a minute, and at least every
// ten minutes while someone keeps typing.
const HISTORY = { idleMs: 60e3, maxMs: 10 * 60e3 }

// Whether a change to the list of files could change what's in which project.
const PLACE = ['type', 'space', 'folderId', 'trashedAt', 'ended', 'title']
const movesAnything = (event) => [...event.changes.keys].some(([id, { action, oldValue }]) => {
  const now = event.target.get(id)
  return action !== 'update' || PLACE.some((k) => (oldValue?.[k] || null) !== (now?.[k] || null) && !(k === 'title' && now?.type === 'task'))
})

// For listAgain: kinds of file that show in how others are described, what
// about a file never does.
const SHOWN_ELSEWHERE = new Set(['org', 'share', 'folder', 'chat', 'talk', 'notes', 'project', 'task'])
const SMALL = new Set(['lastEditedAt', 'lastOpenedAt', 'lastSeenAt', 'lastChangedAt', 'lastChangedBy', 'contributed', 'contributors', 'starred', 'title', 'heldBy', HAVE])

export class Drive extends EventEmitter {
  // transport: sync over the internet (Hyperswarm). lan: also find computers
  // on the same network directly, with or without internet (options for tests).
  // readWords(bytes, name): the words in an uploaded file, and wordsShown:
  // those in pictures and scans (words.js; optional).
  // makeThumb(path): a small JPEG data URL for an uploaded image (optional).
  // clearTemp(): clears previews and such, for the storage limit (room.js).
  // policy: values that replace the default limits (see policy.js);
  // shownWhole(name): see OpenFolders.
  // appVersion: this app's version, shown to the people you sync with.
  // storageKey: this computer's key for what's on its disk (Sealed; the
  // desktop app keeps it in the system keychain). Without one, it's kept in
  // a file next to the Drive.
  constructor ({ dataDir, apps = [], swarm = {}, transport = true, lan = true, history = {}, deviceName = defaultDeviceName(), makeThumb = null, policy = {}, guestGraceMs = GUEST_GRACE_MS, appVersion = null, storageKey = null, filesRoot = null, shownWhole, readWords = null, wordsShown = null, clearTemp }) {
    super()
    this.dataDir = dataDir
    this.policy = new Policy(dataDir, policy)
    this.network = new NetworkSettings(dataDir)
    // Options passed in (tests, or COMMONPLACE_BOOTSTRAP) win over the settings.
    this.swarmOpts = { ...this.network.swarmOptions(), ...swarm }
    this.networkOverridden = Boolean(swarm.dht || swarm.bootstrap)
    this.appsByType = new Map([...apps, filesApp, folderApp, shareApp, orgApp, chatApp, talkApp, notesApp].map((a) => [a.type, a]))
    // What I know of people's lists of computers (public, signed; see
    // core/devices.js), kept across runs.
    this._usersFile = path.join(dataDir, 'users.json')
    try { directory.load(JSON.parse(fs.readFileSync(this._usersFile, 'utf8'))) } catch {}
    const key = storageKey || storageKeyFile(dataDir)
    this.identity = loadOrCreateIdentity(dataDir, key)
    this.device = { id: loadDeviceId(dataDir), name: String(deviceName).slice(0, 60) }
    this.store = new FileStore(path.join(dataDir, 'files'), { key })
    this.store.sealExisting() // anything brought in by a move or a restore
    this.engine = new SyncEngine({ identity: this.identity, store: this.store, device: this.device, blobs: new BlobStore(path.join(dataDir, 'blobs'), { key }), appVersion })
    // Each computer protects itself: it ignores people you've blocked and
    // takes a limited number of answers to a form from any one person.
    this.engine.isBlocked = (userId) => this.policy.isBlocked(userId)
    this.engine.answerLimit = () => this.policy.get('answersPerPerson')
    this.uploads = new Files(this, { makeThumb, clearTemp })
    this.words = new Words(this, { readFile: readWords, shown: wordsShown })
    this.openFolders = new OpenFolders(this, { filesRoot, whole: shownWhole })
    this.shared = new SharedFolders(this)
    this.far = new FarFolders(this)
    this.activity = new Activity(this)
    this.templates = new Templates(this)
    this.history = new History(this.store)
    this.historyTiming = { ...HISTORY, ...history }
    this._checkpoints = new Map() // docId -> { first, timer } for unsaved changes
    this._mayAll = true // which files may be described differently now: all, or
    this._mayDiffer = new Set() // these (listAgain)
    this._topicToDoc = new Map()
    this._joined = new Map() // docId -> Set(topicHex)
    this._soughtAt = new Map() // docId -> when I last looked elsewhere for its people
    this._open = new Set() // files open in a window right now
    this.transport = transport
      ? new SwarmTransport(this.engine, {
        ...this.swarmOpts,
        ...(homeKeys(dataDir) ? { keyPair: homeKeys(dataDir) } : {}),
        isLonely: (topicHex) => {
          return this._lonely(this._topicToDoc.get(topicHex))
        },
        onRefresh: () => this._seek(),
        relaysOnly: this.network.get().relaysOnly,
        isRelay: (remote) => Boolean(this.relays && this._met && this._isAlwaysOn(remote)),
        // Connections to always-on relays go to the relay client.
        route: (socket, remote) => {
          if (!this.relays?.isRelay(remote)) return false
          this.relays.addConnection(socket, remote)
          return true
        }
      })
      : null
    this.relays = this.transport
      ? new RelayClient(this.engine, { connect: (key) => this._connectRelay(key), disconnect: (key) => this._disconnectRelay(key) })
      : null
    this.relays?.on('status', () => this._changed())
    this.relays?.on('found', (docId, relay) => this._maybeTalk(docId, relay))
    if (this.relays) {
      // Relays keep uploaded files' chunks too.
      this.relays.chunksOf = (docId) => this.uploads._current(docId)?.chunks || []
      this.engine.chunkSources = (docId) => this.relays.chunkSources(docId)
    }
    this.lan = lan
      ? new LanTransport(this.engine, {
        ...(typeof lan === 'object' ? lan : {}),
        ...(this.transport ? { keyPair: this.transport.swarm.keyPair } : {}),
        mayMeet: (key) => !this.transport?.parted.has(key),
        topics: () => [...[...this._joined.values()].flatMap((set) => [...set].map((hex) => Buffer.from(hex, 'hex'))), ...[...this._joined.keys()].flatMap((id) => { const t = this.engine.seekTopics(id); return t.length && this._lonely(id) ? t : [] })]
      })
      : null

    // The index (my files, folders and computers) is itself a document,
    // synced between my own computers with the same machinery as a shared
    // file. Only my identity can derive its key, and it has no members.
    const indexDoc = this.engine.openDoc(this.identity.driveSecret())
    this.indexId = indexDoc.docId
    this.index = indexDoc.ydoc
    this._takeHandedOverIndex()
    // My Drive is my own space: files in it take their keys from it. (The
    // same first entry on each of my computers, so they agree.)
    this.engine.ensureSpace(this.indexId, { at: 0 })
    this.files = this.index.getMap('files')
    const days = this.index.getMap('days')
    this.index.on('afterTransaction', (tr) => {
      // (Which files were changed on which day shows somewhere else.)
      const only = [...tr.changed.keys()].every((t) => t === this.files || t === days)
      const keys = tr.changed.get(this.files)
      this._onlySmall = only && (!keys || this._smallChange) ? [...(keys || [])] : null
      this._smallChange = false
    })
    this.files.observe((e) => {
      this._smallChange = [...e.changes.keys].every(([id, c]) => {
        const now = this.files.get(id)
        return c.action === 'update' && now && Object.keys({ ...c.oldValue, ...now }).every((k) => SMALL.has(k) || JSON.stringify(c.oldValue[k]) === JSON.stringify(now[k]))
      })
    })
    // Personal folders: they organize your Drive only and are never shared.
    this.folders = this.index.getMap('folders')
    // Files I removed that a shared folder would otherwise bring back:
    // docId -> { at, folderId }. Kept in the index, so none of my computers
    // brings them back either.
    this.dismissed = this.index.getMap('dismissed')
    // My computers: deviceId -> { name, platform, linkedAt, lastSeenAt,
    // unlinked, called, home, away } (called: what I call it; home, away: parts/home.js)
    this.devicesMap = this.index.getMap('devices')
    // The always-on computers I look after (parts/always-on.js).
    this.mineMap = this.index.getMap(MINE)
    this._watchAlwaysOn()
    this._watchWhether()
    this._watchHome()
    this._attached = new Set()
    this._wired = new Map() // docId -> the contents being followed
    this._glances = new Map() // docId -> what's shown of a file (glance)
    this.engine.on('unloaded', (docId) => { this._wired.delete(docId); this.uploads.rest(docId); this.activity.rest(docId) })
    this.engine.on('loaded', (docId) => { if (this._attached.has(docId)) this._wire(docId) })
    this.engine.isOpen = (docId) => this._open.has(docId)
    this.engine.mayUnload = (docId) => !HOT.has(this.files.get(docId)?.type) && !this._checkpoints.has(docId) && !this.guests.watches(docId)
    this.engine.describeCard = (docId) => ({ glance: this._look(docId) })
    // (An entry changes with every edit; what's where, rarely.)
    this.files.observe((event) => { this._byType = null; if (movesAnything(event)) this._forgetProjects() })
    this.folders.observe(() => this._forgetProjects())
    // Files added or removed on my other computers.
    this.files.observe((event, tr) => {
      if (!(tr.origin && typeof tr.origin === 'object')) return // only changes that came from my other computers
      // (Spaces before the files in them.)
      const keys = [...event.changes.keys].sort(([a], [b]) => Boolean(this.files.get(a)?.space) - Boolean(this.files.get(b)?.space))
      for (const [docId, change] of keys) {
        const entry = this.files.get(docId)
        if (change.action === 'add' && (entry?.secret || entry?.space)) this._attach(entry)
        else if (change.action === 'delete') this._forget(docId)
        else if (change.action === 'update' && entry?.space && this._attached.has(docId) && this.engine.getDoc(docId)?.space !== entry.space) this._reopenIn(docId, entry.space)
        else if (change.action === 'update' && entry?.ended?.after === 'hide' && this._attached.has(docId)) this._wipe(docId)
        else if (change.action === 'update' && entry?.[HAVE] !== change.oldValue?.[HAVE]) this.uploads.decide(docId)
      }
    })
    // Guests (people who can open a file only while I'm online), and what
    // happens here when my own access to something ends.
    this.guests = new Guests(this)
    this.engine.on('overruled', (docId, clash) => this._tellOverruled(docId, clash))
    this.engine.on('access-ended', (docId, { after }) => this._accessEnded(docId, after))
    this.engine.on('members', (docId) => this._checkMyAccess(docId))
    this.engine.on('status', (status) => this._watchGuestHost(status))
    this.guestGraceMs = guestGraceMs
    this._hostSeen = new Map() // guest file -> when its owner was last connected
    this._guestTimer = setInterval(() => this._checkGuestHosts(), Math.min(15e3, guestGraceMs / 2))
    this._guestTimer.unref?.()
    this.devicesMap.observe(() => { this._checkUnlinked(); this._changed() })
    this._watchComputers()
    this._watchOrgs()
    this._watchOrgCare()
    this._watchMessages()
    this._watchRequests()
    this._watchSignoffs()

    this.engine.on('status', (status) => { this._rememberNames(status); this._changed(status.docId) })
    this.engine.on('members', () => { this.shared.soon(); this._changed() })
    this.engine.on('request', () => this._changed())
    // (Where to look for people changes with who has access, and with who's
    // been seen; core/engine/finding.js.)
    for (const what of ['topics', 'members', 'met']) this.engine.on(what, (docId) => this._syncTopics(docId))
    this.engine.on('parted', (key, userId) => this.transport?.part(key, userId))
    this.engine.on('diverged', (info) => this._recordConflicts(info))
    this._recent = new Map() // docId -> { at, by } for changes made by others
    this._persistTimers = new Map()
    this.engine.on('update', (docId, update, origin) => {
      this._glances.delete(docId)
      if (origin !== 'disk') this.openFolders.changed(docId)
      if (this.files.get(docId)?.type === 'task') this._tasksChanged(docId)
      if (this.files.get(docId)?.type === 'project') { this._forgetProjects(); if (origin === 'renderer') this._nameFolderSoon(docId) }
      if (docId === this.indexId) { if (origin !== 'disk') this._indexChanged(); return }
      if (origin === 'renderer') { this._patch(docId, { contributed: true, lastEditedAt: Date.now() }); this.countEdit(docId) }
      else if (origin !== 'disk' && origin !== 'local' && origin !== 'local-meta') { this._remoteChange(docId, update); this._guardSoon(docId) }
      if (origin !== 'disk' && origin !== 'local-meta' && this.files.has(docId)) this._scheduleCheckpoint(docId)
      if (origin !== 'disk') { this._chatChanged(docId); this._talkChanged(docId); this._notesChanged(docId) }
    })
  }

  async start () {
    this._joinTopics(this.indexId)
    this._applyRelays(this.indexId)
    if (this.lan) await this.lan.start().catch((err) => { this.lan = null; this.emit('error', err) })
    // Spaces first, then the files in them.
    const entries = [...this.files.values()]
    for (const entry of entries) if (!entry.space) this._attach(entry)
    for (const entry of entries) if (entry.space) this._attach(entry)
    this.guests.reconcile()
    this.shared.soon()
    this._expectSoon()
    this._seen()
    this._sayHome()
    this._meetHomes()
    this._checkUnlinked()
    this._seenTimer = setInterval(() => { this._seen(); this._emptyOldTrash() }, 3600e3)
    this._emptyOldTrash()
    for (const e of this._orgEntries()) this._tendSoon(e.docId)
    this._seenTimer.unref?.()
    this.openFolders.start().catch((err) => this.emit('error', err))
    this._changed()
  }

  // ---- Open folders (see open-folders.js) ----------------------------------------

  // Keeps a space (a shared folder, or My Drive: null) as real files in a
  // folder on this computer.
  diskPath (docId) { return this.openFolders.pathOf(docId) }
  openFolder (spaceId, root, options) { return this.openFolders.open(spaceId || this.indexId, root, options) }
  closeOpenFolder (spaceId) { this.openFolders.close(spaceId || this.indexId, { byChoice: true }) }
  listOpenFolders () { return this.openFolders.list().map((f) => ({ ...f, spaceId: f.spaceId === this.indexId ? null : f.spaceId })) }
  // Whether a shared folder may be kept as real files on people's computers
  // (a manager's choice; the default is Sealed only).
  setFolderOpen (spaceId, allowed) {
    const doc = this.engine.getDoc(spaceId)
    if (!doc?.members.mayManage(this.identity.userId)) throw new Error($t('Only people who can share this folder can change this.'))
    doc.members.setOpen(this.identity, allowed ? 'allowed' : 'sealed')
    this.engine._membersChanged(doc)
  }

  async stop () {
    this.words.stop()
    this.stopped = true
    this._stopOrgs()
    this._stopOrgCare()
    this._stopMessages()
    this._stopAlwaysOn()
    this.openFolders.stop()
    this.far.stop()
    this._stopWatchingComputers()
    clearInterval(this._seenTimer)
    clearInterval(this._guestTimer)
    this.guests.destroy()
    this.uploads.destroy()
    this.shared.destroy()
    this.activity.destroy()
    if (!this.signedOut) this._seen()
    for (const docId of [...this._checkpoints.keys()]) this.checkpoint(docId)
    for (const [docId, t] of this._persistTimers) {
      clearTimeout(t)
      const r = this._recent.get(docId)
      if (r) this._patch(docId, { lastChangedAt: r.at, lastChangedBy: r.by })
    }
    this._persistTimers.clear()
    this.engine.destroy()
    if (this.lan) await this.lan.destroy()
    if (this.transport) await this.transport.destroy()
  }

  get isEmpty () {
    return this.files.size === 0 && this.folders.size === 0
  }

  // ---- queries -------------------------------------------------------------

  me () {
    return this.identity.toPublic()
  }

  // Everything in my Drive, shared folders included (kind 'folder').
  // ---- commands ------------------------------------------------------------

  // build(ydoc), if given, fills the new file instead of the app's blank start
  // (templates and copies use it).
  // Made in a shared folder, a file is in its space from the start.
  // docId: the id it's to have, for one that must be the same wherever it's
  // made (a file in a space only: others' ids come from their keys).
  // parent: for a shared folder, the shared folder it's nested in.
  async create (type, title = $t('Untitled'), { folderId = null, build = null, parent = null, docId: known = null } = {}) {
    const app = this.appsByType.get(type)
    if (!app) throw new Error(`no app installed for type "${type}"`)
    // A file starts in a shared folder's space, or in My Drive's. (Shared
    // folders and organizations are spaces themselves; a
    // queue's people are never those of a folder it's in.)
    const space = ['folder', 'org', 'requests'].includes(type) ? null : folderId && this.shared.isFolder(folderId) ? folderId : this.indexId
    if (space && !canEdit(this.engine.access(space)?.role)) throw new Error($t('You can only view this folder, so you can’t add to it.'))
    const secret = space ? null : newDocSecret()
    const docId = space ? known || randomBytes(16).toString('hex') : deriveDocKeys(secret).docId
    const doc = space ? this.engine.openSpaceFile(space, docId) : this.engine.openDoc(secret)
    initContainer(doc.ydoc, { type, title, owner: this.identity, schemaVersion: app.schemaVersion })
    if (build) doc.ydoc.transact(() => build(doc.ydoc), 'local')
    else app.initContent?.(doc.ydoc)
    // (In a shared folder, it's kept as the folder is.)
    if (!this.shared.isFolder(space || parent) && type !== 'org') this._keepNew(doc.ydoc)
    if (parent) this.engine.ensureSpace(docId, { parent })
    else if (!space) this.engine.ensureMembership(docId)
    this.files.set(docId, {
      docId,
      ...(space ? { space } : { secret: secret.toString('base64') }),
      type,
      title,
      owner: { userId: this.identity.userId, name: this.identity.name },
      schemaVersion: app.schemaVersion,
      folderId: this.folders.has(folderId) ? folderId : null,
      addedAt: Date.now()
    })
    this._attach(this.files.get(docId))
    if (space && space !== this.indexId) {
      const fdoc = this.engine.getDoc(space)
      fdoc.ydoc.transact(() => fdoc.ydoc.getMap(ITEMS).set(docId, { type, title, by: this.identity.userId, byName: this.identity.name, at: Date.now() }), 'local')
    }
    if (type !== 'task') this.countEdit(docId)
    this._changed()
    return docId
  }

  // A new file holding some text, for apps that take text (commonCode).
  async createFromText (type, title, text, { folderId = null } = {}) {
    const app = this.appsByType.get(type)
    if (!app?.fromText) throw new Error($t('"{type}" files can’t be made from text', { type }))
    return this.create(type, title, { folderId, build: (ydoc) => app.fromText(ydoc, text) })
  }

  // A new space of mine: a file's own small one ('share'), or a conversation
  // (which may have to have a certain secret; more: for its entry here).
  _newSpace (type, title, { secret = newDocSecret(), more = {} } = {}) {
    const { docId } = deriveDocKeys(secret)
    const doc = this.engine.openDoc(secret)
    const app = this.appsByType.get(type)
    initContainer(doc.ydoc, { type, title, owner: this.identity, schemaVersion: app.schemaVersion })
    app.initContent(doc.ydoc)
    if (type === 'talk') this._keepNew(doc.ydoc)
    this.engine.ensureMembership(docId)
    this.files.set(docId, { docId, secret: secret.toString('base64'), type, title, owner: { userId: this.identity.userId, name: this.identity.name }, folderId: null, addedAt: Date.now(), ...more })
    this._attach(this.files.get(docId))
    return docId
  }

  // Text with any number of invites in it (someone given back all they had
  // gets several at once). Returns the last file joined.
  async joinAll (text, options = {}) {
    const codes = String(text || '').match(/cp[23]\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g) || [text]
    let last = null
    for (const code of [...new Set(codes)]) last = await this.join(code, options)
    return last
  }

  async join (inviteText, { folderId = null, password = '' } = {}) {
    const parsed = parseInvite(inviteText, password)
    if (!parsed) throw new Error($t('This invite code isn’t valid.'))
    if (parsed.locked) throw new Error(password ? $t('Incorrect link password.') : $t('This link requires a password. Ask the person who sent it.'))
    if (parsed.token.x != null && !(Date.now() < parsed.token.x)) throw new Error($t('This invite link has expired. Ask for a new one.'))
    const { docId } = deriveDocKeys(parsed.secret)
    this.dismissed.delete(docId) // asked for it again
    // A link to one file shared on its own: join its small space, and the
    // file in it (what the caller gets back).
    const fileId = isDocId(parsed.token.f) ? parsed.token.f : null
    if (fileId) {
      this.dismissed.delete(fileId)
      const have = this.files.get(fileId)
      if (!this.files.has(docId)) this.files.set(docId, { docId, secret: parsed.secret.toString('base64'), invite: parsed.token, heldBy: Array.isArray(parsed.token.h) ? parsed.token.h.filter((k) => isHex64(k)).slice(0, 4) : [], type: 'share', title: null, owner: { userId: parsed.token.by, name: typeof parsed.token.n === 'string' ? parsed.token.n.slice(0, 40) : null }, folderId: null, addedAt: Date.now() })
      else this._patch(docId, { invite: parsed.token, ended: null })
      if (!this._attached.has(docId)) this._attach(this.files.get(docId))
      else { const sdoc = this.engine.getDoc(docId); if (sdoc) { sdoc.invite = parsed.token; this.engine.setActive(docId, false); this._applyActive(docId) } }
      if (have) { this._patch(fileId, { ended: null }); if (!this._attached.has(fileId)) this._attach(this.files.get(fileId)) } else {
        this.files.set(fileId, { docId: fileId, space: docId, heldBy: this.files.get(docId).heldBy || [], type: null, title: $t('Waiting for a connection…'), owner: { userId: parsed.token.by, name: typeof parsed.token.n === 'string' ? parsed.token.n.slice(0, 40) : null }, folderId: this.folders.has(folderId) ? folderId : null, addedAt: Date.now() })
        this._attach(this.files.get(fileId))
      }
      this._changed()
      return fileId
    }
    const existing = this.files.get(docId)
    if (existing) {
      // A newer invite (say, with edit rights) replaces the one I had, and
      // gives back access that had ended.
      if (parsed.token) {
        this._patch(docId, { invite: parsed.token, ended: null, guest: guestOf(parsed.token) })
        if (!this._attached.has(docId)) this._attach(this.files.get(docId))
        const doc = this.engine.getDoc(docId)
        if (doc) { doc.invite = parsed.token; this.engine.setActive(docId, false); this._applyActive(docId) }
      }
      return docId
    }
    this.files.set(docId, {
      docId,
      secret: parsed.secret.toString('base64'),
      invite: parsed.token,
      heldBy: Array.isArray(parsed.token.h) ? parsed.token.h.filter((k) => isHex64(k)).slice(0, 4) : [],
      type: parsed.token.o ? 'org' : null,
      title: parsed.token.o ? $t('Organization') : $t('Waiting for a connection…'),
      owner: { userId: parsed.token.by, name: typeof parsed.token.n === 'string' ? parsed.token.n.slice(0, 40) : null },
      folderId: this.folders.has(folderId) ? folderId : null,
      guest: guestOf(parsed.token),
      addedAt: Date.now()
    })
    this._attach(this.files.get(docId))
    this._changed()
    return docId
  }

  // An invite link for a role, signed by the owner. options:
  //   expiresIn  milliseconds until the link stops working (null: never)
  //   once       the first person admitted uses it up
  //   ask        the owner approves each person who uses it
  // access: 'always' (default), 'until' (with `until`, ms) or 'online'
  // (a guest link: see guests.js). after: what the person's computer does
  // with its copy when their access ends: 'keep' (read-only) or 'hide'.
  // password: asked for before the link can be used. note: what I call it.
  invite (docId, role = 'editor', { expiresIn = null, once = false, ask = false, access = 'always', until = null, after = 'keep', password = '', note = '' } = {}) {
    const entry = this.files.get(docId)
    const doc = this.engine.getDoc(docId)
    // (My notes and a folder's chat aren't files to share on their own.)
    if (!entry || !doc || entry.type === 'notes' || entry.type === 'chat') return null
    if (this.shared.isFolder(entry.space)) throw new Error($t('Everyone in this file’s folder has access to it. To invite someone, invite them to the folder.'))
    if (!doc.members.mayManage(this.identity.userId)) throw new Error($t('Only the owner and people who can share can invite people to this file.'))
    if (access === 'online') return this.guests.createInvite(docId, role, { after, expiresIn, password })
    // An organization can limit links to its folders.
    const org = this.orgOf(docId)
    const rules = org && entry.type !== 'org' ? this.orgRules(org) : null
    if (rules?.linkDays) expiresIn = Math.min(expiresIn || Infinity, rules.linkDays * 864e5)
    if (rules?.outsideDays) { access = 'until'; until = Math.min(until || Infinity, Date.now() + rules.outsideDays * 864e5); after = 'hide' }
    // A file in My Drive is shared from a small space of its own.
    const spaceId = entry.space ? this.shared.shareAlone(docId) : docId
    const space = this.files.get(spaceId)
    if (access === 'until' && !(until > Date.now())) throw new Error($t('Choose an end time in the future.'))
    const expiresAt = expiresIn ? Date.now() + expiresIn : null
    const relays = this._relaysFor(docId)
    const ends = access === 'until' ? { until, after } : {}
    const token = this.engine.createInvite(spaceId, role, { expiresAt, once, ask, relays, ...ends, ...(spaceId !== docId ? { file: docId } : {}), org: entry.type === 'org' })
    const link = encodeInvite(Buffer.from(space.secret, 'base64'), token, { password })
    this._rememberLink(spaceId, token, { link, note, locked: Boolean(password) })
    return link
  }

  // 'always': sync whenever commonplace is running (default).
  // 'open': sync only while the file is open in a window.
  setSyncMode (docId, mode) {
    this._patch(docId, { syncMode: mode === 'open' ? 'open' : 'always' })
    this._applyActive(docId)
  }

  setOpen (docId, open) {
    // (Its contents were moved off this computer: they come back.)
    if (open && this.uploads.isAway(docId)) this.uploads.bring(docId)
    if (open) this._open.add(docId)
    else this._open.delete(docId)
    this._applyActive(docId)
    if (open) this.migrate(docId)
  }

  // Brings an older file up to this app's format, when someone who may edit
  // it opens it. Each app lists its steps (app.migrations: { [version]:
  // fn(ydoc) }); they run in order, in one change, and must be safe to run
  // on two computers at once (the CRDT merges both runs).
  migrate (docId) {
    const entry = this.files.get(docId)
    const doc = this.engine.getDoc(docId)
    const app = entry && this.appsByType.get(entry.type)
    if (!doc || !app || !canEdit(this.engine.access(docId)?.role)) return false
    const from = doc.meta.get('schemaVersion') || 1
    if (from >= app.schemaVersion) return false
    doc.ydoc.transact(() => {
      for (let v = from + 1; v <= app.schemaVersion; v++) app.migrations?.[v]?.(doc.ydoc)
      doc.meta.set('schemaVersion', app.schemaVersion)
    }, 'local')
    this._patch(docId, { schemaVersion: app.schemaVersion })
    return true
  }

  rename (docId, title) {
    const doc = this.engine.getDoc(docId)
    if (doc) doc.ydoc.transact(() => doc.meta.set('title', String(title).slice(0, 200)), 'local')
  }

  markOpened (docId) {
    this._patch(docId, { lastOpenedAt: Date.now() })
    this._noteOpened(docId)
  }

  // A new file of mine with the same content (not the people, comments or
  // history), next to the original.
  async copy (docId) {
    const entry = this.files.get(docId)
    const doc = this.engine.getDoc(docId)
    const app = entry && this.appsByType.get(entry.type)
    if (!doc || !app?.history?.roots?.length || entry.type === 'folder' || entry.type === 'file') throw new Error($t('This file can’t be copied.'))
    if (!this.mayTake(docId)) throw new Error(NO_TAKING)
    const roots = app.history.roots.filter((r) => r.name !== 'responses')
    const where = this.shared.placeOf(docId)
    if (entry.type === 'project') {
      const beside = where && this._above(where)
      return this.createProject($t('Copy of {title}', { title: entry.title || $t('Untitled') }).slice(0, 200), beside, { fill: (ydoc) => copyWork(ydoc, this.workOf(docId)) })
    }
    const copyId = await this.create(entry.type, $t('Copy of {title}', { title: entry.title || $t('Untitled') }).slice(0, 200), {
      folderId: where && this.shared.isFolder(where) && canEdit(this.engine.access(where)?.role) ? where : this.folders.has(entry.folderId) ? entry.folderId : null,
      build: (ydoc) => { restoreContent(ydoc, doc.ydoc, roots); ydoc.getMap(META).set('title', $t('Copy of {title}', { title: entry.title || $t('Untitled') }).slice(0, 200)) }
    })
    return copyId
  }

  // Removes the file from my Drive, on each of my computers. Other
  // collaborators keep theirs.
  // Removing is always possible, whatever my access: it only deletes this
  // Drive's copy. A file a shared folder brought stays gone until I ask
  // for it back.
  // dismiss: false when the Drive itself takes a file out (it left the
  // folder that brought it), so it can come back if it's put back.
  async remove (docId, { dismiss = true } = {}) {
    // (An organization's, kept for a while: only out of sight.)
    const kept = this.files.get(docId)?.keptFor
    if (kept && this._heldUntil(this.files.get(docId)) > Date.now()) { this._patch(docId, { trashedAt: null, lastOpenedAt: null, contributed: false }); return }
    // (Mine alone: nobody else needs what's kept of it.)
    if (this.files.get(docId)?.space === this.indexId) for (const key of this.relays?.relaysOf(docId) || []) this.relays.forget(docId, key)
    if (this.shared.isFolder(docId)) this._leaveFolder(docId)
    this.guests.endAllFor(docId)
    const from = this._inMyFolders(docId)
    if (dismiss && from) this.dismissed.set(docId, { at: Date.now(), folderId: from })
    const space = this.files.get(docId)?.space
    this.files.delete(docId)
    await this._forget(docId)
    // Its own small space goes with it.
    if (this.shared.isShare(space) && ![...this.files.values()].some((e) => e.space === space)) await this.remove(space, { dismiss: false })
    this.shared.soon()
  }

  // ---- trash and stars --------------------------------------------------------
  // Both are part of each file's entry in the Drive index, so they follow
  // you to your other computers. A file in the trash keeps syncing (so it can
  // come back as it was) until it's deleted, by hand or after the number of
  // days in this computer's settings.

  trash (docId) { this._patch(docId, { trashedAt: Date.now() }) }
  untrash (docId) { this._patch(docId, { trashedAt: null }) }
  star (docId, on = true) { this._patch(docId, { starred: Boolean(on) }) }

  // How the Drive's sidebar is laid out (sections shown, what's pinned and in
  // what order, its width): kept in the index, so it follows me between my
  // computers. Plain JSON, kept small.
  layout () {
    const v = this.index.getMap('layout').get('sidebar')
    return v && typeof v === 'object' ? v : null
  }

  setLayout (value) {
    const json = JSON.stringify(value ?? null)
    if (json.length > 16384) throw new Error($t('This sidebar layout is too large to save.'))
    this.index.getMap('layout').set('sidebar', JSON.parse(json))
    this._changed()
  }

  async emptyTrash ({ olderThan = 0 } = {}) {
    const cutoff = Date.now() - olderThan
    for (const e of [...this.files.values()]) if (e.trashedAt && e.trashedAt <= cutoff) await this.remove(e.docId)
  }

  getDoc (docId) {
    return this.engine.getDoc(docId)
  }

  // Updates my name and color, and carries the change into every document I
  // own or have taken part in, so collaborators see the new name.
  setProfile (patch) {
    this.identity.update(patch)
    for (const entry of this.files.values()) {
      const doc = this.engine.getDoc(entry.docId)
      if (!doc || !entry.type) continue
      const known = doc.ydoc.getMap(PEOPLE).has(this.identity.userId)
      if (known || entry.contributed || doc.members.owner === this.identity.userId) this.touchPerson(entry.docId)
    }
    this._changed()
  }

  // Writes my current name into a document's people map if it's out of date.
  // Viewers can't write to documents, so their names travel in their HELLO.
  touchPerson (docId) {
    const doc = this.engine.getDoc(docId)
    if (!doc || !canEdit(this.engine.access(docId)?.role)) return
    const me = { userId: this.identity.userId, name: this.identity.name, color: this.identity.color }
    doc.ydoc.transact(() => updatePerson(doc.ydoc, me), 'local-meta')
  }

  // ---- my computers ----------------------------------------------------------

  // The computers this Drive is linked on, this one first.
  devices () {
    const online = new Set((this.engine.status(this.indexId)?.devices || []).map((d) => d.id))
    return [...this.devicesMap.entries()]
      .filter(([, d]) => d && !d.unlinked)
      .map(([id, d]) => ({ id, name: this._calledOf(d), platform: d.platform, lastSeenAt: d.lastSeenAt, thisComputer: id === this.device.id, online: id === this.device.id || online.has(id), home: Boolean(d.home), full: Boolean(d.home?.full), status: this._computerStatus(d) }))
      .sort((a, b) => (b.thisComputer - a.thisComputer) || (b.lastSeenAt || 0) - (a.lastSeenAt || 0))
  }

  // What I call it, or what it calls itself.
  _calledOf (d) { return d.called || d.name }

  // Names one of my computers; with nothing, it's called what it was.
  nameDevice (id, name) {
    const d = this.devicesMap.get(id)
    if (!d) return
    const called = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40)
    this.devicesMap.set(id, { ...d, called: called && called !== d.name ? called : null })
  }

  // Asks another of my computers to sign out and delete its copy the next
  // time it connects. It shares my identity, so this relies on it doing so.
  unlinkDevice (id) {
    if (id === this.device.id) throw new Error($t('To stop using this computer, unlink it from another one, or transfer your Drive.'))
    const d = this.devicesMap.get(id)
    if (d) this.devicesMap.set(id, { ...d, unlinked: true, unlinkedAt: Date.now() })
  }

  // Everything needed to recreate this Drive on another computer. `leaving`:
  // this computer is moving away, so the copy doesn't list it any more.
  exportForMove ({ leaving = false, files = true } = {}) {
    let index = this.index
    if (leaving) {
      index = new Y.Doc()
      Y.applyUpdate(index, Y.encodeStateAsUpdate(this.index))
      index.getMap('devices').delete(this.device.id)
    }
    return {
      identity: this.identity.exportBundle(),
      index: Buffer.from(Y.encodeStateAsUpdate(index)).toString('base64'),
      docs: !files ? [] : [...this.files.keys()].map((docId) => ({ docId, files: this.store.exportDoc(docId) }))
    }
  }

  // ---- internals -----------------------------------------------------------

  _takeHandedOverIndex () {
    if (!this.store.has(HANDOVER_ID)) return
    const handed = new Y.Doc()
    this.store.load(HANDOVER_ID, handed)
    Y.applyUpdate(this.index, Y.encodeStateAsUpdate(handed), 'handover')
    this.store.remove(HANDOVER_ID)
  }

  _emptyOldTrash () {
    this.emptyTrash({ olderThan: this.policy.get('trashDays') * 86400e3 }).catch(() => {})
  }

  _seen () {
    const cur = this.devicesMap.get(this.device.id)
    if (cur?.unlinked) return
    // (key: this computer's own key, so my other computers can vouch for it.)
    this.devicesMap.set(this.device.id, { ...cur, name: this.device.name, platform: process.platform, linkedAt: cur?.linkedAt || Date.now(), lastSeenAt: Date.now(), key: this.identity.myDevice })
  }

  _checkUnlinked () {
    // Once protection is on, being unlinked is only a request (see
    // parts/computers.js): a thief mustn't be able to wipe my computers.
    if (this.identity.isProtected) return
    if (this.devicesMap.get(this.device.id)?.unlinked && !this.signedOut) {
      this.signedOut = true
      this.emit('unlinked')
    }
  }

  // A file was removed on another of my computers: remove it here too.
  async _forget (docId) {
    this.relays?.setRelays(docId, [])
    if (this.relays) this._meet(docId, [])
    clearTimeout(this._checkpoints.get(docId)?.timer)
    this._checkpoints.delete(docId)
    this._attached.delete(docId)
    this._glances.delete(docId)
    this._wired.delete(docId)
    this._open.delete(docId)
    this._countOthers(docId, 0)
    this.uploads.unwatch(docId)
    this.activity.unwatch(docId)
    this.engine.closeDoc(docId, { deleteLocalData: true })
    this._changed()
    await this._leaveTopics(docId)
  }

  _rememberNames (status) {
    const entry = status && this.files.get(status.docId)
    if (!entry) return
    const names = { ...(entry.names || {}) }
    let changed = false
    for (const p of status.peers) if (p.name && names[p.userId] !== p.name) { names[p.userId] = p.name; changed = true }
    if (changed) this._patch(status.docId, { names })
  }

  // Edits Drive makes itself (restores, conflict decisions) are mine too.
  _signLocalEdits (doc) {
    const authors = doc.ydoc.getMap(AUTHORS)
    if (!authors.has(String(doc.ydoc.clientID))) authors.set(String(doc.ydoc.clientID), { userId: this.identity.userId })
  }

  _remoteChange (docId, update) {
    const doc = this.engine.getDoc(docId)
    let by = null
    try {
      const { structs } = Y.decodeUpdate(update)
      // (Someone opening it leaves their name in it, which changes nothing in it.)
      const names = [PEOPLE, AUTHORS].map((m) => doc.ydoc.getMap(m))
      if (structs.length && structs.every((s) => names.includes(Y.getItem(doc.ydoc.store, s.id)?.parent))) { this._changed(docId); return }
      const client = structs[0]?.id.client
      const userId = doc?.ydoc.getMap(AUTHORS).get(String(client))?.userId
      if (userId && userId !== this.identity.userId) by = doc.ydoc.getMap(PEOPLE).get(userId)?.name || null
    } catch {}
    const prev = this._recent.get(docId)
    this._recent.set(docId, { at: Date.now(), by: by || prev?.by || null })
    this._changed(docId)
    // Persist at most every 10 seconds per file, not on every keystroke.
    if (!this._persistTimers.has(docId)) {
      this._persistTimers.set(docId, setTimeout(() => {
        this._persistTimers.delete(docId)
        const r = this._recent.get(docId)
        if (r) this._patch(docId, { lastChangedAt: r.at, lastChangedBy: r.by })
      }, 10000))
    }
  }

  _attach (entry) {
    if (this._attached.has(entry.docId)) return
    if (entry.ended?.after === 'hide') return // deleted when access ended
    // A guest copy that's deleted while the owner is away starts empty.
    if (entry.guest?.after === 'hide' && !this.engine.getDoc(entry.docId)) this.store.remove(entry.docId)
    if (entry.guest && !this._hostSeen.has(entry.docId)) this._hostSeen.set(entry.docId, Date.now()) // a moment to find the owner
    this._attached.add(entry.docId)
    const doc = entry.space
      ? this.engine.openSpaceFile(entry.space, entry.docId, { active: this._shouldSync(entry) })
      : this.engine.openDoc(Buffer.from(entry.secret, 'base64'), { invite: entry.invite || null, active: this._shouldSync(entry) })
    // (A file whose card is on disk needn't be read to be listed.)
    if (doc._ydoc || !this.engine.card(doc)?.glance?.typed || HOT.has(entry.type)) this._wire(entry.docId)
    this._syncTopics(entry.docId)
    this._applyRelays(entry.docId)
    if (entry.type === 'talk') this._talkOpened(entry.docId)
    if (entry.type === 'org') queueMicrotask(() => this._orgKept(entry.docId)) // (its folders may have been opened before it)
  }

  // A file's contents are in memory: follow what matters in them.
  _wire (docId) {
    const { ydoc } = this.engine.getDoc(docId)
    if (this._wired.get(docId) === ydoc) return
    this._wired.set(docId, ydoc)
    const refresh = () => {
      const meta = readMeta(ydoc)
      if (!meta) return
      this._patch(docId, {
        type: meta.type,
        title: meta.title,
        owner: meta.owner,
        schemaVersion: meta.schemaVersion,
        contributors: meta.contributors
      })
    }
    ydoc.getMap(META).observe(refresh)
    ydoc.getMap(AUTHORS).observe(refresh)
    ydoc.getMap(PEOPLE).observe(refresh)
    ydoc.getMap(KEPT).observe(() => { this._glances.delete(docId); this._keptChanged(docId) })
    // A shared folder's contents decide who gets what.
    let watching = false
    const watchItems = () => {
      if (watching || readMeta(ydoc)?.type !== 'folder') return
      watching = true
      ydoc.getMap(ITEMS).observe(() => { this._forgetProjects(); this.shared.soon(); this._changed() })
      this.shared.soon()
    }
    ydoc.getMap(META).observe(watchItems)
    watchItems()
    this.uploads.watch(docId)
    this.activity.watch(docId)
    refresh()
  }

  // ---- uploads ---------------------------------------------------------------------

  upload (filePath, options) { return this.uploads.upload(filePath, options) }
  uploadVersion (docId, filePath) { return this.uploads.uploadVersion(docId, filePath) }
  approveDownload (docId) { this.uploads.approve(docId) }
  removeDownloadedCopy (docId) { this.uploads.removeCopy(docId) }
  storageUsage () { return this.uploads.usage() }

  setStorageSettings (patch) { this.uploads.setSettings(patch); this._changed() }

  // Nothing about it shows with other files (as a folder's name does, or how
  // a task stands does on its project).
  _alone (docId) {
    const type = this.files.get(docId)?.type
    return Boolean(type) && !SHOWN_ELSEWHERE.has(type)
  }

  // My Drive's index changed. When it's only that files were opened or
  // edited, no other file is any different.
  _indexChanged () {
    const only = this._onlySmall
    this._onlySmall = null
    if (only) for (const id of only) this._changed(id)
    else this._changed()
  }

  _patch (docId, patch) {
    const cur = this.files.get(docId)
    if (!cur) return
    const next = { ...cur, ...patch }
    // (Whoever listens hears of it from the index: _indexChanged.)
    if (JSON.stringify(next) !== JSON.stringify(cur)) this.files.set(docId, next)
  }

  // docId: a change that shows in this file's description and no other's.
  // Without: anything may have.
  _changed (docId = null) {
    if (docId && this._alone(docId)) this._mayDiffer.add(docId)
    else this._mayAll = true
    if (this._changeTimer) return
    this._changeTimer = setTimeout(() => {
      this._changeTimer = null
      this.emit('changed')
    }, 100)
  }
}

// Said when someone who may only look tries to keep the contents.
export const NO_TAKING = $t('The owner has turned off copying, printing and exporting for people who can only view or comment.')

// Kept in memory: they decide who has what, or are read all the time.
const HOT = new Set(['folder', 'share', 'org', 'requests', 'chat', 'talk', 'notes', 'mail', 'file', undefined, null])

// The Drive's methods are grouped by subject in ./parts. Each part is a class
// whose methods become the Drive's own, so callers see one object.
mixParts(Drive, [Access, AlwaysOnComputers, Chat, Computers, Conflicts, Dates, Describing, HomeServer, Messages, Notes, Folders, Limits, Orgs, OrgCare, Projects, Meeting, Requests, Summary, Tags, TaskLinks, SinceLast, Signoffs, Tasks, VersionHistory, WebLinks, Whether])

// A stable id for this computer, kept outside the identity so linking or
// moving a Drive never copies it.
function loadDeviceId (dataDir) {
  const file = path.join(dataDir, 'device.json')
  const saved = readSaved(file)
  if (saved?.id) return saved.id
  const id = randomBytes(8).toString('hex')
  writeSaved(file, { id })
  return id
}

function defaultDeviceName () {
  const host = os.hostname().replace(/\.(local|lan|home)$/i, '').replace(/[-_]+/g, ' ').trim()
  return host || { darwin: $t('Mac'), win32: $t('Windows PC') }[process.platform] || $t('Computer')
}

// The storage key kept in a file (when the system keychain isn't used):
// made once, readable only by this user.
export function storageKeyFile (dataDir) {
  const file = path.join(dataDir, 'storage.key')
  if (fs.existsSync(file)) {
    const key = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'base64')
    // (Never a new one over it: nothing on this computer could be opened again.)
    if (key.length !== 32) throw new Error($t('This computer’s storage key ({file}) is damaged. Restore it from a backup of this folder, or restore your Drive from a commonplace backup.', { file }))
    return key
  }
  const key = randomBytes(32)
  fs.mkdirSync(dataDir, { recursive: true })
  writeWhole(file, key.toString('base64'), { mode: 0o600 })
  return key
}
