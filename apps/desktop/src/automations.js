// Automations: when something happens in your files, do something in others.
// "When a deal is Won, add a task." "Every Monday, make a team update."
//
// They run here, on this computer and in your name, while commonplace is
// open: there's no server to run them. So nobody else can change what they
// do (they aren't kept in the files they watch, where others could make
// them act as you), and they never run twice because two computers did.
//
// How it stays predictable:
//
//   - Each looks at how things are, not at what just happened: what matches
//     now and didn't when it was made. So it catches up on what happened
//     while commonplace was closed.
//   - It does its work once for each thing (a record, a task, a file), ever.
//   - It waits until a thing has been left alone for a moment, so it doesn't
//     act on half a word.
//   - What an automation makes doesn't set off others, and one that runs
//     more than MOST times in an hour turns itself off and says so.
//   - One that can't do its work turns itself off and says why; turned on
//     again, it goes on with what it hadn't done.
//
// Kept in automations.json beside the Drive, encrypted as files are.

import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { canEdit } from '@commonplace/core'
import { reader, text } from '@commonplace/tables/values'
import { opsFor, needsValue, passes } from '@commonplace/tables/views'
import { TYPES, addRecord, setCell, readRecord } from '@commonplace/tables/model'
import { readQuestions } from '@commonplace/forms/model'
import { answerText } from '@commonplace/forms/convert'
import { readLists, allCards } from '@commonplace/tasks/model'
import { isFinished } from '@commonplace/tasks/issues'
import { tablesOf, valuesFrom } from './table-words.js'

const STILL_MS = 10e3 // how long a thing is left alone before it counts
const SOON_MS = 500
const TICK_MS = 30e3
const MOST = 60 // times in an hour
const MOST_ANSWERS = 2000 // (nothing an automation does can answer a form, so they can't go round and round)
const MOST_RULES = 100
const MOST_LOG = 40
const DAY_MS = 864e5
const FIELD = /\{\{\s*([^{}\n]{1,80}?)\s*\}\}/g
const INBOX = null // my own tasks, in no project (drive/parts/tasks.js)
const NOT_FILES = new Set(['folder', 'task', 'chat', 'mail'])
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const pad = (n) => String(n).padStart(2, '0')
const dayOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const said = (d) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
const fill = (words, names) => String(words ?? '').replace(FIELD, (as, name) => names.get(name.toLowerCase()) ?? as)
// What a question's answer goes by in {{ }}.
export const wordFor = (title) => String(title || 'Untitled question').replace(/[{}\s]+/g, ' ').trim().slice(0, 80)
const wants = (cond, message) => { if (!cond) throw new Error(message) }

// The last time one that runs by the clock was due: at or before now.
export function lastDue ({ every, on = 1, at = '09:00' }, now = new Date()) {
  const [h, m] = at.split(':').map(Number)
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m)
  const fits = () => d <= now && (every === 'day' || (every === 'weekday' && d.getDay() % 6 !== 0) || (every === 'week' && d.getDay() === on) || (every === 'month' && d.getDate() === on))
  while (!fits()) d.setDate(d.getDate() - 1)
  return d.getTime()
}

export class Automations {
  // tell({ rule, text, docId }): something for the person here to see.
  // answers(docId): a form's, opened (forms.js). report(docId): writes a
  // project's update (written-pages.js).
  constructor ({ drive, links, answers = () => null, report = null, tell = () => {}, changed = () => {}, now = Date.now }) {
    Object.assign(this, { drive, links, answers, report, tell, changed, now })
    this.file = path.join(drive.dataDir, 'automations.json')
    try { this.rules = JSON.parse(drive.store.readBeside(this.file).toString('utf8')).rules || [] } catch { this.rules = [] }
    this.seen = new Map(this.rules.map((r) => [r.id, new Set(r.seen)]))
    this.waiting = new Map() // rule id -> Map(key -> { look, since })
    this.made = new Map() // what automations made -> when
    this.stale = new Set(this.rules.map((r) => r.id))
    this.today = dayOf(new Date(now()))
    this.running = null
    this.heard = (docId, _update, origin) => { if (origin !== 'disk') this._changedFile(docId) }
    this.moved = () => { for (const r of this.rules) if (['file', 'approved'].includes(r.when.type)) this.stale.add(r.id); this._soon() }
    drive.engine.on('update', this.heard)
    drive.on('changed', this.moved)
    this.timer = setInterval(() => this.check(), TICK_MS)
    this.timer.unref?.()
    this._soon(5000)
  }

