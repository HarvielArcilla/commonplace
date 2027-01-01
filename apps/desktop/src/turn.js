// Whose turn it is with this computer's Drive. Two programs can open it: the
// app, and the home server that runs with nobody signed in (home-alone.js).
// Only one may at a time, or they'd spoil each other's files.
//
// Whoever has it listens at an address made from the folder (a pipe on
// Windows, a socket in the folder elsewhere), which the system takes back
// when a program ends, however it ends. The other waits at it, or asks for
// its turn. Node only.

import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

const PLEASE = 'please\n'
const PATIENCE_MS = 20e3 // for the other to close everything; then it's ended
const LONGEST = 100 // a socket's path, in bytes (macOS has 104)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export function addressFor (dir) {
  const name = crypto.createHash('sha256').update(path.resolve(dir)).digest('hex').slice(0, 24)
  if (process.platform === 'win32') return `\\\\.\\pipe\\commonplace-${name}`
  const inside = path.join(dir, 'turn.sock')
  return Buffer.byteLength(inside) <= LONGEST ? inside : path.join(os.homedir(), `.commonplace-${name}.sock`)
}

export class Turn {
  constructor (dir) {
    fs.mkdirSync(dir, { recursive: true })
    this.at = addressFor(dir)
    this.asked = null // () => a promise: everything's closed
    this.waiting = new Set()
  }

  // Resolves once it's ours. ask: the other is asked to let go, instead of
  // waiting until it ends.
  async take ({ ask = false } = {}) {
    while (!await this._listen()) {
      if (await this._wait(ask) === 'nobody') this._tidy()
      await sleep(50)
    }
  }

  // fn: closes everything; then the turn is given up.
  onAsked (fn) { this.asked = fn }

  async release () {
    for (const s of this.waiting) s.destroy()
    await new Promise((resolve) => (this.server ? this.server.close(resolve) : resolve()))
    this.server = null
  }

  _listen () {
    return new Promise((resolve, reject) => {
      const server = net.createServer((s) => {
        this.waiting.add(s)
        s.on('error', () => {})
        s.on('close', () => this.waiting.delete(s))
        s.write(`${process.pid}\n`)
        s.once('data', () => { const close = this.asked; this.asked = null; if (close) Promise.resolve().then(close).catch((err) => console.error('[commonplace]', err)).finally(() => this.release()) })
      })
      server.once('error', (err) => (err.code === 'EADDRINUSE' || err.code === 'EACCES' ? resolve(false) : reject(err)))
      server.listen(this.at, () => { server.unref(); this.server = server; resolve(true) })
    })
  }

  // Until the one who has it ends or lets go: 'done', or 'nobody' if there's no one.
  _wait (ask) {
    this.stale = fs.statSync(this.at, { throwIfNoEntry: false })?.ino
    return new Promise((resolve) => {
      let pid = null
      let timer = null
      const s = net.connect(this.at)
      s.on('connect', () => {
        if (!ask) return
        s.write(PLEASE)
        timer = setTimeout(() => { if (pid && pid !== process.pid) try { process.kill(pid) } catch {} }, PATIENCE_MS)
      })
      s.on('data', (d) => { pid ||= Number(String(d).trim()) || null })
      s.on('error', (err) => { if (['ECONNREFUSED', 'ENOENT'].includes(err.code)) resolve('nobody') })
      s.on('close', () => { clearTimeout(timer); resolve('done') })
    })
  }

  // A socket left by a program that was ended.
  _tidy () {
    if (process.platform === 'win32') return
    if (this.stale && fs.statSync(this.at, { throwIfNoEntry: false })?.ino === this.stale) fs.rmSync(this.at, { force: true })
  }
}
