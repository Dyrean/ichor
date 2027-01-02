# Ichor reference

[Back to Ichor](../README.md)

## Start without a project

Choose **No project** in the composer’s folder picker or press **Ctrl+Shift+N**
(**Cmd+Option+N** on macOS). Owners and editors can start these threads.
The first message creates an empty folder under `~/.ichor/scratch/` on the
server. Your previous project selection stays saved for your next draft.

In the sidebar’s project view, look under **No project**. Right-click a thread
or open its Tools menu to copy the folder path or choose **Turn into project**.
Naming the project keeps the folder, files, conversation and agent session in
place. Forks that share that folder follow the project. Deleting a thread
leaves its files on disk.

The working folder is separate from your project. Agent permissions still
apply, including Full access. A scratch thread does not sandbox the agent.

## Agent permissions

Choose **Settings → Agents → Permissions for new threads**. Your choice applies
across paired devices. Existing threads keep their permissions. Plan mode remains
a separate composer control.

- **Full access** lets agents edit files and run commands without Ichor asking for approval. This is the default for a sole owner with no other writers.
- **Allow edits** permits project edits and routine commands. This is the default when another participant can send prompts.
- **Ask first** requires approval for changes and commands. Choose this before opening an untrusted project.

Personal and shared preferences are saved separately. Automations keep their own
permission settings, and delegated threads inherit their parent’s permissions.

## Agent instructions

Workspace owners can open **Settings → Instructions** and choose a thread to preview.
Global instructions apply to every writer and agent in that workspace. Project
instructions apply to threads in the selected folder and their Ichor working
copies. Both fields start empty. Save an empty field to clear it.

Each agent receives these rules with the first regular turn and when they change.
The preview shows what Ichor will add to the next regular turn. Use **Refresh**
after a turn to see what remains pending. Existing conversation history stays
intact. Start a new thread for a clean history.

Project memory, Captain and crew roles, and plan mode apply separately. Agents
still load their native instructions. Plugin guides are available on demand
through `list_documents`.

## Model settings

In **Settings → Agents**, select an agent and open **Models**. Choose a default
or expand **Manage models** to rename a model on this device. Clear its display
name to restore the original. The model ID stays the same for requests and pricing.

Codex and Claude Code also accept **Add model**. Enter the exact ID and an optional
display name. Ichor checks the ID format and duplicates. A **Custom** model is
unverified until the agent lists it. Saving it sends no test prompt. Pi, Antigravity
and other ACP agents use their own catalogs. An **Unavailable** preference stays
visible in settings and is skipped for new threads.

For a project, open a thread’s **Project settings → Models & budget**. A selection
in the composer wins for that draft, followed by the project default, the preferred
agent’s default, its last selection, then the agent’s own choice. No project skips
the project preference. These preferences are local to this device.

## Model prices and usage

The picker lists models reported by installed, enabled agents. Search by name
or exact model ID. The details panel shows the ID, and short names include a
version when the ID supplies one. **Default** marks your agent preference, the
agent’s reported default, or the starting model from a fresh scan, in that order. The checkmark shows your selection. Use **Look for new models**
to refresh the list after changing accounts or updating an agent.

The model picker shows USD per million input and output tokens for matching
OpenAI, Anthropic, Google, xAI and Meta models. Ichor downloads the public
[models.dev catalog](https://models.dev/api.json) with curl once a day. The
request contains no conversation, model choice or usage data. Failed refreshes
retry after an hour. Ichor keeps the last successful rates in SQLite and ships
an offline snapshot in `data/models-dev.json`.

Thread usage keeps agent-reported costs separate from estimated API costs.
Only reported costs count toward spending limits. Estimates use current rates,
including cache reads, writes and supported long-context tiers. A missing cache
rate uses the regular input rate. Each token report is priced separately, so
agents that combine several calls in one report may give a less precise estimate.
Unknown models and older totals without model details stay unpriced.

The Usage dashboard shows all-time Ichor thread totals separately from the
date-filtered estimates for local agent logs. These can overlap. Log estimates
also use Pi and `data/prices.json` when a model is absent from models.dev.
Subscription charges may differ from API estimates.

## Desktop dependencies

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

## Build from Source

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

### Open a project in your editor

In the project sidebar, choose **⋯ → Open in editor**. This owner action opens the folder on the computer running Ichor. Ichor checks `ICHOR_EDITOR`, then `VISUAL`, then `EDITOR`, then the desktop’s default text editor on Linux or macOS. The editor needs to support opening folders.

To override the editor for Ichor alone, set `ICHOR_EDITOR` before starting the server. For example, use `ICHOR_EDITOR="zeditor --wait"` for Zed or `ICHOR_EDITOR=grok` for Grok Build in a terminal on Linux. Restart an existing server to pick up environment changes.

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

`native/` is a standalone desktop client written purely in Blood (`wgpu-native`)—no WebKitGTK and no JavaScript in the app itself. Interactive cards, HTML artifacts and plugin pages are drawn by a hidden, sealed Chromium-family browser if one is installed (`ICHOR_BROWSER` picks another). Once built, running `ichor` automatically prefers it over the WebKitGTK wrapper and auto-starts the local server if needed.

It includes:
- **Home & Folder picker:** Active threads, plan limit vials, and project folder browsing.
- **Threads & Changes/Diff:** Live streaming with Blood-native syntax highlighting, agent/model/effort switching, permission prompts, and a built-in Git Changes/Diff side panel with commit support (`Ctrl+Shift+G`).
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

In **Settings → Shortcuts**, select an action and press a new key combination. Backspace clears it, Esc cancels, and Reset restores the default. Bindings are saved on this device. You can also assign keys for New Captain and focusing the message box. Composer and folder navigation keys are fixed.

Use Cmd in place of Ctrl on macOS. If your browser reserves Ctrl+N or Ctrl+Shift+N, use Alt+N for a new thread or Ctrl+Alt+N for a thread without a project.

| Shortcut | Action |
|---|---|
| `Ctrl+K` / `Cmd+K` | Search threads and messages |
| `Ctrl+\` / `Cmd+\` | Toggle right panel (Artifacts / Changes / Files) |
| `Ctrl+N` | Start a new thread |
| `Ctrl+Shift+N` | Start without a project |
| `Ctrl+B` | Toggle sidebar |
| `Ctrl+,` | Open settings |
| `Ctrl+Shift+E` | Toggle Files panel |
| `Ctrl+Shift+A` | Toggle Artifacts panel |
| `Ctrl+Shift+V` | Attach the picture on the clipboard |
| `Alt+←` / `Alt+→` | Go back and forward |
| `Ctrl+Shift+G` | Toggle Changes panel |
| `Enter` / `Shift+Enter` | Send message / insert newline |
| `Alt+Enter` | Queue message to send next |
| `↑` / `↓` / `Enter` / `Backspace` | Navigate folders in the Folder Browser |
