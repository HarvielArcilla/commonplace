# AI tools

commonplace doesn’t include an AI assistant. It works with the one you use. **Settings → AI tools** connects Claude, Claude Code, Cursor or any other tool that supports MCP.

## Connecting a tool

1. Choose **Settings → AI tools → Connect an AI tool…** and select the tool.
2. For Claude and Cursor, commonplace adds itself to their settings. For Claude Code, run the command it shows once in a terminal. For any other tool, add the text it shows to the tool’s MCP settings.
3. Restart the tool, then choose the files and folders it may use.

commonplace has to be open while the tool works.

## What it can do

A tool has no access until you select files or folders, each as *Can read*, *Can read and suggest* or *Can read and edit*. It can’t see that other files exist, share or delete files, respond to approvals, or run code. The version before each change is kept so that you can restore it. In documents, suggestions are marked with the tool’s name for editors to accept or reject.

## Pausing and undoing

**Activity** lists what each tool did, with **Restore** beside each change. **Pause** stops a tool until you resume it, and removing one ends its access. To see which tools can use a file or folder, choose **AI access…** in its menu.

## Files on your computer

A folder kept as ordinary files can be edited by any program, including an AI that works in a terminal or a code editor. commonplace merges its changes into the file you have open. Such a tool can reach whatever your computer lets it reach, so commonplace can’t limit what it reads there.

## Your content

Content that a tool reads is sent to the company that provides it. Consider the people who shared a file with you before granting access.
