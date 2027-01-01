# Plugins

A plugin is a folder with a `plugin.json` and at least one of the files below. Owners manage plugins from the menu on each card in *Plugins*. An agent can build one for you: ask it.

```json
{ "id": "my-plugin", "title": "Shown to people", "description": "One line", "version": "1.0.0", "needs": [] }
```

`id` is small letters, digits and dashes. `needs` may contain `"read-files"`, so a panel can read the files
of the session's folder.

| File | What it adds | What it can do |
|---|---|---|
| `themes/*.json` | Colour themes, as in Ichor's own `themes/` | Colours only |
| `roles/*.md` | Roles for threads that agents start, as in `roles/` | Words agents follow |
| `guide.md` | What agents should know to work with the plugin | Available through `list_documents` |
| `index.html` | An app in the sidebar | A sealed frame |
| `panel.html` | A panel beside each session | A sealed frame |
| `commands/NAME.md` | A `/NAME` command for every agent | Words agents follow |
| `"mcp"` in `plugin.json` | An MCP server: tools for every agent | **Everything you can do** |
| `captains/NAME/` | A Captain to start from | Words agents follow |
| `harness/pi/extension.ts`, `.mjs` or `.js` | An extension for one agent, here Pi | **Everything you can do** |

## Being found

The *Plugins* page shows every plugin with what it does and how to try it. Give yours these, so people get it at once:

- `description` in `plugin.json`: one or two sentences.
- `"examples"` in `plugin.json`: up to four things to ask an agent, such as `"Put what is left to do on the Board"`.
  A click writes it in a new thread.
- `icon.svg`: a picture of one colour, up to 8 KB. It is drawn in the theme's colour.
- `guide.md` explains how to use the plugin. Agents can request it with `list_documents`.

Look at the ones that come with Ichor: `plugins/kanban` (an app with shared data), `plugins/notes` (a panel with
documents), `plugins/inbox` (an app agents write to) and `plugins/excalidraw` (a larger panel).

An HTML artifact from a chat becomes an app with *Keep as app*, beside its title under Artifacts.

## Where they live

- `plugins/` in Ichor's folder: what comes with it, and what agents build. Code there never runs,
  because agents can write there.
- *Add a plugin* takes a git address (`https://…`, with `#tag` for a version) or a folder. You can inspect
  its files before installing, and code needs your explicit yes. That yes is for exactly those files: if
  one changes, the code stops running until you approve the update.

Nothing in a plugin runs while installing, and `npm install` is never run: bundle what an extension or MCP server
needs.

## Commands

`commands/triage.md` becomes `/triage`. The file is the prompt, and what is typed after the command is added below
it. A project's own shortcut with the same name wins. The start of the file can say what it does:

```md
---
description: Sort the open bugs
---
Look at the open bugs and sort them by how much they hurt.
```

## Captains

A Captain to share is a folder of plain words, for whichever agent the person picks:

```
captains/release-manager/
  captain.md    what it is for
  AGENTS.md     its own rules (optional)
  CREW.md       rules for its crew (optional)
```

```md
---
title: Release manager
description: Gets versions ready, and asks before anything goes out
budget: 10
crew: 4
---
Ships a release every week: collect what is merged, have it tested, and ask me before anything goes out.
```

It shows up in *New Captain*, beside those that come with Ichor (in `captains/`, written the same way). The words are copied, so updating the plugin never changes a Captain
that is already at work. `budget` (whole dollars at API prices) and `crew` (threads at once) are only proposed: the
person sees them and decides. Put the `roles/`, `commands/` and tools it needs in the same plugin.

To share one of yours, choose *Share this Captain…* in its menu. You see and can change every word first; its plan
(`NOTES.md`), goals and chat are left out. Ichor writes the plugin to `.ichor/shared/<id>/`, ready for a git
repository. Sharing it again replaces only the Captain's files, not `plugin.json` or others you added.

## Settings

`"settings"` in `plugin.json` gives the plugin a *Configure* action in its card menu for owners.

