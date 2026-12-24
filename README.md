<img src="apps/desktop/build/icon.png" width="88" alt="">

# commonplace

**A free, open-source office suite you collaborate in like Google Workspace, without a server or an account.** Documents, spreadsheets, presentations, projects, calendars, whiteboards, forms and a shared drive, synced directly between the people using them.

![Two people working on the same document: Sam's suggested edit and reply in the margin, his cursor in the text](docs/images/doc.png)

Work on the same file at the same time, see each other's cursors, leave comments, suggest edits, share with a link, and go back to any earlier version. It works the way you'd expect from an online office suite, except nobody runs it. There is no company in the middle holding your files, no sign-up, no subscription and no ads. Your files live on your computer and on the computers of the people you share them with, and travel directly between you, encrypted end to end.

- **No account.** Open the app, type your name, start working. Your identity is a key made on your computer.
- **No server.** Computers find each other on a peer-to-peer network and connect directly. Nobody can read your files in transit, sell them, lose them in a breach, or lock you out.
- **Works offline.** Edits are saved on your computer first and merge on their own when you meet again, like a git merge that resolves itself. Where two people changed the same sentence, the owner sees both and picks.
- **A look without opening.** Press Space on any file in the Drive to see it: documents, decks, spreadsheets, photos, films, databases, archives. Arrows go on to the next. Typing goes to a file by its name.
- **Tabs, one or two at a time.** Each file opens in a tab next to the Drive, and stays as you left it: its place, its undo, what you were typing. A link to a file opens it in a tab too; hold Ctrl (⌘ on a Mac) to open it behind, or Shift to open it beside what you're reading. Drag a tab to a side of the window to see two at once. They're there again next time.
- **One file in another.** A chart, some cells, a slide, a drawing, a photo, a PDF page, a notebook's plot or a project's tasks can go in a document or on a slide: pick it from the file it's in, or copy and paste it. It stays as it was, for everyone who reads it, and when it changes where it's from, anyone who has both sees **Update** on it. Charts and tables on slides stay real ones, so they go to PowerPoint that way.
- **Any file.** Add anything up to 100 MB, one file or a whole folder. Most open right here: PDFs, books, photos (camera RAW too), video with its subtitles, Jupyter notebooks, data files (Parquet, Stata, SPSS, SAS, R, MATLAB, HDF5 and more), Photoshop files, 3D models, CAD drawings, maps and GPS tracks, databases, notebooks, old mail, and what's inside a zip. Big files, and kinds that can run code, wait for you to say yes before they take space on your computer.
- **Real files, if you want them.** Keep My Drive or a shared folder as an ordinary folder on your computer: documents as Markdown, spreadsheets as CSV, code and uploads as themselves. Edit them in any editor, with a script or with an AI, and the changes merge with everyone else's, keeping what plain files can't hold (comments, formatting, formulas nobody touched). Whoever shares a folder decides whether it may be kept as files.
- **Your files, where they are.** Open a Word, Excel, PowerPoint or OpenDocument file from your own folders and it's edited in place: the file on disk is what you save, with its styles, charts and macros left as they were. Word's comments and tracked changes are commonDocs' comments and suggestions: reply, resolve, accept or suggest here, and Word shows the same.
- **Yours to keep.** Import and export Word, Excel and PowerPoint (`.docx`, `.xlsx`, `.pptx`), OpenDocument (`.odt`, `.ods`, `.odp`), `.csv`, `.ics`, `.md`, `.svg`, `.png` and PDF. MIT licensed.

## The apps

**commonDrive** keeps your files: list or icons, folders, filters, and a history of every version. Projects have a shelf of their own at the top, each with what it's for, how much is done and when it's due. In the list, a folder opens in place with its arrow (or → and ← on the keyboard).

The sidebar holds a few places, and whatever you pin there: a folder, a file, an app, a view, or a set of tabs to open together again. The rest is one click away under **Everything else**. **Go to…** (Ctrl+K, or ⌘K, anywhere) finds a file by its name or by the words in it, documents, spreadsheets, PDFs, Word files and books included, and opens it at that place. It also starts new files and goes to settings.

**Links** go both ways. Type `@` in a document, in the comments of any file, or in a task's notes to point to a file; that file's ⋯ menu shows what links to it. Rest the mouse on a link to see what it is, and open it there or beside your work. When you come back to a file that others have changed, it says so, and shows you what's different.

![commonDrive in icon view: a document, a presentation and a spreadsheet](docs/images/drive.png)

**commonDocs** has markdown documents for writing that flows, and paged documents with paper size, margins, fonts and colors. Both have links, LaTeX math, tables, images, footnotes, a table of contents that keeps itself up to date, find and replace, a word count, spell checking, comments, and a suggesting mode whose edits others accept or reject. Paged documents have headers and footers ("Page {page} of {pages}"). Compare a document with another version of it, and every difference comes in as a suggestion to accept or reject (in a Word file, as tracked changes). Mail merge writes a letter for each row of a spreadsheet.

**commonSheets** has formulas (SUM, AVERAGE, IF, VLOOKUP, SUMIFS and more), several sheets per file, number formats and styles, sorting, frozen rows and columns, conditional formatting and color scales, dropdowns and checkboxes, charts (columns, bars, lines, areas, pies and rings, side by side or stacked) and summaries by group, like pivot tables. Filters change only your own view, so nobody's rows vanish under them. Pivot tables gather rows by up to three columns (dates by month or year), spread them across another, and stay live formulas. Goal seek finds what a number has to be for a formula to come out right.

![commonSheets: a budget with checkboxes, a dropdown, highlighted overspending and a chart](docs/images/sheet.png)

**commonSlides** has layouts, themes, text boxes, shapes, images, tables, charts, speaker notes, transitions and full-screen presenting. Presenter view puts the slides on a second display and keeps your notes, the next slide and a timer on yours. Tables are typed in where they are: Tab goes on to the next cell and makes a new row at the end; rows, columns and merged cells are a right-click away. Double-click a chart for its numbers, its kind and its colors; cells copied from a spreadsheet paste straight in. PowerPoint and OpenDocument decks are edited in place, a chart's own workbook included. Select several boxes to line them up or space them out; edges and gaps hold on as you drag. Boxes can arrive click by click, whole or line by line, and that's saved in .pptx and .odp files too.

![commonSlides: editing a slide, with the slide strip on the left](docs/images/slides.png)

![Presenter view: the current slide, the next one, speaker notes and a timer](docs/images/presenter.png)

**commonProjects** turns a folder into a project: what's in the folder is in the project, and whoever has the folder has all of it. **Home** says what's next, what others did since you last looked, how it's going and where things are; **Tasks** has what there is to do; **Files** is the folder. Paste a whole plan where you'd add a task and it's all there: lines with others indented under them become epics, `*3` is points, `!high` a priority, and `(after Book the hall)` what it waits for. That's all a project starts with. Add a **Calendar**, **Sprints** or **Requests** when you want them; hiding one deletes nothing.

![commonProjects: a project's tasks on a board, one open in the side panel](docs/images/tasks.png)

**commonMail** reads the email account you already have (any that offers IMAP), shared with whoever you choose, like a team inbox. Your password stays on your computer. Old mail saved as `.eml`, `.mbox` or Outlook `.msg` opens read-only.

**commonContacts** is an address book you share like any file. Mail shows who people are and adds a sender in one click, invites can be emailed to someone from it, and projects can give work to contacts who are on commonplace. Imports and exports `.vcf`, so it moves to and from Apple Contacts, Google Contacts, Outlook and phones.

**commonCalendar** has month and week views, all-day and repeating events, reminders, and dragging events to another day. Everyone sees times in their own time zone. Repeats can be as particular as “the last Friday of every other month”. Imports, exports and edits `.ics` files where they are, so events move to and from Google Calendar, Apple Calendar and Outlook.

![commonCalendar: a month with a weekly event](docs/images/calendar.png)

**commonBoard** is an open whiteboard for thinking and explaining: sticky notes, shapes, text, pictures, arrows and drawing, with everyone's cursor and selection live. Excalidraw and draw.io files are edited where they are; Visio (`.vsdx`) and Mermaid flowcharts come in as boards. Exports `.svg`, `.png`, `.excalidraw` and `.drawio`.

![commonBoard: sticky notes, with Sam's cursor and selection in green](docs/images/whiteboard.png)

**commonForms** collects answers. Share a form with "Can answer", and each person's answers are sealed so only people who can edit the form can read them, not the other people answering. See the answers summarized or one by one, and export them as `.csv`.

![commonForms: a summary of the answers to a sign-up form](docs/images/form.png)

**commonCode** edits code and any other plain text together: Python, JavaScript, Rust, Go, C, HTML, CSS, SQL, YAML, Markdown, shell scripts and over a hundred more, highlighted, with everyone's cursors live. The file's name says its language (`main.py`, `Dockerfile`), and the folder it's in runs down the side. Nothing runs in commonCode. Add any text file (New → Add files) and it opens here. Text written to be drawn opens beside what it looks like, redrawn as you type: web pages, Graphviz, Mermaid, AsciiDoc, reStructuredText, and LaTeX's words and maths. **Typeset** (⌘Return or Ctrl+Enter) turns LaTeX into its real pages with the TeX on your computer (Tectonic, MacTeX, TeX Live or MiKTeX), and keeps them up to date as you write: mistakes are said in plain words with their lines, double-clicking a page goes to its place in the text, and documents in several files work from any of them.

**commonNotebook** holds words, maths, code and what the code gives back, one cell after another. Jupyter notebooks (`.ipynb`), R Markdown and Quarto files (`.Rmd`, `.qmd`) open and are saved where they are, changing only the cells you changed. Press Shift+Enter and a cell runs in your own Python or R, on your own computer, in the notebook's folder and its `.venv` if there is one; tables, plots and errors appear under it, and what the cells have made is listed down the side. Nothing runs by itself: the first time you run a notebook, commonplace asks. In a shared notebook everyone sees what came back, but each person's code runs only on their own computer, when they press Run.

**Any other file** can be added too (New → Add files or Add a folder, or drag them onto the Drive), up to 100 MB each, and shared like the rest. A folder keeps its shape. You're asked once whether Office files and the like should become files to work on together or stay as they are. Images, video, audio and PDFs fill the window at any size, streamed from disk (PDFs as pages on the desk, with selectable text); any text, code included, shows highlighted, and can be copied into commonCode to edit together. SQLite databases on your computer are edited where they are: a million rows open at once, a question can be asked in SQL, and rows can be changed, added and deleted, with undo. An uploaded Word, Excel, PowerPoint or OpenDocument file can be copied into the app that edits it.

**Diagrams in commonBoard.** Connectors stay joined to the shapes they connect as you move them; shapes for flowcharts, org charts and networks; Tidy up lays a diagram out top to bottom or left to right. Write a Mermaid flowchart and it's drawn; draw.io files open as boards and boards save as draw.io files.

**commonWiki.** Documents in a folder are a wiki: type `[[` to link to another page (or make a new one), give pages properties (written as YAML front matter in Markdown), see what links to each page, and list the pages whose properties match (`type = meeting`, sorted by date).

**commonPhotos.** Photos are edited together without touching the original: crop, turn and straighten, light, clarity and sharpening, and full color grading: each hue on its own, wheels for the shadows, midtones and highlights, a curve for each color, ready looks, and `.cube` looks from other apps. Layers change just part of the picture: a gradient, a circle, or where you paint. Specks and blemishes are filled from what’s around them, and one photo’s edits can go on a whole folder of others. A photo on your computer can be saved over (its earlier versions are kept); one in the Drive is saved as a new picture.

**commonPaint.** Paint and doodle, together: brushes that feel a pen's pressure, pencil, marker, airbrush, fill, shapes, text and mirrored drawing, in layers with blending. It retouches photos too (**Paint on it**, beside any photo): heal a blemish, stamp from one place to another, soften, or cut out a piece and move it. Everything can be undone.

**commonDesign** is for posters, social images and screen mockups: frames in set sizes (A4, a square post, a story, a phone) with shapes, text, images and components on them, styled from a panel at the side. Change a component and every copy of it changes. A frame exports as a .png or .svg, and every frame as a PDF, a page each.

**commonVideo.** Any video opens with a player; **Edit** puts a timeline under it, for everyone who has the video at once. Trim, split and reorder; add other videos, pictures and sounds from the same folder; speed up or slow down without changing the pitch; fade, dissolve, and put titles over the picture. Open a subtitle file, or type captions as it plays. Move the camera over a clip or a photo, and have music dip while someone talks. Every clip can be cropped, turned and graded with the same looks, light, color wheels and curves as commonPhotos. Make it wide, tall or square. The original is never changed: saving makes a new video, or, for one on your computer, can replace it and keep how it was. It's all done on your computer, with its own video hardware.

**commonBooks** reads ePubs, and Kindle books without DRM (`.mobi`, `.azw3`) and FictionBook (`.fb2`) the same way, from [Margins](https://github.com/HarvielArcilla/margins): 28 colour schemes, faces, size, spacing and line length, pages or scrolling, two pages when they fit. Highlight in nine colours and ten styles, for everyone or just you; your place in each book stays yours and follows you to your other computers.

**PDFs** can be highlighted and noted, for everyone (as comments, with replies) or just for you (kept in your My Drive, on each of your computers). Their Tools put pages in order, turn, take out and split them, put PDFs together, fill in forms, and place a drawn signature; changes become a new version, or your own copy if you can't edit the file. Highlights can be saved into the PDF (shown by other readers), or as Markdown or W3C Web Annotations. Redacting makes a copy where the pages with something hidden are pictures, so what was under the black isn’t in the file at all; page numbers, case numbers and a watermark go on any PDF.

**Tasks** are files, in a project, any other folder or your inbox: open, move, tag and search them like the rest. (A folder shows them as one row, so hundreds don't bury its documents.) They have people, start and due dates, a priority, points, labels, a checklist, tasks inside them, links to files, web addresses and other tasks, and whatever fields and types you add. They can repeat, belong to an epic, move to another project with everything on them, and move through a workflow you choose. Write one in a line, `Fix the sign-in page /bug #web @tom !high friday`, or paste a list to make one of each. See them as a board (grouped by person, epic or priority, with limits), a checklist, a table to change many at once, a timeline you drag, or a tree. With Sprints there's a backlog and reports, and several can run at once. Narrow tasks by person, day, label, sprint and more, and save that as a view for everyone in the project. Exports `.csv` and Markdown; Jira and Trello exports come in, as a project.

**What waits for what.** A task can wait for another, in the same project or a different one. The tree shows what comes first on the left and what's after it to the right, with the tasks inside each; drag from one to another to join them. When something is due later than what waits for it starts, both say so, and one click moves everything after it just far enough. Someone who doesn't have the other project sees only that something's waited for, and when it's done.

![A project's tasks as a tree beside a document: what waits for what, one of them in another project](docs/images/tree.png)

**A project's calendar** has its deadline, milestones, sprints, due dates and the events of any calendar in its folder. Drag one to another day and it changes where it's kept. Your own calendars show each project's dates beside your events, or don't: that's yours to choose.

**Requests** are how people ask a group for work without being in its project. In an organization, a group can take requests from everyone; outside one, share a queue like a form. Each person sees only what they asked for and how it's going. The group answers, says no, or takes it on, which makes it a task; the task's progress goes back to whoever asked. A queue can take in whatever's put in a folder, take requests on by itself into a project or folder, and pass one on to another group; none of that has to be set up.

**Projects also link** files and shared folders kept elsewhere. A link gives nobody access: the project tells you which of its people can't open something, and you can give it to them there. **My work** lists what's yours to do everywhere, and has an inbox for what doesn't have a place yet, and views of your own across every project, as a list, a board or a table. Kept as real files, each task is Markdown, so an AI or a script can read, change or add them.

**Tags** go on any file, just for you or for everyone who has it; each one is a place in the sidebar, and `#draft` finds it in search. **Summary** shows the days you changed things, what takes up the space and how near your limits it is, and the tasks and projects you've finished. It's worked out on your computer and nobody else sees it.

**Chat and calls.** Each shared folder has a chat, for everyone in it. Any file or shared folder can have a call, with voice, camera and screen sharing, straight between computers and encrypted end to end. **Follow me** takes everyone along: they see the file you're in, the place you're at and where you point, from one file to the next, until they scroll away. **Draw** puts strokes over any file for everyone looking at it; they fade after a few seconds and are never part of the file. Outside a call, click someone's face at the top of a file to follow them.

![Uploaded files in commonDrive: a picture, a text file, a large archive waiting to be downloaded and a program](docs/images/uploads.png)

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

![A large file someone shared, waiting for a yes before it takes space](docs/images/upload-large.png)

**Templates.** New → From a template has meeting notes, a project brief, a budget, shared costs, a project update deck, a moving-house board, a retrospective, an event sign-up and more, all built in and working offline. Save any file as your own template, or make a copy of it.

![The template gallery](docs/images/templates.png)

**Comments in every app.** Comment on a passage, a cell, a slide, a task, an event, a shape, a question or a whole file, reply, and resolve. Type @ to mention someone with access. **Activity** in commonDrive lists mentions, replies, comments on your files and files shared folders bring you, with a notification when you're elsewhere.

![A comment on a spreadsheet cell, mentioning Maya](docs/images/comments.png)

**The apps work together.** Type @ in a document to place a person, a file or a date as a chip; clicking a file opens it, and a date can go straight onto one of your calendars. Select some lines and **Send to a project**: each line becomes a card, people in it become who it's assigned to and dates become due dates. Calendars can show the due dates from your projects (for you only; nothing is copied). Copy a chart from commonSheets as a picture and paste it into a document or slide. Each file still keeps its own people: linking to a file never shares it.

![Lines with chips for a date, a person and a file, about to become tasks](docs/images/links.png)

**Finding your way around.** Star the files you use most and find them under **Starred**, whatever folder they're in. Removing a file moves it to the **Trash**, where it keeps syncing and can be put back; the trash empties itself after 30 days (a setting). Light or dark theme, or the same as your computer's. Press Ctrl+/ (⌘/ on a Mac) for every keyboard shortcut.

## Sharing

Invite people to edit, comment, only view, or (for forms) answer; change their role, remove them, or hand ownership to someone else. Give someone **Can edit and share** and they can invite, let in and remove people too (everyone but you and others who can share), so nothing waits for your computer to be on. Invite links expire (after 7 days unless you choose otherwise) and can be limited to one person or need your approval for each person.

**How long access lasts.** Each invite link, and each person in the Share dialog, can have access:

- **until you remove them** (the default);
- **until a date and time**, when it ends on its own on every computer;
- **only while you're online**, as a *guest*: they never receive the file's keys, and your computer passes changes to them only while it's running.

For the last two, you choose what happens to their copy when access ends (or, for a guest, while you're away): they keep a **read-only copy** as it was, or commonplace **removes it**. Their edits stop being accepted either way. commonplace removes its own copy as asked, but can't stop someone who saved one another way; ending access stops everything new, and that part can't be worked around. Anyone can always remove any file from their own Drive, whatever their access.

![The share dialog: invite link options and the people with access](docs/images/share.png)

**Keeping hold of it.** The Share dialog lists every link you've made, with who came in by it, and stops any one of them without touching the others. A link can have a password, so it's no use to anyone who only finds the link. You can stop people who may only view or comment from copying, printing or exporting (commonplace holds them to it; nothing can stop a photo of the screen). **Who's had access** is a signed record of every change, which nobody can alter. And since anyone can call themselves anything, **Check it's really them** gives you both a number to compare.

**For someone without commonplace.** Export → *Page to read in any browser* makes one web page of a document, spreadsheet, presentation, design, code file, picture or PDF. It opens on a computer or a phone, asks nothing of the internet, and can have a password, which encrypts it whole.

**Sharing** starts from what you want: *Work together*, *Get comments*, *View only* or *Someone outside*. Each says in a sentence what the link does. **More options** has the rest (an end date, a password, one person only, approving each person), and you can keep a set of choices under a name of your own to use again.

**Settings** opens on an overview of how things stand, and has a search box for finding any setting by name.

**Settings → Security** shows everyone who has anything of yours, and removes someone from all of it at once. A **passphrase** locks commonplace on this computer: without it, what commonplace keeps can't be read, even with the disk in hand. (Folders you keep as real files are ordinary files, so it can't cover those.) There's no reset, so make a backup first.

**Shared folders.** Make one with New → Shared folder, or share one of your folders (with its subfolders). Everyone in it gets everything inside: what you put there and what the others do. Folder editors can edit the files, commenters can comment on them, viewers can view them and answer forms. Moving a file in shares it; moving it out, or removing someone from the folder, takes away what they had only through it. Each file's owner does the granting from their own computer whenever it runs, so nobody needs to be online at the same time.

![A shared folder's share dialog, with the folder's files behind it](docs/images/shared-folder.png)

Use the same Drive on several computers: **Link another computer** in your profile keeps them in sync. Or move your Drive to a new computer.

**If a computer is lost or stolen.** Make a backup (Settings → Recovery) and let its recovery key protect your account: the key that is you gets locked away, and each computer gets a key of its own. Removing the lost computer (Settings → Your computers) then cuts it off for real: nobody accepts what it signs any more, and your files move to new keys it never gets.

**A second owner.** Make someone you trust a **co-owner** of a file or folder (Share, beside their name). They can do everything you can, so it goes on if you ever lose your computer and your recovery key.

**Organizations** are for a company, a class or a club (Settings → **Organization**). Put people in groups and give folders to a group: whoever joins the group gets them by itself, and whoever leaves loses them. Taking someone out of the organization takes them out of every folder at once and removes the copies commonplace kept for them, while what they made stays. Admins choose rules for all of its folders (**Open**, **Standard**, **Strict**, or each one by hand) and see a signed record of who was given what. It runs on its people's own computers: an admin's has to be on for a change to reach everyone, so have two or more. Admins never see anyone's own Drive.

**If someone loses who they were.** With no backup and no other computer, they start again as someone new, and their old self is left behind in everything you share. Send them a link to one file. When someone with the same name as a person who's already there turns up, Share asks whether it's them. Compare the numbers with them, on a call or in person, and the new identity takes the old one's place, with the same role, in every file and folder you decide on. The old one is taken out. Files only that person owned are the exception: nobody else can change who has those, unless there's a co-owner.

**Recovery.** Make a backup in your profile and you get a recovery key. If you lose your computer, a new one plus the backup file and the key becomes you again, with your files. The backup stays up to date once a day.

## How it works

- Every file is a CRDT (Yjs). Copies that have seen the same edits are identical, in any order, so nobody has to be online to "own" consistency.
- Your edits are saved on your computer first. When anyone else with the file is online at the same time as you, your computers find each other on a peer-to-peer network (Hyperswarm), connect directly, and exchange what each is missing.
- Every byte that leaves your computer is encrypted with the file's key. The key travels only inside the invite link, or sealed to each member after someone is removed.
- Your identity is a keypair created on first launch. Your name and cursor color are yours to pick. Each file's owner signs who may read or edit it, and every computer checks those signatures.
- Computers on the same network find each other directly and sync without internet.

The tradeoff, chosen on purpose: changes travel only while at least one other person (or computer) that has the file is online. If you'd rather not wait for that, run an always-on relay (below). It's optional and needs nothing but a computer you leave on.

See [docs/ROADMAP.md](docs/ROADMAP.md) for what comes next, [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design, [docs/MODEL.md](docs/MODEL.md) for how spaces, clouds and computers work, and [docs/DEBT.md](docs/DEBT.md) for what's known to need cleaning up.

## Install

**Download the app.** No Git, Node.js or Terminal needed:

| | |
|---|---|
| macOS, Apple Silicon (M1 and later) | [commonplace-mac-arm64.dmg](https://github.com/HarvielArcilla/commonplace/releases/latest/download/commonplace-mac-arm64.dmg) |
| macOS, Intel | [commonplace-mac-x64.dmg](https://github.com/HarvielArcilla/commonplace/releases/latest/download/commonplace-mac-x64.dmg) |
| Windows 10 and 11 (x64 and ARM) | [commonplace-windows-setup.exe](https://github.com/HarvielArcilla/commonplace/releases/latest/download/commonplace-windows-setup.exe) |
| Linux | [commonplace-linux-x86_64.AppImage](https://github.com/HarvielArcilla/commonplace/releases/latest/download/commonplace-linux-x86_64.AppImage) |

Every version is on the [releases page](https://github.com/HarvielArcilla/commonplace/releases). The builds aren't signed with a paid developer certificate, so the first time:

- **macOS:** open the `.dmg` and drag commonplace to Applications. Open it; when macOS says it can't check the developer, open **System Settings → Privacy & Security** and choose **Open Anyway**.
- **Windows:** run the installer; if SmartScreen appears, choose **More info**, then **Run anyway**.
- **Linux:** make the AppImage executable (`chmod +x`) and run it.

When your computer asks whether commonplace may use the network, allow it (on Windows, for private networks too, for same-network sync), or other people's computers can't reach yours. After that, commonplace keeps itself up to date: a new version downloads in the background, is checked against the project's signature (see [Signed releases](#signed-releases)), and goes in when you quit, or straight away with **Restart now**. Turn that off under Settings → Updates ("Install new versions by themselves"). On a Mac this needs commonplace in a folder you can write to, like Applications, not run from the disk image; where it can't replace itself, it opens the new installer for you instead.

**Or install from source**, to always have the newest work on `main`. One command installs everything it needs (Git and Node.js too, if they're missing) into `commonplace` in your home folder, adds a launcher, and from then on **Update and restart** in the app updates it in place.

macOS or Linux (Terminal):

```sh
curl -fsSL https://raw.githubusercontent.com/HarvielArcilla/commonplace/main/scripts/install.sh | bash
```

Windows (PowerShell):

```powershell
powershell -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/HarvielArcilla/commonplace/main/scripts/install.ps1 | iex"
```

The scripts are short and commented: read [install.sh](scripts/install.sh) or [install.ps1](scripts/install.ps1) before running them if you like. Settings: `COMMONPLACE_DIR` (install location), `COMMONPLACE_NO_SHORTCUT=1`.

Either way, the update check only asks GitHub's public API about this project's releases or commits, and sends nothing about you or your files. Turn it off in Settings → Updates. Closing the window quits commonplace, and files stop syncing until you open it again.

### By hand

Requires Git and Node 20+.

```sh
git clone https://github.com/HarvielArcilla/commonplace.git
cd commonplace
npm install
npm start            # builds the window UI and starts the app
npm test             # end-to-end tests on a private local DHT
```

On Windows, if PowerShell says running scripts is disabled, use `npm.cmd install` and `npm.cmd start`.

To try collaboration on one computer, start a second copy with its own identity and files:

```sh
COMMONPLACE_PROFILE=bob npm start                 # macOS / Linux
$env:COMMONPLACE_PROFILE="bob"; npm.cmd start     # Windows PowerShell
```

Create a document in one window, open **Share**, copy an invite link, and paste it into **Join with invite** in the other.

To run on a private network instead of the public DHT, set `COMMONPLACE_BOOTSTRAP=host:port` (and optionally `COMMONPLACE_DHT_HOST`).

## Always-on relay (optional)

A relay is a small program you leave running on any computer that stays on: an old laptop, a Raspberry Pi, a free cloud VM. It keeps encrypted copies of files it can't read, so people who are never online at the same time still sync, and it passes changes along live when two computers can't reach each other directly. It can't forge edits either: every change is signed by the person who made it and checked against the file's members.

The easiest way: on the computer you leave on, open commonplace and turn on **Settings → Always-on relay → Keep files for others on this computer**. Your new files use it straight away, and **Copy address** gives the address for others. It runs while commonplace does; closing the window leaves commonplace in the tray.

Or run it on its own, without the app (a server or a Raspberry Pi, say):

```sh
npm run relay                     # from a clone of this repo, or:
node packages/relay/bin/commonplace-relay.js --dir ~/relay-data --quota 4
```

It prints an address starting with `cpr1.`. Paste it into your profile in commonplace (used for new files and to sync your own computers), or into a file's **Share** dialog. Everyone working on that file then uses it.

A relay also keeps uploaded files (encrypted, under names it can't link to their contents), so they download while whoever uploaded them is away. `--no-files` keeps documents only. Everything counts toward `--quota`.

## A server for your group (optional)

When a group outgrows waiting for each other, it can run a **server**: commonplace with no window, on a computer that stays on. It hosts **team drives**. Files in a team drive stay owned by whoever added them, but the server keeps them and lets everyone in the drive in, so nobody has to be online at the same time and nobody's laptop is the bottleneck. Unlike a relay, a server can read what it hosts; files that shouldn't be read by it stay in My Drive.

```sh
npm run server                    # from a clone of this repo, or:
node packages/server/bin/commonplace-server.js --dir ~/server-data --name "Acme server"
```

The first time, it prints a link. Open it in commonplace (**Join with invite**) to become the server's admin, then make team drives from **Settings → Servers and team drives**. Team drives are being replaced by clouds and shared drives ([docs/MODEL.md](docs/MODEL.md)).

**Your own bootstrap node.** commonplace first finds the network through Hyperswarm's public bootstrap nodes, then remembers the computers it meets and starts from those. A group that would rather not depend on the public nodes can run its own (`npx hyperdht --bootstrap --host <its public IP> --port 49737`) and list it under Settings → Network.

## Signed releases

Releases are signed, and the app installs one only if its signature checks out against the release key built into it (`apps/desktop/src/release-key.js`). Each release has `release.json`, listing the SHA-256 of every installer and the commit it was built from, and `release.json.sig`, an Ed25519 signature over it. The app checks the signature, then checks the installer it downloads byte for byte; copies installed from source move to exactly the signed commit. Someone who took over the GitHub account couldn't push an update to anyone without also having the release key.

To check a release yourself: download its files into a folder and run `node scripts/release-key.mjs verify <folder>`.

For the maintainer, once: run `node scripts/release-key.mjs setup` on your own computer, with the GitHub CLI signed in. It makes the key, puts the public key in `apps/desktop/src/release-key.js` (commit that), stores the private key as the repository's Actions secret `RELEASE_SIGNING_KEY`, and prints it once for you to keep somewhere safe offline. CI signs every release from then on. Until a key is listed, the app still tells people about new versions but marks them unverified and doesn't install them by itself.

## Build installers

```sh
npm run dist:mac -w @commonplace/desktop     # .dmg and .zip, Apple Silicon and Intel (run on a Mac)
npm run dist:win -w @commonplace/desktop     # one .exe installer for x64 and ARM64 (run on Windows)
npm run dist:linux -w @commonplace/desktop   # .AppImage
```

GitHub Actions (`.github/workflows/build.yml`) runs the tests and builds all three on every push to `main`. A new version number in `apps/desktop/package.json` (or a pushed `v…` tag) also publishes them as a GitHub release, which is where the Download links and the installed app's update check look.

Builds aren't signed with paid certificates. The macOS app is signed ad hoc (Apple Silicon won't run an app with no signature at all), so macOS asks you to approve it once rather than calling it damaged.

## Layout

```
packages/core    identity, encryption, storage, sync engine, P2P transport
packages/drive   commonDrive: the file index, background syncing, history, linked computers
packages/docs    commonDocs: the app descriptor, rich-text editor, comments and suggestions
packages/sheets  commonSheets: workbook model, formula engine, .xlsx, .ods and .csv
packages/slides  commonSlides: deck model, text-box editor, .pptx and .odp import and export
packages/projects commonProjects: a folder with a goal and its work
packages/tasks   tasks, sprints and plans
packages/requests asking a group for work, sealed to the group
packages/calendar commonCalendar: events, repeats, .ics
packages/whiteboard commonBoard: shapes, connectors and diagrams, drawing them as SVG
packages/design  commonDesign: frames, images, components, exports of frames
packages/paint   commonPaint: marks on layers, fills and healing
packages/video   commonVideo: the edits to a video, and mixing its sound
packages/photos  commonPhotos: edits as a list, drawn on the graphics card
packages/forms   commonForms: questions, sealed answers, .csv
packages/code    commonCode: code and plain text, the CodeMirror editor
packages/notebook commonNotebook: cells, .ipynb, .Rmd and .qmd in place
packages/relay  the optional always-on relay
packages/server  the optional server that hosts team drives
apps/desktop     Electron shell (background process + window UI)
scripts/         one-step installers and launchers
test/            end-to-end sync, access, conflict, history, relay, recovery and app tests
```

## License

MIT. See [LICENSE](LICENSE).
