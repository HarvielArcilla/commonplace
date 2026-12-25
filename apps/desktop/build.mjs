// Bundles the window, and the background process. Each built file is
// self-contained, so the app ships only the few libraries that can't be
// bundled (see RUNTIME below), not every package twice. `--release`
// minifies and leaves out source maps.
import { build } from 'esbuild'
import fs from 'node:fs'

const release = process.argv.includes('--release') || process.env.NODE_ENV === 'production'

// (A fresh start each time: no chunk left over from an earlier build.)
fs.rmSync('renderer/dist', { recursive: true, force: true })

await build({
  entryPoints: { app: 'renderer/app.js', tab: 'renderer/tab.js', vendor: 'renderer/vendor.css' },
  outdir: 'renderer/dist',
  bundle: true,
  // (Modules, split: what only some files need, such as the diagram and
  // book readers, loads when one opens.)
  format: 'esm',
  splitting: true,
  chunkNames: 'chunks/[name]-[hash]',
  // (Reached only when AsciiDoc reads from disk, which it never does here.)
  external: ['node:fs/promises', 'node:path'],
  platform: 'browser',
  target: ['chrome130'],
  sourcemap: !release,
  minify: release,
  loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file' },
  assetNames: 'fonts/[name]-[hash]',
  logLevel: 'info'
})

// pdf.js draws PDFs in a worker of its own.
await build({
  entryPoints: { 'pdf.worker': '../../node_modules/pdfjs-dist/build/pdf.worker.mjs' },
  outdir: 'renderer/dist',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['chrome130'],
  minify: true,
  logLevel: 'warning'
})

// commonMusic's slow work, and what records (on the audio thread).
await build({
  entryPoints: { 'music-worker.bundle': 'renderer/music-worker.js', 'music-capture': 'renderer/music-capture.js' },
  outdir: 'renderer/dist',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['chrome130'],
  minify: release,
  logLevel: 'warning'
})

// (The serif's license travels with it.)
fs.copyFileSync('renderer/fonts/SourceSerif4-LICENSE.md', 'renderer/dist/fonts/SourceSerif4-LICENSE.md')

// (So does Mediabunny's, MPL: it's used as it comes, from npm.)
fs.copyFileSync('../../node_modules/mediabunny/LICENSE', 'renderer/dist/mediabunny-LICENSE.txt')

// The CAD reader (OpenCascade, LGPL) stays as its own files, unchanged,
// with its licenses beside it.
fs.mkdirSync('renderer/dist/cad', { recursive: true })
for (const f of fs.readdirSync('../../node_modules/occt-import-js/dist')) if (!/worker/.test(f)) fs.copyFileSync(`../../node_modules/occt-import-js/dist/${f}`, `renderer/dist/cad/${f}`)
fs.copyFileSync('renderer/cad-worker.js', 'renderer/dist/cad/worker.js')

// The background process. What stays outside: Electron itself, native
// code (networking, crypto), and libraries that load their own files at
// run time (the Outlook, HEIC and HDF5 readers). These are the
// package's only "dependencies"; everything else is built in.
export const RUNTIME = ['electron', 'hyperswarm', 'hyperdht', 'sodium-native', 'sodium-universal', 'udx-native', '@kenjiuno/msgreader', 'libheif-js', 'h5wasm']

await build({
  // (Data files are read, and workbooks saved, in threads of their own.)
  entryPoints: { 'main.bundle': 'src/main.js', 'data-worker.bundle': 'src/data-worker.js', 'pack-worker.bundle': 'src/pack-worker.js', 'db-worker.bundle': 'src/db-worker.js', 'words-worker.bundle': 'src/words-worker.js', 'server.bundle': 'src/server.js' },
  outdir: 'src',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: ['node22'],
  external: RUNTIME,
  // (Bundled CommonJS libraries still call require() for Node's own modules.)
  banner: { js: "import { createRequire as __cpRequire } from 'node:module'; const require = __cpRequire(import.meta.url);" },
  sourcemap: !release,
  minify: release,
  logLevel: 'warning'
})
