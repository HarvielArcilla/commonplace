# The guide

Everything commonplace does, app by app. For what kinds of file it takes, see [FILES.md](FILES.md); for who can see what, [PRIVACY.md](PRIVACY.md).

## The apps

### commonDrive

commonDrive keeps your files: list or icons, folders, filters, and a history of every version. Projects have a shelf of their own at the top, each with what it's for, how much is done and when it's due. In the list, a folder opens in place with its arrow (or → and ← on the keyboard).

The sidebar holds a few places, and whatever you pin there: a folder, a file, an app, a view, or a set of tabs to open together again. The rest is one click away under **Everything else**. **Go to…** (Ctrl+K, or ⌘K, anywhere) finds a file by its name or by the words in it, documents, spreadsheets, PDFs, Word files and books included, and opens it at that place. Pictures and scans too: the words in them are read on this computer, when it isn't busy (a setting), and **••• → Copy the words in it** takes them out. It also starts new files and goes to settings.

Each file opens in a tab of its own, one on your computer too. Drag a tab to the edge to put two files side by side: each side then has its own tabs, and a tab goes across by dragging it, or from its menu.

### Links

Links go both ways. Type `@` in a document, in the comments of any file, or in a task's notes to point to a file; that file's ⋯ menu shows what links to it. Rest the mouse on a link to see what it is, and open it there or beside your work. When you come back to a file that others have changed, it says so, and shows you what's different.

### commonDocs

commonDocs has markdown documents for writing that flows, and paged documents with paper size, margins, fonts and colors. Both have links, checklists, LaTeX math, tables, images, footnotes, a table of contents that keeps itself up to date, find and replace, a word count, spell checking, comments, and a suggesting mode whose edits others accept or reject. Paged documents have headers and footers in three places ("Page {page} of {pages}"), with a first page of its own if you like, two or three columns, and footnotes at the foot of the page they're on. Compare a document with another version of it, and every difference comes in as a suggestion to accept or reject (in a Word file, as tracked changes). Mail merge writes a letter for each row of a spreadsheet.

### commonSheets

commonSheets has formulas (SUM, AVERAGE, IF, VLOOKUP, SUMIFS and more), several sheets per file, number formats and styles, sorting, frozen rows and columns, conditional formatting and color scales, dropdowns and checkboxes, charts (columns, bars, lines, areas, pies and rings, side by side or stacked) and summaries by group, like pivot tables. Filters change only your own view, so nobody's rows vanish under them. Pivot tables gather rows by up to three columns (dates by month or year), spread them across another, and stay live formulas. Goal seek finds what a number has to be for a formula to come out right. Merge cells, and put pictures on a sheet; both stay in Excel and OpenDocument files.

**Dashboards** (New → Dashboard) put numbers, charts, tables and filters from any of your files on one page: spreadsheets, tables, projects, CSV and data files, up to 200,000 rows each. Drag a tile to move it, or pull its corner. Click a bar and every tile from the same file shows only that; a filter tile does it from a list. What you filter is only for you. Tiles keep up with their files by themselves. Someone who has the dashboard but not a file it's from sees what the tile came to, not the rows behind it, and it says when that was.

### commonTables

Tables of records, like Airtable or a Notion database. A file has one or more tables down its side, each with views. A column is text, a number (money, percent), a date, a checkbox, one or several of a list, a person, a file, a rating, a web or email address, a place, or a link to records in another table; linked records show on both sides. A lookup shows a column of what's linked, a rollup counts or adds it up, and a formula uses the other columns by name, `{Price} * {How many}`, with commonSheets' functions.

Views are a grid, a board (drag a card to change its column), a calendar, a gallery or a map, each with its own filters, order, groups and hidden columns, the same for everyone. Click a cell and type; Enter goes down, Tab goes right, Space opens the whole record. Paste a block from a spreadsheet: links and choices are matched by name. For a place, type a town and pick it, or paste coordinates or a link from a map app; the map and its 23,000 towns are in the app, so nobody is told what you look up. A link can go to a table in another file, with its lookups and totals: whoever has both files sees it all, and everyone else sees what it last came to. **Insert → From a spreadsheet or a table** puts a view in a document or slide. CSV comes in as a new table and goes out as a view shows it. Tables hold up to 50,000 records.

**Pages** lay a record out on paper: an invoice, a letter, a card, a sheet of labels. Put words where you want them with columns filled in (`Dear {Client}`, `{Client.Address}`), list what's linked to it with totals underneath, and add a picture. Click something on the page to change it, or drag it somewhere else. Save one record as a PDF, or everything a view shows. A number column can **number each record as it's added** (`INV-0001`); if two people add one while apart and both get the same number, both are marked. The **Invoices** template has all of it set up.

