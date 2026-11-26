# notes-mcp

Let Claude read, search and add to your Apple Notes. A small MCP server for macOS: one file, six tools (`list_folders`, `list_notes`, `search_notes`, `get_note`, `create_note`, `append_to_note`). No delete, no overwrite: Claude can add to your notes but never remove anything. It talks to the Notes app through JXA and never leaves your Mac.

## Install

**Claude Desktop:** download [notes-mcp.mcpb](https://github.com/benjaminmateev/notes-mcp/releases/latest/download/notes-mcp.mcpb) and double-click it.

**Claude Code:**

```sh
claude plugin marketplace add benjaminmateev/notes-mcp
claude plugin install notes@notes-mcp
```

The first call asks macOS for permission to control Notes. Notes.app must be running, or iCloud stops syncing new notes to that Mac.

**On another Mac, over SSH:** clone the repo there, then

```sh
claude mcp add notes -- ssh -T my-mac 'node ~/notes-mcp/dist/server.cjs'
```

Locked notes stay locked: the server refuses to read or change them. Apple Notes has no real append, so `append_to_note` rewrites the note; it refuses notes with attachments, tables or checklists, and an edit made on another device in the same second can be lost.

## Build

`index.js` is the source. `npm run build` bundles it into `dist/server.cjs`; `npm run pack` also makes the `.mcpb`.

MIT licence, see LICENSE.
