// A folder on this computer that's kept with Git: what's changed in it, what
// goes into a commit, and its history, beside its files (../src/git.js runs
// Git itself). Files, Changes and History are tabs along the top, with the
// branch, and pulling and pushing, at their end.

import { $, el, svg, openMenu, dialog, promptText, confirmAction, toast, plural, ago, cleanError } from './ui.js'
import { icons } from './icons.js'
import { state, cp } from './state.js'

const SAYS = { new: ['A', 'New'], changed: ['M', 'Changed'], gone: ['D', 'Deleted'], renamed: ['R', 'Renamed'], conflict: ['!', 'Changed in both places'] }
const known = new Map() // `${root} ${rel}` -> { state, at, took }
const drafts = new Map() // repository -> { message, left out: Set(path) }

// An answer, or an Error with Git's kind of problem as its code.
export async function git (call, rootId, rel, ...args) {
  const r = await cp.git(call, rootId, rel, ...args)
  if (r.error) throw Object.assign(new Error(r.error), { code: r.code, detail: r.detail })
  return r.ok
}

const here = () => state.local
const keyOf = (l) => `${l.rootId} ${l.rel}`
const draftOf = (s) => { if (!drafts.has(s.top)) drafts.set(s.top, { message: '', out: new Set() }); return drafts.get(s.top) }

// ---- the tabs --------------------------------------------------------------------

// Fills the row above a folder on this computer; hidden when it isn't kept
// with Git. again(): draws the folder anew. Asked for all the time, so it
// waits longer after a repository that's slow to look through.
let asking = null
export async function gitBar (bar, again) {
  const l = here()
  if (!l || l.file) { bar.hidden = true; return }
  const key = keyOf(l)
  const had = known.get(key)
  drawBar(bar, l, had?.state, again)
  if (asking || (had && Date.now() - had.at < Math.max(2500, (had.took || 0) * 15))) return
  asking = key
  const from = performance.now()
  let s = null
  try { s = await git('state', l.rootId, l.rel) } catch (err) { s = { problem: err.message, code: err.code } }
  asking = null
  const changed = JSON.stringify(s) !== JSON.stringify(had?.state)
  known.set(key, { state: s, at: Date.now(), took: performance.now() - from })
  if (!here() || keyOf(here()) !== key) return
  if (changed || !had) { drawBar(bar, here(), s, again); if (here().room === 'changes') again() }
}

export const forget = () => { for (const k of known.values()) k.at = 0 }

function drawBar (bar, l, s, again) {
  // (A folder whose settings name programs still says so, in its menu.)
  bar.hidden = !s || (Boolean(s.problem) && s.code !== 'RUNS')
  if (bar.hidden) { if (l.room) { l.room = null; again() } return }
  if (s.problem) { bar.replaceChildren(el('p', { class: 'git-says' }, s.problem)); return }
  const go = (room) => () => { Object.assign(l, { room, commit: null, only: null }); again() }
  const tab = (id, name, extra = null) => el('button', { type: 'button', class: 'room', 'aria-current': (l.room || 'files') === id ? 'page' : null, onclick: go(id === 'files' ? null : id) }, name, extra)
  const n = s.changes.length + s.more
  bar.replaceChildren(el('nav', { class: 'rooms', 'aria-label': 'This folder' },
    tab('files', 'Files'), tab('changes', 'Changes', n ? el('span', { class: 'list-count' }, n.toLocaleString()) : null), tab('history', 'History'),
    el('span', { class: 'git-end' },
      el('button', { type: 'button', class: 'btn btn-quiet git-branch', title: `${s.name}, kept with Git`, onclick: (e) => branchMenu(e.currentTarget, l, s, again) }, svg(icons.branch), s.branch || (s.head ? s.head.slice(0, 7) : 'No commits yet')),
      ...syncButtons(l, s, again))))
}

function syncButtons (l, s, again) {
  if (!s.remote || s.merging) return []
  const b = (label, title, call, says) => el('button', { type: 'button', class: 'btn btn-quiet', title, onclick: (e) => act(e.currentTarget, l, call, says, again) }, label)
  return [
    s.behind ? b(`Pull ${s.behind}`, `Bring in ${plural(s.behind, 'commit')} from ${s.upstream}`, 'pull', 'Pulled') : s.upstream ? b('Fetch', `See whether there’s anything new on ${s.upstream}`, 'fetch', 'Up to date with what’s there') : null,
    s.head && s.branch && (s.ahead || !s.upstream) ? b(s.upstream ? `Push ${s.ahead}` : 'Publish', s.upstream ? `Send ${plural(s.ahead, 'commit')} to ${s.upstream}` : 'Put this branch where the others are kept', 'push', 'Pushed') : null
  ].filter(Boolean)
}

