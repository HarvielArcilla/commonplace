// `commonplace --home`, once start.js has handed over to Node.
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'
import { run } from './home-alone.js'

const { version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url)))
run(process.argv[2], process.argv[3], { version, locales: fileURLToPath(new URL('locales', import.meta.url)) })
  .then((code) => process.exit(code), (err) => { console.error('[commonplace]', err); process.exit(1) })
