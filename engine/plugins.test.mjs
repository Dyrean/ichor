import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { applyEdits } from "./documents.mjs";
import { contentHash, filesIn, loadPlugins } from "./plugins.mjs";

function plugin(manifest, files = {}) {
  const dir = mkdtempSync(join(tmpdir(), "ichor-plugin-"));
  writeFileSync(join(dir, "plugin.json"), typeof manifest === "string" ? manifest : JSON.stringify(manifest));
  for (const [name, text] of Object.entries(files)) { mkdirSync(join(dir, name, ".."), { recursive: true }); writeFileSync(join(dir, name), text); }
  return dir;
}

test("refuses links, which could lead anywhere", () => {
  const linked = plugin({ id: "x", title: "X" });
  symlinkSync("/etc", join(linked, "etc"));
  assert.throws(() => filesIn(linked), /contains a link/);
});

test("code loads only while it is exactly what was approved", () => {
  const dir = plugin({ id: "a", title: "A" }, { "extension.mjs": "1", "guide.md": "Hello" });
  const one = { id: "a", title: "A", dir, code: true, hash: contentHash(dir) };
  assert.equal(loadPlugins([one]).extensions.length, 1);
  assert.equal(loadPlugins([{ ...one, code: false }]).extensions.length, 0);
  const copy = mkdtempSync(join(tmpdir(), "ichor-plugin-"));
  cpSync(dir, copy, { recursive: true });
  writeFileSync(join(copy, "helper.mjs"), "added later");
  const changed = loadPlugins([{ ...one, dir: copy }]);
  assert.deepEqual([changed.extensions.length, changed.refused, changed.guides.length], [0, ["A"], 1]);
});

test("edits need text that is there exactly once", () => {
  assert.equal(applyEdits("a b c", [{ oldText: "b", newText: "x" }, { oldText: "x c", newText: "y" }]), "a y");
  assert.throws(() => applyEdits("a a", [{ oldText: "a", newText: "b" }]), /more than once/);
  assert.throws(() => applyEdits("a", [{ oldText: "z", newText: "b" }]), /Not found/);
});
