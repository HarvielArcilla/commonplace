# AI tools

commonplace works with the AI assistant you already use. You choose the files it can see, and whether it can read, suggest or edit. It can work on documents, code, spreadsheets, tables, projects, presentations, whiteboards, designs and maps.

There’s no assistant built in, and nothing is sent to an AI until you connect one.

## Connect a tool

1. Open **Settings → AI tools** and choose **Connect an AI tool…**.
2. Select the tool:
   - **Claude** (desktop app) and **Cursor**: choose **Add it to** the app, and commonplace updates its settings.
   - **Claude Code**: run the command that’s shown, once, in a terminal.
   - **Other**: copy the configuration into the tool’s MCP settings.
3. Restart the tool.
4. Choose the files and folders it may use.

commonplace has to be open while the tool works.

## Choose what it can do

| Level | It can |
|---|---|
| **Can read** | Read and search |
| **Can read and suggest** | Also comment, and suggest edits in documents for you to accept or reject |
| **Can read and edit** | Also change files, and create new ones in folders you gave it |

A new tool has no access. Access to a folder includes everything in it, now and later. To see or change which tools can use a file, choose **AI access…** in its menu.

No tool can share or delete files, respond to approval requests, run code, or see that other files exist.

## Try it

After you’ve given it a folder, ask for something specific:

- “Summarize the meeting notes in the Harbour Festival folder, and add a task for each action item.”
- “In the budget, add a row for sound equipment at €2,100 and fix the total.”
- “Read the proposal and suggest shorter wording for the introduction.”
- “Make a five-slide presentation from the project brief, with a chart of the budget.”
- “Draw the approval process from this document as a flowchart.”
- “Which deals have been in Negotiation for more than a month?”

For documents that matter, use **Can read and suggest** first. You can review every change before it applies.

## Review and undo

**Activity** lists what each tool changed. Choose **Restore** beside a change to return to the version before it. Everything after it is undone as well, and stays in the file’s history.

**Pause** stops a tool until you choose **Resume**. **Remove** ends its access.

> [!IMPORTANT]
> What a tool reads is sent to the company that provides it, under that company’s terms. That includes what other people wrote in files they shared with you.

## Other ways to use AI

- **AI that works on files.** A tool in a terminal or code editor can edit [files on disk](../developers/files-on-disk.md) without being connected. commonplace merges its changes, but can’t limit what it reads there.
- **Your own scripts.** Any program that supports MCP can connect. See the [MCP server](../developers/mcp.md) and its [tools](../developers/mcp-tools.md).
