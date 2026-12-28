import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { changes, commit, diff } from "./git.mjs";

function repo(t) {
  const dir = mkdtempSync(join(tmpdir(), "bloodroam-git-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  git("config", "commit.gpgsign", "false");
  return { dir, git, write: (path, text) => writeFileSync(join(dir, path), text) };
}

test("a folder without git", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "bloodroam-plain-"));
  t.after(() => rmSync(dir, { recursive: true }));
  assert.deepEqual(await changes(dir), { repo: false, files: [] });
});

test("lists, shows and commits only the chosen files", async (t) => {
  const { dir, git, write } = repo(t);
  write("a.txt", "one\n");
  assert.deepEqual((await changes(dir)).files, [{ path: "a.txt", status: "new", add: 1, del: 0 }]);
  await commit(dir, "First", ["a.txt"]);

  write("a.txt", "two\nthree\n");
  write("new [1] é.txt", "x");
  write("staged.txt", "mine\n");
  git("add", "staged.txt");
  const { branch, files } = await changes(dir);
  assert.equal(branch, "main");
  assert.deepEqual(files, [
    { path: "a.txt", status: "changed", add: 2, del: 1 },
    { path: "new [1] é.txt", status: "new", add: 1, del: 0 },
    { path: "staged.txt", status: "new", add: 1, del: 0 },
  ]);
  assert.match((await diff(dir, "a.txt")).diff, /^-one\n\+two\n\+three$/m);
  assert.match((await diff(dir, "new [1] é.txt")).diff, /^\+x$/m);

  await commit(dir, "Second", ["a.txt", "new [1] é.txt"]);
  assert.equal(git("log", "-1", "--format=%s").trim(), "Second");
  assert.deepEqual((await changes(dir)).files.map((f) => f.path), ["staged.txt"]);
  assert.equal(git("diff", "--cached", "--name-only").trim(), "staged.txt");
});

test("works from a subfolder and commits deletions", async (t) => {
  const { dir, write } = repo(t);
  mkdirSync(join(dir, "sub"));
  write("sub/gone.txt", "bye\n");
  write("outside.txt", "x\n");
  await commit(dir, "Start", ["sub/gone.txt"]);
  rmSync(join(dir, "sub/gone.txt"));
  const sub = join(dir, "sub");
  assert.deepEqual((await changes(sub)).files, [{ path: "gone.txt", status: "deleted", add: 0, del: 1 }]);
  assert.match((await diff(sub, "gone.txt")).diff, /^-bye$/m);
  await commit(sub, "Remove it", ["gone.txt"]);
  assert.deepEqual((await changes(dir)).files.map((f) => f.path), ["outside.txt"]);
});

test("refuses files that did not change, and empty messages", async (t) => {
  const { dir, write } = repo(t);
  write("a.txt", "one\n");
  await assert.rejects(commit(dir, " ", ["a.txt"]), /message/);
  await assert.rejects(commit(dir, "x", ["../secret"]), /no uncommitted changes/);
  await assert.rejects(diff(dir, "/etc/passwd"), /no uncommitted changes/);
});

test("a hook that refuses the commit is reported", async (t) => {
  const { dir, write } = repo(t);
  write(".git/hooks/pre-commit", "#!/bin/sh\necho 'tests failed' >&2\nexit 1\n");
  execFileSync("chmod", ["+x", join(dir, ".git/hooks/pre-commit")]);
  write("a.txt", "one\n");
  await assert.rejects(commit(dir, "x", ["a.txt"]), /tests failed/);
});
