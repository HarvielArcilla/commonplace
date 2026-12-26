# The model

How commonplace decides who can read and change what, where files are
kept, and how computers take part. It replaces the per-file model of
v0.3.0.

Status: **design, being built.** Each section says what exists; the
order things come in is in [ROADMAP.md](ROADMAP.md). This is
not compatible with v0.3.0 or earlier: a newer app refuses older peers
with a message to update.

## Names

Names in the code say what a structure is. Names in the app say what it
does for someone. They can differ, and the app's can change freely.

| In the code | In the app | What it is |
| --- | --- | --- |
| `node` | computer | One running copy of commonplace: a key, storage, a network connection. |
| `identity` | you, Ana | Whoever people share with: a key, and the signed list of its computers. |
| `org` | an organization | A document listing people, groups and the folders that are theirs. |
| `space` | My Drive, a shared drive, a shared folder, "shared with Ana" | A signed membership log and a key. Every file is in exactly one. |
| `file` | a file | Content: a document, sheet, deck, text or code file, upload… It has no log of its own. |

## Layers

| Layer | What it is | Used for |
| --- | --- | --- |
| **Node** | A computer | How data moves and where it's kept |
| **Identity** | A signed list of nodes (a person's computers) | Who you share with |
| **Space** | A membership log whose members are identities and computers | Who may do what |

People share with identities, never with computers: share with Ana, and
every computer of Ana's has it, including next year's. A node on its own is
an identity of one.

## Spaces

**Everything lives in a space. Spaces have logs; files never do.**

- A **space** is a document whose membership log (core/space.js, a chain: core/chain.js) says who's in it and with what role, and whose Yjs content is its catalog: the files and folders in it.
- **Every file belongs to exactly one space.** Its keys come from the space's keys, so a space of 5,000 files has one log, one key change per removal, and one network topic.
- **Spaces nest.** A space may have a parent. Its people are its own members plus its parent's, unless it is **limited** (the app says "limited access"): then only its own.

How what people see maps onto spaces:

| In the app | The space |
| --- | --- |
| My Drive | Your personal space: you and your computers |
| An organization's folder | A space its admins co-own |
| A shared folder | A space nested in someone's My Drive |
| A folder inside a drive | Structure in the drive's catalog, or a nested space if it has its own people |
| Sharing one file with someone | A small space around that file. One space per distinct audience, not per file. |
| A file in a drive shared with an outsider | A small nested space: the drive's people, plus the outsider |

**Files belong to their space.** A file someone added to a shared folder or
drive stays when they leave; they show as "Added by". While they're a
member they can move what they added out.

**Moving a file between spaces** re-keys it: the file keeps its ID, its
full state goes out once under the new space's key, and the old space's
catalog drops it.

### Roles

Viewer · Commenter · Respondent (forms) · Editor · Manager · Co-owner ·
Owner, checked by every computer on every change (core/gate.js). A co-owner
may sign everything the owner may, taking over as owner included.

- **A person's role in a space is the highest along its path**: their own, or their parent's (unless the space is limited).
- **Removing someone from a nested space while the parent still includes them** changes nothing, and the app says so ("Ana still has access through Acme design").
- **Removing someone from a parent** removes what they had through it everywhere below; spaces where they were added directly keep them.
- **Managers of a parent manage its children**, except limited ones, and its owners co-own them.
- Nesting is capped at 8 levels.

### Rules by path

A space can narrow what roles allow for some paths, like GitHub's
CODEOWNERS. Rules never give more than a role does: an editor may edit
everything unless a rule says otherwise, a viewer never edits.

| Path | Edit | Comment |
| --- | --- | --- |
| `src/**` | at least manager | (anyone who may comment) |
| `.github/**` | at least manager | — |
| `*.lock`, `dist/**` | nobody | — |

The most specific (longest) matching pattern applies; a pattern without
`/` matches a file's name anywhere. Managers pass every rule but
"nobody". Rules apply within the space that sets them.

- Rules are entries in the space's log, never a file in the space, so nobody can edit their own permissions.
- **Edit and comment rules are enforced** by every computer: the gate checks a change against the file's path as well as the sender's role. Moving a file is a change to both its old and new path.
- **Read rules can't be per path** inside one space, since the space has one key. "Only some can see `secrets/`" is a limited nested space; the rules editor makes one.

### Keys

- A space has epochs, like a file's log today. Its epoch secrets are sealed to each member's encryption key and, unless it's limited, under its parent's current epoch key, so the parent's people can open it.
- A file's key for epoch `e` of its space is derived:

  ```
  fileSecret(e) = HKDF-SHA256(spaceSecret(e), salt = fileId, info = "commonplace/v2/file")
  ```

  and its topic and encryption key come from `fileSecret(e)` as every document's do from its secret.
- Removing someone moves the space to a new epoch, and its non-limited children to new epochs too (one entry per child space, not per person or file).

### Log entries

The space log is the file log of v0.3.0 (core/members.js) with these
additions:

| Entry | Fields | Signed by |
| --- | --- | --- |
| `create` | `owner`, `parent?`, `limited?` | the owner |
| `add` / `role` / `remove` | `userId` or a computer, `role`, `org?` (given by being in an organization) | a manager |
| `limit` | `limited: bool` | a manager |
| `parent` | `parent` (a space, or null), then a `rotate` sealed under it | a manager |
| `rule` | `path` (glob), `edit`, `comment` (roles) | a manager |
| `host` | a computer, `keep: 'opened' \| 'all'`, `keys: bool` | a manager, with the computer's own agreement |
| `share` | `open: 'sealed' \| 'allowed'` | a manager |
| `session` | `live: bool`, who may start and join (commonCode) | a manager |

Status: the chain (core/chain.js) and the space log (core/members.js, with core/spaces.js for nesting, rules and
keys) exist. The sync engine opens files in spaces (core/engine/spaces.js).
In the Drive, every new file is in a space: My Drive's, a shared folder's, or, shared on its own, a small space of its own (type
`share`, never shown; its links name the file). Shared folders move into
one another.

## Organizations

An organization (drive/orgs.js) is a document of its own type that syncs
between its people. Its log says who's in it: admins are its owner and
co-owners, everyone else a viewer, so only admins can change what it says.
Its content lists groups, the folders that are the organization's, who gets
each one (everyone, a group, a person), and its rules.

- **Each folder is an ordinary space with its own log.** Admins co-own it, and
  their computers add and remove people there to match what the organization
  says (drive/parts/orgs.js, "tending"). So who may read a folder is still
  answered by the folder's log alone. No computer has to have the
  organization's newest version to check a change, and nobody can get into a
  folder by faking a group.
- **One admin's computer has to be on** for a change to be carried out. The
  first one online does it, the others a few seconds later if it still
  needs doing. A computer left on, signed in as an admin, does it at any hour.
- **Being given a folder brings it.** Its address is put in the organization,
  sealed to each person who has it, so members can't read about folders they
  aren't given.
- **Leaving is one removal.** Someone taken out of the organization is taken
  out of every folder and of folders nested in them. What they owned there
  passes to the admin who carries it out, and each folder gets a new key.
  Their copies go, files kept on their disk too, except ones they've changed.
- **People from outside** are added to a folder like to any other, and stay
  out of the organization's way.
- **Rules.** "Only admins bring in people from outside" is enforced by every
  computer: nobody else is given the role that can sign an invite. Copying and
  keeping as files are entries in each folder's log. How long links work, and
  the passphrase, are kept to by the app.
- **Limits.** An organization can't see or touch anyone's own Drive. Admins
  are trusted with everything: any of them can remove the others.

## Computers

A computer is a member of spaces like a person, with the same roles, plus
two settings:

| Setting | Options | Meaning |
| --- | --- | --- |
| **Keep files** | when opened · always | Download files as they're opened, or keep a full copy of its spaces |
| **Can read** | yes · no (storage only) | Holds the keys, or stores sealed data it can't read |

At setup, a person chooses what the computer is for, and can change it
later:

| Choice | Keep files | Can read |
| --- | --- | --- |
| **I'll use it** | when opened | yes |
| **Relay** | always | no |
| **Server** | always | yes |

An everyday computer can also "act as a relay while it's on".

- **Both sides agree.** A space's manager adds the computer; the computer's own settings accept. Nobody can make your laptop someone's server.
- **A computer that keeps a space keeps everything nested in it**: readable where it has the keys, sealed where it doesn't (limited spaces). Each space records which computers keep it, including inherited ones, so even someone shared on one file knows where to fetch.
- **One connection per pair of computers** carries every space they share. A computer that keeps a whole tree announces only its top space on the network.
- **Going from "can read" to "storage only"** deletes its readable copies, and its spaces change keys, since it has seen them. Going the other way needs a manager's approval.
- **Several computers can keep the same space**: more copies, not more room. More room comes from keeping different drives on different computers, or from bucket storage (later).
- **Core never asks what kind of computer it's on.** It asks: do I have the keys for this space, and what do my settings say? A CI check fails if core mentions the platform or a kind of computer.

**Builds.** One codebase, two downloads: the desktop app, and the
`commonplace` command (no window) for a Pi, a NAS, Docker or a VM. A
storage-only computer never loads the sync engine or the apps.

**Setup.** The computer shows a short code, which is typed in the app of
whoever will look after it; both show the same three words to confirm
(core/meeting.js). What it keeps is chosen in the app, folder by folder.

Status: built (packages/server, drive/parts/always-on.js), with two
differences. "Relay" or "server" isn't what a computer is but how it keeps
each folder: one computer can keep one sealed and another in full. And a
computer that keeps full copies is a member under an identity of its own,
like a person, rather than a new kind of member. Still to come: finding a
new one on the local network without a code.

## Carrying out changes

Decisions are signed by people (managers, admins). Their consequences are
carried out by whichever manager's computer is online, a server included:

- someone joins a group, so an admin's computer adds them to its folders;
- someone is removed, so keys change down the tree;
- an access with an end date ends.

Every such entry cites the decision it carries out, so every computer can
check it did nothing else. Doing the same thing twice is harmless; the
chain keeps one.

## Open and Sealed

Everything travels between computers encrypted. That's not a setting.
What's a setting is what's on a computer's disk:

| | |
| --- | --- |
| **Open** | Real files, in ~/commonplace unless you choose another folder. Finder, a terminal, Git and agents can use them. |
| **Sealed** | Only commonplace can open them, and they're encrypted on this computer's disk too (the key in the system keychain). |

- Open is the default: My Drive is kept in ~/commonplace/My Drive and each shared folder beside it by its name, unless you stop it on a computer (then it stays stopped there) or its sharer Seals it.
- The sharer decides what's allowed for a space: **Open allowed** (the default) or **Sealed only**, a choice to keep it readable only inside commonplace. Each person chooses within that, per computer.
- Kept as files, a space takes its room twice on that computer: commonplace's own encrypted copy, and the files.
- It's set per drive or shared folder and inherited down; there are no per-file exceptions. A file shared alone is always Sealed: it opens in commonplace.
- In an Open folder, text and code files are the real files, synced both ways. Documents are Markdown files and spreadsheets CSV files (the first sheet), also both ways. Uploads are real files. Folders on disk are folders in commonplace.
- What you can only view or comment on is read-only on disk; one changed anyway is kept as a new file beside it ("Plan (edited).md"), never lost.
- This is how an AI (or any script or editor) works on commonplace files without knowing anything about commonplace: it edits a Markdown or CSV file, and the change merges with everyone's like an edit of yours. Nothing to install, no plug-in, no API.
- Sealed only stops commonplace from putting readable files on someone's disk. It can't stop someone who can read a file from copying it, and the app says so.

### Edits made outside commonplace

For each file in an Open folder, commonplace keeps the version it last
wrote. When the file changes on disk:

- only the difference from that version is applied, as edits by you, so it merges with others' edits made meanwhile (the version on disk wins nowhere it didn't change);
- for a document, the difference is taken block by block: paragraphs, headings, lists and tables whose Markdown didn't change aren't touched, so comments, colors and suggestions on them stay; a paragraph reworded in place keeps its comments on the words that didn't change; things the Markdown shows as placeholders (a person chip, an image kept in the file, math) come back as they were, and new `[[Page]]` links and `^[footnotes]` work;
- for a spreadsheet, only cells whose text changed are set, as if typed (`=SUM(B2:B9)` is a formula), and rows added or removed in the file are added or removed in the sheet;
- more than 20 files at once, or any deletion, waits and asks: "47 files changed outside commonplace — share these changes, or keep the shared versions" (in My Drive: make the changes, or put them back);
- a deleted file goes to commonplace's Trash;
- an uploaded file changed on disk becomes a new version;
- nothing starting with a dot (.git included) or system clutter is picked up.

