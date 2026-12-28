# commonTables

commonTables is a database for structured records, such as customers, inventory or a content plan. Columns have types, records link to each other, and the same records can be shown in several ways.

![Deals grouped by stage in commonTables](../images/tables.webp)

## Build a table

Choose **New → Table**, or import a `.csv` file. A file can contain several tables, listed at the side with their views and pages.

To add many records at once, copy cells from a spreadsheet and paste them into the grid. Links and choices are matched by name.

## Column types

| Type | Holds |
|---|---|
| Text, Long text | Words, on one line or several |
| Number | A number, currency or percentage. Can also number new records automatically |
| Checkbox | Yes or no |
| Single select, Multi-select | One or more of a list of colored choices |
| Date | A day, with or without a time |
| Person | Someone who has the file |
| Place | A town, coordinates or a map link |
| File | Files in your Drive |
| Web address, Email, Phone | A link you can select |
| Rating | Stars |
| Link to records | Records in another table, in this file or a different one |
| Backlink | The records that link here |
| Lookup | A column from the linked records |
| Rollup | A total, count or average of a column of the linked records |
| Formula | A calculation from other columns |
| Date created, Last modified, Created by | Filled in for you |

### Formulas

A formula refers to columns by name in braces, and uses the same functions as commonSheets:

```
{Price} * {Quantity}
IF({Due} < TODAY(), "Late", "On time")
```

### Links between tables

A link connects a record to records in another table. Turn on **Also show it there** to add the matching backlink. Then a lookup can show a customer’s city on their order, and a rollup can total the orders of each customer.

If the other table is in a file that some people can’t open, they see only the names of the linked records.

### Automatic numbers

A number column can number new records, with a prefix and a minimum number of digits, such as `INV-0001`. If two people add a record while disconnected and both receive the same number, both are flagged so that one can be changed.

## Views

Each view has its own filters, sorting, grouping, colors and hidden columns. Everyone with the file sees the same views.

| View | Shows | Needs |
|---|---|---|
| Grid | Rows and columns | |
| Board | Cards in columns, which you drag to change the value | A single-select column |
| Calendar | Records by date | A date column |
| Gallery | A card for each record | |
| Map | Records on a map | A place column |

Filters can match all or any of several conditions. A grid can show a count, sum, average, lowest or highest value under each column.

Place names are looked up in a built-in list of 23,000 towns and cities, so nothing is sent anywhere. Check the results, because some names exist in more than one country.

## Print records

A **page** is a layout that every record fills in, such as an invoice, a letter or a sheet of labels.

1. Choose **New page** in the sidebar.
2. Add text with column names in braces (`Dear {Client},`), columns with their labels, a table of linked records with totals, or an image such as a logo.
3. Drag items to arrange them, and select one to change its size and alignment.
4. Choose **Save as PDF** for this record or for every record in a view.

A line whose columns are all empty is left out.

## Use the records elsewhere

- **Insert → From a spreadsheet or a table** places a view in a document or presentation.
- A [dashboard](sheets.md#dashboards) can chart a table.
- A [form](forms.md) can add each response as a record.
- An [automation](../guide/automations.md) can act when a record changes.

## Behavior when working together

Two people can change different columns of the same record without conflict. If both change the same value at the same moment, one is used and the other is kept in the history. Deleting a record that someone else is editing deletes it for everyone. Undo or the version history brings it back.

## Files and limits

Imports and exports `.csv`. Notion databases import as tables with their links. A file holds up to 50,000 records.
