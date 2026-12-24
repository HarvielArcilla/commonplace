import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as Y from 'yjs'
import JSZip from 'jszip'
import { readPage, fillPage, relink } from '@commonplace/docs/from-apps'
import { toMarkdown } from '@commonplace/docs/markdown-out'
import { zipIndex, unzipTo } from '@commonplace/formats/unzip'
import { reader, text } from '@commonplace/tables/values'
import { allShapes } from '@commonplace/whiteboard/model'
import { movesFrom, moveIn } from '../apps/desktop/src/move-in.js'

const markdownOf = (ydoc) => toMarkdown(ydoc.getXmlFragment('content'))
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'move-'))
const write = (root, files) => { for (const [rel, s] of Object.entries(files)) { const at = path.join(root, rel); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, s) } }
// A Drive that's only documents by id.
function pretend () {
  let n = 0
  const docs = new Map()
  const folders = new Map()
  return {
    docs,
    folders,
    shared: { isFolder: () => false },
    createFolder: (name, up) => { const id = `d${++n}`; folders.set(id, { name, up }); return id },
    async create (type, title, { folderId, build }) { const id = `f${++n}`; const ydoc = new Y.Doc(); build?.(ydoc); if (type === 'table') (await import('@commonplace/tables/model')).initTables(ydoc); docs.set(id, { type, title, folderId, ydoc }); return id },
    async upload (file, { folderId, name }) { const id = `u${++n}`; docs.set(id, { type: 'file', title: name, folderId, file }); return id },
    getDoc: (id) => docs.get(id),
    named: (title, type = null) => { const [id, d] = [...docs].find(([, x]) => x.title === title && (!type || x.type === type)) || []; return d && { id, ...d } }
  }
}
const run = async (paths, options = {}) => { const drive = pretend(); const tmp = temp(); try { return { drive, report: await moveIn({ drive, paths, tmp, convert: async () => null, picture: async (f) => `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`, ...options }) } } finally { fs.rmSync(tmp, { recursive: true }) } }
const chips = (ydoc) => { const out = []; const walk = (n) => { for (const c of n.toArray()) if (c instanceof Y.XmlElement) { if (c.nodeName === 'chip') out.push([c.getAttribute('kind'), c.getAttribute('ref'), c.getAttribute('label')]); walk(c) } }; walk(ydoc.getXmlFragment('content')); return out }