// Does something and draws what came of it.
async function act (button, l, call, says, again, ...args) {
  if (button) button.disabled = true
  try { const r = await git(call, l.rootId, l.rel, ...args); if (says) toast(says); return r === null || r === undefined ? true : r } catch (err) {
    if (err.code === 'CONFLICT') l.room = 'changes'
    toast(cleanError(err), err.detail ? { label: 'What Git said', run: () => dialog({ title: 'What Git said', body: el('pre', { class: 'git-raw' }, err.detail), confirm: 'Done', cancel: null, wide: true }) } : null, { timeout: 9000 })
    return false
  } finally { if (button) button.disabled = false; forget(); await gitBar($('#folder-rooms'), again); if (here()?.room) again() }
}

async function branchMenu (anchor, l, s, again) {
  let list = []
  try { list = await git('branches', l.rootId, l.rel) } catch (err) { toast(cleanError(err)); return }
  const swap = (b) => act(null, l, 'switchTo', `On ${b.name.replace(/^[^/]+\//, (m) => (b.remote ? '' : m))} now`, again, b.name)
  const others = list.filter((b) => !b.on)
  openMenu(anchor, [
    { label: 'New branch…', icon: icons.plus, disabled: !s.head, onSelect: async () => { const name = await promptText({ title: 'New branch', label: 'Name', placeholder: 'try-something', confirm: 'Create', body: `It starts from ${s.branch || 'here'}, with what you’ve changed.` }); if (name) act(null, l, 'switchTo', `On ${name} now`, again, name.replace(/\s+/g, '-'), { create: true }) } },
    others.length && s.branch ? { label: `Bring another branch into ${s.branch}…`, onSelect: () => openMenu(anchor, others.slice(0, 25).map((b) => ({ label: b.name, onSelect: () => act(null, l, 'merge', `Brought ${b.name} into ${s.branch}`, again, b.name) })), { align: 'end', label: 'Which one' }) } : null,
    list.length ? { sep: true } : null,
    ...list.slice(0, 25).map((b) => ({ label: b.name, hint: b.at ? ago(b.at) : null, checked: b.on, onSelect: () => { if (!b.on) swap(b) } })),
    list.length > 25 ? { heading: `and ${list.length - 25} older` } : null
  ].filter(Boolean), { align: 'end', label: 'Branches' })
}

// ---- a diff ------------------------------------------------------------------------

function diffNode (d) {
  if (d.binary) return el('p', { class: 'git-says' }, 'This isn’t text, so what changed in it can’t be shown here.')
  if (!d.hunks.length) return el('p', { class: 'git-says' }, 'No lines are different.')
  const rows = d.hunks.flatMap((h, i) => {
    let [a, b] = [h.old, h.now]
    return [i || h.old > 1 || h.now > 1 ? el('tr', { class: 'git-gap' }, el('td', { colspan: '3' }, h.about || '⋯')) : null, ...h.lines.map(([k, text]) => el('tr', { class: k === '+' ? 'in' : k === '-' ? 'out' : k === '\\' ? 'note' : '' },
      el('td', { class: 'git-n' }, k === '+' || k === '\\' ? '' : String(a++)), el('td', { class: 'git-n' }, k === '-' || k === '\\' ? '' : String(b++)), el('td', { class: 'git-line' }, text || ' ')))]
  }).filter(Boolean)
  return el('div', { class: 'git-diff' }, el('table', {}, el('tbody', {}, ...rows)), d.big ? el('p', { class: 'git-says' }, 'There’s more. Open the file to see all of it.') : null)
}

const fileName = (c) => { const parts = c.path.split('/'); return [el('span', { class: 'git-name' }, parts.pop()), ...(parts.length ? [el('span', { class: 'git-dir' }, parts.join('/'))] : [])] }
const kindMark = (what) => el('span', { class: `git-kind ${what}`, title: SAYS[what][1] }, SAYS[what][0])

// ---- changes -------------------------------------------------------------------------

let view = { key: null, sig: null }

