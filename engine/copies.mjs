// A helper's own copy of a project: a git worktree of everything as it is now, uncommitted work included, on no
// branch. Nothing is committed to the project's own branches, and no git hooks run for these copies.
import { copyFile, lstat, mkdir, mkdtemp, readlink, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { git } from "./git.mjs";

// Commits made here are bookkeeping that never reaches a branch, so they don't carry the person's name.
const AS_BLOODROAM = { GIT_AUTHOR_NAME: "Bloodroam", GIT_AUTHOR_EMAIL: "bloodroam@localhost", GIT_COMMITTER_NAME: "Bloodroam", GIT_COMMITTER_EMAIL: "bloodroam@localhost" };
const refOf = (id) => `refs/bloodroam/${id}`;
const exists = (path) => lstat(path).then(() => true, () => false);
const line = async (...args) => (await git(...args)).trim();

export async function repoOf(cwd) {
  try {
    const [top, prefix] = (await git(cwd, ["rev-parse", "--show-toplevel", "--show-prefix"])).split("\n");
    return { top, prefix: prefix ?? "" };
  } catch (err) {
    if (/not a git repository|ENOENT/.test(err.message)) return undefined;
    throw err;
  }
}

/** The links to installed packages that `createCopy()` made in a copy. */
async function madeLinks(top) {
  const own = await repoOf(top);
  const found = [];
  for (const path of new Set(["node_modules", join(own.prefix, "node_modules")])) {
    const target = await readlink(join(top, path)).catch(() => undefined);
    if (target?.startsWith("/")) found.push(path);
  }
  return found;
}

/** Everything in a worktree that git doesn't ignore, as a tree, without touching its index. */
async function snapshot(top, leaveOut = []) {
  const dir = await mkdtemp(join(tmpdir(), "bloodroam-index-"));
  const env = { GIT_INDEX_FILE: join(dir, "index") };
  try {
    // Starting from the real index lets git skip files that haven't changed.
    await copyFile(await line(top, ["rev-parse", "--path-format=absolute", "--git-path", "index"]), env.GIT_INDEX_FILE).catch(() => {});
    await git(top, ["add", "-A", "--", "."], { env, timeout: 120_000 });
    if (leaveOut.length) await git(top, ["rm", "-q", "--cached", "--ignore-unmatch", "--", ...leaveOut], { env });
    return await line(top, ["write-tree"], { env });
  } finally { await rm(dir, { recursive: true, force: true }); }
}

/** Makes `dir` a copy of the project `cwd` is in, and returns the matching folder in it. Safe to repeat. */
export async function createCopy({ cwd, dir, id }) {
  const { top, prefix } = await repoOf(cwd);
  if (await exists(dir)) {
    await git(dir, ["rev-parse", "HEAD"]);
    return join(dir, prefix);
  }
  const head = await line(top, ["rev-parse", "--verify", "-q", "HEAD"], { ok: [0, 1] });
  const tree = await snapshot(top);
  const start = await line(top, ["commit-tree", tree, ...(head ? ["-p", head] : []), "-m", "Bloodroam: where a helper started"], { env: AS_BLOODROAM });
  await git(top, ["update-ref", refOf(id), start]);
  await mkdir(dirname(dir), { recursive: true });
  await git(top, ["worktree", "prune"]);
  await git(top, ["-c", "core.hooksPath=/dev/null", "worktree", "add", "-q", "--detach", dir, start], { timeout: 120_000 });
  // Installed packages aren't in git, and most projects can't run their tests without them.
  for (const path of new Set(["node_modules", join(prefix, "node_modules")])) {
    if ((await exists(join(top, path))) && !(await exists(join(dir, path)))) await symlink(join(top, path), join(dir, path));
  }
  return join(dir, prefix);
}

async function work(dir, id) {
  const { top } = await repoOf(dir);
  const base = await line(top, ["rev-parse", "--verify", refOf(id)]);
  return { top, base, tree: await snapshot(top, await madeLinks(top)) };
}

const PLAIN = ["--no-color", "--no-renames", "--no-ext-diff", "--no-textconv"];

/** What a helper has changed since its work was last brought in. */
export async function copyDiff({ dir, id, path }) {
  const { top, base, tree } = await work(dir, id);
  const only = path ? ["--", path] : [];
  return {
    files: (await git(top, ["diff", "--name-only", "-z", "--no-renames", base, tree])).split("\0").filter(Boolean),
    diff: await git(top, ["diff", ...PLAIN, base, tree, ...only]),
  };
}

/**
 * Applies a helper's changes to the project as uncommitted work: all of them, or none when any of them doesn't fit.
 * Returns the changed files relative to `cwd`.
 */
export async function bringIn({ cwd, dir, id }) {
  const { top, prefix } = await repoOf(cwd);
  const { top: copy, base, tree } = await work(dir, id);
  const files = (await git(copy, ["diff", "--name-only", "-z", "--no-renames", base, tree])).split("\0").filter(Boolean);
  if (!files.length) return { files: [] };
  // Bytes, not text: files can be in any encoding.
  const patch = await git(copy, ["diff", "--binary", ...PLAIN, base, tree], { buffer: true });
  const apply = (...args) => git(top, ["apply", "--whitespace=nowarn", ...args, "-"], { input: patch });
  try {
    await apply("--check");
    await apply();
  } catch (err) {
    // A crash after applying and before noting it down below looks like this.
    const already = await apply("--check", "-R").then(() => true, () => false);
    if (!already) {
      const where = [...new Set([...err.message.matchAll(/^error: (?:patch failed: )?(.+?):/gm)].map((m) => m[1]))];
      throw new Error(`Nothing was brought in, because these files changed in the project meanwhile: ${where.join(", ") || err.message}`);
    }
  }
  const next = await line(copy, ["commit-tree", tree, "-p", base, "-m", "Bloodroam: brought in"], { env: AS_BLOODROAM });
  await git(copy, ["update-ref", refOf(id), next]);
  // So the helper's own list of changes starts over too, unless it has made commits of its own.
  if ((await line(copy, ["rev-parse", "HEAD"])) === base) await git(copy, ["reset", "-q", "--mixed", next]);
  return { files: files.map((f) => (prefix && f.startsWith(prefix) ? f.slice(prefix.length) : f)) };
}

/** Forgets copies of this session's helpers whose folder is gone. */
export async function tidy({ cwd, root, session }) {
  const repo = await repoOf(cwd);
  if (!repo) return;
  const refs = (await git(repo.top, ["for-each-ref", "--format=%(refname)", "refs/bloodroam/"])).split("\n").filter(Boolean);
  for (const ref of refs) {
    const id = ref.slice("refs/bloodroam/".length);
    if (id.startsWith(`${session}_h`) && !(await exists(join(root, id)))) await git(repo.top, ["update-ref", "-d", ref]);
  }
}
