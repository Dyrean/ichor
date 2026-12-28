import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { bringIn, copyDiff, createCopy, tidy } from "./copies.mjs";

function project(t, { commit = true } = {}) {
  const base = mkdtempSync(join(tmpdir(), "bloodroam-copies-"));
  t.after(() => rmSync(base, { recursive: true }));
  const cwd = join(base, "shop");
  mkdirSync(cwd);
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  git("config", "commit.gpgsign", "false");
  writeFileSync(join(cwd, "a.txt"), "1\n2\n3\n4\n5\n6\n7\n8\n9\n");
  writeFileSync(join(cwd, ".gitignore"), "node_modules/\n.env\n");
  if (commit) { git("add", "-A"); git("commit", "-qm", "start"); }
  const root = join(base, "worktrees");
  return { cwd, git, root, copy: (id) => ({ cwd, dir: join(root, id), id }) };
}
const read = (...path) => readFileSync(join(...path), "utf8");
const edit = (file, from, to) => writeFileSync(file, readFileSync(file, "utf8").replace(from, to));

test("a copy has uncommitted work, but not ignored files, and changes nothing in the project", async (t) => {
  const { cwd, git, copy } = project(t);
  writeFileSync(join(cwd, "new.txt"), "mine\n");
  writeFileSync(join(cwd, ".env"), "SECRET=1\n");
  edit(join(cwd, "a.txt"), "9", "nine");
  git("add", "a.txt");
  const before = git("status", "--porcelain");
  const one = copy("s_h1");
  assert.equal(await createCopy(one), one.dir);
  assert.equal(read(one.dir, "new.txt"), "mine\n");
  assert.match(read(one.dir, "a.txt"), /nine/);
  assert.equal(existsSync(join(one.dir, ".env")), false);
  assert.equal(git("status", "--porcelain"), before);
  assert.equal(git("branch", "--list"), "* main");
  await createCopy(one); // repeating it is harmless
});

test("work from two helpers comes in without commits, and again after more work", async (t) => {
  const { cwd, git, copy } = project(t);
  const [one, two] = [copy("s_h1"), copy("s_h2")];
  await createCopy(one);
  await createCopy(two);
  edit(join(one.dir, "a.txt"), "1\n", "one\n");
  writeFileSync(join(one.dir, "photo.bin"), Buffer.from([0, 255, 254, 10, 0]));
  edit(join(two.dir, "a.txt"), "9\n", "nine\n");
  assert.deepEqual((await copyDiff(one)).files, ["a.txt", "photo.bin"]);
  assert.deepEqual((await bringIn(one)).files, ["a.txt", "photo.bin"]);
  assert.deepEqual((await bringIn(two)).files, ["a.txt"]);
  assert.equal(read(cwd, "a.txt"), "one\n2\n3\n4\n5\n6\n7\n8\nnine\n");
  assert.deepEqual(readFileSync(join(cwd, "photo.bin")), Buffer.from([0, 255, 254, 10, 0]));
  assert.equal(git("rev-list", "--count", "main"), "1");
  assert.deepEqual((await bringIn(one)).files, []);
  edit(join(one.dir, "a.txt"), "2\n", "two\n");
  assert.deepEqual((await bringIn(one)).files, ["a.txt"]);
  assert.match(read(cwd, "a.txt"), /^one\ntwo\n3\n/);
});

test("clashing work changes nothing and names the file", async (t) => {
  const { cwd, copy } = project(t);
  const one = copy("s_h1");
  await createCopy(one);
  edit(join(one.dir, "a.txt"), "5\n", "five\n");
  writeFileSync(join(one.dir, "other.txt"), "x\n");
  edit(join(cwd, "a.txt"), "5\n", "FIVE\n");
  await assert.rejects(bringIn(one), /changed in the project meanwhile: a\.txt/);
  assert.match(read(cwd, "a.txt"), /FIVE/);
  assert.equal(existsSync(join(cwd, "other.txt")), false);
});

test("a crash right after applying doesn't apply twice", async (t) => {
  const { cwd, copy } = project(t);
  const one = copy("s_h1");
  await createCopy(one);
  edit(join(one.dir, "a.txt"), "5\n", "five\n");
  edit(join(cwd, "a.txt"), "5\n", "five\n"); // applied, but not noted down
  assert.deepEqual((await bringIn(one)).files, ["a.txt"]);
  assert.deepEqual((await bringIn(one)).files, []);
});

test("shared packages are linked, and the link is never brought in", async (t) => {
  const { cwd, copy } = project(t);
  mkdirSync(join(cwd, "node_modules/left-pad"), { recursive: true });
  writeFileSync(join(cwd, "node_modules/left-pad/index.js"), "ok");
  const one = copy("s_h1");
  await createCopy(one);
  assert.equal(read(one.dir, "node_modules/left-pad/index.js"), "ok");
  assert.deepEqual((await copyDiff(one)).files, []);
});

test("works from a subfolder, before the first commit, and when the helper commits", async (t) => {
  const { cwd, copy } = project(t, { commit: false });
  mkdirSync(join(cwd, "app"));
  writeFileSync(join(cwd, "app/x.txt"), "x\n");
  const one = { ...copy("s_h1"), cwd: join(cwd, "app") };
  const folder = await createCopy(one);
  assert.equal(read(folder, "x.txt"), "x\n");
  writeFileSync(join(folder, "x.txt"), "y\n");
  execFileSync("git", ["-c", "user.name=H", "-c", "user.email=h@example.com", "-c", "commit.gpgsign=false", "commit", "-qam", "mine"], { cwd: folder });
  assert.deepEqual((await bringIn(one)).files, ["x.txt"]);
  assert.equal(read(cwd, "app/x.txt"), "y\n");
});

test("copies that were deleted are forgotten, others are kept", async (t) => {
  const { git, copy, cwd, root } = project(t);
  await createCopy(copy("s_h1"));
  await createCopy(copy("s_h2"));
  await createCopy(copy("z_h1"));
  rmSync(join(root, "s_h1"), { recursive: true });
  rmSync(join(root, "z_h1"), { recursive: true });
  await tidy({ cwd, root, session: "s" });
  assert.deepEqual(git("for-each-ref", "--format=%(refname)", "refs/bloodroam/").split("\n"), ["refs/bloodroam/s_h2", "refs/bloodroam/z_h1"]);
});
