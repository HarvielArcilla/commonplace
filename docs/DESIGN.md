# Interface principles

These rules keep the interface calm as features are added. Most clutter arrives one reasonable addition at a time, so each rule says what to do with the next one.

| Principle | In practice |
|---|---|
| **One main thing** | A screen or dialog has one purpose and one solid button. Everything else is quieter |
| **Say how it stands, then offer to change it** | Show the current state in a few words. Put the controls on the page that opens from it |
| **Often, sometimes, rarely** | What’s used nearly every time is visible. What’s used sometimes is one step away, under a name that says what’s there. What’s set once is in Settings |
| **A subject gets a line, not a section** | A new part of an existing subject adds one line that opens its own page. It doesn’t lengthen the first page |
| **Say it once** | Explain something where it’s decided, in one or two sentences. Link to the guide for the rest |
| **Nothing empty** | A heading, list or menu item appears when there’s something in it |
| **Same thing, same place** | Share, rename, move and delete are in the same order in every menu. Undo is first in every toolbar |

## Limits

If something goes past one of these, group it or move part of it.

| Where | Limit |
|---|---|
| A menu | 8 items without a divider, about 15 in total. Past that, a named group opens in its place |
| Icons in a menu | On most items or on none |
| A toolbar | About 20 controls. What’s inserted goes in **Insert**, by name |
| A dialog | One screen without scrolling. Past that, it has pages |
| A settings page | One screen before anything technical, which goes under a heading that opens |
| Text beside a control | Two lines |

## Building blocks

| For | Use |
|---|---|
| A dialog about one subject with several parts | `pagesDialog` in `pages-dialog.js`, as in Share |
| A choice with a name and an explanation | `option` in `pages-dialog.js` |
| A menu in groups | `grouped(…)` in `ui.js`. A group with nothing in it leaves no divider |
| A group that opens in the menu | An item with `items` |
| Things to insert | `insertTool` in `toolbar.js` |

[Writing style](WRITING.md) covers the words.
