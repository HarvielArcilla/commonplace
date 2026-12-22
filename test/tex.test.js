// LaTeX: what TeX says, made plain; and, where there's a TeX, a document in
// two files typeset, with each line found on its page and back.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readLog } from '../apps/desktop/src/tex/log.js'
import { Typesetter, rootOf, hasTex } from '../apps/desktop/src/tex/index.js'

test('mistakes in plain words, with their lines', () => {
  const log = `This is pdfTeX
./main.tex:4: Undefined control sequence.
l.4 Hi \\nope
             there $x
./parts/two.tex:9: LaTeX Error: \\begin{itemize} on input line 7 ended by \\end{enumerate}.

See the LaTeX manual
LaTeX Warning: Citation \`knuth' on page 1 undefined on input line 12.

LaTeX Warning: Reference \`fig:a' on page 1 undefined on input line 13.

`
  const { mistakes, warnings } = readLog(log, 'main.tex')
  assert.deepEqual(mistakes, [{ file: null, line: 4, says: 'TeX doesn’t know the command \\nope.' }, { file: 'parts/two.tex', line: 9, says: '\\begin{itemize} is closed by \\end{enumerate}.' }])
  assert.deepEqual(warnings, [{ line: 12, says: 'Nothing in the bibliography is called “knuth”.' }, { line: 13, says: 'Nothing is labelled “fig:a”.' }])
  assert.deepEqual(readLog('error: main.tex:3: Undefined control sequence\nerror: halted on potentially-recoverable error as specified', 'main.tex').mistakes, [{ file: null, line: 3, says: 'TeX doesn’t know a command here.' }])
})

test('a document in two files', { skip: !hasTex() && 'no TeX here' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp tex '))
  const tex = new Typesetter()
  try {
    const main = path.join(dir, 'main.tex')
    const part = path.join(dir, 'part.tex')
    fs.writeFileSync(main, '\\documentclass{article}\n\\begin{document}\nFirst words, on the first page.\n\\newpage\n\\input{part}\n\\end{document}\n')
    fs.writeFileSync(part, 'A paragraph in the part.\n\nAnd another below it, a little longer.\n')
    const read = (f) => fs.readFileSync(f, 'utf8')
    assert.equal(rootOf(part, read(part)), main)
    const r = await tex.typeset('part', { file: part, text: read(part) })
    assert.deepEqual([r.pdf.subarray(0, 5).toString(), r.mistakes, r.root], ['%PDF-', [], 'main.tex'])
    const at = tex.placeOf('part', 3)
    assert.equal(at.page, 2)
    assert.deepEqual(tex.lineAt('part', 2, at.x + 40, at.y + 4), { file: null, line: 3 })
    assert.equal(tex.lineAt('part', 1, at.x + 40, 130).file, 'main.tex')
    // Nothing left beside it, and nothing run by it.
    const bad = await tex.typeset('bad', { text: `\\documentclass{article}\n\\usepackage{nosuchpackage}\n\\begin{document}\n\\immediate\\write18{touch "${dir}/ran"}\n\\end{document}` })
    assert.match(bad.mistakes[0].says, /nosuchpackage\.sty isn’t installed/)
    await tex.typeset('worse', { text: `\\documentclass{article}\n\\begin{document}\nHi\\immediate\\write18{touch "${dir}/ran"}\n\\end{document}` })
    assert.deepEqual(fs.readdirSync(dir).sort(), ['main.tex', 'part.tex'])
    await assert.rejects(tex.typeset('lua', { text: '% !TEX program = lualatex\n\\documentclass{article}' }), /LuaLaTeX/)
  } finally { tex.destroy(); fs.rmSync(dir, { recursive: true, force: true }) }
})
