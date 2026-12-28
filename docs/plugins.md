# Plugins

A plugin is a folder with a `plugin.json` and at least one of the files below. Owners manage them under
*Settings*, *Plugins*. Pi can build one for you: ask it.

```json
{ "id": "my-plugin", "title": "Shown to people", "description": "One line", "version": "1.0.0", "needs": [] }
```

`id` is small letters, digits and dashes. `needs` may contain `"read-files"`, so a panel can read the files
of the session's folder.

| File | What it adds | What it can do |
|---|---|---|
| `themes/*.json` | Colour themes, as in Bloodroam's own `themes/` | Colours only |
| `roles/*.md` | Roles for scouts and helpers, as in `engine/roles/` | Words Pi follows |
| `guide.md` | What Pi should know to work with the plugin | Words Pi follows |
| `index.html` | An app in the sidebar | A sealed frame |
| `panel.html` | A panel beside each session | A sealed frame |
| `extension.ts`, `.mjs` or `.js` | A Pi extension | **Everything you can do** |

## Where they live

- `plugins/` in Bloodroam's folder: what comes with it, and what Pi builds. Code there never runs,
  because Pi can write there.
- *Add a plugin* takes a git address (`https://…`, with `#tag` for a version) or a folder. You see what is in
  it first, and code needs your explicit yes. That yes is for exactly those files: if one changes, the code
  stops running until you approve the update.

Nothing in a plugin runs while installing, and `npm install` is never run: bundle what an extension needs.

## Apps and panels

They are one HTML page, or a fragment, with styles and scripts inside. The frame has no network, no
cookies, no localStorage and no access to the page around it. It gets this:

```js
bloodroam.theme      // "light" or "dark"
bloodroam.canWrite   // false for people who can only watch

// Shared by everyone, for apps and panels
bloodroam.list(kind)                         // [{ id, kind, title, data }]
bloodroam.save({ id, kind, title, data })
bloodroam.remove(id)
bloodroam.onChange(() => {})
```

Colours follow the theme through `--bg --fg --muted --line --panel --accent --on-accent`.

Panels also have documents. They belong to one session and this plugin, and are deleted with the session.
Pi reads and changes them with its tools `list_documents`, `read_document`, `write_document` and
`edit_document`, so describe their format in `guide.md`. One item per line makes them easy for Pi to edit.

```js
const { docs } = bloodroam;
await docs.list();                 // [{ name, version, by }]
await docs.read(name);             // { name, text, version }
await docs.write(name, text, { version, picture });  // the new version
await docs.remove(name);
docs.onChange(({ name, version }) => {});            // also for your own saves; version 0: deleted
```

`version` is the one you read, or 0 for a new document. When someone saved in between, `write` fails with
"it changed meanwhile": read again, combine, and retry. `picture` is optional, a base64 PNG of how the
document looks, which Pi sees when it reads it.

```js
bloodroam.attach("data:image/png;base64,…", "text")  // puts a picture in the person's message box
bloodroam.saveToProject("name.txt", text)            // asks the person, then writes the file
bloodroam.files.list(); bloodroam.files.read(path)   // only with "needs": ["read-files"]
```

`plugins/excalidraw` is a full example. Its source is in `tools/excalidraw`.
