// Shared window state and the sync-status vocabulary used everywhere.

import { $t, listed, locale, bytes as formatBytes } from '@commonplace/words'
import { el, ago, listNames } from './ui.js'
import { cp, shareState } from './shell.js'

export { cp }

// Opens a file in the Drive from anywhere (a chip, a task on a calendar).
// how: 'front', 'beside' or 'behind', when it isn't for the click to say.
export const openFile = (docId, initialContent = null, how = null) => window.dispatchEvent(new CustomEvent('commonplace:open', { detail: { docId, initialContent, how } }))

const PREFS_KEY = 'commonplace.drive.prefs'
const DEFAULT_PREFS = { mode: 'list', filter: 'all', type: 'all', sort: 'recent' }

function loadPrefs () {
  try { return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') } } catch { return { ...DEFAULT_PREFS } }
}

export function savePrefs () {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(state.prefs)) } catch {}
}

// ---- roles ------------------------------------------------------------------
// What someone may do with a file. Every view asks here, so a new role, or a
// new reason a file is read-only (access ended, a newer format...), is
// decided in one place. (The background process enforces the same rules for
// itself; see core/gate.js.)

export const ROLE_LABEL = { owner: $t('Owner'), coowner: $t('Co-owner'), manager: $t('Can edit and share'), editor: $t('Can edit'), commenter: $t('Can comment'), viewer: $t('Can view'), respondent: $t('Can answer') }
const ROLE_VERB = { owner: 'edit', coowner: $t('edit and share'), manager: $t('edit and share'), editor: 'edit', commenter: $t('comment on'), viewer: 'view', respondent: 'answer' }
export const roleVerb = (role) => ROLE_VERB[role] || 'view'
export const editorRole = (role) => ['owner', 'coowner', 'manager', 'editor'].includes(role)
// May invite and remove people (the owner, or someone who can share).
export const manages = (file) => file?.role === 'owner' || Boolean(file?.access?.manage)

// can(file, 'edit' | 'comment'): whether I can do that to this file now.
export function can (file, what) {
  if (!file || file.access?.removed || file.ended || file.guest?.away || file.newerFormat) return false
  if (what === 'edit') return editorRole(file.role)
  if (what === 'comment') return editorRole(file.role) || file.role === 'commenter'
  return false
}

export const state = shareState({
  me: null,
  files: [],
  folders: [],
  apps: [],
  orgs: [],
  folderId: null,
  local: null, // On this computer: { rootId, rel, file } (local-view.js)
  query: '',
  prefs: loadPrefs(),
  trashDays: null,
  open: null // the file in front: { docId, local }; in its own tab, all of it (doc-view.js)
})

// Status notes shown in the margin, for the list and for an open document.
// "Here" means someone has the file open; "syncing" means our computers are
// exchanging changes in the background.
export { formatBytes }

// A moment in words: "today at 5:00 PM", "Oct 20 at 9:30 AM".
export function when (ms) {
  const d = new Date(ms)
  const time = d.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
  if (d.toDateString() === new Date().toDateString()) return $t('today at {time}', { time })
  return $t('{day} at {time}', { day: d.toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }), time })
}

// Why a file stopped syncing to protect this computer (see Drive._guard).
const HELD = {
  size: (h) => $t('Paused at {formatBytes} to protect your disk space.', { formatBytes: formatBytes(h.bytes) }),
  own: (h) => $t('Paused: edits by other people made it {formatBytes}, which is over the limit for your own files.', { formatBytes: formatBytes(h.bytes) }),
  total: () => $t('Paused: files from other people have reached your storage limit for them.'),
  space: () => $t('Paused: this disk has reached your minimum free space.'),
  many: () => $t('Paused: a shared folder has reached your daily download limit.'),
  blocked: () => $t('Paused: this file is from someone you’ve blocked.')
}

