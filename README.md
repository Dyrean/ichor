# ![Ichor](docs/ichor-banner.svg)

**Ichor is a local-first coding harness for Pi, written in [Blood](https://blood-lang.org).** Run it on your machine and connect from your own devices over Tailscale.

> [!WARNING]
> **Ichor is in early development.** Expect bugs and breaking changes between releases. Agents can edit files and run commands on your machine. Commit or back up your work before starting a session, and review changes before merging them.

![A porcelain ring shatters against a red background and reforms with gold seams around the Ichor wordmark.](docs/ichor-mend.webp)

**Why the ring breaks.** In *Mend*, the porcelain ring represents a coding session. It shatters in a flash of Blood’s signature red. The camera never cuts, so you can watch the same pieces find their way back. The gold seams borrow from kintsugi and give a visible form to ichor, the blood of the Greek gods.

That continuity is what **Pi Durable** gives Ichor. After a restart, Ichor resends unfinished prompts with their original request IDs. Pi checks its journal to avoid submitting the same prompt twice.

The static Blood server stores session history in **Blood SQLite**. Use it from a browser or the **1.9 MB Blood + WebKitGTK** desktop app on Linux, with granular permissions and file-level undo.

---

## Architecture

```text
  Ichor Desktop App (Blood + WebKitGTK, 1.9 MB)   or   Browser (local / Tailscale HTTPS)
                                     │
                           HTTP / SSE (127.0.0.1:7777)
                                     │
                     Ichor Server (Blood + Blood SQLite)
                     ├── ichor.db (sessions, messages, devices, archive, plugins)
                     ├── Folder Browser API (/api/folders, owner-only)
                     └── Pi Durable Engine (Node.js per session)
                         ├── QuickJS Code Mode (@earendil-works/pi-codemode)
                         ├── Auto-Checks before "done" + Project Memory + /shortcuts
                         ├── Plan Mode (propose_plan → approve → update_plan_step)
                         ├── Live Artifacts (HTML / SVG / Markdown in sealed iframe)
                         └── Team Mode (Lead + up to 4 helpers in isolated git worktrees)
```

---

## Features

### Durable Agent Harness
- **Pi Durable + Code Mode:** SQLite-backed session journals resume cleanly after crashes or restarts, with `@earendil-works/pi-codemode` (QuickJS sandbox, forwarding `codemode.inlineBudget` from your Pi settings).
- **Checks before "done":** Configure per-project verification commands (with 1-click auto-detection for `package.blood`, `package.json`, `Cargo.toml`, `go.mod`, and `pyproject.toml`). Automatically runs when Pi finishes a turn that modified files, feeds failures back to Pi (up to 3 retries), and lets you inspect logs or send failures straight to Pi.
- **Plan mode:** Toggle **Plan** from Home or inside a session. Pi inspects the codebase, proposes an editable step-by-step plan, pauses for your approval, and ticks off steps (`○` → `●` → `✓`) as it works.
- **Project memory & `/commands`:** Keep per-project notes (editable in **Project** and updatable by Pi via `save_project_memory`) and reusable `/shortcuts` that appear in `/` autocomplete and expand automatically.
- **Model routing & session budget:** Route **Scouts** and the **Reviewer** to dedicated models, and set an optional per-session USD spending limit with an 80% warning on the usage ring.

### Workspace, Git & Extensibility
- **Live Artifacts:** Ask Pi for an interactive HTML/CSS/JS dashboard, SVG diagram, or Markdown report (`create_artifact` / `update_artifact`) — rendered live in a sealed sandboxed iframe beside the chat with theme variables, wide view, and one-click save to project.
- **Team mode & Threads panel:** Split larger tasks across up to 4 helpers working in parallel in isolated git worktrees, monitor their status in the **Threads** panel, and bring changes back in.
- **Git Changes, Review & Draft Commit Messages:** Browse diffs, leave inline line-level notes, run an independent Reviewer agent, and click **Draft message** to generate a commit message from only your selected files.
- **Undo, Redo & Session Forking:** Roll back messages and file edits, or **Fork** any message into a parallel session to explore an alternative approach without losing your current thread.
- **Plugins & Themes:** Sealed sandboxed plugin panels (including offline Excalidraw co-drawing) and VS Code theme import (`open-vsx.org` or `.json`/`.vsix`).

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

Requires [Blood](https://blood-lang.org), Node.js 22+, `npm`, and `git`.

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
| `ichor update` | Pull latest changes, rebuild server & app, restart |
| `ichor uninstall` | Remove the CLI and desktop app (keeps settings) |
| `ichor uninstall --all` | Remove everything including config, cache, and managed install |
| `ichor serve` / `link` / `approve` | Direct server & device-pairing commands |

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
