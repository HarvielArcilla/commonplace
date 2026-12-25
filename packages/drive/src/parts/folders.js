// Folders: my own (in the Drive index) and shared folders (spaces, see
// shared-folders.js), and moving files between them.

import { $t } from '@commonplace/words'
import { randomBytes } from 'node:crypto'
import { canEdit } from '@commonplace/core'

const FRONT = 'front' // in a shared folder: { page }
const cleanName = (name) => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 120)

export class Folders {
  // The shared folder of mine that lists a file, if any.
  _inMyFolders (docId) {
    for (const f of this.shared.folders()) if (this.shared.items(f.docId).has(docId)) return f.docId
    return null
  }

  // Files I removed from a shared folder, and bringing them back.
  removedFrom (folderId) {
    return [...this.dismissed.entries()].filter(([, d]) => d?.folderId === folderId).map(([docId]) => docId)
  }

  restoreRemoved (folderId) {
    for (const docId of this.removedFrom(folderId)) this.dismissed.delete(docId)
    this.shared.soon()
  }

  // Before a shared folder leaves my Drive: what came through it goes too
  // (it stays in the folder for everyone else), and my folders of my own
  // in it move to where it was.
  _leaveFolder (folderId) {
    const where = this.files.get(folderId)?.folderId
    for (const e of [...this.files.values()]) {
      if (e.space === folderId || (e.type === 'folder' && this.shared.spaceOf(e.docId) === folderId)) this.remove(e.docId, { dismiss: false })
      else if (e.folderId === folderId) this._patch(e.docId, { folderId: this.folders.has(where) ? where : null })
    }
  }

  // Something listed in a shared folder of mine: a file in its space, or a
  // shared folder nested in it (joined with its secret).
  _joinFromFolder (docId, item, folderId) {
    // From people you've blocked, and more in a day than your limit: listed,
    // but nothing syncs until you say so.
    const mine = item.by === this.identity.userId
    const blocked = !mine && item.by && this.policy.isBlocked(item.by)
    // (A project's tasks come by the hundred, and are small.)
    const many = !mine && !blocked && item.type !== 'task' && !this.policy.allowJoin(folderId)
    const by = item.by ? { userId: item.by, name: item.byName } : null
    this.files.set(docId, {
      ...(blocked || many ? { held: true, heldReason: blocked ? 'blocked' : 'many', heldBytes: 0 } : {}),
      docId,
      ...(item.type === 'folder' ? { secret: item.secret, invite: null, listedIn: folderId } : { space: folderId }),
      type: item.type === 'folder' ? 'folder' : null,
      title: item.title || $t('Waiting for a connection…'),
      owner: by,
      folderId: null,
      addedAt: Date.now()
    })
    this._attach(this.files.get(docId))
    if (by && !mine && item.type !== 'task') this.activity.shared(docId, folderId, by)
  }

  // Moves a file of mine into a space, here (others' computers follow
  // their folders' catalogs): it keeps its id and content, and is reopened
  // with the space's keys.
  _moveToSpace (docId, spaceId) {
    const entry = this.files.get(docId)
    if (!entry) return
    const { secret, invite, heldBy, guest, ended, ...rest } = entry
    this.files.set(docId, { ...rest, space: spaceId, folderId: !this.shared.isFolder(spaceId) && this.folders.has(entry.folderId) ? entry.folderId : null })
    this._reopenIn(docId, spaceId, { arriving: false })
  }

  // Reopens a file here with its new space's keys (my other computers do
  // this when the move reaches them in the Drive index).
  _reopenIn (docId, spaceId, { arriving = true } = {}) {
    if (!this.engine.getDoc(docId)) { this._attach(this.files.get(docId)); return }
    this._leaveTopics(docId)
    this.engine.moveToSpace(docId, spaceId, { arriving })
    this._syncTopics(docId)
    this._keptChanged(docId)
    this._changed()
  }

  createFolder (name, parentId = null) {
    const id = randomBytes(8).toString('hex')
    this.folders.set(id, { id, name: cleanName(name) || $t('Untitled folder'), parentId: this.folders.has(parentId) ? parentId : null, createdAt: Date.now() })
    this._changed()
    return id
  }

  renameFolder (id, name) {
    const project = cleanName(name) && this.projectIn(id)
    if (project && project.title !== cleanName(name) && canEdit(this.engine.access(project.docId)?.role)) this.rename(project.docId, cleanName(name))
    if (this.shared.isFolder(id)) { if (cleanName(name)) this.rename(id, cleanName(name)); return }
    const f = this.folders.get(id)
    if (f && cleanName(name)) { this.folders.set(id, { ...f, name: cleanName(name) }); this._changed() }
  }

  // A folder's home page: the page that says what it's for, shown at its top.
  // A shared folder's is everyone's, so it's kept in the folder itself.
  homeOf (id) {
    const docId = this.shared.isFolder(id) ? this.engine.getDoc(id)?.ydoc.getMap(FRONT).get('page') : this.folders.get(id)?.home
    const f = docId && this.files.get(docId)
    return f && !f.trashedAt && this.shared.placeOf(docId) === id ? docId : null
  }

  setHome (id, docId) {
    if (docId && this.shared.placeOf(docId) !== id) throw new Error($t('A folder’s home page must be in the folder. Move the page there first.'))
    if (this.shared.isFolder(id)) {
      if (!canEdit(this.engine.access(id)?.role)) throw new Error($t('You can only view this folder.'))
      const { ydoc } = this.engine.getDoc(id)
      ydoc.transact(() => { if (docId) ydoc.getMap(FRONT).set('page', docId); else ydoc.getMap(FRONT).delete('page') }, 'local-meta')
    } else {
      const f = this.folders.get(id)
      if (f) this.folders.set(id, { ...f, home: docId || null })
    }
    this._changed()
  }