  destroy () {
    this.stopped = true
    clearInterval(this.timer)
    clearTimeout(this.soon)
    this.drive.engine.off('update', this.heard)
    this.drive.off('changed', this.moved)
  }

  _changedFile (docId) {
    const type = this.drive.files.get(docId)?.type
    const project = type === 'task' ? this.drive.projectAround(docId)?.docId ?? INBOX : undefined
    let any = false
    for (const r of this.rules) if (r.on && (r.when.docId === docId || (project !== undefined && r.when.type === 'task' && r.when.docId === project))) { this.stale.add(r.id); any = true }
    if (any) this._soon()
  }

  _soon (ms = SOON_MS) {
    if (this.stopped || this.soon) return
    this.soon = setTimeout(() => { this.soon = null; this.check() }, ms)
    this.soon.unref?.()
  }

  _save () {
    for (const r of this.rules) r.seen = [...this.seen.get(r.id)]
    this.drive.store.writeBeside(this.file, JSON.stringify({ rules: this.rules }))
    this.changed()
  }

  _rule (id) { const r = this.rules.find((x) => x.id === id); wants(r, 'That automation was deleted.'); return r }

  // ---- for the window -----------------------------------------------------------------

  list () {
    return this.rules.map(({ seen, runs, part, ...r }) => ({ ...r, says: this.describe(r), next: r.on && r.when.type === 'time' ? this._next(r.when) : null, log: [...r.log].reverse().map((l) => ({ ...l, there: Boolean(l.docId && this.drive.files.has(l.docId)) })) }))
  }

  // What one can be made of: tables with their columns, projects with
  // their lists, and who's in them.
  choices () {
    const people = (docId) => (this.drive.describe(docId)?.members || []).map((m) => ({ id: m.userId, name: m.name }))
    const files = (kind) => this.drive.list().filter((f) => f.kind === kind && !f.trashedAt && this.drive.getDoc(f.docId))
    return {
      tables: files('table').map((f) => ({ docId: f.docId, title: f.title || 'Untitled', edit: canEdit(f.role), people: people(f.docId), tables: reader(this.drive.getDoc(f.docId).ydoc).tables.map((t) => ({ id: t.id, name: t.name, fields: t.fields.map((x) => ({ ...x, set: !TYPES[x.type].made && x.type !== 'file' })) })) })),
      forms: files('form').filter((f) => canEdit(f.role)).map((f) => ({ docId: f.docId, title: f.title || 'Untitled', questions: readQuestions(this.drive.getDoc(f.docId).ydoc).map((q) => wordFor(q.title)) })),
      projects: files('project').map((f) => ({ docId: f.docId, title: f.title || 'Untitled', edit: canEdit(f.role), people: people(f.docId), lists: readLists(this.drive.getDoc(f.docId).ydoc).map((l) => ({ id: l.id, name: l.name })) }))
    }
  }

  // Makes one, or changes it (with its id). What matches already is left
  // alone, unless `past`: then it's done for those too.
  save ({ id = null, when, then, past = false }) {
    const rule = { when: this._cleanWhen(when), then: this._cleanThen(then, when) }
    const old = id && this._rule(id)
    if (!old) wants(this.rules.length < MOST_RULES, `There can be ${MOST_RULES} automations. Delete one first.`)
    const same = old && JSON.stringify(old.when) === JSON.stringify(rule.when)
    const next = old || { id: randomBytes(6).toString('hex'), madeAt: this.now(), runs: [], log: [] }
    Object.assign(next, rule, { on: true, problem: null, part: null })
    if (!old) this.rules.push(next)
    if (!same) {
      const now = rule.when.type === 'time' ? null : this._matches(next)
      wants(rule.when.type === 'time' || now, 'What it watches isn’t here yet. Try again once it has arrived.')
      this.seen.set(next.id, new Set(past ? [] : now?.keys()))
      this.waiting.delete(next.id)
      next.lastDue = rule.when.type === 'time' ? lastDue(rule.when, new Date(this.now())) : null
    }
    this.stale.add(next.id)
    this._save()
    this._soon()
    return next.id
  }

