// The language, for the window and its settings.

import path from 'node:path'
import fs from 'node:fs'
import { app, ipcMain } from 'electron'
import { language } from '@commonplace/words'
import { LANGUAGES } from '@commonplace/words/start'
import { writeWhole } from '@commonplace/core/whole'
import { startAgain } from '../stays-on.js'

// (Asked for by each window's preload script, before anything in it runs.)
ipcMain.on('words', (e) => { e.returnValue = language() })

export function registerLanguage (handle) {
  const file = path.join(app.getPath('userData'), 'language.json')
  const chosen = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')).tag || null } catch { return null } }
  // chosen: null goes by the computer's own.
  handle('language:get', () => ({ languages: LANGUAGES, chosen: chosen(), now: language().tag }))
  handle('language:set', (_e, tag) => writeWhole(file, JSON.stringify({ tag: LANGUAGES[tag] ? tag : null })))
  handle('language:restart', () => startAgain())
}
