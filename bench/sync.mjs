// How long a shared folder takes to reach someone, and a change after they
// were away. See docs/PERFORMANCE.md.
//
//   npm run bench                      100, 1,000 and 3,000 files
//   npm run bench -- 10000             as many as you say
//   npm run bench -- 1000 --profile    also what each side spent its time on
//   npm run bench -- --keep            adds the results to bench/results.jsonl
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { together, sleep } from './person.mjs'
import { busiest } from './busiest.mjs'

const args = process.argv.slice(2)
const sizes = args.filter((a) => /^\d+$/.test(a)).map(Number)
const profile = args.includes('--profile')
const RESULTS = new URL('./results.jsonl', import.meta.url)

async function run (files) {
  const { start, end } = await together()
  try {
    let maya = start('Maya')
    const made = await maya.do('make', files)
    await maya.do('stop')
    maya = start('Maya') // (as on any other day: opened, not just made)
    let tom = start('Tom')
    const openMs = await maya.do('ready')
    await tom.do('ready')
    await sleep(4000)
    if (profile) await Promise.all([maya.do('profile'), tom.do('profile')])
    const took = await tom.do('take', await maya.do('invite', made.folder), files)
    if (profile) {
      for (const [name, p] of [['maya', maya], ['tom', tom]]) {
        const file = path.join(os.tmpdir(), `${name}.cpuprofile`)
        await p.do('profiled', file)
        console.log(`\n${name} (${file})\n${busiest(file)}`)
      }
    }
    await sleep(5000)
    const idle = await tom.do('idle', 5000)
    const memoryMB = await tom.do('memoryMB')
    const live = Date.now()
    await maya.do('rename', made.first, 'Live')
    const liveMs = await tom.do('title', made.first, 'Live') === null ? null : Date.now() - live
    await tom.do('stop')
    await maya.do('rename', made.last, 'While you were out')
    await sleep(1000)
    const back = Date.now()
    tom = start('Tom')
    const awayMs = await tom.do('title', made.last, 'While you were out') === null ? null : Date.now() - back
    return { files, openMs, metMs: took?.met ?? null, copyMs: took?.all ? took.all - took.met : null, liveMs, awayMs, listMs: Math.round(await tom.do('listMs')), idlePercent: idle, memoryMB }
  } finally { await end() }
}

const commit = execSync('git describe --always --dirty', { encoding: 'utf8' }).trim()
const machine = `${os.cpus().length} × ${os.cpus()[0]?.model.trim() || 'cpu'}, ${process.platform}`
const all = []
for (const n of sizes.length ? sizes : [100, 1000, 3000]) { const r = await run(n); all.push(r); if (!profile) console.table([r]) }
if (args.includes('--keep')) fs.appendFileSync(RESULTS, all.map((r) => JSON.stringify({ at: new Date().toISOString().slice(0, 10), commit, machine, ...r }) + '\n').join(''))
process.exit(0)