  // How many things match what's being made now, and what it would do with
  // the first: { n, example: ['Add the task “Send Ada the contract”'] }.
  // null while something's still to be filled in.
  preview ({ when, then }) {
    let rule
    try { rule = { when: this._cleanWhen(when), then: this._cleanThen(then, when) } } catch { return null }
    const found = rule.when.type === 'time' ? new Map([['now', { names: new Map() }]]) : this._matches(rule) || new Map()
    const [first] = found.values()
    const next = rule.when.type === 'time' ? this._next(rule.when) : null
    return { n: next ? null : found.size, next, example: first ? rule.then.map((a) => this._saysDo(a, rule, this._names(first, next || this.now()))) : null }
  }

  // Turned back on, it leaves alone what happened while it was off; but one
  // that turned itself off goes on with what it hadn't done.
  turn (id, on) {
    const r = this._rule(id)
    if (on && !r.on && !r.problem) {
      if (r.when.type === 'time') r.lastDue = lastDue(r.when, new Date(this.now()))
      else for (const key of this._matches(r)?.keys() || []) this.seen.get(id).add(key)
    }
    if (on) Object.assign(r, { problem: null, runs: [] })
    r.on = Boolean(on)
    this.waiting.delete(id)
    this.stale.add(id)
    this._save()
    this._soon()
  }

  remove (id) { this._rule(id); this.rules = this.rules.filter((r) => r.id !== id); this.seen.delete(id); this.waiting.delete(id); this._save() }

  // ---- what they say ---------------------------------------------------------------------

  _title (docId) { return docId ? this.drive.files.get(docId)?.title || 'a file that’s gone' : 'your inbox' }
  _folder (id) { return this.drive.listFolders().find((f) => f.id === id)?.name || 'a folder that’s gone' }
  _table (docId, tableId) { const doc = this.drive.getDoc(docId); return doc ? reader(doc.ydoc).table(tableId) : null }

  describe ({ when: w, then }) {
    return `${this._saysWhen(w)}, ${then.map((a) => { const s = this._saysDo(a, { when: w }); return s[0].toLowerCase() + s.slice(1) }).join(', then ')}`
  }

  _saysWhen (w) {
    if (w.type === 'time') return `${{ day: 'Every day', weekday: 'Every weekday', week: `Every ${DAYS[w.on]}`, month: `On day ${w.on} of each month` }[w.every]} at ${w.at}`
    if (w.type === 'file') return `When a file is added to ${this._folder(w.folderId)}`
    if (w.type === 'answer') return `When “${this._title(w.docId)}” is answered`
    if (w.type === 'approved') return w.docId ? `When “${this._title(w.docId)}” is approved` : `When a file in ${this._folder(w.folderId)} is approved`
    if (w.type === 'task') {
      const list = w.is !== 'new' && w.is !== 'done' && readLists(this.drive.getDoc(w.docId)?.ydoc || this.drive.workOf(INBOX)).find((l) => l.id === w.is)
      return `When a task in ${this._title(w.docId)} is ${w.is === 'new' ? 'added' : w.is === 'done' ? 'done' : `in ${list?.name || 'a list that’s gone'}`}`
    }
    const t = this._table(w.docId, w.tableId)
    const where = t ? (t.name === this._title(w.docId) ? t.name : `${t.name} (${this._title(w.docId)})`) : 'a table that’s gone'
    if (!w.test) return `When a record is added to ${where}`
    const f = t?.fields.find((x) => x.id === w.test.field)
    const value = f?.options?.find((o) => o.id === w.test.value)?.name || this._nameOf(w.docId, w.test.value) || w.test.value
    return `When ${f?.name || 'a column that’s gone'} ${f ? opsFor(f).find(([id]) => id === w.test.op)?.[1] : ''}${f && needsValue(f, w.test.op) ? ` ${value}` : ''} in ${where}`
  }

  _nameOf (docId, userId) { return this.drive.describe(docId)?.members?.find((m) => m.userId === userId)?.name || null }

