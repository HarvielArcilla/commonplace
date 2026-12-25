// Git for folders on this computer, with the person's own Git and whatever
// it's signed in with. Nothing here is a second way to keep files: it runs
// the same commands someone would in a terminal, and shows what came back.
//
// A folder from somewhere else can carry settings that make Git run a
// program (a filter, a hook, an ssh command). So its own settings are read
// first, and one that names a program is left to a terminal; and hooks run
// only when someone's commit asks for them (`hooks`), never while looking.

import { $t } from '@commonplace/words'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'

const windows = process.platform === 'win32'
const MOST_OUT = 24 * 1024 * 1024
const LOOK_MS = 20e3
const NET_MS = 5 * 60e3
const MOST_CHANGES = 3000
const PAGE = 60
const NOWHERE = windows ? 'NUL' : '/dev/null'
const RUNS = /^(core\.(sshcommand|gitproxy|askpass|editor|pager|alternaterefscommand)|credential\..*|diff\.external|diff\..*\.(command|textconv)|filter\..*\.(clean|smudge|process)|merge\..*\.driver|gpg\.(.*\.)?program|remote\..*\.(uploadpack|receivepack|vcs|proxy)|protocol\..*|uploadpack\..*|submodule\..*\.update|sequence\.editor|url\..*)=/i
const LFS = /^filter\.lfs\.(clean|smudge|process|required)=(git-lfs (clean|smudge) -- %f|git-lfs filter-process|true)$/i

