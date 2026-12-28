# MCP server

commonplace includes a server for the [Model Context Protocol](https://modelcontextprotocol.io) (MCP), an open standard that AI apps use to work with other programs. Any MCP client can use it, including Claude, Claude Code and Cursor.

To connect one through the app, follow [AI tools](../guide/ai-tools.md). This page is for people who write a client or want to know exactly what happens.

## Quick start

1. In commonplace, open **Settings → AI tools → Connect an AI tool…**.
2. Choose **Other**, name it, and copy the configuration.
3. Add it to your client’s MCP settings, then restart the client.
4. In commonplace, choose the files and folders it may use.
5. Ask the client to list your files. It should call `list_files`.

The configuration looks like this. The paths and key are filled in for your computer:

```json
{
  "mcpServers": {
    "commonplace": {
      "command": "/Applications/commonplace.app/Contents/MacOS/commonplace",
      "args": ["<data folder>/ai-bridge.cjs", "<data folder>/ai.sock", "<key>"],
      "env": { "ELECTRON_RUN_AS_NODE": "1" }
    }
  }
}
```

## How it connects

```
AI app  ──stdio──▶  bridge  ──local socket──▶  commonplace
```

- The AI app starts a small **bridge** program and talks to it over standard input and output, as MCP’s stdio transport defines.
- The bridge connects to commonplace through a Unix socket, or a named pipe on Windows. On macOS and Linux, only your user account can open it.
- It never listens on a network port.
- commonplace listens only while at least one AI tool is set up.

| | |
|---|---|
| Transport | stdio |
| Protocol versions | `2025-11-25`, `2025-06-18`, `2025-03-26`, `2024-11-05` |
| Capabilities | `tools` |
| Methods | `initialize`, `ping`, `tools/list`, `tools/call` |
| Largest message | 8 MB |

commonplace doesn’t offer MCP resources, prompts or sampling.

## Keys

Each AI tool has its own key, created when you connect it. commonplace shows the key once and stores only its SHA-256 hash.

- **Set up again** replaces the key. The old one stops working immediately.
- **Remove** deletes the tool, its key and its access.
- Treat the key like a password: any program on your computer that has it gets the same access.

## Permissions

A new tool has no access. You grant it a file, a folder with everything in it, or your whole Drive, at one of three levels:

| Level | Read | Comment | Suggest in documents | Change | Create files in a folder |
|---|---|---|---|---|---|
| **Can read** | Yes | | | | |
| **Can read and suggest** | Yes | Yes | Yes | | |
| **Can read and edit** | Yes | Yes | | Yes | Yes |

- If several grants cover a file, the highest level applies.
- A tool never gets more than you have. If you can only view a shared file, so can the tool.
- **It can’t see that other files exist.** They don’t appear in lists or search, and asking for one by ID gives the same answer as an ID that doesn’t exist.
- Mailboxes are never available, even within a folder you’ve granted.
- Files whose owner has turned off copying aren’t available.

No tool exists for sharing, deleting files, responding to approvals or running code, so a client can’t do these at any level.

## What others see

While a tool works in a file, everyone who has it open sees the tool as a participant, such as “Claude, for Maya”, with its own cursor or selection where it last wrote. It disappears about 25 seconds after its last call.

Changes sync to everyone with the file, in your name. Comments and suggestions name the tool.

Before a tool changes a file, commonplace saves a version. Tasks and comments are the exception: they’re listed, but have no **Restore**. **Settings → AI tools → Activity** lists each change with **Restore**. Changes to one file within ten minutes are listed as one.

## Errors

A tool that can’t do what was asked returns a normal result with `isError: true` and a sentence that says why, written so that a model can correct itself:

```json
{
  "content": [{ "type": "text", "text": "Edit 1: that isn’t in the file. Nothing was changed. Read it again for how it’s written now." }],
  "isError": true
}
```

A call either succeeds completely or changes nothing.

Protocol problems use JSON-RPC errors:

| Code | Meaning |
|---|---|
| `-32700` | The message isn’t valid JSON |
| `-32600` | The message isn’t a request |
| `-32601` | The method isn’t supported |
| `-32603` | An unexpected error in commonplace |
| `-32000` | The bridge can’t reach commonplace. It isn’t open, or the key no longer works |

If commonplace is closed, the bridge stays running and reports it for each call. When commonplace opens again, the bridge sends `notifications/tools/list_changed`.

## Limits

| | |
|---|---|
| Text returned by one `read_file` | 60,000 characters. Continue with `from` |
| Text in one file | 2 million characters |
| `list_files` | 500 files. Narrow with `name` or `folder` |
| `search` | 25 results |
| `query_table` | 500 records |
| `set_cells` | 5,000 cells |
| `change_records` | 1,000 records |
| `change_tasks` | 200 tasks |
| `change_slides`, `change_shapes`, `change_map` | 500 changes |

## Next

[MCP tools](mcp-tools.md) describes each tool, with its parameters and examples.
