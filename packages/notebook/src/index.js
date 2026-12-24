// commonNotebook app descriptor: what commonDrive needs to create, preview
// and restore notebooks. The notebook itself, and what runs its code, live
// in the desktop app.

import { allCells, initNotebook, preview, addCell, CELLS, NOTEBOOK } from './model.js'

const template = (id, name, description, lang, cells) => ({ id, name, description, build (ydoc) { ydoc.transact(() => { ydoc.getMap(NOTEBOOK).set('lang', lang); for (const [type, text] of cells) addCell(ydoc, { type, text }) }) } })

export const notebookApp = {
  type: 'notebook',
  kind: 'notebook',
  name: 'Notebook',
  description: 'Words, code and what it gives back, together. Runs your own Python, R or Octave, on your computer. Opens and saves .ipynb.',
  schemaVersion: 1,
  exports: ['ipynb'],
  initContent (ydoc) { initNotebook(ydoc) },
  preview,
  words: (ydoc) => allCells(ydoc).map((c) => c.text).join('\n'),
  templates: [
    template('notebook-data', 'Look at some data', 'A table read from a file, summed up and drawn, in Python', 'python', [
      ['markdown', '# What the data says\n\nPut the name of a file next to this notebook below, then press **Shift+Enter** in each cell.'],
      ['code', 'import pandas as pd\n\ndata = pd.read_csv("data.csv")\ndata.head()'],
      ['markdown', '## In numbers'],
      ['code', 'data.describe()'],
      ['markdown', '## Drawn'],
      ['code', 'data.hist(figsize=(9, 5));']
    ]),
    template('notebook-r', 'An R notebook', 'A model fitted and drawn, with data that comes with R', 'r', [
      ['markdown', '# Speed and stopping distance\n\nThe `cars` table comes with R: how far cars of the 1920s took to stop.'],
      ['code', 'summary(cars)'],
      ['code', 'fit <- lm(dist ~ speed, data = cars)\nsummary(fit)'],
      ['code', 'plot(cars, pch = 19)\nabline(fit, lwd = 2)']
    ]),
    template('notebook-octave', 'An Octave notebook', 'Matrices and a signal, for code written for MATLAB or Octave', 'octave', [
      ['markdown', '# Two notes at once\n\nMATLAB’s language, run by Octave, which is free.'],
      ['code', 't = linspace(0, 1, 500);\ns = sin(2*pi*5*t) + 0.5*sin(2*pi*12*t);'],
      ['code', 'plot(t, s, "linewidth", 1.5)\nxlabel("Seconds")'],
      ['markdown', 'Which notes are in it:'],
      ['code', 'f = abs(fft(s))(1:20);\nbar(0:19, f)\nxlabel("Times a second")']
    ])
  ],
  history: { roots: [{ name: CELLS, type: 'map' }, { name: NOTEBOOK, type: 'map' }] }
}

export default notebookApp
