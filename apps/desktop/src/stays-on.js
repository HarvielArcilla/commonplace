// While others count on this computer (it's my home server, or an always-on
// computer for others), commonplace stays: it runs on without a window, asks
// the system not to put the computer to sleep, and starts with it.

import { app, powerSaveBlocker } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

const HIDDEN = '--hidden' // started with the computer: no window

export class StaysOn {
  // read(), write(patch): the app's settings. counted(): whether it's counted on now.
  constructor ({ read, write, counted }) {
    Object.assign(this, { read, write, counted })
    this.awake = null
  }

  get on () { return Boolean(this.counted()) }
  get atLogin () { return this.read().startWithComputer !== false }
  setAtLogin (on) { this.write({ startWithComputer: Boolean(on) }); this.update() }

  // Whenever that may have changed.
  update () {
    const { on } = this
    if (on && this.awake == null) this.awake = powerSaveBlocker.start('prevent-app-suspension')
    if (!on && this.awake != null) { powerSaveBlocker.stop(this.awake); this.awake = null }
    startWithComputer(on && this.atLogin)
  }
}

export const startedHidden = () => process.argv.includes(HIDDEN) || (process.platform === 'darwin' && app.getLoginItemSettings().wasOpenedAtLogin)

// Quits, and opens again as someone would open it.
export function startAgain () {
  app.relaunch({ args: process.argv.slice(1).filter((a) => a !== HIDDEN), ...(process.env.APPIMAGE ? { execPath: process.env.APPIMAGE } : {}) })
  app.quit()
}

// Whether commonplace starts when the person signs in to their computer.
function startWithComputer (on) {
  if (!app.isPackaged) return
  if (process.platform !== 'linux') {
    if (app.getLoginItemSettings({ args: [HIDDEN] }).openAtLogin !== on) app.setLoginItemSettings({ openAtLogin: on, args: [HIDDEN] })
    return
  }
  const file = path.join(app.getPath('appData'), 'autostart', 'commonplace.desktop')
  if (!on) { fs.rmSync(file, { force: true }); return }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const program = process.env.APPIMAGE || process.execPath
  fs.writeFileSync(file, `[Desktop Entry]\nType=Application\nName=commonplace\nExec="${program.replace(/(["\\$\`])/g, '\\$1')}" ${HIDDEN}\nX-GNOME-Autostart-enabled=true\n`)
}
