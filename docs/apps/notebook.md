# commonNotebook

commonNotebook combines text, math, code and results. It edits Jupyter, R Markdown and Quarto files in place, and runs code with the Python, R or Octave on your own computer.

![Python code and a plot in commonNotebook](../images/notebook.webp)

## Before you start

commonNotebook doesn’t include a language. Install one first:

| Language | Needs |
|---|---|
| Python | Python 3. If the notebook’s folder has a `.venv`, that’s used |
| R | R |
| Octave | GNU Octave, which also runs most MATLAB code |

Packages such as `pandas` or `matplotlib` come from your installation.

## Run code

Press Shift+Enter in a cell. The first time you run a notebook, commonplace asks for permission.

> [!WARNING]
> Code in a notebook can do anything you can do on your computer, including reading and deleting files. Run only notebooks you trust.

- **Run all** runs every cell in order, and **Run this cell and all below** starts from one.
- **Stop** interrupts the running cell.
- **Restart** clears all variables and keeps the saved output.
- **Variables** in the sidebar lists what’s defined.

Code runs in the notebook’s folder, so relative file names work.

## Write text

Text cells use Markdown, with math between `$` signs. Headings appear in the sidebar.

## Work with others

Everyone sees text, code and output as they change. Code runs only on the computer of the person who runs it, with that person’s files and packages, so two people can get different results. Someone who opens a shared notebook never runs code by opening it.

## Output

Tables, images and errors are saved in the notebook. Output over 4 MB for one cell is shown until you close the notebook, but not saved. Scripts and interactive widgets in output don’t run.

## Files

| | Formats |
|---|---|
| Opens and saves in place | `.ipynb`, `.Rmd`, `.qmd` |
| Exports | `.ipynb`, for Jupyter, Colab and VS Code |

Notebooks in the format used before 2015 need to be opened and saved in Jupyter first.

## Keyboard shortcuts

Press Esc to select a cell instead of typing in it, and Enter to type again.

| Keys | Action |
|---|---|
| Shift+Enter | Run the cell and go to the next |
| Mod+Enter | Run the cell |
| Alt+Enter | Run the cell and add one below |
| Ctrl+Shift+- | Split the cell at the cursor |
| ↑ ↓ or K J | Previous or next cell |
| A, B | Add a cell above or below |
| M, Y | Convert to text or code |
| D, then D | Delete the cell |
