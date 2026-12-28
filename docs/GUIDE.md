# Guide

What commonplace does, app by app. For the file types it supports, see [FILES.md](FILES.md). For who can see what, see [PRIVACY.md](PRIVACY.md).

**Contents:** [Getting started](#getting-started) · [Apps](#apps) · [Working together](#working-together) · [Sharing and access](#sharing-and-access) · [Your account and computers](#your-account-and-computers) · [Settings](#settings)

## Getting started

The first time you open commonplace, an introduction asks for your name, explains where your files are stored and how sharing works, and offers to set up a backup. You can skip it, and reopen it later from **Settings → Introduction**.

Each app has a short tour that points out its main controls. commonplace offers it once to new users. To take it again, choose **Introduction** from a file’s **•••** menu.

### Importing from another app

Choose **New → Import from another app**, or drop the export onto the Drive. The import creates a folder with the same structure, up to 5,000 files at a time, and reports anything that couldn’t be converted.

- **Notion** (Markdown & CSV export): links, images and callouts are preserved. Databases become tables, with a page for each record that has content. Notion exports don’t include comments.
- **Obsidian**: `[[links]]`, embedded images, properties and callouts are preserved, and canvases become whiteboards. The original vault isn’t changed.
- **Google Drive** (Takeout): Word, Excel and PowerPoint files become editable. A link to another file is preserved when its text is that file’s name. Shortcuts to online-only files are listed so that you can download them.

### Templates

**New → From a template** includes meeting notes, a project brief, budgets, a project update presentation, a retrospective, an event sign-up form and more. All templates work offline. Any file can be saved as your own template.

## Apps

### commonDrive

commonDrive organizes your files in folders, as a list or as tiles, with filters, tags and version history. Projects appear on a shelf at the top with their purpose, progress and deadline. In the list, folders expand in place with the arrow or the → and ← keys.

To work with several files, select their boxes, or use Ctrl- or ⌘-click, Shift-click and Ctrl+A (⌘A). You can then move, rename, tag, star or delete them together. **Save as .zip** saves files and whole folders in their usual formats, such as Word, Excel and PowerPoint. Open an archive and choose **Extract all** to add its contents to your Drive.

The sidebar contains a few standard places and anything you pin to it: folders, files, apps, views and sets of tabs.

**Go to…** (Ctrl+K or ⌘K) searches file names and content, including PDFs, Word files and books, and opens a file at the matching position. It also creates files and opens settings. Text in images and scans is recognized on your computer while it’s idle. **Copy text from image** in the ••• menu extracts it.

Files open in tabs, including files stored elsewhere on your computer. Drag a tab to the edge of the window for split view. Each side has its own tabs, and files reopen where you left off.

Starred files are collected under **Starred**. Deleted files move to the **Trash**, where they continue to sync until they’re permanently deleted after 30 days. You can change this period in Settings. Press Ctrl+/ (⌘/) for all keyboard shortcuts.

**Tags** can be private or visible to everyone with the file. Each tag is a place in the sidebar, and `#draft` finds it in search. **Summary** shows the days on which you made changes, storage by type, files with identical content, your limits, and completed tasks and projects. It’s calculated on your computer and only you can see it.

### commonDocs

commonDocs has Markdown documents for continuous text, and paged documents with a paper size, margins, fonts and colors. Both support links, checklists, LaTeX math, tables, images, footnotes, a table of contents, find and replace, spell checking, comments, and suggested edits that others accept or reject.

**Document styles** sets the font, size, color and spacing of text and headings throughout a document. Choose a style set, adjust it, or update a style to match the selected text. **Copy formatting** applies the look of one passage to another.

Paged documents add headers and footers (including page numbers and a different first page), columns, and footnotes at the bottom of each page. **Compare with…** shows the differences from another version as suggestions, or as tracked changes in a Word file. Mail merge creates a letter for each row of a spreadsheet.

**Wikis.** Documents in a folder form a wiki. Type `[[` to link to a page or create one, add properties to pages (stored as YAML front matter), view backlinks, and insert lists of pages that match a query such as `type = meeting`.

**Home pages.** A folder’s menu can add a home page, shown at the top of the folder, with automatically updated lists of its updates, decisions and guides.

### commonSheets

commonSheets supports formulas, multiple sheets, number formats, sorting, frozen rows and columns, conditional formatting, data validation, merged cells, images and charts. Filters affect only your own view. Pivot tables group rows by up to three columns, optionally across another column, and remain live formulas. Goal seek finds the input value a formula needs to reach a target.

Type `=` to see matching functions with a description of each. Formulas that return several values, such as `SORT`, `FILTER`, `UNIQUE` and `SEQUENCE`, fill the cells beside them, and `LET` and `LAMBDA` name parts of a calculation. Drag the corner of a selection to continue a series or copy a formula. **Data** removes duplicate rows, splits text into columns, and names ranges, so that you can write `=SUM(Costs)`. You can paste only values or formatting, or turn rows into columns.

**Dashboards** combine figures, charts, tables and filters from spreadsheets, tables, projects and data files, up to 200,000 rows each. Drag a tile to move or resize it, and select a bar to filter every tile that uses the same source. Filters apply only to your view, and tiles update automatically. Someone who can see the dashboard but not its source file sees the results, not the underlying rows.

### commonTables

commonTables is a database for structured records. A file contains one or more tables, each with its own views. Column types include text, numbers, dates, checkboxes, choices, people, files, ratings, web and email addresses, places, and links to records in other tables or files. Lookups show a column from linked records, rollups summarize them, and formulas refer to columns by name: `{Price} * {Quantity}`.

Views are a grid, board, calendar, gallery or map, each with its own filters, sorting, grouping and hidden columns. Paste a block from a spreadsheet to add records, with links and choices matched by name. Place names are found in a built-in list of 23,000 towns and cities, so lookups stay on your computer. **Insert → From a spreadsheet or a table** places a view in a document or presentation. Tables hold up to 50,000 records and import and export CSV.

**Pages** define a print layout for records, such as an invoice, a letter or a sheet of labels. Text can include columns (`Dear {Client}`), and lists show linked records with totals. Save one record as a PDF, or every record in a view. Number columns can number new records automatically (`INV-0001`). If two people add a record while disconnected and both receive the same number, both are flagged.

### commonSlides

commonSlides includes layouts, themes, text boxes, shapes, images, tables, charts, speaker notes, animations and transitions. Presenter view shows the slides on a second display and keeps your notes, the next slide and a timer on yours. Double-click a chart to edit its data, type and colors, or paste cells from a spreadsheet. Shapes, lines and arrows have borders and arrowheads, and can be rotated, flipped and grouped. Slides can be numbered, or hidden when presenting. Objects align and distribute with guides. PowerPoint and OpenDocument presentations are edited in place, including embedded chart data.

### commonProjects

A project is a folder with a goal. Everyone who has the folder has the entire project. **Home** shows next steps, recent changes, status and key files. **Tasks** contains the work, and **Files** is the folder itself. Add a **Calendar**, **Sprints** or **Requests** when you need them. Hiding a section doesn’t delete its content.

**Tasks** have assignees, start and due dates, a priority, points, labels, a checklist, subtasks, links and custom fields. They can repeat, belong to an epic, and follow a workflow you define. Enter a task on one line, such as `Fix the sign-in page /bug #web @tom !high friday`, or paste a list to create several. When you paste a plan, indented lines become the tasks of an epic, `*3` sets points, and `(after Book the hall)` adds a dependency.

View tasks as a board, checklist, table, timeline or dependency tree, and save filtered views for the whole project. Completing a sprint starts the next one and moves unfinished tasks to it, unless you choose the backlog or another sprint. **Reports** includes each person’s workload by week. Tasks export to CSV and Markdown. Jira and Trello exports import as projects.

**Task pages.** Each task opens in its own tab with a description you can edit together, its checklist, subtasks, dependencies and files. **Updates** lists comments, status updates (*On track*, *At risk* or *Off track*) and every change, newest first.

**Task types.** The type (*Task*, *Bug*, *Story* or your own) describes the nature of the work, and all types behave the same way. An *epic* is a larger piece of work that contains tasks. A *milestone* is a date by which something is reached. There are three levels at most: epic, task and subtask.

**Dependencies.** A task can depend on another in the same project or a different one. If a task is due after a dependent task starts, both are flagged and commonplace offers to reschedule. Someone without access to the other project sees only that a dependency exists and whether it’s complete.

**Calendar.** The project calendar combines the deadline, milestones, sprints, due dates and events from calendars in the folder. Drag an item to change its date.

**Requests.** People can ask a group for work without joining its project. Each person sees only their own requests. The group can ask a question, decline, forward or accept a request. An accepted request becomes a task, and its progress is reported back to the requester.

**Linked files.** A project can link to files kept elsewhere. Links don’t grant access. The project shows who can’t open a linked item, and lets its owner give them access.

**My work** lists your tasks across all projects, and includes an inbox for tasks without a project and custom views.

### commonMessages

**Messages** in the sidebar has your conversations with one person, with a group and in shared folders, in one list.

- **Who you can write to:** anyone you share a file, folder or organization with. For anyone else, choose **New message → Invite with a link**. No one else can reach you.
- **When it arrives:** right away if you’re both online. Otherwise it waits until you are, or on an always-on computer that either of you uses, or one that your organization does. Under your last message you see which: *Waiting until you’re both online*, *Held by Home computer until Tom is online*, *Delivered* or *Read*.
- **Read receipts** are off until you turn them on, in the menu beside **New message**.
- **Photos** show in the conversation. Paste them, drop them in, or choose **+**. What shows is a small copy; the photo itself is downloaded only when someone opens it. Yours go in **Sent photos** in your Drive.
- **Send a file** with the link button. It’s shared from your Drive with the access you choose. The other person sees it in the conversation, and it joins their Drive when they open it.
- **Edit** or **Delete for everyone** in a message’s menu. The other person may have read it already, and someone who looks for it on their computer could still find it.
- **Block** someone from the conversation’s menu, and leave a group from its own.

Only the people in a conversation can read it. An organization’s admins can’t, and neither can an always-on computer that holds it, even one that’s a server for the organization’s folders.

### commonMail

commonMail works with any email account that offers IMAP, and lets several people share it as a team inbox. You can write replies together, assign conversations, mark them as done, and add internal notes. Messages are sent by the computer that’s signed in. Your password stays on that computer. Saved mail (`.eml`, `.mbox`, `.msg`) opens as read-only.

### commonContacts

commonContacts is a shared address book. Mail displays contact names and adds senders to it, invitations can be emailed from it, and contacts who use commonplace can be assigned tasks. Imports and exports `.vcf`.

### commonCalendar

commonCalendar has month and week views, all-day and repeating events, and reminders, with times shown in each person’s time zone. Repetition rules can be as specific as “the last Friday of every other month”. `.ics` files are imported, exported and edited in place. Invitations sent from a connected mailbox work with any calendar app, and replies appear on the event.

**Meeting notes** on an event opens a shared page with the date, location, attendees and agenda, and a link to the previous meeting if the event repeats.

### commonBoard

commonBoard is a whiteboard with sticky notes, shapes, text, images, arrows and freehand drawing. Connectors stay attached to shapes, and **Auto-arrange** lays out a diagram. Shape sets cover flowcharts, organization charts and networks. Mermaid flowcharts and Visio files (`.vsdx`) convert to editable shapes. Excalidraw and draw.io files are edited in place. Exports `.svg`, `.png`, `.excalidraw` and `.drawio`.

### commonForms

commonForms collects responses. Share a form with “Can answer”. Responses are encrypted so that only people who can edit the form can read them. View them as a summary or individually, and export them as `.csv`. **Save to a table** adds each response to a commonTables file while commonplace is open.

### commonCode

commonCode edits code and plain text collaboratively, with syntax highlighting for more than one hundred languages. commonCode doesn’t run code. Web pages, Graphviz, Mermaid, AsciiDoc and reStructuredText show a live preview.

**Typeset** (Ctrl+Enter or ⌘Return) compiles LaTeX with the TeX installation on your computer (Tectonic, MacTeX, TeX Live or MiKTeX). Errors are explained with their line numbers, and double-clicking the PDF moves to the corresponding source.

**Git.** A folder tracked with Git has Files, Changes and History tabs. Review changes line by line, select files, commit, switch branches, pull and push with your own Git installation. Discarded changes move to the Trash. A folder’s hooks run only with your permission, and commonplace doesn’t use Git in repositories whose settings specify programs to run. **New → Clone a Git repository** clones one.

### commonNotebook

commonNotebook combines text, math, code and output. Jupyter notebooks (`.ipynb`), R Markdown and Quarto files are edited in place. Shift+Enter runs a cell in your own installation of Python, R or Octave, using the notebook’s folder and its `.venv` if there is one. commonplace asks before running a notebook for the first time. In a shared notebook, everyone sees the output, but code runs only on the computer of the person who runs it.

### commonPhotos

commonPhotos edits photos collaboratively and without changing the original. Choose **Edit** for the Adjust, Presets, Crop, Heal and Layers tools (A, L, C, H, Y).

- **Subject and background.** Under **Layers**, remove, replace, blur or adjust the background, or adjust only the subject. The subject is found on your own computer, with nothing to download and nothing sent anywhere. The result is a mask like any other, so paint or erase to correct it. Images in commonDesign and commonSlides have **Remove background** too.

- **Adjust** controls light, color, clarity, sharpness, haze, noise and bloom, with HSL by color, color wheels, curves, white balance and `.cube` LUTs. A waveform, RGB parade and vectorscope are available.
- **Layers** apply an adjustment, blur, text or image to part of the photo, using brush, lasso, gradient or color range masks and standard blend modes.
- **Crop** supports standard and custom aspect ratios, and perspective and lens correction.
- **Heal** removes blemishes, and edits can be applied to other photos in the folder.

Export as `.jpg`, `.png` or `.webp`.

### commonPaint

commonPaint has pressure-sensitive brushes, a pencil, marker and airbrush, fill, shapes, text and symmetry, in layers with blend modes. Retouching tools include healing, clone stamp and smudge, and selections can be moved, rotated and resized. Photoshop files open with their layers, and paintings can be saved as `.psd`.

### commonDesign

commonDesign is for posters, social images, logos, screen mockups and print publications.

- **Drawing.** Pen tool, editable points, shape combination, gradients of up to 12 colors, patterns, shadows, blur, blend modes and masks, and named document colors.
- **Lines.** Tapered, brush and broad-pen profiles, arrowheads, custom dashes, caps and joins. Text can run along any outline.
- **Modify.** Simplify, smooth, offset or round a path, join two, convert a line or text to shapes, blend one shape into another in steps, and repeat a selection in a grid, around a point or mirrored.
- **Trace to shapes.** Turns an image, such as a logo or a scan, into editable paths.
- **Layout.** Auto layout arranges objects in rows or columns, and constraints control how objects respond when a frame is resized.
- **Components.** Changing a component updates every instance. Text can be overridden in each instance.
- **Prototypes.** Objects can link to frames, and **Preview prototype** plays the result.
- **Motion.** Objects can enter, exit or loop, or be animated with keyframes: position, size, rotation, skew, opacity, colors, line, blur, shadow and more, each with ready-made easing or a curve you draw. The timeline shows when every object is there; drag a bar to move all it does, or its ends to trim it. Export as video, GIF, or video with a transparent background.
  - *Parent* moves an object with another. *Path* moves it along any shape's outline, turned with it if you like.
  - *Text reveal* brings words in by letter, word or line. *Trim start* and *Trim end* draw a line on and off.
  - *Wiggle* keeps something moving slightly by itself.
  - An animated component plays in each of its instances, with a start and speed of its own.
  - *Motion blur*, under **More**, applies to exports and videos.
- **Opacity masks.** Show an object only where another one is, or by how bright that one is, moving or not.

A design includes 31 typefaces, so it looks the same on every computer. Frames export as `.png`, `.svg` or PDF, or can be copied as CSS.

**Publications** have single or facing pages with margins, columns, bleed and a baseline grid. Master pages repeat elements, and `{page}`, `{pages}`, `{heading}` and `{contents}` are filled in automatically. Text flows between linked frames, and commonplace can add pages for overset text. PDF export supports reading, print shops (bleed, crop marks, black text in black ink only) and folded booklets.

### commonSolids

commonSolids creates parametric 3D parts. A model is a list of steps, and changing one updates everything that follows.

- **Sketches** contain lines, arcs, circles, slots and polygons with constraints and dimensions. Dimensions can be formulas in any unit and use named parameters: `width / 2 + wall`.
- **Steps** include extrude, revolve, sweep, loft, fillet, chamfer, shell, draft, threads, standard holes and fasteners, gears, patterns, mirrors and combined bodies. Bodies can be mated to each other and checked for interference.
- **Drawings** show views, sections and dimensions that follow the model, and a parts list. They export as PDF, SVG or DXF.

Models export as STEP, `.3mf`, `.stl` or `.obj`. STEP files import as editable solids.

### commonMaps

commonMaps holds places, routes and areas with names, notes and colors, which everyone the file is shared with can edit.

- **Adding.** Select a tool and click on the map. Double-click to finish a route or an area, then drag its points to change it. **Search places** finds 23,000 towns and accepts coordinates, without a connection. **Measure** shows a distance without adding anything.
- **Layers** group places, and can be shown or hidden. Each imported `.gpx`, `.kml` or `.geojson` file becomes a layer.
- **Other files.** Insert a map in a document, spreadsheet, presentation, whiteboard or design with **From another file**. It’s updated only when someone chooses to.

The world is a globe when zoomed out, and a street map up close. Streets, paths and place names come from [OpenFreeMap](https://openfreemap.org) if you choose to show them. The file’s own area is saved for offline use. Change either in **Settings → Network → Maps**, for example to keep the map flat on a slower computer.

### commonVideo

**Edit** opens a video in a collaborative editor, with media on the left, properties on the right and the timeline below. Trim, split, reorder, change speed, freeze frames and add transitions. Overlay videos, images, titles and animated frames from commonDesign. Properties can be animated with keyframes.

- **Stabilization** steadies a shaky clip. Set how smooth it should be, or hold it still as if on a tripod.
- **Motion tracking** follows an object: draw a box around it once. Then select a title or overlay and choose **Follow an object**, or let a circular mask follow it, such as to blur a license plate.

Every clip has the color, layer, mask and blur tools of commonPhotos, and chroma key. Adjustment clips affect everything below them. Audio tools include equalization, rumble removal, loudness normalization and automatic ducking. **Captions** can be generated from speech, imported or typed.

Proxies make high-resolution footage play smoothly, and exports always use the originals. commonplace sends only the edits to other people, not rendered video, so changes appear immediately. The timeline can also be exported for Final Cut Pro and DaVinci Resolve (`.fcpxml`) or as an `.edl` file.

### commonMusic

A song contains tracks of clips: instruments, drums and recordings, with a mixer. Play notes from the computer keyboard or a MIDI controller, edit them in a piano roll, and quantize them to a grid or scale. Drums use a step sequencer with ready-made patterns. The library includes 26 sounds, and SoundFonts and recordings can be used as instruments.

Recordings can be trimmed, faded, transposed and matched to the song’s tempo. Loop recording keeps every take, and takes can be combined. Tracks have volume, pan, sends, automation and effects such as an equalizer, compressor, filter, echo and reverb, and can be routed through buses. A loudness meter follows the standard used by streaming services.

Exports `.wav`, `.m4a`, `.ogg`, stems, `.mid` and `.dawproject`. Imports MIDI, MusicXML and DAWproject.

### commonBooks

commonBooks reads ePub, FictionBook, and Kindle books without DRM. It includes most features of [Margins](https://github.com/HarvielArcilla/margins).

- **Layout.** Page curl and other page-turn effects or scrolling, 28 color schemes, 31 typefaces, spacing, margins, hyphenation and paper textures. Settings apply to all books or one, and can be saved as presets.
- **Reading.** Highlights in nine colors and ten styles, private or shared, bookmarks, search and the estimated time remaining. **Reading statistics** are stored only on your computers.
- **Accessibility.** Reading ruler, night light, read aloud, automatic page turning, and typefaces designed for readers with dyslexia.

### PDFs

Highlights and notes can be shared as comments or kept private. **PDF tools** reorder, rotate, remove, split and combine pages, fill in forms, place a drawn signature, and add page numbers and watermarks. Changes are saved as a new version, or as your own copy if you can’t edit the file. **Redact** creates a copy in which redacted pages contain no hidden text.

### Databases and other files

**Files in their own format.** Word, Excel, PowerPoint and OpenDocument files, calendars, contacts and diagrams that you keep as they are open for viewing in the app for that type. **Edit together** creates a version that several people can edit, and leaves the original as it is.

**Maps.** Routes and places (`.gpx`, `.kml`, `.kmz`, `.geojson`) show on a map with their distance and elevation. **Edit together in commonMaps** makes a map you can add to.

SQLite databases on your computer are edited in place, including SQL queries and tables with a million rows. Images, video, audio and data files open in a viewer, and any text file can be edited. Files can be up to 100 MB each by default. See [FILES.md](FILES.md).

## Working together

### Links

Type `@` in a document, comment or task to link to a person, file or date. Point to a link to preview it. **Backlinks** in a file’s ••• menu lists the files that link to it. Linking to a file never shares it.

### Comments and activity

You can comment on a passage, cell, slide, task, event, shape or an entire file, and on a specific moment in a video, recording or song. **Activity** lists mentions, replies, comments on your files and newly shared files.

### Approvals

**••• → Request approval or confirmation…** asks everyone who can comment, or the people you select, to approve a file or confirm that they have read it. Each response is signed, and shows whether the file has changed since. commonplace doesn’t track reading.

### Chat and calls

Each shared folder has a chat. Any file or shared folder can host a call with voice, camera and screen sharing, connected directly and encrypted end to end. A presenter can lead participants through files, and everyone can draw temporary marks on the page. To follow someone outside a call, select their picture at the top of a file.

### Transcription

**Transcribe** creates a page from a recording, a video or a call in progress, with speakers and times. During a call, everyone is notified. Transcription uses a speech model that is downloaded once (57 MB) and runs entirely on your computer. It supports about one hundred languages. Review the result, because names are often transcribed incorrectly.

### Embedded content

Charts, cells, slides, drawings, photos and tasks can be inserted in other files. Each item is a copy from the time it was inserted, and shows when the source has changed so that you can update it. Selected lines of a document can be sent to a project as tasks.

### Quick notes

Press Ctrl+J (⌘J) to write a note from anywhere. It’s saved under today’s date on your *Quick notes* page, or as a task.

### Automations

**Settings → Automations**, or **Automate…** in the menu of a file or folder, creates a rule: *when* a record changes, a task is added or completed, a file is added or approved, a form is submitted or a scheduled time arrives, *then* carry out up to five actions. Column names in double braces, such as `{{Name}}`, are replaced with values.

Automations belong to you and run on your computer while commonplace is open. Missed events are processed the next time you open it. An automation doesn’t trigger others, and it turns itself off, with an explanation, if it runs 60 times in an hour or can’t complete an action.

### AI tools

**Settings → AI tools** connects Claude, Claude Code, Cursor or any other tool that supports MCP. A tool has no access until you select files or folders, each as *Can read*, *Can read and suggest* or *Can read and edit*. It can’t see that other files exist, share or delete files, respond to approvals, or run code. The version before each change is kept so that you can restore it. In documents, suggestions are marked with the tool’s name for editors to accept or reject.

Content that a tool reads is sent to the company that provides it. Consider the people who shared a file with you before granting access.

## Sharing and access

### Sharing

Share starts with a purpose: *Work together*, *Get feedback*, *View only* or *External guest*. **More options** adds an end date, a password, single use or approval, and a combination can be saved as a preset. Roles are view, comment, edit, and edit and share. Invite links expire after 7 days by default.

### Duration of access

Access can last until you remove the person, until a specific date and time, or only while you’re online (a *guest*, who never receives the file’s keys). When access ends, commonplace either keeps a read-only copy or deletes the copy, as you choose. commonplace can’t delete copies that were saved in other ways.

### Managing access

The Share dialog lists every link with the people who used it, and you can turn off each one separately. You can prevent people who only view or comment from copying, printing and exporting. **Access history** is a signed record that no one can alter. **Verify identity…** shows a number that two people can compare to confirm who they are.

A **co-owner** has the same control as you, which protects a file if you lose access to your account.

### Shared folders

Everyone in a shared folder has all of its contents, with a role that applies to everything inside. Moving a file into the folder shares it. Moving it out, or removing a person, ends the access they had through the folder.

### People without commonplace

**Export → Web page** creates a single file that opens in any browser, without an internet connection. It can be encrypted with a password.

### Organizations

**Settings → Organization** groups people and assigns folders to groups. Access follows membership: joining a group grants its folders, and leaving it removes them. Removing someone from the organization ends all of their access and deletes the copies commonplace kept for them. Admins set a security level (*Relaxed*, *Standard* or *Strict*) or individual rules, and see a signed log of all access changes. Admins can’t see personal files. An admin’s computer must be online for changes to reach everyone, so appoint more than one admin or use an always-on computer. An always-on computer can keep every folder of the organization: under **People → Always available**, choose *Relay* or *Server*. Members’ computers can then move the organization’s files to it when they’re short of space, and it holds messages between members. Anyone’s own Drive stays theirs: the organization never keeps it. As a server it’s also an admin, and can add people and give them folders at any hour.

### Always-on computers

By default, a change waits until you’re both online. An always-on computer holds it in between. See the [setup instructions](../README.md#always-on-computers). For each file or folder, it can be a **relay**, which passes sealed copies on and can’t look inside, or a **server**, which can open the files and so lets people in while you’re away. You can switch at any time.

### Storage limit

**Settings → Storage** limits how much commonplace may use on this computer.

- **With an always-on computer**, photos, videos and other uploads you haven’t opened for a while move there when you get near the limit. They stay in your Drive, marked as opening from that computer, and come back when you open them. A file moves only once that computer has all of it and all of your latest changes. For an organization’s files, its own always-on computer counts too. An admin can stop using it only once everything it has is on their computer.
- **Without one**, commonplace clears previews and temporary data, then asks. New files wait, and what you type is still saved. **Choose files to remove** says for each file whether someone else has it or whether it may be the only copy.

Documents always stay on your computer. So does anything you mark **Always keep on this computer** (in the menu of a file or folder), and anything open, unsent or in a folder of yours that you chose to keep as real files.

### Recovery

There’s no account to reset, so set up a **recovery key** in **Settings → Recovery**. If you lose your computer, install commonplace on another, choose **Recover your files** and enter the key: your identity, folders and files come back from your always-on computer. Without one, commonplace saves a backup file, which you keep somewhere safe. A backup file has your documents, but not photos, videos and other uploads.

### Checking a connection

**Check connection** in the menu of a shared file or folder explains why it isn’t syncing: whether your network allows direct connections, who is online, and whether their computers can be reached. **Settings → Network** checks your network alone.

### Limits

Each computer protects its own disk. **Settings → Limits on others** has three levels, *Relaxed*, *Balanced* and *Careful*, and individual settings. The defaults (Balanced) are:

| | |
|---|---|
| Automatic downloads | Files up to 10 MB |
| Maximum file size | 100 MB |
| Daily downloads | 200 MB per person, 1 GB in total |
| New files per shared folder | 25 a day; additional files are paused |
| Documents that grow through others’ edits | Paused at 100 MB (500 MB for your own) |
| Total for files from others | 5 GB, always leaving 2 GB of the disk free |
| Form responses | 20 per person |

Files that can run code always require your approval, and commonplace never opens them. **Storage** shows whose files take the most space, and lets you block a person.

## Your account and computers

### Several computers

**Settings → Your computers** links another computer with a code and keeps both in sync, or transfers your Drive to a new one.

### Backup and recovery

**Settings → Recovery** creates an encrypted backup, updated daily, and a recovery key. Together they restore your identity, folders and files on a new computer. The key can also protect your account: each computer then has its own key, so removing a lost or stolen computer revokes its access.

### Replacing a lost identity

Someone who loses every computer and has no backup starts with a new identity. Send that person a link to one file. commonplace then offers to transfer the access of the old identity to the new one, after you compare a verification number. Files that only the lost identity owned can’t be transferred, unless they have a co-owner.

### Passphrase

**Settings → Security** can require a passphrase to open commonplace. Without it, the stored data can’t be read, even with physical access to the disk. Folders stored as ordinary files aren’t covered. A passphrase can’t be reset, so create a backup first. The same page lists everyone who has access to your files, and can remove a person from all of them.

## Settings

Settings opens on an overview of your backup, sharing, storage and availability, and can be searched. **Appearance and language** offers light, dark and system themes, and English, Spanish, French and German.
