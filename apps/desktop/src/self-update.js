// Installing a new version of the packaged app in place: what updates.js
// does once a signed release has been downloaded and checked.
//
//   - macOS: the .zip of the app replaces the app bundle where it is (in
//     Applications, usually).
//   - Windows: the installer runs silently over the installed app.
//   - Linux: the new AppImage replaces the old one.
//
// It happens after commonplace has quit (a small script waits for it to
// exit), so nothing is in use while files change, and it starts the app
// again if asked to. Where the app can't be replaced (run from the disk
// image, from a folder you can't write to, or not as an AppImage), this
// says so, and the installer is opened for you instead.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'

// What this copy of commonplace is, and whether it can replace itself:
// { kind: 'mac', app } | { kind: 'win' } | { kind: 'appimage', file } | null
export function installedAs ({ platform = process.platform, execPath = process.execPath, env = process.env, packaged = true } = {}) {
  if (!packaged) return null
  if (platform === 'darwin') {
    const app = /^(.+?\.app)\/Contents\/MacOS\//.exec(execPath)?.[1]
    // (Run from the disk image, or moved aside by Gatekeeper's app
    // translocation: there's nothing lasting to replace.)
    if (!app || app.startsWith('/Volumes/') || app.includes('/AppTranslocation/')) return null
    return writable(path.dirname(app)) && writable(app) ? { kind: 'mac', app } : null
  }
  if (platform === 'win32') return /\.exe$/i.test(execPath) && !/\\WindowsApps\\/i.test(execPath) ? { kind: 'win' } : null
  if (platform === 'linux') {
    const file = env.APPIMAGE
    return file && writable(path.dirname(file)) ? { kind: 'appimage', file } : null
  }
  return null
}

function writable (p) {
  try { fs.accessSync(p, fs.constants.W_OK); return true } catch { return false }
}

// The release file each kind installs from (the names the release workflow
// gives them).
export function updateAssetName (kind, arch = process.arch) {
  if (kind === 'mac') return `commonplace-mac-${arch === 'arm64' ? 'arm64' : 'x64'}.zip`
  if (kind === 'win') return 'commonplace-windows-setup.exe'
  if (kind === 'appimage') return 'commonplace-linux-x86_64.AppImage'
  return null
}

// Starts the install of `file` (already checked against the signed
// release) for `target` (from installedAs), to run once process `pid` has
// exited. The caller quits straight after. What happened is written to
// logDir/update-result.json, which the app reads next time it starts.
export function installAfterQuit ({ target, file, pid = process.pid, relaunch = false, logDir }) {
  fs.mkdirSync(logDir, { recursive: true })
  const result = path.join(logDir, 'update-result.json')
  const log = path.join(logDir, 'update.log')
  if (target.kind === 'win') {
    // The installer waits for commonplace to close, installs over it
    // without asking (/S, into the folder it's in now), and with
    // --force-run starts it again.
    fs.writeFileSync(result, JSON.stringify({ ok: true, at: Date.now(), log }))
    spawn(file, ['/S', ...(relaunch ? ['--force-run'] : [])], { detached: true, stdio: 'ignore', windowsHide: true }).unref()
    return
  }
  const script = path.join(os.tmpdir(), `commonplace-update-${process.pid}.sh`)
  fs.writeFileSync(script, target.kind === 'mac' ? MAC : APPIMAGE, { mode: 0o700 })
  const args = [script, String(pid), target.kind === 'mac' ? target.app : target.file, file, relaunch ? '1' : '0', result, log]
  spawn('/bin/sh', args, { detached: true, stdio: 'ignore' }).unref()
}

// Both scripts take: pid, what to replace, the new file, relaunch (1/0),
// the result file and the log. Paths arrive as arguments, never pasted
// into the script.
const WAIT = `pid="$1"; target="$2"; new="$3"; relaunch="$4"; result="$5"; log="$6"
exec >>"$log" 2>&1
echo "$(date) updating $target"
i=0; while kill -0 "$pid" 2>/dev/null && [ $i -lt 600 ]; do sleep 0.1; i=$((i+1)); done
done_ () { printf '{"ok":%s,"at":%s000,"log":"%s"}' "$1" "$(date +%s)" "$log" > "$result"; rm -f "$0"; exit 0; }
`

const MAC = `#!/bin/sh
${WAIT}
tmp=$(mktemp -d "\${TMPDIR:-/tmp}/commonplace-update.XXXXXX") || done_ false
ditto -x -k "$new" "$tmp" || { rm -rf "$tmp"; done_ false; }
app=$(find "$tmp" -maxdepth 1 -name '*.app' | head -n 1)
[ -n "$app" ] || { rm -rf "$tmp"; done_ false; }
rm -rf "$target.old"
if mv "$target" "$target.old" && mv "$app" "$target"; then
  rm -rf "$target.old" "$tmp" "$new"
  [ "$relaunch" = 1 ] && open "$target"
  done_ true
fi
# (Put the old one back if the new one couldn't go in.)
[ -d "$target" ] || mv "$target.old" "$target"
rm -rf "$tmp"
[ "$relaunch" = 1 ] && open "$target"
done_ false
`

const APPIMAGE = `#!/bin/sh
${WAIT}
part="$target.update"
if cp "$new" "$part" && chmod 755 "$part" && mv -f "$part" "$target"; then
  rm -f "$new"
  [ "$relaunch" = 1 ] && nohup "$target" >/dev/null 2>&1 &
  done_ true
fi
rm -f "$part"
[ "$relaunch" = 1 ] && nohup "$target" >/dev/null 2>&1 &
done_ false
`
