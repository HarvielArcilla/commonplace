// The way back in, left on always-on computers: what makes a new computer
// yours again, sealed under your recovery key, where that key alone finds it.
//
// Three things come from the key, and none gives away another: the topic an
// always-on computer waits under, the box it's in there, and what it's sealed
// with. The always-on computer is told the first two and never the key, so
// it can't open what it holds; and nobody can look for it without the key,
// which is made for you (about 125 bits) and can't be guessed.

import crypto from 'node:crypto'
import Hyperswarm from 'hyperswarm'
import { seal, open } from './crypto.js'
import { boxKeys, encodeMsg, messageReader } from './relay-protocol.js'

const LOOK_AGAIN_MS = 3000
const SETTLE_MS = 1500 // once one's found, for a newer one elsewhere

export function safeKeys (recoveryKey) {
  const from = (what) => Buffer.from(crypto.hkdfSync('sha256', recoveryKey, 'commonplace/v1/safe', what, 32))
  return { topic: from('topic').toString('hex'), box: boxKeys(from('box')).box, enc: from('seal').toString('base64') }
}

// When it was made goes in with it, so the newest of several is taken.
export function sealSafe (keys, bytes, at = Date.now()) {
  const head = Buffer.alloc(8)
  head.writeDoubleBE(at)
  return seal(Buffer.from(keys.enc, 'base64'), Buffer.concat([head, bytes]))
}

export function openSafe (keys, sealed) {
  const plain = open(Buffer.from(keys.enc, 'base64'), sealed)
  return plain && plain.length >= 8 ? { at: plain.readDoubleBE(0), bytes: plain.subarray(8) } : null
}

// Looks for it on the network. Resolves to { at, bytes }, the newest found,
// or null if there was none in time.
export async function findSafe (recoveryKey, { swarm = {}, ms = 45000, signal = null } = {}) {
  const keys = safeKeys(recoveryKey)
  const net = new Hyperswarm(swarm)
  let best = null
  let done
  const over = new Promise((resolve) => { done = resolve })
  net.on('connection', (socket) => {
    socket.on('error', () => {})
    const reader = messageReader((head, payload) => {
      if (head.t !== 'blob' || head.box !== keys.box) return
      const found = openSafe(keys, Buffer.from(payload))
      if (!found || (best && best.at >= found.at)) return
      if (!best) setTimeout(done, SETTLE_MS)
      best = { at: found.at, bytes: Buffer.from(found.bytes) }
    })
    socket.on('data', (b) => { try { reader.push(b) } catch { socket.destroy() } })
    socket.write(encodeMsg({ t: 'get', box: keys.box, after: 0 }))
  })
  const looking = net.join(Buffer.from(keys.topic, 'hex'), { server: false, client: true })
  const again = setInterval(() => looking.refresh({ client: true, server: false }).catch(() => {}), LOOK_AGAIN_MS)
  const end = setTimeout(done, ms)
  signal?.addEventListener('abort', done)
  try { await over } finally { clearInterval(again); clearTimeout(end); await net.destroy() }
  return best
}