### commonSlides

commonSlides has layouts, themes, text boxes, shapes, images, tables, charts, speaker notes, transitions and full-screen presenting. Presenter view puts the slides on a second display and keeps your notes, the next slide and a timer on yours. Tables are typed in where they are: Tab goes on to the next cell and makes a new row at the end; rows, columns and merged cells are a right-click away. Double-click a chart for its numbers, its kind and its colors; cells copied from a spreadsheet paste straight in. PowerPoint and OpenDocument decks are edited in place, a chart's own workbook included. Select several boxes to line them up or space them out; edges and gaps hold on as you drag. Boxes can arrive click by click, whole or line by line, and that's saved in .pptx and .odp files too.

### commonProjects

commonProjects turns a folder into a project: what's in the folder is in the project, and whoever has the folder has all of it. **Home** says what's next, what others did since you last looked, how it's going and where things are; **Tasks** has what there is to do; **Files** is the folder. Paste a whole plan where you'd add a task and it's all there: lines with others indented under them become epics, `*3` is points, `!high` a priority, and `(after Book the hall)` what it waits for. That's all a project starts with. Add a **Calendar**, **Sprints** or **Requests** when you want them; hiding one deletes nothing. **Write an update** drafts how it's going from the tasks themselves: what's done since the last update, what's late or stuck, and what's next. It's a page, so change it before anyone reads it.

### commonMail

commonMail reads and sends from the email account you already have (any that offers IMAP), shared with whoever you choose, like a team inbox. Write an answer together before it goes, give a conversation to someone, mark it done, and leave notes only the team sees. It goes from the computer that's signed in: your password stays there, and is only ever given to the servers you signed in to. Old mail saved as `.eml`, `.mbox` or Outlook `.msg` opens read-only.

### commonContacts

commonContacts is an address book you share like any file. Mail shows who people are and adds a sender in one click, invites can be emailed to someone from it, and projects can give work to contacts who are on commonplace. Imports and exports `.vcf`, so it moves to and from Apple Contacts, Google Contacts, Outlook and phones.

### commonCalendar

commonCalendar has month and week views, all-day and repeating events, reminders, and dragging events to another day. Everyone sees times in their own time zone. Repeats can be as particular as “the last Friday of every other month”. Imports, exports and edits `.ics` files where they are, so events move to and from Google Calendar, Apple Calendar and Outlook. Ask guests by email from a connected mailbox: they get an invitation any calendar reads, and their answers show on the event. Invitations you get can be answered the same way.

**Meeting notes**, on an event, opens a page for that meeting: when, where, who, what's to talk about (from the event's own notes), and a link to the last one if it repeats. The first person to open it makes it; everyone else gets the same page.

### commonBoard

commonBoard is an open whiteboard for thinking and explaining: sticky notes, shapes, text, pictures, arrows and drawing, with everyone's cursor and selection live. Excalidraw and draw.io files are edited where they are; Visio (`.vsdx`) and Mermaid flowcharts come in as boards. Exports `.svg`, `.png`, `.excalidraw` and `.drawio`.

### commonForms

commonForms collects answers. Share a form with "Can answer", and each person's answers are sealed so only people who can edit the form can read them, not the other people answering. See the answers summarized or one by one, and export them as `.csv`. **Keep them in a table** makes a commonTables file with a record for each answer, and adds new ones as they come in while commonplace is open. If the form is in a shared folder, the table goes in My Drive, since others in the folder couldn't read the answers before.

### commonCode

commonCode edits code and any other plain text together: Python, JavaScript, Rust, Go, C, HTML, CSS, SQL, YAML, Markdown, shell scripts and over a hundred more, highlighted, with everyone's cursors live. The file's name says its language (`main.py`, `Dockerfile`), and the folder it's in runs down the side. Nothing runs in commonCode. Add any text file (New → Add files) and it opens here. Text written to be drawn opens beside what it looks like, redrawn as you type: web pages, Graphviz, Mermaid, AsciiDoc, reStructuredText, and LaTeX's words and maths. **Typeset** (⌘Return or Ctrl+Enter) turns LaTeX into its real pages with the TeX on your computer (Tectonic, MacTeX, TeX Live or MiKTeX), and keeps them up to date as you write: mistakes are said in plain words with their lines, double-clicking a page goes to its place in the text, and documents in several files work from any of them.

### Git

A folder under On this computer that's kept with Git has tabs for its Files, Changes and History. Under Changes, read what's different line by line, tick what goes in, say what changed and commit; whatever a terminal had staged stays as it was. Putting a file back sends what's there now to the Trash first. The branch, and pulling and pushing, are at the end of the tabs, and use your own Git and however it signs in. In commonCode, marks beside the line numbers show what's new or changed since the last commit. **Go to → Get a repository** clones one.

