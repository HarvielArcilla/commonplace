// Typesetting LaTeX with the TeX that's on this computer (Tectonic, or
// latexmk with pdfLaTeX or XeLaTeX), into a folder of our own, so nothing
// is left beside the document. TeX is kept from running other programs
// (no shell escape, no latexmkrc) and LuaLaTeX, whose documents are
// programs, isn't used.

import { $t } from '@commonplace/words'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { readLog } from './log.js'
import { readSync, toLine, toPlace } from './synctex.js'

const windows = process.platform === 'win32'
const LIMIT_MS = 120000
const inFolder = (dir) => { try { return fs.readdirSync(dir).sort().reverse().map((n) => path.join(dir, n)) } catch { return [] } }

// The folders TeX is usually in: an app opened from the Dock or the Start
// menu isn't told.
const places = () => [
  ...(process.env.PATH || '').split(path.delimiter),
  ...(windows
    ? [path.join(process.env.LOCALAPPDATA || '', 'Programs', 'MiKTeX', 'miktex', 'bin', 'x64'), 'C:\\Program Files\\MiKTeX\\miktex\\bin\\x64', ...inFolder('C:\\texlive').map((d) => path.join(d, 'bin', 'windows'))]
    : ['/Library/TeX/texbin', '/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.cargo/bin'), path.join(os.homedir(), '.local/bin'), ...inFolder('/usr/local/texlive').flatMap((d) => inFolder(path.join(d, 'bin')))])
].filter(Boolean)
const find = (name) => places().map((d) => path.join(d, windows ? `${name}.exe` : name)).find((f) => { try { return fs.statSync(f).isFile() } catch { return false } }) || null

// Which document to typeset: this one, or the one it's a part of, named in
// its first lines (% !TEX root = ../thesis.tex) or found beside it.
export function rootOf (file, text) {
  const named = /^%\s*!\s*TEX\s+root\s*=\s*(.+?)\s*$/im.exec(text.slice(0, 2000))?.[1]
  if (named) { const f = path.resolve(path.dirname(file), named); if (fs.existsSync(f)) return f }
  if (/\\documentclass|\\documentstyle/.test(text.replace(/(?<!\\)%.*$/gm, ''))) return file
  const me = path.basename(file, path.extname(file))
  for (const dir of [path.dirname(file), path.dirname(path.dirname(file))]) {
    for (const f of inFolder(dir).filter((x) => /\.tex$/i.test(x)).slice(0, 60)) {
      let s
      try { s = fs.readFileSync(f, 'utf8') } catch { continue }
      if (/\\documentclass/.test(s) && [...s.matchAll(/\\(?:input|include|subfile|import\{[^}]*\})\s*\{([^}]+)\}/g)].some((m) => path.basename(m[1], '.tex') === me)) return f
    }
  }
  return file
}

function run (file, args, { cwd, env, signal }) {
  return new Promise((resolve) => {
    const child = spawn(file, args, { cwd, env: { ...process.env, ...env, PATH: [path.dirname(file), process.env.PATH].join(path.delimiter) }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], detached: !windows })
    let said = ''
    const hear = (d) => { if (said.length < 4e6) said += d }
    child.stdout.on('data', hear)
    child.stderr.on('data', hear)
    // (latexmk's own TeX goes with it.)
    const end = () => { try { if (windows) spawn('taskkill', ['/pid', String(child.pid), '/t', '/f']); else process.kill(-child.pid, 'SIGKILL') } catch {} }
    const timer = setTimeout(() => { said += '\n! This took too long, so it was stopped.\n'; end() }, LIMIT_MS)
    signal.addEventListener('abort', end, { once: true })
    child.on('error', (err) => { clearTimeout(timer); resolve({ code: 1, said: err.message }) })
    child.on('close', (code) => { clearTimeout(timer); signal.removeEventListener('abort', end); resolve({ code, said }) })
  })
}

export class Typesetter {
  constructor () { this.jobs = new Map(); this.dir = null } // docId -> { out, root, sync, stop }

