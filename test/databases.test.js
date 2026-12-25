// SQLite databases, read a page at a time and changed where they are.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Databases } from '../apps/desktop/src/databases.js'

async function withDb (sql, fn, { write = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-dbtest-'))
  const file = path.join(dir, 'a.db')
  const own = new DatabaseSync(file)
  own.exec(sql)
  const all = new Databases()
  const kept = []
  try {
    const { id, tables } = await all.open({ path: file, write, keep: (b) => kept.push(b) })
    await fn({ own, tables, kept, ask: (what, args) => all.ask(id, what, args), file })
  } finally { await all.destroy(); own.close(); fs.rmSync(dir, { recursive: true, force: true }) }
}

const SQL = `
  PRAGMA journal_mode = WAL;
  CREATE TABLE beds (id INTEGER PRIMARY KEY, name TEXT NOT NULL, size REAL, note, area REAL GENERATED ALWAYS AS (size * 2));
  INSERT INTO beds (name, size, note) VALUES ('North', 1.5, NULL), ('South', 2, 7), ('Glasshouse', NULL, x'0102');
  CREATE TABLE plants (bed INTEGER REFERENCES beds (id), "odd "" name" TEXT, n INTEGER, PRIMARY KEY (bed, n)) WITHOUT ROWID;
  INSERT INTO plants VALUES (1, 'bean', 9007199254740993), (1, 'pea', 2), (2, '${'long '.repeat(200)}', 1);
  CREATE VIEW both_ AS SELECT name, n FROM beds JOIN plants ON bed = id;
  CREATE TABLE keyless (a, rowid);
  INSERT INTO keyless VALUES (1, 'x');
  CREATE VIRTUAL TABLE words USING fts5 (body);
`

test('a database’s tables, and rows a page at a time', () => withDb(SQL, async ({ tables, ask }) => {
  assert.deepEqual(tables.map((t) => [t.name, t.view, t.writable]), [['beds', false, true], ['both_', true, false], ['keyless', false, true], ['plants', false, true], ['words', false, false]])
  assert.deepEqual(tables[0].columns.map((c) => [c.name, c.key, c.fixed]), [['id', true, false], ['name', false, false], ['size', false, false], ['note', false, false], ['area', false, true]])
  assert.equal(tables[3].columns[0].to, 'beds.id')
  assert.equal(await ask('count', { table: 'beds' }), 3)
  assert.deepEqual((await ask('rows', { table: 'beds', from: 1, most: 5 })).map((r) => [r.key, r.cells]), [[[2], [2, 'South', 2, 7, 4]], [[3], [3, 'Glasshouse', null, { bytes: 2 }, null]]])
  assert.deepEqual((await ask('rows', { table: 'beds', sort: { name: 'name', down: true } })).map((r) => r.cells[1]), ['South', 'North', 'Glasshouse'])
  assert.deepEqual((await ask('rows', { table: 'beds', find: 'th' })).map((r) => r.cells[1]), ['North', 'South'])
  assert.equal(await ask('count', { table: 'beds', find: '%' }), 0) // (a sign like any other)
  const plants = await ask('rows', { table: 'plants' })
  assert.deepEqual(plants[1].cells[2], { big: '9007199254740993' })
  assert.equal(plants[2].cells[1].of, 1000)
  assert.equal((await ask('value', { table: 'plants', key: plants[2].key, column: 'odd " name' })).length, 1000)
}))

test('rows changed where they are, and changed back', () => withDb(SQL, async ({ own, ask, kept }) => {
  const read = () => own.prepare('SELECT id, name, size, note FROM beds').all().map((r) => Object.values(r))
  const before = read()
  await ask('set', { table: 'beds', key: [1], column: 'size', value: '3' })
  assert.equal(kept.length, 1) // (what it was, kept once)
  await ask('set', { table: 'beds', key: [2], column: 'note', value: '8' })
  await ask('set', { table: 'beds', key: [1], column: 'name', value: '007' })
  assert.deepEqual(read().slice(0, 2), [[1, '007', 3, null], [2, 'South', 2, 8]])
  const { key } = await ask('set', { table: 'beds', key: [3], column: 'id', value: '30' })
  assert.deepEqual(key, [30])
  await ask('set', { table: 'beds', key, column: 'note', value: null })
  const added = await ask('add', { table: 'beds' })
  assert.deepEqual(added.key, [31])
  await ask('remove', { table: 'beds', keys: [[30], [31]] })
  assert.equal(read().length, 2)
  const big = { table: 'plants', key: [1, { big: '9007199254740993' }] }
  await ask('set', { ...big, column: 'odd " name', value: 'runner bean' })
  assert.equal(own.prepare('SELECT "odd "" name" AS v FROM plants WHERE bed = 1 AND n > 5').get().v, 'runner bean')
  for (let i = 0; i < 8; i++) assert.ok(await ask('undo'))
  assert.equal(await ask('undo'), null)
  assert.deepEqual(JSON.stringify(read()), JSON.stringify(before))
  assert.equal((await ask('redo')).table, 'beds')
  assert.equal(read()[0][2], 3)
  assert.equal(kept.length, 1)
}))

test('what can’t be done says why', () => withDb(SQL, async ({ own, ask }) => {
  await assert.rejects(ask('set', { table: 'beds', key: [1], column: 'area', value: '1' }), /computed|calculated/)
  await assert.rejects(ask('set', { table: 'beds', key: [1], column: 'name', value: null }), /NOT NULL/)
  await assert.rejects(ask('set', { table: 'beds', key: [99], column: 'name', value: 'x' }), /not found|no longer|doesn’t exist|isn’t there|deleted/)
  await assert.rejects(ask('ask', { sql: 'DELETE FROM beds' }), /Queries here are read-only\. To change rows,/)
  await assert.rejects(ask('ask', { sql: 'SELECT nope FROM beds' }), /no such column/i)
  await assert.rejects(ask('rows', { table: 'nope' }), /no longer exists/)
  own.exec('BEGIN IMMEDIATE')
  await assert.rejects(ask('set', { table: 'beds', key: [1], column: 'size', value: '1' }), /Another program/)
  own.exec('ROLLBACK')
  assert.equal(own.prepare('SELECT count(*) AS n FROM beds').get().n, 3)
}))

test('questions in SQL, and changes other programs make', () => withDb(SQL, async ({ own, ask }) => {
  assert.deepEqual(await ask('ask', { sql: 'SELECT count(*), sum(size) FROM beds' }), { columns: ['count(*)', 'sum(size)'], rows: [[3, 3.5]], more: false })
  assert.equal((await ask('ask', { sql: 'WITH RECURSIVE t(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM t) SELECT x FROM t', most: 10 })).more, true)
  const v = await ask('version')
  own.exec("INSERT INTO beds (name) VALUES ('West')")
  assert.notEqual(await ask('version'), v)
  assert.equal(await ask('count', { table: 'beds' }), 4)
}))

test('a copy is only read, and what isn’t a database says so', async () => {
  await withDb(SQL, async ({ tables, ask }) => {
    assert.ok(tables.every((t) => !t.writable))
    await assert.rejects(ask('add', { table: 'beds' }), /This copy is read-only\./)
  }, { write: false })
  const all = new Databases()
  await assert.rejects(all.open({ bytes: Buffer.from('hello there, not a database at all, though long enough') }), /isn’t a SQLite database/)
  await all.destroy()
})