export async function drawChanges (list, again, openFile) {
  const l = here()
  const s = known.get(keyOf(l))?.state
  if (!s || s.problem) return
  const draft = draftOf(s)
  const sig = JSON.stringify([s.changes, s.merging, l.pick])
  if (view.key === `changes ${keyOf(l)}` && view.sig === sig && list.querySelector('.git-room')) return
  view = { key: `changes ${keyOf(l)}`, sig }
  list.className = 'ledger git-host'
  list.dataset.localSig = ''
  if (!s.changes.length) {
    list.replaceChildren(el('div', { class: 'git-room git-none' }, el('div', { class: 'empty' }, el('h2', {}, 'Nothing’s changed'), el('p', {}, s.head ? 'What you change in this folder, here or in any other app, shows here until you commit it.' : 'Add some files, then commit them to start its history.'))))
    return
  }
  const picked = s.changes.find((c) => c.path === l.pick) || s.changes[0]
  const going = () => s.changes.filter((c) => !draft.out.has(c.path))
  const message = el('textarea', { rows: '3', placeholder: 'What changed, in a line', 'aria-label': 'What changed', oninput: () => { draft.message = message.value; ready() }, onkeydown: (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); commit() } } })
  message.value = draft.message
  const go = el('button', { type: 'button', class: 'btn btn-primary', onclick: () => commit() })
  const every = el('input', { type: 'checkbox', 'aria-label': 'All of them', onchange: () => { draft.out = new Set(every.checked ? [] : s.changes.map((c) => c.path)); for (const b of rows.querySelectorAll('input')) b.checked = every.checked; ready() } })
  const ready = () => {
    const n = going().length
    go.textContent = s.merging ? 'Finish bringing it in' : n === s.changes.length ? `Commit to ${s.branch || 'here'}` : `Commit ${plural(n, 'file')} to ${s.branch || 'here'}`
    go.disabled = !n || !message.value.trim()
    every.checked = n === s.changes.length
    every.indeterminate = n > 0 && n < s.changes.length
  }
  const commit = async () => {
    if (go.disabled) return
    const files = going().flatMap((c) => [c.path, ...(c.was ? [c.was] : [])])
    if (await makeCommit(l, s, files, message.value, going())) { drafts.delete(s.top); l.pick = null; toast(s.branch ? `Committed to ${s.branch}` : 'Committed') }
    forget(); await gitBar($('#folder-rooms'), again); again()
  }
  const show = async (c) => {
    l.pick = c.path
    for (const r of rows.children) r.classList.toggle('on', r.dataset.path === c.path)
    head.replaceChildren(...fileName(c), el('span', { class: 'spacer' }),
      el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => back([c]) }, c.what === 'new' ? 'Delete…' : 'Put back…'),
      c.what === 'gone' ? '' : el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => open(c) }, 'Open'))
    try { const d = await git('diff', l.rootId, l.rel, c.path, { was: c.was || null }); if (l.pick === c.path) stage.replaceChildren(c.what === 'conflict' ? el('p', { class: 'git-says' }, 'It changed in both places. Open it: each place is marked <<<<<<< and >>>>>>>. Leave what should stay, take out the marks, then commit.') : '', diffNode(d)) } catch (err) { stage.replaceChildren(el('p', { class: 'git-says' }, cleanError(err))) }
  }
  // (Only what's in the folder that was added can be opened from here.)
  const open = (c) => { const rel = s.within ? (c.path.startsWith(`${s.within}/`) ? c.path.slice(s.within.length + 1) : null) : c.path; if (rel == null) toast('It’s outside this folder. Add the whole repository’s folder to open it here.'); else openFile([l.rel, rel].filter(Boolean).join('/')) }
  const back = async (cs) => {
    const many = cs.length > 1
    if (!await confirmAction({ title: many ? `Put ${plural(cs.length, 'file')} back?` : cs[0].what === 'new' ? `Delete “${cs[0].path.split('/').pop()}”?` : `Put “${cs[0].path.split('/').pop()}” back?`, body: `${many ? 'They go' : cs[0].what === 'new' ? 'It was never committed. It goes' : 'It goes back to how it was at the last commit. What’s there now goes'} to this computer’s Trash, so you can still get ${many ? 'them' : 'it'}.`, confirm: many || cs[0].what !== 'new' ? 'Put back' : 'Delete' })) return
    await act(null, l, 'putBack', null, again, cs)
  }
  const rows = el('ul', { class: 'git-files' }, ...s.changes.map((c) => el('li', { 'data-path': c.path, class: c.path === picked.path ? 'on' : '' },
    el('input', { type: 'checkbox', checked: !draft.out.has(c.path) || null, 'aria-label': `Commit ${c.path}`, onchange: (e) => { if (e.target.checked) draft.out.delete(c.path); else draft.out.add(c.path); ready() } }),
    el('button', { type: 'button', title: c.was ? `${c.was} → ${c.path}` : c.path, onclick: () => show(c), ondblclick: () => open(c) }, ...fileName(c)), kindMark(c.what))))
  const head = el('header', { class: 'git-head' })
  const stage = el('div', { class: 'git-stage' })
  const hadFocus = document.activeElement?.closest?.('.git-write')
  list.replaceChildren(el('div', { class: 'git-room' },
    el('div', { class: 'git-side' },
      el('div', { class: 'git-all' }, every, el('span', {}, `${plural(s.changes.length + s.more, 'change').replace(/^\d+/, (x) => Number(x).toLocaleString())}`), el('span', { class: 'spacer' }), s.merging ? el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => act(null, l, 'stopMerging', 'As it was before', again) }, 'Stop bringing it in') : el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => back(s.changes) }, 'Put all back…')),
      rows, s.more ? el('p', { class: 'git-says' }, `and ${s.more.toLocaleString()} more. Perhaps something here belongs in .gitignore.`) : null,
      el('div', { class: 'git-write' }, message, go)),
    el('div', { class: 'git-main' }, head, stage)))
  ready()
  if (hadFocus) message.focus()
  show(picked)
}

