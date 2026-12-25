// Telling an AI's app how to reach commonplace: what goes in its settings,
// and, for apps that keep those in a file we know, putting it there.

import { $t } from '@commonplace/words'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const home = os.homedir()
const appData = process.platform === 'win32' ? process.env.APPDATA || path.join(home, 'AppData', 'Roaming') : process.platform === 'darwin' ? path.join(home, 'Library', 'Application Support') : process.env.XDG_CONFIG_HOME || path.join(home, '.config')
export const APPS = {
  claude: { name: 'Claude', file: path.join(appData, 'Claude', 'claude_desktop_config.json') },
  cursor: { name: 'Cursor', file: path.join(home, '.cursor', 'mcp.json') }
}

// The bridge's own copy beside the Drive: a path that stays the same through
// updates (and for an AppImage, which is somewhere else each time it opens).
export function placeBridge (from, dataDir) {
  const to = path.join(dataDir, 'ai-bridge.cjs')
  fs.writeFileSync(to, fs.readFileSync(from))
  return to
}

export function setupFor ({ bridge, socket, key, program = process.env.APPIMAGE || process.execPath }) {
  const server = { command: program, args: [bridge, socket, key], env: { ELECTRON_RUN_AS_NODE: '1' } }
  const quote = (s) => (process.platform === 'win32' ? `"${s}"` : /^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, '\'\\\'\'')}'`)
  return {
    server,
    json: JSON.stringify({ mcpServers: { commonplace: server } }, null, 2),
    claudeCode: `claude mcp add --env ELECTRON_RUN_AS_NODE=1 --scope user commonplace -- ${[program, ...server.args].map(quote).join(' ')}`,
    apps: Object.entries(APPS).map(([id, a]) => ({ id, name: a.name, here: fs.existsSync(path.dirname(a.file)) }))
  }
}

// Adds it to an app's own settings, leaving everything else in them alone
// (and a copy of how they were beside them).
export function addTo (appId, server, file = APPS[appId]?.file) {
  if (!file || !fs.existsSync(path.dirname(file))) throw new Error($t('That app isn’t on this computer.'))
  let all = {}
  if (fs.existsSync(file)) {
    const text = fs.readFileSync(file, 'utf8')
    try { all = JSON.parse(text.trim() || '{}') } catch { throw new Error($t('Its settings file couldn’t be read, so it wasn’t changed. Copy the settings and add them yourself.')) }
    if (!all || typeof all !== 'object' || Array.isArray(all)) throw new Error($t('Its settings file has an unexpected format, so it wasn’t changed. Copy the settings and add them yourself.'))
    fs.writeFileSync(`${file}.before-commonplace`, text)
  }
  all.mcpServers = { ...(all.mcpServers || {}), commonplace: server }
  fs.writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`)
}
