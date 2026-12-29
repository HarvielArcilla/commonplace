# How it holds up with a lot in it

What we've measured, how to measure it again, what turned out to be slow
and why. Measure before and after any change to syncing, storage, the
connection code or the file list.

## Running it

```
npm run bench                     a folder of 100, 1,000 and 3,000 files
npm run bench -- 10000            as many as you say
npm run bench -- 1000 --profile   and what each side spent its time on
npm run bench -- --keep           adds the results to bench/results.jsonl
node bench/window.mjs 9222 "…"    the app's window, while something happens
node bench/busiest.mjs a.cpuprofile
```

Two people, each a real Drive in a process of its own, on a small network
of their own. Maya has a shared folder of short documents (3 KB of text
each); Tom joins it, then goes away and comes back.

| Column | What it is |
| --- | --- |
| `openMs` | Opening a Drive that has the folder |
| `metMs` | From joining to the first word from the other computer |
| `copyMs` | From then until every file's contents are there |
| `liveMs` | A change reaching someone who's connected |
| `awayMs` | From starting the app to having a change made while it was off |
| `listMs` | Describing every file for the window |
| `idlePercent` | How busy Tom's computer is 5 s after everything arrived (it's still putting files out of memory then) |
| `memoryMB` | What Tom's process takes then |

`bench/results.jsonl` has one line per run we kept, with its commit and
machine. Compare runs from the same machine only.

## Where it stands (Dec 25, 2026; 2 slow cloud cores)

| Files | Open | Met | Copied | Live | After being away | Listed | Memory |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | 0.03 s | 0.4 s | 0.3 s | 5 ms | 0.4 s | 13 ms | 123 MB |
| 1,000 | 0.3 s | 1.0 s | 1.6 s | 5 ms | 1.1 s | 74 ms | 204 MB |
| 3,000 | 0.7 s | 2.7 s | 4.4 s | 15 ms | 2.2 s | 0.2 s | 313 MB |
| 10,000 | 2.4 s | 8.1 s | 18 s | 6 ms | 6.5 s | 0.4 s | 618 MB |

In the window, with 5,000 files: opening the folder takes 0.05 s, and it's
idle when nothing changes.

### Tasks in one project

`node bench/tasks.mjs 1000 5000`.

| Tasks | Open | Gather the board | One change | 50 at once, seen by the other | First copy | After being away | Memory |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1,000 | 0.2 s | 0.1 s | 8 ms | 76 ms | 1.8 s | 1.1 s | 173 MB |
| 5,000 | 1.1 s | 0.3 s | 31 ms | 0.14 s | 18 s | 3.5 s | 378 MB |

In the window, with 2,000 tasks: the board draws in 0.08 s, the slowest view (the timeline) in 0.3 s.

### Several people typing in one document

`node bench/crowd.mjs 2 5 10 20`. Each types ten letters a second, all over the page, for 20 seconds. Then everyone has every letter, in the same order.

| People | Longest to join | The same after the last key | Busiest computer |
| --- | --- | --- | --- |
| 2 | 0.3 s | 1 ms | 3% |
| 5 | 0.3 s | 3 ms | 6% |
| 10 | 0.6 s | 7 ms | 12% |
| 20 | 0.9 s | 20 ms | 17% |

