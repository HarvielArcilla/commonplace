// Several people typing in one document at once. See docs/PERFORMANCE.md.
//
//   node bench/crowd.mjs               2, 5 and 10 people
//   node bench/crowd.mjs 20            as many as you say
//
// Each types ten letters a second for 20 seconds, all over a page. Then:
// everyone has every letter, in the same order, and how long after the last
// key that took; and how much of a computer it kept busy.
import { together, sleep } from './person.mjs'

const sizes = process.argv.slice(2).map(Number).filter(Boolean)
const LETTERS = 200
const EVERY = 100

for (const n of sizes.length ? sizes : [2, 5, 10]) {
  const { start, end } = await together()
  try {
    const all = Array.from({ length: n }, (_, i) => start(`${String.fromCharCode(65 + i % 26)}${i}`))
    await Promise.all(all.map((p) => p.do('ready')))
    const [owner, ...others] = all
    const { folder, first } = await owner.do('make', 1)
    const link = await owner.do('invite', folder)
    const met = await Promise.all(others.map((p) => p.do('join', link, first)))
    if (met.includes(null)) throw new Error('someone never got the document')
    await sleep(3000)
    const before = await Promise.all(all.map((p) => p.do('cpuMs')))
    const late = await Promise.all(all.map((p) => p.do('write', first, LETTERS, EVERY)))
    const done = Date.now()
    let same = null
    while (Date.now() - done < 60000) {
      const said = await Promise.all(all.map((p) => p.do('says', first)))
      if (new Set(said.map((s) => s.hash)).size === 1) { same = Date.now() - done; break }
      await sleep(20)
    }
    const after = await Promise.all(all.map((p) => p.do('cpuMs')))
    const busy = after.map((c, i) => (c - before[i]) / (LETTERS * EVERY) * 100)
    console.table([{ people: n, joinedMs: Math.max(...met), sameMs: same, heldUpMs: Math.max(...late), busyPercent: Math.round(Math.max(...busy)), memoryMB: await others[0].do('memoryMB') }])
  } finally { await end() }
}
process.exit(0)
