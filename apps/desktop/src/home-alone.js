// The home server with nobody signed in to the computer: `commonplace --home
// <its folder> <where files are kept>`, started with the computer by the
// system (at-boot.js). Electron's own Node runs it, so it needs no screen.
//
// It's the same Drive, with no window. Mail, calendars, automations and AI
// tools wait for the app. Once someone opens that, this lets go and waits;
// when the app ends, it goes on.
//
// It opens the Drive with a copy of the storage key that's kept for this
// (KEY_FILE), since the keychain opens only when its owner signs in. Without
// that file there's nothing for it to do, and it ends for good.

import fs from 'node:fs'
import path from 'node:path'
import { choose, speak } from '@commonplace/words/start'
import { Turn } from './turn.js'

export const KEY_FILE = 'alone.key'
export const AGAIN = 75 // ends with this when it's to be started again, to wait
const QUIT_MS = 10e3

export function readKey (dir) {
  try {
    const key = Buffer.from(fs.readFileSync(path.join(dir, KEY_FILE), 'utf8'), 'base64')
    return key.length === 32 ? key : null
  } catch { return null }
}

// Resolves to what it ends with.
export async function run (dir, filesRoot, { version = null, locales = null } = {}) {
  if (!readKey(dir)) return 0
  const turn = new Turn(dir)
  await turn.take()
  const key = readKey(dir) // (taken away while it waited)
  if (!key) return 0

  let chosen = null
  try { chosen = JSON.parse(fs.readFileSync(path.join(dir, 'language.json'), 'utf8')).tag } catch {}
  if (locales) speak(choose(chosen, [Intl.DateTimeFormat().resolvedOptions().locale]), locales)
  // (Only now: until then it takes 35 MB.)
  const [{ Drive }, { APPS }, { privateNetwork }, { shownWhole }] = await Promise.all([import('@commonplace/drive'), import('@commonplace/server/apps'), import('@commonplace/server/run'), import('./viewable.js')])
  const drive = new Drive({ dataDir: dir, storageKey: key, filesRoot, shownWhole, apps: APPS, swarm: privateNetwork()?.() || {}, appVersion: version })
  drive.on('error', (err) => console.error('[commonplace]', err))
  drive.openFolders.shown = false

  return new Promise((resolve, reject) => {
    let ending = null
    const end = (code) => {
      ending ||= Promise.race([drive.stop().catch((err) => console.error('[commonplace]', err)), new Promise((resolve) => setTimeout(resolve, QUIT_MS))])
      return ending.then(() => turn.release()).then(() => resolve(code))
    }
    turn.onAsked(() => end(AGAIN))
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => end(0))
    // (Signed out elsewhere, or another computer does this now. The app
    // deals with the first when it's next opened.)
    drive.on('unlinked', () => end(0))
    drive.on('home', () => { if (!drive.isHome) end(0) })
    drive.start().then(() => { if (!drive.isHome) end(0) }, reject)
  })
}
