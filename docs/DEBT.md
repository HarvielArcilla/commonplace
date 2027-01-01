# Debt

What's known to be messier than it should be, and what was cleaned up.
Each change should leave this list shorter or say why it grew.

## Open

| What | Why it's debt | Plan |
| --- | --- | --- |
| A file shared on its own gets a small space of its own, every time | "One space per audience" would reuse one when the people match. | Reuse when sharing with exactly the people of an existing small space. |
| Sharing a file on its own moves it to new keys, so a relay re-uploads it | One more round of uploads per first share. | Fine at document sizes; revisit for large uploads. |
| A relay has a box for each file | A big folder means as many boxes, each caught up on its own. | One box per space, once it's worth it. |
| Anyone who is, or was, in a file a relay keeps can add to its box | They could fill the relay up to its limit (512 MB of the disk always stays free). | A share of the space for each person. |
| Some selectors in the stylesheet still have two rules, an earlier and a later one | Changing one can mean finding both. What an earlier rule said that a later one undid is gone. | Fold each into one as its part of the app is next worked on. |
| Motion is drawn twice: as SVG on the canvas, as pictures for a video | A new effect has to be made in both. What moves, and how, is worked out once (`movingAt`). | One of them could go if the canvas drew pictures too; that's a different canvas, for boards as well. |
| Class names in the stylesheet are shared by everything | A plain `.here` for one page moved the keyframe buttons of two apps. A test finds two parts laying out the same bare class, not one that reaches into another. | Each app's styles under its own name, done together with folding the two looks into one. |
| A panel is made again whole for every change | Quick enough for one shape, but it loses the place in a list that's open, and every app has its own rule for when not to. | One way of keeping a panel up to date, for the design, photo and video panels alike. |
| Syncing is done in the program's main thread | A very large folder arriving can hold up its windows. | A process of its own. It's the largest change here, and only worth it with numbers from two real computers. |
| What a photo is healed with is worked out in the window, eight bits a color | The rest of a photo's edits are done on the graphics card, sixteen bits deep. | On the card too, before photos are opened from raw files. |
| Locks on cells, and an organization's records, are held to by the app | Someone with a changed app isn't stopped. | They're meant against mistakes, and said to be. Who can edit at all is signed and checked by everyone. |
| Each admin's computer has its own record of opened files | Two admins can see different ones, by when they were online. | One sealed to the admins, kept short, once its size is known. |
| A master made in an .odp presentation is put on the slides when exporting | It's no longer a master in that file. | Write master pages, as layouts are for .pptx. |
| With nobody signed in, a home server doesn't do mail, calendars, automations or small pictures of new photos | They wait until someone opens the app there. | Those that need no window could run in it too. They keep passwords in the keychain, which is closed until someone signs in. |
| On Windows drives that aren't NTFS, and on ext4 in folders of the person's own, an uploaded file is still on the disk twice | Sharing its space needs a second name for the same file, and a change made in place would change both. | Read its pieces from the file itself while it's unchanged, and seal them again just before a change. Nothing says when that is, so perhaps never. |
| A page of a story laid over a video begins the story again | Its words are kept whole, not from where that page begins. | Keep only what that page shows. Rare, so later. |

## Done

