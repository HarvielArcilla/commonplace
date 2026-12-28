# Build with commonplace

There are three ways for a program to work with commonplace. None of them needs an account, an API key from us or a cloud service, because everything happens on your own computer.

## Choose a way in

| | [MCP server](mcp.md) | [Files on disk](files-on-disk.md) | [Always-on server](server.md) |
|---|---|---|---|
| **What it is** | Tools that an AI app or script calls while commonplace is open | A folder of ordinary files that commonplace keeps in sync | A command that keeps files available, with no window |
| **Use it for** | AI assistants, and scripts that need tables, tasks or permissions | Editors, terminals, Git and scripts that read and write files | Home servers, small servers and Raspberry Pi |
| **Access** | Only what you grant, for each tool | Whatever the program can read on your disk | Only folders assigned to it |
| **Works with** | Documents, code, spreadsheets, tables, projects, presentations, whiteboards, designs and maps | Every file, as Markdown, CSV or its own format | Any file |
| **Undo** | Each change can be restored | Version history | Not applicable |

## A first script

The simplest integration is a file. Keep a folder as ordinary files (see [Files on disk](files-on-disk.md)), then write to it:

```sh
cd ~/commonplace/"My Drive"/Reports
echo "- Backup finished at $(date +%H:%M)" >> Log.md
```

If *Log* is open in commonplace, the line appears there within a few seconds, and on the computers of everyone who has the file.

## What there isn’t

- **No web API.** commonplace runs no servers, so there’s nothing to call over the internet. The MCP server accepts connections only from programs on the same computer.
- **No plug-ins.** Nothing can add code to the app.
- **No webhooks.** Use [automations](../guide/automations.md) to act when something changes.

## The source

commonplace is open source under the MIT license. [Build from source](building.md) explains how to run it, and [How it works](../ARCHITECTURE.md) describes its parts.
