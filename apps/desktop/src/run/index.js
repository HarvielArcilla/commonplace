// Running a notebook's code, with the person's own Python, R or Octave, on their own
// computer. Each open notebook has a session for each language it uses: a
// program that keeps what earlier cells made, asked to run one cell after
// another. What a cell gives back is put together here the way Jupyter
// keeps it, and told to the window as it comes.
//
// Nothing here decides that code may run: that's asked for first (main.js).

import { $t } from '@commonplace/words'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { findLanguage } from './find.js'

export const LANGUAGES = { python: $t('Python'), r: 'R', octave: $t('Octave') }
// How each is started: its script here, what it's given besides, and where
// it's from. Those told to run a file get each cell as one (`cell`). Octave
// looks one letter past the end of a line before it acts on it (`more`).
const HOW = {
  python: { script: 'python.py', args: (file, mark) => ['-u', file, mark], from: 'python.org' },
  r: { script: 'r.R', args: (file, mark, dir) => ['--no-save', '--no-restore', file, mark, dir], cell: 'cell.R', from: 'r-project.org' },
  octave: { script: 'octave.m', args: (file, mark, dir) => ['--quiet', '--no-init-file', '--no-history', file, mark, dir], cell: 'cell.m', more: '\n', from: 'octave.org' }
}
const TELL_MS = 100
const MAX_TEXT = 1024 * 1024 // of what one cell prints
const MAX_CELL = 16 * 1024 * 1024 // of all it gives back
const STOP_MS = 5000
const STOPPED = $t('Stopped. Run the cells again to recreate their variables.')

const script = (name) => fs.readFileSync(new URL(import.meta.url.endsWith('.bundle.js') ? `./run/${name}` : `./${name}`, import.meta.url), 'utf8')

export class Runs {
  // tell(docId, { cells?, state? }) goes to the window; chosen(lang) is the
  // program picked in Settings, if one was.
  constructor ({ tell, chosen = () => null }) {
    this.tell = tell
    this.chosen = chosen
    this.sessions = new Map() // `${docId} ${lang}` -> Session
    this.found = new Map() // `${lang} ${dir}` -> what findLanguage said
    this.dir = null
  }

  get running () { return [...this.sessions.values()].some((s) => s.current) }

  // This run's own folder, for the scripts, code and pictures.
  _folder () {
    if (!this.dir) this.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'commonplace-run-'))
    return this.dir
  }

  async programs (lang, dir) {
    const key = `${lang} ${dir}`
    if (!this.found.has(key)) this.found.set(key, findLanguage(lang, dir))
    const list = await this.found.get(key)
    if (!list.length) this.found.delete(key) // (perhaps installed meanwhile)
    return list
  }

  async run (docId, { lang, dir, cellId, code }) {
    if (!LANGUAGES[lang]) throw new Error($t('Python, R and Octave run here, not {lang}.', { lang }))
    const key = `${docId} ${lang}`
    let s = this.sessions.get(key)
    if (!s || s.over) {
      s = new Session({ lang, dir, folder: this._folder(), tell: (what) => this.tell(docId, { lang, ...what }) })
      this.sessions.set(key, s)
      s.run(cellId, code)
      try {
        const list = await this.programs(lang, dir)
        const program = list.find((p) => p.file === this.chosen(lang)) || list[0]
        if (!program) throw Object.assign(new Error($t('{LANGUAGES} isn’t installed on this computer. Install it from {from}, then run this again.', { LANGUAGES: LANGUAGES[lang], from: HOW[lang].from })), { code: 'NONE' })
        if (!s.over) s.start(program)
      } catch (err) { s.end(err.message); throw err }
      return
    }
    s.run(cellId, code)
  }

  // Stops what's running and what's waiting; a second time, or if it won't,
  // the program itself (and with it what the cells had made).
  stop (docId) { for (const s of this._of(docId)) s.stop() }
  restart (docId) { for (const s of this._of(docId)) s.end(null) }
  _of (docId) { return [...this.sessions].filter(([k]) => k.startsWith(`${docId} `)).map(([, s]) => s) }

  state (docId) {
    return this._of(docId).filter((s) => !s.over).map((s) => ({ lang: s.lang, program: s.program, variables: s.variables, running: s.current?.id || null, waiting: s.queue.map((c) => c.id), cells: Object.fromEntries(s.untold) }))
  }

  // Closed: nothing goes on running unseen.
  close (docId) {
    for (const s of this._of(docId)) s.end(null)
    for (const k of [...this.sessions.keys()]) if (k.startsWith(`${docId} `)) this.sessions.delete(k)
  }

  destroy () {
    for (const s of this.sessions.values()) s.end(null)
    this.sessions.clear()
    if (this.dir) fs.rmSync(this.dir, { recursive: true, force: true })
  }
}

