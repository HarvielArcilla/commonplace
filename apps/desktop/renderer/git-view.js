// A folder on this computer that's kept with Git: what's changed in it, what
// goes into a commit, and its history, beside its files (../src/git.js runs
// Git itself). Files, Changes and History are tabs along the top, with the
// branch, and pulling and pushing, at their end.

import { $t, locale } from '@commonplace/words'
import { $, el, svg, openMenu, dialog, promptText, confirmAction, toast, ago, cleanError } from './ui.js'
import { icons } from './icons.js'
import { state, cp } from './state.js'

const SAYS = { new: ['A', $t('New')], changed: ['M', $t('Changed')], gone: ['D', $t('Deleted')], renamed: ['R', $t('Renamed')], conflict: ['!', $t('Conflict')] }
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
  if (!l) { bar.hidden = true; return }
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
  bar.replaceChildren(el('nav', { class: 'rooms', 'aria-label': $t('This folder') },
    tab('files', $t('Files')), tab('changes', $t('Changes'), n ? el('span', { class: 'list-count' }, n.toLocaleString(locale())) : null), tab('history', $t('History')),
    el('span', { class: 'git-end' },
      el('button', { type: 'button', class: 'btn btn-quiet git-branch', title: $t('{name}, tracked with Git', { name: s.name }), onclick: (e) => branchMenu(e.currentTarget, l, s, again) }, svg(icons.branch), s.branch || (s.head ? s.head.slice(0, 7) : $t('No commits yet'))),
      ...syncButtons(l, s, again))))
}

function syncButtons (l, s, again) {
  if (!s.remote || s.merging) return []
  const b = (label, title, call, says) => el('button', { type: 'button', class: 'btn btn-quiet', title, onclick: (e) => act(e.currentTarget, l, call, says, again) }, label)
  return [
    s.behind ? b($t('Pull {behind}', { behind: s.behind }), $t('Pull {behind, plural, one {# commit} other {# commits}} from {upstream}', { behind: s.behind, upstream: s.upstream }), 'pull', $t('Pulled')) : s.upstream ? b($t('Fetch'), $t('Check for new commits on {upstream}', { upstream: s.upstream }), 'fetch', $t('Up to date')) : null,
    s.head && s.branch && (s.ahead || !s.upstream) ? b(s.upstream ? $t('Push {ahead}', { ahead: s.ahead }) : $t('Publish'), s.upstream ? $t('Send {ahead, plural, one {# commit} other {# commits}} to {upstream}', { ahead: s.ahead, upstream: s.upstream }) : $t('Publish this branch to the remote'), 'push', $t('Pushed')) : null
  ].filter(Boolean)
}

// Does something and draws what came of it.
async function act (button, l, call, says, again, ...args) {
  if (button) button.disabled = true
  try { const r = await git(call, l.rootId, l.rel, ...args); if (says) toast(says); return r === null || r === undefined ? true : r } catch (err) {
    if (err.code === 'CONFLICT') l.room = 'changes'
    toast(cleanError(err), err.detail ? { label: $t('Git output'), run: () => dialog({ title: $t('Git output'), body: el('pre', { class: 'git-raw' }, err.detail), confirm: $t('Done'), cancel: null, wide: true }) } : null, { timeout: 9000 })
    return false
  } finally { if (button) button.disabled = false; forget(); await gitBar($('#folder-rooms'), again); if (here()?.room) again() }
}

