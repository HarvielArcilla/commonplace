// commonNotebook app descriptor: what commonDrive needs to create, preview
// and restore notebooks. The notebook itself, and what runs its code, live
// in the desktop app.

import { $t } from '@commonplace/words'
import { allCells, initNotebook, preview, addCell, CELLS, NOTEBOOK } from './model.js'

const template = (id, name, description, lang, cells) => ({ id, name, description, build (ydoc) { ydoc.transact(() => { ydoc.getMap(NOTEBOOK).set('lang', lang); for (const [type, text] of cells) addCell(ydoc, { type, text }) }) } })

export const notebookApp = {
  type: 'notebook',
  kind: 'notebook',
  name: $t('Notebook'),
  description: $t('Text, code and results together. Runs your own installation of Python, R or Octave. Opens and saves .ipynb.'),
  schemaVersion: 1,
  exports: ['ipynb'],
  initContent (ydoc) { initNotebook(ydoc) },
  preview,
  words: (ydoc) => allCells(ydoc).map((c) => c.text).join('\n'),
  templates: [
    template('notebook-data', $t('Explore data'), $t('Loads a table from a file, summarizes it and plots it, in Python'), 'python', [
      ['markdown', $t('# What the data shows\n\nEnter the name of a file next to this notebook below, then press **Shift+Enter** in each cell.')],
      ['code', 'import pandas as pd\n\ndata = pd.read_csv("data.csv")\ndata.head()'],
      ['markdown', $t('## Summary')],
      ['code', 'data.describe()'],
      ['markdown', $t('## Chart')],
      ['code', 'data.hist(figsize=(9, 5));']
    ]),
    template('notebook-r', $t('R notebook'), $t('Fits and plots a model, using data included with R'), 'r', [
      ['markdown', $t('# Speed and stopping distance\n\nThe `cars` table is included with R. It lists the stopping distances of cars from the 1920s.')],
      ['code', 'summary(cars)'],
      ['code', 'fit <- lm(dist ~ speed, data = cars)\nsummary(fit)'],
      ['code', 'plot(cars, pch = 19)\nabline(fit, lwd = 2)']
    ]),
    template('notebook-octave', $t('Octave notebook'), $t('Matrices and a signal, for code written for MATLAB or Octave'), 'octave', [
      ['markdown', $t('# Two notes at once\n\nWritten in the MATLAB language and run by Octave, which is free.')],
      ['code', 't = linspace(0, 1, 500);\ns = sin(2*pi*5*t) + 0.5*sin(2*pi*12*t);'],
      ['code', 'plot(t, s, "linewidth", 1.5)\nxlabel("Seconds")'],
      ['markdown', $t('Notes detected:')],
      ['code', 'f = abs(fft(s))(1:20);\nbar(0:19, f)\nxlabel("Times a second")']
    ])
  ],
  history: { roots: [{ name: CELLS, type: 'map' }, { name: NOTEBOOK, type: 'map' }] }
}

export default notebookApp