  // names: what's filled in, or null to say it as it was written. done: said
  // of something it has done.
  _saysDo (a, rule, names = null, done = false) {
    const [add, set, make, say, tell] = done ? ['Added', 'Set', 'Made', 'Said', 'Told you'] : ['Add', 'Set', 'Make', 'Say', 'Tell me']
    const f = (words) => (names ? fill(words, names) : words)
    if (a.do === 'task') return `${add} the task “${f(a.title)}” to ${this._title(a.docId)}`
    if (a.do === 'record') return `${add} a record to ${this._table(a.docId, a.tableId)?.name || 'a table that’s gone'}`
    if (a.do === 'set') return `${set} ${this._table(rule.when.docId, rule.when.tableId)?.fields.find((x) => x.id === a.field)?.name || 'a column that’s gone'} to ${f(a.value) || 'nothing'}`
    if (a.do === 'page') return `${make} “${f(a.title)}”${a.folderId ? ` in ${this._folder(a.folderId)}` : ''}`
    if (a.do === 'report') return `${done ? 'Wrote' : 'Write'} an update on ${this._title(a.docId)}`
    if (a.do === 'chat') return `${say} “${f(a.text)}” in ${this._folder(a.folderId)}’s chat`
    return `${tell} “${f(a.text)}”`
  }

  // ---- checking one ------------------------------------------------------------------------

  _cleanWhen (w = {}) {
    const id = (x) => (typeof x === 'string' && x ? x : null)
    if (w.type === 'time') {
      wants(['day', 'weekday', 'week', 'month'].includes(w.every), 'Say how often.')
      wants(/^([01]\d|2[0-3]):[0-5]\d$/.test(w.at || ''), 'Say what time.')
      const on = Number(w.on)
      wants(w.every !== 'week' || (on >= 0 && on <= 6), 'Say which day.')
      wants(w.every !== 'month' || (on >= 1 && on <= 28), 'Choose a day from 1 to 28, which every month has.')
      return { type: 'time', every: w.every, on: ['week', 'month'].includes(w.every) ? on : null, at: w.at }
    }
    if (w.type === 'file') { wants(id(w.folderId), 'Choose a folder.'); return { type: 'file', folderId: w.folderId } }
    if (w.type === 'answer') { wants(id(w.docId), 'Choose a form.'); return { type: 'answer', docId: w.docId } }
    if (w.type === 'approved') { wants(id(w.docId) || id(w.folderId), 'Choose a file or a folder.'); return id(w.docId) ? { type: 'approved', docId: w.docId } : { type: 'approved', folderId: w.folderId } }
    if (w.type === 'task') { wants(w.docId === null || id(w.docId), 'Choose a project.'); wants(id(w.is), 'Say what should have happened to the task.'); return { type: 'task', docId: w.docId, is: w.is } }
    wants(w.type === 'record' && id(w.docId) && id(w.tableId), 'Choose a table.')
    if (!w.test) return { type: 'record', docId: w.docId, tableId: w.tableId, test: null }
    const f = this._table(w.docId, w.tableId)?.fields.find((x) => x.id === w.test.field)
    wants(f, 'Choose a column.')
    wants(opsFor(f).some(([op]) => op === w.test.op), 'Say what the column should be.')
    const value = needsValue(f, w.test.op) ? String(w.test.value ?? '').trim().slice(0, 200) : ''
    wants(value || !needsValue(f, w.test.op), `Say what ${f.name} should be.`)
    return { type: 'record', docId: w.docId, tableId: w.tableId, test: { field: f.id, op: w.test.op, value } }
  }