test('an Obsidian vault keeps its links, pictures, properties and canvases', async () => {
  const root = path.join(temp(), 'Second brain')
  write(root, {
    '.obsidian/app.json': '{}',
    'Home.md': '---\ntags:\n  - work\n  - home\nstatus: draft\n---\n# Welcome\nSee [[Projects/Boat|the boat]] and [[Paint]].\nNext line.\n\n![[mast.png|300]]\n\n> [!warning] Careful\n> It is wet.\n\nNot written: [[Someday]]. Also `[[Paint]]` in code, and [a file](Projects/plan.pdf).\n\n```\n[[Paint]]\n```\n\n| a | b |\n| --- | --- |\n| [[Paint\\|colours]] | 2 |\n',
    'Projects/Boat.md': 'Back [[Home]], [[Boat#Rigging]] and [gone](nowhere.md).',
    'Notes/Paint.md': 'Red ^abc123',
    'Projects/plan.pdf': '%PDF',
    'assets/mast.png': 'PNG',
    'assets/loose.png': 'PNG2',
    'Map.canvas': JSON.stringify({ nodes: [{ id: 'a', type: 'text', text: '**Hello** [[Home]]', x: 0, y: 0, width: 200, height: 100 }, { id: 'b', type: 'file', file: 'Projects/Boat.md', x: 300, y: 0, width: 200, height: 100 }], edges: [{ id: 'e', fromNode: 'a', toNode: 'b', label: 'then' }] })
  })
  assert.equal(movesFrom([root]), 'obsidian')
  const { drive, report } = await run([root])
  const home = drive.named('Home')
  const boat = drive.named('Boat')
  const paint = drive.named('Paint')
  assert.deepEqual(chips(home.ydoc), [['page', boat.id, 'the boat'], ['page', paint.id, 'Paint'], ['page', '', 'Someday'], ['file', drive.named('plan.pdf').id, 'a file'], ['page', paint.id, 'colours']])
  assert.deepEqual(chips(boat.ydoc), [['page', home.id, 'Home'], ['page', boat.id, 'Boat, Rigging']])
  assert.deepEqual(home.ydoc.getMap('props').toJSON(), { tags: 'work, home', status: 'draft' })
  const md = markdownOf(home.ydoc)
  assert.match(md, /`\[\[Paint\]\]` in code/)
  assert.match(home.ydoc.getXmlFragment('content').toString(), /data:image\/png;base64,UE5H"/)
  assert.match(md, /\*\*Careful\*\*/)
  assert.equal(markdownOf(paint.ydoc).trim(), 'Red')
  assert.equal(drive.folders.get(drive.folders.get(boat.folderId).up).name, 'Second brain')
  assert.equal(drive.named('mast.png'), undefined)
  assert.ok(drive.named('loose.png'))
  assert.equal(allShapes(drive.named('Map').ydoc).length, 3)
  assert.deepEqual([report.pages, report.boards, report.pictures, report.files, report.broken.map((b) => b.to), report.failed], [3, 1, 1, 2, ['nowhere.md'], []])
})

const A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1'
const B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2'
const C = 'ccccccccccccccccccccccccccccccc3'
const D = 'ddddddddddddddddddddddddddddddd4'

test('a Notion export keeps its links, and its databases are tables', async () => {
  const inner = new JSZip()
  const files = {
    [`Home ${A}.md`]: `# Home base\n\nSee [Launch](Tasks%20${B}/Launch%20${C}.md), [Paint](Tasks%20${B}/Paint%20${D}.md), [Tasks](Tasks%20${B}.csv) and [elsewhere](https://www.notion.so/Home-${A}).\n\n<aside>\n💡 Mind the gap\n</aside>\n\n![x](Home%20${A}/pic.png)\n`,
    [`Home ${A}/pic.png`]: 'PNG',
    [`Tasks ${B}.csv`]: '\uFEFFName,Status\nLaunch,Doing\n',
    [`Tasks ${B}_all.csv`]: `\uFEFFName,Status,Due,Cost,Needs\nLaunch,Doing,"April 16, 2027",$20,Paint (Paint%20${D}.md)\nPaint,Done,,5,\nSand,Done,"May 1, 2027",7,"Paint (Paint%20${D}.md), Launch (Launch%20${C}.md)"\nSail,Doing,,9,\n`,
    [`Tasks ${B}/Launch ${C}.md`]: '# Launch\n\nStatus: Doing\nDue: April 16, 2027\nCost: $20\n\nIt goes in the water.\n',
    [`Tasks ${B}/Paint ${D}.md`]: '# Paint\n\nStatus: Done\nCost: 5\n'
  }
  for (const [k, v] of Object.entries(files)) inner.file(`Private & Shared/${k}`, v)
  const outer = new JSZip()
  outer.file('ExportBlock-1234-Part-1.zip', await inner.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
  const zip = path.join(temp(), 'Export.zip')
  fs.writeFileSync(zip, await outer.generateAsync({ type: 'nodebuffer' }))
  assert.equal(movesFrom([zip]), 'notion')
  const { drive, report } = await run([zip])
  assert.deepEqual(report.failed, [])
  const [home, launch, tasks] = [drive.named('Home base'), drive.named('Launch'), drive.named('Tasks')]
  assert.equal(tasks.type, 'table')
  assert.equal(drive.named('Paint'), undefined)
  assert.deepEqual(chips(home.ydoc), [['page', launch.id, 'Launch'], ['file', tasks.id, 'Paint'], ['file', tasks.id, 'Tasks'], ['page', home.id, 'elsewhere']])
  assert.equal(markdownOf(launch.ydoc).trim(), 'It goes in the water.')
  assert.match(markdownOf(home.ydoc), /> 💡 Mind the gap/)
  const r = reader(tasks.ydoc)
  const t = r.tables[0]
  const row = r.records(t.id)[0]
  assert.deepEqual(t.fields.map((f) => [f.name, f.type]), [['Name', 'text'], ['Page', 'file'], ['Status', 'choice'], ['Due', 'date'], ['Cost', 'text'], ['Needs', 'choices']].map((x) => (x[0] === 'Cost' ? ['Cost', 'number'] : x)))
  assert.deepEqual(t.fields.map((f) => text(f, r.value(t.id, row, f), { plain: true })), ['Launch', 'Launch', 'Doing', '2027-04-16', '20', 'Paint'])
  assert.deepEqual([report.pages, report.tables, report.records, report.pictures], [2, 1, 4, 1])
})

test('from Google Drive: links by name, and shortcuts said to be left', async () => {
  const root = path.join(temp(), 'Takeout')
  write(root, { 'Drive/Plan.docx': 'x', 'Drive/Brief.docx': 'y', 'Drive/Costs.gsheet': '{"doc_id":"abc"}', 'archive_browser.html': '' })
  assert.equal(movesFrom([root]), 'google')
  const drive = pretend()
  const convert = async (file, name, folderId) => {
    const docId = await drive.create('paged', name.replace('.docx', ''), { folderId })
    fillPage(drive.getDoc(docId).ydoc, readPage('Read **the** [Brief](https://docs.google.com/document/d/abc/edit) or [this](https://docs.google.com/document/d/zzz/edit).'))
    return { docId }
  }
  const { report } = await run([root], { drive, convert })
  assert.equal(report.links, 2)
  assert.deepEqual(chips(drive.named('Plan').ydoc), [['file', drive.named('Brief').id, 'Brief']])
  assert.deepEqual(report.left.map((l) => l.name), ['Costs.gsheet'])
  assert.equal(relink(drive.named('Plan').ydoc, () => null), 0)
})

test('a zip can’t write outside its folder, or more than it says', async () => {
  const zip = new JSZip()
  zip.file('../../out.txt', 'no'); zip.file('a/<b>.txt', 'yes')
  const dir = temp()
  const at = path.join(dir, 'x.zip')
  const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', createFolders: false })
  fs.writeFileSync(at, bytes)
  const into = path.join(dir, 'into')
  assert.deepEqual((await unzipTo(at, into)).map((e) => path.relative(into, e.file)), ['out.txt', path.join('a', '_b_.txt')])
  assert.equal(fs.readFileSync(path.join(into, 'out.txt'), 'utf8'), 'no')
  const lying = zipIndex(at).map((e) => ({ ...e, size: 1 }))
  await assert.rejects(unzipTo(at, into, { index: lying }), /damaged/)
  fs.writeFileSync(at, bytes.subarray(0, 40))
  assert.throws(() => zipIndex(at), /damaged/)
})