// Commits, asking first who they are if Git doesn't know, and about programs
// of the folder's own that would run.
async function makeCommit (l, s, files, message, changes) {
  let hooks = false
  try {
    if (changes.some((c) => c.what === 'conflict') && !await confirmAction({ title: 'Are the marked places settled?', body: 'Some of these files changed in both places. They go in as they are now, marks and all, if any are left.', confirm: 'They’re settled', danger: false })) return false
    const own = await git('hooks', l.rootId, l.rel)
    if (own.length) {
      const res = await dialog({ title: 'This folder checks commits', body: `It has its own program${own.length > 1 ? 's' : ''} for that (${own.join(', ')}), which run${own.length > 1 ? '' : 's'} on your computer. Run ${own.length > 1 ? 'them' : 'it'} if you trust this folder.`, confirm: 'Commit, and run it', extraActions: [{ label: 'Commit without', value: 'without' }] })
      if (!res) return false
      hooks = res.action === 'confirm'
    }
    for (let tries = 0; ; tries++) {
      try { await git('commit', l.rootId, l.rel, files, message, { hooks }); return true } catch (err) {
        if (err.code !== 'WHO' || tries) throw err
        const res = await dialog({ title: 'Who’s committing?', body: 'Git keeps a name and an email address with each commit. These are for this repository.', fields: [el('label', { class: 'field' }, 'Name', el('input', { name: 'name', value: state.me?.name || '' })), el('label', { class: 'field' }, 'Email', el('input', { name: 'email', type: 'email', placeholder: 'you@example.com' }))], confirm: 'Commit' })
        if (res?.action !== 'confirm') return false
        await git('setWho', l.rootId, l.rel, res.data.name, res.data.email)
      }
    }
  } catch (err) { toast(cleanError(err), err.detail ? { label: 'What Git said', run: () => dialog({ title: 'What Git said', body: el('pre', { class: 'git-raw' }, err.detail), confirm: 'Done', cancel: null, wide: true }) } : null, { timeout: 9000 }); return false }
}

// ---- history ---------------------------------------------------------------------------

