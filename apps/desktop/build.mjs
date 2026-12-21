// Bundles the window UI. The background process runs unbundled from src/.
import { build } from 'esbuild'

await build({
  entryPoints: { app: 'renderer/app.js', vendor: 'renderer/vendor.css' },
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
  sourcemap: true,
  minify: process.env.NODE_ENV === 'production',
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