  // A home page to start from, with the folder's updates and decisions on it.
  async makeHome (id) {
    const name = this.shared.isFolder(id) ? this.files.get(id)?.title : this.folders.get(id)?.name
    const docId = await this.templates.create('markdown.home', { title: name || $t('Home'), folderId: id })
    this.setHome(id, docId)
    return docId
  }

  // Deleting a folder never deletes files: its contents move up one level.
  deleteFolder (id) {
    if (this.shared.isFolder(id)) return this.remove(id)
    const f = this.folders.get(id)
    if (!f) return
    const parent = this.folders.has(f.parentId) ? f.parentId : null
    this.index.transact(() => {
      for (const entry of this.files.values()) if (entry.folderId === id) this.files.set(entry.docId, { ...entry, folderId: parent })
      for (const sub of this.folders.values()) if (sub.parentId === id) this.folders.set(sub.id, { ...sub, parentId: parent })
      this.folders.delete(id)
    })
    this._changed()
  }

  // Moves a file into one of my folders, a shared folder, or the top. Into
  // a shared folder means into its space: everyone there has it. Out of one
  // means into my Drive: they don't any more. A shared folder moves between
  // my own folders only.
  // Returns { localOnly, message } when it's in a shared folder for me only.
  // A task moved into another project becomes one of its tasks (moveTask).
  moveFile (docId, folderId) {
    const target = folderId && (this.shared.isFolder(folderId) || this.folders.has(folderId)) ? folderId : null
    if (target && this.files.get(docId)?.type === 'task') {
      const project = this.projectIn(target) || this.projectAround(target)
      if (project && project.docId !== this.projectAround(docId)?.docId) { this.moveTask(docId, project.docId, { folderId: target }); return {} }
    }
    return this._place(docId, target)
  }

  _place (docId, target) {
    const entry = this.files.get(docId)
    if (!entry) return {}
    if (this.shared.placeOf(docId) === target && !this.shared.localOnly(docId)) return {}
    // (Into or out of a shared folder it gets new keys, and is kept anew.)
    if (this.shared.isFolder(target) || this.shared.isFolder(entry.space)) this.uploads.room.mustBeHere([docId])
    if (target && this.shared.isFolder(target)) {
      const res = this.shared.add(target, docId)
      if (res.localOnly) { this._patch(docId, { folderId: target }); return res }
    } else {
      if (entry.type === 'folder' && this.shared.spaceOf(docId)) this.shared.unnest(docId)
      if (entry.space && this.shared.isFolder(entry.space)) this.shared.takeOut(docId)
      this._patch(docId, { folderId: target })
    }
    this._changed()
    return {}
  }

  // A new shared folder, empty, with me as its owner. Made inside another
  // shared folder, it's nested in it: that folder's people are in it too.
  async createSharedFolder (name, parentId = null) {
    const nested = parentId && this.shared.isFolder(parentId)
    if (nested && !canEdit(this.engine.access(parentId)?.role)) throw new Error($t('You can only view this folder, so you can’t add to it.'))
    const docId = await this.create('folder', cleanName(name) || $t('Shared folder'), { folderId: nested ? null : parentId, parent: nested ? parentId : null })
    if (nested) { this.shared.shareOwners(parentId, docId); this.shared.listFolder(parentId, docId) }
    return docId
  }

  // Turns one of my folders into a shared folder, with its subfolders.
  // What I own goes in it for everyone; files others own stay in it for me.
  async shareFolder (id, parentId = null) {
    const f = this.folders.get(id)
    if (!f) throw new Error($t('This folder doesn’t exist.'))
    this.uploads.room.mustBeHere(this._under(id))
    const docId = await this.createSharedFolder(f.name, parentId || (this.folders.has(f.parentId) ? f.parentId : null))
    for (const sub of [...this.folders.values()].filter((x) => x.parentId === id)) await this.shareFolder(sub.id, docId)
    for (const entry of [...this.files.values()].filter((e) => e.folderId === id)) {
      try { this._place(entry.docId, docId) } catch (err) { this._patch(entry.docId, { folderId: docId }); this.emit('error', err) }
    }
    this.folders.delete(id)
    this._changed()
    return docId
  }

  // One of my folders and those in it.
  _under (id) { return [id, ...[...this.folders.values()].filter((f) => f.parentId === id).flatMap((f) => this._under(f.id))] }

  moveFolder (id, parentId) {
    if (this.shared.isFolder(id)) {
      for (let p = parentId; p; p = this.shared.isFolder(p) ? this.shared.placeOf(p) : this.folders.get(p)?.parentId) if (p === id) return false
      this.moveFile(id, parentId)
      return true
    }
    if (parentId && this.shared.isFolder(parentId)) throw new Error($t('Share this folder first. Only shared folders can be placed in a shared folder.'))
    const f = this.folders.get(id)
    if (!f) return false
    const target = this.folders.has(parentId) ? parentId : null
    // Refuse to move a folder into itself or one of its own subfolders.
    for (let p = target; p; p = this.folders.get(p)?.parentId) if (p === id) return false
    this.folders.set(id, { ...f, parentId: target })
    this._changed()
    return true
  }
}
