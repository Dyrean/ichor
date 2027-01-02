# ![Ichor](docs/ichor-banner.svg)

**Work with multiple coding agents in one local native workspace.** Start a fix with Codex, ask Claude Code to review it in the same thread, then inspect the diff and commit the changes you choose.

![Ichor — switch agents and keep the thread](docs/ichor-rope.webp)

Ichor uses your installed agents and existing sign-ins — Codex, Claude Code, Antigravity, OpenCode, Grok Build, Muse Code, Pi, and other ACP agents. Both the local server and the desktop app are written in pure [Blood](https://blood-lang.org) (no Electron, no WebView, no JavaScript) and store all local state in `~/.ichor/`.

## Install

Install Blood, Git, and at least one supported agent, and sign in to your agent first. Linux builds need Clang 16+ and LLD; macOS needs Xcode Command Line Tools.

**Linux and macOS**

```sh
curl -fsSL https://raw.githubusercontent.com/Dyrean/ichor/main/install.sh | sh
```

**Windows PowerShell**

```powershell
irm https://raw.githubusercontent.com/Dyrean/ichor/main/install.ps1 | iex
```

Run `ichor .` in a project folder (or launch `ichor-native` from your app menu) to open the native desktop workspace, or `ichor serve` to run the local API server standalone.

> [!WARNING]
> Ichor is in early development. New personal threads default to **Full access** so agents can edit files and run commands without asking first. For untrusted projects, switch to **Ask first** in **Settings** before starting a thread.

## Highlights

- **Switch agents mid-thread.** Move a live conversation between Codex, Claude Code, Antigravity, Pi, or ACP agents while keeping history, diffs, and usage tracking intact.
- **Steer or queue.** While Codex, Claude Code, Antigravity or Pi is working, press `Enter` to queue the next task or `Alt+Enter` to steer the current one. Change either in **Settings → Shortcuts**. When idle, `Enter` sends immediately. `Shift+Enter` adds a new line. Agents without live steering always queue. You can edit or remove waiting messages above the composer.
- **Project & scratch threads.** Organize threads by project folder or start a one-off **No project** scratch thread (`Ctrl+Shift+N`) under `~/.ichor/scratch/` and promote it to a project later.
- **Side chat & diffs.** Open a side chat (`Ctrl+Shift+S`) or the git changes (`Ctrl+Shift+G`) alongside the main thread without losing your place. Click the model below the side chat input to change its agent, model or reasoning effort independently. You can expand either panel to fill the workspace.
- **Ghost-text suggestions.** When a thread is idle, Ichor surfaces next-step prompt suggestions from the agent's reply — press `Tab` to accept without extra AI calls.
- **Interactive cards, artifacts & plugins.** Agents can answer with charts, choices and small live pages. Kept pages are under **Artifacts**; apps such as Inbox, Board and Notes are under **Plugins**. Pages run sealed, with no network, in a hidden Chromium-family browser (Chromium, Chrome, Brave or Edge), so one of these must be installed to see them in the app.
- **Secrets stay secret.** An agent that needs a key or a password opens a private card. You see the exact command, type the value, and Ichor runs it once. The agent only gets what the command printed, with the value blanked out.
- **Old sessions, GitHub & themes.** Find **Settled** and **Archive** at the bottom of the sidebar and **Old sessions** in Settings. `Ctrl+K` shows the status of matching threads and messages. You can also review issues and pull requests and pick one of six themes.
- **Automations & Captains.** Run scheduled or webhook automations from built-in presets, or give a job to a Captain: a thread that coordinates a crew of others, with goals, within token and budget limits.
- **Hand off a task.** Choose **Hand off to Captain** from a thread’s menu, or highlight text and choose **Hand off**. Review the brief and optional thread link. A busy Captain queues the task and replies in its own thread.
- **Everything on a thread.** Right-click one to pin, rename, fork, settle, snooze, archive or delete it, or to make it a Captain. `Ctrl+K` finds threads, messages and commands.
- **Optional instructions.** Threads send your prompt cleanly by default; add optional global or per-project instructions in **Settings** whenever you want extra guidance.
- **Local-first data.** Everything lives under `~/.ichor/` (`ichor.db`, `native.key`, `scratch/`, `images/`, `files/`, `durable/`, `undo/`), and deleting a thread cleans up its scratch folder and attachments.

## CLI & Learn More

- `ichor .` — open the native workspace for the current folder
- `ichor status` / `ichor threads` / `ichor usage` — inspect the running server, threads, and quota
- `ichor://thread/<id>` — deep-link directly into a thread in the native client

[Reference & keyboard shortcuts](docs/reference.md) · [Build from source](docs/reference.md#build-from-source) · [Native client](docs/reference.md#native-client-pure-blood-no-webkitgtk) · [Plugins](docs/plugins.md)

The local server listens on `127.0.0.1:7777` by default. To access it from another device over Tailscale, run `tailscale serve 7777` and pair the device in **Settings**.
