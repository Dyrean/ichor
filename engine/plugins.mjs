// Gets plugins ready to install, and loads the parts of them that Pi uses.
//
//   node engine/plugins.mjs fetch SOURCE DEST
//
// copies a plugin from a folder or a git address to DEST/files and says in DEST/state.json what is in
// it. Nothing from the plugin runs here: no hooks, no npm install.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const MAX_FILES = 2000;
const MAX_BYTES = 30_000_000;
const MAX_GUIDE = 12_000;
/** What a panel or app may ask for besides its own data. */
export const NEEDS = { "read-files": "Read the files of the session's folder" };
const CODE = ["extension.ts", "extension.mjs", "extension.js"];

/** Every file in `dir`, relative and sorted. Links are refused: they could lead anywhere. */
export function filesIn(dir) {
  const out = [];
  let bytes = 0;
  const walk = (at) => {
    for (const name of readdirSync(at).sort()) {
      const path = join(at, name);
      const info = lstatSync(path);
      if (info.isSymbolicLink()) throw new Error(`It contains a link (${relative(dir, path)}), which plugins may not have.`);
      if (info.isDirectory()) walk(path);
      else if (info.isFile()) { out.push(relative(dir, path).split(sep).join("/")); bytes += info.size; }
      if (out.length > MAX_FILES || bytes > MAX_BYTES) throw new Error("It is too large for a plugin (30 MB and 2000 files at most).");
    }
  };
  walk(dir);
  return out;
}
/** Changes whenever any file of the plugin does. */
export function contentHash(dir) {
  const hash = createHash("sha256");
  for (const file of filesIn(dir)) {
    const data = readFileSync(join(dir, file));
    hash.update(`${file}\0${data.length}\0`).update(data);
  }
  return hash.digest("hex");
}

/** What is in a plugin folder. Throws in plain words when it isn't a plugin. */
export function describe(dir) {
  const has = (file) => existsSync(join(dir, file));
  if (!has("plugin.json")) throw new Error("There is no plugin.json in it, so it isn't a Bloodroam plugin.");
  let manifest;
  try { manifest = JSON.parse(readFileSync(join(dir, "plugin.json"), "utf8")); } catch { throw new Error("Its plugin.json isn't valid JSON."); }
  const { id, title, description = "", version = "", needs = [] } = manifest;
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(id ?? "")) throw new Error("Its id must be small letters, digits and dashes.");
  if (typeof title !== "string" || !title.trim() || title.length > 60) throw new Error("It needs a title of at most 60 letters.");
  if (!Array.isArray(needs) || needs.some((n) => !(n in NEEDS))) throw new Error(`It asks for something Bloodroam doesn't know: ${[needs].flat().filter((n) => !(n in NEEDS)).join(", ")}.`);
  const names = (folder, ending) => { try { return readdirSync(join(dir, folder)).filter((f) => f.endsWith(ending)).map((f) => f.slice(0, -ending.length)).sort(); } catch { return []; } };
  return {
    id, title: title.trim(), description: String(description).slice(0, 300), version: String(version).slice(0, 30), needs,
    app: has("index.html"), panel: has("panel.html"), guide: has("guide.md"), code: CODE.some(has),
    roles: names("roles", ".md"), themes: names("themes", ".json"),
  };
}

const run = promisify(execFile);
async function fetchPlugin(source, dest) {
  const files = join(dest, "files");
  let commit = "";
  const local = source.startsWith("~/") ? join(homedir(), source.slice(2)) : source;
  if (isAbsolute(local)) {
    if (!statSync(local, { throwIfNoEntry: false })?.isDirectory()) throw new Error("There is no such folder on this computer.");
    filesIn(local); // refuses links and very large folders before copying
    cpSync(local, files, { recursive: true, filter: (from) => ![".git", "node_modules"].includes(basename(from)) });
  } else {
    const [address, ref] = source.split("#");
    if (!/^(https:\/\/|ssh:\/\/|git@)[^\s]+$/.test(address) || (ref !== undefined && !/^[\w./-]+$/.test(ref)) || ref?.startsWith("-")) throw new Error("Use a git address that starts with https://, or a full folder path.");
    // Only these ways of fetching, no questions on a terminal nobody sees, and no hooks from a template.
    const env = { ...process.env, GIT_ALLOW_PROTOCOL: "https:ssh", GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: "ssh -oBatchMode=yes", GIT_TEMPLATE_DIR: "" };
    const git = (...args) => run("git", args, { env, timeout: 60_000 });
    try { await git("clone", "--quiet", "--depth", "1", ...(ref ? ["--branch", ref] : []), "--", address, files); } catch (err) { throw new Error(err.killed ? "It took too long to download." : `git couldn't download it: ${String(err.stderr).trim().split("\n").pop()}`); }
    commit = (await git("-C", files, "rev-parse", "HEAD")).stdout.trim();
    renameSync(join(files, ".git"), join(dest, "git"));
  }
  return { ...describe(files), commit, hash: contentHash(files) };
}

// ---- For the engine ----

/** `list` comes from the server: `{ id, title, dir, code, hash }`, where `code` says its code was approved. */
export function loadPlugins(list) {
  const out = { roleDirs: [], guides: [], extensions: [], panels: [], refused: [] };
  for (const p of list) {
    if (existsSync(join(p.dir, "roles"))) out.roleDirs.push(join(p.dir, "roles"));
    if (existsSync(join(p.dir, "panel.html"))) out.panels.push(p.id);
    try {
      if (existsSync(join(p.dir, "guide.md"))) out.guides.push(`## ${p.title} (plugin "${p.id}")\n${readFileSync(join(p.dir, "guide.md"), "utf8").slice(0, MAX_GUIDE)}`);
      const code = CODE.map((f) => join(p.dir, f)).find((f) => existsSync(f));
      if (!code || !p.code) continue;
      // What was approved is exactly these files. Anything else, such as an edit made later, needs a new approval.
      if (contentHash(p.dir) === p.hash) out.extensions.push(code); else out.refused.push(p.title);
    } catch (err) { console.error(`plugin ${p.id}: ${err.message}`); }
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === "fetch") {
  const [, , , source, dest] = process.argv;
  mkdirSync(dest, { recursive: true });
  let state;
  try { state = { status: "ready", source, ...(await fetchPlugin(source, dest)) }; } catch (err) { state = { status: "failed", error: err.message }; }
  // Renamed into place, so nobody reads half of it.
  writeFileSync(join(dest, "state.tmp"), JSON.stringify(state));
  renameSync(join(dest, "state.tmp"), join(dest, "state.json"));
}
