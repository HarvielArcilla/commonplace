// Default transport: pure peer-to-peer over Hyperswarm.
//
// Peers find each other on a distributed hash table made of the users' own
// machines, punch through NATs with UDP hole punching, and talk over
// Noise-encrypted streams. No server of ours is involved. (A first-time node
// needs a few public bootstrap addresses to join the DHT, like any DHT.)
//
// To lean on those as little as possible, it remembers the DHT nodes it has
// seen (nodesFile) and starts from them next time, so once a computer has
// been online it can rejoin even if every bootstrap address is gone.

import { dropIfSilent } from './silent.js'
import fs from 'node:fs'
import { writeWhole } from './whole.js'
import Hyperswarm from 'hyperswarm'
import DHT from 'hyperdht'

const REMEMBER = 100 // nodes kept
const SAVE_MS = 10 * 60e3

export class SwarmTransport {
  // opts.isLonely(topicHex) -> true if that doc currently has no peers.
  // Lonely topics are re-looked-up periodically: two peers that join at
  // nearly the same moment can miss each other's announcements otherwise.
  // route(socket, remoteKeyHex): return true to take a connection for
  // something other than the sync engine (an always-on relay).
  // relaysOnly: meet nobody but relays (isRelay(keyHex)): files aren't
  // announced or looked up, and nobody else's connection is taken, so
  // nobody who has a file with me learns this computer's address.
  // nodesFile: where the DHT nodes seen are remembered between runs.
  // onRefresh(): called each time, to look anywhere else (look(topic)).
  constructor (engine, { isLonely = () => true, onRefresh = () => {}, refreshMs = 15000, route = () => false, isRelay = () => false, relaysOnly = false, nodesFile = null, ...swarmOpts } = {}) {
    this.engine = engine
    this.nodesFile = nodesFile
    this.relaysOnly = relaysOnly
    this.isRelay = isRelay
    const nodes = loadNodes(nodesFile)
    this.swarm = new Hyperswarm({ ...swarmOpts, firewall: (key) => !this.mayMeet(key.toString('hex')), ...(nodes.length && !swarmOpts.dht ? { nodes } : {}) })
    this.remembered = nodes.length
    this._saveTimer = nodesFile ? setInterval(() => this.saveNodes(), SAVE_MS) : null
    this._saveTimer?.unref?.()
    this.topics = new Map() // topic (hex) -> { discovery (null while it isn't looked for), client }
    this.looking = new Set() // topics looked up once, for a moment
    this.parted = new Map() // connection key -> whose it was: not met again (until they're let in)
    this.isLonely = isLonely
    this.onRefresh = onRefresh
    this._timer = setInterval(() => this.refreshLonely(), refreshMs)
    this._timer.unref?.()
    this.swarm.on('connection', (socket) => {
      socket.on('error', () => {})
      dropIfSilent(socket)
      const remote = socket.remotePublicKey?.toString('hex')
      if (!this.mayMeet(remote)) { socket.destroy(); return }
      if (route(socket, remote)) return
      engine.addConnection(socket, { remoteId: remote, localId: socket.publicKey?.toString('hex') })
    })
  }

  // Keeps a direct connection to one peer by its key (a relay).
  joinPeer (key) { this.swarm.joinPeer(key) }
  leavePeer (key) { this.swarm.leavePeer(key) }

  // client: false only waits to be found there.
  async join (topic, { client = true } = {}) {
    const key = topic.toString('hex')
    if (this.topics.has(key)) return
    this.topics.set(key, { discovery: null, client })
    if (!this.relaysOnly) await this._lookFor(key)
  }

  async _lookFor (key) {
    const t = this.topics.get(key)
    t.discovery = this.swarm.join(Buffer.from(key, 'hex'), { server: true, client: t.client })
    await t.discovery.flushed()
  }