  _cleanThen (list, when) {
    wants(Array.isArray(list) && list.length, 'Say what it should do.')
    wants(list.length <= 5, 'One automation can do up to five things.')
    const words = (s, most = 500) => String(s ?? '').trim().slice(0, most)
    return list.map((a) => {
      if (a.do === 'task') {
        wants(words(a.title), 'Give the task a title.')
        const due = a.dueIn === '' || a.dueIn == null ? null : Math.round(Number(a.dueIn))
        wants(due == null || (due >= 0 && due <= 3650), 'Say in how many days it’s due.')
        return { do: 'task', docId: a.docId || null, list: a.list || null, title: words(a.title), notes: words(a.notes, 2000), assignee: a.assignee || null, dueIn: due }
      }
      if (a.do === 'record') {
        const t = this._table(a.docId, a.tableId)
        wants(t, 'Choose a table to add to.')
        const values = Object.fromEntries(Object.entries(a.values || {}).filter(([k, v]) => t.fields.some((f) => f.id === k) && words(v)).map(([k, v]) => [k, words(v, 2000)]))
        wants(Object.keys(values).length, 'Fill in at least one column.')
        return { do: 'record', docId: a.docId, tableId: a.tableId, values }
      }
      if (a.do === 'set') {
        wants(when.type === 'record', 'Only an automation that watches a table can change its records.')
        wants(this._table(when.docId, when.tableId)?.fields.some((f) => f.id === a.field), 'Choose a column to set.')
        return { do: 'set', field: a.field, value: words(a.value) }
      }
      if (a.do === 'page') { wants(words(a.title), 'Give the page a name.'); return { do: 'page', template: a.template || null, folderId: a.folderId || null, title: words(a.title, 200) } }
      if (a.do === 'report') { wants(a.docId, 'Choose a project.'); return { do: 'report', docId: a.docId } }
      if (a.do === 'chat') { wants(a.folderId, 'Choose a shared folder.'); wants(words(a.text), 'Say what to write in the chat.'); return { do: 'chat', folderId: a.folderId, text: words(a.text, 2000) } }
      wants(a.do === 'tell', 'Choose what it should do.')
      wants(words(a.text), 'Say what it should tell you.')
      return { do: 'tell', text: words(a.text) }
    })
  }

  _next (w) {
    for (let t = this.now() + 60e3, i = 0; i < 40; i++, t += DAY_MS) { const due = lastDue(w, new Date(new Date(t).setHours(23, 59))); if (due > this.now()) return due }
    return null
  }

  // ---- what matches now ---------------------------------------------------------------------

  // Map(key -> { look, names, docId, rec }), or null while what it watches
  // isn't here. look: changes when the thing does.
  _matches ({ when: w }) {
    const { drive } = this
    const out = new Map()
    if (w.type === 'record') {
      const ydoc = drive.getDoc(w.docId)?.ydoc
      const r = ydoc && !drive.describe(w.docId)?.trashedAt && tablesOf(drive, w.docId)
      const t = r && r.table(w.tableId)
      if (!t) return null
      const f = w.test && r.field(t.id, w.test.field)
      if (w.test && !f) return null
      for (const rec of r.records(t.id)) {
        if (f && !passes(f, r.value(t.id, rec, f), w.test)) continue
        out.set(rec.id, { look: () => JSON.stringify(rec), docId: w.docId, rec: rec.id, named: () => Boolean(text(t.fields[0], r.value(t.id, rec, t.fields[0]))), names: () => [['Name', text(t.fields[0], r.value(t.id, rec, t.fields[0]))], ...t.fields.map((x) => [x.name, text(x, r.value(t.id, rec, x))])] })
      }
      return out
    }
    if (w.type === 'task') {
      if (w.docId && (!drive.getDoc(w.docId) || drive.describe(w.docId)?.trashedAt)) return null
      const board = drive.workOf(w.docId)
      const lists = readLists(board)
      for (const c of allCards(board)) {
        if (w.is === 'done' ? !isFinished(board, c) : w.is !== 'new' && c.list !== w.is) continue
        const { title, notes, list, due, assignee } = c
        out.set(c.id, { look: () => JSON.stringify([title, notes, list, due, assignee]), docId: w.docId, named: () => Boolean(title), names: () => [['Task', title], ['Title', title], ['Notes', notes || ''], ['Due', due || ''], ['List', lists.find((l) => l.id === list)?.name || ''], ['Who', (assignee && w.docId && this._nameOf(w.docId, assignee)) || '']] })
      }
      return out
    }
    if (w.type === 'answer') {
      if (!drive.getDoc(w.docId) || drive.describe(w.docId)?.trashedAt) return null
      const all = this.answers(w.docId)
      if (!all) return null // (the key to them hasn't arrived)
      const questions = readQuestions(drive.getDoc(w.docId).ydoc)
      for (const a of all) {
        // (By the question's words now, or as they were when it was answered.)
        const titles = new Map([...Object.entries(a.questions), ...questions.map((q) => [q.id, q.title])])
        out.set(a.id, { look: () => String(a.at), docId: w.docId, named: () => true, names: () => [['Who', a.name], ['Name', a.name], ['Answered', dayOf(new Date(a.at))], ...[...titles].map(([qid, title]) => [wordFor(title), answerText(a.answers[qid])])] })
      }
      return out
    }
    const inFolder = (f) => f.folderId === w.folderId
    const files = drive.list().filter((f) => !NOT_FILES.has(f.kind) && !f.trashedAt && (w.docId ? f.docId === w.docId : inFolder(f)))
    if (w.folderId && !drive.listFolders().some((f) => f.id === w.folderId)) return null
    if (w.docId && !files.length) return null
    for (const f of files) {
      if (f.waitingForPeer) continue
      const ask = w.type === 'approved' && drive.glance(f.docId).signoff?.find((a) => a.kind === 'approve' && !a.ended)
      if (w.type === 'approved' && (!ask || f.signoff?.approve?.state !== 'done')) continue
      out.set(ask ? `${f.docId}:${ask.id}` : f.docId, { look: () => f.title || '', docId: f.docId, named: () => Boolean(f.title), names: () => [['File', f.title || ''], ['Title', f.title || ''], ['Who', f.owner?.name || '']] })
    }
    return out
  }

