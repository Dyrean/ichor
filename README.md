# Ichor

![Ichor — Written in Blood, Powered by Pi](docs/ichor-trailer-still.png)

**A local-first, durable Pi coding harness written in [Blood](https://blood-lang.org) — backed by Blood SQLite, reachable from your own devices over Tailscale.**

Ichor wraps **Pi Durable** inside a single static **Blood** server binary and a lightweight **1.9 MB Blood + WebKitGTK** desktop app on Linux. Sessions survive crashes and restarts, code runs with granular permissions and file-level undo, and your projects stay on your own machine.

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

### Prerequisites
- [Blood](https://blood-lang.org) compiler (`blood`)
- Node.js 22+ and `npm`
- A configured [Pi](https://earendil.com) login/provider

### Build & Run

```sh
git clone https://github.com/Dyrean/ichor.git
cd ichor

# 1. Install the Pi Durable engine dependencies
npm ci --prefix engine --ignore-scripts

# 2. Fetch Blood packages and build the server
blood pkg fetch && blood build -o target/ichor

# 3. Start Ichor locally (http://127.0.0.1:7777)
./target/ichor serve
```

### Desktop App (Linux)

Requires WebKitGTK 4.1 and libnotify (`sudo pacman -S --needed webkit2gtk-4.1 libnotify` on Arch, or `sudo apt install libwebkit2gtk-4.1-dev libnotify-dev` on Debian/Ubuntu):

```sh
./app/install.sh        # builds and installs ichor-app + Wayland/X11 desktop icon
./app/uninstall.sh      # removes the desktop app (add --purge to remove saved settings)
```

### Updating

```sh
git pull && ./tools/update.sh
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
