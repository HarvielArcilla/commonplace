# commonDocs

commonDocs writes documents that several people can edit at once. It has two kinds of document, and both support comments, suggested edits, tables, images, math, footnotes and links to other files.

![Two people editing a document in commonDocs, with a live cursor and a comment thread](../images/doc.webp)

## Choose a kind of document

| | Markdown document | Paged document |
|---|---|---|
| Looks like | Continuous text that fits the window | Pages with a paper size and margins |
| Best for | Notes, wikis, specifications | Letters, reports, anything printed |
| Fonts and spacing | One clean style | Yours to choose |
| Headers, footers and columns | No | Yes |
| Stored on disk as | `.md` | `.md` |
| Exports | `.md`, `.docx`, `.odt`, PDF | `.docx`, `.odt`, `.md`, PDF |

## Write

Format with the toolbar or the keyboard. In both kinds of document, Markdown works as you type:

| Type | To get |
|---|---|
| `# `, `## `, `### ` | A heading |
| `- ` or `1. ` | A list |
| `[ ] ` | A checklist item |
| `> ` | A quote |
| `**bold**`, `*italic*`, `` `code` `` | Formatted text |
| `$$x^2$$` | Math within a line |
| `$$$x^2$$$` | Math on its own line |
| `@` | A link to a person, file or date |
| `[[` | A link to a page in this folder, or a new page |

**Copy formatting** applies the look of one passage to the next one you select. The **outline** at the side lists your headings, and selecting one moves there.

### Insert content

- **Tables** can have a header row, merged cells and cells copied from a spreadsheet.
- **Images** can come from your computer or another file.
- **From another file…** inserts a chart, cells, a slide, a drawing, a photo, a map or tasks. It’s a copy that tells you when the original has changed. See [Embedded content](../guide/collaboration.md#embedded-content).
- **Math** is written in LaTeX.
- **Footnote** adds a numbered note. In paged documents, notes appear at the bottom of the page.
- **Table of contents** is built from your headings and stays current.

### Captions, cross-references and citations

These are under **Insert → References**.

- **Caption…** adds a numbered label below a picture or table, such as *Figure 1*. Captions renumber themselves when you add, move or delete one.
- **Cross-reference…** points to a caption or a heading, and changes with it. Select one to go there.
- **Citation…** cites one or more sources, with a page if you want.
- **List of sources cited** adds the bibliography. It lists only what the document cites.
- **Sources and style…** adds, edits and imports sources, and sets the citation style: APA, MLA, Chicago or IEEE.

Sources belong to the document, so everyone who edits it has the same ones. **Import…** reads BibTeX and RIS, which Zotero, Mendeley, EndNote and most journals export.

In a Word or OpenDocument file, caption numbers and references to them are saved as fields that Word and LibreOffice also keep current. Citations and the list of sources are saved as text.

## Style a paged document

**Document styles** sets the font, size, color and spacing of normal text and each heading level. Start from a style set (*Classic*, *Modern*, *Manuscript*, *Compact* or *Heritage*) and adjust it. To make a style match something you’ve already formatted, select that text and choose the command to update that style to match the selection.

**Page setup** has the paper size, orientation, margins (0.25 to 3 inches), one to three columns, and headers and footers. In a header or footer, these are filled in for you:

| Write | Becomes |
|---|---|
| `{page}` | The page number |
| `{pages}` | The number of pages |
| `{title}` | The document’s name |
| `{date}` | Today’s date |

Turn on **Different first page** to leave the header off a cover page.

## Suggest edits

Switch from **Editing** to **Suggesting** in the toolbar. What you type or delete is then shown as a suggestion with your name, and the text itself doesn’t change until someone who can edit accepts it. **Comments** lists every suggestion, with **Accept all** and **Reject all**.

When you export to Word or OpenDocument, choose whether to include suggestions as tracked changes or leave them out. Tracked changes in a Word file you open become suggestions.

## Compare two versions

**••• → Compare with…** adds the differences between this document and another file as suggestions, so you can accept them one at a time. Resolve any existing suggestions first.

## Mail merge

Mail merge writes one letter for each row of a spreadsheet.

1. Put column names in the first row of the spreadsheet, with one recipient per row below.
2. In the document, choose **••• → Mail merge…** and select the spreadsheet.
3. Select a column to insert it at the cursor, such as `Dear {Name},`.
4. Choose **Preview first**, then create one Word file with each letter on a new page, or a separate file for each.

## Build a wiki

Every folder of documents is also a wiki. Type `[[` to link to a page. If no page has that name, commonplace creates one.

- **Properties** describe a page, such as its status, owner or date. They’re stored as YAML front matter, up to 40 for each page.
- **Backlinks** at the end of a page list the pages that link to it.
- **Page list** inserts a list of the folder’s pages that match a filter.

A filter compares properties. Separate conditions with `and`:

```
type = meeting and status = open
```

Sort by a property, such as `title`, or put a minus sign in front for the reverse, such as `-due`.

**Home page** in a folder’s menu adds a page shown at the top of the folder, with lists of its latest updates and decisions.

## Behavior when working together

- Two people can type in the same paragraph. Both sets of changes are kept.
- Bold in one place and new text in the same place combine.
- If two people change the same property or page setting at the same moment, the later one is used, and the other is in the version history.
- Undo reverses only your own changes.

[How changes merge](../CRDTS.md) has the exact rules.

## Files

| | Formats |
|---|---|
| Opens and saves in place | `.docx`, `.docm`, `.dotx`, `.dotm`, `.odt`, `.ott`, `.md` |
| Opens | `.doc` (as text), `.rtf` |
| Exports | `.docx`, `.odt`, `.md`, `.pdf`, a web page |

Content in a Word file that commonDocs doesn’t support is kept in the file and saved with it. Macros in `.docm` files are kept but never run.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| Mod+B, Mod+I, Mod+U | Bold, italic, underline |
| Mod+E | Inline code |
| Mod+K | Link the selected text |
| Mod+F | Find and replace |
| Mod+Alt+M | Comment on the selection |
| Mod+Alt+F | Footnote |
| Mod+Enter | Page break (paged documents) |