async function branchMenu (anchor, l, s, again) {
  let list = []
  try { list = await git('branches', l.rootId, l.rel) } catch (err) { toast(cleanError(err)); return }
  const swap = (b) => act(null, l, 'switchTo', $t('Switched to {name}', { name: b.name.replace(/^[^/]+\//, (m) => (b.remote ? '' : m)) }), again, b.name)
  const others = list.filter((b) => !b.on)
  openMenu(anchor, [
    { label: $t('New branch…'), icon: icons.plus, disabled: !s.head, onSelect: async () => { const name = await promptText({ title: $t('New branch'), label: $t('Name'), placeholder: 'try-something', confirm: $t('Create'), body: $t('Starts from {branch}, including your uncommitted changes.', { branch: s.branch || $t('this branch') }) }); if (name) act(null, l, 'switchTo', $t('Switched to {name}', { name }), again, name.replace(/\s+/g, '-'), { create: true }) } },
    others.length && s.branch ? { label: $t('Merge into {branch}…', { branch: s.branch }), onSelect: () => openMenu(anchor, others.slice(0, 25).map((b) => ({ label: b.name, onSelect: () => act(null, l, 'merge', $t('Merged {name} into {branch}', { name: b.name, branch: s.branch }), again, b.name) })), { align: 'end', label: $t('Branch') }) } : null,
    list.length ? { sep: true } : null,
    ...list.slice(0, 25).map((b) => ({ label: b.name, hint: b.at ? ago(b.at) : null, checked: b.on, onSelect: () => { if (!b.on) swap(b) } })),
    list.length > 25 ? { heading: $t('and {n} older', { n: list.length - 25 }) } : null
  ].filter(Boolean), { align: 'end', label: $t('Branches') })
}

// ---- a diff ------------------------------------------------------------------------

function diffNode (d) {
  if (d.binary) return el('p', { class: 'git-says' }, $t('This file isn’t text, so its changes can’t be shown here.'))
  if (!d.hunks.length) return el('p', { class: 'git-says' }, $t('No differences.'))
  const rows = d.hunks.flatMap((h, i) => {
    let [a, b] = [h.old, h.now]
    return [i || h.old > 1 || h.now > 1 ? el('tr', { class: 'git-gap' }, el('td', { colspan: '3' }, h.about || '⋯')) : null, ...h.lines.map(([k, text]) => el('tr', { class: k === '+' ? 'in' : k === '-' ? 'out' : k === '\\' ? 'note' : '' },
      el('td', { class: 'git-n' }, k === '+' || k === '\\' ? '' : String(a++)), el('td', { class: 'git-n' }, k === '-' || k === '\\' ? '' : String(b++)), el('td', { class: 'git-line' }, text || ' ')))]
  }).filter(Boolean)
  return el('div', { class: 'git-diff' }, el('table', {}, el('tbody', {}, ...rows)), d.big ? el('p', { class: 'git-says' }, $t('Only part of the file is shown. Open it to see the rest.')) : null)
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
    list.replaceChildren(el('div', { class: 'git-room git-none' }, el('div', { class: 'empty' }, el('h2', {}, $t('No changes')), el('p', {}, s.head ? $t('Changes you make in this folder, in any app, appear here until you commit them.') : $t('Add files, then commit them to start the history.')))))
    return
  }
  const picked = s.changes.find((c) => c.path === l.pick) || s.changes[0]
  const going = () => s.changes.filter((c) => !draft.out.has(c.path))
  const message = el('textarea', { rows: '3', placeholder: $t('Commit message'), 'aria-label': $t('Changes'), oninput: () => { draft.message = message.value; ready() }, onkeydown: (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); commit() } } })
  message.value = draft.message
  const go = el('button', { type: 'button', class: 'btn btn-primary', onclick: () => commit() })
  const every = el('input', { type: 'checkbox', 'aria-label': $t('All'), onchange: () => { draft.out = new Set(every.checked ? [] : s.changes.map((c) => c.path)); for (const b of rows.querySelectorAll('input')) b.checked = every.checked; ready() } })
  const ready = () => {
    const n = going().length
    go.textContent = s.merging ? $t('Complete the merge') : n === s.changes.length ? $t('Commit to {branch}', { branch: s.branch || $t('this branch') }) : $t('Commit {n, plural, one {# file} other {# files}} to {branch}', { n, branch: s.branch || $t('this branch') })
    go.disabled = !n || !message.value.trim()
    every.checked = n === s.changes.length
    every.indeterminate = n > 0 && n < s.changes.length
  }
  const commit = async () => {
    if (go.disabled) return
    const files = going().flatMap((c) => [c.path, ...(c.was ? [c.was] : [])])
    if (await makeCommit(l, s, files, message.value, going())) { drafts.delete(s.top); l.pick = null; toast(s.branch ? $t('Committed to {branch}', { branch: s.branch }) : $t('Committed')) }
    forget(); await gitBar($('#folder-rooms'), again); again()
  }
  const show = async (c) => {
    l.pick = c.path
    for (const r of rows.children) r.classList.toggle('on', r.dataset.path === c.path)
    head.replaceChildren(...fileName(c), el('span', { class: 'spacer' }),
      el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => back([c]) }, c.what === 'new' ? $t('Delete…') : $t('Discard changes…')),
      c.what === 'gone' ? '' : el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => open(c) }, $t('Open')))
    try { const d = await git('diff', l.rootId, l.rel, c.path, { was: c.was || null }); if (l.pick === c.path) stage.replaceChildren(c.what === 'conflict' ? el('p', { class: 'git-says' }, $t('Both sides changed this file. Open it, find the parts between <<<<<<< and >>>>>>>, keep what you want, remove the markers, then commit.')) : '', diffNode(d)) } catch (err) { stage.replaceChildren(el('p', { class: 'git-says' }, cleanError(err))) }
  }
  // (Only what's in the folder that was added can be opened from here.)
  const open = (c) => { const rel = s.within ? (c.path.startsWith(`${s.within}/`) ? c.path.slice(s.within.length + 1) : null) : c.path; if (rel == null) toast($t('This is outside the current folder. Add the repository’s main folder to open it here.')); else openFile([l.rel, rel].filter(Boolean).join('/')) }
  const back = async (cs) => {
    const many = cs.length > 1
    if (!await confirmAction({ title: many ? $t('Discard changes to {csCount, plural, one {# file} other {# files}}?', { csCount: cs.length }) : cs[0].what === 'new' ? $t('Delete “{pop}”?', { pop: cs[0].path.split('/').pop() }) : $t('Discard changes to “{pop}”?', { pop: cs[0].path.split('/').pop() }), body: $t('{hasMany, select, true {They move} other {{isNew, select, true {This file was never committed. It moves} other {The file returns to its last committed version. The current version moves}}}} to this computer’s Trash, where you can recover {hasMany, select, true {them} other {it}}.', { isNew: !(many) && cs[0].what === 'new', hasMany: Boolean(many) }), confirm: many || cs[0].what !== 'new' ? $t('Discard') : $t('Delete') })) return
    await act(null, l, 'putBack', null, again, cs)
  }
  const rows = el('ul', { class: 'git-files' }, ...s.changes.map((c) => el('li', { 'data-path': c.path, class: c.path === picked.path ? 'on' : '' },
    el('input', { type: 'checkbox', checked: !draft.out.has(c.path) || null, 'aria-label': $t('Commit {path}', { path: c.path }), onchange: (e) => { if (e.target.checked) draft.out.delete(c.path); else draft.out.add(c.path); ready() } }),
    el('button', { type: 'button', title: c.was ? `${c.was} → ${c.path}` : c.path, onclick: () => show(c), ondblclick: () => open(c) }, ...fileName(c)), kindMark(c.what))))
  const head = el('header', { class: 'git-head' })
  const stage = el('div', { class: 'git-stage' })
  const hadFocus = document.activeElement?.closest?.('.git-write')
  list.replaceChildren(el('div', { class: 'git-room' },
    el('div', { class: 'git-side' },
      el('div', { class: 'git-all' }, every, el('span', {}, `${$t('{n, plural, one {# change} other {# changes}}', { n: s.changes.length + s.more }).replace(/^\d+/, (x) => Number(x).toLocaleString(locale()))}`), el('span', { class: 'spacer' }), s.merging ? el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => act(null, l, 'stopMerging', $t('Before the last change'), again) }, $t('Abort merge')) : el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => back(s.changes) }, $t('Discard all changes…'))),
      rows, s.more ? el('p', { class: 'git-says' }, $t('and {more} more. You may want to add some of these files to .gitignore.', { more: s.more.toLocaleString(locale()) })) : null,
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
    if (changes.some((c) => c.what === 'conflict') && !await confirmAction({ title: $t('Are all conflicts resolved?'), body: $t('Some of these files had conflicts. They’re committed exactly as they are now, including any remaining conflict markers.'), confirm: $t('Commit as is'), danger: false })) return false
    const own = await git('hooks', l.rootId, l.rel)
    if (own.length) {
      const res = await dialog({ title: $t('This folder checks commits'), body: $t('It has its own {ownCount, plural, one {program} other {programs}} for this ({own}), and {ownCount, plural, one {it runs} other {they run}} on your computer. Continue only if you trust this folder.', { ownCount: own.length, own: own.join(', ') }), confirm: $t('Commit and run it'), extraActions: [{ label: $t('Commit without running it'), value: 'without' }] })
      if (!res) return false
      hooks = res.action === 'confirm'
    }
    for (let tries = 0; ; tries++) {
      try { await git('commit', l.rootId, l.rel, files, message, { hooks }); return true } catch (err) {
        if (err.code !== 'WHO' || tries) throw err
        const res = await dialog({ title: $t('Set your commit identity'), body: $t('Git records a name and an email address with each commit. These apply to this repository.'), fields: [el('label', { class: 'field' }, $t('Name'), el('input', { name: 'name', value: state.me?.name || '' })), el('label', { class: 'field' }, $t('Email'), el('input', { name: 'email', type: 'email', placeholder: 'you@example.com' }))], confirm: $t('Commit') })
        if (res?.action !== 'confirm') return false
        await git('setWho', l.rootId, l.rel, res.data.name, res.data.email)
      }
    }
  } catch (err) { toast(cleanError(err), err.detail ? { label: $t('Git output'), run: () => dialog({ title: $t('Git output'), body: el('pre', { class: 'git-raw' }, err.detail), confirm: $t('Done'), cancel: null, wide: true }) } : null, { timeout: 9000 }); return false }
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
  const side = el('div', { class: 'git-side' }, l.only ? el('div', { class: 'git-all' }, el('span', {}, $t('Of {pop}', { pop: l.only.split('/').pop() })), el('span', { class: 'spacer' }), el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => { l.only = null; drawHistory(list) } }, $t('All changes'))) : null, commits)
  list.replaceChildren(el('div', { class: 'git-room' }, side, main))
  let first = true
  const more = async (skip) => {
    let r
    try { r = await git('history', l.rootId, l.rel, { skip, file: l.only || null }) } catch (err) { main.replaceChildren(el('p', { class: 'git-says' }, cleanError(err))); return }
    if (view.key !== key) return
    commits.querySelector('.git-more')?.remove()
    if (!r.commits.length && first) { list.replaceChildren(el('div', { class: 'git-room git-none' }, el('div', { class: 'empty' }, el('h2', {}, $t('No commits yet')), el('p', {}, $t('Each commit appears here with its author, date and changes.'))))); return }
    for (const c of r.commits) commits.append(el('li', { 'data-id': c.id }, el('button', { type: 'button', onclick: () => show(c) }, el('span', { class: 'git-subject' }, c.subject || $t('(no message)')), el('span', { class: 'git-by' }, `${c.name}, ${ago(c.at)}`), ...c.refs.map((x) => el('span', { class: 'git-ref' }, x)), c.here ? el('span', { class: 'git-ref here', title: $t('Not pushed yet') }, $t('Local only')) : null)))
    if (r.more) commits.append(el('li', { class: 'git-more' }, el('button', { type: 'button', onclick: (e) => { e.currentTarget.disabled = true; more(skip + r.commits.length) } }, $t('Show earlier commits'))))
    if (first && r.commits[0]) { first = false; show(r.commits.find((c) => c.id === l.commit) || r.commits[0]) }
  }
  const show = async (c) => {
    l.commit = c.id
    for (const li of commits.children) li.classList.toggle('on', li.dataset.id === c.id)
    const files = el('div', { class: 'git-stage' }, el('p', { class: 'git-says' }, $t('Checking…')))
    main.replaceChildren(el('header', { class: 'git-commit' }, el('h2', {}, c.subject), c.body ? el('p', {}, c.body) : null,
      el('p', { class: 'git-meta' }, `${c.name}, ${new Date(c.at).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })}`, el('button', { type: 'button', class: 'btn btn-quiet btn-small', title: $t('Copy commit ID'), onclick: () => { cp.copyText(c.id); toast($t('Commit ID copied')) } }, c.id.slice(0, 7)))), files)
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
      }), some.length > 300 ? el('p', { class: 'git-says' }, $t('and {someCount} more files', { someCount: some.length - 300 })) : '', all.length ? '' : el('p', { class: 'git-says' }, c.merge ? $t('This merge commit makes no other changes.') : $t('This commit doesn’t change any files.')))
    } catch (err) { files.replaceChildren(el('p', { class: 'git-says' }, cleanError(err))) }
  }
  more(0)
}

