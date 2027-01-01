// What the window can ask about computers: linking another of mine, always-on
// ones, and what each may do (drive/parts/computers.js, always-on.js).

import { $t } from '@commonplace/words'
import { app } from 'electron'
import { newMeetingCode } from '@commonplace/core'
import { sendDrive, normalizeRecoveryKey, receiveDrive } from '@commonplace/drive'

export function registerComputers (handle, main) {
  let move = null // a Drive on its way to another computer
  let pairing = null // with an always-on computer, going on now

  // Linking another computer (both keep the Drive) or moving to it (this
  // one signs out once the other has everything).
  handle('move:start', (_e, { keep = false } = {}) => {
    if (move) move.abort()
    const code = newMeetingCode()
    const controller = new AbortController()
    move = controller
    const confirm = ({ name }, words) => main.askWords({ about: 'move', name, words, leaving: !keep }, controller.signal)
    sendDrive({ code, drive: main.drive, swarm: main.ownSwarm, confirm, signal: controller.signal, leaving: !keep, onStatus: (s) => main.send('move:status', s) })
      .then(async ({ count }) => {
        move = null
        if (keep) { main.send('move:status', { phase: 'linked', count }); return }
        await main.signOutAndWipe()
        main.send('move:status', { phase: 'signed-out', count })
      })
      .catch((err) => { if (move === controller) move = null; main.send('move:status', { phase: 'error', message: err.message }) })
    return code
  })
  handle('move:cancel', () => { move?.abort(); move = null })

  handle('devices:list', () => main.drive.devices())
  // Always-on computers (always-on.js): the ones I look after…
  handle('alwaysOn:list', () => main.drive.alwaysOn())
  handle('alwaysOn:pair', async (_e, code) => {
    pairing?.abort()
    const stop = pairing = new AbortController()
    try {
      return await main.drive.pairAlwaysOn(String(code), { swarm: main.ownSwarm, signal: stop.signal, confirm: ({ name, reads }, words) => main.askWords({ about: 'pair', name, words, reads }, stop.signal) })
    } finally { if (pairing === stop) pairing = null }
  })
  handle('alwaysOn:cancel', () => { pairing?.abort() })
  handle('alwaysOn:ask', (_e, key, op, args) => main.drive.askAlwaysOn(String(key), String(op), args || {}))
  handle('alwaysOn:forNew', (_e, key, on) => main.drive.setForNew(String(key), Boolean(on)))
  handle('alwaysOn:everything', (_e, key) => main.drive.keepEverything(String(key)))
  handle('alwaysOn:remove', (_e, key) => main.whenHere(() => main.drive.removeAlwaysOn(String(key))))
  handle('kept:set', (_e, docId, key, how) => main.whenHere(() => main.drive.setKept(String(docId), String(key), how || null)))
  // …and this one, as one.
  handle('here:state', () => ({ ...main.hereOn.state(), atLogin: main.staysOn.atLogin }))
  handle('here:set', (_e, patch) => main.hereOn.set(patch || {}))
  handle('here:atLogin', (_e, on) => main.staysOn.setAtLogin(on))
  handle('here:code', (_e, on) => (on ? main.hereOn.showCode() : main.hereOn.hideCode()))
  handle('here:forget', (_e, id) => main.hereOn.forgetPerson(id))
  handle('words:answer', (_e, id, yes) => main.words.answer(id, yes))
  handle('words:waiting', () => main.words.waiting())
  handle('devices:name', (_e, id, name) => main.drive.nameDevice(String(id), name))
  // (anyway: a lost one, with whatever only it had.)
  handle('devices:unlink', (_e, id, { anyway = false } = {}) => (anyway ? main.drive.removeComputer(id, { anyway }) : main.whenHere(() => main.drive.removeComputer(id))))
  handle('devices:onlyOn', (_e, id) => main.drive.onlyOn(id).length)
  // The home server (drive/parts/home.js).
  handle('home:state', async () => ({ ...main.drive.homeStatus(), homes: main.drive.homes(), atLogin: main.staysOn.atLogin, alone: await main.startsAlone.state() }))
  handle('home:set', async (_e, on) => {
    main.drive.setHomeServer(Boolean(on))
    if (!on && main.startsAlone.on) await main.startsAlone.set(false)
  })
  // (Also with nobody signed in to this computer.)
  handle('home:alone', async (_e, on) => { await main.startsAlone.set(Boolean(on)); main.updateTray() })
  // Protection (per-computer keys): see drive/parts/computers.js.
  handle('protection:get', () => ({ ...main.drive.protection(), backup: main.backups.status().on }))
  handle('protection:on', (_e, recoveryKey) => {
    const key = normalizeRecoveryKey(recoveryKey)
    if (!key || !main.backups.matches(key)) throw new Error($t('This recovery key doesn’t match your backup. Check it and try again.'))
    const r = main.drive.protect(key)
    main.backups.refresh() // the backup now carries the sealed account key
    return r
  })
  handle('protection:recover', (_e, recoveryKey) => {
    const key = normalizeRecoveryKey(recoveryKey)
    if (!key) throw new Error($t('A recovery key has 25 letters and numbers.'))
    return main.drive.recover(key)
  })
  handle('drive:signOut', async () => { await main.signOutAndWipe(); return true })
  handle('move:receive', async (_e, code) => {
    if (!main.drive.isEmpty) throw new Error($t('This computer already has files. A Drive can be transferred only to a computer with an empty Drive.'))
    const result = await receiveDrive({
      code,
      dataDir: app.getPath('userData'),
      isEmpty: () => main.drive.isEmpty,
      swarm: main.ownSwarm,
      deviceName: main.drive.device.name,
      onStatus: (s) => main.send('move:status', s),
      beforeInstall: () => (main.mail?.destroy(), main.drive.stop())
    })
    await main.startDrive()
    main.win?.webContents.reload()
    return result
  })
}
