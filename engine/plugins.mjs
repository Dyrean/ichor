// Loads the parts of plugins that Pi uses. The server downloads and checks plugins: see `src/plugins.blood`.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const MAX_FILES = 2000;
const MAX_BYTES = 30_000_000;
const MAX_GUIDE = 12_000;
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
/** Changes whenever any file of the plugin does. The server works out the same when the owner approves one. */
export function contentHash(dir) {
  const hash = createHash("sha256");
  for (const file of filesIn(dir)) {
    const data = readFileSync(join(dir, file));
    hash.update(`${file}\0${data.length}\0`).update(data);
  }
  return hash.digest("hex");
}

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
