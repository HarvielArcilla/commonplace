// `commonplace --server`, once start.js has handed over to Node.
import { run } from '@commonplace/server/run'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'

const { version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url)))
// (An AppImage is mounted somewhere new each time, so it's started again as
// itself; anything else, straight from its own Node.)
const { APPIMAGE } = process.env
run(process.argv.slice(2), APPIMAGE
  ? { version, command: [APPIMAGE, '--server'] }
  : { version, command: [process.execPath, fileURLToPath(import.meta.url)], env: { ELECTRON_RUN_AS_NODE: '1' } }
).catch((err) => { console.error(err.message); process.exit(1) })
