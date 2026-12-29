# How changes merge

Nobody's computer is in charge of a file, so two people can change it without having heard of each other. This says what then happens: which rules decide it, which of them are ours, and which one each piece of data follows. It's written for whoever checks or changes them.

A rule is good when every computer that has heard of the same changes has the same file, in whatever order it heard, and however often. That's what a CRDT is.

There's **one system for every kind of file**: Yjs. A spreadsheet, a film and a task are the same few shared types, laid out differently, so there's one way for changes to travel, one way they're kept, and few rules to check. Only who may open a file merges by a rule of its own, since that has to hold against somebody trying to break it.

What we can prove we do, with [Lean](https://lean-lang.org), checked on every change (`proofs/`, `.github/workflows/proofs.yml`):

| File | What it's about | What's proved |
|---|---|---|
| [Merge.lean](../proofs/Merge.lean) | the newest counting, things by name, fields, what's only added to, choices by time | Everybody who's heard the same has the same, in any order and however often (`same_end`, `again`). Two people changing different things both get them (`apart`). What's taken out stays out (`gone_stays`). A choice made knowing of another counts over it (`chosen_counts`). It's enough to send what's missing (`rest_is_enough`). |
| [Order.lean](../proofs/Order.lean) | lists of ids | Each thing shows once (`once`), and a move goes where it was put (`placed`). |
| [Batch.lean](../proofs/Batch.lean) | several changes sent as one | Nobody can tell, now or later (`blank_same`, `blank_later`, `one_by_one`). |
| [Clips.lean](../proofs/Clips.lean) | a clip in a song cut in two | The same is played as before (`cut_repeating`, `cut_once`). |
| [Glob.lean](../proofs/Glob.lean) | which files a folder's rule is about | The quick way says yes exactly when the pattern matches (`right`). |
| [Pieces.lean](../proofs/Pieces.lean) | messages over a connection | However the network cuts them up, they say the same (`any_pieces`). |
| [Counts.lean](../proofs/Counts.lean) | time spent reading, and totals over many rows | Each computer's count is counted once, whatever order copies meet in (`merge_seen`, `all_once`); a total is the same added up in pieces (`sum_pieces`). |
| [Tiles.lean](../proofs/Tiles.lean) | tiles on a dashboard | None overlaps another, wherever people put them (`never_overlap`), and none hangs with a gap above it (`rests`). |
| [Flow.lean](../proofs/Flow.lean) | words running through frames, and pages of a booklet | Every word is set once, in order, on a line it fits (`nothing_lost`, `all_fit`); what's before a change stays (`first_frames_stay`); folded sheets read in order (`reads_in_order`). |
| [Room.lean](../proofs/Room.lean) | files moved off to keep to a storage limit | Every piece is always here or on the always-on computer (`never_lost`), and all of it comes back (`comes_back`), also when many people rely on the same one (`shared_never_lost`) |
| [Messages.lean](../proofs/Messages.lean) | messages, and what's said to have arrived | Delivered means delivered (`delivered_is_true`), and nobody writes for anyone else (`nobody_else_writes`, `kept_out`) |
| [Log.lean](../proofs/Log.lean) | who may open a file | Below, at *Access logs*. |

The proofs are of the rules. That the code follows them is tested, against random changes by several people at once (`test/crdts.test.js`, `test/order.test.js`), and that Yjs does what it says is taken as given.

## The rules

### From Yjs

Files are [Yjs](https://github.com/yjs/yjs) documents. We use its four types as they are, and never change how it merges.

| Type | Two people at once | What to know |
|---|---|---|
| **Map** (a value by name) | Different names: both count. The same name: one of them, the same one everywhere. | Which one has nothing to do with the time. A change made after seeing the other always wins; of two made apart, it's the one from the higher client number, a number each window picks at random. |
| **Array** (a list) | Both people's additions are in it, each run of them in one piece. | It can't move something, only take it out and put it in again. See *Order*. |
| **Text** | Every letter typed is kept, where it was typed. | |
| **XmlFragment** (rich text) | As text; formatting over the same words merges by kind (bold and italic both count). | Changing what kind of thing a paragraph is takes it out and puts a new one in, so somebody's letters typed into the old one in that moment go with it. |

Taking something out wins over changing what's inside it at the same time. Yjs also keeps what each person did in order, so undo takes back your own changes and nobody else's.

### Ours, on top of Yjs

These need no messages of their own: they are ways of laying data out in the types above, so they're right if Yjs is and the reading is the same everywhere.

**Fields** (`core/fields.js`). A record is `'<id>.<field>'` names in one Map, rather than a Map inside a Map. Different fields of one thing both count, and two people who make the same record at once make one. One field marks the record as being there. If somebody takes a record out while another changes it, the marker is gone, so it stays out, and what's left of it isn't read.

**Order**. Two ways:

- *A number between its neighbors* (`core/fields.js`: `between`, `reorder`). Moving something writes one number. The same number twice is settled by the id.
- *A list of ids* (`core/order.js`), for slides, sheets, lists and questions. Two people moving the same one leave it in there twice; the first counts, and the next move clears the rest.

**Choices** (`drive/src/choices.js`), for what an organization's admins decide. Here the time should count, so each person's choice has a place of its own (`'<what>|<userId>'`) with its time, and the newest counts. A time more than five minutes ahead doesn't count until it comes. The times are each admin's word: no clock can be proven without a server, so only people already trusted to decide can write here, and nobody's removal depends on it.

**Named by what they are**. When two people doing the same thing should make one thing, its name says what it is: a tag is its name, a key in a video is `'<id>.<field>.<moment>'`, a file linked to a project is that file's id. Then it's the same name in a Map, and there's one.

**Read with care** (`core/maps.js`). Anybody who can edit can write anything, so nothing is taken to be there, or to be of the right kind, because our own code would have made it so. What isn't is left out, or read as its usual value.

**Only added to**. A message, an answer, a sign-off or a brush stroke isn't changed once made, so there's nothing to settle. Changing a message adds one that says which it replaces.

**Worked out, never kept**. What follows from other data isn't stored: totals, an auto layout's places, a point's place in a moved shape, a project's progress. Two computers can't disagree about something neither wrote down.

**Points of a path** (`design/src/path.js`). Points are kept in the path's own space with a `view` box that says how it sits on the shape. Moving or stretching a shape changes its box and never the points, so somebody can edit points while another moves the shape.

### Ours, apart from Yjs

These have to hold against somebody who's trying to break them, so they are signed and checked by every computer.

**Access logs** (`core/chain.js`, `core/members.js`). Who may open and change a file is a list of signed entries, each naming the one before by its hash. When two people sign at once the logs part, and every computer keeps the same branch:

1. If one goes on from the other, the longer one.
2. If they part, the one where, past that point, the signer with the best standing signed. Standing is how long someone has been an owner or co-owner, as it was when they signed; managers come after them.
3. If that's the same, the one whose first entry past that point has the lower hash.

Whoever's entries weren't kept makes them again on top, if they still may (`engine/access.js`). [proofs/Log.lean](../proofs/Log.lean) proves, for any logs at all:

- `same_end`: computers that know the same logs have the same one, in whatever order and however often they heard.
- `goes_on`, `still_kept`: a log never loses for having gone on.
- `cannot_undo`: nobody can undo what someone of better standing decided, however much they sign.
- `state_append`: only the entries past what two logs share have to be checked.

It takes the signatures and hashes as given (that nobody can sign as someone else, and no two entries have the same hash). That the JavaScript follows the same rule is tested with real logs, not proved (`test/order.test.js`).

**Lists of computers** (`core/devices.js`). Which computers are one person's: a set of signed statements, merged by having all of both. A set has no order, so there's none to disagree about.

**Edits made apart** (`core/conflicts.js`). Two people who rewrote the same paragraph, title or cell while offline get a merged one that may say what neither meant. So each computer remembers what both had last seen, and when both changed the same piece since, it's put to the owner, with both versions kept. This changes nothing about how it merged; it asks.

**Files on a disk** (`docs/FILES.md`). A file changed by another program is compared with what we last wrote, and only the difference is applied, as an edit by you.

### Between computers

What follows close on another change, while something's dragged or typed, is sent with it (`core/batch.js`), and without what the batch itself replaced: where each value was made stays, what it said doesn't.

Computers send what the other lacks: each says how far it has got with everyone's changes (a state vector), and gets the rest. A change applied twice is the same as once, so a lost connection or two relays saying the same is harmless. A relay keeps the changes it can't read, by computer and number.

## Where everything is

Every shared piece of data by the name it has in the code. `test/crdts.test.js` fails when one isn't here. "Map of maps" is a Map with a Map inside for each thing, so its fields merge apart. "Whole" means a value is replaced as one: two people changing the same one at once, one counts.

### In every file (`core`)

| Name | Type | What | Rule |
|---|---|---|---|
| `meta` | Map | type, title, owner, when it was made | per name; two titles made apart are put to the owner |
| `authors` | Map | which window's changes are whose | each writes their own |
| `people` | Map | names and colors | each writes their own |
| `comments` | Map of maps | comment threads, each with a list of messages. One begun through a browser link says which (`via`), and its messages carry the name that was typed (`guest`) | replies both land |
| `conflicts` | Map | edits made apart, for the owner to decide | whole, by id |
| `signoff` | Map | asked, approved, read | only added to; an answer is signed |
| `chat`, `chatInfo` | Map | messages (`to`: which one it answers), reactions, and which arrived and were read; that it's a chat | only added to; per name |
| `keyGrants`, `responses` | Map | the key for answers, and answers sealed with it | only added to |

### commonDocs, commonCode, commonNotebook

| Name | Type | What | Rule |
|---|---|---|---|
| `content` | XmlFragment | a document's text (a task's and a note's too) | rich text |
| `x`, `block` | XmlFragment | one piece of rich text on its own, while it's converted; never shared | |
| `suggestions` | Map | suggested edits, by id | whole |
| `page`, `props` | Map | paper and margins, and which citation style (`cites`); a wiki page's properties | per name |
| `sources` | Map | the works a document cites | whole, by id |
| (in `content`) chips `number`, `see`, `mark`, `cite`, and `bibliography` | | a caption's number, what points at one, and citations. What each says is kept with it, and worked out again after every change (`docs/src/references.js`) | the same everywhere, so two people correcting it at once write the same |
| `source` | Text | code and other plain text | text |
| `cells`, `notebook` | Map of maps, Map | a notebook's cells (their code is Text), its language | per field; order by number |

### commonSheets, commonBase

| Name | Type | What | Rule |
|---|---|---|---|
| `sheets` | Array | the sheets' ids | order, a list of ids |
| `sheetData` | Map of maps | rows and columns (Arrays of ids), cells by `'row:column'`, widths | a cell is whole; formulas name rows and columns by id, so they follow what's put in between |
| `sheetRules`, `sheetCharts`, `sheetNames`, `sheetTables` | Map | formats and checks, charts, names, tables | whole, by id |
| `sheetMerges` | Map | cells merged into one, by their top-left cell | whole; of two that overlap, the one made first |
| `sheetPictures` | Map | pictures on a sheet | whole, by id |
| (in `sheetData`) `page` | | how a sheet is printed | whole |
| (in `sheetRules`) `lock` | | cells kept from being changed by mistake. Held to by the app, before a change is made: one made by someone who hadn't seen the lock still arrives | whole, by id |
| (in `sheetCharts`) `lines`, `second`, `trend` | | which series are lines, or on the right axis; a trend line | whole, with the chart |
| `tables` | Map of maps | fields, records and views of a database | per field of a record; order by number |
| `tablePages`, `tablePages.blocks` | Map | pages laid out for printing records, and what's on each | fields; order by number |

Dashboards:

| Name | Type | What | Rule |
|---|---|---|---|
| `dash` | Map | the dashboard's own settings | per name |
| `dash.tiles` | Map | tiles: where each was put, what it reads and asks | fields; where they're shown is worked out, so they never overlap (`proofs/Tiles.lean`) |
| `dash.shown` | Map | what each tile came to, for people without its file | whole; follows from the file, so the last one counts |

### commonSlides, commonBoard, commonDesign, commonPaint

| Name | Type | What | Rule |
|---|---|---|---|
| `slides` | Array | the slides' ids | order, a list of ids |
| `slideData` | Map of maps | what's on each; text is XmlFragment | per field |
| (in `slideData`) `enter`, `stress`, `travel`, `exit` | | what a box does while presenting, each with its turn | whole; the same turn twice goes by the box's id |
| `masters` | Map of maps | what's behind many slides, each like a slide | per field; a slide whose master is gone has nothing behind it |
| `deck` | Map | the theme | per name |
| `boxes` | Array | boxes copied from a slide, until they're pasted; never shared | |
| `shapes` | Map of maps | a board's or a design's shapes; a path's points are `n.<id>` fields | per field; points of a path |
| `design.colors` | Map | a design's named colors | fields |
| `design.book` | Map | what makes a design a publication: page size, margins, columns | per name; where pages go is worked out from their order |
| `design.styles` | Map | paragraph styles | fields |
| `design.stories` | Map of Y.Text | words that run from frame to frame, as Markdown | Y.Text; where each line goes is worked out, not kept |
| `video.cutouts` | Map | what a clip is of, without its background | fields; found once, then only removed |
| `video.paths` | Map | how a clip shakes, and where things in it go | fields; found once, then only named or removed |
| `design.motion` | Map | what shapes do over time | named by what and when (`core/moments.js`) |
| (in `shapes`) `follows`, `rides`, `matte`, `begins`, `ends`, `sway` … | | what a shape goes along with, along what, through what it's seen, and when it's there | per field; two shapes made to follow each other both stay where they are |
| `design.stories.from` | Map | the document a story came from, and when | whole |
| (in `shapes`) `goes`, `comes` | | what a click on a shape shows next, and how it arrives | per field |
| `paint`, `paint.layers` | Map, Map of maps | the picture's size; layers, each with a list of marks | marks added to and taken out, never changed |
| (in `paint.layers`) `mask`, `clips`, `lock`, `still`, `hold` | | a layer's mask (a list of marks like its own), and how it's shown | per field |
| `paint.brushes` | Map | the brushes a painting uses, named by what's in them | whole, never changed: a changed brush is another one |

### commonPhotos, commonVideo

The photo and the video are never changed, and never sent again: only this is.

| Name | Type | What | Rule |
|---|---|---|---|
| `photo.adjust`, `photo.effects` | Map | one number a slider | per name |
| `photo.crop`, `photo.curve`, `photo.grade` | Map | the crop, each curve, each color wheel | whole, by name |
| `photo.layers` | Map | layers over the photo; a found subject is a small picture in `shape` | fields; order by number |
| `photo.strokes`, `photo.spots` | Array | what's painted on a mask; what's healed | added to and taken out, never changed |
| `video.clips`, `video.over`, `video.titles`, `video.sound` | Map | clips, what's over them, titles, sound | fields; order by number |
| `video.drawings` | Map | frames of designs laid over it, as they were when they were put there | whole, by id |
| `video.keys` | Map | values that change over time | named by what and when |
| `video.captions` | Map | captions, by id | whole |
| `video.frame` | Map | shape and size | per name |

### commonMusic

What's shared is the notes and what's done to a recording. The sound is worked out from them on each computer.

| Name | Type | What | Rule |
|---|---|---|---|
| `music` | Map | tempo, beats, key, swing, the part that loops | per name |
| `music.tempo`, `music.marks` | Map | a new tempo, and what a part is called | named by when |
| `music.tracks`, `music.effects`, `music.clips` | Map | tracks, the effects on each, what's on them | fields; order by number |
| `music.notes` | Map | `'<clip>.<note>'`: when, how long, how high, how hard | whole, by id; a drum's is named by where it is, so two people adding one add one |
| `music.takes` | Map | takes of a recording, kept beside the one that's heard | fields |
| `music.curves` | Map | values that change over the song | named by what and when |

### commonSolids

What's shared is how a model is made. Its shapes are worked out from that on each computer, by the same program, so they're the same.

| Name | Type | What | Rule |
|---|---|---|---|
| `solid` | Map | what it's measured in | per name |
| `solid.steps` | Map | the steps it's made by: a step's faces, or its edges, are one value | fields; order by number |
| `solid.sketch` | Map | `'<step>/<id>'`: a point, a line, a rule or a size in a sketch | whole, by id. What was drawn on something that's gone isn't there either |
| `solid.values` | Map | sizes with names | fields; order by number |
| `solid.bodies` | Map | what a body's called, made of and colored; named by the step that made it | fields |
| `solid.drawings` | Map | drawings on paper | fields; order by number |
| `solid.marks` | Map | `'<drawing>/<id>'`: a view on one, or a size | whole, by id |

### commonMaps

| Name | Type | What | Rule |
|---|---|---|---|
| `map` | Map | a small picture of it, for the Drive | per name |
| `map.items` | Map | places, routes and areas: all the points of one are one value | fields; order by number |
| `map.layers` | Map | the layers they're in | fields; order by number |

### commonProjects, commonCalendar, requests

| Name | Type | What | Rule |
|---|---|---|---|
| `task` | Map | a task's fields, in its own file | per name |
| `log` | Array | what's been done to it | added to; your own last line is put again if you change the same thing soon after |
| `lists`, `listData` | Array, Map of maps | a board's columns | order, a list of ids; per field |
| `cards` | Map of maps | the same fields for a board's own cards | per field; order by number |
| `project`, `sprints`, `workflow`, `views`, `fields`, `types` | Map | a project's key, sprints, which moves are allowed, saved views, its own fields and kinds of work | whole, by id |
| `elsewhere` | Map | what another project's task a task waits for looked like | whole, by id |
| `plan`, `linked`, `given` | Map | a project's goal and dates; files linked to it; invites to them | per name; named by the file |
| `queue`, `kinds`, `handled`, `replies` | Map | a queue of requests, and what's become of each | whole, by id |
| `events` | Map of maps | a calendar's events (`busy`: whether one blocks its time) | per field |
| `online` | Map | which online calendar it follows, and who keeps it in step (not the address, nor the sign-in) | per name |
| (in `task`) `time:<id>`, `timer:<person>`, `planned` | | time spent, each entry its own field; a timer that's going; how long it should take | per name |

Two tasks numbered at once can take the same number; the one made later gets a new one, worked out the same everywhere (`tasks/src/issues.js`).

### Forms, contacts, mail

| Name | Type | What | Rule |
|---|---|---|---|
| `form` | Map | description, whether it's open | per name |
| `questions`, `questionData` | Array, Map of maps | the questions (`only`: after which answers one is shown) | order, a list of ids; per field |
| `contacts` | Map of maps | people in an address book | per field |
| `account`, `messages` | Map | which mailbox it is; messages by id | whole, by id |
| `mail.drafts` | Fields | a message being written: who to, its subject, where it's got to, which computer sends it | each field |
| `mail.words` | Map | what each draft says, a Text | letter by letter |
| `mail.files` | Map | what goes with a draft, until it's sent | whole, by id |
| `mail.work` | Fields | who has a conversation, whether it's done, and until when it's out of sight (`later`) | each field |
| `mail.filed` | Map | where a message was put, and whether it's read, until the account has it too | per name |
| `mail.rules` | Map | rules for new mail, and the automatic reply | whole, by id |
| `mail.notes` | Map | what the team says about one, by id | whole, by id |

### Shared folders and organizations (`drive`)

| Name | Type | What | Rule |
|---|---|---|---|
| `items` | Map | what's in a folder, by file id | whole, by id |
| `versions` | Array | versions of an uploaded file | only added to |
| `front`, `tags` | Map | the folder's front page; a file's tags | per name; named by the tag |
| `kept` | Map | the computers and servers that keep it | whole, by computer |
| `groups`, `in`, `queues`, `access`, `rules`, `signin` | Map | what an organization's admins decide (its `folders` too) | choices |
| `sent`, `names`, `proved` | Map | sealed invites to its folders; what people are called; when they last signed in with the company's account | whole, by name |

### My own computers

These sync only between one person's own computers.

| Name | Type | What | Rule |
|---|---|---|---|
| `files`, `folders` | Map | my Drive: files and folders by id | whole, by id |
| `devices`, `alwaysOn`, `layout`, `dismissed` | Map | my computers, the servers I use, how the Drive looks, files I removed | per name |

In `files`, `have` is the version of an uploaded file that one of my computers has all of: the home server takes it, whatever its size. In `devices`, `called` is what I named a computer, `home` says it’s the home server (since when, whether it’s full, and its addresses), and `away` is how many files it has only there. Each computer writes its own `home` and `away`. Two made the home server at once are both used.
| `orgProofs` | Map | my last sign-in with each organization's company account | whole, by organization |
| `guests`, `links`, `checked` | Map | guests, links I've made, when access was last looked over | whole, by id |
| `webLinks`, `webLinkUse` | Map | browser links I’ve made, with their keys, and how often each was opened | whole, by id. Turning one off on any computer wins, since its secret is gone |
| `notes`, `notesInfo`, `places` | Map | my highlights and notes, and where I am in each book | per field |
| `talks` | Map | how far I've read in each conversation, those I've hidden, and whether I send read receipts | per conversation, the latest |
| `reading` | Map | `'<day>\|<computer>\|<file>'`: time spent reading, pages and words | each computer writes only its own, which only grows; added up when shown (proved in `proofs/Counts.lean`) |
| `looked`, `days` | Map | when I last looked at a project; which days I made changes | whole; a name per computer, added up |
