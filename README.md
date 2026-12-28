# Ichor

**A durable Pi coding harness written in Blood — local-first, reachable from your own devices over Tailscale.**

Ichor wraps **Pi Durable** inside a fast, single-binary **Blood** + **Blood SQLite** server and a lightweight **1.9 MB Blood + WebKitGTK** desktop app on Linux. Sessions survive crashes and restarts, code runs with permissions and file-level undo, and your workspace stays on your own machine.

## Highlights

- **Durable Pi + Code Mode:** Runs `@earendil-works/pi-durable` with SQLite-backed transcripts, automatic resume after restarts, and `@earendil-works/pi-codemode` (QuickJS sandbox, respecting your Pi `settings.json`).
- **Checks before "done":** Configure per-project verification commands (with 1-click auto-detection for `package.blood`, `package.json`, `Cargo.toml`, `go.mod`, `pyproject.toml`). When Pi finishes a turn that modified files, Ichor runs your checks, sends failures back to Pi (up to 3 retries), and lets you inspect or re-run any check.
- **Plan mode:** Toggle **Plan** from Home or inside a session. Pi proposes an editable step-by-step plan, pauses for approval, and ticks off steps (`○` → `●` → `✓`) as it executes.
- **Project memory & `/commands`:** Keep per-project notes (editable in **Project** and updatable by Pi via `save_project_memory`) and reusable `/shortcuts` wired directly into `/` autocomplete.
- **Live Artifacts & Team Threads:** Pi can create interactive HTML/CSS/JS dashboards, SVGs, or Markdown reports (`create_artifact` / `update_artifact`) rendered live in a sealed sandboxed iframe beside the chat. Switch to **Team** mode to let Pi coordinate up to 4 helpers in isolated git worktrees.
- **Git Changes, Review & Draft Commit Messages:** Inspect diffs, leave inline review notes, run an independent Reviewer agent, or click **Draft message** to generate a commit message from the selected files.
- **Undo, Redo & Session Forking:** Undo messages and file edits, or **Fork** any message into a parallel session to try an alternative approach.
- **Solo + Your Own Devices over Tailscale:** Keep everything local on `127.0.0.1:7777`, and run `tailscale serve 7777` with 8-digit device pairing when you want to reach Ichor from your phone or laptop.
- **Native Blood Desktop App (Linux):** Built in Blood + WebKitGTK (`./app/install.sh` / `./app/uninstall.sh`), with native notifications and automatic local server startup.

## Quick Start

```sh
# 1. Install the Pi engine dependencies
npm ci --prefix engine --ignore-scripts

# 2. Build the Blood server
blood pkg fetch && blood build -o target/ichor

# 3. Start Ichor locally (opens on http://127.0.0.1:7777)
./target/ichor serve
```

### Desktop App (Linux)

Requires Blood, WebKitGTK 4.1, and libnotify (`sudo pacman -S --needed webkit2gtk-4.1 libnotify` on Arch, or `libwebkit2gtk-4.1-dev libnotify-dev` on Debian/Ubuntu):

```sh
./app/install.sh        # builds and installs ichor-app + desktop icon
./app/uninstall.sh      # removes the desktop app (pass --purge to remove config too)
```

### Updating After Pulling New Code

```sh
./tools/update.sh
```

### Keyboard Shortcuts

- `Ctrl+K` — Search sessions & messages
- `Ctrl+\` — Toggle right panel (Artifacts / Changes / Files)
- `Alt+N` or `Ctrl+Shift+N` — New session
- `Ctrl+Shift+A` — Toggle Artifacts panel
- `Ctrl+Shift+G` — Toggle Changes panel
- `↑` / `↓` / `Enter` / `Backspace` — Navigate folders in the Folder Browser
