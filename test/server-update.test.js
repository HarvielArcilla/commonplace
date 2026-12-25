// The server program on its own, replacing itself with a newer one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { update } from '../packages/server/src/update.js'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-server-update-'))
const program = (dir, says) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'commonplace-server'), `#!/bin/sh\necho ${says}\n`, { mode: 0o755 }) }

function published (version, { says = version, digest } = {}) {
  const dir = tmp()
  program(path.join(dir, 'commonplace-server'), says)
  execFileSync('tar', ['czf', path.join(dir, 'a.tar.gz'), '-C', dir, 'commonplace-server'])
  const bytes = fs.readFileSync(path.join(dir, 'a.tar.gz'))
  digest ??= `sha256:${createHash('sha256').update(bytes).digest('hex')}`
  const release = { tag_name: `v${version}`, assets: [{ name: 'commonplace-server-linux-x64.tar.gz', digest, browser_download_url: 'https://example.test/a' }] }
  return async (url) => new Response(url.endsWith('/latest') ? JSON.stringify(release) : bytes)
}

test('the server program replaces itself, only with what was published and starts', { skip: process.platform === 'win32' }, async () => {
  const parent = tmp()
  const home = path.join(parent, 'commonplace-server')
  program(home, '0.6.0')
  const now = () => execFileSync(path.join(home, 'commonplace-server'), { encoding: 'utf8' }).trim()
  const run = (get) => update({ version: '0.6.0', home, arch: 'x64', get, say: () => {} })

  assert.equal(await run(published('0.6.0')), null, 'nothing newer')
  assert.equal(await run(published('0.5.9')), null, 'never back')
  await assert.rejects(run(published('0.6.1', { digest: `sha256:${'0'.repeat(64)}` })), /The downloaded file doesn’t match the published/)
  await assert.rejects(run(published('0.6.1', { digest: '' })), /to verify and install\./)
  await assert.rejects(run(published('0.6.1', { says: 'broken' })), /doesn’t start/)
  assert.equal(now(), '0.6.0')
  assert.equal(await run(published('0.10.0')), '0.10.0')
  assert.equal(now(), '0.10.0')
  assert.deepEqual(fs.readdirSync(parent), ['commonplace-server'], 'nothing left behind')
})
