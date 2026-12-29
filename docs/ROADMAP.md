# Roadmap

What comes next, in order. How things work is in [MODEL.md](MODEL.md);
shortcuts taken along the way are in [DEBT.md](DEBT.md). Everything stays free and
peer to peer, with no commonplace cloud.

## 1. Foundations (much else waits on these)

- **Open and Sealed** ([MODEL.md](MODEL.md#open-and-sealed)), with files
  encrypted at rest. commonCode's terminal, Git live sessions and agents
  need Open folders. *Built: Sealed at rest; Open folders, with documents
  (Markdown) and spreadsheets (CSV) edited on disk and merged back, so an
  AI can work on them as plain files.*
- **Always-on computers** ([setup](guide/always-on.md)): one
  program that keeps sealed or full copies, set up by a code. *Built, with a small download for computers with no
  screen that updates itself. Next: finding a new one on the same network
  without a code, updating one from the app, and showing what one has kept of a folder over time (backups).*
- **Agents**: the `commonplace` command with `--json`, an MCP server, scoped
  agent tokens for Sealed files.
- **Limits** sized to each computer and set by its owner.
- **An app kit.** One way for an app to get its document model, sharing,
  history, comments, export, import and its place in the window, so each
  new app below is its own logic and little else.

## 2. Everyone's daily work

- **Calls and screen sharing** from any file or shared folder (WebRTC,
  peer to peer; a small group connects directly, a larger one through a
  Server computer that forwards streams). *Built for small groups; larger
  calls come with Server computers.
  "Follow me" and drawing over any file work between people in a call.*
- **Chat** in each shared folder and team, next to comments. *Built.*
- **Shared highlights and notes on PDFs and ePubs**: a layer on the
  uploaded file itself, so everyone who has the file has them, each with
  who made it; private ones stay in your own My Drive. Exported as standard
  PDF annotations into the PDF, and for books as W3C Web Annotations or
  Markdown. *Built for PDFs; books come with commonBooks.*
- **PDF work**: fill in forms, sign, merge, split and reorder pages.
  *Built.*

## 3. New apps

- **Tasks, issues and sprints**: issue keys (`WEB-142`), types,
  priorities, assignees, estimates, a backlog, sprints with dates, epics,
  links between issues, workflows (which state can follow which), and
  sprint and due dates on commonCalendar. Builds on the boards there now.
  *Built.*
- **commonBooks**: the ePub reader from
  [margins](https://github.com/HarvielArcilla/margins) (its fonts, themes,
  page turns and highlight drawing), with highlights and notes shared live.
  Your place in a book stays yours. *Built, with nearly all of margins: its page curl, faces, paper,
  presets, stats and help with reading.*
- **commonWiki**: linked pages in a shared folder, with `[[links]]`,
  backlinks, and pages that list other pages by their properties.
  *Built, in commonDocs: [[ links pages (or makes a new one), each page
  has properties (YAML front matter in Markdown) and shows what links to
  it, and a list block shows the folder's pages that match.*
- **Diagrams in commonBoard**: connectors that stay attached, shape
  libraries (flowcharts, org charts, network and cloud icons), automatic
  layout. One canvas for whiteboards and diagrams, not two apps. *Built:
  connectors (straight or elbow) that stay joined, flowchart, org chart and
  network and cloud shapes, a layered Tidy up, Mermaid flowcharts and
  draw.io files in, and draw.io out.*
- **commonPhotos**: a viewer and editor. Edits never touch the original:
  they're a shared list (crop, exposure, curves, layers, masks; brushes
  as strokes), drawn on the GPU. JPEG, PNG and WebP; HEIC and RAW later.
  *Built: crop, straighten and lean, light, haze, noise and glow, color
  wheels and curves, scopes, and up to 24 layers (changes, colors, text,
  pictures) with masks, blurs and blending. Left: layers in folders, and
  opening a Photoshop file's layers.*
- **commonDesign**: frames, shapes, text, images and components, for
  posters, social images and interface mockups. Starts from commonBoard's
  canvas. SVG, PNG and PDF out. *Built: frames in poster, social and
  screen sizes (or any size), with what's on them cut to them; shapes,
  text in 31 faces, images kept small enough to sync; components whose
  copies change with them; the pen, points, joining and cutting shapes,
  gradients, shadows, masks, named colors, automatic layout; each frame
  out as .png or .svg, and every frame as a PDF, a page each; clicking
  from screen to screen; publications, ready for a print shop; and motion.
  Left: variants of a component.*
- **commonVideo**: any video, edited where it is: cutting, several clips,
  titles, sound, dissolves, speed, and commonPhotos' color, with the
  original kept. *Built: see [VIDEO.md](VIDEO.md), which says what's left.*

## 4. Reaching more people

- **Phones** (iOS, Android). Phones can't stay connected in the
  background, so they lean on relays and Server computers (section 1).
- **Opening a link without the app**: a read-only page for someone who
  hasn't installed commonplace yet.
- **Moving in**: bring a whole Google Drive, Dropbox, Notion or Obsidian
  folder, with its folders and links.
- **People without accounts**: contacts, adding someone by QR code, and
  remembering who you share with.
- **Other languages.** *Built: Spanish, French and German, chosen in Settings, and a way to add more
  ([TRANSLATING.md](TRANSLATING.md)). A native speaker should read each one.*
- **Screen readers.** (Every button, field and dialog has a name a screen reader says, and cells are
  read out as you move; nobody who depends on one has tried it yet, and that's what's needed.)
- **An outside security review.** (What we've tested ourselves: [SECURITY.md](SECURITY.md).)

## 5. Next, in this order

**Built for 0.9:** a storage limit that moves uploads to an always-on
computer; recovery with a key alone; how it all works, in pictures;
commonMessages, with photos; an organization's always-on computer for its
files, its people's storage and their messages. **Since:** links that open a
file in a browser, with forms to answer, comments, video, and an always-on
computer that shows them while yours are off. **Next:** a phone app, for
which notifications on iPhone would need a small server; searching inside
files that have moved off.

0. **On this computer**: folders you add (your Desktop, Documents, a
   project) shown in the sidebar as they are, nothing copied. Markdown,
   CSV and text open to edit in commonDocs, commonSheets and commonCode,
   saved back where they are, with changes from other apps merged in and
   the last 20 versions kept; pictures, PDFs, video, books, mail and web
   pages are shown. Sharing one makes it a shared folder kept as files
   right there; any space can also be kept in a folder that already has
   files, which join it. *Built.*

1. **commonMail and bookings**: a mailbox you connect and read together,
   and mail archives read in place. An integration, not a service. See
   [MAIL.md](MAIL.md). *Built: IMAP inboxes read and answered together, invitations both ways, and archives. Bookings are
   still to come.*
2. **Contacts**: an address book shared like any file, .vcf in and out;
   what invites, assignees and mail draw on. *Built: commonContacts (in
   the sidebar); senders added from mail in one click and named as your
   contacts have them; invites emailed to a contact from your own mail
   app; contacts linked to people on commonplace can be given tasks
   before they join a board.*
3. **Notes**: quick capture, for what doesn't need a document. *Built:
   Ctrl+J, into a page of jottings or a project. Still to come: from
   outside the app, with a shortcut that works anywhere.*
4. **Timelines**: a Gantt view of tasks (dates, lengths, what waits on
   what). *Built, in commonProjects.*
5. **Data files and databases**: tables with typed columns and views;
   reading XML, JSON, Parquet and SQLite files as tables. *Built: SQLite,
   Parquet, Arrow and Feather, Avro, JSON Lines, NumPy (.npy, .npz),
   Stata (.dta), SPSS (.sav, .zsav), SAS (.sas7bdat, .xpt), R (.rds,
   .RData), MATLAB (.mat) and HDF5 (.h5, .nc4), as tables: 1,000 rows
   shown, and each column summed up (its spread, its commonest values,
   what's missing) from up to 100,000. A table can be copied into
   commonSheets. A .safetensors model lists its tensors. They're read in a
   thread with a time and memory limit, so a damaged file can't hang the
   app. Python's pickles (.pkl, .joblib, .pt) stay shut: reading one can
   run code. JSON and XML open as code. Databases of our own are commonTables.
   Built.*
6. **Formats from other apps**: HEIC, TIFF and RAW pictures; .rtf, Office
   templates, macro-free Office files; Outlook .msg and .pst; Visio .vsdx;
   Jira and Trello exports into a project; Pages, Numbers and Keynote.
   *Built: TIFF anywhere and HEIC on a Mac, shown; .rtf into commonDocs;
   Word, Excel and PowerPoint templates and files with macros (macros
   left behind), and OpenDocument templates; Outlook .msg read in
   commonMail; Jira CSV and Trello JSON into a project; Pages, Numbers
   and Keynote shown by the preview they keep inside; Visio .vsdx (and
   its templates) onto a commonBoard, every page, connectors joined.
   Camera RAW (.cr2, .cr3, .nef, .arw, .dng, .raf and more) shows the
   picture the camera put inside; Outlook .pst and .ost open as mail,
   read-only. (Visio's older .vsd stays out.)*
7. **Everything else** in the file-format gaps: comics, Kindle books
   without DRM, notebooks, subtitles, fonts, 3D models, maps. *Built:
   .cbz comics, Jupyter notebooks (words and maths, code, and every saved
   output: tables, pictures, errors, and Plotly and Altair charts drawn
   live; nothing run, their code a click away), fonts; Kindle books without DRM (.mobi,
   .azw3) and FictionBook (.fb2), made into an ePub as they open so
   highlights and notes work the same. Subtitles (.srt, .vtt, .ass)
   saved beside a video show on it. 3D models (.stl, .obj, .ply, .3mf,
   .glb, .gltf, .fbx, .dae, .usdz) turn and zoom; maps (.gpx, .kml, .kmz,
   .geojson, .topojson) are drawn here with distance and climb, with streets
   under them for whoever wants them; .zip, .tar and .tar.gz open like folders.
   CAD: solids (.step, .iges, .brep) as 3D models, .dxf drawings on paper.
   Photoshop (.psd, .psb), Illustrator (.ai, by the PDF inside it), Sketch,
   Procreate and Krita by the picture they keep; HEIC on every system;
   .tar.bz2 and .tar.xz. Office from before 2007: .xls with its values,
   .ppt and .doc as their words, slide by slide and paragraph by paragraph.
   (.cbr, .rar and .7z stay out: the readers there are carry unrar's
   license, which isn't free. .dwg too: its only free reader is GPL.)*
8. **Text drawn beside its source**: in commonCode, a file written to be
   drawn opens side by side with what it looks like (or as the page, or
   as text), redrawn as you type: Graphviz (.dot, .gv), Mermaid (every
   diagram kind), R Markdown and Quarto (their code isn't run), AsciiDoc, reStructuredText, and LaTeX as its words and
   maths (not a typeset PDF). Only a picture is shown: no scripts, nothing
   fetched. Excalidraw drawings come onto a commonBoard. *Built. PlantUML
   stays out: drawing it needs Java or a server.*

9. **Moving in, and working as a team.** *Built: commonTables; moving in
   from Notion, Obsidian and Google Drive; folder home pages with updates
   and decisions; approvals and read confirmations on any file; Git for
   folders on this computer; and AI tools, over MCP, in files you choose.*
   Still to come: relays for a whole organization, and phones.

10. **Things that happen by themselves.** *Built: AI edits as suggestions,
    automations, forms that fill a table, tables in documents, a map of
    records, meeting notes and project updates.* *Built since: links
    between tables in different files, notes from calls, and searching the words in pictures and scans.*

11. **A studio.** *Built: commonPhotos, commonVideo, commonPaint, commonDesign and commonMusic; Photoshop files as layers, designs that can be clicked through, and cuts and songs for other programs.* *Built since: pushing paint along, takes in commonMusic, comments at a moment, lighter copies of heavy footage, and commonSolids for 3D parts.* Still to come: plug-ins in commonMusic if they can be run safely.

12. **Showing and printing.** *Built: dashboards in commonSheets; records on paper, and invoices, in commonTables; publications and motion in commonDesign, and designs over videos in commonVideo.* Decided against, for now: booking pages, which need something online to answer strangers.

13. **What would keep a company from switching.** *Built: Microsoft and Google accounts in commonMail, with folders, filing, snooze, rules and automatic replies; online calendars both ways, finding a time, and rooms; signing in with a company account, records of opened files, and keeping removed ones.* Still to come: phones, which are an app of their own; larger calls, through an always-on computer; a record of opened files that all admins share. Only the project's owner can do these: an application ID with Microsoft and Google, certificates to sign the apps for Windows and macOS, and an outside security review.

14. **What people would miss in the first week.** *Built: scatter and combined charts, locked cells and print setup in commonSheets; branching, pages, files and more kinds of question in commonForms; emphasis, motion paths, exits, slide masters and recording a talk in commonSlides; captions, cross-references and citations in commonDocs; replies and reactions in commonMessages; time spent in commonProjects; and real brushes, masks, color harmonies, animation and time-lapse in commonPaint.* Still to come: macros in commonSheets, if they can be run safely.

15. **Your own server.** *Built: a [home server](guide/home-server.md), so that a laptop keeps only what's used.* Still to come: starting without anyone signing in, a second home server as a backup, the ordinary folders of that computer, and playing a video while it downloads.

16. **Next.** Assemblies that move, and simple strength checks, in commonSolids; bookings by email.

## What people use Adobe's apps for

In this order. Each part has to be as quick as the rest of the app, and to
work without anything online.

1. *Built: motion graphics in commonDesign.* Keyframes for looks as well as
   places, drawn easing curves, parenting, motion paths, animated text,
   opacity masks (track mattes), animated components inside others, wiggle,
   motion blur.
2. *Built: selecting the subject of a photo, and taking its background
   away*, in commonPhotos, commonDesign, commonSlides and, over time,
   commonVideo.
3. *Built: tracking something in a video, so titles, overlays and masks can
   follow it, and steadying a shaky one.*
4. Photos as the camera took them (raw), developed without changing them.
   They open with the picture the camera made.
5. *Built: more of what an illustrator needs: line profiles and brushes,
   gradients of many colors, patterns, text along a path and as shapes,
   offsets, blends, repeats, and images traced to shapes.* Not yet: gradient
   meshes, and brushes made from a drawing.
6. After that: a camera and depth in motion, expressions, and particles.

## Saving in place

A file opened from your own folders should be saved as itself, keeping
whatever this app doesn't show.

- *Built:* text and code, Markdown, .csv, Excel (.xlsx, .xlsm, .xltx,
  .xltm), Word (.docx, .docm, .dotx, .dotm) and PowerPoint (.pptx,
  .pptm, .potx, .ppsx, .ppsm).
- Plain files keep their encoding, line ends and style: in a .csv or .tsv
  only the values that changed are written, and in Markdown only the
  blocks.
- PDFs: highlights and notes are written into the file, and pages, forms
  and a signature change it where it is (never one with a digital
  signature, which that would break). Photos (.jpg, .png, .webp) are
  saved over when you say so, keeping what the camera wrote in them.
- What a file was before a sitting's edits is always among its earlier
  versions (20 for a file, 3 for one over 5 MB, none over 100 MB).
- OpenDocument (.odt, .ods, .odp and their templates). Charts in sheets,
  tracked changes and comments stay as they are.
- Animations (.pptx and .odp): entrances, emphasis, motion paths and exits.
  Others, and sounds, stay as they are until one is changed here, which
  writes that slide's animations again. In an .odp a box arrives whole, not
  line by line. A slide master made here is a layout in a .pptx; an .odp
  keeps only its own.
- Calendars and contacts (.ics, .vcf): line by line, so guests, meeting
  links and photos other apps put there stay. Diagrams (.excalidraw,
  .drawio): the first page of a .drawio; its others stay in it.
- SQLite databases (.sqlite, .db): rows changed by SQLite itself, with
  its locks, so another program can have the file open too.
- Notebooks (.ipynb, .Rmd, .qmd): a changed cell at a time, run in the
  person's own Python, R or Octave.
- The old .doc, .xls and .ppt can be read, not written.
- Tables and charts on slides, in .pptx and .odp: cells, rows, columns and
  merging; a chart's numbers, kind, title and colors, with the workbook
  inside a .pptx kept in step. Scatter, radar, bubble and stock charts,
  and diagrams, are shown and kept, not edited yet.
- Word's comments (with replies and what's resolved) and tracked changes,
  as comments and suggestions, in both directions. Tracked changes to
  formatting and to whole table rows stay in the file, not shown. An
  .odt's comments and changes aren't shown yet.
- "Open with commonplace" from Finder or Explorer, or a file given to the app
  as it starts: the file opens where it is, and going back
  shows its folder. It never makes itself the default for any file.

## Later

- Capacity across computers (distributed storage), and S3-compatible
  storage for Server computers.

## File formats

Every app reads and writes the formats other apps use, so nothing is
locked in.

| App | Formats |
|---|---|
| commonDocs | .doc (its words), .docx (and .dotx, .docm; saved in place), .odt (and .ott; saved in place), .rtf in, .md, PDF |
| commonSheets | .xls (its values), .xlsx (and .xlsm, .xltx, .xltm; saved in place), .ods (and .ots; saved in place), .csv |
| commonSlides | .ppt (its words), .pptx (and .pptm, .potx, .ppsx; saved in place), .odp (and .otp; saved in place), PDF |
| commonCalendar | .ics (saved in place) |
| commonCode | any text file; highlighting by language, see [LANGUAGES.md](LANGUAGES.md); .html shown as the page, sealed off (no internet, nothing outside its folder), its code a click away |
| commonNotebook | .ipynb, .Rmd and .qmd (saved in place); runs Python, R and Octave |
| commonBoard | .svg, .png; .excalidraw and .drawio (saved in place), .vsdx and Mermaid in |
| commonWiki | a folder of Markdown pages with `[[links]]` and YAML front matter (the way Obsidian keeps one), databases as .csv |
| commonBooks | .epub, .mobi, .azw3, .fb2; highlights as W3C Web Annotations or Markdown |
| PDFs | annotations as standard PDF annotations |
| commonPaint | .psd in and out, .abr brushes in; .png, .jpg, .mp4 and .gif out; photos painted on where they are |
| commonPhotos | .jpg, .png, .webp; .heic, .psd, .ai and camera RAW shown |
| Databases | SQLite (changed in place, asked in SQL) |
| Shown here | 3D models, CAD (.step, .iges, .dxf), maps and GPS tracks, .zip and .tar (.gz, .bz2, .xz), comics, fonts; data: Parquet, Arrow, Avro, .jsonl, NumPy, Stata, SPSS, SAS, R, MATLAB, HDF5 |
| commonDesign | .svg, .png, PDF |
| commonSolids | .step in and out; .3mf, .stl, .obj out; drawings as PDF, .svg and .dxf |
| commonMaps | .gpx, .tcx, .fit, .kml, .kmz, .geojson, .topojson in; .gpx, .kml, .geojson, .png out; GeoJSON on disk |
| commonMail | .eml, .emlx, .mbox and Outlook .msg, .pst and .ost read |

There's no single standard for wikis. A folder of Markdown files with
`[[wikilinks]]` is the closest: Obsidian, Foam, Logseq and others read it.
For diagrams, draw.io's `.drawio` (an XML format with a published schema)
is the one most tools open; Visio's `.vsdx` could come in later.
