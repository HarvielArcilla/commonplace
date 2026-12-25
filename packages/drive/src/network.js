// This computer's network settings (Settings → Network), kept in
// network.json. They apply the next time commonplace starts.
//
//   bootstrap        extra DHT bootstrap nodes ('host:port'), such as one a
//                    group runs for itself
//   publicBootstrap  also use Hyperswarm's public bootstrap nodes
//   stun             STUN servers calls use to find a way through routers
//                    ('stun:host:port'). They learn your network address
//                    and nothing else; calls between computers on the same
//                    network need none.
//   relaysOnly       connect to nobody but relays, so the people I share
//                    files with don't see this computer's network address.
//                    (This one applies at once.)
//
// commonplace also remembers the DHT nodes it has seen (dht-nodes.json, see
// core/swarm.js), so the bootstrap nodes are only needed the first time.

import { $t } from '@commonplace/words'
import path from 'node:path'
import { PUBLIC_BOOTSTRAP, readSaved, writeSaved } from '@commonplace/core'

const MAX_NODES = 20
export const DEFAULT_STUN = ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302']
const STUN = /^stuns?:[0-9a-zA-Z.-]{1,253}(:\d{1,5})?$/
const NODE = /^(?:[0-9.]{7,15}@)?[0-9a-zA-Z.-]{1,253}:\d{1,5}$/

// 'host:port' lines -> { nodes, bad }
export function parseNodes (text) {
  const nodes = []
  const bad = []
  for (const raw of String(text || '').split(/[\s,]+/)) {
    const s = raw.trim()
    if (!s) continue
    const port = Number(s.split(':').pop())
    if (NODE.test(s) && port > 0 && port < 65536) { if (!nodes.includes(s)) nodes.push(s) } else bad.push(s)
  }
  return { nodes: nodes.slice(0, MAX_NODES), bad }
}

export class NetworkSettings {
  constructor (dataDir) {
    this.file = path.join(dataDir, 'network.json')
    this.nodesFile = path.join(dataDir, 'dht-nodes.json')
    this.values = { bootstrap: [], publicBootstrap: true, stun: [...DEFAULT_STUN], relaysOnly: false }
    const saved = readSaved(this.file)
    if (saved) {
      this.values.bootstrap = parseNodes((saved.bootstrap || []).join('\n')).nodes
      this.values.publicBootstrap = saved.publicBootstrap !== false || !this.values.bootstrap.length
      this.values.relaysOnly = saved.relaysOnly === true
      if (Array.isArray(saved.stun)) this.values.stun = saved.stun.filter((s) => STUN.test(s)).slice(0, MAX_NODES)
    }
  }

  get () { return { ...this.values, bootstrap: [...this.values.bootstrap], stun: [...this.values.stun] } }

  set ({ bootstrap, publicBootstrap, stun, relaysOnly } = {}) {
    const next = { ...this.values }
    if (bootstrap !== undefined) {
      const { nodes, bad } = parseNodes(Array.isArray(bootstrap) ? bootstrap.join('\n') : bootstrap)
      if (bad.length) throw new Error($t('Not a bootstrap address: {bad} (use host:port)', { bad: bad[0] }))
      next.bootstrap = nodes
    }
    if (publicBootstrap !== undefined) next.publicBootstrap = Boolean(publicBootstrap)
    if (relaysOnly !== undefined) next.relaysOnly = Boolean(relaysOnly)
    if (stun !== undefined) {
      const list = (Array.isArray(stun) ? stun : String(stun || '').split(/[\s,]+/)).map((s) => s.trim()).filter(Boolean)
      const bad = list.find((s) => !STUN.test(s))
      if (bad) throw new Error($t('Not a STUN server: {bad} (use stun:host:port)', { bad }))
      next.stun = [...new Set(list)].slice(0, MAX_NODES)
    }
    // Without the public nodes there must be some other way in.
    if (!next.publicBootstrap && !next.bootstrap.length) throw new Error($t('Add a bootstrap address before turning off the public ones.'))
    this.values = next
    writeSaved(this.file, this.values)
    return this.get()
  }

  // Options for the swarm transport.
  swarmOptions () {
    const { bootstrap, publicBootstrap } = this.values
    const opts = { nodesFile: this.nodesFile }
    if (bootstrap.length) opts.bootstrap = [...bootstrap, ...(publicBootstrap ? PUBLIC_BOOTSTRAP : [])]
    return opts
  }
}
