// Tags on files, of two kinds:
//
//   mine    only I see it: kept in my Drive's index with the file
//           (entry.tags), so it's on each of my computers. Anything can have
//           one, files I can only view too.
//   shared  everyone who has the file sees it: kept in the file itself,
//           ydoc.getMap('tags'): <name in lowercase> -> { name, by, at }.
//           Whoever can edit the file can put it on or take it off.
//
// A tag is its name. "Draft" and "draft" are the same one.

import { $t } from '@commonplace/words'
import { canEdit } from '@commonplace/core'

const TAGS = 'tags'
const MOST = 20
export const cleanTag = (v) => String(v ?? '').replace(/[\s,]+/g, ' ').trim().replace(/^#+\s*/, '').slice(0, 32).trim()
const keyOf = (name) => name.toLowerCase()

export const sharedTags = (ydoc) => [...ydoc.getMap(TAGS)].map(([, t]) => cleanTag(t?.name)).filter(Boolean).slice(0, MOST)

export class Tags {
  // [{ name, mine }], by name. One that's both shows once, as shared.
  tagsOf (docId) {
    const own = this.files.get(docId)?.tags
    const shared = this.glance(docId).tags
    if (!own?.length && !shared?.length) return []
    const out = new Map((own || []).map((name) => [keyOf(name), { name, mine: true }]))
    for (const name of shared || []) out.set(keyOf(name), { name, mine: false })
    return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))
  }

  // Puts a tag on a file, shared or just mine (a tag it has the other way
  // becomes this way), or takes it off both ways.
  setTag (docId, name, on, { mine = true } = {}) {
    const entry = this.files.get(docId)
    const tag = cleanTag(name)
    if (!entry) throw new Error($t('This file is no longer in your Drive.'))
    if (!tag) throw new Error($t('Enter a tag name.'))
    const key = keyOf(tag)
    const { ydoc } = this.getDoc(docId)
    const shared = ydoc.getMap(TAGS)
    const own = (entry.tags || []).filter((t) => keyOf(t) !== key)
    if (on && this.tagsOf(docId).length >= MOST && !this.tagsOf(docId).some((t) => keyOf(t.name) === key)) throw new Error($t('A file can have up to {MOST} tags.', { MOST }))
    if ((on && !mine) || shared.has(key)) {
      if (!canEdit(this.engine.access(docId)?.role)) {
        throw new Error(on ? $t('You can only view this file, so you can’t change its shared tags. You can add private tags.') : $t('This tag is visible to everyone, and only people who can edit the file can remove it.'))
      }
      // ('local-meta': about the file, not a change to what's in it.)
      ydoc.transact(() => { on && !mine ? shared.set(key, { name: tag, by: this.identity.userId, at: Date.now() }) : shared.delete(key) }, 'local-meta')
    }
    this._patch(docId, { tags: on && mine ? [...own, tag] : own })
    this._changed()
  }

  // Calls a tag something else on every file I can change it on. Returns
  // how many it couldn't (shared tags on files I can only view).
  renameTag (from, to) {
    let left = 0
    for (const { docId } of [...this.files.values()]) {
      const had = this.tagsOf(docId).find((t) => keyOf(t.name) === keyOf(cleanTag(from)))
      if (!had) continue
      try {
        this.setTag(docId, had.name, false)
        if (cleanTag(to)) this.setTag(docId, to, true, { mine: had.mine })
      } catch { left++ }
    }
    return left
  }
}
