import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { bring, filesIn, lookAt } from '../apps/desktop/src/bring.js'

// Folders from the computer keep their shape in the Drive, one file that
// can't come in doesn't stop the rest, and a computer's own clutter stays out.
test('adding a folder', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bring-'))
  const put = (rel) => { const at = path.join(root, rel); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, 'x') }
  for (const f of ['Plans/Brief.docx', 'Plans/Pictures/One.png', 'Plans/Pictures/Deep/Two.png', 'Plans/.DS_Store', 'Plans/node_modules/a.js', 'Plans/bad.pdf', 'Plans/~$Brief.docx', 'Plans/main.py']) put(f)
  fs.symlinkSync(root, path.join(root, 'Plans', 'around'))
  const paths = [path.join(root, 'Plans')]
  assert.deepEqual(filesIn(paths).map((f) => [...f.dir, f.name].join('/')), ['Plans/bad.pdf', 'Plans/Brief.docx', 'Plans/main.py', 'Plans/Pictures/Deep/Two.png', 'Plans/Pictures/One.png'])
  assert.deepEqual(lookAt(paths), { files: 5, folders: 1, own: 2, name: null })
  assert.equal(lookAt(['relative.txt']).files, 0)

  const folders = []
  const files = []
  const drive = {
    shared: { isFolder: () => false },
    createFolder: (name, up) => { folders.push([name, up]); return name },
    upload: async (file, { folderId }) => { if (/bad/.test(file)) throw new Error('No.'); files.push([path.basename(file), folderId]); return file }
  }
  const convert = async (file, name, at) => { files.push([`${name}!`, at]); return { docId: name, content: null } }
  const res = await bring(drive, paths, { together: true, convert })
  assert.equal(res.done, 4)
  assert.deepEqual(res.failed, ['bad.pdf: No.'])
  assert.deepEqual(folders, [['Plans', null], ['Pictures', 'Plans'], ['Deep', 'Pictures']])
  assert.deepEqual(files, [['Brief.docx!', 'Plans'], ['main.py!', 'Plans'], ['Two.png', 'Deep'], ['One.png', 'Pictures']])
  files.length = 0
  await bring(drive, [path.join(root, 'Plans', 'Brief.docx')], { convert })
  assert.deepEqual(files, [['Brief.docx', null]])
  fs.rmSync(root, { recursive: true })
})
