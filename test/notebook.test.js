// Notebooks: .ipynb, .Rmd and .qmd saved in place, and their code run by
// the Python or R that's here (skipped where there's neither).

import test from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { openIpynb, saveIpynb, updateFromIpynb, exportIpynb, readNotebook, editable } from '@commonplace/notebook/ipynb'
import { openRmd, saveRmd, updateFromRmd } from '@commonplace/notebook/rmd'
import { outputsOf } from '@commonplace/notebook/outputs'
import * as nb from '@commonplace/notebook/model'
import { Runs } from '../apps/desktop/src/run/index.js'
import { findLanguage } from '../apps/desktop/src/run/find.js'

const copy = (d) => { const e = new Y.Doc(); Y.applyUpdate(e, Y.encodeStateAsUpdate(d)); return e }
const opened = async (open, bytes) => { const d = new Y.Doc(); await open(d, bytes); return d }

const FILE = Buffer.from(`{
 "cells": [
  {
   "cell_type": "markdown",
   "metadata": {"tags": ["intro"]},
   "source": ["# Caf\\u00e9\\n", "words"]
  },
  {
   "cell_type": "code",
   "execution_count": 1,
   "metadata": {},
   "outputs": [{"data": {"x": 1.0, "text/plain": ["2"]}, "execution_count": 1, "metadata": {}, "output_type": "execute_result"}],
   "source": "1 + 1"
  }
 ],
 "metadata": {"kernelspec": {"display_name": "Mine", "language": "python", "name": "mine"}},
 "nbformat": 4,
 "nbformat_minor": 4
}
`)

test('a notebook is saved with only what changed changed', async () => {
  const base = await opened(openIpynb, FILE)
  assert.equal(await saveIpynb(FILE, base, copy(base)), FILE)
  const now = copy(base)
  const [words, code] = nb.cellIds(now)
  nb.cellText(now, words).insert(0, 'é')
  const out = (await saveIpynb(FILE, base, now)).toString()
  // Its own way of writing letters and numbers, and everything else, stays.
  assert.equal(out, FILE.toString().replace('["# Caf\\u00e9\\n", "words"]', '[\n    "\\u00e9# Caf\\u00e9\\n",\n    "words"\n   ]'))
  nb.setOutputs(now, code, [{ output_type: 'stream', name: 'stdout', text: ['hi\n'] }], 2)
  nb.addCell(now, { text: 'x = 1', after: words })
  nb.moveCell(now, code, -1)
  const said = JSON.parse(await saveIpynb(FILE, base, now))
  assert.deepEqual(said.cells.map((c) => [].concat(c.source).join('')), ['é# Café\nwords', '1 + 1', 'x = 1'])
  assert.deepEqual([said.cells[1].execution_count, said.cells[1].outputs[0].name, said.cells[2].id, said.metadata.kernelspec.name], [2, 'stdout', undefined, 'mine'])
})

test('running a cell again to the same end changes nothing', async () => {
  const bytes = Buffer.from(exportIpynb(await (async () => { const d = new Y.Doc(); const id = nb.addCell(d, { text: '2' }); nb.setOutputs(d, id, [{ output_type: 'execute_result', data: { 'text/plain': ['2'] }, metadata: {}, execution_count: 1 }], 1); return d })()))
  const base = await opened(openIpynb, bytes)
  const now = copy(base)
  nb.setOutputs(now, nb.cellIds(now)[0], [{ metadata: {}, execution_count: 1, output_type: 'execute_result', data: { 'text/plain': ['2'] } }], 1)
  assert.equal(await saveIpynb(bytes, base, now), bytes)
})

test('a notebook changed by something else keeps each cell itself', async () => {
  const d = await opened(openIpynb, FILE)
  const ids = nb.cellIds(d)
  const file = JSON.parse(FILE)
  file.cells.unshift({ cell_type: 'code', execution_count: null, metadata: {}, outputs: [], source: 'first' })
  file.cells[2].source = '1 + 100'
  const next = Buffer.from(JSON.stringify(file))
  await updateFromIpynb(d, next)
  assert.deepEqual(nb.cellIds(d).slice(1), ids)
  assert.deepEqual(nb.allCells(d).map((c) => c.text), ['first', '# Café\nwords', '1 + 100'])
  assert.equal(await saveIpynb(next, d, copy(d)), next)
})

test('old and damaged notebooks are told apart', () => {
  const old = Buffer.from(JSON.stringify({ nbformat: 3, worksheets: [{ cells: [{ cell_type: 'heading', level: 2, source: 'Old' }] }] }))
  assert.equal(editable(old), false)
  assert.equal(readNotebook(old).cells[0].source, '## Old')
  assert.equal(editable(Buffer.from('<<<<<<< HEAD')), false)
  assert.throws(() => readNotebook(Buffer.from('<<<<<<< HEAD')), /couldn’t be read/)
})

const RMD = Buffer.from('---\ntitle: A\n---\n\nWords here.\n\n```r\nnot run\n```\n\n\n```{r plot, echo=FALSE}\nplot(1)\n```\n   \nMore.\n\n~~~{python}\nx = 1\n~~~\n')

