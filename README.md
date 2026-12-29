<img src="apps/desktop/build/icon.png" width="88" alt="">

# commonplace

**A free, open-source office suite with no accounts and no central servers.** Documents, spreadsheets, presentations, projects, photos, video, code and almost any other file, in one shared drive that syncs directly between the people who use it.

### [harvielarcilla.github.io/commonplace](https://harvielarcilla.github.io/commonplace/)

[Download](#install) · [Guides](https://harvielarcilla.github.io/commonplace/guide/index.html) · [Apps](https://harvielarcilla.github.io/commonplace/apps/index.html) · [Reference](https://harvielarcilla.github.io/commonplace/reference/index.html) · [Developers](https://harvielarcilla.github.io/commonplace/developers/index.html)

![Two people editing a Word document in commonDocs, with a live cursor and a comment thread](docs/images/doc.webp)

- **Real-time collaboration.** Live cursors, comments, suggested edits, calls with screen sharing, and full version history.
- **Private by design.** Files are stored on your computers and those of the people you share them with, and are encrypted in transit. There is no sign-up, no subscription and no advertising.
- **Works offline.** Edits are saved locally first and merge automatically when you reconnect.
- **Standard file formats.** Word, Excel, PowerPoint and OpenDocument files are edited in place. Content that commonplace doesn’t support is preserved.
- **Four languages.** English, Spanish, French and German. [Translations are welcome](docs/TRANSLATING.md).

## Apps

| | |
|---|---|
| **commonDrive** | Files, folders, projects, tags, links and search, with each file in its own tab |
| **commonDocs** | Paged and Markdown documents with comments, suggestions, math and mail merge, and a wiki and home page for any folder |
| **commonSheets** | Formulas, charts, pivot tables, conditional formatting, goal seek and dashboards |
| **commonTables** | Linked records with typed columns, shown as a grid, board, calendar, gallery or map, with printable invoices, letters and labels |
| **commonSlides** | Presentations with charts, tables, animations and a presenter view |
| **commonProjects** | Boards, sprints, epics, timelines, dependencies and requests from other teams |
| **commonCalendar** | Shared calendars that include project dates, find a time that suits everyone, and sync with online calendars |
| **commonMail** and **commonContacts** | Your existing email account as a shared inbox, with invitations, and shared address books |
| **commonMessages** | Direct messages, group conversations and folder chats, encrypted end to end |
| **commonBoard** | Whiteboards, flowcharts and diagrams |
| **commonDesign** | Vector graphics, components, automatic layout, publications for print, prototypes and motion |
| **commonSolids** | Parametric 3D modeling, with technical drawings and export for 3D printing and manufacturing |
| **commonMaps** | Places, routes and areas on a globe or street map, with layers and notes |
| **commonPaint** | Textured brushes with pressure and tilt, layers, masks, retouching and simple animation |
| **commonPhotos** and **commonVideo** | RAW developing, color grading, layers, masks and scopes; a multitrack timeline with keyframes, chroma key, titles and captions |
| **commonMusic** | Instruments, drums, recording, a mixer and effects |
| **commonNotebook** | Jupyter, R Markdown and Quarto notebooks, run with your own Python, R or Octave |
| **commonCode** | More than one hundred languages, live previews, Git and LaTeX |
| **commonForms** | Forms whose responses only editors can read |
| **commonBooks** and PDFs | Customizable reading, shared highlights, PDF forms, signatures and redaction |

The [website](https://harvielarcilla.github.io/commonplace/) documents every app in detail: its tools, shortcuts, file formats, limits, and what happens when several people edit at once. The same pages are in [docs](docs/README.md).

![A shared folder in commonDrive, shown as tiles with previews](docs/images/drive.webp)

## Getting started

A short introduction appears the first time you open commonplace, and each app offers a brief tour. Both can be skipped, and opened again at any time from **Settings → Introduction** or a file’s **•••** menu.

To bring in existing work, choose **New → Import from another app** for a Notion export, an Obsidian vault or a Google Takeout archive. Links, images, databases and canvases are preserved, and the import report lists anything that couldn’t be converted.

## Search and links

**Go to…** (Ctrl+K or ⌘K) searches file names and content, including documents, spreadsheets, PDFs, books, web pages, and text in photos and scans.

![Search results for "rope" across a document, notes, a calendar, a PDF, a web page and a book](docs/images/search.webp)

Type `@` in a document, comment or task to link to a file. Each file lists its backlinks. When you return to a file that others have edited, commonplace highlights what changed. Tabs can be saved as sets and shown side by side.

![A budget and a project in split view](docs/images/beside.webp)

## Projects

A project is a folder with a goal and tasks. Add tasks individually, paste a complete plan, or import from Jira or Trello, and view the work as a board, checklist, table, timeline or dependency tree.

![A project board in commonProjects](docs/images/project.webp)

Each task has its own page with a shared description, status updates, comments and a complete activity history.

![A task page with an update marked At risk](docs/images/task.webp)

## Tables

commonTables stores structured records such as customers, inventory or content plans. Columns are typed, records link across tables and files, and each view has its own filters, sorting and grouping. Place names are looked up on your computer, and records can be shown on a map with streets. Form responses can be added as records automatically.

![Deals grouped by stage in commonTables](docs/images/tables.webp)

## Team pages and approvals

Any folder can have a home page with automatically updated lists of recent updates and decisions. **Request approval or confirmation** asks people to approve a file or confirm that they have read it. Responses are signed, and commonplace indicates when the file has changed since a response was given.

![An approval request](docs/images/approve.webp)

## Sheets, slides, notebooks and diagrams

| | |
|---|---|
| ![A budget with a chart in commonSheets](docs/images/sheet.webp) | ![A presentation with photos and a chart in commonSlides](docs/images/slides.webp) |
| ![Python code and a plot in commonNotebook](docs/images/notebook.webp) | ![A flowchart in commonBoard](docs/images/board.webp) |

Charts, tables, slides and drawings can be embedded in other files, and show when a newer version is available.

## Code

Folders tracked with Git show changes, branches and history alongside their files. Review, commit, pull and push with your existing Git installation.

![Changes in a Git folder, ready to commit](docs/images/git.webp)

## Photos and video

| | |
|---|---|
| ![A mountain photo in commonPhotos with its light and color adjustments](docs/images/photo.webp) | ![Several clips with titles, an overlay and sound in commonVideo](docs/images/video.webp) |

Editing is non-destructive: originals are preserved, and several people can edit at the same time.

## Design and maps

| | |
|---|---|
| ![A poster, a square post and a ticket in commonDesign](docs/images/design.webp) | ![A walk in commonMaps with its distance and elevation](docs/images/map.webp) |

## Music

Play parts from a keyboard or MIDI controller, edit notes in a piano roll, program drums or record audio. commonplace shares the notes and settings rather than rendered audio, so edits are heard immediately by everyone.

![A song in commonMusic with tracks, a piano roll and level meters](docs/images/music.webp)

## 3D modeling

Sketch a shape, extrude it, add holes for standard fasteners and round its edges. Any dimension can be changed later. Models export as technical drawings, STEP files or 3D-printing formats.

![A flange with a ring of bolt holes in commonSolids](docs/images/solids.webp)

## Calls and transcription

Any file or folder can host a call with screen sharing, connected directly between computers. **Transcribe** creates a page with who said what. Recordings and videos can also be transcribed and captioned. Speech recognition runs entirely on your computer.

## Other files

commonplace also opens Photoshop files, 3D and CAD models, maps, databases, scientific data, saved mail, fonts and archives. See the [complete list](docs/FILES.md).

Files from other people can’t fill your disk. Large files, and file types that can run code, require your approval, and downloads have daily limits. You can adjust every limit in Settings.

A shared folder can also be stored as ordinary files on your computer (Markdown, CSV, code) and edited with any program. Changes are merged with everyone else’s.

## AI tools

**Settings → AI tools** connects Claude, Cursor or any other tool that supports MCP. A tool has no access until you grant it. You choose the files and folders, and whether the tool can read, suggest or edit. It can work on documents, code, spreadsheets, tables, projects, presentations, whiteboards, designs and maps. Its activity is listed, its edits can be undone, and it can’t share files, delete them or approve anything. The [MCP reference](https://harvielarcilla.github.io/commonplace/developers/mcp.html) describes every tool.

## Automations

Create a task when a deal is won, prepare a team update every Monday, or post in a folder’s chat when a file is approved. Automations are built as a sentence and show a preview before you turn them on. They run on your computer while commonplace is open, and catch up on anything missed.

![An automation that adds a task when a deal is won](docs/images/automate.webp)

## Sharing

![The Share dialog](docs/images/share.webp)

Share a file or folder with a link. Recipients can edit, comment, view or respond to a form. Links can expire, require a password or your approval, or work only once. You can revoke access, transfer ownership, add a co-owner and review a signed access history. People without commonplace can receive a file as a web page, optionally protected with a password.

**Organizations** group people and give each group its folders, for a company, class or club, without a central server.

## Privacy and security

- Each file has its own encryption key. All traffic is encrypted, and every change is signed by its author.
- Your identity is a key created on your computer. A backup and its recovery key restore it if the computer is lost.
- A passphrase can protect everything commonplace stores on a computer.
- commonplace is tested against attacks, and the findings are published in [SECURITY.md](docs/SECURITY.md).
- **IP addresses:** computers that share a file connect directly, so people with access to a file can see each other’s IP address. To hide yours, use **Settings → Network → IP address privacy**, which connects only through always-on computers.

[PRIVACY.md](docs/PRIVACY.md) explains in full who can see what.

## How it works

Every file is a CRDT ([Yjs](https://yjs.dev)): copies that have received the same edits are identical, regardless of the order in which they arrived. Computers find each other on a peer-to-peer network ([Hyperswarm](https://github.com/holepunchto/hyperswarm)), or on a local network without internet access, and exchange only what is missing.

This design has one tradeoff: changes are delivered only while someone else who has the file is online. An [always-on computer](#always-on-computers) removes that wait.

The merge rules for each type of data are [documented](docs/CRDTS.md), and the main ones are [formally proved](proofs/) in Lean. See also [ARCHITECTURE.md](docs/ARCHITECTURE.md), [MODEL.md](docs/MODEL.md), [PERFORMANCE.md](docs/PERFORMANCE.md), [ROADMAP.md](docs/ROADMAP.md) and [DEBT.md](docs/DEBT.md).

## Install

Download the app for your system:

| | |
|---|---|
| macOS, Apple Silicon (M1 and later) | [commonplace-mac-arm64.dmg](https://github.com/HarvielArcilla/commonplace/releases/latest/download/commonplace-mac-arm64.dmg) |
| macOS, Intel | [commonplace-mac-x64.dmg](https://github.com/HarvielArcilla/commonplace/releases/latest/download/commonplace-mac-x64.dmg) |
| Windows 10 and 11 (x64 and ARM) | [commonplace-windows-setup.exe](https://github.com/HarvielArcilla/commonplace/releases/latest/download/commonplace-windows-setup.exe) |
| Linux | [commonplace-linux-x86_64.AppImage](https://github.com/HarvielArcilla/commonplace/releases/latest/download/commonplace-linux-x86_64.AppImage) |

All versions are on the [releases page](https://github.com/HarvielArcilla/commonplace/releases). The builds aren't signed with a paid developer certificate, so your system asks for confirmation the first time:

- **macOS:** open the `.dmg` and drag commonplace to Applications. Open it; when macOS says it can't check the developer, open **System Settings → Privacy & Security** and choose **Open Anyway**.
- **Windows:** run the installer; if SmartScreen appears, choose **More info**, then **Run anyway**.
- **Linux:** make the AppImage executable (`chmod +x`) and run it.

If your system asks whether commonplace may use the network, allow it, including on private networks. Otherwise other computers can’t reach yours.

See [the install guide](docs/guide/install.md) for updates and for installing from source.

### Manual setup

Requires Git and Node 20+.

```sh
git clone https://github.com/HarvielArcilla/commonplace.git
cd commonplace
npm install
npm start            # builds the window UI and starts the app
npm test             # end-to-end tests on a private local DHT
```

On Windows, if PowerShell says running scripts is disabled, use `npm.cmd install` and `npm.cmd start`.

To test collaboration on one computer, start a second instance with its own identity and files:

```sh
COMMONPLACE_PROFILE=bob npm start                 # macOS / Linux
$env:COMMONPLACE_PROFILE="bob"; npm.cmd start     # Windows PowerShell
```

Create a document in one window, open **Share**, copy an invite link, and paste it into **Join with an invite** in the other.

To run on a private network instead of the public DHT, set `COMMONPLACE_BOOTSTRAP=host:port` (and optionally `COMMONPLACE_DHT_HOST`).

## People without commonplace

A [browser link](docs/guide/browser-links.md) opens a file in any browser, on a computer or phone. People can view it, answer a form, play a video, or comment once you approve them. The page comes from your computer, or from an always-on computer that can’t read it.

## Home server

By default, a change waits until two people who have the file are online together. If you leave one of your own computers on, make it your [home server](docs/guide/home-server.md): it keeps all of your files, passes changes on while you’re away, and lets your laptop keep only what you use. On a rented or shared computer, a [relay](docs/guide/always-on.md) passes on sealed copies that it can’t read. Both are optional, and the project operates no servers.

## Signed releases

Releases are signed, and the app installs one only if its signature checks out against the release key built into it (`apps/desktop/src/release-key.js`). Each release has `release.json`, listing the SHA-256 of every installer and the commit it was built from, and `release.json.sig`, an Ed25519 signature over it. The app checks the signature, then checks the installer it downloads byte for byte; copies installed from source move to exactly the signed commit. An attacker who gained control of the GitHub account couldn’t distribute an update without the release key.

To verify a release yourself: download its files into a folder and run `node scripts/release-key.mjs verify <folder>`.

For the maintainer, once: run `node scripts/release-key.mjs setup` on your own computer, with the GitHub CLI signed in. It makes the key, puts the public key in `apps/desktop/src/release-key.js` (commit that), stores the private key as the repository’s Actions secret `RELEASE_SIGNING_KEY`, and prints it once for you to keep somewhere safe offline. CI signs every release from then on. Until a key is listed, the app announces new versions but marks them as unverified and doesn’t install them automatically.

## Build installers

```sh
npm run dist:mac -w @commonplace/desktop     # .dmg and .zip, Apple Silicon and Intel (run on a Mac)
npm run dist:win -w @commonplace/desktop     # one .exe installer for x64 and ARM64 (run on Windows)
npm run dist:linux -w @commonplace/desktop   # .AppImage
```

GitHub Actions (`.github/workflows/build.yml`) runs the tests and builds all three on every push to `main`. A new version number in `apps/desktop/package.json` (or a pushed `v…` tag) also publishes them as a GitHub release, which is where the Download links and the installed app’s update check look.

Builds aren't signed with paid certificates. The macOS app is signed ad hoc (Apple Silicon won't run an app with no signature at all), so macOS asks you to approve it once rather than calling it damaged.

## Layout

```
# Foundation
packages/core         identity, encryption, storage, sync and connections
packages/drive        commonDrive: files, folders, search, sharing and history
packages/weblink      browser links: the link, the handshake and the page
packages/server       always-on computers, as relays and servers
packages/formats      file formats that several apps share
packages/words        messages and their translations
packages/type         the typefaces that come with the app

# Office
packages/docs         commonDocs: documents, suggestions, Word and OpenDocument
packages/sheets       commonSheets: workbooks, formulas, charts, Excel and CSV
packages/dashboard    dashboards: tiles, queries and filters
packages/slides       commonSlides: presentations, PowerPoint and OpenDocument
packages/tables       commonTables: typed columns, links, views and pages
packages/forms        commonForms: questions and sealed responses

# Teamwork
packages/projects     commonProjects: goals, sections and links
packages/tasks        tasks, sprints, views and dependencies
packages/requests     requests to a group
packages/calendar     commonCalendar: events, repetition and .ics
packages/mail         commonMail: IMAP, sending and saved mail
packages/contacts     commonContacts: address books and .vcf
packages/whiteboard   commonBoard: shapes, connectors and diagrams

# Studio
packages/design       commonDesign: frames, components, publications and motion
packages/photos       commonPhotos: adjustments, layers and masks
packages/paint        commonPaint: strokes, layers and healing
packages/video        commonVideo: the timeline, tracking and sound
packages/music        commonMusic: notes, sounds, effects and mixing
packages/solids       commonSolids: sketches, steps, drawings and STEP

# Technical
packages/code         commonCode: the code and text editor
packages/notebook     commonNotebook: cells, .ipynb, .Rmd and .qmd
packages/maps         commonMaps: places, routes and areas

# App and tools
apps/desktop          the Electron app: background process and interface
docs                  the documentation
site                  builds the website from docs
proofs                the merge rules, proved in Lean
test                  tests of sync, access, recovery, formats and every app
bench                 measurements of speed and memory
scripts               installers, releases, translations and generated docs
```

## License

MIT. See [LICENSE](LICENSE). Photos in the documentation: [credits](docs/images/CREDITS.md). Subjects in photos are found by [U²-Net](https://github.com/xuebinqin/U-2-Net) (Apache 2.0). Map locations are from [GeoNames](https://www.geonames.org) (CC BY 4.0). Streets on maps are © [OpenMapTiles](https://www.openmaptiles.org/) and © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, served by [OpenFreeMap](https://openfreemap.org) and drawn with [MapLibre](https://maplibre.org) (BSD). The app includes the following open-source components under their own licenses: [LibRaw](https://www.libraw.org) for camera RAW files (LGPL 2.1), [OpenCascade](https://dev.opencascade.org) for solids (LGPL 2.1), [Tesseract](https://github.com/tesseract-ocr/tesseract) for text recognition and [PDF.js](https://mozilla.github.io/pdf.js/) (Apache 2.0), and [whisper.cpp](https://github.com/ggml-org/whisper.cpp) with OpenAI’s Whisper for speech recognition (MIT).
