import test from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { addThread, editMessage, readThreads, filesIn, commentLinks } from '@commonplace/core/threads'

test('a comment points to the files it names', () => {
  const [a, b] = ['a'.repeat(32), 'b'.repeat(32)]
  const known = [{ id: a, name: 'Budget' }, { id: b, name: 'Budget, last year' }]
  assert.deepEqual(filesIn('See @Budget, last year', known).map((f) => f.id), [b])
  const ydoc = new Y.Doc()
  const t = addThread(ydoc, { userId: 'c'.repeat(64), text: 'See @Budget', files: filesIn('See @Budget', known) })
  assert.deepEqual(commentLinks(ydoc), [a])
  const [{ messages: [m] }] = readThreads(ydoc)
  editMessage(ydoc, t, m.id, { userId: m.userId, text: 'Never mind', files: filesIn('Never mind', m.files) })
  assert.deepEqual(commentLinks(ydoc), [])
})
