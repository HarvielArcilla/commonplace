// What an AI's own app starts to reach commonplace: it passes messages
// between that app and the commonplace that's open on this computer
// (ai/server.js), and says so plainly when it isn't open. It keeps nothing
// and has no access of its own.
//
//   <commonplace> ai-bridge.cjs <socket> <key>

const net = require('node:net')

const [at, key] = process.argv.slice(-2)
let link = null // the connection, or a promise of one
const asked = new Map() // id -> true: waiting for an answer
const hello = { protocolVersion: '2025-06-18', capabilities: { tools: { listChanged: true } }, serverInfo: { name: 'commonplace', version: '1' }, instructions: 'commonplace isn’t open on this computer right now. Ask for it to be opened, then try again.' }
const say = (m) => process.stdout.write(`${JSON.stringify(m)}\n`)
let wasShut = false

function connect () {
  link ||= new Promise((resolve, reject) => {
    const c = net.connect(at)
    let rest = ''
    let ready = false
    c.setEncoding('utf8')
    c.on('connect', () => c.write(`${JSON.stringify({ key })}\n`))
    c.on('data', (s) => {
      rest += s
      for (let i; (i = rest.indexOf('\n')) >= 0;) {
        const line = rest.slice(0, i)
        rest = rest.slice(i + 1)
        if (ready) { try { asked.delete(JSON.parse(line).id) } catch {} process.stdout.write(`${line}\n`); continue }
        const m = JSON.parse(line)
        if (m.no) { reject(new Error(m.no)); c.destroy(); return }
        ready = true
        resolve(c)
        if (wasShut) { wasShut = false; say({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' }) }
      }
    })
    c.on('error', () => reject(new Error('commonplace isn’t open on this computer. Open it, then try again.')))
    c.on('close', () => {
      link = null
      for (const id of asked.keys()) wrong(id, 'commonplace was closed before it finished.')
      asked.clear()
    })
  }).catch((err) => { link = null; throw err })
  return link
}

const wrong = (id, message) => say({ jsonrpc: '2.0', id, error: { code: -32000, message } })

async function pass (line) {
  let m
  try { m = JSON.parse(line) } catch { return }
  try {
    const c = await connect()
    if (m.id != null) asked.set(m.id, true)
    c.write(`${line}\n`)
  } catch (err) {
    wasShut = true
    if (m.id == null) return
    // (So the AI's app keeps it, and it works once commonplace is open.)
    if (m.method === 'initialize') say({ jsonrpc: '2.0', id: m.id, result: { ...hello, protocolVersion: m.params?.protocolVersion || hello.protocolVersion } })
    else if (m.method === 'tools/list') say({ jsonrpc: '2.0', id: m.id, result: { tools: [] } })
    else if (m.method === 'tools/call') say({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: err.message }], isError: true } })
    else wrong(m.id, err.message)
  }
}

let rest = ''
let queue = Promise.resolve()
process.stdin.setEncoding('utf8')
process.stdin.on('data', (s) => {
  rest += s
  for (let i; (i = rest.indexOf('\n')) >= 0;) { const line = rest.slice(0, i); rest = rest.slice(i + 1); if (line.trim()) queue = queue.then(() => pass(line)) }
})
process.stdin.on('end', () => { queue.then(() => setTimeout(() => process.exit(0), 50)) })
