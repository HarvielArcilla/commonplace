// Why two computers aren't connected, found out rather than guessed: whether
// this one reaches the network at all, what kind of network it's on, and,
// for a file, whether computers that have it are there and can be reached.
//
// Nothing is asked of anyone the app doesn't ask already: the DHT nodes it
// uses to find people, and the computers it would connect to anyway.

import dns from 'node:dns/promises'
import os from 'node:os'

const PINGS = 6
const PING_MS = 4000
const LOOK_MS = 8000
const REACH_MS = 12000
const MOST = 6 // computers tried for one file

const within = (promise, ms, otherwise) => {
  let timer
  return Promise.race([promise.catch(() => otherwise), new Promise((resolve) => { timer = setTimeout(() => resolve(otherwise), ms) })]).finally(() => clearTimeout(timer))
}

// Whether this computer is on any network (its own aside).
const plugged = () => Object.values(os.networkInterfaces()).flat().some((i) => i && !i.internal && !/^(169\.254\.|fe80:)/i.test(i.address))

// { state, answered, asked, ms }. state:
//   'offline'   not on a network, or on one without internet
//   'blocked'   the internet's there, but not the kind of traffic (UDP) that
//               finds and connects people
//   'strict'    works, but each connection leaves from a different port, so
//               somebody on another such network can't be reached directly
//   'good'
export async function checkNetwork (dht, { resolve = (name) => dns.lookup(name) } = {}) {
  if (!plugged()) return { state: 'offline', answered: 0, asked: 0, ms: null }
  const known = [...dht.bootstrapNodes.filter((n) => n.host), ...dht.toArray({ limit: PINGS })]
  const nodes = [...new Map(known.map((n) => [`${n.host}:${n.port}`, n])).values()].slice(0, PINGS)
  const times = await Promise.all(nodes.map((n) => { const at = Date.now(); return within(dht.ping(n).then(() => Date.now() - at), PING_MS, null) }))
  const back = times.filter((t) => t != null).sort((a, b) => a - b)
  const out = { answered: back.length, asked: nodes.length, ms: back[Math.floor(back.length / 2)] ?? null }
  if (!back.length) {
    // (Only the name of an address the app uses is looked up.)
    const there = await within(resolve('node1.hyperdht.org').then(() => true), PING_MS, false)
    return { state: there ? 'blocked' : 'offline', ...out }
  }
  return { state: dht.firewalled && dht.randomized ? 'strict' : 'good', ...out }
}

const GONE = new Set(['PEER_NOT_FOUND', 'PEER_CONNECTION_FAILED', 'HANDSHAKE_UNFINISHED'])

// The computers waiting under these topics, and what comes of trying to
// reach each: { found, connected, reached, away, unreachable }.
//   away         listed, but not answering: turned off or offline since
//   unreachable  there, but the two networks won't let them connect
export async function checkTopics (dht, topics, { mine, isConnected, mayMeet = () => true }) {
  const keys = new Set()
  await Promise.all(topics.map((topic) => within((async () => {
    for await (const reply of dht.lookup(topic)) for (const p of reply.peers) keys.add(p.publicKey.toString('hex'))
  })(), LOOK_MS, null)))
  keys.delete(mine)
  const all = [...keys].filter(mayMeet)
  const out = { found: all.length, connected: 0, reached: 0, away: 0, unreachable: 0 }
  const rest = all.filter((k) => { if (!isConnected(k)) return true; out.connected++; return false }).slice(0, MOST)
  for (const how of await Promise.all(rest.map((k) => reach(dht, k)))) out[how]++
  return out
}

function reach (dht, key) {
  return new Promise((resolve) => {
    const socket = dht.connect(Buffer.from(key, 'hex'))
    // (Not finished in time: it answered the DHT, and nothing came of it.)
    const timer = setTimeout(() => done('unreachable'), REACH_MS)
    const done = (how) => { clearTimeout(timer); resolve(how); socket.destroy() }
    socket.on('open', () => done('reached'))
    socket.on('error', (err) => done(GONE.has(err.code) ? 'away' : 'unreachable'))
    socket.on('close', () => done('away'))
  })
}
