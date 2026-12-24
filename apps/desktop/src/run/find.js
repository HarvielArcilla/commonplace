// Which Pythons, Rs and Octaves this computer has, for running notebooks: the one
// kept beside the notebook (.venv) first, then the usual places. An app
// opened from the Dock or the Start menu isn't told what a terminal is, so
// the places are looked in by name.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'

const windows = process.platform === 'win32'
const home = os.homedir()
const inFolder = (dir) => { try { return fs.readdirSync(dir).sort().reverse().map((n) => path.join(dir, n)) } catch { return [] } }
const onPath = (names) => (process.env.PATH || '').split(path.delimiter).filter(Boolean).flatMap((d) => names.map((n) => path.join(d, n)))
const venvIn = (dir) => ['.venv', 'venv', 'env'].map((n) => path.join(dir, n, ...(windows ? ['Scripts', 'python.exe'] : ['bin', 'python'])))
const upFrom = (dir) => { const out = []; for (let d = dir; d && out.length < 6; d = path.dirname(d)) { out.push(d); if (d === path.dirname(d) || d === home) break } return out }

const CONDA = ['miniconda3', 'anaconda3', 'miniforge3', 'mambaforge', 'opt/anaconda3', 'opt/miniconda3'].map((n) => path.join(home, n))
const PLACES = {
  python: () => (windows
    ? [...CONDA.map((d) => path.join(d, 'python.exe')), ...inFolder(path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python')).map((d) => path.join(d, 'python.exe')), ...inFolder('C:\\Program Files').filter((d) => /Python3\d+$/.test(d)).map((d) => path.join(d, 'python.exe')), ...onPath(['python.exe', 'python3.exe'])]
    : [process.env.VIRTUAL_ENV, process.env.CONDA_PREFIX].filter(Boolean).map((d) => path.join(d, 'bin/python')).concat(onPath(['python3']), CONDA.map((d) => path.join(d, 'bin/python')), ['/opt/homebrew/bin/python3', '/usr/local/bin/python3', path.join(home, '.pyenv/shims/python3')], inFolder('/Library/Frameworks/Python.framework/Versions').map((d) => path.join(d, 'bin/python3')), ['/usr/bin/python3'])),
  r: () => (windows
    ? [...inFolder('C:\\Program Files\\R').map((d) => path.join(d, 'bin', 'Rscript.exe')), ...onPath(['Rscript.exe'])]
    : [...onPath(['Rscript']), '/opt/homebrew/bin/Rscript', '/usr/local/bin/Rscript', '/Library/Frameworks/R.framework/Resources/bin/Rscript', '/usr/bin/Rscript']),
  octave: () => (windows
    ? [...inFolder('C:\\Program Files\\GNU Octave').map((d) => path.join(d, 'mingw64', 'bin', 'octave-cli.exe')), ...inFolder(path.join(process.env.LOCALAPPDATA || '', 'Programs', 'GNU Octave')).map((d) => path.join(d, 'mingw64', 'bin', 'octave-cli.exe')), ...onPath(['octave-cli.exe'])]
    : [...onPath(['octave-cli']), '/opt/homebrew/bin/octave-cli', '/usr/local/bin/octave-cli', '/Applications/Octave.app/Contents/Resources/usr/bin/octave-cli', '/usr/bin/octave-cli'])
}

function there (file) {
  try {
    if (!fs.statSync(file).isFile()) return false
    // (Stand-ins that only offer to install Python.)
    if (windows && /\\WindowsApps\\/i.test(file)) return false
    if (process.platform === 'darwin' && file === '/usr/bin/python3') return fs.existsSync('/Library/Developer/CommandLineTools/usr/bin/python3') || fs.existsSync('/Applications/Xcode.app')
    return true
  } catch { return false }
}

const ASK = {
  python: ['-c', 'import sys, importlib.util as u; print("%d.%d.%d" % sys.version_info[:3]); print(" ".join(m for m in ("IPython", "numpy", "pandas", "matplotlib", "scipy", "sklearn") if u.find_spec(m)))'],
  r: ['--vanilla', '-e', 'cat(as.character(getRversion()), "\\n", sep = "")'],
  octave: ['--no-init-file', '--no-history', '--quiet', '--eval', 'disp (version ())']
}

// [{ file, version, has, own }], the likeliest first. own: kept beside the
// notebook. (Each is run, to ask what it is: only once running code from
// that folder has been agreed to.)
export async function findLanguage (lang, dir = null) {
  const beside = lang === 'python' && dir ? upFrom(dir).flatMap(venvIn) : []
  const seen = new Set()
  const files = [...beside, ...PLACES[lang]()].filter((f) => {
    if (!there(f)) return false
    // (A folder's own Python is a link to another: the link is what counts.)
    const real = beside.includes(f) ? f : fs.realpathSync(f)
    return !seen.has(real) && seen.add(real)
  }).slice(0, 12)
  const found = await Promise.all(files.map((file) => new Promise((resolve) => {
    execFile(file, ASK[lang], { timeout: 15000, windowsHide: true, cwd: os.tmpdir() }, (err, out) => {
      const [version, has = ''] = String(out || '').trim().split('\n').map((l) => l.trim())
      resolve(err || !/^\d+\.\d+/.test(version) || (lang === 'python' && parseFloat(version) < 3) ? null : { file, version, has: has.split(' ').filter(Boolean), own: beside.includes(file) })
    })
  })))
  const all = found.filter(Boolean)
  // The one with what notebooks need, before one that's merely first.
  const worth = (x) => (x.own ? 100 : 0) + (x.has.includes('pandas') ? 2 : 0) + (x.has.includes('matplotlib') ? 2 : 0) + (x.has.includes('IPython') ? 1 : 0)
  return all.map((x, i) => ({ x, i })).sort((a, b) => worth(b.x) - worth(a.x) || a.i - b.i).map(({ x }) => x)
}
