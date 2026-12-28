// Remembers how a project's files looked before and after each run, so a run's changes can be taken back. The copies live
// in Bloodroam's own folder, not in the project's git repository, and nothing in the repository changes.
import { copyFile, lstat, mkdir, mkdtemp, rm, rmdir, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { repoOf } from "./copies.mjs";
import { git } from "./git.mjs";

const MAX_NEW_FILE = 2 * 1024 * 1024;
const line = async (...args) => (await git(...args)).trim();
const list = (text) => text.split("\0").filter(Boolean);

/** `store` is the folder for one session's copies. */
export function createUndo({ cwd, store }) {
  const objects = join(store, "objects");
  let found;
  async function repo() {
    found ??= (async () => {
      const at = await repoOf(cwd);
      if (!at) return undefined;
      await mkdir(objects, { recursive: true });
      const theirs = await line(at.top, ["rev-parse", "--path-format=absolute", "--git-path", "objects"]);
      // New copies go to our folder; what the repository already has is read from there.
      return { top: at.top, env: { GIT_OBJECT_DIRECTORY: objects, GIT_ALTERNATE_OBJECT_DIRECTORIES: theirs } };
    })();
    return found;
  }
  async function withIndex(run) {
    const { top, env } = await repo();
    const dir = await mkdtemp(join(tmpdir(), "bloodroam-undo-"));
    try { return await run(top, { ...env, GIT_INDEX_FILE: join(dir, "index") }); } finally { await rm(dir, { recursive: true, force: true }); }
  }

  /** The files as they are now, or undefined when that can't be kept (no git, or too slow). */
  async function take() {
    if (!(await repo())) return undefined;
    return withIndex(async (top, env) => {
      await copyFile(await line(top, ["rev-parse", "--path-format=absolute", "--git-path", "index"]), env.GIT_INDEX_FILE).catch(() => {});
      await git(top, ["add", "-u", "--", "."], { env, timeout: 20_000 });
      const added = [];
      for (const path of list(await git(top, ["ls-files", "-o", "--exclude-standard", "-z"], { env, timeout: 20_000 }))) {
        const info = await lstat(join(top, path)).catch(() => undefined);
        if (info && !info.isDirectory() && info.size <= MAX_NEW_FILE) added.push(path);
      }
      if (added.length) await git(top, ["add", "--ignore-errors", "--pathspec-from-file=-", "--pathspec-file-nul"], { env, input: added.join("\0"), timeout: 20_000, ok: [0, 1] });
      return line(top, ["write-tree"], { env });
    });
  }

  const changed = async (a, b) => {
    if (a === b) return [];
    const { top, env } = await repo();
    return list(await git(top, ["diff", "--name-only", "-z", "--no-renames", "--no-ext-diff", a, b], { env }));
  };

  /**
   * What undoing these runs means for files. `runs` are `{ before, after }` in order. Each file goes back to how it was
   * before the first of them that changed it; `edited` are the ones that changed again after Pi was done.
   */
  async function plan(runs) {
    const now = await take();
    const back = new Map();
    const last = new Map();
    for (const run of runs) {
      const after = run.after ?? now;
      for (const path of await changed(run.before, after)) {
        if (!back.has(path)) back.set(path, run.before);
        last.set(path, after);
      }
    }
    const edited = new Set();
    for (const tree of new Set(last.values())) for (const path of await changed(tree, now)) if (last.get(path) === tree) edited.add(path);
    // Files that already are as they were need nothing.
    const files = [];
    for (const tree of new Set(back.values())) {
      const differs = new Set(await changed(tree, now));
      for (const [path, from] of back) if (from === tree && differs.has(path)) files.push({ path, tree, edited: edited.has(path) });
    }
    return { now, files: files.sort((a, b) => a.path.localeCompare(b.path)) };
  }

  /** Puts files back: each `{ path, tree }` to how it is in that tree, or away when it isn't there. */
  async function restore(files) {
    const byTree = Map.groupBy(files, (f) => f.tree);
    for (const [tree, some] of byTree) {
      await withIndex(async (top, env) => {
        await git(top, ["read-tree", tree], { env });
        const there = new Set(list(await git(top, ["ls-files", "-z"], { env, timeout: 20_000 })));
        const write = some.filter((f) => there.has(f.path));
        for (const f of some) {
          if (there.has(f.path)) continue;
          await unlink(join(top, f.path)).catch((err) => { if (err.code !== "ENOENT") throw err; });
          // Folders that only held this file go too.
          for (let dir = dirname(f.path); dir !== "."; dir = dirname(dir)) if (!(await rmdir(join(top, dir)).then(() => true, () => false))) break;
        }
        if (write.length) await git(top, ["checkout-index", "-f", "-z", "--stdin"], { env, input: write.map((f) => f.path).join("\0") });
      });
    }
  }
  return { available: async () => Boolean(await repo()), take, plan, restore };
}
