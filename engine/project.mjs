// Per-project harness settings stored in Bloodroam's own `.bloodroam/projects.json` (never in the user's repo):
// - checks: shell commands run automatically when Pi finishes a turn
// - memory: short project notes Pi reads on every turn and can update
// - scoutModel / reviewModel: optional "provider/id" overrides for scouts and the reviewer
// - budgetUsd: optional per-session spending cap in USD (0 = no limit)
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { defineExtension, defineTool, section } from "@earendil-works/pi-durable";
import { obj, opt, str } from "@earendil-works/pi-schema";

const MAX_MEMORY = 16_000;
const MAX_CHECK_OUTPUT = 8_000;
const CHECK_TIMEOUT_MS = 90_000;

export const EMPTY_PROJECT = {
  checks: [],
  memory: "",
  shortcuts: [],
  scoutModel: "",
  reviewModel: "",
  budgetUsd: 0,
};

function sanitize(raw = {}) {
  const checks = Array.isArray(raw.checks)
    ? raw.checks
      .filter((c) => c && typeof c.command === "string" && c.command.trim())
      .slice(0, 12)
      .map((c) => ({
        name: String(c.name || c.command).trim().slice(0, 80),
        command: c.command.trim().slice(0, 500),
      }))
    : [];
  const memory = typeof raw.memory === "string" ? raw.memory.slice(0, MAX_MEMORY) : "";
  const shortcuts = Array.isArray(raw.shortcuts)
    ? raw.shortcuts
      .filter((s) => s && typeof s.name === "string" && typeof s.prompt === "string" && s.name.trim() && s.prompt.trim())
      .slice(0, 24)
      .map((s) => ({
        name: s.name.trim().replace(/^\/+/, "").replace(/\s+/g, "-").slice(0, 40),
        prompt: s.prompt.trim().slice(0, 4000),
      }))
      .filter((s) => s.name)
    : [];
  const scoutModel = typeof raw.scoutModel === "string" ? raw.scoutModel.trim().slice(0, 120) : "";
  const reviewModel = typeof raw.reviewModel === "string" ? raw.reviewModel.trim().slice(0, 120) : "";
  const budget = Number(raw.budgetUsd);
  const budgetUsd = Number.isFinite(budget) && budget > 0 ? Math.round(budget * 100) / 100 : 0;
  return { checks, memory, shortcuts, scoutModel, reviewModel, budgetUsd };
}

/** Reads and writes per-project settings for `cwd` inside `rootDir` (typically `.bloodroam`). */
export function createProjectStore({ rootDir, cwd, emit }) {
  const file = join(rootDir, "projects.json");
  const readAll = () => {
    try { return JSON.parse(readFileSync(file, "utf8")); } catch { return {}; }
  };
  const get = () => sanitize(readAll()[cwd]);
  const save = (patch) => {
    mkdirSync(dirname(file), { recursive: true });
    const all = readAll();
    const next = sanitize({ ...sanitize(all[cwd]), ...patch });
    all[cwd] = next;
    const tmp = `${file}.${process.pid}.${Date.now()}`;
    writeFileSync(tmp, JSON.stringify(all, null, 2));
    renameSync(tmp, file);
    emit?.({ type: "project_settings", settings: next });
    return next;
  };

  const memoryExtension = defineExtension({
    name: "project-memory",
    sections: [
      section("project_memory", () => {
        const mem = get().memory.trim();
        return mem
          ? `# Project memory\n\nNotes kept across sessions for this project (you can update them with save_project_memory when you learn a durable build/test/architecture fact):\n\n${mem}`
          : "# Project memory\n\nNo project notes saved yet. When you discover a durable project quirk, test command, or convention worth remembering for future sessions, record it briefly with `save_project_memory`.";
      }),
    ],
    tools: [
      defineTool({
        name: "save_project_memory",
        description: "Save a short, durable note about this project (e.g. how tests/builds run, environment quirks, key conventions) so future sessions remember it. Keep notes concise.",
        parameters: obj({
          note: str({ description: "The note to append, or the full replacement memory when mode is 'replace'" }),
          mode: opt(str({ description: "'append' (default) to add a bullet/note, or 'replace' to rewrite the whole memory" })),
        }),
        execute: async (args) => {
          const cur = get().memory.trim();
          const note = args.note.trim();
          if (!note) return { output: [{ type: "text", text: "Nothing saved (note was empty)." }] };
          const next = args.mode === "replace" ? note : (cur ? `${cur}\n- ${note.replace(/^[-*]\s*/, "")}` : `- ${note.replace(/^[-*]\s*/, "")}`);
          save({ memory: next });
          return { output: [{ type: "text", text: "Saved to project memory." }] };
        },
      }),
    ],
  });

  return { get, save, memoryExtension };
}

/** Runs one shell check in `cwd` and returns `{ name, command, ok, code, durationMs, output }`. */
export function runOneCheck(cwd, check) {
  return new Promise((resolve) => {
    const started = Date.now();
    execFile("/bin/sh", ["-lc", check.command], {
      cwd,
      timeout: CHECK_TIMEOUT_MS,
      maxBuffer: 1024 * 1024,
      env: { ...process.env, CI: "true" },
    }, (err, stdout, stderr) => {
      const combined = [stdout, stderr].filter(Boolean).join("\n").trim();
      const output = combined.length > MAX_CHECK_OUTPUT
        ? `…[truncated]\n${combined.slice(-MAX_CHECK_OUTPUT)}`
        : combined;
      const code = err ? (typeof err.code === "number" ? err.code : 1) : 0;
      const timedOut = Boolean(err?.killed);
      resolve({
        name: check.name,
        command: check.command,
        ok: !err,
        code,
        durationMs: Date.now() - started,
        output: timedOut ? `${output}\n[timed out after ${CHECK_TIMEOUT_MS / 1000}s]`.trim() : output,
      });
    });
  });
}

/** Inspects `cwd` for common project files and returns 1-click check presets. */
export function detectSuggestedChecks(cwd) {
  const out = [];
  const has = (name) => existsSync(join(cwd, name));
  if (has("package.blood")) {
    out.push({ name: "Blood check", command: "blood check" });
    out.push({ name: "Blood tests", command: "blood test" });
  }
  if (has("package.json")) {
    try {
      const pkg = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8"));
      const scripts = pkg.scripts ?? {};
      for (const [key, label] of [["typecheck", "Typecheck"], ["lint", "Lint"], ["test", "Tests"], ["build", "Build"]]) {
        if (typeof scripts[key] === "string" && scripts[key].trim()) out.push({ name: label, command: `npm run ${key}` });
      }
    } catch {}
  }
  if (has("Cargo.toml")) {
    out.push({ name: "Cargo check", command: "cargo check" });
    out.push({ name: "Cargo test", command: "cargo test" });
  }
  if (has("go.mod")) out.push({ name: "Go test", command: "go test ./..." });
  if (has("pyproject.toml") || has("pytest.ini")) out.push({ name: "Pytest", command: "pytest" });
  return out;
}

/** Runs all configured checks sequentially, calling `onProgress` as each starts/finishes. */
export async function runChecks(cwd, checks, onProgress) {
  const results = [];
  for (const check of checks) {
    onProgress?.({ status: "running", current: check.name, results: [...results] });
    const res = await runOneCheck(cwd, check);
    results.push(res);
  }
  const ok = results.every((r) => r.ok);
  onProgress?.({ status: ok ? "passed" : "failed", results });
  return { ok, results };
}