A folder's own commit checks (hooks) run only if you say so, and a repository whose settings name programs to run is left to a terminal.

### commonNotebook

commonNotebook holds words, maths, code and what the code gives back, one cell after another. Jupyter notebooks (`.ipynb`), R Markdown and Quarto files (`.Rmd`, `.qmd`) open and are saved where they are, changing only the cells you changed. Press Shift+Enter and a cell runs in your own Python, R or Octave (which runs most MATLAB code), on your own computer, in the notebook's folder and its `.venv` if there is one; tables, plots and errors appear under it, and what the cells have made is listed down the side. Nothing runs by itself: the first time you run a notebook, commonplace asks. In a shared notebook everyone sees what came back, but each person's code runs only on their own computer, when they press Run.

### Any other file

Any other file can be added too (New → Add files or Add a folder, or drag them onto the Drive), up to 100 MB each, and shared like the rest. A folder keeps its shape. You're asked once whether Office files and the like should become files to work on together or stay as they are. Images, video, audio and PDFs fill the window at any size, streamed from disk (PDFs as pages on the desk, with selectable text); any text, code included, shows highlighted, and can be copied into commonCode to edit together. SQLite databases on your computer are edited where they are: a million rows open at once, a question can be asked in SQL, and rows can be changed, added and deleted, with undo. An uploaded Word, Excel, PowerPoint or OpenDocument file can be copied into the app that edits it.

### Diagrams in commonBoard

Connectors stay joined to the shapes they connect as you move them; shapes for flowcharts, org charts and networks; Tidy up lays a diagram out top to bottom or left to right. Write a Mermaid flowchart and it's drawn; draw.io files open as boards and boards save as draw.io files.

### commonWiki

Documents in a folder are a wiki: type `[[` to link to another page (or make a new one), give pages properties (written as YAML front matter in Markdown), see what links to each page, and list the pages whose properties match (`type = meeting`, sorted by date).

### Home pages, updates and decisions

From a folder's menu, **Give it a home page**: it shows at the top of the folder with the latest updates. It starts with lists of the folder's updates, decisions and how-tos that keep themselves up; **New** on a list makes a page that belongs in it. Those are templates too.

### Approvals, and who has read it

**••• → Ask for approval, or to read it** asks everyone who can comment, or the people you pick, with a date and a note if you like. They see it when they open the file, in My work and in Activity. Approving is yes, or not yet and why. Each answer is signed by the person who gave it, and shows when the file has changed since. Reading is for each person to say; nobody is tracked.

### commonPhotos

**Edit** opens the tools down the side: Adjust, Looks, Crop, Heal and Layers (A, L, C, H, Y). Parts of a panel fold, a dot says what's been changed, and **Reset** puts it back. Drag a slider or type a number.

Photos are edited together, live, without touching the original: crop, turn, straighten and lean, light, haze, noise, glow, clarity and sharpening, and full color grading: each hue on its own, wheels for the shadows, midtones, highlights and everything, a curve for each color, a dropper that sets the balance from something gray, ready looks, and `.cube` looks from other apps. A waveform, a parade and a vectorscope show what's in the picture.

**Layers** change part of it, or put something on it: more light where you paint, a blurred background, only what's like one color or in one range of brightness, a gradient, text, another picture. Each has its own light, color and blur, shows through a mask (painted, in a loop, a gradient or a circle), and blends the way layers do in other photo apps. A flat color behind someone can be taken away, for a picture with a clear background.

Crop to any shape: square, 4:5, 16:9, 2.39:1, your own (type 1080 × 1350), or freely. Drag the corners and sides; the shape is kept.

Specks and blemishes are filled from what's around them, and one photo's edits can go on a whole folder of others. Export as .jpg, .png or .webp, at the size and quality you pick. A photo on your computer can be saved over (its earlier versions are kept); one in the Drive is saved as a new picture.

### commonPaint

Paint and doodle, together: brushes that feel a pen's pressure, pencil, marker, airbrush, fill, shapes, text and mirrored drawing, in layers with blending. It retouches photos too (**Paint on it**, beside any photo): heal a blemish, stamp from one place to another, soften, push it along like wet paint, or cut out a piece to move, turn and size. Everything can be undone. A Photoshop file opens as a painting with its layers, and a painting can be saved as one.

### commonDesign

commonDesign is for posters, social images, logos and screen mockups: frames in set sizes (A4, a square post, a story, a phone) with shapes, text, images and components on them, styled from a panel at the side.