  // Looks once for whoever's waiting under a topic, without waiting there.
  async look (topic, ms = 15000) {
    const key = topic.toString('hex')
    if (this.relaysOnly || this.topics.has(key) || this.looking.has(key) || this.closed) return
    this.looking.add(key)
    const discovery = this.swarm.join(topic, { server: false, client: true })
    await discovery.flushed().catch(() => {})
    const end = setTimeout(() => { this.looking.delete(key); if (!this.topics.has(key) && !this.closed) this.swarm.leave(topic).catch(() => {}) }, ms)
    end.unref?.()
  }

  // Someone taken out of all we shared: their computer isn't met again
  // under the key it has now (a new one each time the app starts), unless
  // they're let back in.
  part (keyHex, userId) { this.parted.set(keyHex, userId); this.swarm.peers.get(keyHex)?.ban(true) }
  letBack (userId) { for (const [k, u] of this.parted) if (u === userId) { this.parted.delete(k); this.swarm.peers.get(k)?.ban(false) } }

  mayMeet (keyHex) { return !this.parted.has(keyHex) && (!this.relaysOnly || this.isRelay(keyHex)) }

  async setRelaysOnly (on) {
    if (on === this.relaysOnly) return
    this.relaysOnly = on
    if (!on) {
      for (const peer of this.swarm.peers.values()) peer.ban(false) // (turned away meanwhile)
      await Promise.all([...this.topics.keys()].map((key) => this._lookFor(key)))
      return
    }
    for (const socket of [...this.swarm.connections]) if (!this.mayMeet(socket.remotePublicKey?.toString('hex'))) socket.destroy()
    await Promise.all([...this.topics].filter(([, t]) => t.discovery).map(([key, t]) => { t.discovery = null; return this.swarm.leave(Buffer.from(key, 'hex')) }))
  }

  async leave (topic) {
    const key = topic.toString('hex')
    const looking = this.topics.get(key)?.discovery
    this.topics.delete(key)
    if (looking) await this.swarm.leave(topic)
  }

  refreshLonely () {
    this.onRefresh()
    for (const [key, { discovery, client }] of this.topics) {
      if (discovery && client && this.isLonely(key)) discovery.refresh({ client: true, server: true }).catch(() => {})
    }
  }

  // Remembers the nodes the DHT knows now (if it knows any).
  saveNodes () {
    if (!this.nodesFile || this._forgot) return
    let nodes = []
    try { nodes = this.swarm.dht.toArray({ limit: REMEMBER }) } catch {}
    nodes = nodes.filter(validNode)
    if (!nodes.length) return
    try {
      writeWhole(this.nodesFile, JSON.stringify({ savedAt: Date.now(), nodes }), { sync: false })
      this.remembered = nodes.length
    } catch {}
  }

  forgetNodes () {
    try { fs.rmSync(this.nodesFile, { force: true }) } catch {}
    this.remembered = 0
    this._forgot = true // until the next start
  }

  get key () { return this.swarm.keyPair.publicKey.toString('hex') }
  isConnected (keyHex) { return [...this.swarm.connections].some((c) => c.remotePublicKey?.toString('hex') === keyHex) }

  get peerCount () {
    return this.swarm.connections.size
  }

  async destroy () {
    this.closed = true
    clearInterval(this._timer)
    clearInterval(this._saveTimer)
    this.saveNodes()
    await this.swarm.destroy()
  }
}

const validNode = (n) => n && typeof n.host === 'string' && /^[0-9a-zA-Z.:-]{1,253}$/.test(n.host) && Number.isInteger(n.port) && n.port > 0 && n.port < 65536

// A computer's address on the network, always the same for the same 32 bytes.
export const addressFrom = (seed) => DHT.keyPair(seed)

function loadNodes (file) {
  if (!file) return []
  try { return (JSON.parse(fs.readFileSync(file, 'utf8')).nodes || []).filter(validNode).slice(0, REMEMBER) } catch { return [] }
}

// Hyperswarm's public bootstrap nodes.
export { BOOTSTRAP_NODES as PUBLIC_BOOTSTRAP } from 'hyperdht/lib/constants.js'
