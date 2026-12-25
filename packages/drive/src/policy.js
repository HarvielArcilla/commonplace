// This computer's safety limits: how much the people you share with can
// make it download and store, and who it ignores. Everything here is a
// setting (Settings → What others can send), kept in policy.json, because
// each computer protects itself: no server decides for it.
//
// The daily budgets are counted in ledger.json and start again each day.

import { $t } from '@commonplace/words'
import path from 'node:path'
import { isHex64, readSaved, writeSaved } from '@commonplace/core'

const KB = 1024
const MB = 1024 * KB
const GB = 1024 * MB

// Never more than this, whatever the settings say (chunk lists, memory).
export const HARD_MAX_FILE_BYTES = 2 * GB

// kind: 'bytes' | 'count' | 'bool'. group orders the settings screen.
export const POLICY_FIELDS = {
  // Uploaded files from other people
  autoBytes: { group: 'files', kind: 'bytes', default: 10 * MB, min: 0, max: HARD_MAX_FILE_BYTES, label: $t('Automatically download files from others up to'), hint: $t('Set to 0 to always ask.') },
  maxFileBytes: { group: 'files', kind: 'bytes', default: 100 * MB, min: 1 * MB, max: HARD_MAX_FILE_BYTES, label: $t('Maximum size of files you accept or upload'), hint: $t('Larger files are paused, with the reason shown.') },
  askRisky: { group: 'files', kind: 'bool', default: true, label: $t('Always ask before downloading files that can run programs'), hint: $t('These files are only saved, and commonplace never opens them.') },
  personDailyBytes: { group: 'files', kind: 'bytes', default: 200 * MB, min: 0, max: 1024 * GB, label: $t('Automatic downloads per person, per day'), hint: $t('After that, their files need your approval until the next day.') },
  dailyBytes: { group: 'files', kind: 'bytes', default: 1 * GB, min: 0, max: 1024 * GB, label: $t('Automatic downloads in total, per day') },
  // Shared folders
  folderFilesPerDay: { group: 'folders', kind: 'count', default: 25, min: 0, max: 1000, label: $t('New files per shared folder, per day'), hint: $t('Additional files arrive paused, so a folder can’t fill your Drive.') },
  // Shared documents
  docGuardBytes: { group: 'docs', kind: 'bytes', default: 100 * MB, min: 100 * KB, max: 100 * GB, label: $t('Pause files from others when they exceed') },
  ownDocGuardBytes: { group: 'docs', kind: 'bytes', default: 500 * MB, min: 100 * KB, max: 100 * GB, label: $t('Pause your own files when edits by others make them exceed') },
  othersDocsBytes: { group: 'docs', kind: 'bytes', default: 5 * GB, min: 10 * MB, max: 10 * 1024 * GB, label: $t('Total storage for files from others') },
  keepFreeBytes: { group: 'docs', kind: 'bytes', default: 2 * GB, min: 100 * MB, max: 1024 * GB, label: $t('Minimum free disk space'), hint: $t('Files from others don’t download or grow below this level.') },
  // Forms
  answersPerPerson: { group: 'forms', kind: 'count', default: 20, min: 1, max: 100000, label: $t('Maximum responses per person, per form') },
  // Your Drive
  limitBytes: { group: null, kind: 'bytes', default: 0, min: 0, max: 100 * 1024 * GB, label: $t('Storage limit') }, // (0: none. room.js; set in Settings → Storage)
  trashDays: { group: 'drive', kind: 'count', default: 30, min: 1, max: 3650, label: $t('Delete files from the trash after (days)'), hint: $t('Until then they keep syncing, so they’re current if you restore them.') },
  // Updates
  updateCheck: { group: 'app', kind: 'bool', default: true, label: $t('Check GitHub for updates'), hint: $t('Only checks which versions are available. No information about you is sent.') },
  autoUpdate: { group: 'app', kind: 'bool', default: true, label: $t('Install updates automatically'), hint: $t('New versions signed by the project download in the background and install when you quit commonplace.') },
  followMain: { group: 'app', kind: 'bool', default: false, label: $t('Development builds: follow every change on main (source installs)'), hint: $t('For testing. Updates to each new commit instead of each signed release, without signature verification.') }
}

export const POLICY_GROUPS = { files: $t('Files shared by others'), folders: $t('Shared folders'), docs: $t('Shared documents'), forms: $t('Forms'), drive: $t('Your Drive'), app: $t('Updates') }

export const DEFAULT_POLICY = Object.fromEntries(Object.entries(POLICY_FIELDS).map(([k, f]) => [k, f.default]))

