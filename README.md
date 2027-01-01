# ![Ichor](docs/ichor-banner.svg)

**Work with multiple coding agents in one local workspace.** Start a fix with Codex, ask Claude Code to review it in the same thread, then inspect the diff and commit the changes you choose.

![Ichor — switch agents and keep the thread](docs/ichor-rope.webp)

Ichor uses your installed agents and existing sign-ins. It supports Codex, Claude Code, Antigravity, OpenCode, Grok Build, Muse Code, Pi and other ACP agents. The server is written in [Blood](https://blood-lang.org) and stores threads locally in SQLite.

## Install

Install Blood, Git and at least one supported agent. Sign in to the agent first. Linux builds need Clang 16 or newer and LLD. On macOS, install the Xcode command line tools.

**Linux and macOS**

```sh
curl -fsSL https://raw.githubusercontent.com/Dyrean/ichor/main/install.sh | sh
```

**Windows PowerShell**

```powershell
irm https://raw.githubusercontent.com/Dyrean/ichor/main/install.ps1 | iex
```

Run `ichor .` in a project folder, or use `ichor web` to open the browser interface.

> [!WARNING]
> Ichor is in early development. New personal threads default to **Full access**. Agents can change files and run commands without Ichor asking first. For untrusted projects, choose **Ask first** in **Settings → Agents** before starting a thread.

## Start a project

- **Bring in earlier work.** Owners can copy selected Codex, Claude Code and Pi conversations from **Settings → Import**. Imports are shared with the workspace. The originals stay untouched.
- **Organize threads.** Threads stay active when an agent finishes. Right-click a thread or open its tools menu to **Settle**, **Reopen** or **Snooze** it. You can also ask the agent to “settle this thread” or “snooze this thread for an hour.” Sending a message reopens it. Archive settled threads separately when you’re ready. Use **Settings → Shortcuts** to change key bindings.
- **Work around limits.** When a provider reports a quota countdown, choose another model or snooze the thread until reset. **Settings → General** controls the default duration and reminders. Menu snoozes apply on this device. Snoozes requested through an agent apply across the workspace. Neither retries a request.
- **Delegate work.** A Captain coordinates other threads and reviews their results. Try the UI reviewer preset for layout, accessibility and usability checks.
- **Review and commit.** Create a branch, inspect changes and ask Codex, Claude Code or Pi to draft a commit subject from selected files or staged changes.

## Learn more

[CLI and keyboard shortcuts](docs/reference.md) · [Build from source](docs/reference.md#build-from-source) · [Native client](docs/reference.md#native-client-pure-blood-no-webkitgtk) · [Plugins](docs/plugins.md)

Ichor listens on `127.0.0.1:7777` by default. To connect over Tailscale, run `tailscale serve 7777` and pair your device under **Settings → Devices**.
