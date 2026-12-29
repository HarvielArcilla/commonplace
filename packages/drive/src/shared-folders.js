// Shared folders are spaces (docs/MODEL.md). A shared folder is a document
// (type 'folder') whose membership log says who's in it, and whose `items`
// map is its catalog: what's in it.
//
//   - A file in a shared folder belongs to the folder's space: it has no log
//     of its own, and its keys come from the folder's. Everyone in the
//     folder has it, with their role in the folder; leaving the folder moves
//     it to a new key, so they stop getting it. Nobody has to add anyone to
//     each file.
//   - Putting a file in moves it into the space: it keeps its id and
//     content, and its full state goes out under the folder's key. Taking
//     it out moves it into the My Drive of whoever took it out.
//   - Files belong to the folder, not to who added them: they stay when
//     that person leaves. The catalog says who added each one.
//   - A shared folder made inside another is nested in it: the outer
//     folder's people are in it too, unless it's limited.
//   - Sharing one file on its own puts it in a small space of its own (type
//     'share', never shown): the same machinery, with one file in it.
//
// For the person receiving, what arrives is bounded like everything else:
// at most MAX_ITEMS items per folder, the size guard on each document, and
// the download rules for uploaded files (drive/files.js). A file you never
// opened that leaves the folder leaves your Drive too.

import { $t } from '@commonplace/words'
import { deriveDocKeys, canEdit, isOwnerRole, isHex64, isDocId } from '@commonplace/core'

export const ITEMS = 'items'
export const MAX_ITEMS = 20000

export const folderApp = {
  type: 'folder',
  kind: 'folder',
  name: $t('Shared folder'),
  description: $t('A folder that all of its members can see.'),
  hidden: true, // made from the Drive, not opened like a file
  schemaVersion: 2,
  initContent () {},
  preview (ydoc) {
    const n = folderItems(ydoc).size
    return n === 1 ? '1 item' : `${n} items`
  },
  thumbnail () { return null },
  history: { roots: [{ name: ITEMS, type: 'map' }] }
}

// The small space around a file shared on its own.
export const shareApp = {
  type: 'share',
  kind: 'share',
  name: $t('Shared file'),
  description: $t('A single shared file.'),
  hidden: true,
  schemaVersion: 1,
  initContent () {},
  preview () { return '' },
  thumbnail () { return null },
  history: { roots: [{ name: ITEMS, type: 'map' }] }
}

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : null)

// What a folder holds, checked. Files are listed by id; a shared folder
// nested in it also carries its root secret, which must really be its own.
export function folderItems (ydoc) {
  const out = new Map()
  for (const [id, it] of ydoc.getMap(ITEMS).entries()) {
    if (out.size >= MAX_ITEMS) break
    if (!isDocId(id) || !it || typeof it !== 'object') continue
    let secret = null
    if (it.type === 'folder') {
      try { secret = Buffer.from(String(it.secret), 'base64') } catch { continue }
      if (secret.length !== 32 || deriveDocKeys(secret).docId !== id) continue
    }
    out.set(id, {
      type: str(it.type, 40),
      title: str(it.title, 200),
      secret: secret ? it.secret : null,
      by: typeof it.by === 'string' && isHex64(it.by) ? it.by : null,
      byName: str(it.byName, 40),
      at: Number(it.at) || 0
    })
  }
  return out
}

export class SharedFolders {
  constructor (drive) {
    this.drive = drive
    this.timer = null
    this._items = new WeakMap() // a folder’s list -> it read (items)
  }

  get engine () { return this.drive.engine }
  get me () { return this.drive.identity.userId }

  isFolder (docId) { return this.drive.files.get(docId)?.type === 'folder' }
  isShare (docId) { return this.drive.files.get(docId)?.type === 'share' }

  folders () { return this.drive.ofType('folder') }

  // Every space with a catalog: shared folders, and files shared on their own.
  spaces () { return [...this.drive.ofType('folder'), ...this.drive.ofType('share')] }

  // Where a file's people are decided: its own small space if it's shared
  // on its own, else the file (a shared folder decides for itself).
  accessId (docId) {
    const space = this.drive.files.get(docId)?.space
    return space && this.isShare(space) ? space : docId
  }

  // (Read once for each change to it: it's asked for all the time.)
  items (folderId) {
    const doc = this.engine.getDoc(folderId)
    if (!doc) return new Map()
    const map = doc.ydoc.getMap(ITEMS)
    let had = this._items.get(map)
    if (!had) {
      had = { items: null }
      this._items.set(map, had)
      map.observe(() => { had.items = null })
    }
    return (had.items ||= folderItems(doc.ydoc))
  }

  roleIn (folderId) { return this.engine.access(folderId)?.role || null }

  // The space a file or shared folder is in: a file's space, or the folder
  // a shared folder is nested in. (null: a file with a log of its own, or a
  // folder at the top.)
  spaceOf (docId) {
    const entry = this.drive.files.get(docId)
    if (entry?.space) return entry.space
    return entry?.type === 'folder' ? this.engine.getDoc(docId)?.members.parent || null : null
  }

