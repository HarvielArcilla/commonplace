# commonDrive

commonDrive holds every file you own or that someone has shared with you. It organizes them in folders, searches their contents, and opens each one in its own tab.

![A folder in commonDrive with photos, a map, a presentation and a poster, shown as tiles](../images/drive.webp)

## Add files

| To | Choose |
|---|---|
| Create something new | **New**, then the type of file |
| Add files from your computer | **New → Add files…**, or drag them into the window |
| Copy a whole folder in | **New → Add a folder…** |
| Work with a folder where it already is | **On this computer → Add a folder from this computer** |
| Bring in Notion, Obsidian or Google Drive | **New → Import from another app…** ([details](../guide/import.md)) |
| Open something shared with you | **New → Join with an invite…** |

When you add an Office, OpenDocument or similar file, commonplace asks what to do with it:

- **Convert to edit together** makes a commonplace file that several people can edit at the same time.
- **Keep original format** adds the file unchanged. You can view, share and download it, and make an editable copy later.

> [!NOTE]
> A Word, Excel or PowerPoint file in a folder on your computer doesn’t need converting. It opens for editing where it is, and is saved in its own format.

## Kinds of folder

| Folder | Who has it | Use it for |
|---|---|---|
| **Folder** | Only you | Organizing your own Drive |
| **Shared folder** | Everyone you invite | Work that a group does together. Everyone gets everything inside, including files added later |
| **Project** | The same people as its folder | A shared folder with a goal, tasks and a timeline ([commonProjects](projects.md)) |
| **Folder on this computer** | Whoever uses the computer | Files you want to leave where they are, such as your Desktop |

Moving a file into a shared folder shares it with everyone there. Moving it out ends the access they had through the folder. commonplace says so and asks before either one.

### Store a folder as ordinary files

Any folder can also be kept as real files on your disk, so that other programs can open them. Choose **Store as files on this computer…** in its menu. Edits go both ways: a change made in another program is merged with everyone else’s. See [Files on disk](../developers/files-on-disk.md).

The owner of a shared folder can choose **Require sealed storage for everyone**. Its files can then be opened only in commonplace, on every computer.

## Find things

**Search** (Ctrl+K or ⌘K) looks in four places at once: file names, file contents, tasks and projects, and commands. Select a result to open the file at that passage.

Contents include documents, spreadsheets, slides, PDFs, Word files, books, web pages, mail, and text in photos and scans. Text in images is recognized on your computer while it’s idle and not on battery power. To take the text out of an image, choose **Copy text from image** in its ••• menu.

Type `#` and a tag name to list the files with that tag.

## Work with several files

Select files with their checkboxes, with Ctrl- or ⌘-click, or with Shift-click for a range. You can then move, rename, tag, star, delete or save them together.

- **Rename** can replace text, add text before or after each name, or number the files in order. The new names are shown before anything changes.
- **Save as .zip** writes each file in its usual format, such as Word or Excel, and keeps folders. Types with no export format are listed as not included.
- **Extract all** in an open archive adds its contents to your Drive.

## Tabs and split view

Each file opens in a tab, and **Drive** is always the first. Drag a tab to the edge of the window to see two files side by side; each side has its own tabs. Files reopen where you left off.

**Save tabs as a group…** adds the open tabs to your sidebar, so that you can reopen them together.

## The sidebar

The sidebar starts with a few standard places. Pin anything else to it from its menu: a folder, a file, an app, a tag or a filtered view. **More** lists every app, view and tag, and the Trash.

## Tags

A tag is either visible only to you or visible to everyone with the file. Select a tag in the tag dialog to switch between the two. Each tag is also a place in the sidebar that lists its files. A file can have up to 20 tags.

## Preview without opening

Press Space to preview the selected file, and use the arrow keys to move to the next one. Preview also works for types that commonplace can only show, such as 3D models, fonts and archives.

## Version history

commonplace saves a version a minute after editing pauses, and every ten minutes while editing continues. Open **••• → History** to view, name or restore one. Restoring changes the file for everyone and keeps the current version in the history. Named versions are kept permanently. Of the others, everything from the last two days is kept, then one for each day for two months, then one for each week.

If others changed a file since you last had it open, a notice offers to show what changed.

## Trash

Deleted files move to the Trash and stay there for 30 days, or the period you set in Settings. Until then they keep syncing, so they’re current if you restore them.

Deleting your copy never deletes anyone else’s. To end other people’s access, use **Share**.

## Summary

**Summary** shows the days on which you made changes, storage by type, your largest files, files with identical content, your limits, and completed tasks. It’s calculated on your computer, and only you can see it.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| Space | Preview the selected file |
| Enter | Open |
| Arrows | Move between files |
| → and ← in the list | Expand or collapse a folder |
| Any letters | Jump to the file with that name |
| Mod+A | Select all |
| Delete | Move to the Trash |