// ---- starting --------------------------------------------------------------------------------

export async function cloneDialog (open) {
  const url = await promptText({ title: $t('Clone a repository'), label: $t('Address'), placeholder: 'https://github.com/someone/something', confirm: $t('Choose location'), body: $t('Clone from GitHub, GitLab or any other Git host. You choose the folder, and it appears under On this computer.') })
  if (!url) return
  toast($t('Cloning…'), null, { timeout: 60000 })
  try { const root = await cp.gitClone(url); if (root) { toast($t('{name} cloned', { name: root.name })); open(root.id) } else toast($t('The merge was aborted.')) } catch (err) { toast(cleanError(err), null, { timeout: 9000 }) }
}

// The commits that changed one file (its path in the folder on screen).
export function historyEntry (l, rel, again) {
  const s = known.get(keyOf(l))?.state
  if (!s?.head) return null
  const inHere = l.rel ? rel.slice(l.rel.length + 1) : rel
  return { label: $t('File history'), hint: $t('Every commit that changed it'), icon: icons.branch, onSelect: () => { Object.assign(l, { room: 'history', only: [s.within, inHere].filter(Boolean).join('/'), commit: null }); again() } }
}

// For a folder's menu, when it isn't kept with Git yet.
export function startEntry (l, again) {
  const had = known.get(keyOf(l))
  if (!had || had.state) return null
  return { label: $t('Track with Git'), hint: $t('Each commit is a version you can return to'), icon: icons.branch, onSelect: async () => { if (await act(null, l, 'start', null, again)) { l.room = 'changes'; again() } } }
}
