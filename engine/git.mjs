// What changed in a session's folder, and committing it. Paths are relative to that folder.
import { execFile } from "node:child_process";
import { copyFile, open, stat, utimes } from "node:fs/promises";
import { join } from "node:path";

const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const MAX_DIFF = 400_000;

/** Runs git in `cwd` and returns what it prints. `input` goes to its stdin; `buffer` returns bytes. */
export function git(cwd, args, { ok = [0], timeout = 15_000, env: extra, input, buffer = false } = {}) {
  // Nothing here may wait for a person, and a path is always a path, never a pattern.
  const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_EDITOR: "true", GIT_LITERAL_PATHSPECS: "1", GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C", ...extra };
  return new Promise((resolve, reject) => {
    const child = execFile("git", ["-c", "core.fsmonitor=false", "-c", "core.quotePath=false", ...args], { cwd, env, timeout, maxBuffer: 256 * 1024 * 1024, encoding: buffer ? "buffer" : "utf8" }, (err, stdout, stderr) => {
      if (!err || ok.includes(err.code)) resolve(stdout);
      else if (err.killed) reject(new Error("Git took too long and was stopped."));
      else reject(new Error(String(stderr).trim() || String(stdout).trim() || err.message));
    });
    // Git can finish without reading everything; its exit code is what counts.
    child.stdin?.on("error", () => {}).end(input);
  });
}

/**
 * Copies the index of a repository to `to`, so git can skip files that haven't changed. The copy keeps the
 * time of the real one: git needs it to see an edit that was made in the same second as the last `git add`.
 */
export async function copyIndex(top, to) {
  const from = (await git(top, ["rev-parse", "--path-format=absolute", "--git-path", "index"])).trim();
  try {
    const { mtimeMs } = await stat(from);
    await copyFile(from, to);
    await utimes(to, Math.floor(mtimeMs) / 1000, Math.floor(mtimeMs) / 1000);
  } catch { /* A new repository has none yet. */ }
}

async function countLines(path) {
  const info = await stat(path);
  if (!info.isFile() || info.size > 1_000_000) return null;
  const file = await open(path);
  try {
    const text = await file.readFile();
    if (text.includes(0)) return null;
    let n = 0;
    for (const byte of text) if (byte === 10) n++;
    return text.length && text.at(-1) !== 10 ? n + 1 : n;
  } finally { await file.close(); }
}

const base = async (cwd) => ((await git(cwd, ["rev-parse", "--verify", "-q", "HEAD"], { ok: [0, 1] })).trim() ? "HEAD" : EMPTY_TREE);

/** Uncommitted changes below `cwd`, or `{ repo: false }` outside a git repository. */
export async function changes(cwd) {
  let prefix;
  try { prefix = (await git(cwd, ["rev-parse", "--show-prefix"])).replace(/\n$/, ""); } catch (err) {
    if (/not a git repository|ENOENT/.test(err.message)) return { repo: false, files: [] };
    throw err;
  }
  const from = await base(cwd);
  const [status, numbers, branch] = await Promise.all([
    git(cwd, ["-c", "status.renames=false", "status", "--porcelain=v1", "-z", "--untracked-files=all", "--", "."]),
    git(cwd, ["diff", "--numstat", "-z", "--no-renames", "--relative", "--no-ext-diff", from, "--", "."]),
    git(cwd, ["branch", "--show-current"]),
  ]);
  const lines = new Map(numbers.split("\0").filter(Boolean).map((row) => {
    const [add, del, ...path] = row.split("\t");
    return [path.join("\t"), add === "-" ? null : { add: +add, del: +del }];
  }));
  const files = await Promise.all(status.split("\0").filter(Boolean).map(async (row) => {
    const code = row.slice(0, 2);
    const path = row.slice(3).slice(prefix.length);
    if (code === "??") {
      const add = await countLines(join(cwd, path)).catch(() => null);
      return { path, status: "new", add, del: add === null ? null : 0 };
    }
    const kind = /U|AA|DD/.test(code) ? "conflict" : code.includes("D") ? "deleted" : code.includes("A") ? "new" : "changed";
    const n = lines.get(path);
    return { path, status: kind, add: n?.add ?? null, del: n?.del ?? null };
  }));
  return { repo: true, branch: branch.trim(), files: files.filter((f) => f.path && !f.path.endsWith("/")).sort((a, b) => a.path.localeCompare(b.path)) };
}

async function pick(cwd, paths) {
  const { files } = await changes(cwd);
  const byPath = new Map(files.map((f) => [f.path, f]));
  const missing = paths.find((p) => !byPath.has(p));
  if (missing !== undefined) throw new Error(`${missing} has no uncommitted changes any more.`);
  return paths.map((p) => byPath.get(p));
}

/** The unified diff of one changed file. */
export async function diff(cwd, path) {
  const [file] = await pick(cwd, [path]);
  const tracked = (await git(cwd, ["ls-files", "-z", "--", path])).length > 0 || file.status === "deleted";
  const text = tracked
    ? await git(cwd, ["diff", "--no-color", "--no-renames", "--no-ext-diff", "--no-textconv", await base(cwd), "--", path])
    : await git(cwd, ["diff", "--no-color", "--no-index", "--no-ext-diff", "--no-textconv", "--", "/dev/null", path], { ok: [0, 1] });
  return { path, diff: text.slice(0, MAX_DIFF), cut: text.length > MAX_DIFF };
}

/** Commits exactly these files, leaving anything else that is staged as it was. Git hooks run as usual. */
export async function commit(cwd, message, paths) {
  if (!message?.trim()) throw new Error("Write a commit message first.");
  if (!paths?.length) throw new Error("Choose at least one file to commit.");
  const files = await pick(cwd, paths);
  if (files.some((f) => f.status === "conflict")) throw new Error("Resolve the merge conflicts first.");
  await git(cwd, ["add", "-A", "--", ...paths]);
  await git(cwd, ["commit", "-q", "-m", message.trim(), "--only", "--", ...paths], { timeout: 120_000 });
  return { commit: (await git(cwd, ["rev-parse", "--short", "HEAD"])).trim() };
}
