# bloodroam

A shared browser workspace for [Pi](https://pi.dev), with its server written in Blood. Inspired by
[Pi Roam](https://pi.dev/roam); it is not Pi Roam and does not use its code.

You need Blood `0.0.25`, Node.js 22.19 or newer, Linux or macOS, and a signed-in
[`pi`](https://pi.dev).

```sh
npm ci --prefix engine --ignore-scripts
mkdir -p target && blood build -o target/bloodroam
./target/bloodroam serve            # run it from this folder
```

The first time, open the link it prints: it signs in one browser, once. `./target/bloodroam link` prints
another. To run it on a server and use it from anywhere, see [docs/server.md](docs/server.md).

After an update, run `./tools/update.sh`: it builds, ends the running server and renews the app.

## What it does

- **Sessions.** Each session has its own agent and its own project folder, so several can work at
  once. Up to 6 agents stay running; idle ones restart when you need them.
- **Your Pi sessions.** Sessions from Pi's terminal app are listed by folder, and only owners see
  them. Opening one reads Pi's file and changes nothing. Sending a message copies it, with its tool
  calls and results, and continues the copy here, where everyone in the workspace can see it. The
  original stays as it was, and the two don't sync afterwards.
- **Live work.** Replies, thinking, tool calls and diffs stream in. Send a message while Pi works to
  steer it, or stop it. `@` completes files and `/` completes Pi's commands and skills.
- **Durable work.** The agent runs on [Pi Durable](https://docs.earendil.com/pi/latest/durable).
  If anything crashes mid-task, the task continues after its last finished step when Bloodroam
  starts again. A shell command that was cut off is not repeated blindly: Pi is told it was
  interrupted and decides what to do.
- **Your Pi setup.** Logins, models, extensions, MCP servers, skills and `AGENTS.md` files come from
  Pi. Extension parts that draw in the terminal do nothing here. A project's own extensions load
  only if you trusted that folder in Pi.
- **Faces.** Every session has its own pixel blood drop, so you can tell them apart. It sleeps when
  idle, looks around while it works, hops when it needs you and has crossed-out eyes when a run
  failed. *Working now* in the sidebar lists what is running and what waits for you.
- **Permissions.** Each session is in one of three modes, and helpers follow their lead's:
  *Ask first* asks before every change and command that does more than look; *Edit freely* (the
  default) lets Pi edit files in the session's folder and run everyday commands such as tests, and
  asks about the rest; *Full access* never asks. A request waits for you as long as it takes, also
  across a restart.
- **Undo.** Take back a message and everything after it. Files Pi changed go back too, in a git
  repository, and you are told which of them you edited since. Put it all back until you send
  something new.
- **Changes.** In a git repository you can read what changed next to the chat and commit it. Files
  Pi edited in that session are chosen for you; anything else in the folder is left alone unless you
  tick it. Click a line to leave a note, and send all your notes to Pi together. Your git hooks run as usual.
- **Team.** Switch a session from *Solo* to *Team* and Pi leads: it can split big work between up to 4 helpers. Each
  helper is a session of its own that you can open, steer or stop. Helpers work in their own copy of
  the project, made from everything in it right now, so they can't overwrite each other or you. The
  lead reads their changes and brings good work into your folder, uncommitted, for you to check.
  Helpers use your model limits like any session does. This needs a git repository; in other folders
  helpers can only look.
- **Scouts.** In any session Pi can send read-only scouts to look things up, so the main chat
  stays short. Scouts, the reviewer and helpers follow roles: text files you can add in
  `~/.config/bloodroam/roles/` or `<project>/.bloodroam/roles/` (see `engine/roles/` for examples).
- **Reviewer.** *Review* in the changes panel has a second, read-only agent read your changes. What it
  finds is pinned to the exact lines; send the notes you agree with to Pi.
- **Attachments.** Paste, drop or attach pictures and other files, up to 10 at a time and 8 MB each. Files stay
  out of your project; Pi is told where they are.
- **Queue.** While Pi works, *Queue* (Alt+Enter) keeps a message for after the current work.
- **Search.** Ctrl+K finds sessions by name and by what was said in them.
- **Notifications.** Turn them on in *Settings* to hear when Pi is done or needs you. They work while
  Bloodroam is open in a tab, on this computer or over https.
- **Themes.** Pick one in *Settings*, or import any VS Code theme by name or file; code takes its colours
  too. A theme is one file in `themes/`; copy one to make your own.
- **Code** is highlighted in chats, diffs and files.
- **Draw.** Every session has Excalidraw boards that you and Pi draw on together, at the same time. *Ask Pi*
  puts a picture of the board in your message; *Save to project* makes a normal `.excalidraw` file.
- **Plugins.** Add panels, apps, roles, themes and Pi extensions from a git address or a folder, or ask Pi to
  build one. You see what a plugin contains and may do before it is installed. See
  [docs/plugins.md](docs/plugins.md).
- **Devices.** Each browser has its own key. A new one shows a code that you enter under *Settings*, *Add a
  device*. Removing a device or a person there signs them out at once.
- **App.** `./app/install.sh` adds Bloodroam to your programs on Linux: a window of its own, the system's
  notifications, and a list of servers, on this computer or elsewhere.
- **Sharing.** Owners create invite links that let someone watch, use Pi with their own models, or use Pi with
  yours.
- **Everyone's own models.** In a shared session each message runs on the model of whoever sent it. A guest's
  computer answers with their own Pi login, which never leaves it: in the app they turn on *My models* next to
  your server, elsewhere they run `node engine/lend.mjs`. The conversation does pass through that computer.

## Security

- Permission modes guard against accidents. They are not a sandbox: a test or build that Pi may run
  can do anything you can. `engine/permissions.mjs` lists what counts as harmless.
- Undo covers files in the repository, not what commands did elsewhere: commits, databases, ignored
  files and new files over 2 MB stay as they are.
- Guests with their own models can't spend yours, change what Pi may do, or approve anything. What they ask
  for only looks inside the project; Pi asks you about everything else, whatever the session's mode. That is a
  careful gate, not a wall: read what you approve.
- Whoever lends models to a server trusts it with their usage: the server decides what is asked.
- Everyone else who can use Pi can run commands on this computer as you. Give those links only to people
  you trust that much. People who can only watch still see everything in the conversations.
- The server listens on `127.0.0.1` only. [docs/server.md](docs/server.md) explains how to reach it
  through a private network. Don't put it on the open internet.
- The desktop app only opens encrypted addresses, this computer and Tailscale's. A server's page can show
  notifications and go back to the list of servers; it can't use anything else of the app.
- Keys of devices are stored as hashes, and travel in a header, never in an address. The database also
  holds invite links and conversations, so keep it private.
- Apps and panels of plugins run in a sandboxed frame without network access or your key. A Pi extension in
  a plugin is different: it is real code with all your rights, so it needs your explicit yes, and again when
  it changes.

## How it fits together

The Blood server owns people, sessions, apps and the web interface, and keeps them in
`bloodroam.db`. For each active session it runs `engine/main.mjs`, a small Node.js program that hosts
Pi Durable and your Pi extensions, and stores the conversation in `.bloodroam/durable/`. They talk in
JSON lines. The server remembers the newest entry it saved, so neither side loses or repeats a
message when the other one stops.

Helpers' copies are git worktrees in `.bloodroam/worktrees/`, on no branch. Deleting a helper deletes its
copy. A ref under `refs/bloodroam/` in your repository remembers where each one started.

## Layout

| Path | Contents |
|---|---|
| `main.blood` | Command line and wiring |
| `src/server.blood` | HTTP routes and the event stream |
| `src/agent.blood` | The engine processes |
| `engine/permissions.mjs`, `engine/undo.mjs` | What Pi must ask about, and taking back what it did |
| `engine/` | The agent: Pi Durable, plus your Pi extensions, MCP servers and skills |
| `src/devices.blood` | Codes, links and keys that sign devices in |
| `tools/pack-server.sh`, `deploy/setup.sh` | Building the server package, and installing it there |
| `src/store.blood` | SQLite: sessions, messages, runs, invites, shared objects, apps |
| `src/plugins.blood`, `engine/plugins.mjs` | Finding, installing and loading plugins |
| `src/documents.blood`, `engine/documents.mjs` | Documents of panels, such as boards, and Pi's tools for them |
| `src/lending.blood`, `engine/lent.mjs`, `engine/lend.mjs`, `engine/wire.mjs` | Models people lend: passing calls on, the engine's side, the lender's program |
| `src/queue.blood`, `src/search.blood`, `src/images.blood`, `src/themes.blood` | Waiting messages, search, attached images, themes |
| `engine/scouts.mjs`, `engine/roles/` | Scouts, the reviewer and the built-in roles |
| `src/crew.blood` | Captains, helpers and their reports |
| `src/pi_sessions.blood` | Finding, reading and copying Pi's own sessions |
| `src/files.blood` | Listing and reading project files |
| `web/vscode-theme.js` | Turns VS Code themes into Bloodroam's |
| `web/picker.js` | The menus of the message bar |
| `web/faces.js` | Draws the faces |
| `web/` | The interface, plain HTML, CSS and JavaScript, read from disk on each load |
| `app/` | The desktop app, also in Blood: a window around the system's web view (WebKitGTK) |
| `tools/excalidraw/` | Builds `plugins/excalidraw/panel.html` |
| `tools/fake-model.mjs` | A pretend model, for testing without an account |
| `tools/highlighter/` | Builds `web/vendor/highlighter.js` from [Shiki](https://shiki.style) |
| `extensions/bloodroam-control.ts` | Tools Pi gets for apps and shared objects |

Check changes with `blood test`, `blood check`, `blood lint` and `npm test --prefix engine`.
