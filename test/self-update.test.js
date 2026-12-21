// Installing a new version in place (apps/desktop/src/self-update.js, and
// updates.js downloading it in the background).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { Updates } from '../apps/desktop/src/updates.js'
import { installedAs, updateAssetName, installAfterQuit } from '../apps/desktop/src/self-update.js'
import { newReleaseKey, signManifest, sha256 } from '../apps/desktop/src/release-sign.js'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-self-'))
const until = async (fn, ms = 10000) => { const end = Date.now() + ms; while (!fn()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 50)) } }

test('what can replace itself, and with which file', () => {
  const apps = tmp()
  const app = path.join(apps, 'commonplace.app')
  fs.mkdirSync(app)
  assert.deepEqual(installedAs({ platform: 'darwin', execPath: `${app}/Contents/MacOS/commonplace` }), { kind: 'mac', app })
  assert.equal(installedAs({ platform: 'darwin', execPath: '/Volumes/commonplace/commonplace.app/Contents/MacOS/commonplace' }), null, 'run from the disk image')
  assert.equal(installedAs({ platform: 'darwin', execPath: '/private/var/folders/x/AppTranslocation/y/d/commonplace.app/Contents/MacOS/commonplace' }), null, 'translocated')
  assert.deepEqual(installedAs({ platform: 'win32', execPath: 'C:\\Users\\m\\AppData\\Local\\Programs\\commonplace\\commonplace.exe' }), { kind: 'win' })
  const image = path.join(tmp(), 'commonplace.AppImage')
  assert.deepEqual(installedAs({ platform: 'linux', env: { APPIMAGE: image } }), { kind: 'appimage', file: image })
  assert.equal(installedAs({ platform: 'linux', env: {} }), null, 'not an AppImage')
  assert.equal(installedAs({ platform: 'linux', env: { APPIMAGE: image }, packaged: false }), null, 'from source')
  assert.equal(updateAssetName('mac', 'arm64'), 'commonplace-mac-arm64.zip')
  assert.equal(updateAssetName('mac', 'x64'), 'commonplace-mac-x64.zip')
  assert.equal(updateAssetName('appimage'), 'commonplace-linux-x86_64.AppImage')
})

test('an AppImage is replaced once the app has quit', { skip: process.platform === 'win32' }, async () => {
  const dir = tmp()
  const image = path.join(dir, 'commonplace.AppImage')
  fs.writeFileSync(image, 'old', { mode: 0o755 })
  const fresh = path.join(tmp(), 'new.AppImage')
  fs.writeFileSync(fresh, 'new')
  const logDir = tmp()
  // (Stands in for commonplace, still quitting.)
  const app = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 700)'])
  installAfterQuit({ target: { kind: 'appimage', file: image }, file: fresh, pid: app.pid, logDir })
  await new Promise((resolve) => setTimeout(resolve, 300))
  assert.equal(fs.readFileSync(image, 'utf8'), 'old', 'not while it runs')
  await until(() => fs.existsSync(path.join(logDir, 'update-result.json')))
  assert.equal(fs.readFileSync(image, 'utf8'), 'new')
  assert.notEqual(fs.statSync(image).mode & 0o111, 0, 'runnable')
  assert.equal(JSON.parse(fs.readFileSync(path.join(logDir, 'update-result.json'), 'utf8')).ok, true)
})

test('a signed version downloads in the background and goes in on quit', async (t) => {
  const key = newReleaseKey()
  const name = updateAssetName('appimage')
  const good = crypto.randomBytes(4000)
  const other = crypto.randomBytes(4000)
  const { json, sig } = signManifest({ version: '0.5.0', commit: null, files: { [name]: sha256(good), 'commonplace-mac-arm64.dmg': sha256(other) } }, key.privateKey)
  const routes = {
    'releases/latest': { tag_name: 'v0.5.0', name: 'commonplace v0.5.0', html_url: 'https://x/rel', assets: [['release.json', json], ['release.json.sig', Buffer.from(sig)], [name, good]].map(([n, b]) => ({ name: n, browser_download_url: `https://dl/${n}`, size: b.length })) },
    'dl/release.json': json,
    'dl/release.json.sig': Buffer.from(sig),
    [`dl/${name}`]: good
  }
  const real = globalThis.fetch
  t.after(() => { globalThis.fetch = real })
  globalThis.fetch = async (url) => {
    const hit = Object.entries(routes).find(([suffix]) => url.endsWith(suffix))
    if (!hit) return new Response('no', { status: 404 })
    return Buffer.isBuffer(hit[1]) || hit[1] instanceof Uint8Array ? new Response(hit[1]) : Response.json(hit[1])
  }
  const dir = tmp()
  const image = path.join(dir, 'commonplace.AppImage')
  fs.writeFileSync(image, 'old', { mode: 0o755 })
  const logDir = tmp()
  let auto = true
  let seen = null
  const u = new Updates({ root: tmp(), version: '0.4.0', packaged: true, logDir, downloadDir: tmp(), onChange: (s) => { seen = s }, keys: [key.publicKey], installed: { kind: 'appimage', file: image }, autoInstall: () => auto })
  await u.check()
  assert.equal(seen.selfInstall, true)
  await until(() => seen.ready)
  assert.equal(seen.ready.version, '0.5.0')
  assert.deepEqual(fs.readFileSync(seen.ready.file), good)
  // Checking again keeps it ready rather than downloading it again.
  await u.check()
  assert.ok(u.state.ready)
  // Turned off: quitting doesn't install it.
  auto = false
  assert.equal(u.installOnQuit(), false)
  auto = true
  assert.equal(u.installOnQuit(), true, 'goes in once this process exits (as the test above shows)')
  assert.equal(u.installOnQuit(), false, 'only once')
})
