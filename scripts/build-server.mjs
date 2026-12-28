// Builds the always-on computer's program on its own, for Linux: what
// `commonplace --server` runs, with its own Node and no desktop app.
//
//   node scripts/build-server.mjs [x64] [arm64]
//
// Makes apps/desktop/release/commonplace-server-linux-<arch>.tar.gz. Node
// comes from nodejs.org and must match the SHA-256 it publishes.
// (LOCAL_NODE=1 takes the Node this runs on instead, to try it offline.)

import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const NODE = '22.21.1'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const release = path.join(root, 'apps/desktop/release')
const modules = path.join(root, 'node_modules')
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'apps/desktop/package.json'), 'utf8'))

// Native code can't be bundled: it goes along as it is, with what it needs,
// and only as built for the computer it's for.
const NATIVE = ['sodium-native', 'udx-native']
function closure (names) {
  const all = new Set()
  const add = (name) => {
    if (all.has(name) || !fs.existsSync(path.join(modules, name))) return
    all.add(name)
    for (const dep of Object.keys(JSON.parse(fs.readFileSync(path.join(modules, name, 'package.json'), 'utf8')).dependencies || {})) add(dep)
  }
  names.forEach(add)
  return all
}

async function node (arch, to) {
  if (process.env.LOCAL_NODE && arch === process.arch) return fs.copyFileSync(process.execPath, to)
  const name = `node-v${NODE}-linux-${arch}`
  const from = async (file) => {
    const res = await fetch(`https://nodejs.org/dist/v${NODE}/${file}`)
    if (!res.ok) throw new Error(`nodejs.org said ${res.status} for ${file}`)
    return Buffer.from(await res.arrayBuffer())
  }
  const [sums, archive] = await Promise.all([from('SHASUMS256.txt'), from(`${name}.tar.gz`)])
  const want = sums.toString().split('\n').find((l) => l.endsWith(`  ${name}.tar.gz`))?.split(' ')[0]
  if (!want || createHash('sha256').update(archive).digest('hex') !== want) throw new Error(`${name} isn’t what nodejs.org says it should be.`)
  const tmp = `${to}.tar.gz`
  fs.writeFileSync(tmp, archive)
  execFileSync('tar', ['xzf', tmp, '-C', path.dirname(to), '--strip-components=2', `${name}/bin/node`])
  execFileSync('tar', ['xzf', tmp, '-C', path.dirname(to), '--strip-components=1', '--transform', 's/LICENSE/node-LICENSE/', `${name}/LICENSE`])
  fs.rmSync(tmp)
}

const LAUNCHER = `#!/bin/sh
# Starts it with the Node that came with it, from wherever this is.
here=$(dirname "$(readlink -f "$0")")
exec "$here/lib/node" "$here/lib/server.mjs" "$@"
`

for (const arch of process.argv.slice(2).length ? process.argv.slice(2) : ['x64', 'arm64']) {
  const dir = path.join(release, `server-${arch}`, 'commonplace-server')
  const lib = path.join(dir, 'lib')
  fs.rmSync(path.dirname(dir), { recursive: true, force: true })
  fs.mkdirSync(lib, { recursive: true })
  await build({
    entryPoints: [path.join(root, 'packages/server/src/standalone.js')],
    outfile: path.join(lib, 'server.mjs'),
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: ['node22'],
    external: NATIVE,
    banner: { js: "import { createRequire as __cpRequire } from 'node:module'; const require = __cpRequire(import.meta.url);" },
    define: { __VERSION__: JSON.stringify(version) },
    minify: true,
    legalComments: 'linked',
    logLevel: 'warning'
  })
  for (const name of closure(NATIVE)) {
    fs.cpSync(path.join(modules, name), path.join(lib, 'node_modules', name), {
      recursive: true,
      filter: (from) => { const built = /prebuilds[\\/]([^\\/]+)/.exec(path.relative(modules, from)); return !built || built[1] === `linux-${arch}` }
    })
  }
  // (Only what runs: not the C it was made from.)
  for (const name of NATIVE) for (const part of ['vendor', 'deps', 'src', 'binding.cc', 'binding.c', 'binding.gyp', 'CMakeLists.txt']) fs.rmSync(path.join(lib, 'node_modules', name, part), { recursive: true, force: true })
  await node(arch, path.join(lib, 'node'))
  fs.writeFileSync(path.join(dir, 'commonplace-server'), LAUNCHER, { mode: 0o755 })
  fs.copyFileSync(path.join(root, 'LICENSE'), path.join(dir, 'LICENSE'))
  fs.copyFileSync(path.join(root, 'node_modules/werift/THIRD_PARTY_LICENSES_LIBWEBRTC.txt'), path.join(dir, 'werift-LICENSES.txt'))
  fs.writeFileSync(path.join(dir, 'README.txt'), `commonplace-server ${version}\n\nRun ./commonplace-server, and type the code it shows into commonplace on your\nown computer: Settings → Always-on computers → Add a computer.\n\n./commonplace-server --help says the rest.\n`)
  const out = path.join(release, `commonplace-server-linux-${arch}.tar.gz`)
  execFileSync('tar', ['czf', out, '--owner=0', '--group=0', '-C', path.dirname(dir), 'commonplace-server'])
  fs.rmSync(path.dirname(dir), { recursive: true })
  console.log(`${path.relative(root, out)}: ${(fs.statSync(out).size / 1e6).toFixed(0)} MB`)
}