  // Where a file shows: the shared folder whose space it's in, else the
  // folder of mine I put it in.
  placeOf (docId) {
    const entry = this.drive.files.get(docId)
    const space = this.spaceOf(docId)
    if (space && this.isFolder(space)) return space
    const own = entry?.folderId
    return own && (this.drive.folders.has(own) || this.isFolder(own)) && own !== docId ? own : null
  }

  // In a shared folder for me only: someone else's file I put there.
  localOnly (docId) {
    const entry = this.drive.files.get(docId)
    return Boolean(entry && !entry.space && entry.type !== 'folder' && this.isFolder(entry.folderId))
  }

  // ---- changing what's in a folder ---------------------------------------------

  // Moves a file into a shared folder's space. Returns { localOnly, message }
  // when it can only be there for me (someone else's file).
  add (folderId, docId) {
    const fdoc = this.engine.getDoc(folderId)
    const entry = this.drive.files.get(docId)
    if (!fdoc || !entry) throw new Error($t('This file doesn’t exist.'))
    if (folderId === docId || this.within(docId, folderId)) throw new Error($t('A folder can’t be moved into itself.'))
    if (!canEdit(this.roleIn(folderId))) throw new Error($t('You can only view this folder, so you can’t add to it.'))
    if (entry.type === 'folder') return this._nest(folderId, docId)
    if (!fdoc.members.exists) throw new Error($t('This folder is still syncing. Try again in a moment.'))
    if (fdoc.ydoc.getMap(ITEMS).size >= MAX_ITEMS) throw new Error($t('A shared folder can contain up to {MAXITEMS} items.', { MAXITEMS: MAX_ITEMS }))
    const from = entry.space
    if (from && this.isFolder(from)) {
      if (!canEdit(this.engine.access(docId)?.role)) throw new Error($t('You can only view this file, so you can’t move it.'))
    } else if (from !== this.drive.indexId) {
      // Shared on its own: only someone who decides who has it moves it,
      // and nobody who has it loses it.
      const id = this.accessId(docId)
      if (!this.engine.access(id)?.manage) return { localOnly: true, message: $t('Only {name} can share this file, so it’s visible in this folder only to you.', { name: entry.owner?.name || $t('its owner') }) }
      const left = this.engine.membersDetailed(id).filter((m) => m.userId !== this.me && !this.engine.spaces.roleOf(folderId, m.userId))
      if (left.length) throw new Error($t('{leftCount, plural, one {Someone who has this file isn’t} other {{leftCount} people who have this file aren’t}} in this folder. Add them to the folder first, or stop sharing the file with them.', { leftCount: left.length }))
    }
    this.drive._keptAsFolder(docId)
    this.drive._moveToSpace(docId, folderId)
    fdoc.ydoc.transact(() => fdoc.ydoc.getMap(ITEMS).set(docId, { type: entry.type, title: entry.title, by: this.me, byName: this.drive.identity.name, at: Date.now() }), 'local')
    if (from && from !== folderId) this._unlist(from, docId)
    return {}
  }

  // Takes a file out of a shared folder, into my Drive.
  takeOut (docId) {
    const entry = this.drive.files.get(docId)
    const from = entry?.space
    if (!from || !this.isFolder(from)) return
    if (!canEdit(this.roleIn(from)) || !canEdit(this.engine.access(docId)?.role)) throw new Error($t('You can only view this folder, so you can’t remove items from it.'))
    this.drive._moveToSpace(docId, this.drive.indexId)
    this.drive._keepNew(this.engine.getDoc(docId).ydoc)
    this._unlist(from, docId)
  }

  // Lists a file again that I still have from it (org-care.js).
  listAgain (folderId, docId) {
    const entry = this.drive.files.get(docId)
    const fdoc = this.engine.getDoc(folderId)
    if (!fdoc || !canEdit(this.roleIn(folderId))) throw new Error($t('You can only view this folder, so you can’t add items to it.'))
    fdoc.ydoc.transact(() => fdoc.ydoc.getMap(ITEMS).set(docId, { type: entry.type, title: entry.title, by: this.me, byName: this.drive.identity.name, at: Date.now() }), 'local')
  }

  _unlist (folderId, docId) {
    const fdoc = this.engine.getDoc(folderId)
    if (fdoc?.ydoc.getMap(ITEMS).has(docId)) fdoc.ydoc.transact(() => fdoc.ydoc.getMap(ITEMS).delete(docId), 'local')
    // A file's own small space is done with once the file leaves it.
    if (this.isShare(folderId) && !this.items(folderId).size) this.drive.remove(folderId, { dismiss: false })
  }