  _names (thing, at = this.now()) {
    const d = new Date(at)
    return new Map([['Date', said(d)], ['Today', said(d)], ['Weekday', DAYS[d.getDay()]], ...(thing.names?.call ? thing.names() : [])].map(([k, v]) => [k.toLowerCase(), v]))
  }

  // ---- running ---------------------------------------------------------------------------------

  // Looks at every automation whose files changed, or whose time has come.
  check () {
    if (this.stopped || this.drive.stopped) return this.running
    return (this.running ||= this._check().catch((err) => console.error('automations:', err)).finally(() => { this.running = null }))
  }

  async _check () {
    const now = this.now()
    for (const [id, at] of this.made) if (now - at > 6 * STILL_MS) this.made.delete(id)
    // (A new day changes what "is today" and "in the next 7 days" mean.)
    const today = dayOf(new Date(now))
    if (today !== this.today) { this.today = today; for (const r of this.rules) this.stale.add(r.id) }
    for (const r of [...this.rules]) {
      if (this.stopped) return
      if (!r.on) continue
      if (r.when.type === 'time') {
        const due = lastDue(r.when, new Date(now))
        if (due > (r.lastDue || 0)) { if (await this._run(r, 'now', { docId: null })) r.lastDue = due; this._save() }
        continue
      }
      if (!this.stale.delete(r.id) && !this.waiting.get(r.id)?.size) continue
      await this._look(r, now)
    }
  }

  async _look (r, now) {
    const found = this._matches(r)
    if (!found) return
    const seen = this.seen.get(r.id)
    const waiting = this.waiting.get(r.id) || new Map()
    this.waiting.set(r.id, waiting)
    for (const key of [...waiting.keys()]) if (!found.has(key)) waiting.delete(key)
    let news = false
    for (const [key, thing] of found) {
      if (seen.has(key)) continue
      const id = key.split(':')[0]
      if (this.made.has(id)) { seen.add(key); news = true; continue }
      const look = thing.look()
      const w = waiting.get(key)
      if (!w || w.look !== look) { waiting.set(key, { look, since: now }); this._soon(STILL_MS + 100); continue }
      if (now - w.since < STILL_MS) { this._soon(STILL_MS - (now - w.since) + 100); continue }
      if (!thing.named()) continue
      if (!await this._run(r, key, thing)) break
      waiting.delete(key)
      seen.add(key)
      news = true
      if (this.stopped) break
    }
    if (news) this._save()
  }

  // Does it all for one thing. False when it couldn't, and it's off now.
  async _run (r, key, thing) {
    const now = this.now()
    r.runs = r.runs.filter((t) => now - t < 3600e3)
    const most = r.when.type === 'answer' ? MOST_ANSWERS : MOST
    if (r.runs.length >= most) { this._stop(r, `It ran ${most} times in an hour, so it was turned off in case something’s wrong. Turn it on to go on.`); return false }
    r.runs.push(now)
    const names = this._names(thing)
    // (What it had done for this thing before something went wrong isn't done again.)
    let step = r.part?.key === key ? r.part.step : 0
    try {
      for (; step < r.then.length; step++) {
        const a = r.then[step]
        const docId = await this._do(a, r, thing, names)
        r.log = [...r.log, { at: now, text: this._saysDo(a, r, names, true), docId: docId || null }].slice(-MOST_LOG)
      }
      r.part = null
      return true
    } catch (err) {
      r.part = step ? { key, step } : null
      this._stop(r, String(err.message || err))
      return false
    }
  }