Draw with the pen (**P**) and bend any line after: double-click a shape to change its points. Join shapes, cut one out of another, or keep where they cross. Fill with a color, a gradient or a picture; add shadows, blur and blending; use one shape as a mask for others. Name the colors a design uses, and changing one changes it everywhere.

Give a frame an automatic layout and what's on it lines up by itself, in a row or a column, as things are added or grow. Outside one, say which sides a thing keeps to when its frame changes size. Things snap to each other as you move them, and can be grouped, turned, lined up and locked.

Change a component and every copy of it changes; pick a copy, and **Which** makes it another component. Say what a shape goes to **when it's clicked**, and **Try it out** plays the screens as an app would. Paste or open an .svg to go on working on it. A frame exports as a .png or .svg, and every frame as a PDF, a page each; **Copy as CSS** is for whoever builds it. It comes with 31 typefaces, so a design looks the same on everybody's computer.

**Publications** (New → Another kind → Publication, or the *Newsletter* and *Booklet* templates) have pages in order, on their own or facing each other, with margins, columns, bleed and a baseline grid. What's on a **master** shows on every page made from it, on the other side on left-hand pages; `{page}`, `{pages}` and `{heading}` fill themselves in. A **story** is words that run from frame to frame: double-click to write it, and everything after moves along. If there's more than fits, it says how many words are left over, and adds the pages they need. Bring in a document from your Drive as a story, and it says when the document has changed. Words go around a picture if you ask them to, headings stay with what follows, and `{contents}` lists every title with its page. Change a paragraph style once and it changes everywhere.

Saving as a PDF asks what it's for: to read, with facing pages side by side if you like; for a print shop, with color past the edge, marks to cut by, and black words in black ink alone; or a booklet to print at home and fold.

**Animate** makes what's on a frame move. Pick something and choose how it **comes in**, **goes out** or **keeps on** moving, or do it by hand: move the line, drag the thing, and it goes there by then. Where it is, its size, turn, strength and color can all change over time, lines can draw themselves and words can write themselves, each getting there smoothly, with a spring or a bounce. **Export** gives a video, a GIF, or a video with nothing behind it to lay over another.

### commonSolids

Parts to make: for a 3D printer, a machine shop or a laser cutter. A model is the steps it's made by, down the left: sketch a shape, extrude it, drill it, round it, hollow it. Go back to any step and change it, and everything after follows.

**Sketch** on a plane or on a face. Lines, arcs, circles, slots and polygons, with rules (level, square, equal, touching) and sizes; it shows what's still loose, and which rules fight. Sizes can be sums, in any unit, and use **values** you name at the top: `width / 2 + wall`, `1/4 in`. Change `width` and the whole part follows.

**Steps**: extrude, revolve, sweep, loft, round, bevel, hollow, draft, push or pull a face, holes for real screws (metric and inch), threads, gears, springs and fasteners; repeat in rows or a ring, mirror, combine, split. **Put together** joins parts by their faces, and says if any run into each other. Give bodies materials to know what they weigh, and cut the view open to look inside.

**Drawings** lay it out on paper: views from any side, cut through or at a slant, sizes that follow the model, and a list of parts. They save as PDF, SVG or DXF. The model saves as STEP for other CAD programs, `.3mf`, `.stl` or `.obj`. A STEP file opens as a solid you can go on working on. Two people can work on one model: the steps are what's shared, and each computer works out the shape.

### commonVideo

Any video opens with a player; **Edit** opens the editor, for everyone who has the video at once: on the left what there is to add (the videos, pictures and sounds in the same folder, titles, effects), on the right what's picked, and the timeline underneath. Drag something onto the timeline, or click it. Click a clip, a title or a sound to change it; **×**, Esc, or a click on an empty place goes back to the whole video. Trim, split and reorder; speed up, slow down or hold a frame; dissolve, wipe, slide or zoom from one clip to the next.

Put other videos, pictures and titles over the picture, in rows. Anything can change over time: place it, press the diamond, go further on and place it again, and it moves there. Titles can fade, rise, or come letter by letter. **A design…** lays a frame from commonDesign on top, moving as it does there (a lower third, a logo, an end card), and says when the design has changed. A clip that only changes what's under it grades the whole scene at once, and a green screen goes with one click of the dropper.

Every clip has commonPhotos' color, layers, masks and blurs. Set a sound's bass, treble and rumble, and have music dip while someone talks. Open a subtitle file, or type captions as it plays. The whole video can have any shape: wide, tall, square, cinema, or your own. It's cropped to fit; pick a clip and drag the picture to choose what shows, or crop each clip by itself.

