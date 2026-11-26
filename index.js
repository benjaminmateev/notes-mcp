#!/usr/bin/env node
// Small Apple Notes MCP: folders, list, search, read, create, append. No delete. Talks to Notes.app via JXA.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { execFile } from "node:child_process";
import { z } from "zod";

// One JXA script, dispatched by op. Arguments travel as a JSON argv string, never spliced into code.
const JXA = `
function run(argv) {
  const a = JSON.parse(argv[0]);
  const N = Application('Notes');
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const html = (text) => text.split('\\n').map(l => '<div>' + (l ? esc(l) : '<br>') + '</div>').join('');
  // ponytail: Recently Deleted is skipped by its English name; other UI languages will list it.
  const live = () => N.folders().filter(f => f.name() !== 'Recently Deleted');
  const findFolder = (key) => {
    if (!key) return N.defaultAccount().defaultFolder();
    const hit = N.folders().filter(f => f.id() === key || f.name() === key);
    if (!hit.length) throw new Error('No folder ' + key);
    if (hit.length > 1) throw new Error('Several folders are named ' + key + ' (one per account); pass the id: ' + hit.map(f => f.id()).join(', '));
    if (hit[0].name() === 'Recently Deleted') throw new Error('Recently Deleted is off limits');
    return hit[0];
  };
  const note = (id) => {
    const n = N.notes.byId(id);
    n.name(); // throws if the id is unknown
    if (n.passwordProtected()) throw new Error('Note is locked');
    return n;
  };
  const rows = (f) => {
    const ns = f.notes, id = ns.id(), name = ns.name(), mod = ns.modificationDate();
    return id.map((_, i) => ({ id: id[i], title: name[i], folder: f.name(), modified: mod[i] }));
  };
  switch (a.op) {
    case 'folders':
      return JSON.stringify(live().map(f => ({ id: f.id(), name: f.name(), notes: f.notes.length })));
    case 'list': {
      const fs = a.folder ? [findFolder(a.folder)] : live();
      let out = [].concat(...fs.map(rows));
      out.sort((x, y) => new Date(y.modified) - new Date(x.modified));
      return JSON.stringify(out.slice(0, a.limit));
    }
    case 'search': {
      const scope = a.folder ? findFolder(a.folder).notes : N.notes;
      const hits = scope.whose({ _or: [{ name: { _contains: a.query } }, { plaintext: { _contains: a.query } }] })();
      const out = [];
      for (const n of hits) {
        if (out.length >= a.limit) break;
        const folder = n.container().name();
        if (folder !== 'Recently Deleted') out.push({ id: n.id(), title: n.name(), folder: folder, modified: n.modificationDate() });
      }
      return JSON.stringify(out);
    }
    case 'get': {
      const n = note(a.id);
      return JSON.stringify({ id: a.id, title: n.name(), folder: n.container().name(), modified: n.modificationDate(), text: n.plaintext() });
    }
    case 'create': {
      const n = N.Note({ body: '<div><h1>' + esc(a.title) + '</h1></div>' + (a.text ? html(a.text) : '') });
      findFolder(a.folder).notes.push(n);
      return JSON.stringify({ id: n.id(), title: n.name(), folder: n.container().name() });
    }
    case 'append': {
      const n = note(a.id);
      // Notes has no real append: the body is read and written back whole, which would strip
      // attachments, tables and checklists. Refuse those notes rather than damage them.
      const body = n.body();
      if (n.attachments().length || /<table|<object|checklist/i.test(body)) throw new Error('Note has attachments, a table or a checklist; appending would damage it');
      n.body = body + html(a.text);
      return JSON.stringify({ id: a.id, title: n.name(), appended: a.text.length });
    }
  }
  throw new Error('unknown op ' + a.op);
}`;

const jxa = (args) =>
  new Promise((resolve, reject) =>
    execFile("osascript", ["-l", "JavaScript", "-e", JXA, JSON.stringify(args)], { timeout: 60000, maxBuffer: 32 << 20 }, (err, stdout, stderr) =>
      err ? reject(new Error((stderr || err.message).trim())) : resolve(stdout.trim())));

const tool = (fn) => async (args) => {
  try { return { content: [{ type: "text", text: await fn(args) }] }; }
  catch (e) { return { isError: true, content: [{ type: "text", text: String(e.message || e) }] }; }
};

const noteId = z.string().startsWith("x-coredata://").max(300);
const folder = z.string().max(300).optional().describe("Folder name or id; defaults to the default folder");

const server = new McpServer({ name: "notes-mcp", version: "0.1.0" });

server.registerTool("list_folders", {
  description: "List Apple Notes folders (id, name, note count).",
  inputSchema: {},
}, tool(() => jxa({ op: "folders" })));

server.registerTool("list_notes", {
  description: "List notes, newest first: id, title, folder, modified. Optional folder.",
  inputSchema: { folder, limit: z.number().int().min(1).max(1000).default(50) },
}, tool((a) => jxa({ op: "list", ...a })));

server.registerTool("search_notes", {
  description: "Find notes whose title or text contains the query. Optional folder.",
  inputSchema: { query: z.string().min(1).max(200), folder, limit: z.number().int().min(1).max(200).default(20) },
}, tool((a) => jxa({ op: "search", ...a })));

server.registerTool("get_note", {
  description: "Read one note as plain text, by id (from list_notes or search_notes).",
  inputSchema: { id: noteId },
}, tool((a) => jxa({ op: "get", ...a })));

server.registerTool("create_note", {
  description: "Create a note with a title and optional plain-text body.",
  inputSchema: { title: z.string().min(1).max(500), text: z.string().max(100000).optional(), folder },
}, tool((a) => jxa({ op: "create", ...a })));

server.registerTool("append_to_note", {
  description: "Append plain text to the end of a note, by id.",
  inputSchema: { id: noteId, text: z.string().min(1).max(100000) },
}, tool((a) => jxa({ op: "append", ...a })));

server.connect(new StdioServerTransport());
