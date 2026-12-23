// What a .cpuprofile's time went to: node bench/busiest.mjs <file>
// "Itself" is a function's own work; "with what it calls" shows whose idea
// it was. Milliseconds.
import fs from 'node:fs'

export function busiest (file, { own = 12, whole = 25 } = {}) {
  const p = JSON.parse(fs.readFileSync(file, 'utf8'))
  const nodes = new Map(p.nodes.map((n) => [n.id, n]))
  const parent = new Map(p.nodes.flatMap((n) => (n.children || []).map((c) => [c, n.id])))
  const name = (id) => { const f = nodes.get(id).callFrame; return `${f.functionName || '(unnamed)'}  ${f.url.split('/').slice(-2).join('/')}:${f.lineNumber + 1}` }
  const itself = new Map()
  const total = new Map()
  const add = (map, k, ms) => map.set(k, (map.get(k) || 0) + ms)
  p.samples.forEach((id, i) => {
    const ms = p.timeDeltas[i] / 1000
    add(itself, name(id), ms)
    const seen = new Set()
    for (let x = id; x; x = parent.get(x)) if (!seen.has(name(x))) { seen.add(name(x)); add(total, name(x), ms) }
  })
  const top = (map, n) => [...map].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, ms]) => `${String(Math.round(ms)).padStart(8)}  ${k}`).join('\n')
  return `Itself\n${top(itself, own)}\nWith what it calls\n${top(total, whole)}`
}

if (process.argv[1]?.endsWith('busiest.mjs')) for (const f of process.argv.slice(2)) console.log(busiest(f))