  // text: the document as it is now (used when it has no file of its own).
  // Gives { pdf, mistakes, warnings, with }; pdf null when there's none.
  async typeset (docId, { file = null, text, name = 'document.tex' }) {
    this.dir ||= fs.mkdtempSync(path.join(os.tmpdir(), 'commonplace-tex-'))
    const job = this.jobs.get(docId) || { out: fs.mkdtempSync(path.join(this.dir, 'job-')) }
    this.jobs.set(docId, job)
    job.stop?.abort()
    const stop = job.stop = new AbortController()
    if (!file) { file = path.join(job.out, name.replace(/[^\w.-]+/g, '-').replace(/^[-.]+/, '') || 'document.tex'); fs.writeFileSync(file, text) }
    const root = rootOf(file, text)
    const cwd = path.dirname(root)
    const said = root === file ? text : fs.readFileSync(root, 'utf8')
    const asked = /^%\s*!\s*TEX\s+(?:TS-)?program\s*=\s*(\S+)/im.exec(said.slice(0, 2000))?.[1]?.toLowerCase()
    if (asked === 'lualatex' || asked === 'luatex') throw new Error($t('This document requires LuaLaTeX, which can run programs, so it isn’t typeset here.'))
    const xe = asked ? /^xe/.test(asked) : /\\usepackage(\[[^\]]*\])?\{[^}]*\b(fontspec|unicode-math|polyglossia|xeCJK|ctex)\b/.test(said)
    const base = path.basename(root).replace(/\.[^.]+$/, '')
    const [latexmk, engine, tectonic] = [find('latexmk'), find(xe ? 'xelatex' : 'pdflatex'), find('tectonic')]
    const env = { openout_any: 'p', shell_escape: 'f', BIBINPUTS: `.${path.delimiter}${cwd}${path.delimiter}`, BSTINPUTS: `.${path.delimiter}${cwd}${path.delimiter}`, TEXINPUTS: `.${path.delimiter}${cwd}${path.delimiter}`, max_print_line: '1000' }
    // (\include writes beside each part: their folders have to be there.)
    for (const m of said.matchAll(/\\include\s*\{([^}]+)\}/g)) { const d = path.join(job.out, path.dirname(m[1])); if (path.relative(job.out, d) && !path.relative(job.out, d).startsWith('..')) fs.mkdirSync(d, { recursive: true }) }
    const flags = ['-interaction=nonstopmode', '-file-line-error', '-synctex=1', '-no-shell-escape']
    const pdf = path.join(job.out, `${base}.pdf`)
    const before = fs.existsSync(pdf) ? fs.statSync(pdf).mtimeMs : 0
    let r
    let by
    if (engine && latexmk) {
      by = xe ? 'XeLaTeX' : 'pdfLaTeX'
      r = await run(latexmk, ['-norc', xe ? '-xelatex' : '-pdf', ...flags, '-f', `-outdir=${job.out}`, root], { cwd, env, signal: stop.signal })
    } else if (tectonic) {
      by = 'Tectonic'
      r = await run(tectonic, ['-X', 'compile', '--untrusted', '--synctex', '--keep-logs', '--outdir', job.out, root], { cwd, env, signal: stop.signal })
    } else if (engine) {
      by = xe ? 'XeLaTeX' : 'pdfLaTeX'
      const once = () => run(engine, [...flags, `-output-directory=${job.out}`, root], { cwd, env, signal: stop.signal })
      r = await once()
      const aux = (() => { try { return fs.readFileSync(path.join(job.out, `${base}.aux`), 'utf8') } catch { return '' } })()
      if (/\\bibdata/.test(aux) && find('bibtex')) await run(find('bibtex'), [base], { cwd: job.out, env, signal: stop.signal })
      for (let n = 0; n < 2 && !stop.signal.aborted && (/\\bibdata/.test(aux) || /Rerun to get|rerun LaTeX/.test(r.said)); n++) r = await once()
    } else throw Object.assign(new Error($t('TeX isn’t installed on this computer. Tectonic (tectonic-typesetting.github.io) is the smallest option. MacTeX, TeX Live and MiKTeX also work. Install one, then typeset again.')), { code: 'NONE' })
    if (stop.signal.aborted) return null
    let log = r.said
    if (by !== 'Tectonic') try { log = fs.readFileSync(path.join(job.out, `${base}.log`), 'utf8') } catch {}
    const { mistakes, warnings } = readLog(log, path.basename(root))
    const made = fs.existsSync(pdf) && (fs.statSync(pdf).mtimeMs !== before || r.code === 0)
    if (!made && !mistakes.length) mistakes.push({ file: null, line: null, says: $t('{by} stopped without reporting an error.', { by }) })
    Object.assign(job, { root, pdf: made ? pdf : job.pdf || null, sync: null, synced: path.join(job.out, `${base}.synctex.gz`), file })
    // (Where a mistake is, from this document: null is this one.)
    const here = (f) => { const abs = f === null ? root : path.resolve(cwd, f); return abs === path.resolve(file) ? null : path.relative(path.dirname(file), abs).split(path.sep).join('/') }
    return { pdf: made ? fs.readFileSync(pdf) : null, mistakes: mistakes.map((m) => ({ ...m, file: here(m.file) })), warnings: root === file ? warnings : warnings.map((w) => ({ ...w, line: null })), with: by, root: root === file ? null : path.basename(root) }
  }

  _sync (docId) {
    const job = this.jobs.get(docId)
    if (!job?.synced) return null
    if (!job.sync) try { job.sync = readSync(fs.readFileSync(job.synced)) } catch { return null }
    return job
  }

  // A place on a page -> { file (null: this one), line }.
  lineAt (docId, page, x, y) {
    const job = this._sync(docId)
    const at = job && toLine(job.sync, page, x, y)
    if (!at?.file) return null
    const abs = path.resolve(path.dirname(job.root), at.file)
    return { file: same(abs, job.file) ? null : path.relative(path.dirname(job.file), abs).split(path.sep).join('/'), line: at.line }
  }

  placeOf (docId, line) {
    const job = this._sync(docId)
    return job ? toPlace(job.sync, (f) => same(path.resolve(path.dirname(job.root), f), job.file), line) : null
  }

  pdfOf (docId) { const p = this.jobs.get(docId)?.pdf; return p ? fs.readFileSync(p) : null }

  close (docId) {
    const job = this.jobs.get(docId)
    if (!job) return
    job.stop?.abort()
    this.jobs.delete(docId)
    fs.rm(job.out, { recursive: true, force: true, maxRetries: 3 }, () => {})
  }

  destroy () {
    for (const id of [...this.jobs.keys()]) this.close(id)
    if (this.dir) fs.rmSync(this.dir, { recursive: true, force: true, maxRetries: 3 })
  }
}

const real = (f) => { try { return fs.realpathSync(f) } catch { return path.resolve(f) } }
const same = (a, b) => real(a) === real(b)
export const hasTex = () => Boolean(find('tectonic') || find('pdflatex') || find('xelatex'))
