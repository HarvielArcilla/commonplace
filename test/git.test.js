// Git in folders on this computer, against real repositories.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { Git, findGit, readDiff } from '../apps/desktop/src/git.js'

const temp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cp-git-')))
const sh = (cwd, ...args) => execFileSync(findGit(), args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' } })
const put = (dir, rel, s) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), s) }
const skip = !findGit() || process.platform === 'win32'
async function made () {
  const dir = temp()
  const git = new Git()
  await git.start(dir)
  await git.setWho(dir, 'Ada', 'ada@x.example')
  put(dir, 'a.txt', 'one\ntwo\nthree\n'); put(dir, 'sub/b c.txt', 'b\n'); put(dir, '-odd.txt', 'x\n')
  await git.commit(dir, ['a.txt', 'sub/b c.txt', '-odd.txt'], 'First\n\nWith more to say')
  return { dir, git }
}

test('what changed, what to commit, and what was', { skip }, async () => {
  const { dir, git } = await made()
  assert.deepEqual((await git.state(dir)).changes, [])
  put(dir, 'a.txt', 'one\n2\nthree\nfour\n'); put(dir, 'new é.txt', 'n\n'); fs.unlinkSync(path.join(dir, 'sub/b c.txt')); put(dir, 'later.txt', 'l')
  sh(dir, 'add', 'later.txt')
  const s = await git.state(path.join(dir, 'sub'))
  assert.deepEqual([s.top, s.within, s.branch], [dir, 'sub', 'main'])
  assert.deepEqual(s.changes.map((c) => [c.path, c.what]).sort(), [['a.txt', 'changed'], ['later.txt', 'new'], ['new é.txt', 'new'], ['sub/b c.txt', 'gone']])
  const d = await git.diff(dir, 'a.txt')
  assert.deepEqual(d.hunks[0].lines, [[' ', 'one'], ['-', 'two'], ['+', '2'], [' ', 'three'], ['+', 'four']])
  assert.deepEqual((await git.diff(dir, 'new é.txt')).hunks[0].lines, [['+', 'n']])
  assert.equal(await git.lastCommitted(path.join(dir, 'sub'), 'b c.txt'), 'b\n')

  // Only what's chosen goes in; what a terminal had staged stays staged.
  const id = await git.commit(dir, ['a.txt', 'sub/b c.txt', 'new é.txt'], 'Second')
  assert.deepEqual((await git.state(dir)).changes, [{ path: 'later.txt', what: 'new' }])
  const { commits } = await git.history(dir)
  assert.deepEqual(commits.map((c) => [c.subject, c.body, c.name]), [['Second', '', 'Ada'], ['First', 'With more to say', 'Ada']])
  assert.deepEqual((await git.commitFiles(dir, id)).map((f) => [f.path, f.what]).sort(), [['a.txt', 'changed'], ['new é.txt', 'new'], ['sub/b c.txt', 'gone']])
  assert.equal((await git.diff(dir, 'a.txt', { commit: id })).hunks.length, 1)
  assert.deepEqual((await git.history(dir, { file: 'a.txt' })).commits.length, 2)
  await assert.rejects(git.diff(dir, '../x'), /isn’t in the folder|outside/)
  await assert.rejects(async () => git.commit(dir, ['.git/config'], 'x'), /This isn’t in the folder\./)
})

test('putting back keeps what was there in the Trash', { skip }, async () => {
  const { dir, git } = await made()
  put(dir, 'a.txt', 'gone wrong'); put(dir, 'extra.txt', 'extra')
  const trashed = []
  await git.putBack(dir, (await git.state(dir)).changes, async (at) => { trashed.push(fs.readFileSync(at, 'utf8')); fs.unlinkSync(at) })
  assert.deepEqual(trashed.sort(), ['extra', 'gone wrong'])
  assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'one\ntwo\nthree\n')
  assert.deepEqual((await git.state(dir)).changes, [])
})

