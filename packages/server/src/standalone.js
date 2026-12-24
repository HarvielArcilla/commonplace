// The always-on computer's program on its own (scripts/build-server.mjs),
// started by the `commonplace-server` script beside it.
/* global __VERSION__ */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { run } from './run.js'

const home = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
run(process.argv.slice(2), { version: __VERSION__, name: 'commonplace-server', command: [path.join(home, 'commonplace-server')], home })
  .catch((err) => { console.error(err.message); process.exit(1) })