class Session {
  constructor ({ lang, dir, folder, tell }) {
    Object.assign(this, { lang, dir, tell, queue: [], current: null, child: null, ready: false, over: false, program: null, variables: [], untold: new Map(), timer: null })
    this.folder = fs.mkdtempSync(path.join(folder, `${lang}-`))
    this.mark = `\x1e${crypto.randomBytes(9).toString('base64')} `
  }

  start (program) {
    this.program = { file: program.file, version: program.version }
    const how = HOW[this.lang]
    const file = path.join(this.folder, how.script)
    fs.writeFileSync(file, script(path.basename(file)))
    const args = how.args(file, this.mark, this.folder)
    const cwd = this.dir && fs.existsSync(this.dir) ? this.dir : os.homedir()
    // (What's installed beside the program, git or a compiler say, is found too.)
    const env = { ...process.env, PATH: [path.dirname(program.file), process.env.PATH || '', ...(process.platform === 'darwin' ? ['/opt/homebrew/bin', '/usr/local/bin'] : [])].filter(Boolean).join(path.delimiter), PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' }
    delete env.ELECTRON_RUN_AS_NODE
    // (An app opened from the Dock isn't told how letters are written.)
    if (process.platform !== 'win32' && !/utf-?8/i.test(env.LC_ALL || env.LC_CTYPE || env.LANG || '')) { delete env.LC_ALL; env.LC_CTYPE = process.platform === 'darwin' ? 'en_US.UTF-8' : 'C.UTF-8' }
    const child = this.child = spawn(program.file, args, { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    child.stdin.on('error', () => {})
    let held = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => { held = this._read(held + chunk) })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (text) => this._print('stderr', text))
    child.on('error', (err) => this.end($t('{LANGUAGES} couldn’t be started: {message}', { LANGUAGES: LANGUAGES[this.lang], message: err.message })))
    child.on('close', () => { if (held) this._print('stdout', held); held = ''; this.end(this.over ? null : this.stopping ? STOPPED : $t('{language} stopped unexpectedly. Run the cells again to recreate their variables.', { language: LANGUAGES[this.lang] })) })
  }

  // What it says, and, around that, what other programs print.
  _read (s) {
    for (;;) {
      const i = s.indexOf(this.mark)
      if (i < 0) {
        // (The mark itself may be half here.)
        let keep = 0
        for (let n = Math.min(this.mark.length - 1, s.length); n; n--) if (this.mark.startsWith(s.slice(-n))) { keep = n; break }
        if (s.length > keep) this._print('stdout', s.slice(0, s.length - keep))
        return s.slice(s.length - keep)
      }
      if (i) this._print('stdout', s.slice(0, i))
      const end = s.indexOf('\n', i)
      if (end < 0) return s.slice(i)
      let msg = null
      try { msg = JSON.parse(s.slice(i + this.mark.length, end)) } catch {}
      if (msg) this._heard(msg)
      s = s.slice(end + 1)
    }
  }

  _heard (m) {
    const c = this.current
    if (m.what === 'ready') { this.ready = true; Object.assign(this.program, { version: m.version, ipython: m.ipython }); this._next(); return }
    if (!c) return
    if (m.what === 'start') { c.count = m.count; this._changed(c) }
    if (m.what === 'text') this._print(m.name, m.text)
    if (m.what === 'show' || m.what === 'result') {
      const out = { output_type: m.what === 'result' ? 'execute_result' : 'display_data', data: m.data, metadata: m.metadata || {}, ...(m.what === 'result' ? { execution_count: c.count } : {}) }
      // (One shown before, changed: a progress bar.)
      const was = m.id && c.shown.get(m.id)
      if (m.update) { if (was) Object.assign(was, out); this._changed(c); return }
      if (m.id) c.shown.set(m.id, out)
      this._add(c, out)
    }
    if (m.what === 'picture') {
      const file = path.join(this.folder, path.basename(m.file))
      try { this._add(c, { output_type: 'display_data', data: { 'image/png': fs.readFileSync(file).toString('base64') }, metadata: { 'image/png': { width: 700, height: 450 } } }) } catch {}
      fs.rm(file, { force: true }, () => {})
    }
    if (m.what === 'clear') { c.outputs = []; c.printed = 0; c.size = 0; if (!m.wait) this._changed(c) }
    if (m.what === 'error') this._add(c, { output_type: 'error', ename: m.name, evalue: m.value, traceback: m.trace })
    if (m.what === 'done') {
      this.variables = m.variables || []
      this.current = null
      clearTimeout(this.stopping)
      this.stopping = null
      // After something went wrong, what was waiting doesn't run.
      if (!m.ok) this.queue = []
      this._finish(c, m.ok)
      this._next()
    }
  }

  _print (name, text) {
    const c = this.current
    if (!c || !text || c.printed > MAX_TEXT) return
    c.printed += text.length
    if (c.printed > MAX_TEXT) text += '\n… and more, not kept.\n'
    const last = c.outputs.at(-1)
    if (last?.output_type === 'stream' && last.name === name) last.text += text
    else c.outputs.push({ output_type: 'stream', name, text })
    this._changed(c)
  }

  _add (c, out) {
    c.size += JSON.stringify(out).length
    c.outputs.push(c.size > MAX_CELL ? { output_type: 'stream', name: 'stderr', text: $t('The output is too large to keep in the notebook. Save it to a file instead.\n') } : out)
    this._changed(c)
  }

  // Told a moment later, with whatever else comes meanwhile.
  _changed (c) {
    this.untold.set(c.id, { outputs: c.outputs, count: c.count, running: true })
    this.timer ||= setTimeout(() => this._tell(), TELL_MS)
  }

  _finish (c, ok) {
    this.untold.set(c.id, { outputs: c.outputs.map(inLines), count: c.count, running: false, ok, ms: Date.now() - c.at })
    this._tell()
  }

  _tell () {
    clearTimeout(this.timer)
    this.timer = null
    const cells = Object.fromEntries(this.untold)
    this.untold.clear()
    this.tell({ cells, running: this.current?.id || null, waiting: this.queue.map((c) => c.id), variables: this.variables, program: this.program, over: this.over })
  }

  run (id, code) {
    if (this.current?.id === id || this.queue.some((c) => c.id === id)) return
    this.queue.push({ id, code, outputs: [], count: null, shown: new Map(), printed: 0, size: 0 })
    if (this.ready) this._next(); else this._tell()
  }

  _next () {
    if (this.current || !this.ready || this.over) return
    const c = this.queue.shift()
    if (!c) { this._tell(); return }
    this.current = c
    c.at = Date.now()
    if (HOW[this.lang].cell) {
      const file = path.join(this.folder, HOW[this.lang].cell)
      fs.writeFileSync(file, c.code)
      this.child.stdin.write(`run ${c.id.replace(/\s/g, '-')} ${file.replace(/\\/g, '/')}\n${HOW[this.lang].more || ''}`)
    } else this.child.stdin.write(`${JSON.stringify({ what: 'run', id: c.id, code: c.code })}\n`)
    this._tell()
  }

  stop () {
    this.queue = []
    if (!this.child || !this.current) { this._tell(); return }
    if (this.stopping) { this.end(STOPPED); return }
    // (Windows has no way to interrupt R or Octave from outside.)
    if (process.platform !== 'win32') this.child.kill('SIGINT')
    else if (this.lang === 'python') this.child.stdin.write(`${JSON.stringify({ what: 'stop' })}\n`)
    this.stopping = setTimeout(() => this.end($t('The program didn’t respond and was ended. Run the cells again to recreate their variables.')), STOP_MS)
    this._tell()
  }

  // Over, with a word on why under the cell that was running.
  end (why) {
    if (this.over) return
    this.over = true
    clearTimeout(this.stopping)
    const c = this.current || (why && this.queue[0]) || null
    this.current = null
    this.queue = []
    this.variables = []
    if (c) {
      if (why) c.outputs.push({ output_type: 'error', ename: $t('Stopped'), evalue: why, traceback: [] })
      c.at ||= Date.now()
      this._finish(c, false)
    } else this._tell()
    this.child?.kill('SIGKILL')
    fs.rm(this.folder, { recursive: true, force: true, maxRetries: 3 }, () => {})
  }
}

// Text as Jupyter saves it: a list of lines.
function inLines (o) {
  if (o.output_type === 'stream') return { ...o, text: o.text.split(/(?<=\n)/) }
  if (!o.data) return o
  return { ...o, data: Object.fromEntries(Object.entries(o.data).map(([k, v]) => [k, typeof v === 'string' && /^text\/|\+xml$/.test(k) ? v.split(/(?<=\n)/) : v])) }
}
