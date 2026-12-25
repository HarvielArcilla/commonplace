// Copying a whole Drive (your identity, folders and every file) from one
// computer to another, directly between the two, while both are online.
// Used both to link another computer (both keep the Drive and stay in sync)
// and to move to one (the old computer signs out afterwards).
//
// The two meet by a code (core/meeting.js): the old computer shows it, it's
// typed on the new one, and both show the same three words. Nothing leaves
// the old computer until the person at it has said they match, so a code
// that was seen by someone else gives nothing away. Then it sends
// everything, and the new one confirms it has written all of it to disk.
// Only then, when moving, does the old computer sign out and delete its
// copies.

import { $t } from '@commonplace/words'
import fs from 'node:fs'
import path from 'node:path'
import * as Y from 'yjs'
import { installIdentity, newDeviceKeys, FileStore, isDocId, offerMeeting, joinMeeting } from '@commonplace/core'

const EXPIRES_MS = 15 * 60 * 1000
const LOST = 'The connection to the other computer was lost before everything had arrived. Nothing was changed; try again.'

// Old computer: shows the code, asks confirm({ name }, words), sends the
// Drive, and resolves once the new computer has it all. Doesn't delete
// anything itself. `leaving`: this is a move, so this computer will sign out
// afterwards.
export async function sendDrive ({ code, drive, swarm = () => ({}), lan = true, confirm, onStatus = () => {}, signal, leaving = false }) {
  const link = await offerMeeting({
    code,
    swarm,
    lan,
    signal,
    expiresIn: EXPIRES_MS,
    mine: { kind: 'drive', name: drive.device.name },
    onMeet: (them, words) => them.kind === 'new' && confirm({ name: String(them.name || '').slice(0, 60) }, words)
  })
  try {
    return await new Promise((resolve, reject) => {
      signal?.addEventListener('abort', () => reject(new Error($t('Canceled.'))))
      link.closed.then(() => reject(new Error(LOST)))
      link.onMessage((msg) => {
        if (msg.type === 'ready') {
          if (!msg.empty) { link.send({ type: 'refused' }); reject(new Error($t('The other computer already has files, so it can’t receive this Drive.'))); return }
          onStatus({ phase: 'sending' })
          // With protection on, the new computer gets a place in my list of
          // computers instead of the account key.
          if (drive.identity.isProtected && msg.device) drive.identity.addDevice({ id: msg.device.id, enc: msg.device.enc, name: msg.device.name })
          const payload = drive.exportForMove({ leaving })
          link.send({ type: 'identity', identity: payload.identity })
          link.send({ type: 'index', index: payload.index })
          for (const doc of payload.docs) link.send({ type: 'doc', ...doc })
          link.send({ type: 'done', count: payload.docs.length })
        } else if (msg.type === 'received') {
          // Moving away: this computer leaves my list (the new one is in it).
          if (leaving && drive.identity.isProtected) drive.leaveList()
          onStatus({ phase: 'confirmed', count: msg.count })
          resolve({ count: msg.count })
        }
      })
    })
  } finally { link.close() }
}

// New computer: goes to the one showing the code, writes the Drive into
// dataDir, then tells the old computer it may sign out. dataDir must not
// hold a Drive yet. onStatus is told the words to show ('met').
export async function receiveDrive ({ code, dataDir, isEmpty, swarm = () => ({}), lan = true, onStatus = () => {}, beforeInstall = async () => {}, deviceName = undefined, signal }) {
  const link = await joinMeeting({
    code,
    swarm,
    lan,
    signal,
    expiresIn: 2 * 60e3,
    mine: { kind: 'new', name: deviceName },
    onMeet: async (them, words) => { if (them.kind !== 'drive') return false; onStatus({ phase: 'met', name: them.name, words }); return true }
  })
  const staging = path.join(dataDir, `.incoming-${Date.now()}`)
  const device = newDeviceKeys() // this computer's own keys for the Drive coming in
  try {
    return await new Promise((resolve, reject) => {
      let identity = null
      let index = null
      let installing = false
      const docs = []
      link.closed.then(() => { if (!installing) reject(new Error(LOST)) })
      link.onMessage(async (msg) => {
        try {
          if (msg.type === 'refused') throw new Error($t('This computer already has files, so it can’t receive another Drive.'))
          if (msg.type === 'identity') identity = msg.identity
          else if (msg.type === 'index') index = msg.index
          else if (msg.type === 'doc') {
            if (!isDocId(msg.docId)) return
            docs.push(msg.docId)
            new FileStore(path.join(staging, 'files')).importDoc(msg.docId, msg.files)
            onStatus({ phase: 'receiving', count: docs.length })
          } else if (msg.type === 'done') {
            if (!identity || !index || docs.length !== msg.count) throw new Error($t('The transfer was incomplete. Try again.'))
            installing = true
            await installStaged({ staging, dataDir, identity, index, device, beforeInstall })
            link.send({ type: 'received', count: docs.length })
            onStatus({ phase: 'done', count: docs.length })
            resolve({ count: docs.length, userId: identity.userId })
          }
        } catch (err) { reject(err) }
      })
      link.send({ type: 'ready', empty: isEmpty(), device: { id: device.id, enc: device.encPublic, name: deviceName } })
    })
  } finally {
    fs.rmSync(staging, { recursive: true, force: true })
    link.close()
  }
}

// Where a Drive moved or restored here leaves its index, for the Drive to
// take in when it starts.
export const HANDOVER_ID = 'drive-index'

// The last step of bringing a Drive here (from another computer or from a
// backup): the files are already in staging/files; write the identity and
// the index next to them, then swap everything into place.
export async function installStaged ({ staging, dataDir, identity, index, device = null, beforeInstall = async () => {} }) {
  const indexStore = new FileStore(path.join(staging, 'files'))
  const ydoc = new Y.Doc()
  Y.applyUpdate(ydoc, Buffer.from(index, 'base64'))
  indexStore.load(HANDOVER_ID, new Y.Doc())
  indexStore.compact(HANDOVER_ID, ydoc)
  installIdentity(staging, identity, device)
  await beforeInstall() // e.g. stop the running (empty) Drive
  fs.rmSync(path.join(dataDir, 'files'), { recursive: true, force: true })
  fs.renameSync(path.join(staging, 'files'), path.join(dataDir, 'files'))
  fs.renameSync(path.join(staging, 'identity.json'), path.join(dataDir, 'identity.json'))
  fs.rmSync(staging, { recursive: true, force: true })
}