Heavy footage (4K and up) can be edited with **lighter copies**, made on your computer and used only while you edit; saving uses the originals. **Captions…** can also write them from what's said.

The original is never changed, and never sent again: what travels is what you did to it, and each computer draws that itself, so others see an edit as you make it. Where that's too much to draw in time, the picture gets coarser while it plays and sharp when it stops. Saving makes a new video at full quality, or, for one on your computer, can replace it and keep how it was. It's all done on your computer, with its own video hardware.

To finish somewhere else, **Save the cut** writes a file that Final Cut and DaVinci Resolve (`.fcpxml`) or nearly any editor (`.edl`) opens, with the clips where you put them.

### commonMusic

Songs, made together. A song is tracks of clips along a timeline: instruments, drums and recordings, with a mixer under them. Start from a template (*Late night*, *Four to the floor*, *Band*, *Podcast*) or with nothing.

Pick a sound (there are 26, or load a SoundFont) and play it from the computer's keys or a MIDI keyboard; **R** records, with a click to keep time. Draw and drag notes in the roll, and have them kept to the key. Drums are a grid to tap in, with 23 patterns to start from. A clip can be cut, repeated by dragging its edge, and given to another track.

Record from a microphone, or drag in a sound: trim and fade it, change its pitch, or have it follow the song's tempo. It can become an instrument of its own.

Record round a loop, or over what's there, and each go is a **take**. Pick the best from the clip, or cut the clip up and take the best of each part.

Each track has its volume, pan, effects (an equalizer, a compressor, a filter, an echo, a reverb and eight more) and how much of it goes to the room and the echo, and tracks can go through a bus together. Draw how a volume or a filter changes over the song. The meter says how loud it is as streaming services count it.

**Save** gives the finished song (`.wav`, `.m4a`, `.ogg`), a file for each track, or the song itself for another program (`.mid`, or `.dawproject`, a format several of them share). MIDI, MusicXML and DAWproject files come in.

The notes are what's shared, and each computer plays them, so an edit is heard as it's made. A recording is sent once.

### commonBooks

