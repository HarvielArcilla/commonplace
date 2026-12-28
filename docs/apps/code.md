# commonCode

commonCode edits code and plain text with other people, with highlighting for more than one hundred languages, live previews and Git. It doesn’t run code. To run Python, R or Octave, use [commonNotebook](notebook.md).

![Changes in a Git folder in commonCode, ready to commit](../images/git.webp)

## Edit

The language comes from the file’s name, so include the extension when you create a file. The status bar shows the language, line and column. Any text file up to 8 MB opens. [Code languages](../LANGUAGES.md) lists what’s supported.

You see other people’s cursors and selections. Everyone’s edits merge as they type, and undo reverses only your own.

## Preview

Files that describe a page or a drawing open beside a live preview. Choose **Code**, **Side by side** or **Page**.

| Type | Files |
|---|---|
| Web page | `.html` |
| Markdown and Quarto | `.md`, `.Rmd`, `.qmd` |
| LaTeX | `.tex` |
| Diagrams | `.mmd` (Mermaid), `.dot` and `.gv` (Graphviz) |
| Documentation | `.adoc`, `.rst` |

A web page preview can’t reach the internet or your other files.

## Typeset LaTeX

**Typeset** (Mod+Enter) makes the real pages with the TeX installation on your computer: Tectonic, MacTeX, TeX Live or MiKTeX. Errors link to their lines. Double-click the PDF to go to the source, or choose **Show this line in the PDF** for the reverse.

## Use Git

A folder on your computer that’s tracked with Git has **Files**, **Changes** and **History**. commonCode uses your own Git installation, with the credentials it already has.

| To | Do this |
|---|---|
| Clone a repository | **New → Clone a Git repository** |
| Commit | In **Changes**, select files, write a message and choose **Commit** |
| Pull, push, fetch | Use the buttons at the top. **Publish** sends a new branch |
| Switch or create a branch | Select the branch name |
| Merge | **Merge into…** in the branch menu |
| Resolve a conflict | Open the file, edit between `<<<<<<<` and `>>>>>>>`, then commit |
| Undo changes | **Discard changes…** moves the current version to the Trash |

### Safety

A repository can contain programs that run when you use it. commonCode asks before running a folder’s hooks, and doesn’t use Git in a repository whose settings name programs to run.

## Files

Files are saved exactly as they are, with the same encoding and line endings. In a folder on your computer, changes from other programs are merged into the open file.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| Mod+F | Find and replace |
| Mod+/ | Comment or uncomment lines |
| Alt+↑, Alt+↓ | Move the line |
| Tab, Shift+Tab | Indent, outdent |
| Mod+Enter | Typeset (LaTeX) |