export async function drawHistory (list) {
  const l = here()
  const s = known.get(keyOf(l))?.state
  const key = `history ${keyOf(l)} ${s?.head} ${s?.branch} ${s?.ahead} ${s?.behind} ${l.only || ''}`
  if (view.key === key && list.querySelector('.git-room')) return
  view = { key }
  list.className = 'ledger git-host'
  list.dataset.localSig = ''
  const commits = el('ul', { class: 'git-commits' })
  const main = el('div', { class: 'git-main' })
  const side = el('div', { class: 'git-side' }, l.only ? el('div', { class: 'git-all' }, el('span', {}, `Of ${l.only.split('/').pop()}`), el('span', { class: 'spacer' }), el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => { l.only = null; drawHistory(list) } }, 'All of it')) : null, commits)
  list.replaceChildren(el('div', { class: 'git-room' }, side, main))
  let first = true
  const more = async (skip) => {
    let r
    try { r = await git('history', l.rootId, l.rel, { skip, file: l.only || null }) } catch (err) { main.replaceChildren(el('p', { class: 'git-says' }, cleanError(err))); return }
    if (view.key !== key) return
    commits.querySelector('.git-more')?.remove()
    if (!r.commits.length && first) { list.replaceChildren(el('div', { class: 'git-room git-none' }, el('div', { class: 'empty' }, el('h2', {}, 'No commits yet'), el('p', {}, 'Each one shows here: who, when, and every line it changed.')))); return }
    for (const c of r.commits) commits.append(el('li', { 'data-id': c.id }, el('button', { type: 'button', onclick: () => show(c) }, el('span', { class: 'git-subject' }, c.subject || '(nothing said)'), el('span', { class: 'git-by' }, `${c.name}, ${ago(c.at)}`), ...c.refs.map((x) => el('span', { class: 'git-ref' }, x)), c.here ? el('span', { class: 'git-ref here', title: 'Not pushed yet' }, 'Only here') : null)))
    if (r.more) commits.append(el('li', { class: 'git-more' }, el('button', { type: 'button', onclick: (e) => { e.currentTarget.disabled = true; more(skip + r.commits.length) } }, 'Show earlier ones')))
    if (first && r.commits[0]) { first = false; show(r.commits.find((c) => c.id === l.commit) || r.commits[0]) }
  }
  const show = async (c) => {
    l.commit = c.id
    for (const li of commits.children) li.classList.toggle('on', li.dataset.id === c.id)
    const files = el('div', { class: 'git-stage' }, el('p', { class: 'git-says' }, 'Looking…'))
    main.replaceChildren(el('header', { class: 'git-commit' }, el('h2', {}, c.subject), c.body ? el('p', {}, c.body) : null,
      el('p', { class: 'git-meta' }, `${c.name}, ${new Date(c.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`, el('button', { type: 'button', class: 'btn btn-quiet btn-small', title: 'Copy its id', onclick: () => { cp.copyText(c.id); toast('Copied its id') } }, c.id.slice(0, 7)))), files)
    try {
      const all = await git('commitFiles', l.rootId, l.rel, c.id)
      if (l.commit !== c.id) return
      const some = l.only ? all.filter((f) => f.path === l.only) : all
      files.replaceChildren(...some.slice(0, 300).map((f, i) => {
        const box = el('details', { class: 'git-file', open: i < 5 || null }, el('summary', {}, kindMark(f.what), ...fileName(f)))
        const fill = async () => { if (!box.open || box.children.length > 1) return; const at = el('div'); box.append(at); try { at.replaceWith(diffNode(await git('diff', l.rootId, l.rel, f.path, { commit: c.id, was: f.was || null }))) } catch (err) { at.replaceWith(el('p', { class: 'git-says' }, cleanError(err))) } }
        box.addEventListener('toggle', fill)
        fill()
        return box
      }), some.length > 300 ? el('p', { class: 'git-says' }, `and ${some.length - 300} more files`) : '', all.length ? '' : el('p', { class: 'git-says' }, c.merge ? 'It brings two branches together, and changes nothing else.' : 'It changes no files.'))
    } catch (err) { files.replaceChildren(el('p', { class: 'git-says' }, cleanError(err))) }
  }
  more(0)
}

// ---- starting --------------------------------------------------------------------------------

export async function cloneDialog (open) {
  const url = await promptText({ title: 'Get a repository', label: 'Address', placeholder: 'https://github.com/someone/something', confirm: 'Choose where', body: 'From GitHub, GitLab or anywhere else that keeps Git repositories. You choose the folder it goes in, and it shows under On this computer.' })
  if (!url) return
  toast('Getting it…', null, { timeout: 60000 })
  try { const root = await cp.gitClone(url); if (root) { toast(`Got ${root.name}`); open(root.id) } else toast('Nothing was brought in.') } catch (err) { toast(cleanError(err), null, { timeout: 9000 }) }
}

// The commits that changed one file (its path in the folder on screen).
export function historyEntry (l, rel, again) {
  const s = known.get(keyOf(l))?.state
  if (!s?.head) return null
  const inHere = l.rel ? rel.slice(l.rel.length + 1) : rel
  return { label: 'Its history', hint: 'Every commit that changed it', icon: icons.branch, onSelect: () => { Object.assign(l, { room: 'history', only: [s.within, inHere].filter(Boolean).join('/'), commit: null }); again() } }
}

// For a folder's menu, when it isn't kept with Git yet.
export function startEntry (l, again) {
  const had = known.get(keyOf(l))
  if (!had || had.state) return null
  return { label: 'Keep its history with Git', hint: 'Each commit is a point you can go back to', icon: icons.branch, onSelect: async () => { if (await act(null, l, 'start', null, again)) { l.room = 'changes'; again() } } }
}