(All of them on one machine with two cores, so the last row is mostly that machine's.)

### Large files

`node bench/large.mjs 100 1000`.

| Size | Added | Fetched by someone else | Jumping to a place in it |
| --- | --- | --- | --- |
| 100 MB | 0.5 s | 1.5 s (68 MB/s) | 0.4 ms |
| 1 GB | 6.6 s | 16 s (63 MB/s) | 0.6 ms |

### In the background

A home server with its window closed, 145 files in its Drive, on the same slow cores:

| | Before | Now |
| --- | --- | --- |
| Processor, nothing changing | 3.1% of a core | 1.0% |
| Memory, window open | 402 MB | 395 MB |
| Memory, window closed | 202 MB | 189 MB |

### Songs

24,000 notes on 40 tracks are read from the file in 7 ms. A finished file of the *Late night* template (26 s of music) is worked out in 2.6 s.

## What's checked on every commit

Tests count work, not seconds, so they say the same on any computer:

- `test/many-files.test.js`: 600 files arrive without the disk being measured over and over; afterwards one change makes a computer read fewer than 20 files.
- `test/passing-on.test.js`: what a reader keeps to pass on stays in proportion to the file.
- `test/task-files.test.js`: one change in a project of 300 tasks looks at fewer than 10 files.
- `test/tell-window.test.js`: the window hears only of files that changed.
- `test/list-changes.test.js`: one change in a big drive describes a few files, not all of them.
- `test/later.test.js`: 60 letters typed with someone write a file's state 6 times at most.
- `test/files.test.js`: a file of 3,000 chunks asks the disk about them fewer than 100 times.

**When something here gets fixed, add the count that would have caught it.**

## What was slow, and why

| Found | What it did | What it was | Now |
| --- | --- | --- | --- |
| Doing nothing | 3% of a core, and every document kept in memory | Folders kept as files read every document every 2 s to see if it differed from the disk | Only one that changed is read again, and with no window open the disk is looked at every 20 s |
| A change made while you were away | Not there after 40 s with 1,000 files | Every file greeted every computer, one network topic per file | A space is compared whole by hash; only files that differ are asked about (`engine/drives.js`) |
| Finding each other | 0.5 to 35 s, at random, on the same network | hyperdht 6.34 tried a shortcut and the long way at once, and giving up on the long way closed the shortcut: a line that opened and stayed silent | Fixed in hyperdht 6.37 |
| First copy | 136 s for 3,000 files, and worse for more | For each file that arrived, the disk guard measured all of them again, and Activity was rewritten | Sizes are kept up, news is told once per batch |
| 184 files opened for one change | | Every file queued a question at start, sent if someone connected meanwhile | It asks only if someone's there |
| The window | Frozen 5.5 s opening 5,000 files; 100% busy while files were added | Every change sent and redrew every file | It hears only what changed (`tell-window.js`) and draws as far as you've scrolled (`long-list.js`) |
| Fetching a large file | 1 GB took 2 minutes, at 8 MB/s and falling | As each piece came, the disk was asked about every piece, and all those still to come were gone through | Which are here is known, and only the next few are looked for: 16 s |
| Taking in a folder | 7.4 s for 3,000 files, half of it writing | What's known of who has a file was written at every answer; and all files in memory were looked through for each that came | Written once, a moment later: 4.4 s (and 10,000 files in 18 s, from 39). That nothing is thought sent that wasn't is proved ([Later.lean](../proofs/Later.lean)) |
| Telling the window of a change | 85 ms at 5,000 files, each time | Every file was described again | Only those that may differ: 6 ms ([Dirty.lean](../proofs/Dirty.lean)) |
| Odd Markdown | Seconds to minutes for a page of `*` | The library looks through all that follows each mark | Counted first, and past 800 in a paragraph they're letters |
| Listing files | 1.6 s for 5,000, on every change | For each file, a search through all of them for its organization | An index by type (`Drive.ofType`) |
| A board with 2,000 tasks | 12 s to draw | Each card worked out the whole board again (who's on it, what's in what) | Worked out once per drawing, and long lists drawn in parts (`task-common.js`) |
| Dragging a slider, a crop or a shape | Every step written, sealed and sent: 1,200 in ten seconds, 39 KB | Each was a change of its own, though the next replaced it | One every 40 ms, without what it replaced itself: 240, 17 KB, and 27 ms of work for 67 (`node bench/drag.mjs 1200`). Proved to be the same for everybody (proofs/Batch.lean) |
| Meeting someone who has the same file | 180 ms for each file 1,000 people have (50 ms for 200) | The whole access log was checked again, every signature, though nothing in it was new | Only what's past the entries both have: 0.03 ms when nothing's new, 1.4 ms for one more. That it's enough is proved (`state_append`, proofs/Log.lean) |
| A big message arriving in small pieces | 1.3 s of work for 32 MB, all of it copying | The reader kept one growing buffer | Joined once it's all there: 6 ms (`core/pieces.js`; [Pieces.lean](../proofs/Pieces.lean) proves the pieces make no difference) |
| Pasting or importing thousands of shapes | 50,000 onto a board: not done after 15 s | Each looked for the highest shape again | Looked for once: 1.2 s |
| Someone joining or leaving a space of 2,000 people | The window frozen for 5.9 s, on everyone's computer | To see who waits for whom, everyone was hashed with everyone | One hash each, in a ring: 21 ms, and each waits for as many as the next ([Finding.lean](../proofs/Finding.lean)) |
| Finishing a song | 40 s for one of 34 s | Every note of the song was set up before the first was worked out | A second at a time: 7 s |
| Bringing in tasks from Jira or Trello | 4,000 took 55 s, 1,000 took 2 s | Each looked through all the others for the next number and the end of its list | Looked for once in a change (`core/once.js`): 0.3 s |
| Adding records, a CSV among them | 20,000 took 45 s | A Y.Map counts all it has each time it's asked its size | The same: 0.4 s |
| A letter typed in a long book | 80 ms for 55,000 words on 149 pages | The whole story was set again | From the paragraph that changed to the next that begins where it did: 8 ms. That what's before doesn't change is proved (`first_frames_stay`, [Flow.lean](../proofs/Flow.lean)), and that it comes to the same is tested on random edits |
| Moving the pointer over a board or a design | Every shape read from the file again, each time | Finding what's under it began by reading everything | It looks at what was last drawn |
| Typefaces in the app | 2 MB, most of them twice | Two older formats of each beside the one that's used | One of each: 0.4 MB. (The 31 faces for designs and books add 7 MB.) |
| Shared folders over 1,000 items | Never finished | A fixed limit nobody was told about | 20,000 |

The pattern each time: something done once per file (or task, or row) that
itself looked at every one of them. That's what to look for first.

## Ways we fooled ourselves

- **Two people in one process** share its one thread, so each is held up by the other, and lines between them can go silent for good. Hence a process each.
- **A test network of three** is too small for a computer to work out how it's reached after it was busy. Use eight.
- **A flood waits for a yes.** A shared folder that brings more than 25 files in a day is paused until you accept it. The bench accepts, as a person would; a script that doesn't will wait forever and look like a sync bug.
- **A wait that times out** returned 0 and looked instant. It returns `null` now.

## Not measured yet

- Real computers on real home networks, Mac and Windows in particular.
- Many people at once in a shared folder with thousands of files. (In one document: above.)
- Large folders through an always-on relay, which keeps a box per file. Expect it to be slow.
- Very large single documents (a 500-page document, a million-row sheet) being edited by several people.
