// `commonplace-server --update`: the newest release, put where this one is.
// What's downloaded has to match the SHA-256 GitHub gives for it, and has to
// start, before anything here is replaced.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { newerVersion } from '@commonplace/core/ids'

const LATEST = 'https://api.github.com/repos/HarvielArcilla/commonplace/releases/latest'

// Returns the version it's now, or null when this one is the newest.
export async function update ({ version, home, arch = process.arch, get = fetch, say = console.log }) {
  const ask = async (url) => { const res = await get(url, { headers: { 'User-Agent': 'commonplace' } }); if (!res.ok) throw new Error(`GitHub returned ${res.status}.`); return res }
  const release = await (await ask(LATEST)).json()
  const latest = String(release.tag_name).replace(/^v/, '')
  if (!newerVersion(latest, version)) { say(`You have the latest version, ${version}.`); return null }
  const name = `commonplace-server-linux-${arch}.tar.gz`
  const asset = release.assets?.find((a) => a.name === name)
  const want = /^sha256:([0-9a-f]{64})$/.exec(asset?.digest || '')?.[1]
  if (!want) throw new Error(`Version ${latest} has no ${name} to verify and install.`)
  say(`Downloading version ${latest}…`)
  const bytes = Buffer.from(await (await ask(asset.browser_download_url)).arrayBuffer())
  if (createHash('sha256').update(bytes).digest('hex') !== want) throw new Error('The downloaded file doesn’t match the published release, so nothing was changed.')

  // Beside it, so putting it in place is a rename.
  const next = fs.mkdtempSync(`${home}.next-`)
  const old = `${next}.old`
  try {
    fs.writeFileSync(path.join(next, 'it.tar.gz'), bytes)
    execFileSync('tar', ['xzf', path.join(next, 'it.tar.gz'), '-C', next])
    const fresh = path.join(next, 'commonplace-server')
    const says = execFileSync(path.join(fresh, 'commonplace-server'), ['--version'], { encoding: 'utf8' }).trim()
    if (says !== latest) throw new Error('The new version doesn’t start on this computer, so nothing was changed.')
    fs.renameSync(home, old)
    try { fs.renameSync(fresh, home) } catch (err) { fs.renameSync(old, home); throw err }
  } finally {
    for (const dir of [next, old]) fs.rmSync(dir, { recursive: true, force: true })
  }
  say(`Version ${latest} is installed.`)
  return latest
}