| When | What |
| --- | --- |
| Jan 2027 | How each kind of file is shown is said in one place (`desktop/src/viewable.js`), which needs no window; it was in three, one of which did. Files on this disk, uploads and files on the home server are sent to a viewer by the same code (`file-stream.js`, `send`). A file too big to be a document is no longer read into memory whole to see whether it changed. |
| Dec 2026 | Whether another computer has a file is asked in one place (`drive/parts/whether.js`) for the home server and servers alike, and answered after reading it, by relays too; the answer used to come from a list. What keeps commonplace running without a window is one thing (`desktop/stays-on.js`), whoever counts on it. Folders kept as files wrote every document out again every two seconds to see if it had changed; now only those that did. |
| Dec 2026 | A pencil, a marker and an airbrush are brushes of commonPaint's one brush engine (`paint/src/ink.js`), not tools with code of their own. A folder's chat and a conversation read their messages the same way (`talk`, `message-list.js`). A form is filled in by one part of the program, in the app and in a browser (`forms/src/fill.js`). |
| Dec 2026 | Interface text is one sans-serif, with the serif for headings and what people write: 226 rules had said so one by one, with italics for anything secondary. 161 declarations that a later rule undid are gone from the stylesheet. |
| Dec 2026 | Every label in the design, photo, video, music, painting, 3D, table and dashboard panels read beside what it does. A dozen were wrong or unclear ("Coincident" over the interference check, "Relation" for a sketch's text, "To" for a second color). |
| Dec 2026 | What a file looks like outside commonplace is drawn one way (`reading-view.js`), whether or not it's open, for exported web pages and browser links. Documents used to be made into pictures of pages, or not, by whichever editor had them. |
| Dec 2026 | One set of matrix sums (`core/matrix.js`) for designs and videos, and one place that says where a clip's picture goes (`video/place.js`): drawing it, the marks over it and what follows it had each worked it out. A shape's line as points is found one way (`design/lines.js`). |
| Dec 2026 | What a thing in a design is called has one answer (`design-names.js`); the layers, comments, panel and timeline each had their own. Whether a frame moves is asked in one place (`movesOn`), where four looked for keyframes and missed what moves by itself. |
| Dec 2026 | One way to ask an always-on computer whether it has a file, for relays and servers, mine and an organization's; there were two, and what a server had wasn't known when choosing files to remove. One answer to what's in a folder or an organization (`_inside`), which the program and the Drive each worked out. One list of who keeps something, in Share and for an organization. Someone who didn't have a piece of a file is asked again later: a file being passed on by two computers at once could stay unfinished until they reconnected. |
| Dec 2026 | Every page, setting and kind of file measured at five window sizes, in English and German: nothing off the side, cut or on top of something else. Two parts of the stylesheet can't lay out the same bare class (`test/styles.test.js`): the Summary's `.week` had flattened the calendar's. |
| Dec 2026 | What the window is told of a file (`drive/parts/describing.js`) and being on the network (`parts/meeting.js`) are parts of their own; `drive/src/index.js` has under 900 lines, from 1,220. |
| Dec 2026 | Moving, renaming, tagging and the trash are one set of actions for one file or many (`drive-actions.js`); a file and a selection had different code to come. Formats other apps read are made in one place (`desktop/src/file-forms.js`), for an export and for a .zip. An archive is opened by one function instead of twice over. |
| Dec 2026 | Everything people read goes through `@commonplace/words`, checked by a test: no text in the code that can't be translated. |
| Dec 2026 | One list of typefaces everywhere: video titles, words on photos and paintings had a few of their own. |
| Dec 2026 | Only files that may differ are described again when the Drive changes. Who has what is written down once, not at every answer. Which pieces of an upload are here is known, not asked of the disk each time. |
| Dec 2026 | What's read for the window in a thread with a limit has one maker (`desktop/src/asking.js`), used for words, scans and speech. |
| Dec 2026 | Files are announced only under their current key. They stayed under all the old ones, so someone taken out could still look up who was online with a file, and their addresses. |
| Dec 2026 | One set of typefaces for designs, books and pages (`packages/type`), in place of lists of whatever each computer had. One way of keeping values that change over time (`core/moments.js`), for videos and designs. One way to tie a text box to shared words (`bind-text.js`), one set of parts for the panels beside a design (`insp-parts.js`), and one place that works out something once for a whole change (`core/once.js`), found by looking for what was done again for each of many things. A design put in another file is drawn as it is, its own colors included: both places that did that skipped them. |
| Dec 2026 | One way of putting messages back together from a stream (`core/pieces.js`) instead of two, one of them slow. What anybody else wrote in a file is read through `core/maps.js`, in 14 models that each trusted it in its own way. |
| Dec 2026 | One maker of ids for what's inside files (core `ids.js`) instead of 21 copies, some with too few letters for a big file. |
| Dec 2026 | One way to keep things in order by a list of ids (core `order.js`) instead of four that each got a move made twice wrong. |
| Dec 2026 | Files are written whole or not at all, by one helper (`core/whole.js`). A power cut could leave a document that wouldn't open, reset settings to nothing, or make a relay forget who it was. |
| Dec 2026 | What the window can ask is in `desktop/src/ipc/`, by subject; `main.js` had it all in one function of 1,150 lines. Exports, styles and icons nothing used are gone. CI starts the packaged app on each system and opens files in it (`scripts/try-packaged.mjs`): v0.5.0 went out without the page files open in. |
| Dec 2026 | Always-on computers replace two programs and an unreleased feature: the relay and server packages are one, team drives and the server's own document are gone, relay addresses gave way to codes, and linking a computer uses the same handshake. The relay counts what it holds instead of adding it up at every write, and the client keeps track of who uses which relay instead of going through every file. |
| Dec 2026 | Large folders: one network topic per space, whole folders compared by hash, contents in memory only while they're used, and nothing measured or written once per file. The window is told only what changed and draws a long list as it's scrolled. Two computers on one machine: 10,000 files arrive in about a minute. hyperdht 6.37 fixes lines between computers on the same network that opened and stayed silent. |
| Dec 2026 | No support for anything before v5: gone are relays' old name (`helpers`, `cph1.` addresses, `~/.commonplace-helper`), `cp1.` links, the pre-sync Drive index, starting a log with the people already in a file, and `guardBytes`. The compat check skips releases older than the minimum protocol instead of testing that they're refused. |
| Dec 2026 | Every new file is in a space: My Drive's, a shared folder's, or (shared on its own) a small one of its own. A shared folder can move into another and out again (a `parent` entry, then a new key). |
| Dec 2026 | Protocol v5 refuses apps from before spaces, so the unsigned links from before roles (`legacyLinks`, `retire-legacy`) and giving v0.1 files a log are gone. |
| Dec 2026 | A manager's removal no longer comes undone when the owner, offline meanwhile, had let the same person in again with a link (the "managers" test that failed now and then). |
| Dec 2026 | Shared folders are spaces: files in them have no log of their own and take their keys from the folder, so nobody adds people file by file. Gone with it: `add.folder`, `handover`, a team drive's server managing each file, `meta.drive` on files. |
| Nov 2026 | The envelope (`meta`, `people`, `authors`, `conflicts`) is named once, in core `container.js`, which also owns the title and conflicts over it. Seven apps had the same title code. |
| Nov 2026 | `isHex64` and `isDocId` (core `ids.js`) replace the same regular expressions in sixteen files. |
| Nov 2026 | Signed logs share one chain (core `chain.js`); membership is one kind of it. |
| Dec 2026 | The unused roster and group entries are gone: organizations are documents, and folders' own logs decide. |
| Nov 2026 | The sync engine is split into parts (`core/src/engine/`): membership, computers, outbox. Drive and engine share `mixParts`. |
| Oct 2026 | The Drive split into parts (`drive/src/parts/`). |
