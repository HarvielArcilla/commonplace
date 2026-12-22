import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import zlib from 'node:zlib'
import { readData, finish } from '@commonplace/formats/data'

// Small files written by each format's own tools (pandas, pyarrow, haven's
// library, SciPy, h5py), gzipped.
const files = JSON.parse(fs.readFileSync(new URL('./fixtures/data-files.json', import.meta.url), 'utf8'))
const bytes = (name) => zlib.gunzipSync(Buffer.from(files[name], 'base64'))
const read = async (name) => (await readData(bytes(name), name.split('.').pop())).map(finish)
const BEDS = [['north', '41.5'], ['south', ''], ['', '38.25']]

test('Data files: the same table, from every kind that can hold it', async () => {
  for (const name of ['a.parquet', 'a.feather', 'a.dta', 'a.sav', 'a.rds', 'a.avro']) {
    const [t] = await read(name)
    assert.deepEqual(t.columns.slice(0, 2).map((c) => c.name), ['bed', 'height'], name)
    assert.deepEqual(t.rows.map((r) => r.slice(0, 2)), BEDS, name)
    assert.equal(t.total, 3, name)
    if (t.columns[2]) assert.deepEqual(t.rows.map((r) => r[2]), ['2026-03-01', '2026-03-09', '2026-04-02'], name)
    if (/dta|sav/.test(name)) assert.equal(t.columns[1].label, 'Height in cm')
  }
})

test('Data files: grids keep their shape', async () => {
  const [grid, who] = await read('a.mat')
  assert.deepEqual(grid.rows, [['1', '2', '3'], ['4', '5', '6']])
  assert.deepEqual(who.rows, [['Maya']])
  assert.deepEqual((await read('a.npy'))[0].rows, [['0', '1', '2'], ['3', '4', '5']])
  const h5 = await read('a.h5')
  assert.deepEqual(h5.find((t) => t.name === 'run/counts').rows.flat(), ['0', '1', '2', '3', '4'])
})

test('Data files: what can’t be read safely says so', async () => {
  // Packed a way that isn't built in: said, never shown as made-up numbers.
  const odd = (await read('a.h5')).find((t) => t.name === 'odd')
  assert.equal(odd.columns.length, 0)
  assert.match(odd.note, /couldn’t be read/)
  await assert.rejects(readData(bytes('obj.npy'), 'npy'), /can run code/)
  // Cut short or full of noise: an error, in words, and never a hang.
  for (const name of Object.keys(files)) {
    const whole = bytes(name)
    for (const bad of [whole.subarray(0, Math.floor(whole.length / 3)), Buffer.alloc(300, 7), Buffer.alloc(0)]) {
      const got = await readData(bad, name.split('.').pop()).then(() => null, (err) => err)
      if (got) assert.match(got.message, /[.]$/, name)
    }
  }
})

test('Data files: each column summed up', () => {
  const t = finish({ name: 'T', columns: [{ name: 'n', values: [1, 2, null, 9] }, { name: 'w', values: ['a', 'a', '', 'b'] }] })
  assert.deepEqual([t.columns[0].kind, t.columns[0].summary.min, t.columns[0].summary.max, t.columns[0].summary.mean, t.columns[0].summary.median, t.columns[0].summary.missing], ['number', 1, 9, 4, 2, 1])
  assert.deepEqual([t.columns[1].summary.distinct, t.columns[1].summary.top[0], t.columns[1].summary.missing], [2, ['a', 2], 1])
})

test('Data files: JSON Lines, with lines that aren’t', async () => {
  const [t] = (await readData(Buffer.from('{"a":1}\nnot json\n\n{"a":2,"b":"x"}\n'), 'jsonl')).map(finish)
  assert.deepEqual(t.columns.map((c) => c.name), ['a', 'b'])
  assert.deepEqual(t.rows, [['1', ''], ['2', 'x']])
  assert.match(t.note, /^1 line /)
})
