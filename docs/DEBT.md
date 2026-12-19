# Debt

What's known to be messier than it should be, and what was cleaned up.
Each change should leave this list shorter or say why it grew.

## Open

| What | Why it's debt | Plan |
| --- | --- | --- |
| Team drives: `drive/src/team-drives.js`, `drive/src/parts/drives.js`, the server document's `requests`, `renderer/teams-view.js` | Superseded by rosters and drives ([MODEL.md](MODEL.md)); never released. | Remove when drives work. |
| A standalone file still has a log of its own (a space of one) | Two shapes of "who has this": a file's log, or its space's. | Sharing a file makes a small space around it; then every file is in a space. |
| A file in My Drive (one taken out of a shared folder) can't be shared on its own | Follows from the line above. | Same. |
| A shared folder can't move into another one | A space's parent is set when it's made. | A `parent` entry, signed by managers of both. |
| Server requests are trusted because they're in the server's document, not because an admin signed them | Any member of that document could write one as someone else. | Rosters: admins sign what they ask. |
| Relays are listed per file, in a map named `helpers` (an older name) | The name no longer says what it is, and a group's relays are set file by file. | Relays per roster; the map's name stays for compatibility. |
| One network topic per file | Load on the network grows with the number of files. | One per drive (phase 4). |
| `drive/src/index.js` is still about 850 lines | Creating, joining, listing and describing files live together. | Split listing and describing into a part when drives land. |
| `describe()` and `listFolders()` recompute per file | Fine at hundreds of files, slow at many thousands. | Cache per change once drives raise the item limit. |

## Done

| When | What |
| --- | --- |
| Dec 2026 | Protocol v5 refuses apps from before spaces, so the unsigned links from before roles (`legacyLinks`, `retire-legacy`) and giving v0.1 files a log are gone. |
| Dec 2026 | A manager's removal no longer comes undone when the owner, offline meanwhile, had let the same person in again with a link (the "managers" test that failed now and then). |
| Dec 2026 | Shared folders are spaces: files in them have no log of their own and take their keys from the folder, so nobody adds people file by file. Gone with it: `add.folder`, `handover`, a team drive's server managing each file, `meta.drive` on files. |
| Nov 2026 | The envelope (`meta`, `people`, `authors`, `conflicts`) is named once, in core `container.js`, which also owns the title and conflicts over it. Seven apps had the same title code. |
| Nov 2026 | `isHex64` and `isDocId` (core `ids.js`) replace the same regular expressions in sixteen files. |
| Nov 2026 | Signed logs share one chain (core `chain.js`); membership and the roster are two kinds of it. |
| Nov 2026 | The sync engine is split into parts (`core/src/engine/`): membership, computers, outbox. Drive and engine share `mixParts`. |
| Oct 2026 | The Drive split into parts (`drive/src/parts/`). |