```json
"settings": [
  { "key": "base_url", "label": "Server", "type": "text", "default": "https://example.com" },
  { "key": "api_key", "label": "API key", "type": "secret", "description": "From your account page" },
  { "key": "region", "label": "Region", "type": "select", "options": ["eu", "us"] },
  { "key": "drafts", "label": "Include drafts", "type": "toggle" }
]
```

Keys are small letters, digits, `_` and `-`. Apps and panels read them with `await ichor.settings()`, as text
(`"true"` or `"false"` for a toggle) and without the secrets. The plugin's MCP server gets all of them, secrets too.
They are kept unencrypted in Ichor's database on this computer.

## Tools for every agent

```json
"mcp": { "command": ["node", "server.mjs"] }
```

names an MCP server that speaks over stdin and stdout. Every agent that works with Ichor's own tools gets it, as
`plugin-<id>`, and asks before using its tools as it does for any other MCP server. Each thread's agent starts one of
its own, in the plugin's folder and only while the files are those you approved, with these in its environment:

- `ICHOR_SETTING_<KEY>` for each setting, in capitals and with `_` for `-`: `ICHOR_SETTING_API_KEY`
- `ICHOR_CWD`, the folder the thread works in
- `ICHOR_PLUGIN_ID` and `ICHOR_PLUGIN_DIR`

It must not write into its own folder: that would change the files you approved. Changing a setting or turning the
plugin on or off restarts idle agents; busy ones follow when their turn is over.

Prefer this to `harness/pi/extension.ts`, which does nothing for people who use another agent. That is for what only
Pi can do, such as its own hooks.

## Apps and panels

They are one HTML page, or a fragment, with styles and scripts inside. The frame has no network, no
cookies, no localStorage and no access to the page around it. It gets this:

```js
ichor.theme          // "light" or "dark"; ichor.onTheme(fn) runs when the theme changes
ichor.canWrite       // false for read-only views
ichor.agent          // in a panel, the name of the session's agent; ichor.onAgent(fn) tells when another takes over
ichor.toast("Saved") // shows a short notice in Ichor
ichor.draft("Work on card 3")  // puts text in the message box without sending: of the session in a panel, of a new thread in an app
ichor.openThread(id)  // goes to a thread
ichor.settings()     // the plugin's settings, without its secrets

// Workspace-shared data, for apps and panels (use your plugin id as `kind`)
ichor.list(kind)                         // [{ id, kind, title, data }]
ichor.save({ id, kind, title, data })
ichor.remove(id)
ichor.onChange(() => {})
```

Agents reach the same data with `ichor_object_list`, `ichor_object_upsert` and `ichor_object_delete`, so say in
`guide.md` which `kind` you use and what is in `data`. With `notify_person` they leave a notice for the person, which
is an object of the kind `inbox`: `{ text, thread, thread_title, at, read }`.

Colours follow the theme live through `--bg --fg --muted --line --panel --accent --on-accent`.

Panels also have documents. They belong to one session and this plugin, and are deleted with the session.
Agents read and change them with the tools `list_documents`, `read_document`, `write_document` and
`edit_document`, so describe their format in `guide.md`. One item per line makes them easy for agents to edit.

```js
const { docs } = ichor;
await docs.list();                 // [{ name, version, by }]
await docs.read(name);             // { name, text, version }
await docs.write(name, text, { version, picture });  // the new version
await docs.remove(name);
docs.onChange(({ name, version }) => {});            // also for your own saves; version 0: deleted
```

`version` is the one you read, or 0 for a new document. When someone saved in between, `write` fails with
"it changed meanwhile": read again, combine, and retry. `picture` is optional, a base64 PNG of how the
document looks, which agents see when they read it.

```js
ichor.attach("data:image/png;base64,…", "text")  // puts a picture in the message box
ichor.saveToProject("name.txt", text)            // asks first, then writes the file
ichor.files.list(); ichor.files.read(path)       // only with "needs": ["read-files"]
```

`plugins/excalidraw` is a full example. Its source is in `tools/excalidraw`.
