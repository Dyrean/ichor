import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadRoles, parseRole } from "./roles.mjs";
import { addUp } from "./scouts.mjs";

test("reads a role, with or without its settings", () => {
  assert.deepEqual(parseRole("a11y", '---\ndescription: "Keyboard: checks"\nmodel: x/y\nlooks_only: true\n---\nDo it.\n'), { name: "a11y", description: "Keyboard: checks", model: "x/y", thinking: undefined, looksOnly: true, prompt: "Do it." });
  assert.equal(parseRole("plain", "Just do it.").prompt, "Just do it.");
});

test("a project's roles win over a person's, and those over the built-in ones", (t) => {
  const home = mkdtempSync(join(tmpdir(), "bloodroam-roles-"));
  t.after(() => rmSync(home, { recursive: true }));
  const cwd = join(home, "project");
  for (const [dir, files] of [[join(home, ".config/bloodroam/roles"), { reviewer: "mine", docs: "mine" }], [join(cwd, ".bloodroam/roles"), { docs: "project" }]]) {
    mkdirSync(dir, { recursive: true });
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, `${name}.md`), text);
  }
  const roles = loadRoles(cwd, home);
  assert.equal(roles.get("reviewer").prompt, "mine");
  assert.equal(roles.get("docs").prompt, "project");
  assert.equal(roles.get("scout").looksOnly, true);
});

test("adds up usage of several models", () => {
  assert.deepEqual(addUp([{ input: 1, cost: { total: 0.5 } }, { input: 2, cost: { total: 0.25 } }]), { input: 3, cost: { total: 0.75 } });
});
