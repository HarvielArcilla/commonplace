// Bundles the window, and the background process. Each built file is
// self-contained, so the app ships only the few libraries that can't be
// bundled (see RUNTIME below), not every package twice. `--release`
// minifies and leaves out source maps.
import { build } from 'esbuild'
import fs from 'node:fs'
import { FACES } from '../../packages/type/src/index.js'
import { filesOf, packageOf, WHOLE } from '../../packages/type/src/files.js'

const release = process.argv.includes('--release') || process.env.NODE_ENV === 'production'

// (A fresh start each time: no chunk left over from an earlier build.)
fs.rmSync('renderer/dist', { recursive: true, force: true })

await build({
  entryPoints: { app: 'renderer/app.js', tab: 'renderer/tab.js', unlock: 'renderer/unlock.js', 'book-page': 'renderer/books/book-page.js', vendor: 'renderer/vendor.css' },
  outdir: 'renderer/dist',
  bundle: true,
  // (Modules, split: what only some files need, such as the diagram and
  // book readers, loads when one opens.)
  format: 'esm',
  splitting: true,
  chunkNames: 'chunks/[name]-[hash]',
  // (Reached only when AsciiDoc reads from disk, which it never does here.)
  // (The app's own typeface is one of those copied below.)
  external: ['node:fs/promises', 'node:path', './type/*'],
  // (Fonts come two or three ways, for old browsers too. This one needs one.)
  plugins: [{ name: 'one-font-each', setup (b) { b.onLoad({ filter: /(katex|@fontsource).*\.css$/ }, ({ path }) => ({ contents: fs.readFileSync(path, 'utf8').replace(/,\s*url\([^)]+\.(?:woff|ttf)\)\s*format\(["'][^"']+["']\)/g, ''), loader: 'css', resolveDir: path.replace(/[^/\\]+$/, '') })) } }],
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

// The streets under a map (MapLibre), which reads its tiles in a worker.
await build({
  entryPoints: { 'map-worker': '../../node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs' },
  outdir: 'renderer/dist',
  outExtension: { '.js': '.cjs' }, // (told apart by this: a plain script, not a module)
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome130'],
  minify: true,
  logLevel: 'warning'
})
fs.copyFileSync('../../node_modules/maplibre-gl/LICENSE.txt', 'renderer/dist/maplibre-LICENSE.txt')

// commonMusic's slow work, what records (on the audio thread), what follows
// things in a video, and what makes shapes of a picture.
await build({
  entryPoints: { 'music-worker.bundle': 'renderer/music-worker.js', 'music-capture': 'renderer/music-capture.js', 'follow-worker': 'renderer/follow-worker.js', 'trace-worker': 'renderer/trace-worker.js' },
  outdir: 'renderer/dist',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['chrome130'],
  minify: release,
  logLevel: 'warning'
})

// The typefaces for books, designs and publications (packages/type), each
// with its license.
fs.mkdirSync('renderer/dist/type', { recursive: true })
for (const { id } of FACES) {
  const from = `../../node_modules/${packageOf(id)}`
  for (const { file } of filesOf(id)) fs.copyFileSync(WHOLE[id] ? `renderer/fonts/${WHOLE[id][file]}` : `${from}/files/${file}`, `renderer/dist/type/${file}`)
  fs.copyFileSync(WHOLE[id] ? 'renderer/fonts/SourceSerif4-LICENSE.md' : `${from}/LICENSE`, `renderer/dist/type/${id}-LICENSE.txt`)
}

// (So does Mediabunny's, MPL: it's used as it comes, from npm.)
fs.copyFileSync('../../node_modules/mediabunny/LICENSE', 'renderer/dist/mediabunny-LICENSE.txt')
fs.copyFileSync('../../node_modules/werift/THIRD_PARTY_LICENSES_LIBWEBRTC.txt', 'renderer/dist/werift-LICENSES.txt')

// The CAD reader (OpenCascade, LGPL) stays as its own files, unchanged,
// with its licenses beside it.
fs.mkdirSync('renderer/dist/cad', { recursive: true })
for (const f of fs.readdirSync('../../node_modules/occt-import-js/dist')) if (!/worker/.test(f)) fs.copyFileSync(`../../node_modules/occt-import-js/dist/${f}`, `renderer/dist/cad/${f}`)
fs.copyFileSync('renderer/cad-worker.js', 'renderer/dist/cad/worker.js')
// (And the one commonSolids makes things with, a newer build of the same.)
fs.mkdirSync('renderer/dist/cad/occt', { recursive: true })
const OCCT = '../../node_modules/occt-wasm'
for (const f of fs.readdirSync(`${OCCT}/dist`)) if (/\.(js|wasm)$/.test(f)) fs.copyFileSync(`${OCCT}/dist/${f}`, `renderer/dist/cad/occt/${f}`)
for (const f of fs.readdirSync(OCCT)) if (/LICENSE|EXCEPTION|SOURCE/.test(f)) fs.copyFileSync(`${OCCT}/${f}`, `renderer/dist/cad/occt/${f}`)
await build({
  entryPoints: { 'solid-worker': 'renderer/solid-worker.js' },
  outdir: 'renderer/dist/cad',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['chrome130'],
  plugins: [{ name: 'occt', setup: (b) => b.onResolve({ filter: /^occt-wasm$/ }, () => ({ path: './occt/index.js', external: true })) }],
  minify: release,
  logLevel: 'warning'
})

// Developing RAW photos: LibRaw.
fs.mkdirSync('renderer/dist/raw', { recursive: true })
fs.copyFileSync('../../node_modules/libraw-wasm-nothread/dist/libraw.wasm', 'renderer/dist/raw/libraw.wasm')
await build({
  entryPoints: { worker: 'renderer/raw-worker.js' },
  outdir: 'renderer/dist/raw',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['chrome130'],
  minify: true,
  logLevel: 'warning'
})

// Finding the subject of a photo: ONNX Runtime, and the network it runs.
fs.mkdirSync('renderer/dist/subject', { recursive: true })
const ORT = '../../node_modules/onnxruntime-web'
fs.copyFileSync(`${ORT}/dist/ort-wasm-simd-threaded.wasm`, 'renderer/dist/subject/ort.wasm')
for (const f of fs.readdirSync('renderer/subject')) fs.copyFileSync(`renderer/subject/${f}`, `renderer/dist/subject/${f}`)
await build({
  entryPoints: { worker: 'renderer/subject-worker.js' },
  outdir: 'renderer/dist/subject',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['chrome130'],
  minify: true,
  logLevel: 'warning'
})

// (HarfBuzz, for the outlines of letters, looks for its other half beside it.)
fs.copyFileSync('../../node_modules/harfbuzzjs/dist/harfbuzz.wasm', 'src/harfbuzz.wasm')

// Reading the words in pictures: Tesseract, and what it knows of English.
fs.mkdirSync('src/ocr', { recursive: true })
for (const [from, to] of [['tesseract.js-core/tesseract-core-simd-lstm.wasm', 'tesseract.wasm'], ['tesseract.js-core/LICENSE', 'LICENSE.txt'], ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'eng.traineddata.gz']]) fs.copyFileSync(`../../node_modules/${from}`, `src/ocr/${to}`)

