import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createUndo } from "./undo.mjs";

function project(t) {
  const base = mkdtempSync(join(tmpdir(), "ichor-undo-test-"));
  t.after(() => rmSync(base, { recursive: true }));
  const cwd = join(base, "shop");
  mkdirSync(cwd);
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  git("init", "-q", "-b", "main");
  for (const [k, v] of [["user.name", "Test"], ["user.email", "t@example.com"], ["commit.gpgsign", "false"]]) git("config", k, v);
  const put = (path, text) => writeFileSync(join(cwd, path), text);
  put("a.txt", "a\n");
  put("run.sh", "#!/bin/sh\n");
  chmodSync(join(cwd, "run.sh"), 0o755);
  put(".gitignore", ".env\n");
  git("add", "-A");
  git("commit", "-qm", "start");
  return { cwd, git, put, read: (path) => readFileSync(join(cwd, path), "utf8"), has: (path) => existsSync(join(cwd, path)), undo: createUndo({ cwd, store: join(base, "store") }) };
}

test("takes back what runs changed and nothing else", async (t) => {
  const p = project(t);
  p.put("wip.txt", "mine\n");
  p.put("bin.dat", Buffer.from([0, 255, 10]));
  p.git("add", "wip.txt");
  const status = p.git("status", "--porcelain");
  const objects = p.git("count-objects");
  const before = await p.undo.take();
  assert.equal(p.git("status", "--porcelain"), status);
  assert.equal(p.git("count-objects"), objects, "the repository is untouched");

  p.put("a.txt", "changed\n");
  p.put("bin.dat", Buffer.from([1]));
  mkdirSync(join(p.cwd, "new/deep"), { recursive: true });
  p.put("new/deep/b.txt", "b\n");
  rmSync(join(p.cwd, "run.sh"));
  const after = await p.undo.take();
  p.put("wip.txt", "mine, later\n");
  p.put("a.txt", "changed, then edited by hand\n");

  const { now, files } = await p.undo.plan([{ before, after }]);
  assert.deepEqual(files.map((f) => [f.path, f.edited]), [["a.txt", true], ["bin.dat", false], ["new/deep/b.txt", false], ["run.sh", false]]);
  await p.undo.restore(files);
  assert.equal(p.read("a.txt"), "a\n");
  assert.deepEqual(readFileSync(join(p.cwd, "bin.dat")), Buffer.from([0, 255, 10]));
  assert.equal(p.has("new"), false);
  assert.ok(statSync(join(p.cwd, "run.sh")).mode & 0o100);
  assert.equal(p.read("wip.txt"), "mine, later\n");

  await p.undo.restore(files.map((f) => ({ path: f.path, tree: now })));
  assert.equal(p.read("a.txt"), "changed, then edited by hand\n");
  assert.equal(p.read("new/deep/b.txt"), "b\n");
  assert.equal(p.has("run.sh"), false);
});

test("sees an edit made in the same second as git add", async (t) => {
  const p = project(t);
  p.git("config", "core.trustctime", "false");
  const then = (path) => utimesSync(join(p.cwd, path), 1577836800, 1577836800);
  then("a.txt");
  p.git("add", "-A");
  const before = await p.undo.take();
  p.put("a.txt", "b\n");
  then("a.txt");
  then(".git/index");
  assert.notEqual(await p.undo.take(), before);
});

test("several runs: a file goes back to before the first that changed it", async (t) => {
  const p = project(t);
  const one = { before: await p.undo.take() };
  p.put("x.txt", "1\n");
  one.after = await p.undo.take();
  p.put("a.txt", "by hand, between\n");
  const two = { before: await p.undo.take() };
  p.put("a.txt", "by Pi\n");
  p.put("x.txt", "2\n");
  // The second run never finished, so its end is now.
  const { files } = await p.undo.plan([one, two]);
  await p.undo.restore(files);
  assert.equal(p.read("a.txt"), "by hand, between\n");
  assert.equal(p.has("x.txt"), false);
  assert.deepEqual((await p.undo.plan([one, two])).files.map((f) => f.path), []);
});

test("ignored and very large new files are left alone", async (t) => {
  const p = project(t);
  const before = await p.undo.take();
  p.put(".env", "SECRET=1\n");
  p.put("huge.bin", Buffer.alloc(3 * 1024 * 1024));
  const { files } = await p.undo.plan([{ before, after: await p.undo.take() }]);
  assert.deepEqual(files, []);
});

test("without git there is nothing to remember", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "ichor-plain-"));
  t.after(() => rmSync(cwd, { recursive: true }));
  const undo = createUndo({ cwd, store: join(cwd, "store") });
  assert.equal(await undo.available(), false);
  assert.equal(await undo.take(), undefined);
});