  // Puts a file of mine that's in My Drive into a small space of its own,
  // so it can be shared on its own. Returns the space's id.
  shareAlone (docId) {
    const entry = this.drive.files.get(docId)
    if (!entry || entry.space !== this.drive.indexId) return this.accessId(docId)
    this.drive.uploads.room.mustBeHere([docId]) // (it's sent again under a new key)
    const id = this.drive._newSpace('share', entry.title)
    this.drive._forgetKeptHere(docId)
    this.drive._moveToSpace(docId, id)
    const sdoc = this.engine.getDoc(id)
    sdoc.ydoc.transact(() => sdoc.ydoc.getMap(ITEMS).set(docId, { type: entry.type, title: entry.title, by: this.me, byName: this.drive.identity.name, at: Date.now() }), 'local')
    return id
  }

  // Moves a shared folder into another: its people are the outer folder's
  // too from now on, and those of the folder it was in no longer.
  _nest (folderId, docId) {
    const from = this.spaceOf(docId)
    this.engine.moveSpace(docId, folderId)
    this.shareOwners(folderId, docId)
    this.listFolder(folderId, docId)
    if (from && from !== folderId) this._unlist(from, docId)
    this.drive._patch(docId, { folderId: null })
    this.drive._keptChanged(docId)
    return {}
  }

  // Takes a shared folder out of the one it's in, to the top of my Drive.
  unnest (docId) {
    const from = this.spaceOf(docId)
    if (!from) return
    this.engine.moveSpace(docId, null)
    this._unlist(from, docId)
    this.drive._keptChanged(docId)
  }

  // Whoever owns the outer folder co-owns one inside it, so it can always be
  // looked after, whoever made it.
  shareOwners (parentId, folderId) {
    const outer = this.engine.membership(parentId)
    const log = this.engine.membership(folderId)
    if (!outer || !log?.owns(this.me)) return
    const give = outer.detailed().filter((m) => isOwnerRole(m.role) && m.enc && !log.owns(m.userId)).map((m) => ({ userId: m.userId, role: 'coowner', enc: m.enc }))
    if (give.length) this.engine.changeMembers(folderId, { give })
  }

  // Lists a shared folder made inside another, so the outer folder's people
  // find it.
  listFolder (parentId, folderId) {
    const fdoc = this.engine.getDoc(parentId)
    const entry = this.drive.files.get(folderId)
    if (!fdoc || !entry) return
    fdoc.ydoc.transact(() => fdoc.ydoc.getMap(ITEMS).set(folderId, { type: 'folder', title: entry.title, secret: entry.secret, by: this.me, byName: this.drive.identity.name, at: Date.now() }), 'local')
  }

  // Is `target` this folder, or nested somewhere inside it?
  within (folderId, target) {
    const seen = new Set()
    for (let id = target; id && !seen.has(id); id = this.spaceOf(id)) {
      if (id === folderId) return true
      seen.add(id)
    }
    return false
  }

  // ---- keeping my Drive in step with the folders I'm in --------------------------

  soon () {
    if (this.timer) return
    this.timer = setTimeout(() => { this.timer = null; this.reconcile() }, 300)
    this.timer.unref?.()
  }

  destroy () { clearTimeout(this.timer) }

  reconcile () {
    this._joinNew()
    this._dropGone()
    this.drive._changed()
  }

  // What my folders list that I don't have yet.
  _joinNew () {
    for (const f of this.spaces()) {
      if (!this.roleIn(f.docId)) continue
      for (const [id, it] of this.items(f.docId)) {
        if (id === this.drive.indexId || this.drive.dismissed.has(id)) continue
        const have = this.drive.files.get(id)
        // Someone moved a file I have from another folder into this one.
        if (have) { if (have.space && have.space !== f.docId && it.type !== 'folder') this.drive._moveToSpace(id, f.docId); continue }
        this.drive._joinFromFolder(id, it, f.docId)
      }
    }
  }

  // Files whose folder no longer lists them, or that I'm no longer in, and
  // that I never opened or changed: they leave my Drive too.
  _dropGone () {
    for (const entry of [...this.drive.files.values()]) {
      const space = entry.space
      // A shared folder that came through one I'm in, moved elsewhere.
      if (entry.listedIn && !space) {
        if (!entry.ended && !this.roleIn(entry.docId) && !this.items(entry.listedIn).has(entry.docId)) this.drive.remove(entry.docId, { dismiss: false })
        continue
      }
      if (!space || space === this.drive.indexId || entry.ended) continue // (ended: as whoever ended it chose)
      const sdoc = this.engine.getDoc(space)
      // (A space whose content hasn't arrived yet can't say what's in it.)
      if (!sdoc?.meta.get('type') && this.drive.files.has(space)) continue
      const listed = (this.isFolder(space) || this.isShare(space)) && this.roleIn(space) && this.items(space).has(entry.docId)
      if (listed && entry.keptFor) this.drive._patch(entry.docId, { keptFor: null })
      if (!listed && this.isFolder(space) && this.roleIn(space) && this.drive._holdForOrg(entry)) continue
      if (listed || entry.lastOpenedAt || entry.contributed) continue
      this.drive.remove(entry.docId, { dismiss: false })
    }
  }
}