test('R Markdown and Quarto are saved a cell at a time', async () => {
  const base = await opened(openRmd, RMD)
  assert.deepEqual(nb.allCells(base).map((c) => [c.type, c.lang, c.head]), [['front', null, null], ['markdown', null, null], ['code', null, 'r plot, echo=FALSE'], ['markdown', null, null], ['code', 'python', 'python']])
  const now = copy(base)
  const ids = nb.cellIds(now)
  nb.setOutputs(now, ids[2], [{ output_type: 'stream', name: 'stdout', text: 'hi' }], 1)
  assert.equal(await saveRmd(RMD, base, now), RMD) // (what it gave back isn't in the file)
  nb.cellText(now, ids[2]).insert(0, 'par()\n')
  nb.addCell(now, { text: 'a ```\n```\nb', after: ids[4] })
  const out = (await saveRmd(RMD, base, now)).toString()
  assert.equal(out, RMD.toString().replace('plot(1)', 'par()\nplot(1)').replace(/~~~\n$/, '~~~\n\n````{r}\na ```\n```\nb\n````\n'))
  assert.equal(nb.moveCell(now, ids[1], -1), false) // (what it says of itself stays first)
  const d = copy(base)
  await updateFromRmd(d, Buffer.from(out))
  assert.deepEqual(nb.cellIds(d).slice(0, 5), ids)
})

test('outputs are sorted into what can be shown', () => {
  const out = outputsOf([
    { output_type: 'stream', name: 'stdout', text: ['10%\r', '100%\n'] },
    { output_type: 'display_data', data: { 'text/plain': 'x', 'image/png': 'AAAA\n' }, metadata: { 'image/png': { width: 40 } } },
    { output_type: 'error', ename: 'E', evalue: 'no', traceback: [] }
  ])
  assert.deepEqual(out.map((o) => [o.kind, o.text ?? o.src ?? o.value]), [['text', '100%'], ['image', 'data:image/png;base64,AAAA'], ['error', 'no']])
})

const CODE = {
  python: { say: 'print("é")\n6 * 7', keep: 'x = 5', use: 'x + 1', wrong: '1 / 0', slow: 'import time\ntime.sleep(30)', quit: 'import os\nos._exit(1)' },
  r: { say: 'cat("é\\n")\n6 * 7', keep: 'x <- 5', use: 'x + 1', wrong: 'stop("no")', slow: 'Sys.sleep(30)', quit: 'quit("no")' },
  octave: { say: 'disp("é")\n6 * 7', keep: 'x = 5;', use: 'x + 1', wrong: 'error("no")', slow: 'pause(30)', quit: 'exit(1)' }
}
// (Octave can't be interrupted without a terminal, so stopping one ends it.)
const ENDS = new Set(['octave'])
for (const lang of ['python', 'r', 'octave']) {
  const here = (await findLanguage(lang)).length > 0
  test(`${lang} runs a cell at a time, stops, and starts again`, { skip: !here && `no ${lang} here` }, async () => {
    const done = new Map()
    const runs = new Runs({ tell: (_doc, { cells }) => { for (const [id, c] of Object.entries(cells)) if (!c.running) done.get(id)?.(c) } })
    const run = (id) => new Promise((resolve) => { done.set(id, resolve); runs.run('doc', { lang, dir: null, cellId: id, code: CODE[lang][id] }) })
    const text = (c) => c.outputs.flatMap((o) => (o.text ? o.text : o.data ? o.data['text/plain'] : [])).join('\n')
    try {
      const said = await run('say')
      assert.equal(said.ok, true)
      assert.match(text(said), /é[\s\S]*42/)
      const [, used] = await Promise.all([run('keep'), run('use')])
      assert.match(text(used), /6/)
      assert.deepEqual(runs.state('doc')[0].variables.map((x) => x[0]), ['x'])
      const wrong = await run('wrong')
      assert.deepEqual([wrong.ok, wrong.outputs[0].output_type], [false, 'error'])
      const slow = run('slow')
      setTimeout(() => runs.stop('doc'), 500)
      assert.equal((await slow).ok, false)
      if (process.platform !== 'win32' && !ENDS.has(lang)) assert.match(text(await run('use')), /6/) // (still there)
      assert.match((await run('quit')).outputs.at(-1).evalue, /stopped by itself/)
      assert.equal((await run('use')).ok, false) // (started again, without x)
    } finally { runs.destroy() }
  })
}

test('Octave draws, keeps what cells made through “clear all” in its own workspace only, and says what’s wrong', { skip: !(await findLanguage('octave')).length && 'no octave here' }, async () => {
  const done = new Map()
  const runs = new Runs({ tell: (_doc, { cells }) => { for (const [id, c] of Object.entries(cells)) if (!c.running) done.get(id)?.(c) } })
  const run = (id, code) => new Promise((resolve) => { done.set(id, resolve); runs.run('doc', { lang: 'octave', dir: null, cellId: id, code }) })
  const said = (c) => c.outputs.flatMap((o) => o.text || []).join('')
  try {
    const plot = await run('a', 'function r = twice (a)\n  r = 2 * a;\nend\nplot (1:twice (5)); title ("Up")')
    assert.ok(plot.ok, JSON.stringify(plot.outputs).slice(0, 500))
    assert.ok(plot.outputs.some((o) => o.data?.['image/png']?.startsWith('iVBOR')), 'a picture')
    assert.match(said(await run('b', 'clear all\nq = 3')), /q = 3/)
    assert.deepEqual(runs.state('doc')[0].variables, [['q', 'double', '3']])
    const wrong = await run('c', 'x = (3\n y')
    assert.match(wrong.outputs.at(-1).evalue, /syntax error/)
    assert.equal((await run('d', 'nothere (3)')).outputs.at(-1).evalue, '\'nothere\' undefined')
  } finally { runs.destroy() }
})