export function statusNotes (file, { detailed = false } = {}) {
  const notes = []
  const isMe = (p) => p.userId === state.me?.userId
  const here = (file.sync.here || []).filter((p) => !isMe(p))
  const syncing = file.sync.peers.filter((p) => !isMe(p) && !here.some((h) => h.userId === p.userId))
  if (file.ended) {
    notes.push({ text: file.ended.after === 'hide' ? $t('Your access ended, and the owner asked for your copy to be deleted.') : $t('Your access ended {ago}. This is a read-only copy from that time.', { ago: ago(file.ended.at) }), cls: 'warn' })
    return notes
  }
  if (file.guest) {
    const owner = file.owner?.name || $t('the owner')
    notes.push(file.guest.away
      ? { text: $t('You can open this only while {owner} is online, and they’re offline{isHide, select, true {, so it’s empty for now} other {. This copy is read-only until they’re back online}}.', { owner, isHide: file.guest.after === 'hide' }), cls: 'warn' }
      : { text: $t('Guest access: you can open this while {owner} is online.', { owner }) })
  }
  if (file.accessUntil && !file.ended) notes.push({ text: $t('Your access ends {when}.', { when: when(file.accessUntil) }) })
  if (file.access?.removed) {
    notes.push({ text: $t('You no longer have access. This copy won’t change.'), cls: 'warn' })
    return notes
  }
  for (const a of file.signoff?.mine || []) notes.push({ text: $t('{byName} asks you to {isRead, select, true {read} other {approve}} this', { byName: a.byName, isRead: a.kind === 'read' }), ask: true, ...(detailed ? {} : { action: { label: $t('Open'), run: () => openFile(file.docId) } }) })
  if (file.requests?.length) {
    notes.push({ text: $t('{listNames} {requestsCount, plural, one {is} other {are}} asking to join', { listNames: listNames(file.requests), requestsCount: file.requests.length }), cls: 'warn', request: true })
  }
  if (file.access?.inviteProblem) {
    const why = { expired: $t('This invite link expired before you were approved.'), used: $t('This single-use link has already been used.'), revoked: $t('The owner turned off this invite link.') }[file.access.inviteProblem] || $t('This invite link isn’t valid.')
    notes.push({ text: $t('{why} Ask {name} for a new one.', { why, name: file.owner?.name || $t('the owner') }), cls: 'warn' })
    return notes
  }
  if (file.access?.waitingForApproval) {
    notes.push({ text: $t('You’ve asked {name} for access. They need to be online to approve it.', { name: file.owner?.name || $t('the owner') }), cls: 'warn' })
    return notes
  }
  if (file.waitingForPeer) {
    notes.push({ text: $t('Waiting until you’re both online'), cls: 'warn', action: { label: $t('Check connection'), run: async () => (await import('./connection-check.js')).connectionDialog(file.docId, file.title) } })
    return notes
  }
  if (file.access?.waitingForKey) {
    notes.push({ text: $t('Waiting for {name} to approve your access', { name: file.owner?.name || $t('the owner') }), cls: 'warn' })
    return notes
  }
  if (file.held) {
    const why = HELD[file.held.reason] || HELD.size
    notes.push({ text: why(file.held), cls: 'warn', action: file.held.reason === 'blocked' ? null : { label: $t('Keep syncing'), run: () => cp.keepSyncing(file.docId) } })
    if (file.held.reason === 'many' && file.held.folderId) notes.push({ text: $t('Everything added to this folder today'), action: { label: $t('Sync all'), run: () => cp.keepSyncingFolder(file.held.folderId) } })
    return notes
  }
  const up = file.upload
  if (up && !up.waiting && !up.ready) {
    if (up.hold === 'large') notes.push({ text: $t('Large file ({formatBytes}). Not downloaded yet.', { formatBytes: formatBytes(up.size) }), cls: 'warn', action: { label: $t('Download'), run: () => cp.approveDownload(file.docId) } })
    else if (up.hold === 'risky') notes.push({ text: $t('This file can run programs. Download it only if you trust the person who shared it.'), cls: 'warn' })
    else if (up.hold === 'moved') notes.push({ text: up.movedTo ? (up.movedOff ? $t('On {name}, which is offline', { name: up.movedTo }) : $t('Opens from {name}', { name: up.movedTo })) : $t('Opens from your always-on computer'), away: true })
    else if (up.hold === 'full') notes.push({ text: $t('Paused: your storage limit is reached'), cls: 'warn', action: { label: $t('Make room…'), run: async () => (await import('./room-view.js')).full() } })
    else if (up.hold === 'space') notes.push({ text: $t('Not enough free space to download'), cls: 'warn' })
    else if (up.hold === 'limit') notes.push({ text: $t('Over your file size limit ({formatBytes}).', { formatBytes: formatBytes(up.size) }), cls: 'warn', action: { label: $t('Download anyway'), run: () => cp.approveDownload(file.docId) } })
    else if (up.hold === 'budget') notes.push({ text: $t('Waiting: you’ve reached today’s download limit for this person.'), cls: 'warn', action: { label: $t('Download'), run: () => cp.approveDownload(file.docId) } })
    else if (up.hold === 'blocked') notes.push({ text: $t('From someone you’ve blocked'), cls: 'warn' })
    else if (up.hold === 'removed') notes.push({ text: $t('Not on this computer'), action: { label: $t('Download'), run: () => cp.approveDownload(file.docId) } })
    else if (up.downloading) notes.push({ text: $t('Downloading {percent}%', { percent: Math.round(up.progress * 100) }), cls: 'live' })
  }
  if (!file.supported) {
    notes.push({ text: $t('Created with a newer version of commonplace. Update to open it.'), cls: 'warn', action: { label: $t('Check for updates'), run: () => cp.openUpdatePage() } })
    return notes
  }
  if (file.newerFormat) notes.push({ text: $t('Changed by a newer version of commonplace, so it’s read-only here. Update to edit it.'), cls: 'warn', action: { label: $t('Check for updates'), run: () => cp.openUpdatePage() } })
  for (const p of file.sync?.outdated || []) {
    notes.push({ text: p.side === 'older' ? $t('{name} has an older version of commonplace{hasApp, select, true { ({app})} other {}}. You’ll sync once they update.', { name: p.name, app: p.app ? p.app : '', hasApp: Boolean(p.app) }) : $t('{name} has a newer version of commonplace{hasApp, select, true { ({app})} other {}}. Update to sync with them.', { name: p.name, app: p.app ? p.app : '', hasApp: Boolean(p.app) }), cls: 'warn' })
  }
  const conflicts = file.conflicts?.length || 0
  if (conflicts) {
    const what = conflicts === 1 ? '1 conflict' : `${conflicts} conflicts`
    notes.push(file.role === 'owner'
      ? { text: $t('{what} from offline edits. Your decision is needed.', { what }), cls: 'warn', conflict: true }
      : { text: $t('{what} from offline edits, waiting for {name} to decide', { what, name: file.owner?.name || $t('the owner') }), cls: 'warn', conflict: true })
  }
  const review = [
    file.review?.comments ? $t('{n, plural, one {# open comment} other {# open comments}}', { n: file.review.comments }) : null,
    file.review?.suggestions ? $t('{n, plural, one {# suggestion} other {# suggestions}}', { n: file.review.suggestions }) : null
  ].filter(Boolean)
  if (review.length && !detailed) notes.push({ text: review.join(', ') })
  // (An always-on computer that keeps it, one that's on if any is.)
  const keeper = (file.kept || []).find((k) => k.online) || file.kept?.[0] || null
  if (here.length) notes.push({ text: $t('{listNames} {hereCount, plural, one {is} other {are}} here', { listNames: listNames(here), hereCount: here.length }), cls: 'live', dot: true })
  const devices = file.sync.devices || []
  if (syncing.length) {
    notes.push({ text: $t('Syncing with {listNames}', { listNames: listNames(syncing) }), cls: here.length ? '' : 'live' })
  } else if (devices.length && !here.length) {
    notes.push({ text: $t('Syncing with your computer {name}', { name: listed(devices.map((d) => `“${d.name}”`)) }), cls: 'live' })
  } else if (!here.length && keeper?.online) {
    notes.push(keeper.sending
      ? { text: $t('{name} is still receiving this file. Keep this computer on until it’s done.', { name: keeper.name }), cls: 'warn' }
      : { text: $t('Kept up to date by {name}', { name: keeper.name }), cls: 'live' })
  } else if (!here.length) {
    if (file.syncMode === 'open' && !file.sync.active) notes.push({ text: $t('Syncs only while open') })
    else if (file.sync.lastSyncedAt) {
      const at = ago(file.sync.lastSyncedAt)
      const { lastSyncedWith: who, lastSyncedDevice: device } = file.sync
      notes.push({ text: who ? $t('Synced with {who} {ago}', { who, ago: at }) : device ? $t('Synced with your computer “{device}” {ago}', { device, ago: at }) : $t('Synced {ago}', { ago: at }) })
    } else {
      notes.push({ text: file.role === 'owner' ? $t('Only on this computer') : $t('Not synced yet') })
    }
  }
  if (file.role === 'viewer') notes.push({ text: $t('You can view this file') })
  if (file.role === 'commenter') notes.push({ text: $t('You can view and comment on this file') })
  if (file.role === 'respondent') notes.push({ text: file.kind === 'requests' ? $t('You can send requests here') : $t('You can respond to this form') })
  // (With an always-on computer keeping it, whether the owner's on matters less.)
  if (keeper) {
    if (!keeper.online && !syncing.length) notes.push({ text: $t('{name}, which keeps this, is offline', { name: keeper.name }), cls: detailed ? 'warn' : '' })
  } else if (file.role !== 'owner' && !file.sync.ownerOnline && file.owner?.name) {
    notes.push({ text: $t('{name} (owner) is offline', { name: file.owner.name }) })
  }
  if (file.sync.pending > 0 && file.sync.lastSyncedAt) {
    notes.push({ text: $t('Some of your edits are only on this computer'), cls: 'warn', action: { label: $t('Why?'), run: async () => (await import('./story.js')).openStory('miss') } })
  }
  if (detailed && file.kind !== 'file' && !here.length && !syncing.length && editorRole(file.role)) {
    notes.push(keeper
      ? { text: $t('You can keep working. Edits are saved here and reach other people through {name}{hasOnline, select, true {, even when no one else is online} other {, when it’s back online}}.', { name: keeper.name, hasOnline: Boolean(keeper.online) }) }
      : { text: $t('You can keep working. Edits are saved here and reach other people when someone who has this is also online.'), action: { label: $t('Sync without waiting…'), run: () => window.dispatchEvent(new CustomEvent('commonplace:settings', { detail: { page: 'relays' } })) } })
    if (file.sync.lastSyncedAt) notes.push({ text: $t('There may be newer edits on a computer that is offline.') })
  }
  return notes
}

// A note can carry one action ({ label, run }), shown as a link after it.
export function renderNotes (notes) {
  return notes.map((n) => el('span', { class: `note ${n.cls || ''}` }, n.text, n.dot ? el('span', { class: 'dot', 'aria-hidden': 'true' }) : null,
    n.action ? el('button', { type: 'button', class: 'link-button note-action', onclick: (e) => { e.stopPropagation(); n.action.run() } }, n.action.label) : null))
}

export const folderById = (id) => state.folders.find((f) => f.id === id) || null
// The folders a folder is in, from the top, and itself.
export function folderPath (id) {
  const path = []
  for (let f = folderById(id); f && !path.includes(f); f = folderById(f.parentId)) path.unshift(f)
  return path
}
