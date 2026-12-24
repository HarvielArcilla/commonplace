# Debt

What's known to be messier than it should be, and what was cleaned up.
Each change should leave this list shorter or say why it grew.

## Open

| What | Why it's debt | Plan |
| --- | --- | --- |
| Files stay announced under all their old keys, the first one included | Someone removed can still look up who's online with the file, and their addresses (not its contents). | Invites that carry the current key's topic, and a sealed note of the new topic for members who were away; then leave the old ones. |
| Team drives: `drive/src/team-drives.js`, `drive/src/parts/drives.js`, the server document's `requests`, `renderer/teams-view.js` | Superseded by rosters and drives ([MODEL.md](MODEL.md)); never released. | Remove when drives work. |
| A file shared on its own gets a small space of its own, every time | "One space per audience" would reuse one when the people match. | Reuse when sharing with exactly the people of an existing small space. |
| Sharing a file on its own moves it to new keys, so a relay re-uploads it | One more round of uploads per first share. | Fine at document sizes; revisit for large uploads. |
| Server requests are trusted because they're in the server's document, not because an admin signed them | Any member of that document could write one as someone else. | Rosters: admins sign what they ask. |
| Relays are listed per file, with a box for each | A folder's relays carry what's in it, but a big folder means as many boxes, and an organization's relays are set folder by folder. | Relays per organization. |
| Every file is described again when any changes | About 0.1 s in the background at 5,000 files. | Describe only what changed, if drives get much bigger. |
| `drive/src/index.js` is still about 850 lines | Creating, joining, listing and describing files live together. | Split listing and describing into a part when drives land. |

## Done

| When | What |
| --- | --- |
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
