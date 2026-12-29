// The brushes somebody made or imported (commonPaint), kept on this computer.

import path from 'node:path'
import { soundBrush } from '@commonplace/paint/brushes'

const MOST = 3000
export function registerPaint (handle, main) {
  const file = () => path.join(main.drive.dataDir, 'brushes.json')
  handle('brushes:list', () => { try { return JSON.parse(main.drive.store.readBeside(file()).toString('utf8')).map(soundBrush) } catch { return [] } })
  handle('brushes:save', (_e, list) => { main.drive.store.writeBeside(file(), Buffer.from(JSON.stringify((Array.isArray(list) ? list : []).slice(0, MOST).map(soundBrush)))) })
}
