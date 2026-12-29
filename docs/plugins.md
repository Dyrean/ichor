# Plugins

A plugin is a folder with a `plugin.json` and at least one of the files below. Owners manage them under
*Settings*, *Plugins*. An agent can build one for you: ask it.

```json
{ "id": "my-plugin", "title": "Shown to people", "description": "One line", "version": "1.0.0", "needs": [] }
```

`id` is small letters, digits and dashes. `needs` may contain `"read-files"`, so a panel can read the files
of the session's folder.

| File | What it adds | What it can do |
|---|---|---|
| `themes/*.json` | Colour themes, as in Ichor's own `themes/` | Colours only |
| `roles/*.md` | Roles for threads that agents start, as in `roles/` | Words agents follow |
| `guide.md` | What agents should know to work with the plugin | Words agents follow |
| `index.html` | An app in the sidebar | A sealed frame |
| `panel.html` | A panel beside each session | A sealed frame |
| `extension.ts`, `.mjs` or `.js` | A Pi extension | **Everything you can do** |

## Where they live

- `plugins/` in Ichor's folder: what comes with it, and what agents build. Code there never runs,
  because agents can write there.
- *Add a plugin* takes a git address (`https://…`, with `#tag` for a version) or a folder. You see what is in
  it first, and code needs your explicit yes. That yes is for exactly those files: if one changes, the code
  stops running until you approve the update.

Nothing in a plugin runs while installing, and `npm install` is never run: bundle what an extension needs.

## Apps and panels

They are one HTML page, or a fragment, with styles and scripts inside. The frame has no network, no
cookies, no localStorage and no access to the page around it. It gets this:

```js
ichor.theme      // "light" or "dark"
ichor.canWrite   // false for read-only views
ichor.agent      // in a panel, the name of the session's agent; ichor.onAgent(fn) tells when another takes over

// Shared data, for apps and panels
ichor.list(kind)                         // [{ id, kind, title, data }]
ichor.save({ id, kind, title, data })
ichor.remove(id)
ichor.onChange(() => {})
```

Colours follow the theme through `--bg --fg --muted --line --panel --accent --on-accent`.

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