// Where Git is. (An app opened from the Dock isn't told what a terminal is;
// and a Mac's own /usr/bin/git only offers to install one until it's there.)
let found = null
export function findGit () {
  if (found && fs.existsSync(found)) return found
  const names = (process.env.PATH || '').split(path.delimiter).filter(Boolean).map((d) => path.join(d, windows ? 'git.exe' : 'git'))
  const usual = windows
    ? ['C:\\Program Files\\Git\\cmd\\git.exe', 'C:\\Program Files (x86)\\Git\\cmd\\git.exe', path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Git', 'cmd', 'git.exe')]
    : ['/opt/homebrew/bin/git', '/usr/local/bin/git', '/usr/bin/git']
  const real = (f) => { try { return fs.statSync(f).isFile() && !(process.platform === 'darwin' && f === '/usr/bin/git' && !fs.existsSync('/Library/Developer/CommandLineTools/usr/bin/git') && !fs.existsSync('/Applications/Xcode.app')) } catch { return false } }
  found = [...names, ...usual].find(real) || null
  return found
}

const problem = (message, code, more = {}) => Object.assign(new Error(message), { code, ...more })

// What Git said, as something to read.
function said (err, out) {
  const text = `${err}\n${out}`.trim()
  if (/Please tell me who you are|unable to auto-detect email|empty ident name/i.test(text)) return problem($t('Git has no identity set for you yet.'), 'WHO')
  if (/could not read Username|Authentication failed|terminal prompts disabled|Permission denied \(publickey|Host key verification failed/i.test(text)) return problem($t('Git couldn’t sign in to the remote. Sign in once from a terminal or with your Git host’s app. After that, it works here too.'), 'AUTH')
  if (/Could not resolve host|unable to access|Connection timed out|Network is unreachable/i.test(text)) return problem($t('The remote couldn’t be reached. Check your connection.'), 'NET')
  if (/\[rejected\]|non-fast-forward|fetch first/i.test(text)) return problem($t('The remote has newer commits. Pull first, then push.'), 'BEHIND')
  if (/would be overwritten by (checkout|merge)|Please commit your changes or stash/i.test(text)) return problem($t('This would overwrite your uncommitted changes. Commit them first.'), 'CHANGES')
  if (/CONFLICT|Automatic merge failed/i.test(text)) return problem($t('Some lines were changed in both versions. Resolve the marked conflicts in each file, then commit.'), 'CONFLICT')
  if (/index\.lock/.test(text)) return problem($t('Another program is using Git in this folder. Try again in a moment.'), 'BUSY')
  if (/dubious ownership/i.test(text)) return problem($t('This folder belongs to another user on this computer, so Git won’t work in it.'), 'OWNER')
  const line = text.split('\n').map((l) => l.replace(/^(fatal|error|warning|hint): /, '')).find((l) => l.trim() && !l.startsWith('hint'))
  return problem((line || $t('Git couldn’t do that.')).slice(0, 300), 'GIT', { detail: text.slice(0, 4000) })
}

export class Git {
  constructor () { this.busy = new Map() } // folder -> the change being made in it

  // Runs one command, and gives what it printed (raw: as bytes). look: only
  // reading (no locks, no hooks).
  run (dir, args, { input = null, raw = false, look = true, ms = LOOK_MS, ok = [0], hooks = false } = {}) {
    const git = findGit()
    if (!git) throw problem($t('Git isn’t installed on this computer. {isDarwin, select, true {Run “xcode-select --install” in Terminal, or get} other {Get}} it from git-scm.com.', { isDarwin: process.platform === 'darwin' }), 'NONE')
    const set = ['core.fsmonitor=false', 'core.quotepath=false', 'safe.bareRepository=explicit', 'color.ui=false', 'log.showSignature=false', ...(hooks ? [] : [`core.hooksPath=${NOWHERE}`]), ...(look ? ['diff.external=', 'core.untrackedCache=false'] : [])]
    const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true', GIT_PAGER: '', LC_ALL: 'C.UTF-8', LANGUAGE: 'C', GIT_ALLOW_PROTOCOL: 'https:http:ssh:git:file', ...(look ? { GIT_OPTIONAL_LOCKS: '0' } : {}) }
    for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[k]
    // (So a filter or a sign-in helper beside Git is found too.)
    env.PATH = [path.dirname(git), ...(windows ? [] : ['/opt/homebrew/bin', '/usr/local/bin']), env.PATH].filter(Boolean).join(path.delimiter)
    return new Promise((resolve, reject) => {
      const p = spawn(git, ['--no-pager', '--literal-pathspecs', ...set.flatMap((s) => ['-c', s]), ...args], { cwd: dir, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
      const out = []
      const err = []
      let size = 0
      let why = null
      const timer = setTimeout(() => { why = problem($t('Git took too long and was stopped.'), 'SLOW'); p.kill() }, ms)
      p.stdout.on('data', (b) => { size += b.length; if (size > MOST_OUT) { why = problem($t('There are too many changes to show.'), 'BIG'); p.kill() } else out.push(b) })
      p.stderr.on('data', (b) => { if (err.length < 200) err.push(b) })
      p.on('error', (e) => { clearTimeout(timer); reject(e) })
      p.on('close', (code) => {
        clearTimeout(timer)
        const [o, e] = [Buffer.concat(out), Buffer.concat(err).toString('utf8')]
        if (why) reject(why)
        else if (ok.includes(code)) resolve(raw ? o : o.toString('utf8'))
        else reject(said(e, o.toString('utf8')))
      })
      p.stdin.on('error', () => {})
      p.stdin.end(input ?? undefined)
    })
  }

  // The repository a folder is in: { top, within } (within: where the folder
  // is in it), or null. Refuses one whose own settings name a program.
  async repo (dir) {
    if (!findGit()) return null
    let top
    try { top = path.resolve((await this.run(dir, ['rev-parse', '--show-toplevel'])).trim()) } catch (err) { if (['GIT', 'OWNER'].includes(err.code)) return null; throw err }
    const own = (await this.run(top, ['config', '--local', '--includes', '--list', '-z'], { ok: [0, 1] })).split('\0').map((s) => s.replace('\n', '='))
    const runs = own.find((s) => RUNS.test(s) && !LFS.test(s) && !/^url\.[^=]*\.insteadof=/i.test(s) && !/^submodule\.[^=]*\.update=(checkout|merge|rebase|none)$/i.test(s) && !/^credential\.(.*\.)?(username|usehttppath)=/i.test(s))
    if (runs) throw problem($t('This folder’s Git settings specify a program to run ({split}), so commonplace doesn’t use Git here. If you trust it, use a terminal.', { split: runs.split('=')[0] }), 'RUNS')
    const real = fs.realpathSync(dir)
    return { top, within: path.relative(fs.realpathSync(top), real).split(path.sep).join('/') }
  }

  // Everything the window shows about where things stand.
  async state (dir) {
    const r = await this.repo(dir)
    if (!r) return null
    const out = (await this.run(r.top, ['status', '--porcelain=v2', '--branch', '--untracked-files=all', '--renames', '-z'])).split('\0')
    const s = { top: r.top, within: r.within, name: path.basename(r.top), branch: null, head: null, upstream: null, ahead: 0, behind: 0, changes: [], more: 0, merging: fs.existsSync(path.join(await this._gitDir(r.top), 'MERGE_HEAD')), remote: false }
    for (let i = 0; i < out.length; i++) {
      const l = out[i]
      if (!l) continue
      if (l.startsWith('# branch.head ')) { s.branch = l.slice(14); if (s.branch === '(detached)') s.branch = null } else if (l.startsWith('# branch.oid ')) s.head = /initial/.test(l) ? null : l.slice(13); else if (l.startsWith('# branch.upstream ')) s.upstream = l.slice(18); else if (l.startsWith('# branch.ab ')) { const m = /\+(\d+) -(\d+)/.exec(l); [s.ahead, s.behind] = [Number(m[1]), Number(m[2])] } else if (l[0] === '?') this._change(s, l.slice(2), 'new'); else if (l[0] === 'u') this._change(s, l.split(' ').slice(10).join(' '), 'conflict'); else if (l[0] === '1') { const f = l.split(' '); this._change(s, f.slice(8).join(' '), kindOf(f[1])) } else if (l[0] === '2') { const f = l.split(' '); this._change(s, f.slice(9).join(' '), 'renamed', out[++i]) }
    }
    s.remote = Boolean((await this.run(r.top, ['remote'])).trim())
    return s
  }

  _change (s, file, what, was = null) { if (s.changes.length < MOST_CHANGES) s.changes.push({ path: file, what, ...(was ? { was } : {}) }); else s.more++ }

  async _gitDir (top) { return path.resolve(top, (await this.run(top, ['rev-parse', '--git-dir'])).trim()) }

  // What changed in a file: since the last commit, or in one. As hunks:
  // { hunks: [{ from, lines: [[' ' | '+' | '-', text]] }], binary, big }.
  async diff (dir, file, { commit = null, was = null } = {}) {
    const { top } = await this._need(dir)
    const flags = ['--no-color', '--no-ext-diff', '--no-textconv', '-U3', '--find-renames']
    const paths = ['--', ...(was ? [was] : []), file]
    if (commit) return readDiff(await this.run(top, ['show', '--format=', '--first-parent', '-m', ...flags, sha(commit), ...paths]))
    const at = inside(top, file)
    const head = await this.run(top, ['rev-parse', '--verify', '-q', 'HEAD'], { ok: [0, 1] })
    const known = head.trim() && (await this.run(top, ['ls-files', '--', file])).trim()
    if (known || !fs.existsSync(at)) return readDiff(await this.run(top, ['diff', ...flags, ...(head.trim() ? ['HEAD'] : ['--cached']), ...paths]))
    return readDiff(await this.run(top, ['diff', '--no-index', ...flags, '--', NOWHERE, at], { ok: [0, 1] }))
  }

  // A file as it was at the last commit, for the marks beside its lines;
  // null when it's new or isn't text.
  async lastCommitted (dir, rel) {
    const r = await this.repo(dir).catch(() => null)
    if (!r) return null
    const file = [r.within, rel].filter(Boolean).join('/')
    try { const b = await this.run(r.top, ['cat-file', 'blob', `HEAD:${file}`], { raw: true }); return b.includes(0) || b.length > 4 * 1024 * 1024 ? null : b.toString('utf8') } catch { return null }
  }

  // The commits, newest first, a page at a time; of one file, if asked.
  async history (dir, { file = null, skip = 0, branch = null } = {}) {
    const { top } = await this._need(dir)
    const head = (await this.run(top, ['rev-parse', '--verify', '-q', branch ? this._name(branch) : 'HEAD'], { ok: [0, 1] })).trim()
    if (!head) return { commits: [], more: false }
    const out = await this.run(top, ['log', `--max-count=${PAGE + 1}`, `--skip=${Math.max(0, Number(skip) || 0)}`, '--format=%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%D%x1f%s%x1f%b%x1e', ...(file ? ['--follow'] : []), head, '--', ...(file ? [file] : [])])
    const commits = out.split('\x1e').map((s) => s.replace(/^\n/, '')).filter(Boolean).map((s) => { const [id, parents, name, email, at, refs, subject, body] = s.split('\x1f'); return { id, merge: parents.split(' ').length > 1, name, email, at: Number(at) * 1000, refs: refs ? refs.split(', ').map((x) => x.replace(/^HEAD -> /, '').replace(/^tag: /, '')).filter((x) => x !== 'HEAD' && !/\/HEAD$/.test(x)) : [], subject, body: body.trim().slice(0, 5000) } })
    const pushed = await this._notPushed(top)
    for (const c of commits) c.here = pushed.has(c.id)
    return { commits: commits.slice(0, PAGE), more: commits.length > PAGE }
  }

  async _notPushed (top) { try { return new Set((await this.run(top, ['rev-list', '--max-count=500', '@{upstream}..HEAD'])).split('\n')) } catch { return new Set() } }

  async commitFiles (dir, commit) {
    const { top } = await this._need(dir)
    const out = (await this.run(top, ['show', '--format=', '--name-status', '--find-renames', '--first-parent', '-m', '-z', sha(commit)])).split('\0')
    const files = []
    for (let i = 0; i + 1 < out.length && files.length < MOST_CHANGES;) {
      const k = out[i++].trim()
      if (!k) continue
      if (/^[RC]/.test(k)) files.push({ what: 'renamed', was: out[i++], path: out[i++] })
      else files.push({ what: k[0] === 'A' ? 'new' : k[0] === 'D' ? 'gone' : 'changed', path: out[i++] })
    }
    return files
  }

  async branches (dir) {
    const { top } = await this._need(dir)
    const out = await this.run(top, ['for-each-ref', '--sort=-committerdate', '--count=300', '--format=%(refname)%1f%(committerdate:unix)%1f%(HEAD)', 'refs/heads', 'refs/remotes'])
    const all = out.split('\n').filter(Boolean).map((l) => { const [ref, at, head] = l.split('\x1f'); return { name: ref.replace(/^refs\/(heads|remotes)\//, ''), remote: ref.startsWith('refs/remotes/'), at: Number(at) * 1000, on: head === '*' } }).filter((b) => !/\/HEAD$/.test(b.name))
    const mine = new Set(all.filter((b) => !b.remote).map((b) => b.name))
    return all.filter((b) => !b.remote || !mine.has(b.name.split('/').slice(1).join('/')))
  }

  // ---- changing things, one at a time in each repository --------------------------

  async _do (dir, fn) {
    const r = await this._need(dir)
    if (this.busy.has(r.top)) throw problem($t('Another Git operation is still running here.'), 'BUSY')
    const work = fn(r)
    this.busy.set(r.top, work)
    try { return await work } finally { this.busy.delete(r.top) }
  }

  async _need (dir) { const r = await this.repo(dir); if (!r) throw problem($t('This folder isn’t a Git repository.'), 'NOT'); return r }
  // (A name can't be taken for an option.)
  _name (name) { const s = String(name || '').trim(); if (!s || s.startsWith('-') || /[\s~^:?*[\\\u0000-\u001f]|\.\.|@\{|\/$|\.lock$/.test(s)) throw problem($t('A branch name can contain letters, digits, dashes and slashes.'), 'NAME'); return s }

  // Programs of the folder's own that a commit would run: [names].
  async hooks (dir) {
    const { top } = await this._need(dir)
    const at = path.resolve(top, (await this.run(top, ['rev-parse', '--git-path', 'hooks'], { hooks: true })).trim())
    return ['pre-commit', 'prepare-commit-msg', 'commit-msg', 'post-commit'].filter((n) => { try { const st = fs.statSync(path.join(at, n)); return st.isFile() && (windows || (st.mode & 0o111)) } catch { return false } })
  }

  // Commits just these files, as they are now; anything else, staged in a
  // terminal or not, stays as it is.
  commit (dir, files, message, { hooks = false } = {}) {
    if (!String(message || '').trim()) throw problem($t('Enter a commit message.'), 'WORDS')
    if (!files?.length) throw problem($t('Select at least one file to commit.'), 'WORDS')
    return this._do(dir, async ({ top }) => {
      for (const f of files) inside(top, f)
      const list = `${files.join('\0')}\0`
      const from = ['--pathspec-from-file=-', '--pathspec-file-nul']
      const merging = fs.existsSync(path.join(await this._gitDir(top), 'MERGE_HEAD'))
      await this.run(top, ['add', '-A', ...from], { look: false, input: list })
      await this.run(top, ['commit', '-m', String(message).trim(), ...(merging ? [] : ['--only', ...from])], { look: false, input: merging ? null : list, hooks, ms: NET_MS })
      return (await this.run(top, ['rev-parse', 'HEAD'])).trim()
    })
  }

  setWho (dir, name, email) {
    if (!String(name).trim() || !/^\S+@\S+$/.test(String(email).trim())) throw problem($t('Enter a name and an email address.'), 'WHO')
    return this._do(dir, async ({ top }) => { await this.run(top, ['config', 'user.name', String(name).trim()], { look: false }); await this.run(top, ['config', 'user.email', String(email).trim()], { look: false }) })
  }

  // Puts files back as they were at the last commit. trash(path) keeps what's
  // there now in the computer's Trash first, so nothing is lost for good.
  putBack (dir, changes, trash) {
    return this._do(dir, async ({ top }) => {
      for (const c of changes) {
        const at = inside(top, c.path)
        if (fs.existsSync(at)) await trash(at)
      }
      const known = changes.filter((c) => c.what !== 'new').flatMap((c) => [c.path, ...(c.was ? [c.was] : [])])
      if (!known.length) return
      const there = new Set((await this.run(top, ['ls-tree', '-r', '--name-only', '-z', 'HEAD'])).split('\0'))
      const [back, added] = [known.filter((p) => there.has(p)), known.filter((p) => !there.has(p))]
      if (added.length) await this.run(top, ['rm', '--cached', '-q', '--ignore-unmatch', '--', ...added], { look: false })
      if (back.length) await this.run(top, ['restore', '--source=HEAD', '--staged', '--worktree', '--pathspec-from-file=-', '--pathspec-file-nul'], { look: false, input: `${back.join('\0')}\0` })
    })
  }

  switchTo (dir, name, { create = false } = {}) {
    return this._do(dir, async ({ top }) => {
      const n = this._name(name)
      const remote = !create && (await this.run(top, ['rev-parse', '--verify', '-q', `refs/heads/${n}`], { ok: [0, 1] })).trim() === '' && (await this.run(top, ['rev-parse', '--verify', '-q', `refs/remotes/${n}`], { ok: [0, 1] })).trim()
      await this.run(top, remote ? ['switch', '--track', n] : ['switch', ...(create ? ['-c'] : []), n], { look: false, ms: NET_MS })
    })
  }

  merge (dir, name) { return this._do(dir, ({ top }) => this.run(top, ['merge', '--no-edit', this._name(name)], { look: false, ms: NET_MS })) }
  stopMerging (dir) { return this._do(dir, ({ top }) => this.run(top, ['merge', '--abort'], { look: false })) }

  fetch (dir) { return this._do(dir, ({ top }) => this.run(top, ['fetch', '--prune', '--quiet'], { look: false, ms: NET_MS })) }
  pull (dir) { return this._do(dir, ({ top }) => this.run(top, ['pull', '--no-rebase', '--no-edit', '--quiet'], { look: false, ms: NET_MS })) }
  push (dir) {
    return this._do(dir, async ({ top }) => {
      const branch = (await this.run(top, ['symbolic-ref', '--short', '-q', 'HEAD'], { ok: [0, 1] })).trim()
      if (!branch) throw problem($t('Create a branch first. You’re currently on a commit, not a branch.'), 'DETACHED')
      const upstream = await this.run(top, ['rev-parse', '--abbrev-ref', '@{upstream}']).catch(() => null)
      const remote = (await this.run(top, ['remote'])).split('\n')[0]
      await this.run(top, upstream ? ['push', '--quiet'] : ['push', '--quiet', '-u', remote, branch], { look: false, ms: NET_MS })
    })
  }

  // Starts keeping a folder with Git, or gets one from elsewhere.
  async start (dir) { await this.run(dir, ['init', '--quiet', '-b', 'main'], { look: false }) }
  async clone (url, into) {
    const u = String(url || '').trim()
    if (!/^(https?:\/\/|ssh:\/\/|git:\/\/)[^\s]+$/i.test(u) && !/^[\w.-]+@[\w.-]+:[^\s]+$/.test(u) && !/^[\w.-]+\/[\w.-]+$/.test(u)) throw problem($t('Paste its address: https://github.com/someone/something'), 'ADDRESS')
    const from = /^[\w.-]+\/[\w.-]+$/.test(u) ? `https://github.com/${u}.git` : u
    const name = from.replace(/\/+$/, '').split(/[/:]/).pop().replace(/\.git$/, '').replace(/[^\w.-]/g, '') || 'repository'
    const to = path.join(into, name)
    if (fs.existsSync(to)) throw problem($t('{name} already exists there.', { name }), 'THERE')
    await this.run(into, ['clone', '--quiet', '--', from, to], { look: false, ms: 30 * 60e3 })
    return to
  }
}

const kindOf = (xy) => (/A/.test(xy[0]) && xy[1] !== 'D' ? 'new' : /D/.test(xy) ? 'gone' : 'changed')
const sha = (s) => { if (!/^[0-9a-f]{7,64}$/.test(String(s))) throw problem($t('This isn’t a commit.'), 'NAME'); return String(s) }
function inside (top, file) {
  const at = path.resolve(top, String(file))
  if (at === top || !at.startsWith(top + path.sep) || path.relative(top, at).split(path.sep)[0] === '.git') throw problem($t('This isn’t in the folder.'), 'NAME')
  return at
}

// A unified diff, as hunks to draw. (Very long ones are cut.)
export function readDiff (text, most = 6000) {
  const hunks = []
  let binary = false
  let n = 0
  let hunk = null
  for (const l of text.split('\n')) {
    const at = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/.exec(l)
    if (at) { hunks.push(hunk = { old: Number(at[1]), now: Number(at[2]), about: at[3], lines: [] }); continue }
    if (/^Binary files |^GIT binary patch/.test(l)) binary = true
    if (/^diff --git /.test(l)) { hunk = null; continue }
    if (!hunk || !/^[ +\-\\]/.test(l)) continue
    if (l[0] === '\\') { hunk.lines.push(['\\', $t('No newline at end of file')]); continue }
    if (++n > most) return { hunks, binary, big: true }
    hunk.lines.push([l[0], l.slice(1).replace(/\r$/, '').slice(0, 2000)])
  }
  return { hunks, binary, big: false }
}
