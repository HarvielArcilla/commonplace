# MCP tools

The [MCP server](mcp.md) offers 15 tools. Each returns text. Start with `list_files` or `search` to get the ID of a file, then use that ID with the others.

| Tool | What it does | Needs |
|---|---|---|
| [`list_files`](#list_files) | Lists the files and folders it was given | Read |
| [`search`](#search) | Finds words inside them | Read |
| [`read_file`](#read_file) | Returns a file as text | Read |
| [`query_table`](#query_table) | Returns records of a table | Read |
| [`read_comments`](#read_comments) | Returns the comments on a file | Read |
| [`mentions`](#mentions) | Returns what you’ve asked the client in comments | Suggest |
| [`comment`](#comment) | Comments on a file, or replies | Suggest |
| [`edit_file`](#edit_file) | Changes a document or code file | Suggest or edit |
| [`create_file`](#create_file) | Creates a file | Edit |
| [`set_cells`](#set_cells) | Sets cells of a spreadsheet | Edit |
| [`change_records`](#change_records) | Adds, changes and deletes records | Edit |
| [`change_tasks`](#change_tasks) | Adds and changes tasks | Edit |
| [`change_slides`](#change_slides) | Changes slides and the boxes on them | Edit |
| [`change_shapes`](#change_shapes) | Changes shapes on a whiteboard or design | Edit |
| [`change_map`](#change_map) | Changes places, routes and areas | Edit |

Examples show the `arguments` of a `tools/call` request.

## list_files

Lists the files and folders you’ve granted, with their IDs, types and what the client may do with each. Shows up to 500 files.

<!-- from the code: tool list_files -->

| Parameter | Type | Required |
|---|---|---|
| `folder` | string | No |
| `name` | string | No |

<!-- end -->

`folder` limits the list to one folder’s contents, by ID. `name` limits it to files with that text in their name.

```json
{ "name": "budget" }
```

```
sheet  Festival budget  id 3f9a…  in Harbour Festival  you may change it  changed 2026-12-20
markdown  Budget notes  id 81c2…  in Harbour Festival  you may suggest changes to it
```

The first word is the type: `markdown` and `paged` documents, `code`, `sheet`, `table`, `project`, `file` for an uploaded file, and others.

## search

Finds words in the contents of the files you’ve granted, and returns up to 25 passages. Uploaded files such as PDFs are included.

<!-- from the code: tool search -->

| Parameter | Type | Required |
|---|---|---|
| `query` | string | Yes |

<!-- end -->

```json
{ "query": "deposit" }
```

## read_file

Returns a file as text. How it looks depends on the type:

| Type | Returned as |
|---|---|
| Document | Markdown |
| Code | The file as it is |
| Spreadsheet | Rows, with their numbers and formulas |
| Table | Its columns, their types and its views. Use `query_table` for the records |
| Project | Its lists and tasks, with their IDs |
| Presentation | Its slides, with a line for each box: its ID, position, text and colors |
| Whiteboard, design | A line for each shape: its ID, position, text and colors |
| Map | A line for each place, route and area |
| Others | Their text |
| Uploaded file | The text found in it, if any |

<!-- from the code: tool read_file -->

| Parameter | Type | Required |
|---|---|---|
| `file` | string | Yes |
| `from` | integer | No |
| `sheet` | string | No |
| `values` | boolean | No |

<!-- end -->

- `from` continues a long file. The first line of the result says which characters it contains.
- `sheet` reads one sheet, by name.
- `values` returns the results of formulas instead of the formulas.

```json
{ "file": "3f9a…", "sheet": "Costs", "values": true }
```

```
Festival budget (sheet)

## Costs
(row number, then the cells from column A)
1: Item,Planned,Actual
2: Stage,4200,4350
3: Lighting,1800,1650
```

For documents and code, the first line includes a **revision**, which `edit_file` needs if you replace the whole text.

## edit_file

Changes a document or a code file. Use one of two forms:

- **`edits`**: each `find` must appear in the file exactly once. This is the better choice, because comments and other people’s changes elsewhere are untouched.
- **`text`** with **`revision`**: replaces everything. It’s refused if the file has changed since that revision.

<!-- from the code: tool edit_file -->

| Parameter | Type | Required |
|---|---|---|
| `file` | string | Yes |
| `edits` | array of objects | No |
| `text` | string | No |
| `revision` | string | No |

<!-- end -->

```json
{
  "file": "81c2…",
  "edits": [
    { "find": "The deposit is due in May.", "replace": "The deposit is due on 15 April." }
  ]
}
```

```
Done. It’s at revision 9c41d07be2aa now.
```

If the client may only suggest, edits to a document become suggestions that wait for someone to accept them. The client continues to see the document with its suggestions applied. A document’s properties, the lines between `---` at the top, can’t be suggested.

## create_file

Creates a file in a folder that you’ve granted with **Can read and edit**.

<!-- from the code: tool create_file -->

| Parameter | Type | Required |
|---|---|---|
| `folder` | string | Yes |
| `title` | string | Yes |
| `kind` | `document`, `code`, `spreadsheet`, `presentation`, `whiteboard`, `design`, `map` | Yes |
| `text` | string | No |

<!-- end -->

- `document` takes Markdown. Link to another page with `[[Page name]]`.
- `code` needs a title with an extension, such as `report.py`.
- `spreadsheet` takes CSV. Values that start with `=` are formulas.
- `presentation` takes an outline. Each line that starts with `# ` begins a slide, and the lines below it become its text.
- `whiteboard` takes a Mermaid flowchart, or nothing.
- `design` and `map` start empty. Add to them with `change_shapes` or `change_map`.

```json
{
  "folder": "c07d…",
  "title": "Ticket sales",
  "kind": "spreadsheet",
  "text": "Day,Tickets,Price,Total\nFriday,320,12,=B2*C2"
}
```

## set_cells

Sets cells by name, as if they were typed. An empty string clears a cell. Rows and columns are added if needed.

<!-- from the code: tool set_cells -->

| Parameter | Type | Required |
|---|---|---|
| `file` | string | Yes |
| `sheet` | string | No |
| `cells` | object | Yes |

<!-- end -->

`sheet` is the name of a sheet. The first one is used if you leave it out.

```json
{
  "file": "3f9a…",
  "sheet": "Costs",
  "cells": { "A4": "Sound", "B4": 2100, "B5": "=SUM(B2:B4)" }
}
```

If a formula results in an error, the result says which cell and which error.

## query_table

Returns records as JSON, one for each line, with their IDs. Values are text, as they appear in the table.

<!-- from the code: tool query_table -->

| Parameter | Type | Required |
|---|---|---|
| `file` | string | Yes |
| `table` | string | No |
| `view` | string | No |
| `find` | string | No |
| `from` | integer | No |
| `limit` | integer | No |

<!-- end -->

- `table` is a table’s name, for a file with several.
- `view` applies the filters and order of one of its views.
- `find` returns only records that contain the words.
- `limit` is 100 by default and at most 500. `from` skips records.

```json
{ "file": "a55e…", "view": "Open deals", "limit": 2 }
```

```
Deals: 14 records, showing 2 from 0
{"id":"r8k2","Name":"Quay Street Café","Stage":"Proposal","Value":"€2,400.00"}
{"id":"p31x","Name":"Harbour Books","Stage":"Negotiation","Value":"€1,150.00"}
```

## change_records

Adds, changes and deletes records in one step. If any part isn’t valid, nothing is changed.

<!-- from the code: tool change_records -->

| Parameter | Type | Required |
|---|---|---|
| `file` | string | Yes |
| `table` | string | No |
| `add` | array of objects | No |
| `update` | array of objects | No |
| `delete` | array of strings | No |

<!-- end -->

Values are set by column name:

| Column type | Write |
|---|---|
| Date | `2027-04-16` |
| Single select, Multi-select | The name of a choice |
| Link to records | The name of the linked record |
| Person | The person’s name |

```json
{
  "file": "a55e…",
  "add": [{ "Name": "Pier Bakery", "Stage": "Lead" }],
  "update": [{ "id": "r8k2", "values": { "Stage": "Won" } }],
  "delete": ["p31x"]
}
```

## change_tasks

Adds tasks to a project, or changes them. It can’t delete tasks.

<!-- from the code: tool change_tasks -->

| Parameter | Type | Required |
|---|---|---|
| `file` | string | Yes |
| `add` | array of objects | No |
| `update` | array of objects | No |

<!-- end -->

- In `add`: `title` (required), `list`, `notes` and `due`.
- In `update`: `id` (required), and any of `title`, `list`, `notes`, `due` and `done`. Set `due` to `null` to remove a date.

Lists are given by name, and dates as `2027-04-16`. Without a list, a task goes to the first one.

```json
{
  "file": "d210…",
  "add": [{ "title": "Order wristbands", "due": "2027-04-16" }],
  "update": [{ "id": "t9f3", "done": true }]
}
```

A completed task that repeats creates the next one, as it does in the app. Changes to tasks are listed in Activity but have no **Restore**.

## change_slides

Adds, changes, moves and deletes slides, and the boxes on them. If any part isn’t valid, nothing is changed. Read the file first for the IDs.

<!-- from the code: tool change_slides -->

| Parameter | Type | Required |
|---|---|---|
| `file` | string | Yes |
| `add` | array of objects | No |
| `update` | array of objects | No |
| `delete` | array of strings | No |
| `add_boxes` | array of objects | No |
| `update_boxes` | array of objects | No |
| `delete_boxes` | array of objects | No |

<!-- end -->

A slide is 960 wide and 540 high, and positions are measured from its top left corner.

| For | Fields |
|---|---|
| A new slide (`add`) | `layout` (`title`, `content`, `section` or `blank`), `title`, `text`, `notes`, `background`, `at`, `boxes` |
| A slide (`update`) | `slide` (its ID), and any of `title`, `text`, `notes`, `background`, `hidden`, `at` |
| A new box (`boxes`, `add_boxes`) | `type` (`text`, `rect`, `round`, `ellipse`, `table` or `chart`), `x`, `y`, `w`, `h`, `text`, `size`, `color`, `fill`, `align`, `bold` |
| A table or chart | `rows`, with headings first. A chart also has `chart` (`column`, `bar`, `line`, `area`, `pie` or `doughnut`) and `title` |
| A box (`update_boxes`) | `slide`, `box` (its ID), and what to change |

In `text`, each line is a paragraph, and a line that starts with `- ` has a bullet. `at` is the slide’s number. Colors are written like `#2f6b55`.

```json
{
  "file": "b71e…",
  "add": [
    {
      "layout": "blank",
      "at": 2,
      "boxes": [
        { "type": "text", "x": 60, "y": 40, "w": 840, "h": 60, "text": "Tickets sold", "size": 34, "bold": true },
        { "type": "chart", "chart": "column", "rows": [["", "2026", "2027"], ["Friday", 280, 320], ["Saturday", 410, 495]] }
      ]
    }
  ]
}
```

## change_shapes

Adds, changes and deletes shapes on a whiteboard or in a design. If any part isn’t valid, nothing is changed.

<!-- from the code: tool change_shapes -->

| Parameter | Type | Required |
|---|---|---|
| `file` | string | Yes |
| `add` | array of objects | No |
| `update` | array of objects | No |
| `delete` | array of strings | No |
| `diagram` | string | No |
| `arrange` | `down`, `right` | No |

<!-- end -->

| | Whiteboard | Design |
|---|---|---|
| Types | `sticky`, `rect`, `ellipse`, `text`, `connector`, and diagram shapes such as `diamond`, `terminal` and `cylinder` | `frame`, `rect`, `ellipse`, `polygon`, `text`, `line` |
| Fields | `x`, `y`, `w`, `h`, `text`, `name`, `color`, `size`, `turn` | The same, and `stroke`, `strokeWidth`, `radius`, `opacity`, `weight`, `align` |

- `diagram` adds a complete Mermaid flowchart and lays it out. For anything with more than a few connected boxes, this is easier than placing them.
- `arrange` lays out everything joined by connectors.
- A `connector` has `from` and `to` instead of a position.
- In a design, `on` places a shape on a frame, and its position is then measured from the frame’s corner.
- `key` names a new shape, so that other new shapes in the same call can refer to it.
- Locked shapes can’t be changed. In a publication, existing shapes can be restyled but not moved, added or deleted.

```json
{
  "file": "e93a…",
  "add": [
    { "type": "frame", "key": "post", "x": 0, "y": 0, "w": 1080, "h": 1080, "name": "Announcement", "color": "#fdfcf9" },
    { "type": "text", "on": "post", "x": 80, "y": 120, "w": 920, "text": "Harbour Festival", "size": 120, "weight": 600 }
  ]
}
```

## change_map

Adds, changes and deletes places, routes and areas on a map.

<!-- from the code: tool change_map -->

| Parameter | Type | Required |
|---|---|---|
| `file` | string | Yes |
| `add` | array of objects | No |
| `update` | array of objects | No |
| `delete` | array of strings | No |

<!-- end -->

Points are `[longitude, latitude]`, as in GeoJSON. A `place` has one point, a `route` at least two, and an `area` at least three. `layer` is a layer’s name. If there’s no layer with that name, it’s created.

```json
{
  "file": "f04d…",
  "add": [
    { "type": "place", "name": "Main stage", "points": [[8.5417, 47.3769]], "layer": "Stages", "color": "#b3372f" }
  ]
}
```

commonplace doesn’t find addresses or directions for a client. It has to know the coordinates.

## read_comments

Returns the comment threads on a file, with their IDs, what each is about, and who wrote each message.

<!-- from the code: tool read_comments --><!-- end -->

```json
{ "file": "81c2…" }
```

## mentions

Returns the threads in which you’ve mentioned the client by name, such as “@Claude is this still right?”. Each stays listed until the client replies with [`comment`](#comment).

<!-- from the code: tool mentions --><!-- end -->

```json
{ "wait": 50 }
```

With `wait`, the call returns as soon as you mention the client, or after that many seconds. A client that calls it repeatedly can answer within a second or two.

Only your own comments count. If someone else in a file writes the client’s name, nothing is passed on.

## comment

Leaves a comment on a file, or replies in a thread. Everyone with the file sees it, under the client’s name and yours: “Claude, for Maya”. Replying to a thread you were mentioned in marks it as answered.

<!-- from the code: tool comment -->

| Parameter | Type | Required |
|---|---|---|
| `file` | string | Yes |
| `text` | string | Yes |
| `thread` | string | No |

<!-- end -->

```json
{ "file": "81c2…", "thread": "5b1e…", "text": "The total on page 2 doesn’t match the budget." }
```

Comments can have up to 4,000 characters. A new comment applies to the whole file, not to a passage.
