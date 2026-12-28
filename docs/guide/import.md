# Import from another app

commonplace can bring in a Notion workspace, an Obsidian vault, a Google Drive, projects from Jira and Trello, and ordinary folders of files. Your originals aren’t changed.

Choose **New → Import from another app…** and select where your files are.

| From | What becomes editable | What isn’t transferred |
|---|---|---|
| Notion | Pages, images, callouts, databases | Comments |
| Obsidian | Notes, links, images, properties, canvases | Plug-in data |
| Google Drive | Documents, spreadsheets, slides | Comments, sharing settings, Google Forms |
| Jira | Tasks, epics, sprints, priorities | Attachments |
| Trello | Cards, lists, labels, checklists, due dates | Attachments |

An import creates a folder with the same structure, and ends with a report of anything it couldn’t convert. One import can have up to 5,000 files.

## Notion

1. In Notion, open **Settings → General** and choose **Export all workspace content**. For one page, use its ••• menu.
2. Choose **Markdown & CSV** and include subpages.
3. Notion emails you a `.zip` file. Choose it in commonplace without unpacking it.

Links between pages continue to work. Each database becomes a table in [commonTables](../apps/tables.md), and each of its records that has content is linked to a page.

## Obsidian

Choose your vault’s folder. `[[links]]`, embedded images, properties and callouts are kept, and canvases become whiteboards.

To keep using Obsidian as well, don’t import. Choose **Add a folder from this computer** instead. Both apps then work on the same files.

## Google Drive

1. Go to [takeout.google.com](https://takeout.google.com), choose **Deselect all**, and select **Drive**. For one folder, right-click it in Google Drive and choose **Download**.
2. Keep the default formats: Word, Excel and PowerPoint.
3. Choose all of the `.zip` files that Google sends, together.

A link from one document to another is kept if its text is the name of that file. Files that exist only online, such as Google Forms, are listed in the report.

## Jira and Trello

Export issues from Jira as `.csv`, or a board from Trello as `.json`, and add the file with **New → Add files…**. commonplace creates a project from it. The people that tasks were assigned to are named in each task’s notes, because they aren’t matched to people on commonplace.

## Office files

Add Word, Excel, PowerPoint and OpenDocument files with **New → Add files…**. commonplace asks whether to convert them for editing together or keep them as they are. See [Add files](../apps/drive.md#add-files).