Status: Sealed at rest exists: everything a computer keeps (documents,
logs, keys, chunks of uploads) is encrypted on its disk with a storage key
held by the system keychain (a key file where there's none). Open folders
exist: My Drive or a shared folder kept as files in a folder you choose
(its ⋯ menu), and the sharer's "Let people keep it as files". Documents
and spreadsheets are edited on disk as Markdown and CSV.

## commonCode

A collaborative editor for any text file: syntax highlighting, several
cursors, find across files, comments on lines. Files that aren't text
(not valid UTF-8, or with null bytes) are marked **Binary** and shown
read-only.

- A workspace is a folder. Opening a file opens its folder; "Open a different folder…" changes the root.
- A **terminal** is a local shell in the folder's real location, so only for Open folders. commonCode never runs code itself; commonNotebook runs a person's own Python, R or Octave when they ask it to (see ARCHITECTURE.md).
- **Git repositories** (folders with `.git`) default to **your own copy**: ordinary Git, nothing live. A **live session** is opt-in where the space allows it: someone starts one on their branch, others join.
  - Joining switches your folder to that branch; uncommitted changes are first moved to a branch of yours, and you're told where.
  - While your folder is on a different branch, or mid-rebase, or set to "work separately", sync pauses for it on that computer.
  - Commits and pulls publish the space's base commit; others "catch up Git" without any file changing.
  - In the editor everything is live; on disk, a change lands when its author saves.
  - `.git` never syncs; files Git ignores don't sync.
  - Commits can credit everyone who edited (`Co-authored-by`).
- Folders that aren't Git repositories are simply live.

Status: the editor exists (packages/code, apps/desktop/renderer/code-view.js):
any text file, over a hundred languages by file name, live cursors, the
folder down the side, find and replace in the file, history. Not yet: find
across files, comments on lines, terminals, Open folders, Git.

## Chat

Each shared folder has a chat beside its files. Everyone in the folder
can read and write in it, viewers too.

- The chat is a hidden file in the folder's space, started by the first person who opens it and can add files there.
- A message is an entry only its author can add (keyed by their id, like a form's answers), so every computer can check that nobody writes as someone else or changes what others said. Editing or deleting is a new entry that replaces one of your own.
- People who can edit send messages like any edit. Anyone else's are signed, and everyone who has one passes it on to whoever hasn't (as with changes, for readers).

**Conversations** (`drive/src/parts/messages.js`) are spaces of their own, of type `talk`, holding a chat. Whoever began it owns it; everyone else is a viewer.

- With one person, the space's secret is worked out from both people's encryption keys and who begins (`HKDF(X25519(a, b), 'talk|a|b')`). Each computer knows which conversations could turn up from the people it shares something with, so one is taken when that person's computer greets with it, or when a relay both use has its box. Nothing has to be sent first, and nobody else can work out that it exists.
- Two begun apart, or one each because only one of them has an always-on computer, are read as one.
- When everyone in one is in the same organization, that organization's always-on computers hold it too, sealed, whether they're relays or servers there: its owner's computer keeps the list of them (`KEPT`, with `org`) in step with who's in. Everyone in the organization stays in touch with those computers, so a conversation begun with them is found there.
- A photo sent is a link to the file, like any file sent, and a small JPEG of it in the message.
- A group's owner lets people in, and sends each its secret in their conversation with them.
- `got` and `read` entries say what arrived and was read. Each lists messages, and only their author can add them, so *Delivered* is always the other computer's own word ([Messages.lean](../proofs/Messages.lean)).

Status: built.

## Calls

Anyone with access to a file or a shared folder can start a call there,
with voice, camera and screen sharing (Call in the file's bar or the
folder's).

- Media goes straight between computers (WebRTC), encrypted end to end. Setting it up takes a few small messages that go through the file's own sealed connections, so only people with access can join, and each side knows who the other is.
- Everyone in a call connects to everyone else, which suits a handful of people. Larger calls through a Server computer come with Computers as members.
- To get through home and office routers, computers ask a STUN server for their public address (Settings → Network; Cloudflare's and Google's by default, or none). That is all it learns. Computers on the same network need none. There's no relay (TURN), so a few strict networks can't connect yet.

Status: built.

## Highlights and notes

Select text in a PDF to highlight it, for everyone or just for yourself.

- A shared highlight is a comment on the file, anchored to a place in the page's text (page, and where in its text the words start and end). It gets replies, resolving and @mentions like any comment, everyone with the file sees it, and whoever can comment can add one. A note on it is the comment's text.
- A private highlight or note lives in a hidden notes file in My Drive, so it follows you to each of your computers and nobody else sees it. One click shares it, if you can comment.
- Places are counted in the page's text, so they land on the same words at any zoom and on every computer.

They can be saved out into a copy of the PDF (as Highlight annotations that other readers show), as Markdown, or as W3C Web Annotations (with the page, the quoted words and their place).

Books work the same way (commonBooks), with a place in the book (an ePub CFI) instead of a page; they save out as Markdown or W3C Web Annotations. Where you are in a book is kept with your private notes, so it's yours alone and follows you to your other computers.

Status: built for PDFs and books.

## Limits

Every computer protects itself, with limits sized to its hardware and set
by its owner:

- free disk kept free, documents loaded at once, background work at low priority, upload and download rates, a metered-connection mode;
- per-peer request rates, message and document sizes, quotas per person and per space, daily downloads per person;
- **large incoming files wait for a yes** (10 MB by default; this exists);
- a host shares its capacity fairly between spaces and says when it's overloaded.

A computer's own limits always win: a request that doesn't fit is refused
at setup with the reason. Distributed storage and bucket storage are later
work.

## Agents and the command line

- The `commonplace` command does everything the app does, with `--json` output, by talking to the commonplace running on that computer.
- An MCP server exposes the same commands to agents.
- Open folders need neither: agents use them as files.
- Sealed content is reachable by an agent only with a token you grant, scoped to spaces, read-only or read-write, revocable.
- Sharing, removing people, deleting and changing permissions ask you first, or need a token granted for them.
- What an agent does is labeled in history ("by Harviel via Claude Code").

Status: not built.

## Protocol

- Protocol version 5. Version 5 refuses older peers and tells both sides to update.
- Frames, hellos and sealing work as in v0.3.0. Files in a space use keys derived from the space's; their logs are the space's.

## What retires

| Today | Becomes |
| --- | --- |
| One membership log per file | One per space |
| Shared folders adding every member to every file | The folder is a space |
| Team drives, `meta.drive`, the server document's requests, handovers | Gone: a full copy on an always-on computer |
| The relay program and its own addresses | Gone: a sealed copy on an always-on computer |
| One network topic per file | One per space tree |
