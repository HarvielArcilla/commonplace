// One large file, from one computer to another. See docs/PERFORMANCE.md.
//
//   node bench/large.mjs               100 MB and 1 GB
//   node bench/large.mjs 5000          as many MB as you say
import { together, sleep } from './person.mjs'

const sizes = process.argv.slice(2).map(Number).filter(Boolean)
for (const mb of sizes.length ? sizes : [100, 1000]) {
  const { start, end } = await together()
  try {
    const [maya, tom] = [start('Maya'), start('Tom')]
    await Promise.all([maya.do('ready'), tom.do('ready')])
    const { folder, id, took } = await maya.do('upload', mb)
    const before = [await maya.do('cpuMs'), await tom.do('cpuMs')]
    const fetched = await tom.do('fetch', await maya.do('invite', folder), id)
    const after = [await maya.do('cpuMs'), await tom.do('cpuMs')]
    await sleep(500)
    console.table([{ MB: mb, addedMs: took, fetchedMs: fetched, 'MB/s': fetched && Math.round(mb / fetched * 1000), senderCpuMs: Math.round(after[0] - before[0]), receiverCpuMs: Math.round(after[1] - before[1]), skipMs: await tom.do('skip', id), memoryMB: await tom.do('memoryMB') }])
  } finally { await end() }
}
process.exit(0)
