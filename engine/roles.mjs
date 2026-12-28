// Roles are small Markdown files that say how a scout, helper or reviewer should work:
//
//   ---
//   description: Checks that pages work with a keyboard
//   model: openai-codex/gpt-5.6-luna      (optional; otherwise the session's)
//   thinking: low                         (optional)
//   looks_only: true                      (optional; it changes no files)
//   ---
//   You check accessibility. Report each problem with its file and line.
//
// A project's roles win over a person's, and both win over the ones that come with Bloodroam.
import { readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export function parseRole(name, text) {
  const [, head = "", body = text] = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text) ?? [];
  const fields = Object.fromEntries(head.split(/\r?\n/).map((l) => /^(\w+):\s*(.*?)\s*$/.exec(l)).filter(Boolean).map(([, k, v]) => [k, v.replace(/^(["'])(.*)\1$/, "$2")]));
  return { name, description: fields.description ?? "", model: fields.model || undefined, thinking: fields.thinking || undefined, looksOnly: fields.looks_only === "true", prompt: body.trim() };
}

/** `more` are folders of plugins; they come after Bloodroam's own and before the person's. */
export function loadRoles(cwd, home = homedir(), more = []) {
  const roles = new Map();
  for (const dir of [fileURLToPath(new URL("./roles", import.meta.url)), ...more, join(home, ".config/bloodroam/roles"), join(cwd, ".bloodroam/roles")]) {
    let files = [];
    try { files = readdirSync(dir).filter((f) => f.endsWith(".md")).sort(); } catch {}
    for (const file of files) {
      const name = file.slice(0, -3).toLowerCase();
      try { roles.set(name, parseRole(name, readFileSync(join(dir, file), "utf8"))); } catch (err) { console.error(`role ${file} not read: ${err.message}`); }
    }
  }
  return roles;
}
