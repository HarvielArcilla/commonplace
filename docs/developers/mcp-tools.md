# MCP tools

The [MCP server](mcp.md) offers ten tools. Each returns text. Start with `list_files` or `search` to get the ID of a file, then use that ID with the others.

| Tool | What it does | Needs |
|---|---|---|
| [`list_files`](#list_files) | Lists the files and folders it was given | Read |
| [`search`](#search) | Finds words inside them | Read |
| [`read_file`](#read_file) | Returns a file as text | Read |
| [`query_table`](#query_table) | Returns records of a table | Read |
| [`comment`](#comment) | Comments on a file | Suggest |
| [`edit_file`](#edit_file) | Changes a document or code file | Suggest or edit |
| [`create_file`](#create_file) | Creates a document, code file or spreadsheet | Edit |
| [`set_cells`](#set_cells) | Sets cells of a spreadsheet | Edit |
| [`change_records`](#change_records) | Adds, changes and deletes records | Edit |
| [`change_tasks`](#change_tasks) | Adds and changes tasks | Edit |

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
| Presentation, design and others | Their text |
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
| `kind` | `document`, `code`, `spreadsheet` | Yes |
| `text` | string | Yes |

<!-- end -->

- `document` takes Markdown. Link to another page with `[[Page name]]`.
- `code` needs a title with an extension, such as `report.py`.
- `spreadsheet` takes CSV. Values that start with `=` are formulas.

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

## comment

Leaves a comment on a file, for everyone who has it. The comment ends with the name of the client.

<!-- from the code: tool comment -->

| Parameter | Type | Required |
|---|---|---|
| `file` | string | Yes |
| `text` | string | Yes |

<!-- end -->

```json
{ "file": "81c2…", "text": "The total on page 2 doesn’t match the budget." }
```

Comments can have up to 4,000 characters and apply to the whole file, not to a passage.
