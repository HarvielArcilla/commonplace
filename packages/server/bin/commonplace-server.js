#!/usr/bin/env node
// `npm run server`: see src/run.js.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { run } from '../src/run.js'

const { version } = JSON.parse(fs.readFileSync(new URL('../../../package.json', import.meta.url)))
run(process.argv.slice(2), { version, name: 'npm run server --', command: [process.execPath, fileURLToPath(import.meta.url)] }).catch((err) => { console.error(err.message); process.exit(1) })