test('branches, and pushing and pulling between two copies', { skip }, async () => {
  const { dir, git } = await made()
  const hub = path.join(temp(), 'hub.git')
  sh(dir, 'init', '--bare', '-b', 'main', hub)
  sh(dir, 'remote', 'add', 'origin', hub)
  await git.push(dir)
  const other = path.join(temp(), 'copy')
  sh(dir, 'clone', '-q', hub, other)
  await git.setWho(other, 'Bo', 'bo@x.example')
  put(other, 'a.txt', 'ONE\ntwo\nthree\n')
  await git.commit(other, ['a.txt'], 'Shout')
  assert.equal((await git.state(other)).ahead, 1)
  assert.equal((await git.history(other)).commits[0].here, true)
  await git.push(other)

  await git.switchTo(dir, 'try/it', { create: true })
  put(dir, 'a.txt', 'one\ntwo\nthree\nfour\n')
  await git.commit(dir, ['a.txt'], 'Four')
  await git.switchTo(dir, 'main')
  await git.fetch(dir)
  assert.equal((await git.state(dir)).behind, 1)
  await git.pull(dir)
  await git.merge(dir, 'try/it')
  assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'ONE\ntwo\nthree\nfour\n')
  assert.deepEqual((await git.branches(dir)).map((b) => b.name).sort(), ['main', 'try/it'])

  // Both change one line: it says so, and either side can be chosen.
  put(other, 'a.txt', 'EINS\ntwo\nthree\n'); await git.commit(other, ['a.txt'], 'German'); await assert.doesNotReject(git.push(other))
  put(dir, 'a.txt', 'UN\ntwo\nthree\nfour\n'); await git.commit(dir, ['a.txt'], 'French')
  await assert.rejects(git.push(dir), (e) => e.code === 'BEHIND')
  await assert.rejects(git.pull(dir), (e) => e.code === 'CONFLICT')
  const s = await git.state(dir)
  assert.deepEqual([s.merging, s.changes.map((c) => c.what)], [true, ['conflict']])
  put(dir, 'a.txt', 'UN\ntwo\nthree\nfour\n')
  await git.commit(dir, ['a.txt'], 'Both')
  await git.push(dir)
  assert.equal((await git.state(dir)).merging, false)
  await assert.rejects(git.switchTo(dir, '--detach'), /name/)
})

test('a folder’s own settings can’t make it run something', { skip }, async () => {
  const { dir, git } = await made()
  const proof = path.join(dir, 'ran')
  put(dir, '.git/hooks/pre-commit', `#!/bin/sh\ntouch "${proof}"\n`); fs.chmodSync(path.join(dir, '.git/hooks/pre-commit'), 0o755)
  sh(dir, 'config', 'core.fsmonitor', `touch "${proof}"`)
  put(dir, 'a.txt', 'changed\n')
  await git.state(dir)
  await git.commit(dir, ['a.txt'], 'Quietly')
  assert.equal(fs.existsSync(proof), false, 'neither the monitor nor the hook ran')
  assert.deepEqual(await git.hooks(dir), ['pre-commit'])
  put(dir, 'a.txt', 'again\n')
  await git.commit(dir, ['a.txt'], 'Checked', { hooks: true })
  assert.ok(fs.existsSync(proof), 'the hook runs when it’s asked for')
  sh(dir, 'config', 'filter.x.clean', `touch "${proof}"`)
  await assert.rejects(git.state(dir), (e) => e.code === 'RUNS' && /filter\.x\.clean/.test(e.message))
  await assert.rejects(git.clone('ext::sh -c touch% x', dir), /address/)
  await assert.rejects(git.clone('--upload-pack=x', dir), /address/)
  assert.equal(await git.state(temp()), null)
})

test('a very long diff is cut', () => {
  assert.equal(readDiff(`@@ -0,0 +1,9 @@\n${'+x\n'.repeat(9)}`, 5).big, true)
})
