// Where AI tools connect: a socket only this person's programs on this
// computer can open (on Windows, a pipe), never the network. Each sends the
// key it was given, then speaks the Model Context Protocol, a line for each
// message. (bridge.cjs is what the AI's own app starts, to get here.)

import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { ABOUT } from './access.js'

const MOST_LINE = 8 * 1024 * 1024
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

export const socketPath = (dataDir) => (process.platform === 'win32'
  ? `\\\\.\\pipe\\commonplace-${createHash('sha256').update(dataDir).digest('hex').slice(0, 16)}`
  // (A socket's path can only be about a hundred letters long.)
  : Buffer.byteLength(path.join(dataDir, 'ai.sock')) < 100 ? path.join(dataDir, 'ai.sock') : path.join(process.env.XDG_RUNTIME_DIR || '/tmp', `commonplace-${createHash('sha256').update(dataDir).digest('hex').slice(0, 16)}.sock`))

export class AiServer {
  constructor ({ access, dataDir, version = '0' }) { Object.assign(this, { access, version, at: socketPath(dataDir), server: null, open: new Set() }) }

  // Listens while there's an AI to listen for.
  async keep (on) {
    if (Boolean(this.server) === on) return
    if (!on) { const s = this.server; this.server = null; for (const c of this.open) c.destroy(); await new Promise((resolve) => s.close(resolve)); return }
    if (process.platform !== 'win32') fs.rmSync(this.at, { force: true }) // (left from a crash)
    const server = net.createServer((c) => this._serve(c))
    this.server = server
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(this.at, resolve) })
    if (process.platform !== 'win32') fs.chmodSync(this.at, 0o600)
    server.on('error', () => {})
  }

  _serve (c) {
    this.open.add(c)
    let client = null
    let key = null
    let rest = ''
    c.setEncoding('utf8')
    c.on('error', () => {})
    c.on('close', () => { this.open.delete(c); if (client) this.access.joined(client, false) })
    const say = (m) => { if (!c.destroyed) c.write(`${JSON.stringify(m)}\n`) }
    c.on('data', (s) => {
      rest += s
      if (rest.length > MOST_LINE) { c.destroy(); return }
      for (let at; (at = rest.indexOf('\n')) >= 0;) {
        const line = rest.slice(0, at)
        rest = rest.slice(at + 1)
        if (!line.trim()) continue
        let m
        try { m = JSON.parse(line) } catch { say({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'That isn’t JSON.' } }); continue }
        if (!m || typeof m !== 'object') { say({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'That isn’t a request.' } }); continue }
        if (!client) {
          key = m.key
          client = this.access.who(key)
          if (!client) { say({ no: 'That key doesn’t work any more. Set it up again from commonplace, in Settings under AI tools.' }); c.end(); return }
          this.access.joined(client, true)
          say({ yes: true })
          continue
        }
        // (One that's been removed, or given a new key, stops at once.)
        if (!this.access.still(client, key)) { c.destroy(); return }
        for (const one of Array.isArray(m) ? m : [m]) this._answer(client, one || {}).then((r) => { if (r) say(r) }).catch(() => say({ jsonrpc: '2.0', id: one?.id ?? null, error: { code: -32603, message: 'That went wrong.' } }))
      }
    })
  }

  async _answer (client, { id, method, params }) {
    params = params && typeof params === 'object' ? params : {}
    if (id === undefined || id === null) return null // (a notification)
    const ok = (result) => ({ jsonrpc: '2.0', id, result })
    switch (method) {
      case 'initialize': return ok({ protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: 'commonplace', title: 'commonplace', version: this.version }, instructions: ABOUT })
      case 'ping': return ok({})
      case 'tools/list': return ok({ tools: this.access.tools() })
      case 'tools/call': {
        const { text, wrong } = await this.access.use(client.id, params.name, params.arguments || {})
        return ok({ content: [{ type: 'text', text }], ...(wrong ? { isError: true } : {}) })
      }
      default: return { jsonrpc: '2.0', id, error: { code: -32601, message: `commonplace doesn’t do ${method}.` } }
    }
  }
}
