# ![Ichor](docs/ichor-banner.svg)

**Ichor is a local-first home for coding agents, written in [Blood](https://blood-lang.org).** Pi, Claude Code, Codex, Antigravity, OpenCode, Grok Build, Muse Code and any other agent that speaks ACP work in one place, on your machine and with your own sign-ins. Connect from your other devices over Tailscale.

> [!WARNING]
> **Ichor is in early development.** Expect bugs and breaking changes between releases. Agents can edit files and run commands on your machine. Commit or back up your work before starting a session, and review changes before merging them.

![A porcelain ring shatters against a red background and reforms with gold seams around the Ichor wordmark.](docs/ichor-mend.webp)

**Why the ring breaks.** In *Mend*, the porcelain ring represents a coding session. It shatters in a flash of Blood’s signature red. The camera never cuts, so you can watch the same pieces find their way back. The gold seams borrow from kintsugi and give a visible form to ichor, the blood of the Greek gods.

That is what threads do in Ichor. They outlive a restart, a crash and even their agent: another one can go on with what was said so far. A turn that was cut off says so, and you can run it again.

The static Blood server stores session history in **Blood SQLite**. Use it from a browser or the **1.9 MB Blood + WebKitGTK** desktop app on Linux, with granular permissions and file-level undo.

---

## Architecture

```text
   Browser (local or Tailscale)   Desktop app (Blood + WebKitGTK)   Native app (Blood on the GPU, early)
                                              │
                                 HTTP / SSE (127.0.0.1:7777)
                                              │
                             Ichor server (Blood + Blood SQLite)
                             ├── ichor.db: threads, messages, devices, automations, usage counts
                             ├── /api/sessions/{id}/mcp: Ichor's tools for every agent
                             ├── Pi: your own, through its RPC mode
                             ├── Every other agent: Agent Client Protocol (ACP)
                             ├── gh: pull requests that threads watch
                             └── ichor history: reads the agents' logs for the Usage page
```

- **Your own agents, driven by Blood.** Ichor starts the agents you installed, with your settings, and has no Node.js or `npx` of its own. Pi runs as `pi --mode rpc` ([`src/pi.blood`](src/pi.blood)), Codex runs natively via `codex app-server` ([`src/codex.blood`](src/codex.blood)), Claude Code runs natively via `claude` stream-json ([`src/claude.blood`](src/claude.blood)), and Antigravity, OpenCode, Grok Build, Muse Code, and custom agents speak the [Agent Client Protocol](https://agentclientprotocol.com) ([`src/acp.blood`](src/acp.blood)). Each agent keeps its own sign-in and plan.
- **One set of tools.** Ichor serves its tools over local Streamable HTTP MCP, so any agent can start threads, read others, set timers, make artifacts and propose plans. Each thread has a key of its own.
- **Nothing blocks the server.** Models, plan limits, pull requests and logs are read by processes in the background.

---

## Features

### Agents
- **Pick an agent and a model:** One picker lists every installed agent and its models, with favorites, search and how hard each one thinks. The lists come from the agents themselves.
- **Switch in the middle of a thread:** Go on with another agent. It hears what was said so far, and Pi picks up where it left off when you return.
- **Set up agents:** Under **Settings → Agents** you can switch each one on or off, choose which program it runs, and decide whether Ichor may count tokens from its logs. **Add agent** takes any program that speaks ACP, with its arguments and environment. Only the owner can, since that program runs with all of your rights.
- **Permissions:** *Ask first*, *Edit freely* or *Full access*, for each thread. Pi has no permissions of its own, so Ichor judges each of its tool calls, also those inside Code Mode scripts ([`src/permissions.blood`](src/permissions.blood)). This guards against accidents, not against a program that means harm.

### Threads that work together
- **Subagents:** Ask any agent for another one, such as "have Codex review this" or "start three threads for the three parts". Threads that change files can get their own Git worktree, uncommitted work included, and the one that started them reviews and brings in their changes. They can have a role, such as reviewer, scout or tester, or one of yours from `~/.config/ichor/roles` or a project's `.ichor/roles`. A started thread may never do more than the one that started it.
- **Captains:** A Captain is a thread that lasts and runs others. It starts crew threads on any agent and model, is woken when they are done, and tells you what needs a decision. It keeps its rules (`AGENTS.md`), the rules of its crew (`CREW.md`) and its plan (`NOTES.md`) in Ichor.
- **Goals, swarms and budgets:** Type `/goal faster tests` to a Captain and it proposes something to reach, with a way to prove it. You launch it, with a limit in dollars or tokens and in threads at once. `/swarm` plans waves of threads for one goal. At the limit nothing new starts; turns that already run finish. Codex and Antigravity don't report prices, so limit tokens for those.
- **GitHub:** A thread can watch a pull request through [`gh`](https://cli.github.com) (install it and run `gh auth login`). It wakes when checks fail or pass, when a member of the repository reviews or comments, and on merge conflicts. Comments by anyone else and by bots are left out. **Open pull request** is in the Changes panel.
- **Automations and timers:** Prompts that start by themselves on a schedule, by webhook, or when you press play, while Ichor runs. Those an agent makes are off until you switch them on. An agent can also set a timer to look at something later.
- **Mentions:** Type `#` to mention another thread, and the agent can read it. Right-click a thread to pin, rename, fork or mention it, or to put it in a crew.

### Your project, with any agent
- **Checks before "done":** Commands that run when an agent finishes a turn that changed files, found for you in `package.blood`, `package.json`, `Cargo.toml`, `go.mod` and `pyproject.toml`. Failures go back to the agent, up to 3 times.
- **Undo and redo:** Take back messages and the file edits that came with them, in a Git repository. Other agents than Pi can't forget what was said, so Ichor tells them with your next message.
- **Plan mode:** The agent proposes steps you can edit, waits for your approval, and ticks them off as it works.
- **Project notes and shortcuts:** Notes for each project, which agents can add to, and your own `/commands`.
- **Spending limit:** A limit in dollars for a thread, for agents that report what they cost.

### Usage and settings
- **Home:** What needs you, what works now and what is left of each plan, under the message box.
- **Usage:** What each agent used, by hour or day and by model, at API prices. Ichor counts it from the logs that Claude Code, Codex, Antigravity, Pi and OpenCode keep on this computer, also of work outside Ichor, such as in T3 Code. Only the counts are stored, and they stay when an agent deletes its logs.
- **Limits:** What is left of your Claude, Codex and Antigravity plans, and whether it lasts at your pace.
- **Settings:** The agent and permissions for new threads, themes, notifications, agents, plugins and devices.

### Workspace
- **Live artifacts and cards:** Dashboards, diagrams and reports in a sealed frame beside the chat, and small charts, tables and choices inside it. From any agent.
- **Changes:** Browse diffs, leave notes on lines, commit chosen files, and with Pi have them reviewed (with a model you choose) or a commit message drafted.
- **Fork:** Go on from any message in a new thread.
- **Plugins and themes:** Sealed plugin panels, including offline Excalidraw drawing, and themes from VS Code (`open-vsx.org`, `.json` or `.vsix`).

### Solo + Your Own Devices over Tailscale
- Runs locally on `127.0.0.1:7777` with zero cloud lock-in.
- Expose securely to your own phone or laptop with a single command:
  ```sh
  tailscale serve 7777
  ```
- Approve new devices with an 8-digit pairing code (`Settings → Devices`) or `ichor approve CODE`.

---

## Quick Start

### One-Line Install

Requires [Blood](https://blood-lang.org) and `git`. Then install and sign in to at least one agent: Pi 1.12 or newer (`npm install -g @earendil-works/pi-coding-agent`), Claude Code (`claude`), Codex (`codex`), Antigravity (`agy`), OpenCode (`opencode`), Grok Build (`grok`) or Muse Code (`muse`). None of them require `npx` adapters.

**Linux & macOS:**
```sh
curl -fsSL https://raw.githubusercontent.com/Dyrean/ichor/main/install.sh | sh
```

**Windows (PowerShell):**
```powershell
irm https://raw.githubusercontent.com/Dyrean/ichor/main/install.ps1 | iex
```

> **Linux desktop app dependencies** (optional — without these, Ichor still installs the server, CLI, and browser UI):
> - **Arch / CachyOS / Manjaro:** `sudo pacman -S --needed webkit2gtk-4.1 libnotify`
> - **Debian / Ubuntu / Mint:** `sudo apt install libwebkit2gtk-4.1-dev libnotify-dev pkg-config`
> - **Fedora / RHEL:** `sudo dnf install webkit2gtk4.1-devel libnotify-devel pkgconf-pkg-config`
> - **openSUSE:** `sudo zypper install webkit2gtk3-devel libnotify-devel pkg-config`
> - **Alpine:** `sudo apk add webkit2gtk-4.1-dev libnotify-dev pkgconf`
> - **Void:** `sudo xbps-install webkit2gtk41-devel libnotify-devel pkg-config`
>
> On **macOS** and **Windows**, `ichor` launches the local server and opens Ichor in your default browser (native desktop wrapper is Linux-only for now).

### CLI

| Command | Action |
|---|---|
| `ichor` / `ichor app` | Open the desktop app (Linux) or browser (macOS / Windows) |
| `ichor web` | Start the local server if needed and open in your browser |
| `ichor .` / `ichor <dir>` | Open a new session rooted in the current (or given) folder |
| `ichor native [dir]` | Open the native app (early, see below) |
| `ichor status` | Whether Ichor runs, how many threads are working, which agents are installed |
| `ichor threads [N]` | List the newest threads |
| `ichor usage` | What is left of your Claude, Codex and Antigravity plans, and the tokens and cost of your threads in Ichor |
| `ichor logs [-f]` | Show what the server says; `-f` follows it |
| `ichor start` / `stop` / `restart` | Control the server |
| `ichor update` | Get the latest version, build it, and restart, while a vial of blood shows how far it is. If a step fails, the version you have stays |
| `ichor uninstall` | Remove the CLI and desktop app (keeps settings) |
| `ichor uninstall --all` | Remove everything including config, cache, and managed install |
| `ichor serve` / `link` / `approve` | Direct server & device-pairing commands |

### Native client (early)

`native/` is a desktop client written only in Blood: no browser engine and no JavaScript. It lists threads, shows answers as they arrive with their code in colour, sends messages, switches agents and models, and answers permission requests. Everything else is still in the browser version.

```sh
blood build -o target/ichor
(cd native && blood build -o ../target/ichor-native)
./target/ichor-native   # from this folder, while Ichor runs
```

On Linux it needs a Vulkan driver, `wgpu-native` v29, and the development packages for Wayland, XCB, xkbcommon, FreeType, HarfBuzz and Fontconfig.

### Manual Build from Source

```sh
git clone https://github.com/Dyrean/ichor.git
cd ichor
./install.sh
```

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+K` | Search sessions and messages |
| `Ctrl+\` | Toggle right panel (Artifacts / Changes / Files) |
| `Alt+N` / `Ctrl+Shift+N` | Start a new session |
| `Ctrl+Shift+A` | Toggle Artifacts panel |
| `Ctrl+Shift+G` | Toggle Changes panel |
| `↑` / `↓` / `Enter` / `Backspace` | Navigate folders in the Folder Browser |
