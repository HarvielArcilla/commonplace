# Files on disk

commonplace can keep a folder as ordinary files on your computer. Other programs can then read and change them, and commonplace merges those changes with everyone else’s.

## Keep a folder as files

By default, My Drive and your shared folders are kept in `~/commonplace`, each in a folder with its own name. To choose a different place, or turn this on or off for one folder, choose **Store as files on this computer…** in its menu.

You can also work the other way around: **Add a folder from this computer** shows a folder that already exists, and **Share this folder…** lets others work in it while its files stay where they are.

## What each file becomes

| In commonplace | On disk | Notes |
|---|---|---|
| Document | `Name.md` | Properties are YAML front matter |
| Spreadsheet | `Name.csv` | The first sheet, with formulas |
| Map | `Name.map.geojson` | |
| Task | `Name.task.md` | |
| Code and text | Its own name | The file itself |
| Uploaded files | Their own names | The files themselves |
| Presentations, designs, songs and other types that commonplace created | Not written as text | Open them in commonplace |

A folder in commonplace is a folder on disk.

## How changes merge

commonplace checks for changes every two seconds. It remembers the version it last wrote, and applies only the difference:

- **A document** is compared block by block. Paragraphs you didn’t touch keep their comments, colors and suggestions.
- **A spreadsheet** is compared cell by cell. A value that starts with `=` is a formula.
- **An uploaded file** that changed becomes a new version. Earlier ones stay in the history.
- **A new file** is added to the folder for everyone.
- **A deleted file** moves to the Trash, where you can restore it.

Changes appear in your name.

### Files you can’t edit

If you can only view a file, it’s read-only on disk. If a program changes it anyway, your version is kept beside it as a new file, and the original is written again.

### What’s ignored

Names that start with a dot (including `.git`), `.DS_Store`, `Thumbs.db`, `desktop.ini`, and files that end in `~`, `.tmp` or `.swp`.

## Write scripts safely

- Write to a temporary name ending in `.tmp`, then rename it. commonplace then never reads a file that’s half written.
- Change only what you need. A script that rewrites every line of a document makes its comments lose their place.
- Give new files an extension. `.md` opens in commonDocs and `.csv` in commonSheets.

```python
from pathlib import Path

page = Path.home() / "commonplace/My Drive/Reports/Status.md"
text = page.read_text(encoding="utf-8")
new = page.with_suffix(".tmp")
new.write_text(text.replace("Status: draft", "Status: final"), encoding="utf-8")
new.replace(page)
```

## Files that stay inside commonplace

A **sealed** folder is stored encrypted on disk and opens only in commonplace. The owner of a shared folder can require this with **Require sealed storage for everyone**, and an organization can require it for all of its folders. A file shared on its own is always sealed.

Sealing controls what commonplace writes to disk. It can’t prevent someone who can read a file from copying what it says.

## Disk space

A folder kept as files uses its space twice: once for commonplace’s own encrypted copy, and once for the files.

Files on disk aren’t protected by your commonplace passphrase. Use your computer’s disk encryption for that.
