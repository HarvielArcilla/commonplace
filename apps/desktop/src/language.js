// What start.js loads first: where this copy of commonplace keeps its things,
// and the language it speaks. main.js, and all it imports, come after.

import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { choose, speak } from '@commonplace/words/start'

// COMMONPLACE_PROFILE=bob lets you run a second, independent copy on the same
// computer (separate identity and files), which is handy for trying sync.
// Your files and identity stay in the folder earlier versions used
// ("Commonplace"), whatever the app is called now.
if (path.basename(app.getPath('userData')) === 'commonplace') app.setPath('userData', path.join(app.getPath('appData'), 'Commonplace'))
const profile = process.env.COMMONPLACE_PROFILE
if (profile) app.setPath('userData', `${app.getPath('userData')}-${profile.replace(/[^a-z0-9-]/gi, '')}`)

// The language chosen in Settings, if one was (ipc/language.js).
let chosen = null
try { chosen = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'language.json'), 'utf8')).tag } catch {}
const which = choose(process.env.COMMONPLACE_LANG || chosen, app.getPreferredSystemLanguages())
speak(which, path.join(import.meta.dirname, 'locales'))
// (And for what Chromium says itself: the parts of a date field, menus.)
if (which.tag !== 'en-XA') app.commandLine.appendSwitch('lang', which.locale)