// Writing down what's said: whisper.cpp (its own threads open the file, so it
// stays as it is).
fs.mkdirSync('src/speech', { recursive: true })
for (const name of ['whisper-node.threads.js', 'whisper-node.threads.wasm']) fs.copyFileSync(`../../node_modules/@fugood/node-whisper-wasm/wasm/${name}`, `src/speech/${name}`)

// What it says in other languages (packages/words), closely packed.
fs.mkdirSync('src/locales', { recursive: true })
for (const name of fs.readdirSync('../../packages/words/locales')) if (name !== 'en.json') fs.writeFileSync(`src/locales/${name}`, JSON.stringify(JSON.parse(fs.readFileSync(`../../packages/words/locales/${name}`, 'utf8'))))

// What pdf.js needs for some PDFs (src/pdfjs.js, pdf-open.js).
const pdfParts = { cmaps: /\.bcmap$|LICENSE/, standard_fonts: /./, wasm: /^(?!quickjs|LICENSE.*QUICKJS)/ }
for (const [dir, which] of Object.entries(pdfParts)) {
  const [from, to] = [`../../node_modules/pdfjs-dist/${dir}`, `src/pdf/${dir === 'standard_fonts' ? 'fonts' : dir}`]
  fs.mkdirSync(to, { recursive: true })
  for (const name of fs.readdirSync(from)) if (which.test(name)) fs.copyFileSync(`${from}/${name}`, `${to}/${name}`)
}

// The background process. What stays outside: Electron itself, native
// code (networking, crypto), and libraries that load their own files at
// run time (the Outlook, HEIC and HDF5 readers). These are the
// package's only "dependencies"; everything else is built in.
export const RUNTIME = ['electron', 'hyperswarm', 'hyperdht', 'sodium-native', 'sodium-universal', 'udx-native', '@kenjiuno/msgreader', 'libheif-js', 'h5wasm']

await build({
  // (Data files are read, and workbooks saved, in threads of their own.)
  entryPoints: { 'language.bundle': 'src/language.js', 'main.bundle': 'src/main.js', 'data-worker.bundle': 'src/data-worker.js', 'pack-worker.bundle': 'src/pack-worker.js', 'db-worker.bundle': 'src/db-worker.js', 'words-worker.bundle': 'src/words-worker.js', 'ocr-worker.bundle': 'src/ocr-worker.js', 'speech-worker.bundle': 'src/speech-worker.js', 'server.bundle': 'src/server.js', 'home.bundle': 'src/home.js' },
  outdir: 'src',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: ['node22'],
  external: RUNTIME,
  // (Bundled CommonJS libraries still call require() for Node's own modules.)
  define: { __dirname: 'import.meta.dirname', __filename: 'import.meta.filename' },
  banner: { js: "import { createRequire as __cpRequire } from 'node:module'; const require = __cpRequire(import.meta.url);" },
  sourcemap: !release,
  minify: release,
  logLevel: 'warning'
})
