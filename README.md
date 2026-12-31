# ![Ichor](docs/ichor-banner.svg)

**Ichor is a local, multi-agent workbench, written in [Blood](https://blood-lang.org).** Start a fix with Codex, ask Claude Code to check it in the same thread, then review the diff before you commit.

![Dark ropes snap and new ones pull in over glowing red words, while one white thread never breaks. Many agents, one thread. Switch agents, keep the thread.](docs/ichor-rope.webp)

[Build the native client](#native-client-pure-blood-no-webkitgtk)

Ichor runs Codex, Claude Code, Pi, Antigravity, OpenCode, Grok Build, Muse Code, and other ACP agents on your machine with your existing sign-ins and plans. Connect from another device over Tailscale.

> [!WARNING]
> **Ichor is in early development.** Expect bugs and breaking changes between releases. Agents can edit files and run commands on your machine—commit or back up your work before starting a thread, and review changes before merging.

---

## Architecture

```text
   Browser (local or Tailscale)   Desktop app (Blood + WebKitGTK, <2 MB)   Native app (Blood on GPU, early)
                                                 │
                                    HTTP / SSE (127.0.0.1:7777)
                                                 │
                                Ichor server (Blood + Blood SQLite)
                                ├── ichor.db: threads, messages, devices, automations, usage counts
                                ├── /api/sessions/{id}/mcp: shared Streamable HTTP MCP tools
                                ├── Codex: native app-server driver (codex app-server)
                                ├── Claude Code: native stream-json driver (claude)
                                ├── Pi: native RPC driver (pi --mode rpc)
                                ├── Antigravity, OpenCode, Grok Build, Muse Code, custom: ACP
                                ├── gh: pull requests that threads watch
                                └── background workers: models, plan limits, checks, usage logs
```

- **Your own agents, driven natively by Blood.** Ichor launches the agents you already have installed, with your own settings and sign-ins: Codex via `codex app-server` ([`src/codex.blood`](src/codex.blood)), Claude Code via `claude` stream-json ([`src/claude.blood`](src/claude.blood)), Pi via `pi --mode rpc` ([`src/pi.blood`](src/pi.blood)), and Antigravity, OpenCode, Grok Build, Muse Code, plus custom agents via the [Agent Client Protocol](https://agentclientprotocol.com) ([`src/acp.blood`](src/acp.blood)).
- **One set of tools across every agent.** Ichor exposes its own tools over local Streamable HTTP MCP (with a per-thread key), so any agent can spawn threads, read others, set timers, write artifacts, and propose plans.
- **Persistent and non-blocking.** Threads are stored in **Blood SQLite** and survive restarts, crashes, and agent switches. Model discovery, plan limits, PR polling, checks, and log scanning all run in background processes.

---

## Features

### Multi-Agent Threads
- **Unified picker:** Browse every installed agent and model in one place, with favorites, search, and reasoning-effort levels pulled directly from the agents.
- **Switch agents mid-thread.** Hand off a conversation to another agent with recent context intact. Pick your default in Settings → General.
- **Bring your own history.** On first use or in Settings → Import, workspace owners can copy projects or individual threads from Codex, Claude Code and Pi. Imported threads are shared with the workspace. The originals stay on disk and changes don’t sync. Codex and Claude Code start fresh sessions with recent conversation text. The sidebar keeps your Ichor threads, imports and existing pins.
- **Granular permissions:** Set *Ask first*, *Edit freely*, or *Full access* per thread. For Pi, Ichor evaluates every tool call—including those inside Code Mode scripts ([`src/permissions.blood`](src/permissions.blood))—to guard against accidents.
- **Configure or add agents:** Toggle agents, override binaries, control log access, or register any ACP-speaking executable under **Settings → Agents** (owner-only).

### Orchestration & Automation
- **Subagents & Git worktrees:** Ask any agent to delegate work ("have Codex review this", "split this across three threads"). File-editing subagents can run in isolated Git worktrees (including uncommitted edits), inherit roles from `roles/`, `~/.config/ichor/roles`, or `.ichor/roles`, and never exceed their parent's permissions.
- **Captains:** Long-lived coordinator threads that spawn crew threads across any agent/model, wake when they finish, surface decisions to you, and keep `AGENTS.md`, `CREW.md`, and `NOTES.md` inside Ichor. Start from a preset (feature lead, bug hunter, release manager and more), describe one and let it write its own rules, or share yours as a plugin.
- **Goals, swarms & budgets:** Run `/goal <target>` with a Captain to propose a verifiable objective with dollar/token and concurrency caps, or `/swarm` to plan waves of parallel threads. When a cap is hit, running turns finish and nothing new starts.
- **Issues & PRs:** Browse, search and read the issues and pull requests of each project, with their checks, comments and diffs. Review them, comment on lines, reply, close, merge, open an issue, or start a thread about one. It uses your own `gh` sign-in, and guests can't reach it.
- **GitHub PR watching:** Through [`gh`](https://cli.github.com), threads wake on check pass/failure, repo-member reviews/comments, and merge conflicts (ignoring bots and non-members). Open PRs directly from the **Changes** panel.
- **Automations, timers & mentions:** Trigger prompts on a schedule, webhook, or manual click (agent-created automations stay off until you enable them), let agents set one-shot timers, and type `#` to reference another thread.

### Project Workflow
- **Checks before "done":** Automatically discovers project checks from `package.blood`, `package.json`, `Cargo.toml`, `go.mod`, and `pyproject.toml`, runs them after file-editing turns, and feeds failures back to the agent (up to 3 retries).
- **Undo & redo:** Roll back messages together with their file edits inside Git repositories.
- **Plan mode:** Review and edit proposed steps before approving execution, then watch them check off live.
- **Notes, shortcuts & spending limits:** Keep per-project notes that agents can update, define custom `/commands`, and set per-thread dollar limits for agents that report cost.

### Workspace & Visibility
- **Home, Usage & Limits:** See what needs your attention and what is running right under the composer; inspect hourly/daily token and API-equivalent cost breakdowns from local agent logs (retained even after agents prune old logs); and track remaining quota and burn rate for Claude, Codex, and Antigravity plans.
- **Artifacts, Changes & Forking:** Render interactive dashboards, diagrams, and reports in sandboxed panels beside chat; browse syntax-highlighted diffs (highlighted natively in Blood, no Shiki), leave line notes, stage/commit files, and fork a new thread from any message. With Pi, you can also run one-shot diff reviews and commit-message drafts.
- **Plugins:** Explore, try and build plugins that you and your agents use together: Board, Draw (offline Excalidraw), Notes and Inbox come with Ichor. A plugin can bring sandboxed apps and side panels, `/commands`, roles, Captains, settings, and MCP tools for every agent. Ichor runs a plugin's code only after you approve those exact files. Keep an HTML artifact as an app, or add a plugin from git: see [`docs/plugins.md`](docs/plugins.md).
- **Notices:** Any agent can leave you a notice, such as "tell me when the tests are done". It lands in the Inbox and links back to its thread.
- **Themes:** Import VS Code themes from `open-vsx.org`, `.json`, or `.vsix`.

### Local-First + Tailscale
- Listens on `127.0.0.1:7777` with no cloud backend.
- Access from your phone or another laptop over Tailscale:
  ```sh
  tailscale serve 7777
  ```
- Pair new devices with an 8-digit code under **Settings → Devices** or via `ichor approve CODE`.

---

## Quick Start

### One-Line Install

Requires [Blood](https://blood-lang.org), `git` and Clang 16 or newer with `lld` (on macOS, `xcode-select --install`), plus at least one installed and signed-in agent: Codex (`codex`), Claude Code (`claude`), Pi 1.12+ (`npm install -g @earendil-works/pi-coding-agent`), Antigravity (`agy`), OpenCode (`opencode`), Grok Build (`grok`), or Muse Code (`muse`).

**Linux & macOS:**
```sh
curl -fsSL https://raw.githubusercontent.com/Dyrean/ichor/main/install.sh | sh
```

**Windows (PowerShell):**
```powershell
irm https://raw.githubusercontent.com/Dyrean/ichor/main/install.ps1 | iex
```

<details>
<summary>Optional Linux desktop app dependencies (WebKitGTK 4.1 + libnotify)</summary>

Without these, Ichor still installs the server, CLI, and browser UI.

- **Arch / CachyOS / Manjaro:** `sudo pacman -S --needed webkit2gtk-4.1 libnotify`
- **Debian / Ubuntu / Mint:** `sudo apt install libwebkit2gtk-4.1-dev libnotify-dev pkg-config`
- **Fedora / RHEL:** `sudo dnf install webkit2gtk4.1-devel libnotify-devel pkgconf-pkg-config`
- **openSUSE:** `sudo zypper install webkit2gtk3-devel libnotify-devel pkg-config`
- **Alpine:** `sudo apk add webkit2gtk-4.1-dev libnotify-dev pkgconf`
- **Void:** `sudo xbps-install webkit2gtk41-devel libnotify-devel pkg-config`

On **macOS** and **Windows**, `ichor` starts the local server and opens your default browser.
</details>

### Build from Source

```sh
git clone https://github.com/Dyrean/ichor.git
cd ichor
./install.sh
```

---

## CLI

| Command | Action |
|---|---|
| `ichor` / `ichor app` | Open the desktop app (Linux) or browser (macOS / Windows) |
| `ichor web` | Start the local server if needed and open in your browser |
| `ichor .` / `ichor <dir>` | Start a new thread rooted in the current (or given) folder |
| `ichor native [dir]` | Open the pure-Blood GPU native client (early) |
| `ichor status` | Show server state, active threads, and installed agents |
| `ichor threads [N]` | List the newest threads |
| `ichor usage` | Show plan limits, tokens, and cost for threads in Ichor |
| `ichor logs [-f]` | Print server logs (`-f` to follow) |
| `ichor start` / `stop` / `restart` | Control the background server |
| `ichor update [--main]` | Get the newest release, rebuild, and restart (keeps your current build if anything fails); `--main` gets the newest code instead |
| `ichor uninstall [--all]` | Remove the CLI and desktop app (`--all` also removes config and data) |
| `ichor serve` / `link` / `approve` | Run the server in the foreground or manage device pairing |

### New versions

Once a day Ichor asks GitHub which release is the newest, and tells you in the sidebar and in `ichor status` when there is a newer one. Press **Update** there, also from another device, or run `ichor update`. Ichor builds the new version while you go on working, and restarts once no thread is working. The check sends nothing about you or your threads, never updates by itself, and can be switched off under **Settings → General**.

Versions are `0.MINOR.PATCH` until Ichor is stable: a new minor version adds or breaks things, a patch only fixes them. To make a release, run `./tools/release.sh 0.21.0` on a clean `main`: it raises the version everywhere, runs the checks and tests, commits and tags. It pushes nothing, and prints the command that does. GitHub then checks the tag on clean Linux and macOS machines, and publishes the release only if everything passes. Nobody is offered a version before that. To write better notes, use `gh release edit v0.21.0`.

Each `package.blood` names the one version of Blood that Ichor is built with. Installing and updating get that one by themselves on Linux and macOS. To move to another, change it in all three and run `blood pkg update` beside each.

### Checks

GitHub runs the same script on every push to `main` and every pull request. To run a part of it here:

```sh
./tools/ci.sh server-test   # or server-build, native, desktop, scripts
```

---

## Native Client (Pure Blood, No WebKitGTK)

`native/` is a standalone desktop client written purely in Blood (`wgpu-native`)—no WebKitGTK, no browser engine, and no JavaScript. Once built, running `ichor` automatically prefers it over the WebKitGTK wrapper and auto-starts the local server if needed.

It includes:
- **Home & Folder picker:** Active threads, plan limit vials, and project folder browsing.
- **Threads & Changes/Diff:** Live streaming with Blood-native syntax highlighting, agent/model/effort switching, permission mode toggling, permission prompts, and a built-in Git Changes/Diff side panel with commit support (`Ctrl+Shift+G`).
- **Usage, Settings & Search:** Plan limits & local log usage summary, Agents enable/disable, Tailscale device pairing approval, and global search (`Ctrl+K`).
- **Updates:** See when a newer Ichor is out and install it from the sidebar.

```sh
blood build -o target/ichor
(cd native && blood build -o ../target/ichor-native)
./target/ichor-native   # auto-starts the local server and signs in automatically
```

On Linux, building `native/` requires a Vulkan driver, `wgpu-native` v29, and development packages for Wayland, XCB, `xkbcommon`, FreeType, HarfBuzz, and Fontconfig.

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+K` / `Cmd+K` | Search threads and messages |
| `Ctrl+\` / `Cmd+\` | Toggle right panel (Artifacts / Changes / Files) |
| `Alt+N` / `Ctrl+Shift+N` | Start a new thread |
| `Ctrl+Shift+A` | Toggle Artifacts panel |
| `Ctrl+Shift+G` | Toggle Changes panel |
| `Enter` / `Shift+Enter` | Send message / insert newline |
| `Alt+Enter` | Queue message to send next |
| `↑` / `↓` / `Enter` / `Backspace` | Navigate folders in the Folder Browser |

---

## Why *Ichor*?

In Greek myth, *ichor* is the golden blood of the gods. Ichor is written in Blood, and your threads run through it: they outlive restarts, crashes, and even the agent that started them, so another agent can pick up where the last one left off.
