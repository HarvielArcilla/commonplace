# commonSheets

commonSheets is a spreadsheet with formulas, charts, pivot tables and dashboards. It edits Excel and OpenDocument files in place, and several people can work in the same sheet.

![A budget with a chart in commonSheets](../images/sheet.webp)

## Enter data

Select a cell and type. Enter moves down and Tab moves right. Drag the corner of a selection to copy it or continue a series, such as dates or numbers, and double-click the corner to fill to the end of the data.

**Number format** shows a value as a number, percentage, currency or plain text without changing it. Number formats in Excel files are kept.

The paste menu can paste only values, only formatting, or rows as columns.

## Write formulas

Start with `=`. As you type, commonSheets lists matching functions, and shows what each argument is for.

```
=SUM(B2:B12)
=SUMIFS(D2:D200, B2:B200, "Travel", C2:C200, ">100")
=LET(total, SUM(D2:D200), budget, 5000, budget - total)
```

- A formula can refer to another sheet: `=Costs!B4`.
- A formula that returns several values, such as `SORT` or `FILTER`, fills the cells below and beside it. If something is in the way, it says so.
- **Data → Named ranges…** gives a range a name, so that you can write `=SUM(Costs)`.

The [formula reference](../reference/formulas.md) lists every function.

### Error values

| Error | Meaning |
|---|---|
| `#DIV/0!` | A number is divided by zero |
| `#N/A` | A lookup found nothing |
| `#NAME?` | A function or name isn’t recognized |
| `#REF!` | A cell or sheet it refers to was deleted |
| `#VALUE!` | A value has the wrong type |

If a file contains a formula that commonSheets doesn’t support, the cell keeps showing the result saved in the file and is marked. The formula is preserved for Excel.

## Sort, filter and freeze

**Sort** reorders the rows for everyone. **Filter** affects only your view: other people still see every row, so nobody’s work is hidden by yours. **Freeze** keeps rows or columns in place while you scroll.

## Clean up data

The **Data** menu has the tools for this:

| Tool | What it does |
|---|---|
| Remove duplicate rows… | Deletes rows that repeat an earlier one in the columns you choose. Capitalization is ignored |
| Split text into columns… | Splits at a comma, semicolon, space or any other separator |
| Named ranges… | Names a range for use in formulas |
| Goal seek… | Finds the input value that makes a formula reach a target |

## Control what goes in a cell

**Data validation** adds a dropdown, a checkbox, or a permitted range of numbers. Values that don’t match are marked for everyone. They aren’t blocked, because each copy of the file accepts edits independently.

**Conditional formatting** colors cells that match a rule: greater than, less than, equal to, between, containing text, or not empty. **Color scale** shades numbers from lowest to highest.

### Lock cells

**Data → Locked cells…** prevents cells from being changed by mistake: a range, or the whole sheet with some cells left open. Either everyone who can edit can unlock them, or only the file’s owner.

> [!NOTE]
> Locking prevents mistakes. It isn’t security. To control who can edit at all, share the file as view only.

## Chart

Select the cells, including headings, and choose **Insert a chart**. The first row names each series and the first column labels the points. Types are columns, bars, line, area, pie, doughnut and scatter, with series side by side, stacked, or stacked to 100%.

**Edit chart…** also shows a series **As a line** over columns, places it **On the right axis**, and adds a trend line to a scatter chart.

A chart shows up to 16 series and 500 points. Copy one into a document or a slide, and it can be updated when the data changes.

## Summarize with a pivot table

1. Select a table with a header row and choose **Pivot table**.
2. Choose up to three columns to group by, and optionally one to spread across.
3. Choose up to four values, each with a calculation: sum, count, average, minimum, maximum or share of total. Dates can be grouped by day, month or year.
4. Choose **Summarize**.

The result is a new sheet of ordinary formulas, so it follows the data. When new groups appear, choose **Update groups** there.

## Print

**Print setup…** sets the paper, orientation, margins, scale, print area, header and footer, with a preview of the pages. A sheet can be fitted to one page, or to the width of a page. Frozen rows and columns repeat on every page. The setup is saved with the sheet and in Excel files. **Save as PDF…** uses it.

## Dashboards

A dashboard is a separate file that shows figures, charts, tables and text from several sources: spreadsheets, tables, projects, and data files such as Parquet or SQLite.

- Choose **New → Dashboard**, then **Add a chart** and a source file.
- Drag a tile to move it, and its edge to resize it. A dashboard holds up to 100 tiles.
- A figure can be compared with the previous period.
- Select a bar to filter every tile that uses the same source, or add a filter that everyone can use. A person’s filters affect only their own view.

> [!IMPORTANT]
> Everyone who can see a dashboard sees its results, even without access to the source file. They see the calculated figures, not the rows behind them.

Each source can have up to 200,000 rows.

## Behavior when working together

- Two people editing different cells never conflict.
- If two people change the same cell at the same moment, one value is used and the other is offered under **Review conflicts**.
- Inserting a row while someone types in another keeps both, and formulas adjust.

## Files

| | Formats |
|---|---|
| Opens and saves in place | `.xlsx`, `.xlsm`, `.xltx`, `.xltm`, `.ods`, `.ots`, `.csv`, `.tsv` |
| Opens | `.xls` |
| Exports | `.xlsx`, `.ods`, `.csv` (one sheet) |

When a `.csv` or `.tsv` is saved in place, only the values you changed are rewritten. Its encoding, separators and line endings stay the same.

## Limits

| | |
|---|---|
| Filled cells in a workbook | 600,000 |
| Pivot table groups | 2,000 down, 60 across |
| Dropdown options | 200 |

## Keyboard shortcuts

| Keys | Action |
|---|---|
| Enter or F2 | Edit the cell |
| Tab | Next cell |
| Mod+Arrow | Jump to the edge of the data |
| Mod+D, Mod+R | Fill down, fill right |
| Mod+Shift+V | Paste values only |
| Mod+; | Today’s date |
| Mod+F, Mod+H | Find, find and replace |
| Space | Toggle a checkbox cell |
| Delete | Clear the selected cells |
