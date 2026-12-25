# Debt

What's known to be messier than it should be, and what was cleaned up.
Each change should leave this list shorter or say why it grew.

## Open

| What | Why it's debt | Plan |
| --- | --- | --- |
| Files stay announced under all their old keys, the first one included | Someone removed can still look up who's online with the file, and their addresses (not its contents). | Invites that carry the current key's topic, and a sealed note of the new topic for members who were away; then leave the old ones. |
| A file shared on its own gets a small space of its own, every time | "One space per audience" would reuse one when the people match. | Reuse when sharing with exactly the people of an existing small space. |
| Sharing a file on its own moves it to new keys, so a relay re-uploads it | One more round of uploads per first share. | Fine at document sizes; revisit for large uploads. |
| A relay has a box for each file | A big folder means as many boxes, each caught up on its own. | One box per space, once it's worth it. |
| Anyone who is, or was, in a file a relay keeps can add to its box | They could fill the relay up to its limit (512 MB of the disk always stays free). | A share of the space for each person. |
| Every file is described again when any changes | About 0.1 s in the background at 5,000 files. | Describe only what changed, if drives get much bigger. |
| Markdown is read by a library that takes far too long for a few odd patterns | A file made for it holds the app up for some seconds ([SECURITY.md](SECURITY.md)). | Read it in the thread other files are read in, with its time limit; or our own reader. |
| Words in videos and paintings are in a few faces of their own, not the 31 that designs and books have | Two lists of typefaces, and a title can look different on another computer. | The same `packages/type` in both. |
| A page of a story laid over a video begins the story again | Its words are kept whole, not from where that page begins. | Keep only what that page shows. Rare, so later. |
| `drive/src/index.js` is still about 1,150 lines | Creating, joining, listing and describing files live together. | Split listing and describing into a part when drives land. |

## Done

| When | What |
| --- | --- |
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