// Ready-made choices for how much others can make this computer take on.
// Each sets the same limits; every other setting is left alone.
export const POLICY_LEVELS = {
  relaxed: { name: $t('Relaxed'), says: $t('For people you work with every day. Their files download automatically, including large ones.'), values: { autoBytes: 500 * MB, maxFileBytes: 2 * GB, personDailyBytes: 10 * GB, dailyBytes: 20 * GB, folderFilesPerDay: 500, docGuardBytes: 500 * MB, othersDocsBytes: 50 * GB, answersPerPerson: 100 } },
  balanced: { name: $t('Balanced'), says: $t('Small files download automatically. Large files and high volumes need your approval.'), values: Object.fromEntries(['autoBytes', 'maxFileBytes', 'personDailyBytes', 'dailyBytes', 'folderFilesPerDay', 'docGuardBytes', 'othersDocsBytes', 'answersPerPerson'].map((k) => [k, POLICY_FIELDS[k].default])) },
  careful: { name: $t('Careful'), says: $t('For people you don’t know well. Uploaded files download only when you ask for them.'), values: { autoBytes: 0, maxFileBytes: 50 * MB, personDailyBytes: 50 * MB, dailyBytes: 200 * MB, folderFilesPerDay: 5, docGuardBytes: 25 * MB, othersDocsBytes: 1 * GB, answersPerPerson: 5 } }
}

// Which of them these values are, or null for a mix of your own.
export const levelOf = (values) => Object.keys(POLICY_LEVELS).find((id) => Object.entries(POLICY_LEVELS[id].values).every(([k, v]) => values[k] === v)) || null

// A policy with every value present and within its range.
export function normalizePolicy (p = {}) {
  const out = {}
  for (const [k, f] of Object.entries(POLICY_FIELDS)) {
    const v = p[k]
    if (f.kind === 'bool') out[k] = typeof v === 'boolean' ? v : f.default
    else {
      const n = Number(v)
      out[k] = Number.isFinite(n) ? Math.round(Math.max(f.min, Math.min(f.max, n))) : f.default
    }
  }
  return out
}

const today = () => new Date().toISOString().slice(0, 10)

export class Policy {
  // overrides: values that replace the defaults (tests, or a packaged build).
  constructor (dataDir, overrides = {}) {
    this.file = path.join(dataDir, 'policy.json')
    this.ledgerFile = path.join(dataDir, 'ledger.json')
    const saved = readJson(this.file)
    this.fresh = !saved.values // nothing saved yet on this computer
    this.defaults = normalizePolicy({ ...DEFAULT_POLICY, ...overrides })
    this.values = normalizePolicy({ ...this.defaults, ...(saved.values || {}) })
    this.blocked = Array.isArray(saved.blocked) ? saved.blocked.filter((b) => isHex64(b?.userId)) : []
    this.ledger = readJson(this.ledgerFile)
    this.listeners = new Set()
  }

  get (key) { return this.values[key] }
  all () { return { ...this.values } }

  set (patch) {
    this.values = normalizePolicy({ ...this.values, ...patch })
    this._save()
    return this.all()
  }

  reset () {
    this.values = { ...this.defaults }
    this._save()
    return this.all()
  }

  onChange (fn) { this.listeners.add(fn); return () => this.listeners.delete(fn) }

  // ---- people you've blocked ----------------------------------------------------

  isBlocked (userId) { return this.blocked.some((b) => b.userId === userId) }

  block ({ userId, name }) {
    if (!isHex64(userId) || this.isBlocked(userId)) return
    this.blocked.push({ userId, name: String(name || $t('Someone')).slice(0, 80), at: Date.now() })
    this._save()
  }

  unblock (userId) {
    this.blocked = this.blocked.filter((b) => b.userId !== userId)
    this._save()
  }

  // ---- daily budgets -------------------------------------------------------------

  _day () {
    if (this.ledger.day !== today()) this.ledger = { day: today(), bytes: {}, total: 0, joins: {}, counted: {} }
    return this.ledger
  }

  // Whether an automatic download of `bytes` from `userId` fits today's budgets.
  fitsDownload (userId, bytes) {
    const l = this._day()
    return (l.bytes[userId] || 0) + bytes <= this.values.personDailyBytes && l.total + bytes <= this.values.dailyBytes
  }

  // Counts a download once (key: the file and version).
  spendDownload (key, userId, bytes) {
    const l = this._day()
    if (l.counted[key]) return
    l.counted[key] = true
    l.bytes[userId] = (l.bytes[userId] || 0) + bytes
    l.total += bytes
    this._saveLedger()
  }

  // Bytes downloaded by themselves today.
  spentToday () { return this._day().total }

  alreadyCounted (key) { return Boolean(this._day().counted[key]) }

  // Files a shared folder has brought today; true while under the limit.
  allowJoin (folderId) {
    const l = this._day()
    const n = l.joins[folderId] || 0
    l.joins[folderId] = n + 1
    this._saveLedger()
    return n < this.values.folderFilesPerDay
  }

  _save () {
    writeJson(this.file, { values: this.values, blocked: this.blocked })
    for (const fn of this.listeners) { try { fn(this.all()) } catch {} }
  }

  // (Once, however many files were counted in one go.)
  _saveLedger () {
    if (this._saving) return
    this._saving = true
    queueMicrotask(() => { this._saving = false; writeJson(this.ledgerFile, this.ledger) })
  }
}

function readJson (file) {
  return readSaved(file, {})
}

function writeJson (file, value) {
  try { writeSaved(file, value, { sync: false }) } catch {}
}
