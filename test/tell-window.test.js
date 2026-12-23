// What the window is told when the Drive changes: only the files that did.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TellWindow } from '../apps/desktop/src/tell-window.js'

test('the window hears only of files that changed, and nothing is lost in between', async (t) => {
  let files = [{ docId: 'a', title: 'A' }, { docId: 'b', title: 'B' }]
  let slow = 0
  const heard = []
  const tell = new TellWindow(() => { const end = Date.now() + slow; while (Date.now() < end); return { files, rest: ['me'] } }, (diff, me) => heard.push({ changed: diff.changed.map((f) => f.docId), gone: diff.gone, me }))
  t.after(() => tell.stop())
  assert.equal(tell.all(files), files)
  files = [{ docId: 'a', title: 'A' }, { docId: 'b', title: 'Bee' }, { docId: 'c', title: 'C' }]
  slow = 20
  tell.soon()
  assert.deepEqual(heard, [{ changed: ['b', 'c'], gone: [], me: 'me' }])
  // Changes that come while it rests are told together, after.
  files = files.slice(1)
  tell.soon()
  files = [files[0], { docId: 'c', title: 'Sea' }]
  tell.soon()
  assert.equal(heard.length, 1)
  await new Promise((resolve) => setTimeout(resolve, 300))
  assert.deepEqual(heard[1], { changed: ['c'], gone: ['a'], me: 'me' })
  assert.equal(heard.length, 2)
})