  _stop (r, problem) {
    r.on = false
    r.problem = problem
    r.log = [...r.log, { at: this.now(), text: problem, wrong: true, docId: null }].slice(-MOST_LOG)
    this._save()
    this.tell({ rule: r.id, docId: null, text: `An automation was turned off. ${problem}` })
  }

  _editable (docId, what) {
    const f = this.drive.describe(docId)
    wants(f && !f.trashedAt && this.drive.getDoc(docId), `The ${what} it changes isn’t in your Drive any more.`)
    wants(canEdit(f.role), `You can only view “${f.title}”, so it can’t change it.`)
    return this.drive.getDoc(docId).ydoc
  }

  // One thing done. Returns the file it's in.
  async _do (a, r, thing, names) {
    const { drive, links } = this
    const f = (s) => fill(s, names).trim()
    if (a.do === 'task') {
      const fields = { notes: f(a.notes), due: a.dueIn == null ? null : dayOf(new Date(this.now() + a.dueIn * DAY_MS)), assignee: a.assignee }
      if (a.docId) {
        this._editable(a.docId, 'project')
        wants(!a.list || readLists(drive.getDoc(a.docId).ydoc).some((l) => l.id === a.list), `The list it adds to in “${this._title(a.docId)}” was deleted.`)
      }
      this.made.set(a.docId ? links.addTask(a.docId, a.list, f(a.title), fields) : drive.jot(f(a.title), fields), this.now())
      return a.docId
    }
    if (a.do === 'record' || a.do === 'set') {
      const [docId, tableId] = a.do === 'set' ? [r.when.docId, r.when.tableId] : [a.docId, a.tableId]
      const ydoc = this._editable(docId, 'table')
      const beside = tablesOf(drive, docId)
      const t = beside?.table(tableId)
      wants(t, `The table it changes in “${this._title(docId)}” was deleted.`)
      const people = Object.fromEntries((drive.describe(docId).members || []).map((m) => [m.userId, m.name]))
      const column = (id) => { const x = t.fields.find((y) => y.id === id); wants(x, `A column it fills in ${t.name} was deleted.`); return x.name }
      const given = a.do === 'set' ? { [column(a.field)]: f(a.value) } : Object.fromEntries(Object.entries(a.values).map(([id, v]) => [column(id), f(v)]))
      const values = valuesFrom(ydoc, t, given, people, beside)
      const by = { id: drive.identity.userId, name: drive.identity.name }
      if (a.do === 'record') this.made.set(addRecord(ydoc, t.id, Object.fromEntries(values.map(([x, v]) => [x.id, v])), { by }), this.now())
      else if (readRecord(ydoc, t.id, thing.rec)) for (const [x, v] of values) setCell(ydoc, t.id, thing.rec, x.id, v, by)
      drive.changedFor(docId)
      return docId
    }
    if (a.do === 'page') {
      wants(!a.folderId || drive.listFolders().some((x) => x.id === a.folderId), 'The folder it makes pages in isn’t there any more.')
      const docId = a.template ? await drive.templates.create(a.template, { title: f(a.title), folderId: a.folderId }) : await drive.create('markdown', f(a.title), { folderId: a.folderId })
      this.made.set(docId, this.now())
      return docId
    }
    if (a.do === 'report') {
      wants(drive.describe(a.docId)?.kind === 'project' && !drive.describe(a.docId).trashedAt, 'The project it writes about isn’t in your Drive any more.')
      const docId = await this.report(a.docId)
      this.made.set(docId, this.now())
      return docId
    }
    if (a.do === 'chat') { await drive.sendChat(a.folderId, f(a.text)); return null }
    this.tell({ rule: r.id, docId: thing.docId, text: f(a.text) })
    return thing.docId
  }
}