commonBooks reads ePubs, and Kindle books without DRM (`.mobi`, `.azw3`) and FictionBook (`.fb2`) the same way. It has nearly everything from [Margins](https://github.com/HarvielArcilla/margins).

**Turning pages.** Take a corner and curl the page over, or have pages flip or slide, as fast as you like. A book opens from its cover and closes on its back. Or scroll, a chapter at a time or straight through.

**The page.** 28 colour schemes and 31 typefaces (or one of your own), size, weight, spacing, margins, line length and hyphenation; paper with grain, a shadow in the fold, and a desk under it. Settings are for every book or just this one, and can be kept as a preset, sent to someone, or brought in from Margins.

**Reading.** Highlight in nine colours and ten styles, for everyone or just you. Bookmark, search, go to any page, and see how long is left at the pace you read. **Reading stats** has your days, hours and streak, on your computers only. Your place in each book stays yours and follows you to your other computers.

**Help with reading.** A ruler that follows along, other lines dimmed, a warm light for the night, the book read aloud, pages that turn by themselves, and faces made for dyslexic readers.

### Comments at a moment

In a video, a recording or a song, **Comments** are tied to where you are: pause, say what you think, and it's a mark on the timeline that takes others there.

### What's said, written down

**••• → Write down what's said**, on a recording or a video, makes a page of it, with times to jump to. In a call, **Write it down** makes a page of notes as people talk, with who said what, in the folder the call is about. Everyone in the call is told, and it's for the people in that folder. It's done on your computer, by a model that's downloaded once, when you first ask (57 MB); no sound is sent anywhere. It knows about a hundred languages, some much better than others. Read it over: it mishears names.

### PDFs

PDFs can be highlighted and noted, for everyone (as comments, with replies) or just for you (kept in your My Drive, on each of your computers). Their Tools put pages in order, turn, take out and split them, put PDFs together, fill in forms, and place a drawn signature; changes become a new version, or your own copy if you can't edit the file. Highlights can be saved into the PDF (shown by other readers), or as Markdown or W3C Web Annotations. Redacting makes a copy where the pages with something hidden are pictures, so what was under the black isn’t in the file at all; page numbers, case numbers and a watermark go on any PDF.

### Tasks

Tasks are files, in a project, any other folder or your inbox: open, move, tag and search them like the rest. (A folder shows them as one row, so hundreds don't bury its documents.) They have people, start and due dates, a priority, points, labels, a checklist, tasks inside them, links to files, web addresses and other tasks, and whatever fields and types you add. They can repeat, belong to an epic, move to another project with everything on them, and move through a workflow you choose. Write one in a line, `Fix the sign-in page /bug #web @tom !high friday`, or paste a list to make one of each. See them as a board (grouped by person, epic or priority, with limits), a checklist, a table to change many at once, a timeline you drag, or a tree. With Sprints there's a backlog and reports, and several can run at once. Completing a sprint starts the next one there and then, with what wasn't finished in it, unless you'd rather it went back to the backlog or to a sprint you've planned. Narrow tasks by person, day, label, sprint and more, and save that as a view for everyone in the project. Exports `.csv` and Markdown; Jira and Trello exports come in, as a project.

### A task's page

Open a task and it's a page of its own, in its own tab, like any other file. At the top is what it's called and how it's going: how much is done, what it's waiting for, and what the last update said. Below is what's needed, written as a document you can all type in at once, then its checklist, the tasks in it, what it waits for and its files. **Updates** is its whole story, newest first: comments, updates marked *Going well*, *At risk* or *Stuck*, and every change of hands, dates or place, with who made it. The facts are at the side. An update that says something's at risk or stuck shows on the board and the project's home too.

Looking through tasks one after another uses one tab, until you do something in one.

### Bugs, stories, epics and milestones

Three different things go by names like these:

- **Kinds** say what sort of work something is: *Task*, *Bug*, *Story* (something someone wants, told from their side), or your own. They're labels: all of them work the same way.
- **An epic** is a bigger thing with tasks in it. It's as done as they are. Make one with the + beside Epics.
- **A milestone** is a day by which something is true. It's on the calendar and the timeline, and there's nothing to do in it.

A task can have tasks in it as well, so there are three levels at most: an epic, a task, and what's in the task. Start with plain tasks; add the rest when they help. Any one can be turned into another from its ⋯ menu.

### What waits for what

A task can wait for another, in the same project or a different one. The tree shows what comes first on the left and what's after it to the right, with the tasks inside each; drag from one to another to join them. When something is due later than what waits for it starts, both say so, and one click moves everything after it just far enough. Someone who doesn't have the other project sees only that something's waited for, and when it's done.

### A project's calendar

A project's calendar has its deadline, milestones, sprints, due dates and the events of any calendar in its folder. Drag one to another day and it changes where it's kept. Your own calendars show each project's dates beside your events, or don't: that's yours to choose.

### Requests

Requests are how people ask a group for work without being in its project. In an organization, a group can take requests from everyone; outside one, share a queue like a form. Each person sees only what they asked for and how it's going. The group answers, says no, or takes it on, which makes it a task; the task's progress goes back to whoever asked. A queue can take in whatever's put in a folder, take requests on by itself into a project or folder, and pass one on to another group; none of that has to be set up.

### What a project links to

Projects also link files and shared folders kept elsewhere. A link gives nobody access: the project tells you which of its people can't open something, and you can give it to them there. **My work** lists what's yours to do everywhere, and has an inbox for what doesn't have a place yet, and views of your own across every project, as a list, a board or a table. Kept as real files, each task is Markdown, so an AI or a script can read, change or add them.

### Tags

Tags go on any file, just for you or for everyone who has it; each one is a place in the sidebar, and `#draft` finds it in search. **Summary** shows the days you changed things, what takes up the space and how near your limits it is, and the tasks and projects you've finished. It's worked out on your computer and nobody else sees it.

### Chat and calls

Each shared folder has a chat, for everyone in it. Any file or shared folder can have a call, with voice, camera and screen sharing, straight between computers and encrypted end to end. **Follow me** takes everyone along: they see the file you're in, the place you're at and where you point, from one file to the next, until they scroll away. **Draw** puts strokes over any file for everyone looking at it; they fade after a few seconds and are never part of the file. Outside a call, click someone's face at the top of a file to follow them.

### Your disk comes first

Everything you share lives on the computers of the people you share it with, so each computer protects itself. Every limit below is a setting (Settings → **What others can send**). Pick **Relaxed**, **Balanced** or **Careful**, or set each one yourself. Balanced is where you start:

- Files others share download by themselves only when they're small (10 MB or less). Bigger ones wait until you click **Download**, and anything over your largest-file limit (100 MB) says so first.
- Kinds of file that can run code (programs, scripts, installers, web pages, documents with macros) always wait for a yes, and are only ever saved, never opened from commonplace.
- Automatic downloads have a daily budget: 200 MB from any one person and 1 GB from everyone. After that, files wait for a yes until the next day.
- A shared folder can bring 25 files a day; more than that arrive paused, with **Sync all** to take them.
- A document someone else made pauses at 100 MB, your own pauses at 500 MB if others' edits grow it, and everything others made together is kept under 5 GB.
- Nothing from others downloads or grows when the disk is down to 2 GB free.
- A form takes up to 20 answers from one person.
- Nobody can send you a piece of a file you didn't ask for, or one whose contents don't match.
- **Storage** shows what takes space and whose files take the most, with **Block**: a blocked person's files pause, their uploads never download, and your computer stops exchanging anything with them.

### Templates

New → From a template has meeting notes, a project brief, a budget, shared costs, a project update deck, a moving-house board, a retrospective, an event sign-up and more, all built in and working offline. Save any file as your own template, or make a copy of it.

### Comments in every app

Comment on a passage, a cell, a slide, a task, an event, a shape, a question or a whole file, reply, and resolve. Type @ to mention someone with access, or a file. **Activity** in commonDrive lists mentions, replies, comments on your files and files shared folders bring you, with a notification when you're elsewhere.

### The apps work together

Type @ in a document to place a person, a file or a date as a chip; clicking a file opens it, and a date can go straight onto one of your calendars. Select some lines and **Send to a project**: each line becomes a card, people in it become who it's assigned to and dates become due dates. Calendars can show the due dates from your projects (for you only; nothing is copied). Copy a chart from commonSheets as a picture and paste it into a document or slide. Each file still keeps its own people: linking to a file never shares it.

### Moving in from another app

**New → Move in from another app** says how to get your things out of Notion, Obsidian or Google Drive, and takes the .zip or folder (dropping one on the Drive works too). It makes a folder like the one you had, up to 5,000 files at a time.

- **Notion** (Markdown & CSV): links, pictures and callouts are kept. A database is a table, with a page for each record that has more than its columns. Comments aren't in the export.
- **Obsidian**: `[[links]]`, embedded pictures, properties and callouts are kept; canvases are whiteboards. The vault isn't changed.
- **Google Drive** (Takeout): Word, Excel and PowerPoint files open to edit, and a link to another file is kept where its words are that file's name. Shortcuts to files that are only online are listed, to download.

### AI tools

**Settings → AI tools → Let an AI in** sets up Claude, Claude Code, Cursor or anything that takes MCP servers. It then has no files until you choose some, each as *can read*, *can read and suggest* or *can read and change*; a folder covers what's in it. It can list, search and read them, edit documents and code, set cells, change records and tasks, comment, and make files in folders it may change. The version from before it changed a file is kept, and **Put back** goes back to it (tasks and comments aren't covered by that). It can't see that anything else exists, share, delete files, answer an approval, or run code. Pause or remove it whenever you like.

What it reads goes to whoever makes that AI, so think of the people who shared a file with you before you let one in.

With *can read and suggest*, what it writes in a document shows as suggestions, marked with its name, for anyone who can edit to accept or reject one by one or all at once. It sees the document with its own suggestions in it, so it can go over its work, and it can't touch a passage where someone else's suggestion is still waiting. Only documents can hold suggestions: everything else it can read and comment on.

### Automations

**Settings → Automations**, or **Automate** in a table or a file's or folder's menu, puts together a sentence: *when* a record changes to something, a task is done or added, a file is added or approved, or it's a time you choose, *then* add a task, add or change a record, make a page from a template, write in a folder's chat, or tell you. Up to five things can follow. `{{Name}}`, or any column in double braces, is filled in with what set it off.

They're yours alone and run on this computer, in your name, while commonplace is open; there's no server to run them. What happened while it was closed is caught up on when you're back, and a time that was missed runs once. Each does its work once for each thing, ten seconds after it was last touched. What was there before is left alone unless you say otherwise. What an automation makes doesn't set off another, and one that runs 60 times in an hour, or can't do its work, turns itself off and tells you why.

### Finding your way around

**Jot something down** with Ctrl+J (⌘J): it's added under today's date in your Jottings page, or as a task in a project you pick. Files open where you left off in them.

Star the files you use most and find them under **Starred**, whatever folder they're in. Removing a file moves it to the **Trash**, where it keeps syncing and can be put back; the trash empties itself after 30 days (a setting). Light or dark theme, or the same as your computer's. Press Ctrl+/ (⌘/ on a Mac) for every keyboard shortcut.

## Sharing

Invite people to edit, comment, only view, or (for forms) answer; change their role, remove them, or hand ownership to someone else. Give someone **Can edit and share** and they can invite, let in and remove people too (everyone but you and others who can share), so nothing waits for your computer to be on. Invite links expire (after 7 days unless you choose otherwise) and can be limited to one person or need your approval for each person.

### How long access lasts

Each invite link, and each person in the Share dialog, can have access:

- **until you remove them** (the default);
- **until a date and time**, when it ends on its own on every computer;
- **only while you're online**, as a *guest*: they never receive the file's keys, and your computer passes changes to them only while it's running.

For the last two, you choose what happens to their copy when access ends (or, for a guest, while you're away): they keep a **read-only copy** as it was, or commonplace **removes it**. Their edits stop being accepted either way. commonplace removes its own copy as asked, but can't stop someone who saved one another way; ending access stops everything new, and that part can't be worked around. Anyone can always remove any file from their own Drive, whatever their access.

### Keeping hold of it

The Share dialog lists every link you've made, with who came in by it, and stops any one of them without touching the others. A link can have a password, so it's no use to anyone who only finds the link. You can stop people who may only view or comment from copying, printing or exporting (commonplace holds them to it; nothing can stop a photo of the screen). **Who's had access** is a signed record of every change, which nobody can alter. And since anyone can call themselves anything, **Check it's really them** gives you both a number to compare.

### For someone without commonplace

Export → *Page to read in any browser* makes one web page of a document, spreadsheet, presentation, design, code file, picture or PDF. It opens on a computer or a phone, asks nothing of the internet, and can have a password, which encrypts it whole.

### The Share dialog

Sharing starts from what you want: *Work together*, *Get comments*, *View only* or *Someone outside*. Each says in a sentence what the link does. **More options** has the rest (an end date, a password, one person only, approving each person), and you can keep a set of choices under a name of your own to use again.

### Settings

Settings opens on an overview of how things stand, and has a search box for finding any setting by name.

### Security

Settings → Security shows everyone who has anything of yours, and removes someone from all of it at once. A **passphrase** locks commonplace on this computer: without it, what commonplace keeps can't be read, even with the disk in hand. (Folders you keep as real files are ordinary files, so it can't cover those.) There's no reset, so make a backup first.

### Always-on computers

Files go straight between the people who have them, so a change waits until someone else is online. A computer you leave on takes away the wait. **Settings → Always-on computers** walks you through it: the other computer shows a code, you type it here, and both show the same three words. After that, **Share → Kept online** has one choice for each:

- **Sealed copy**: it can't read it, only pass it on.
- **Full copy**: it's in the folder like a person. It can read everything there, and lets people in while you're away.
- **Not kept**: straight between people, as before.

A computer with no screen has [a small download of its own](../README.md#on-a-computer-with-no-screen), which updates itself when you ask.

Switch whenever you like; nothing goes missing while you do. What you make from now on gets a sealed copy by itself, unless you turn that off.

### Shared folders

Make one with New → Shared folder, or share one of your folders (with its subfolders). Everyone in it gets everything inside: what you put there and what the others do. Folder editors can edit the files, commenters can comment on them, viewers can view them and answer forms. Moving a file in shares it; moving it out, or removing someone from the folder, takes away what they had only through it. Each file's owner does the granting from their own computer whenever it runs, so nobody needs to be online at the same time.

Use the same Drive on several computers: **Settings → Your computers → Link another computer** shows a code to type on the other one, and keeps them in sync. Or move your Drive to a new computer.

### If a computer is lost or stolen

Make a backup (Settings → Recovery) and let its recovery key protect your account: the key that is you gets locked away, and each computer gets a key of its own. Removing the lost computer (Settings → Your computers) then cuts it off for real: nobody accepts what it signs any more, and your files move to new keys it never gets.

### A second owner

Make someone you trust a **co-owner** of a file or folder (Share, beside their name). They can do everything you can, so it goes on if you ever lose your computer and your recovery key.

### Organizations

Organizations are for a company, a class or a club (Settings → **Organization**). Put people in groups and give folders to a group: whoever joins the group gets them by itself, and whoever leaves loses them. Taking someone out of the organization takes them out of every folder at once and removes the copies commonplace kept for them, while what they made stays. Admins choose rules for all of its folders (**Open**, **Standard**, **Strict**, or each one by hand) and see a signed record of who was given what. It runs on its people's own computers: an admin's has to be on for a change to reach everyone, so have two or more. Admins never see anyone's own Drive.

### If someone loses who they were

With no backup and no other computer, they start again as someone new, and their old self is left behind in everything you share. Send them a link to one file. When someone with the same name as a person who's already there turns up, Share asks whether it's them. Compare the numbers with them, on a call or in person, and the new identity takes the old one's place, with the same role, in every file and folder you decide on. The old one is taken out. Files only that person owned are the exception: nobody else can change who has those, unless there's a co-owner.

### Recovery

Make a backup in your profile and you get a recovery key. If you lose your computer, a new one plus the backup file and the key becomes you again, with your files. The backup stays up to date once a day.
