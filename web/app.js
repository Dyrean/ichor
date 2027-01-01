import { modelLabel, catalogKey, catalogModels, acceptsModelId, validModelId, resolveModel } from "/models.js";
import { conversationTimeline } from "/timeline.js";
import { activityName, extractToolPath, fold, parseInlineScript, sameOutput, summarizeToolArg } from "/activity.js";
import { modelRate, priceLabel } from "/pricing.js";
import { quotaNotice, snoozeActive, canSettle, isSettled, sidebarGroups, homeGroups } from "/snooze.js";
import { face } from "/faces.js";
import { esc, markdown, useHighlighter } from "/markdown.js";
import { githubPage } from "/github.js";
import * as picker from "/picker.js";
import { count as tokens, dollars as money, usagePage } from "/usage.js";
import { codeColors, KINDS_OF_CODE, themeId, themeInFile, themesInVsix } from "/vscode-theme.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};

// ---- Server ---------------------------------------------------------------------------------

// Sign-in links carry their key after the #, which browsers never send to a server or a log.
const given = /[#?&](token|join)=([\w-]+)/.exec(location.href);
if (given) history.replaceState(null, "", location.pathname + (location.hash.startsWith("#/") ? location.hash : ""));
let token = given?.[1] === "token" ? given[2] : localStorage.getItem("ichor_token");
if (token) localStorage.setItem("ichor_token", token);
function signOut() {
  localStorage.removeItem("ichor_token");
  location.reload();
}

async function api(path, { method = "GET", body, text } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body && { "Content-Type": "application/json" }) },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error("Can't reach the Ichor server. Is it still running?");
  }
  const raw = await res.text();
  if (!res.ok) {
    let message = raw || res.statusText;
    try { const j = JSON.parse(raw); message = j.message ?? j.error?.message ?? message; } catch {}
    throw Object.assign(new Error(message.replace(/^(bad request|not found|forbidden|storage error|unauthorized): /, "")), { status: res.status });
  }
  return text || !raw ? raw : JSON.parse(raw);
}

const TOAST_ICONS = {
  error: '<svg class="sign" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M8 5v3.5M8 11h.01"/></svg>',
  ok: '<svg class="sign" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M5.5 8.2l1.7 1.7 3.5-3.8"/></svg>',
  info: '<svg class="sign" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M8 7.5v3.5M8 5h.01"/></svg>',
};
function toast(message, tone) {
  const text = String(message ?? "").trim();
  if (!text) return;
  const kind = tone ?? (/^(copied|saved|switched|captured|screenshot|archived|created|done)/i.test(text) ? "ok" : "info");
  const host = $("toasts");
  for (const existing of host.querySelectorAll(".toast")) {
    if (existing.dataset.msg === text) existing.remove();
  }
  while (host.children.length >= 4) host.firstElementChild.remove();
  let timer = null;
  let left = kind === "error" ? 6500 : 4200;
  let started = Date.now();
  const dismiss = () => {
    clearTimeout(timer);
    if (t.classList.contains("out")) return;
    t.classList.add("out");
    setTimeout(() => t.remove(), 180);
  };
  const arm = () => { started = Date.now(); timer = setTimeout(dismiss, left); };
  const pause = () => { clearTimeout(timer); left = Math.max(1200, left - (Date.now() - started)); };
  const close = el("button", { type: "button", className: "toast-x", ariaLabel: "Dismiss", textContent: "×", onclick: dismiss });
  const t = el("div", { className: `toast ${kind}`, role: kind === "error" ? "alert" : "status" },
    el("span", { className: "toast-i", innerHTML: TOAST_ICONS[kind] ?? TOAST_ICONS.info }),
    el("span", { className: "toast-m", textContent: text }),
    close);
  t.dataset.msg = text;
  t.onmouseenter = pause;
  t.onmouseleave = arm;
  host.append(t);
  arm();
}
const guard = (fn) => async (...args) => {
  try { return await fn(...args); } catch (err) { toast(err.message || String(err), "error"); }
};

// ---- Themes: files in themes/, or the built-in one that follows the system ----------------------

const COLORS = { bg: "bg", panel: "panel", raised: "raise", text: "fg", muted: "muted", line: "line", accent: "accent", onAccent: "on-accent", added: "add", addedText: "add-fg", removed: "del", removedText: "del-fg" };
const isColor = (c) => typeof c === "string" && /^(#[0-9a-f]{3,8}|(rgb|hsl|oklch|oklab)\([\d.,%/ a-z-]+\))$/i.test(c);
/** Shows a theme, or the built-in one for null or a theme that lacks colours: half a theme can hide text. */
function applyTheme(theme) {
  if (!Object.keys(COLORS).every((name) => isColor(theme?.colors?.[name]))) theme = null;
  const root = document.documentElement;
  for (const [name, css] of Object.entries(COLORS)) {
    const value = theme?.colors?.[name];
    if (isColor(value)) root.style.setProperty(`--${css}`, value); else root.style.removeProperty(`--${css}`);
  }
  root.style.colorScheme = ["light", "dark"].includes(theme?.scheme) ? theme.scheme : "";
  const code = codeColors(theme);
  for (const kind of KINDS_OF_CODE) if (code[kind]) root.style.setProperty(`--c-${kind}`, code[kind]); else root.style.removeProperty(`--c-${kind}`);
}
const themeNow = () => { try { return JSON.parse(localStorage.getItem("ichor_theme")); } catch { return null; } };
applyTheme(themeNow()?.theme);
function useTheme(one) {
  if (one) localStorage.setItem("ichor_theme", JSON.stringify(one)); else localStorage.removeItem("ichor_theme");
  applyTheme(one?.theme);
  syncFrameThemes();
}

// ---- Notifications, for when you look elsewhere ----

// Ichor's own app (app/) sets `ichorApp` and shows notifications itself.
const native = window.ichorApp;
const canNotify = () => "Notification" in window && (isSecureContext || Boolean(native));
const wantsNotes = () => canNotify() && Notification.permission === "granted" && localStorage.getItem("ichor_notify") === "on";
function tell(id, title, text) {
  if (!wantsNotes() || (!document.hidden && document.hasFocus() && view.kind === "chat" && view.id === id)) return;
  const n = new Notification(title, { body: text, tag: `ichor-${id}`, icon: "data:image/svg+xml," + encodeURIComponent(face(id, "asking").replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" ')) });
  n.onclick = () => { focus(); location.hash = `#/s/${id}`; n.close(); };
}

// ---- Syntax highlighting -----------------------------------------------------------------------

// The server does it (`src/highlight.blood`), and says only which kind each stretch of the text is.
const MAX_HIGHLIGHT = 200_000;
const KINDS = ["", "kw", "str", "com", "num", "type", "fn", "key", "sign", "add", "del", "hunk"];
const highlighted = new Map(); // what was asked => lines of HTML
let toColour = new Map();
/** Draws all code again, once more of it has colours. */
function recolor() {
  rendered = new WeakMap(); doneParts = new WeakMap();
  if (view.kind === "github") github.recolor();
  if (view.kind === "chat") { paint(); if (panel === "changes") drawChanges(); if (!$("file-view").hidden) openFile($("file-name").textContent).catch(() => {}); }
}
/** Asks for the colours of everything that was drawn since the last time. */
async function colour() {
  const asked = [...toColour];
  toColour = new Map();
  for (let i = 0; i < asked.length; i += 100) {
    const some = asked.slice(i, i + 100);
    const runs = await api("/api/highlight", { method: "POST", body: { items: some.map(([, item]) => item) } }).catch(() => []);
    some.forEach(([key, { code }], n) => highlighted.set(key, inColour(code, runs[n])));
  }
  for (const key of highlighted.keys()) { if (highlighted.size <= 5000) break; highlighted.delete(key); }
  recolor();
}
function inColour(code, runs) {
  if (!runs) return code.split("\n").map(esc);
  let html = "", at = 0;
  for (let i = 0; i < runs.length; i += 2) {
    const text = esc(code.slice(at, at += runs[i + 1])), kind = KINDS[runs[i]];
    html += kind ? `<span class="c-${kind}">${text}</span>` : text;
  }
  return html.split("\n");
}
/** The lines of `code` as HTML, coloured when `lang` (or the language of the file `path`) is known. */
function codeLines(code, { lang = "", path = "" }) {
  if (code.length > MAX_HIGHLIGHT || !(lang || path) || !code.trim()) return code.split("\n").map(esc);
  const key = `${lang || path.split("/").pop()}\n${code}`;
  const lines = highlighted.get(key);
  if (lines) return lines;
  if (!toColour.size) setTimeout(colour, 15);
  toColour.set(key, { code, lang, path });
  return code.split("\n").map(esc);
}
const codeHtml = (code, of) => codeLines(code, of).join("\n");
useHighlighter((code, lang) => codeHtml(code, { lang }));
/** Diff lines as HTML. `mark` is how many characters come before the code on each line. */
function diffLines(lines, path, mark = 1) {
  const code = codeLines(lines.map((l) => (l[0] === "@" ? "" : l.slice(mark))).join("\n"), { path });
  let oldLine = 0, newLine = 0;
  return lines.map((l, n) => {
    if (l[0] === "@") {
      const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)/.exec(l);
      if (m) { oldLine = Number(m[1]); newLine = Number(m[2]); }
      const ctx = m?.[3]?.trim() ?? "";
      return `<div class="h"><span class="h-range">${esc(m ? `-${m[1]} +${m[2]}` : l)}</span>${ctx ? `<span class="h-ctx">${esc(ctx)}</span>` : ""}</div>`;
    }
    const kind = l[0];
    const num = mark === 1 && (oldLine || newLine)
      ? `<span class="ln">${kind === "+" ? "" : oldLine++}</span><span class="ln">${kind === "-" ? "" : newLine++}</span>`
      : "";
    const sigil = mark === 1 ? `<span class="sg">${esc(kind || " ")}</span>` : esc(l.slice(0, mark));
    return `<div class="hl ${kind === "+" ? "a" : kind === "-" ? "d" : ""}">${num}${sigil}<span class="dc">${code[n] || " "}</span></div>`;
  }).join("");
}

function diffSplitLines(lines, path) {
  const code = codeLines(lines.map((l) => (l[0] === "@" ? "" : l.slice(1))).join("\n"), { path });
  let oldLine = 0, newLine = 0;
  const rows = [];
  const cell = (num, kind, html) => `<span class="sc ${kind}"><span class="ln">${num ?? ""}</span><span class="sg">${kind === "a" ? "+" : kind === "d" ? "-" : " "}</span><span class="sc-code">${html ?? " "}</span></span>`;
  for (let i = 0; i < lines.length;) {
    const l = lines[i];
    if (l[0] === "@") {
      const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)/.exec(l);
      if (m) { oldLine = Number(m[1]); newLine = Number(m[2]); }
      const ctx = m?.[3]?.trim() ?? "";
      rows.push(`<div class="h"><span class="h-range">${esc(m ? `-${m[1]} +${m[2]}` : l)}</span>${ctx ? `<span class="h-ctx">${esc(ctx)}</span>` : ""}</div>`);
      i++;
      continue;
    }
    if (l[0] === "-" || l[0] === "+") {
      const dels = [], adds = [];
      while (i < lines.length && lines[i][0] === "-") { dels.push([oldLine++, code[i] || " "]); i++; }
      while (i < lines.length && lines[i][0] === "+") { adds.push([newLine++, code[i] || " "]); i++; }
      const len = Math.max(dels.length, adds.length);
      for (let k = 0; k < len; k++) {
        const d = dels[k], a = adds[k];
        rows.push(`<div class="sr">${d ? cell(d[0], "d", d[1]) : cell("", "e", "")}${a ? cell(a[0], "a", a[1]) : cell("", "e", "")}</div>`);
      }
      continue;
    }
    rows.push(`<div class="sr">${cell(oldLine++, "", code[i] || " ")}${cell(newLine++, "", code[i] || " ")}</div>`);
    i++;
  }
  return rows.join("");
}

let me = null;
let sessions = [];
let harnesses = [];
const heldBack = new Set(); // plugins the person was told about
let plugins = [];
let pluginCommands = [];
const appNews = new Set(); // apps with something new in them
let apps = [];
let view = { kind: "home" };
const busy = new Set();
const store = new Map(); // session id -> what this browser knows about it

function session(id) {
  if (!store.has(id)) {
    store.set(id, { items: [], lastId: 0, results: new Map(), tools: new Map(), partial: null, syncing: null, draft: "", files: null, changes: null, picked: new Map(), question: null, asked: new Set(), permissions: new Map(), canRedo: false, notes: null, queue: [], reviewing: false, verdict: null, news: new Set(), doing: "", since: 0, pi: null, status: "", run: null, project: null, plan: { mode: false, plan: null }, usage: null, checks: null, artifacts: [], activeArtifact: null });
  }
  return store.get(id);
}
const canWrite = () => me && me.role !== "viewer";
const canDecide = () => ["owner", "editor"].includes(me?.role);
const meta = (id) => sessions.find((s) => s.id === id);
/** How a session is doing, as its face shows it. */
function mood(id) {
  const s = store.get(id);
  if (s?.question || s?.permissions.size) return "asking";
  if (busy.has(id)) return "working";
  if (["failed", "interrupted"].includes(meta(id)?.run_status)) return "failed";
  return view.kind === "chat" && view.id === id ? "awake" : "asleep";
}
const titleOf = (s) => s.title || "New thread";
const projectNames = new Map();
const folderName = (cwd) => projectNames.get(cwd) || (cwd ? cwd.split("/").filter(Boolean).pop() ?? "/" : "Ichor");
// A session that exists only in Pi's files: shown from there, and copied here by the first message.
/** The title of a thread that a tool call names, by ID or title. */
const threadNamed = (who) => (meta(who) ? titleOf(meta(who)) : who);
/** The threads that work for one: its crew, or those it started. */
const crewOf = (id) => sessions.filter((s) => s.parent_id === id);
/** The folder of a thread's project, also when it works in a copy of it. */
const projectOf = (s) => (ownCopy(s.id) && meta(s.parent_id)?.cwd) || s.cwd;
const ownCopy = (id) => /\/\.ichor\/worktrees\/[^/]+/.test(meta(id)?.cwd ?? "");
/** What a session wants from a person, in a few words, or "". */
function needs(id) {
  const s = store.get(id);
  if (s?.question) return s.question.title ?? "a question";
  const p = s?.permissions.values().next().value;
  const goals = meta(id)?.proposed;
  if (!p && goals) return goals === 1 ? "a goal to launch" : `${goals} goals to launch`;
  return p ? `may it ${{ bash: `run ${(p.args.command ?? "").replace(/^export GIT_EDITOR.*\n/, "").split("\n")[0]}`, edit: `edit ${p.args.path}`, write: `write ${p.args.path}` }[p.tool] ?? `use ${toolName(p.tool).replace(/^mcp__/, "").replace(/_+/g, " ")}`}?` : "";
}
const inPi = (id) => meta(id)?.source === "pi";
const readOnly = (id) => !canWrite() || Boolean(meta(id)?.folder_gone);
const expanded = new Set();
const SHOWN = 5;

async function loadSessions() {
  const before = new Map(sessions.map((s) => [s.id, s.harness]));
  sessions = await api("/api/sessions");
  for (const s of sessions) if (before.has(s.id) && before.get(s.id) !== s.harness && store.has(s.id)) meetAgent(s.id);
  drawSide();
  drawHeader();
  if (view.kind === "chat") draw(view.id); // it says which threads it waits for
}
/** Another agent took over a session, here or in another browser: what is known of the last one is out of date. */
function meetAgent(id) {
  const s = session(id);
  for (const [frame, of] of frames) if (of.session === id) frame.contentWindow?.postMessage({ ichor: "agent", name: agentName(id) }, "*");
  Object.assign(s, { choice: null, canRedo: false, pi: s.want ? { models: [], commands: [], context: null, cost: 0, budgetUsd: 0 } : null });
  showWanted(s);
  reread(id);
  if (view.kind === "chat" && view.id === id) sync(id).then(() => loadPi(id)).catch((err) => toast(err.message));
}
/** Shows the model picked for an agent that is still starting, which can't be told yet. */
function showWanted(s) {
  if (!s.want || !s.pi) return;
  if (!s.pi.models.some((m) => modelKey(m) === modelKey(s.want))) s.pi.models = [s.want, ...s.pi.models];
  Object.assign(s.pi, { model: s.want, level: s.want.level, levels: s.want.levels });
}
/** Sets that model once the agent has said which ones it has. */
async function setWanted(id, models) {
  const s = session(id), want = s.want;
  if (!want || want.harness !== (meta(id)?.harness || "pi")) return showWanted(s); // still the agent before it
  if (!models.length) return showWanted(s);
  s.want = null;
  if (!modelsFor(harnessInfo(want.harness), models).some((m) => modelKey(m) === modelKey(want))) return toast(`${harnessInfo(meta(id)?.harness).name} doesn't have ${want.name} any more, so it uses its own choice.`);
  await pi(id, "set_model", { provider: want.provider, modelId: want.id });
  if (want.level && want.levels.includes(want.level)) await pi(id, "set_thinking_level", { level: want.level });
}
async function loadApps() {
  [apps, plugins, pluginCommands] = await Promise.all([api("/api/plugins"), api("/api/plugins/all"), api("/api/plugin-commands")]);
  drawSide();
  if (view.kind === "app") openApp();
}

/** Forgets the messages this browser has, for when some went away or came back. */
function reread(id) {
  const s = session(id);
  Object.assign(s, { items: [], lastId: 0 });
  s.results.clear();
  if (view.id === id) shown = null;
}
// Every message is committed by the server before it announces it, so new rows are always fetched
// rather than rebuilt from the stream. Overlapping calls share one follow-up fetch.
function sync(id) {
  const s = session(id);
  if (s.syncing) { s.again = true; return s.syncing; }
  s.syncing = (async () => {
    do {
      s.again = false;
      const [rows, queue] = await Promise.all([api(`/api/sessions/${id}/messages?after=${s.lastId}`), api(`/api/sessions/${id}/queue`)]);
      s.queue = queue;
      for (const row of rows) {
        s.lastId = row.id;
        const item = { row };
        if (row.author_kind === "pi") {
          item.msg = JSON.parse(row.body).message;
          if (item.msg.role === "toolResult") {
            s.results.set(item.msg.toolCallId, item.msg);
            s.tools.delete(item.msg.toolCallId);
          } else if (item.msg.role === "assistant") {
            s.partial = null;
          }
        }
        const msg = item.msg;
        const error = row.author_kind === "error" || msg?.stopReason === "error";
        const text = msg?.role === "assistant" ? msg.errorMessage || textOf(msg) : ["agent", "error"].includes(row.author_kind) ? row.body : "";
        item.quota = quotaNotice(text, row.created_at, error);
        s.items.push(item);
      }
    } while (s.again);
    if (view.id === id) drawQueue();
  })().finally(() => { s.syncing = null; draw(id); if (view.kind === "chat" && view.id === id && !busy.has(id)) loadSuggestion(id); });
  return s.syncing;
}

async function loadRun(id) {
  const runs = await api("/api/runs");
  session(id).run = runs.find((r) => r.session_id === id) ?? null;
  draw(id);
}

// ---- Pi commands: sent over HTTP, answered on the event stream ---------------------------------

const waiting = new Map();
const pi = (id, type, args = {}, ms = 20000) => answered((key) => api(`/api/sessions/${id}/command`, { method: "POST", body: { id: key, type, ...args } }), ms, "The agent didn't answer in time.");
const askGitHub = (question) => answered((key) => api("/api/github", { method: "POST", body: { ...question, id: key } }), 100000, "GitHub didn't answer in time.");
/** Sends something under a key of its own, and waits for the event that answers it. */
async function answered(send, ms, late) {
  const key = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
  const reply = new Promise((resolve, reject) => {
    waiting.set(key, { resolve, reject });
    setTimeout(() => { if (waiting.delete(key)) reject(new Error(late)); }, ms);
  });
  reply.catch(() => {});
  try {
    await send(key);
  } catch (err) {
    waiting.delete(key);
    throw err;
  }
  return reply;
}

/** The models of a session again, after someone's computer came or went. */
async function loadModels(id) {
  // An agent only knows its model once it has started, which is when this runs.
  const [{ models }, state] = await Promise.all([pi(id, "get_available_models"), pi(id, "get_state")]);
  const p = session(id).pi;
  Object.assign(p, { models }, state?.model && { model: state.model, level: state.thinkingLevel });
  keepModels(p, id);
  p.levels = levelsOf(p);
  await setWanted(id, models);
  drawBar();
  picker.refresh();
}
const mineKey = (id) => `ichor_mine_${id}`;
/** Makes sure the model shown is one this person may use: what they chose here, else one that is theirs to spend. */
function keepModels(p, id = view.id) {
  let mine;
  try { mine = JSON.parse(localStorage.getItem(mineKey(id))); } catch {}
  const choices = modelsFor(harnessInfo(meta(id)?.harness), p.models);
  const find = (m) => choices.find((x) => modelKey(x) === modelKey(m));
  const now = find(p.model);
  p.foreign = Boolean(p.model) && !now; // someone else's answered last
  if (now) return;
  const own = find(mine?.model) ?? choices.find((m) => m.agentDefault) ?? p.models[0];
  p.model = own;
  p.level = own && (own.levels.includes(mine?.level) ? mine.level : own.levels.includes("medium") ? "medium" : own.levels.at(-1));
}
async function loadPi(id) {
  if (readOnly(id)) return;
  const s = session(id);
  const [state, models, commands, stats] = await Promise.all([
    pi(id, "get_state"), pi(id, "get_available_models"), pi(id, "get_commands"), pi(id, "get_session_stats"),
  ]);
  const usable = models.models;
  s.capabilities = state.capabilities ?? null;
  s.pi = { model: state.model, level: state.thinkingLevel, ...s.choice, models: usable, commands: commands.commands, context: stats.contextUsage, cost: stats.cost, budgetUsd: stats.budgetUsd ?? 0 };
  if (state.project) s.project = state.project;
  if (state.plan) s.plan = state.plan;
  if (state.checks !== undefined) s.checks = state.checks;
  if (Array.isArray(state.artifacts)) { s.artifacts = state.artifacts; s.activeArtifact ??= s.artifacts.at(-1)?.id ?? null; }
  keepModels(s.pi, id);
  s.pi.levels = levelsOf(s.pi);
  await setWanted(id, usable);
  drawBar();
  drawHeader();
  if (view.kind === "chat" && view.id === id) { drawPlan(id); drawChecks(id); if (panel === "artifacts") drawArtifacts(id); }
  for (const q of state.questions) askUser(id, q).catch((err) => toast(err.message));
  await loadChanges(id);
}
function takeState(id, state) {
  const s = session(id);
  s.permissions = new Map(state.permissions.map((p) => [p.id, p]));
  s.canRedo = state.canRedo;
  s.reviewing = state.reviewing;
  if (state.project) s.project = state.project;
  if (state.plan) s.plan = state.plan;
  if (state.checks !== undefined) s.checks = state.checks;
  if (Array.isArray(state.artifacts)) { s.artifacts = state.artifacts; s.activeArtifact ??= s.artifacts.at(-1)?.id ?? null; }
  if (state.review) takeReview(id, state.review);
  drawSide();
  draw(id);
  if (view.kind === "chat" && view.id === id) { drawPlan(id); drawChecks(id); if (panel === "artifacts") drawArtifacts(id); }
}
const levelsOf = ({ models, model }) => models.find((m) => m.provider === model?.provider && m.id === model?.id)?.levels ?? [];

// ---- Event stream ---------------------------------------------------------------------------

const heard = {
  ready: guard(async (e) => {
    $("offline").hidden = true;
    busy.clear();
    for (const id of JSON.parse(e.data).busy) busy.add(id);
    for (const s of store.values()) { s.partial = null; s.tools.clear(); }
    if (busy.size) for (const r of await api("/api/runs")) if (r.status === "running") session(r.session_id).since = Date.parse(r.created_at);
    // Requests made while this browser was away.
    if (canWrite()) for (const id of busy) if (view.id !== id) pi(id, "get_state").then((state) => { for (const q of state.questions) askUser(id, q); }).catch(() => {});
    loadUpdate().catch(() => {});
    await Promise.all([loadSessions(), loadApps()]);
    if (view.kind === "github") github.back();
    if (view.kind === "chat") {
      const id = view.id;
      await Promise.all([sync(id), loadRun(id)]);
      await loadPi(id);
    }
  }),
  sync: guard(async (e) => {
    const { kind } = JSON.parse(e.data);
    if (kind === "device.joined") { if (me.role === "owner") toast("A new device signed in. See Settings."); }
    else if (kind === "providers.changed") await loadCatalog();
    else if (kind === "limits.changed") { await loadLimits(); if (view.kind === "usage") usage.limitsChanged(); }
    else if (kind === "update.changed") await loadUpdate();
    else if (kind === "prices.changed") {
      await loadPrices();
      if (view.kind === "chat") await loadUsage(view.id);
    }
    else if (kind === "history.changed") { if (view.kind === "usage") await usage.changed(); }
    else if (kind === "automations.changed") { if (view.kind === "automations") await loadAutomations(); }
    else if (kind === "models.changed") { me = await api("/api/me"); if (view.kind === "chat" && session(view.id).pi) await loadModels(view.id); drawBar(); picker.refresh(); }
    else if (kind.startsWith("object.")) { for (const [frame] of frames) if (frame.isConnected) frame.contentWindow?.postMessage({ ichor: "change" }, "*"); }
    else if (kind.startsWith("plugin.")) { await loadApps(); drawHeader(); if (view.kind === "plugins") drawExplore(); if (panelPlugin() && !plugins.some((p) => p.enabled && p.id === panelPlugin())) showPanel(null); }
    else {
      await loadSessions();
      if (view.kind === "chat" && ["message.created", "queue.changed"].includes(kind) && !sending) await sync(view.id);
      if (view.kind === "chat" && !meta(view.id)) location.hash = "#/";
      if (view.kind === "chat" && meta(view.id)?.is_lead) await loadGoals(view.id);
      if (view.kind === "automations") await loadAutomations();
    }
  }),
  pi: guard((e) => {
    const { session_id, event } = JSON.parse(e.data);
    return onPi(session_id, event);
  }),
  document: guard((e) => {
    const { session_id, plugin, name, version } = JSON.parse(e.data);
    for (const [frame, of] of frames) {
      if (!frame.isConnected) frames.delete(frame);
      else if (of.session === session_id && of.plugin.id === plugin) frame.contentWindow.postMessage({ ichor: "document", name, version }, "*");
    }
    if (view.kind === "chat" && view.id === session_id && panelPlugin() !== plugin && version) { session(session_id).news.add(plugin); drawHeader(); }
  }),
  notice: guard((e) => {
    const { session_id, title, text } = JSON.parse(e.data);
    tell(session_id, title, text);
    if (view.kind === "app" && view.id === "inbox") return;
    if (apps.some((a) => a.id === "inbox")) { appNews.add("inbox"); drawSide(); }
    if (!(view.kind === "chat" && view.id === session_id)) toast(title);
  }),
  signed_out: signOut,
};
const QUIET_MS = 50000; // the server says something every 20 seconds

/** Follows the event stream until it breaks. Not EventSource, which would need the key in the address. */
async function listen() {
  const stop = new AbortController();
  let quiet;
  const alive = () => { clearTimeout(quiet); quiet = setTimeout(() => stop.abort(), QUIET_MS); };
  alive();
  try {
    const res = await fetch("/api/stream", { headers: { Authorization: `Bearer ${token}` }, signal: stop.signal });
    if (res.status === 401) return signOut();
    if (!res.ok) return;
    let rest = "";
    for await (const text of textIn(res.body)) {
      alive();
      const frames = (rest + text).split(/\r?\n\r?\n/);
      rest = frames.pop();
      for (const frame of frames) {
        let event = "message";
        const data = [];
        for (const line of frame.split(/\r?\n/)) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
        }
        heard[event]?.({ data: data.join("\n") });
      }
    }
  } finally { clearTimeout(quiet); }
}
// Safari can't loop over a stream directly.
async function* textIn(stream) {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    yield value;
  }
}
async function connect() {
  for (;;) {
    await listen().catch(() => {});
    $("offline").hidden = false;
    await new Promise((again) => setTimeout(again, 1500));
  }
}

const textOf = (result) => (result?.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("\n");

async function onPi(id, ev) {
  if (ev.command === "github") {
    const w = waiting.get(ev.id);
    waiting.delete(ev.id);
    return ev.success ? w?.resolve(ev.data) : w?.reject(new Error(ev.error));
  }
  const s = session(id);
  switch (ev.type) {
    case "response": {
      const w = waiting.get(ev.id);
      waiting.delete(ev.id);
      // Taken in right here, in its place among the other events: a permission asked for a moment later must not be lost.
      if (w && ev.success && ev.command === "get_state") takeState(id, ev.data);
      if (w) ev.success ? w.resolve(ev.data) : w.reject(new Error(ev.error || "The agent refused that command."));
      if (ev.command === "prompt" && (!ev.success || ["handled", "finished"].includes(ev.data?.disposition))) await settled(id);
      return;
    }
    case "command_start": s.status = `Running ${ev.message.split(/\s/)[0]}…`; break;
    case "messages_changed":
    case "command_output":
      if (view.kind === "chat" && view.id === id) await sync(id);
      return;
    case "models_changed":
      if (view.kind === "chat" && view.id === id && s.pi) loadModels(id).catch(() => {});
      return;
    case "held_back":
      for (const title of ev.titles) if (!heldBack.has(title)) { heldBack.add(title); toast(`${title} changed since you approved it, so its code doesn't run. Update it in Settings.`); }
      return;
    case "permission_request":
      s.permissions.set(ev.request.id, ev.request);
      if (meta(id)) tell(id, `${titleOf(meta(id))} needs you`, needs(id));
      drawSide(); drawHeader();
      break;
    case "permission_done":
      s.permissions.delete(ev.id);
      drawSide(); drawHeader();
      break;
    case "undone":
    case "redone":
      s.canRedo = ev.type === "undone";
      s.run = null;
      reread(id);
      if (view.kind === "chat" && view.id === id) await Promise.all([sync(id), loadRun(id)]);
      return;
    case "usage":
      await loadUsage(id);
      return;
    case "limits": return; // told to everyone as `limits.changed`
    case "agent_changed":
      if (s.want) return; // still on what it starts with
      // Also covers a choice made in another browser, or sent along with a new session's first message.
      s.choice = { model: ev.model, level: ev.thinkingLevel };
      if (s.pi) { Object.assign(s.pi, s.choice); keepModels(s.pi, id); s.pi.levels = levelsOf(s.pi); drawBar(); }
      return;
    case "agent_start":
      s.canRedo = false;
      if (!busy.has(id)) { s.since = Date.now(); s.doing = ""; }
      busy.add(id); s.status = ""; s.run = null;
      drawSide();
      break;
    case "message_start":
      if (ev.message.role === "assistant") s.partial = [];
      break;
    case "message_update": {
      const a = ev.assistantMessageEvent;
      if (!s.partial) return;
      const at = a.contentIndex;
      if (a.type === "text_start") s.partial[at] = { type: "text", text: "" };
      else if (a.type === "thinking_start") s.partial[at] = { type: "thinking", thinking: "" };
      else if (a.type === "toolcall_start") s.partial[at] = { type: "toolCall", id: a.id, name: a.toolName, arguments: {}, writing: true };
      else if (a.type === "text_delta" && s.partial[at]) s.partial[at].text += a.delta;
      else if (a.type === "text_end" && s.partial[at]) s.partial[at].text = a.content;
      else if (a.type === "thinking_delta" && s.partial[at]) s.partial[at].thinking += a.delta;
      else if (a.type === "thinking_end" && s.partial[at]) s.partial[at].thinking = a.content;
      else if (a.type === "toolcall_end") s.partial[at] = { ...a.toolCall };
      else return;
      break;
    }
    case "message_end":
      if (ev.entryId) {
        if (view.kind === "chat" && view.id === id) await sync(id);
      }
      return;
    case "tool_execution_start": {
      s.tools.set(ev.toolCallId, { name: ev.toolName, detail: ev.detail, output: "" });
      const tool = activityName(toolName(ev.toolName));
      const verb = TOOLS[tool]?.[0];
      s.doing = `${NOW[verb] ?? verb ?? `Using ${/^mcp__(.+?)__/.exec(ev.toolName)?.[1] ?? ev.toolName}`} ${summarizeToolArg(tool, ev.detail)}`.trim();
      drawWorking();
      break;
    }
    case "tool_execution_end": {
      const tool = s.tools.get(ev.toolCallId);
      if (tool) { tool.done = true; tool.failed = ev.isError; }
      break;
    }
    case "tool_execution_update": {
      const tool = s.tools.get(ev.toolCallId);
      if (tool) tool.output = textOf(ev.partialResult);
      break;
    }
    case "compaction_start": s.status = "Summarising older messages…"; break;
    case "compaction_end": s.status = ""; if (ev.errorMessage) toast(ev.errorMessage); break;
    case "auto_retry_start": s.status = "The model provider had a problem. Trying again…"; break;
    case "auto_retry_end": s.status = ""; break;
    case "agent_settled":
      await settled(id);
      if (meta(id) && !ev.aborted) tell(id, titleOf(meta(id)), ev.error ? `Didn't finish: ${ev.error}` : `${agentName(id)} is done.`);
      return;
    case "review":
      s.reviewing = false;
      if (ev.error) toast(ev.error); else takeReview(id, ev);
      if (view.id === id && panel === "changes") drawChanges();
      if (!ev.error) tell(id, `Review of ${titleOf(meta(id))}`, ev.summary);
      return;
    case "project_settings":
      s.project = ev.settings;
      if (s.pi) s.pi.budgetUsd = ev.settings?.budgetUsd ?? 0;
      if (view.id === id) { drawHeader(); drawBar(); }
      return;
    case "plan_changed":
      s.plan = { mode: Boolean(ev.mode), plan: ev.plan ?? null };
      if (view.id === id) { drawBar(); drawPlan(id); }
      return;
    case "checks_state":
      s.checks = ev;
      if (view.id === id) drawChecks(id);
      return;
    case "artifact":
      if (ev.artifact) {
        const idx = s.artifacts.findIndex((a) => a.id === ev.artifact.id);
        if (idx >= 0) s.artifacts[idx] = ev.artifact; else s.artifacts.push(ev.artifact);
        s.activeArtifact = ev.artifact.id;
        if (view.kind === "chat" && view.id === id) {
          drawHeader();
          showPanel("artifacts");
          drawArtifacts(id);
        }
      }
      return;
    case "artifact_removed":
      s.artifacts = s.artifacts.filter((a) => a.id !== ev.id);
      if (s.activeArtifact === ev.id) s.activeArtifact = s.artifacts.at(-1)?.id ?? null;
      if (view.kind === "chat" && view.id === id) {
        drawHeader();
        if (panel === "artifacts") drawArtifacts(id);
      }
      return;
    case "pi_exited":
      s.pi = null;
      if (busy.has(id)) await settled(id, true);
      return;
    case "server_error": toast(ev.message); return;
    case "extension_ui_request": return askUser(id, ev);
    default: return;
  }
  draw(id);
}

async function settled(id, exited) {
  const s = session(id);
  busy.delete(id);
  drawWorking();
  s.partial = null; s.status = ""; s.files = null; s.question = null; s.doing = ""; s.permissions.clear();
  s.tools.clear();
  s.suggestionAt = null;
  if (view.kind === "chat" && view.id === id) await Promise.all([sync(id), loadRun(id)]);
  await Promise.all([loadSessions(), loadApps()]);
  if (panel === "files" && view.id === id) await loadFiles();
  if (!exited && s.pi) {
    const stats = await pi(id, "get_session_stats");
    s.pi.context = stats.contextUsage; s.pi.cost = stats.cost; s.pi.budgetUsd = stats.budgetUsd ?? 0;
    drawBar();
    await loadChanges(id);
  }
  if (view.kind === "chat" && view.id === id) loadSuggestion(id);
}

async function loadSuggestion(id) {
  if (!id || busy.has(id) || readOnly(id) || !canWrite()) return;
  const s = session(id);
  if (s.suggestionAt === s.lastId && s.suggestion !== undefined) return;
  s.suggestionAt = s.lastId;
  const res = await api(`/api/sessions/${id}/suggestion`).catch(() => null);
  if (!res || s.suggestionAt !== s.lastId) return;
  s.suggestion = res.text || "";
  if (view.kind === "chat" && view.id === id) drawBar();
}

// ---- Transcript -----------------------------------------------------------------------------

const TOOLS = {
  read: ["Read", (a) => a.path], write: ["Wrote", (a) => a.path], edit: ["Edited", (a) => a.path],
  bash: ["Ran", (a) => a.command], grep: ["Searched", (a) => a.pattern], find: ["Found files", (a) => a.pattern], ls: ["Listed", (a) => a.path ?? "."],
  codemode: ["Ran script", (a) => a.code],
  scout: ["Scouted", (a) => a.task],
  write_document: ["Drew", (a) => a.name], edit_document: ["Changed", (a) => a.name], read_document: ["Looked at", (a) => a.name], list_documents: ["Looked for boards", () => ""],
  start_thread: ["Started", (a) => a.title || a.task?.split("\n")[0]], read_thread: ["Read thread", (a) => threadNamed(a.thread)], message_thread: ["Messaged", (a) => threadNamed(a.thread)],
  review_thread: ["Reviewed", (a) => threadNamed(a.thread)], bring_in_thread: ["Brought in", (a) => threadNamed(a.thread)], list_threads: ["Looked for threads", (a) => a.query], list_agents: ["Looked at", () => "the agents"],
  watch_pull_request: ["Watches", (a) => (a.url ? `pull request #${a.url.split("/").pop()}` : "no pull request any more")], list_goals: ["Read its goals", () => ""], propose_goal: ["Proposed a goal", (a) => a.title], update_goal: ["Noted progress", (a) => a.progress ?? ""],
  set_timer: ["Set a timer", (a) => (a.minutes ? `${a.minutes} minutes` : "")], read_note: ["Read", (a) => a.name], write_note: ["Wrote", (a) => a.name], create_captain: ["Made a Captain", (a) => a.name], create_automation: ["Saved an automation", (a) => a.name],
  render_widget: ["Showed a card", (a) => a.title ?? ""], propose_plan: ["Proposed a plan", (a) => a.title], update_plan_step: ["Noted progress", () => ""], save_project_memory: ["Noted", (a) => a.note],
  create_artifact: ["Made", (a) => a.title], update_artifact: ["Updated", (a) => a.title ?? a.id],
};
/** The name of a tool, without what Pi puts before those of Ichor. */
const toolName = (name) => name.replace(/^mcp__ichor__/, "");
const NOW = { Read: "Reading", Wrote: "Writing", Edited: "Editing", Ran: "Running", Searched: "Searching", "Found files": "Finding files", Listed: "Listing", "Ran script": "Running script", Started: "Starting", Scouted: "Scouting", Drew: "Drawing", Changed: "Changing", "Looked at": "Looking at", "Looked for boards": "Looking for boards", Reviewed: "Reviewing", "Brought in": "Bringing in", Messaged: "Messaging", Stopped: "Stopping", "Checked on helpers": "Checking on helpers" };

// A finished step never changes, so long sessions don't rebuild it on every streamed word.
let doneParts = new WeakMap();
function toolParts(call, s, live) {
  const result = s.results.get(call.id);
  if (!result) return buildToolParts(call, s, live);
  if (!doneParts.has(result)) doneParts.set(result, buildToolParts(call, s, live));
  return doneParts.get(result);
}
let rendered = new WeakMap();
function blockHtml(block, text) {
  const old = rendered.get(block);
  if (old?.text === text) return old.html;
  const html = markdown(text);
  rendered.set(block, { text, html });
  return html;
}

function buildToolParts(call, s, live) {
  const args = call.arguments ?? {};
  const tool = activityName(toolName(call.name));
  const known = Object.hasOwn(TOOLS, tool) ? TOOLS[tool] : null;
  const result = s.results.get(call.id);
  const activity = s.tools.get(call.id);
  const failed = Boolean(result?.isError || call.isError || activity?.failed);
  const running = !result && !failed && live && (call.writing || (activity && !activity.done));
  let verb = known?.[0] ?? call.name.replace(/^mcp__/, "").replace(/_+/g, " ");
  if (running) verb = NOW[verb] ?? verb;
  const title = args.title !== call.name ? args.title : "";
  const detail = (known ? known[1](args) : Object.values(args).find((v) => typeof v === "string")) ?? args.file_path ?? title;
  const arg = summarizeToolArg(tool, detail);
  const diff = result?.details?.diff;
  const out = result ? textOf(result) : activity?.output ?? "";
  let stat = "";
  let add = 0;
  let del = 0;
  if (failed) stat = "failed";
  else if (diff) {
    add = diff.split("\n").filter((l) => l[0] === "+").length;
    del = diff.split("\n").filter((l) => l[0] === "-").length;
    stat = `<i>+${add}</i> <s>−${del}</s>`;
  } else if (result?.durationMs > 1500) stat = `${(result.durationMs / 1000).toFixed(1)}s`;

  const filePath = extractToolPath(tool, args, detail);
  const showOut = out && !(tool === "write" && result && !result.isError) && !(tool === "bash" && sameOutput(detail, out));
  let body = "";
  if (diff && !result.isError) {
    // Pi's own diffs put a line number, as wide as the longest one, after the mark.
    const width = Math.max(1, ...diff.split("\n").map((l) => /^[ +-]\s*\d+ /.exec(l)?.[0].length ?? 0));
    body = `<pre class="diff">${diffLines(diff.split("\n"), filePath, width)}</pre>`;
  } else {
    if (tool === "bash" && detail) {
      const inline = parseInlineScript(detail);
      body += inline
        ? `<div class="step-head">${esc(inline.header)}</div><pre>${codeHtml(inline.code, { lang: inline.lang })}</pre>`
        : `<pre>${codeHtml(String(detail), { lang: "bash" })}</pre>`;
    } else if (tool === "write" && args.content) body += `<pre>${codeHtml(args.content, { path: filePath })}</pre>`;
    else if (!known && Object.keys(args).length) body += `<pre>${codeHtml(JSON.stringify(args, null, 2), { lang: "json" })}</pre>`;
    else if (call.name === "codemode" && args.code) body += `<pre>${codeHtml(args.code, { lang: "js" })}</pre>`;
    if (showOut) {
      let outHtml = esc(out);
      if (tool === "read" && !result?.isError) outHtml = codeHtml(out, { path: filePath });
      else if (/^\s*[\{\[]/.test(out) && out.length < 30000) {
        try { JSON.parse(out); outHtml = codeHtml(out, { lang: "json" }); } catch {}
      }
      if (body) body += `<div class="step-head">Output</div>`;
      body += `<pre>${outHtml}</pre>`;
    }
  }
  return {
    did: { tool, path: filePath || undefined, add, del, failed },
    cls: `step${failed ? " bad" : ""}${running ? " run" : ""}`,
    summary: `<span class="verb">${esc(verb)}</span><span class="arg">${esc(arg)}</span><span class="stat">${stat}</span>`,
    body: body || (detail ? `<pre>${esc(detail)}</pre>` : `<p class="empty">${running ? "Running…" : "No output recorded"}</p>`),
  };
}

/** Which model answered the message at `n`, for conversations of several people. */
function answeredBy(items, n) {
  for (const { row, msg } of items.slice(n + 1)) {
    if (row.author_kind === "human") return "";
    if (msg?.role === "assistant" && msg.model) return `<em> · ${esc(msg.model.split("/").pop())}${msg.provider?.startsWith("lent-") ? ", their own" : ""}</em>`;
  }
  return "";
}
function permissionPart(id, p, who) {
  const a = p.args;
  const what = { bash: "run this command", edit: `change ${a.path}`, write: `write ${a.path}` }[p.tool] ?? `use ${toolName(p.tool).replace(/^mcp__/, "").replace(/_+/g, " ")}`;
  const edits = p.tool === "edit" ? (a.edits ?? [{ oldText: a.oldText ?? "", newText: a.newText ?? "" }]) : [];
  const shown = p.tool === "bash" ? `<pre>${codeHtml(a.command.replace(/^export GIT_EDITOR=.*\n/, ""), { lang: "bash" })}</pre>`
    : p.tool === "write" ? `<pre>${codeHtml(a.content ?? "", { path: a.path })}</pre>`
    : p.tool === "edit" ? `<pre class="diff">${edits.map((e) => diffLines([...e.oldText.split("\n").map((l) => `-${l}`), ...e.newText.split("\n").map((l) => `+${l}`)], a.path)).join("")}</pre>`
    : `<pre>${codeHtml(JSON.stringify(a, null, 2), { lang: "json" })}</pre>`;
  const always = p.rules?.map((r) => r.replace(/^tool mcp__(ichor__)?/, "").replace(/^tool /, "").replace(/__/g, " ")).join(" and ");
  const acts = canWrite() ? `<div class="acts" data-permission="${p.id}" data-session="${id}"><button class="primary" data-answer="yes">Allow</button>${always ? `<button data-answer="always">Always allow ${esc(always)} here</button>` : ""}<button data-answer="no">Don't allow</button><input placeholder="Or say what to do instead" aria-label="What to do instead"></div>` : "";
  return { key: `permission.${id}.${p.id}`, cls: "permission", html: `<h3>${face(id, "asking")}<span>${esc(who ?? agentName(id))} wants to ${esc(what)}</span></h3>${shown}<p>It asks because this ${esc(p.why)}.</p>${acts}` };
}
async function answerPermission(box, answer) {
  const input = box.querySelector("input");
  for (const b of box.querySelectorAll("button")) b.disabled = true;
  try {
    await pi(box.dataset.session, "answer_permission", { permissionId: Number(box.dataset.permission), allow: answer !== "no", always: answer === "always", message: answer === "no" ? input.value : "" });
  } catch (err) { for (const b of box.querySelectorAll("button")) b.disabled = false; throw err; }
}
const agentName = (id) => harnessInfo(meta(id)?.harness).name;
const isPi = (id) => (meta(id)?.harness || "pi") === "pi";
async function undoMessage(rowId) {
  const id = view.id;
  const { row: message } = session(id).items.find((i) => i.row.id === rowId);
  if (!session(id).pi) await loadPi(id);
  const { known, files } = await pi(id, "undo_preview", { requestId: message.run_id });
  const answer = await dialog((form) => {
    form.append(el("h3", { textContent: "Undo this message?" }), el("p", { textContent: `It and everything after it leave the conversation, and your text goes back into the message box. You can put it all back until you send something new.${isPi(id) ? "" : ` ${agentName(id)} is told with your next message.`}` }));
    if (files.length) {
      const some = files.filter((f) => f.edited).length;
      form.append(el("label", { className: "tick" }, el("input", { type: "checkbox", name: "files", checked: true }), `Also put back ${files.length} ${files.length === 1 ? "file" : "files"} ${agentName(id)} changed`),
        el("ul", { className: "files" }, ...files.map((f) => el("li", {}, f.path, ...(f.edited ? [el("i", { textContent: "changed again since" })] : [])))));
      if (some) form.append(el("p", { textContent: "Files marked “changed again since” lose those later changes too." }));
    } else form.append(el("p", { textContent: known ? `${agentName(id)} changed no files that still need putting back.` : "Files stay as they are: this folder has no git repository, or the message is from before Ichor could undo files." }));
    form.append(row(cancel(), el("button", { value: "ok", className: "primary", textContent: "Undo" })));
  });
  if (!answer) return;
  await pi(id, "undo", { requestId: message.run_id, files: answer.form.elements.files?.checked ?? false }, 60000);
  if (view.id === id && !input.value.trim()) { input.value = message.body; fit(); drawBar(); input.focus(); }
  await loadChanges(id);
}

function reportPart(key, row) {
  const r = JSON.parse(row.body);
  if (r.status === "timer") return { key, step: true, alone: true, cls: "step", summary: `<span class="verb">Timer</span><span class="arg">${esc(r.text || "The time is up.")}</span>`, body: "" };
  const how = { completed: "reported back", aborted: "was stopped" }[r.status] ?? "failed";
  return { key, step: true, alone: true, cls: "step report", summary: `${face(r.helper, r.status === "completed" ? "awake" : "failed")}<span class="verb">${esc(r.name)} ${how}</span>`, body: `<div class="md">${markdown(r.text || "It said nothing.")}</div>` };
}

// What a slash command printed. Lines like "name: state" line up as a table, and a "run /command" hint
// becomes a button that runs it.
function commandOutput(text) {
  const lines = text.split("\n").filter((l) => l.trim());
  const pairs = lines.map((l) => /^([\w.@/-]+): (.+)$/.exec(l));
  const act = (line) => {
    const m = canWrite() && /,? ?run (\/[\w:-]+(?: [\w.-]+)*)/.exec(line);
    if (!m) return line.split(/(https?:\/\/\S+)/).map((part, n) => (n % 2 ? `<a href="${esc(part)}" target="_blank" rel="noreferrer">${esc(part.length > 60 ? `${part.slice(0, 48)}…` : part)}</a>` : esc(part))).join("");
    const label = /^\/mcp login /.test(m[1]) ? "Sign in" : `Run ${m[1]}`;
    return `${esc(line.slice(0, m.index) + line.slice(m.index + m[0].length))} <button data-run="${esc(m[1])}">${esc(label)}</button>`;
  };
  if (lines.length > 1 && pairs.every(Boolean)) {
    return `<dl>${pairs.map(([, name, state]) => `<dt>${esc(name)}</dt><dd>${act(state)}</dd>`).join("")}</dl>`;
  }
  return text.split("\n").map(act).join("\n");
}

// One DOM node per message part, updated only when its content changes, so an expanded step, a text
// selection or the scroll position survives streaming.
const durations = [["15", "15 minutes"], ["60", "1 hour"], ["240", "4 hours"], ["1440", "1 day"]];
const snoozeDefault = () => localStorage.getItem("ichor_duration") || "60";
const when = (time) => new Date(time).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const snoozeKey = () => "ichor_snoozes_" + me.workspace_id + "_" + me.name;
let snoozes = new Map(), wakeTimer;
function readSnoozes() {
  try { snoozes = new Map(JSON.parse(localStorage.getItem(snoozeKey()))); } catch { snoozes = new Map(); }
}
function saveSnoozes() {
  localStorage.setItem(snoozeKey(), JSON.stringify([...snoozes].filter(([, saved]) => !saved.shared)));
}
function refreshSnoozes() {
  clearTimeout(wakeTimer);
  let next = Infinity, changed = false;
  // Agent-requested snoozes follow the workspace. Manual snoozes stay on this device.
  for (const t of sessions) {
    if (t.snoozed_until > Date.now() && t.run_status !== "running" && !t.archived && !t.parent_id && !t.is_lead && !busy.has(t.id) && !needs(t.id)) {
      if (snoozes.has(t.id) && !snoozes.get(t.id).shared) changed = true;
      snoozes.set(t.id, { until: t.snoozed_until, activity: t.active_at, shared: true });
    }
  }
  for (const [id, saved] of snoozes) {
    const t = meta(id);
    if (t && snoozeActive(saved, t, Date.now(), busy.has(id) || needs(id))) {
      next = Math.min(next, saved.until);
      continue;
    }
    snoozes.delete(id);
    changed = true;
    if (t && !t.archived && saved.until <= Date.now() && localStorage.getItem("ichor_wake_notify") === "on") {
      tell(id, "Snooze ended", titleOf(t));
    }
  }
  if (changed) saveSnoozes();
  if (Number.isFinite(next)) wakeTimer = setTimeout(() => { drawSide(); if (view.kind === "chat") draw(view.id); }, Math.min(2147483647, next - Date.now() + 10));
}
addEventListener("storage", (e) => {
  if (me && e.key === snoozeKey()) { readSnoozes(); drawSide(); if (view.kind === "chat") draw(view.id); }
});
const organize = (id, action) => api(`/api/sessions/${id}/organize`, { method: "POST", body: { action } });
function settleAction(t) {
  if (!canWrite() || !t || t.archived || (!t.settled && !canSettle(t, busy.has(t.id) || needs(t.id)))) return false;
  return menuAction(t.settled ? picker.SIGNS.restore : picker.SIGNS.tick, t.settled ? "Reopen thread" : "Settle thread", async () => {
    await organize(t.id, t.settled ? "reopen" : "settle");
    if (!t.settled) historyOpen = "settled";
    await loadSessions();
    toast(t.settled ? "Thread reopened." : "Thread settled.");
  });
}
const canSnooze = (t) => t && (!t.settled || canWrite()) && (!snoozes.get(t.id)?.shared || canWrite()) && t.run_status !== "running" && !t.archived && !t.parent_id && !t.is_lead && !busy.has(t.id) && !needs(t.id);
async function snooze(id, reset = 0) {
  if (snoozes.get(id)?.shared) {
    if (!canWrite()) return;
    await organize(id, "reopen");
    await loadSessions();
    return;
  }
  if (snoozes.has(id)) snoozes.delete(id);
  else {
    const t = meta(id);
    if (!canSnooze(t)) return;
    const choices = reset > Date.now() ? [["reset", "Until reset · " + when(reset)], ...durations] : durations;
    const length = pickOne("Duration", choices, choices[0][0] === "reset" ? "reset" : snoozeDefault(), () => {});
    const yes = await dialog((form) => form.append(el("h3", { textContent: "Snooze thread" }),
      el("p", { textContent: (t.settled ? "Reopen this thread for the workspace and snooze it on this device" : "Snooze this thread on this device") + " until the timer ends or new activity arrives. No messages will be sent." }),
      field("Duration", length), row(cancel(), el("button", { className: "primary", value: "ok", textContent: "Snooze" }))));
    if (!yes) return;
    const until = length.value === "reset" ? reset : Date.now() + Number(length.value) * 60000;
    if (!canSnooze(meta(id)) || meta(id).active_at !== t.active_at || !(until > Date.now())) return toast("The thread or reset time changed. Try again.");
    if (t.settled) {
      await organize(id, "reopen");
      await loadSessions();
      if (!canSnooze(meta(id)) || meta(id).active_at !== t.active_at) return;
    }
    historyOpen = "snoozed";
    snoozes.set(id, { until, activity: t.active_at });
    toast("Snoozed until " + when(until));
  }
  saveSnoozes();
  drawSide();
  if (view.id === id) draw(id);
}
function snoozeAction(t) {
  return canSnooze(t) && menuAction(picker.SIGNS.clock, snoozes.has(t.id) ? "Unsnooze" : "Snooze thread…", () => snooze(t.id));
}
function quotaCard(id, notice, latest) {
  const { reset, text } = notice;
  const expired = reset && reset <= Date.now();
  const detail = reset ? (expired ? "Reset time passed · " : "Expected reset · ") + when(reset) : "The provider didn’t give a reset time.";
  const actions = latest && !readOnly(id) && !inPi(id);
  return `<div>${picker.SIGNS.clock}<strong>Usage limit reached</strong></div>
    <p>${esc(detail)}</p>
    ${actions ? `<div><button data-change-model>Choose another model</button>${canSnooze(meta(id)) && !snoozes.has(id) ? `<button data-snooze="${reset}">Snooze…</button>` : ""}</div>` : ""}
    <details><summary>Provider message</summary>${esc(text)}</details>`;
}

function parts(id) {
  const s = session(id);
  const out = [];
  const people = new Set(s.items.filter((i) => i.row.author_kind === "human" && !/^(Thread|Automation): /.test(i.row.author)).map((i) => i.row.author));
  const live = busy.has(id);
  const blocks = (content, key, streaming) => content.forEach((c, n) => {
    if (!c) return;
    if (c.type === "text" && c.text.trim()) out.push({ key: `${key}.${n}`, cls: "md", reply: c.text, html: blockHtml(c, c.text) });
    else if (c.type === "thinking" && c.thinking?.trim()) {
      out.push({ key: `${key}.${n}`, step: true, cls: `step${streaming && n === content.length - 1 ? " run" : ""}`, summary: `<span class="verb">${streaming && n === content.length - 1 ? "Thinking" : "Thought"}</span>`, body: `<div class="thought md">${blockHtml(c, c.thinking)}</div>` });
    } else if (c.type === "toolCall") {
      const res = s.results.get(c.id);
      const widget = c.name === "render_widget" && res?.details?.widget;
      if (widget) out.push({ key: `widget.${c.id}`, cls: "widget-card", html: widgetCard(widget, c.id) });
      else out.push({ key: `tool.${c.id}`, step: true, ...toolParts(c, s, live) });
    }
  });
  // Pi can only take back what it did itself since it last took over.
  const switched = s.items.findLast((i) => i.row.author_kind === "switch")?.row.id ?? 0;
  for (const [n, { row, msg, quota }] of s.items.entries()) {
    const key = `m${row.id}`;
    if (quota) {
      if (msg?.errorMessage) blocks(msg.content ?? [], key, false);
      out.push({ key: key + ".quota", cls: "quota-card", html: quotaCard(id, quota, !live && n === s.items.length - 1) });
      continue;
    }
    if (msg?.role === "user") {
      // Sent to Pi by a command or extension, not typed by anyone.
      const text = typeof msg.content === "string" ? msg.content : textOf(msg);
      out.push({ key, step: true, alone: true, cls: "step", summary: `<span class="verb">Instructions</span><span class="arg">${esc(text.split("\n").find((l) => l.trim()) ?? "")}</span>`, body: `<pre>${esc(text)}</pre>` });
    } else if (msg) {
      if (msg.role !== "assistant") continue;
      blocks(msg.content ?? [], key, false);
      if (msg.stopReason === "error") out.push({ key: `${key}.err`, cls: "note err", html: esc(msg.errorMessage || "The model provider returned an error.") });
    } else if (row.author_kind === "human" && /^\/\S/.test(row.body)) {
      out.push({ key, cls: "command", prompt: row.body, html: esc(row.body) });
    } else if (row.author_kind === "output") {
      out.push({ key, cls: "output", html: commandOutput(row.body) });
    } else if (row.author_kind === "human") {
      const { text, files, threads } = splitFiles(row.body);
      const sender = /^(Thread|Automation): (.+)$/s.exec(row.author);
      const canUndo = row.run_id && row.id > switched;
      const msgActs = !live && canWrite() ? `<span class="you-acts"><button type="button" class="fork" data-fork="${row.id}" title="Fork a new session from this message">Fork</button>${canUndo ? `<button type="button" class="undo" data-undo="${row.id}">Undo</button>` : ""}</span>` : "";
      const prompt = text.trim() || files.join(", ") || threads.map((t) => t.title).join(", ") || "Attached image";
      out.push({ key, cls: "you", prompt, html: `${sender ? `<div class="who">${sender[1] === "Thread" ? "From the thread" : "From the automation"} ${esc(sender[2])}</div>` : people.size > 1 || row.author === "Captain" ? `<div class="who">${row.author === "Captain" ? "From the lead" : `${esc(row.author)}${answeredBy(s.items, n)}`}</div>` : ""}${esc(text)}${files.length ? `<div class="pics">${files.map((f) => fileChip(f).outerHTML).join("")}</div>` : ""}${threads.length ? `<div class="pics">${threads.map((t) => `<a class="t-chip" href="#/s/${esc(t.id)}">${picker.SIGNS.hash}${esc(meta(t.id) ? titleOf(meta(t.id)) : t.title)}</a>`).join("")}</div>` : ""}${row.images ? `<div class="pics">${row.images.split(",").map((n) => `<img data-image="${esc(n)}" alt="Attached image">`).join("")}</div>` : ""}${msgActs}` });
    } else if (row.author_kind === "switch") {
      const to = harnesses.find((h) => row.body.endsWith(` ${h.name}`));
      out.push({ key, cls: "switched", html: `<span>${to ? harnessIcon(to.id) : ""}${esc(row.body)}</span>` });
    } else if (row.author_kind === "widget") {
      out.push({ key, cls: "widget-card", html: widgetCard(JSON.parse(row.body), key) });
    } else if (row.author_kind === "report") {
      out.push(reportPart(key, row));
    } else if (row.author_kind === "error") out.push({ key, cls: "note err", html: esc(row.body) });
    else out.push({ key, cls: "md", reply: row.body, html: markdown(row.body) });
  }
  if (s.partial) blocks(s.partial, `p${s.lastId}`, true);
  // Some agents send the call itself only when the whole reply is committed.
  if (live && s.tools.size) {
    const shown = new Set(out.map((p) => p.key));
    for (const [id, tool] of s.tools) {
      const key = "tool." + id;
      if (shown.has(key) || s.results.has(id)) continue;
      const call = { id, name: tool.name, arguments: { title: tool.detail } };
      out.push({ key, step: true, ...toolParts(call, s, true) });
    }
  }
  if (s.status) out.push({ key: "status", cls: "working", html: `${face(id, "working")}<span>${esc(s.status)}</span>` });
  else if (live && !s.tools.size && !s.partial?.some(Boolean)) out.push({ key: "working", cls: "working", html: `${face(id, "working")}<span>Working…</span>` });
  for (const p of s.permissions.values()) out.push(permissionPart(id, p));
  if (snoozes.has(id)) out.push({ key: "snoozed", cls: "note", html: `Snoozed until ${esc(when(snoozes.get(id).until))}${canSnooze(meta(id)) ? "<button data-snooze>Unsnooze</button>" : ""}` });
  if (s.canRedo && !live) out.push({ key: "redo", cls: "note", html: `<span>You undid your message and what followed.</span>${canWrite() ? "<button data-redo>Put it back</button>" : ""}` });
  const helping = live ? [] : crewOf(id).filter((h) => busy.has(h.id));
  if (helping.length) out.push({ key: "helping", cls: "working", html: `${face(id, "awake")}<span>Waiting for ${esc(helping.map((h) => titleOf(h)).join(", "))}</span>` });
  const wakes = !live && meta(id)?.timer_at && until(meta(id).timer_at);
  if (wakes) out.push({ key: "timer", cls: "note", html: `<span>Goes on by itself in ${wakes}.</span>${canWrite() ? "<button data-untimer>Don't</button>" : ""}` });
  if (!live && s.run && ["interrupted", "failed", "aborted"].includes(s.run.status)) {
    const why = { interrupted: "This run could not be continued after a restart.", failed: "This run didn't finish.", aborted: "Stopped." }[s.run.status];
    out.push({ key: `run.${s.run.id}`, cls: "note", html: `<span>${why}</span>${canWrite() ? `<button data-retry="${esc(s.run.id)}">Run again</button>` : ""}` });
  }
  if (inPi(id)) {
    out.push({ key: "from-pi", cls: "note", html: meta(id).folder_gone
      ? `<span>From Pi. Its folder, ${esc(meta(id).cwd)}, no longer exists, so you can only read it.</span>`
      : "<span>From Pi. Send a message to continue it here as a copy; the original in Pi stays as it is.</span>" });
  }
  if (!out.length && !live) out.push({ key: "empty", cls: "empty", html: `Nothing here yet. Ask ${esc(harnessInfo(meta(id)?.harness).name)} something, or type / to see its commands.` });
  return fold(out);
}

const timeline = conversationTimeline($("transcript"), $("scroll"), $("timeline"), $("turn-preview"), (top) => {
  // A streaming repaint must not pull the reader back down during the jump.
  const box = $("scroll");
  lastScrollTop = box.scrollTop;
  stick = top >= box.scrollHeight - box.clientHeight;
});
const nodes = new Map();
let shown = null;
let stick = true;
let lastScrollTop = 0;
let frame = 0;
function draw(id) {
  if (view.kind !== "chat" || view.id !== id || frame) return;
  frame = requestAnimationFrame(() => { frame = 0; paint(); });
}
function paint() {
  if (view.kind !== "chat") return;
  const id = view.id;
  const log = $("log");
  if (shown !== id) { releaseImages(imageUrls); log.replaceChildren(); nodes.clear(); shown = id; stick = true; }
  const list = parts(id);
  place(log, list, nodes);
  timeline(id, list, nodes);
  for (const img of log.querySelectorAll("img[data-image]:not([src]),img[data-project-image]:not([src])")) showImage(img, id);
  if (stick) $("scroll").scrollTop = $("scroll").scrollHeight;
  drawBar();
}
/** Makes `box` show `list`, reusing the nodes it already has. A closed group's steps aren't built. */
function place(box, list, nodes) {
  const keep = new Set(list.map((p) => p.key));
  for (const [key, n] of nodes) if (!keep.has(key)) { n.node.remove(); nodes.delete(key); }
  let prev = null;
  for (const p of list) {
    let n = nodes.get(p.key);
    if (!n) {
      const node = document.createElement(p.step ? "details" : "div");
      if (p.step) node.append(document.createElement("summary"), document.createElement("div"));
      n = { node, inner: new Map() };
      nodes.set(p.key, n);
    }
    if (n.cls !== p.cls) n.node.className = n.cls = p.cls;
    if (p.step) {
      if (n.summary !== p.summary) n.node.firstChild.innerHTML = n.summary = p.summary;
      if (p.children) {
        n.node.lastChild.className = "group-steps";
        if (n.node.open) place(n.node.lastChild, p.children, n.inner);
      } else if (n.body !== p.body) n.node.lastChild.innerHTML = n.body = p.body;
    } else if (n.html !== p.html) n.node.innerHTML = n.html = p.html;
    const next = prev ? prev.nextSibling : box.firstChild;
    if (next !== n.node) box.insertBefore(n.node, next);
    prev = n.node;
  }
}
// Opening a step keeps it where it was clicked instead of jumping to the newest message.
$("log").addEventListener("toggle", () => { stick = false; paint(); $("scroll").onscroll(); }, true);
$("scroll").onscroll = () => {
  const box = $("scroll");
  const remaining = box.scrollHeight - box.scrollTop - box.clientHeight;
  stick = remaining < 60 && (stick || box.scrollTop >= lastScrollTop);
  lastScrollTop = box.scrollTop;
  $("jump").hidden = stick;
};
$("log").addEventListener("keydown", (e) => {
  const box = e.key === "Enter" && e.target.closest?.("[data-permission]");
  if (box && e.target.matches("input") && e.target.value.trim()) { e.preventDefault(); guard(answerPermission)(box, "no"); }
});
$("jump").onclick = () => { stick = true; $("jump").hidden = true; $("scroll").scrollTop = $("scroll").scrollHeight; };
/** The Copy button of a block of code. */
async function copyCode(e) {
  const copy = e.target.closest("[data-copy]");
  if (!copy) return;
  await navigator.clipboard.writeText(copy.previousSibling.textContent);
  copy.textContent = "Copied";
  setTimeout(() => { copy.textContent = "Copy"; }, 1500);
}
$("github-page").onclick = guard(copyCode);
$("log").onclick = guard(async (e) => {
  if (e.target.closest("[data-change-model]")) {
    const id = view.id;
    if ($("model").hidden) await loadPi(id);
    if (view.id !== id) return;
    if ($("model").hidden) return toast("The model picker is unavailable. Check Settings → Agents.");
    return $("model").click();
  }
  const later = e.target.closest("[data-snooze]");
  if (later) return snooze(view.id, Number(later.dataset.snooze));
  await copyCode(e);
  const run = e.target.closest("[data-run]");
  if (run) { run.disabled = true; stick = true; await api(`/api/sessions/${view.id}/messages`, { method: "POST", body: { body: run.dataset.run } }); await sync(view.id); }
  const answer = e.target.closest("[data-answer]");
  if (answer) await answerPermission(answer.closest("[data-permission]"), answer.dataset.answer);
  if (e.target.closest("[data-untimer]")) return api(`/api/sessions/${view.id}/timers`, { method: "DELETE" });
  const fork = e.target.closest("[data-fork]");
  if (fork) {
    fork.disabled = true;
    const forked = await api(`/api/sessions/${view.id}/fork`, { method: "POST", body: { message_id: Number(fork.dataset.fork) } });
    await loadSessions();
    location.hash = `#/s/${forked.id}`;
    toast(`Forked into "${forked.title}".`);
  }
  const undo = e.target.closest("[data-undo]");
  if (undo) await undoMessage(Number(undo.dataset.undo));
  if (e.target.closest("[data-redo]")) { const id = view.id; if (!session(id).pi) await loadPi(id); await pi(id, "redo", {}, 60000); await loadChanges(id); }
  const retry = e.target.closest("[data-retry]");
  if (retry) { retry.disabled = true; await api(`/api/runs/${retry.dataset.retry}/retry`, { method: "POST" }); }
  const pickChoice = e.target.closest("[data-widget-reply]");
  if (pickChoice && canWrite()) {
    input.value = pickChoice.dataset.widgetReply;
    fit();
    $("composer").requestSubmit();
  }
  const popArt = e.target.closest("[data-widget-expand]");
  if (popArt && view.kind === "chat") {
    const s = session(view.id);
    const w = widgetRegistry.get(popArt.dataset.widgetExpand);
    if (w) {
      const art = { id: `w-${popArt.dataset.widgetExpand}`, title: w.title || "Widget", kind: w.kind === "svg" ? "svg" : "html", content: w.data.html };
      const idx = s.artifacts.findIndex((a) => a.id === art.id);
      if (idx >= 0) s.artifacts[idx] = art; else s.artifacts.push(art);
      s.activeArtifact = art.id;
      drawHeader();
      showPanel("artifacts");
      drawArtifacts(view.id);
    }
  }
});

const widgetRegistry = new Map();
function widgetCard(w, callId) {
  widgetRegistry.set(callId, w);
  const head = `<div class="w-head"><b>${esc(w.title || "Widget")}</b>${(w.kind === "html" || w.kind === "svg") ? `<button type="button" class="quiet w-pop" data-widget-expand="${esc(callId)}">Open in Artifacts</button>` : ""}</div>`;
  if (w.kind === "metrics") {
    const cards = (w.data.items ?? []).map((it) => `<div class="w-metric ${esc(it.tone || "neutral")}"><span>${esc(it.label)}</span><strong>${esc(it.value)}</strong>${it.sub ? `<small>${esc(it.sub)}</small>` : ""}</div>`).join("");
    return `${head}<div class="w-metrics">${cards}</div>`;
  }
  if (w.kind === "chart") {
    const items = w.data.items ?? [];
    const max = Math.max(1, ...items.map((i) => Math.abs(i.value)));
    const unit = w.data.unit ? ` ${w.data.unit}` : "";
    if (w.data.type === "line" && items.length > 1) {
      const W = 560, H = 170, padX = 28, padY = 22;
      const step = (W - padX * 2) / (items.length - 1);
      const pts = items.map((it, idx) => {
        const x = padX + idx * step;
        const y = H - padY - (Math.max(0, it.value) / max) * (H - padY * 2);
        return { x, y, ...it };
      });
      const poly = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
      const dots = pts.map((p) => `<g><circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.5"><title>${esc(p.label)}: ${p.value}${esc(unit)}</title></circle><text x="${p.x.toFixed(1)}" y="${H - 5}" text-anchor="middle">${esc(p.label.slice(0, 10))}</text><text x="${p.x.toFixed(1)}" y="${Math.max(12, p.y - 8).toFixed(1)}" text-anchor="middle" class="val">${p.value}${esc(unit)}</text></g>`).join("");
      return `${head}<svg class="w-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(w.title)}"><polyline fill="none" points="${poly}"/>${dots}</svg>`;
    }
    const rows = items.map((it) => {
      const pct = Math.max(2, Math.round((Math.max(0, it.value) / max) * 100));
      return `<div class="w-bar-row"><span class="w-bar-lbl" title="${esc(it.label)}">${esc(it.label)}</span><div class="w-bar-track"><div class="w-bar-fill" style="width:${pct}%"></div></div><span class="w-bar-val">${it.value}${esc(unit)}</span></div>`;
    }).join("");
    return `${head}<div class="w-bars">${rows}</div>`;
  }
  if (w.kind === "table") {
    const th = (w.data.columns ?? []).map((c) => `<th>${esc(c)}</th>`).join("");
    const tr = (w.data.rows ?? []).map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("");
    return `${head}<div class="w-table-wrap"><table class="w-table"><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div>`;
  }
  if (w.kind === "choices") {
    const prompt = w.data.prompt ? `<p class="w-prompt">${esc(w.data.prompt)}</p>` : "";
    const opts = (w.data.options ?? []).map((o) => `<button type="button" class="w-choice" data-widget-reply="${esc(o.reply)}"><b>${esc(o.label)}</b>${o.description ? `<small>${esc(o.description)}</small>` : ""}</button>`).join("");
    return `${head}${prompt}<div class="w-choices">${opts}</div>`;
  }
  const html = w.kind === "svg"
    ? `<div style="display:grid;place-items:center;min-height:100%;padding:12px">${w.data.html}</div>`
    : w.data.html;
  return `${head}<iframe class="w-frame" title="${esc(w.title)}" sandbox="allow-scripts allow-forms" style="height:${w.data.height || 260}px" srcdoc="${esc(sealed(html))}"></iframe>`;
}

// ---- Chrome ---------------------------------------------------------------------------------

/** What agents are doing, in the rows they have in the sidebar. */
function drawWorking() {
  for (const id of busy) {
    const s = meta(id);
    for (const row of document.querySelectorAll(`#side [data-session="${CSS.escape(id)}"]`)) { row.querySelector(".s-sub")?.replaceWith(subLine(s)); row.querySelector(".s-time")?.replaceWith(timeOf(s)); }
  }
  if (view.kind === "home") drawNow();
}
setInterval(() => { if (busy.size) drawWorking(); }, 30000);
function shortAgo(iso) {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.round(h / 24)}d`;
}
function dotClass(id) {
  const m = mood(id);
  return m === "asking" ? "s-dot ask" : m === "working" ? "s-dot work" : m === "failed" ? "s-dot bad" : "s-dot";
}
function helperGrid(id) {
  const hs = crewOf(id);
  if (!hs.length) return null;
  return el("span", { className: "h-grid", title: `${hs.length} ${hs.length === 1 ? "thread" : "threads"} of its own` },
    ...hs.slice(0, 9).map((h) => el("i", { className: mood(h.id) })));
}
function harnessInfo(id) {
  const key = id || "pi";
  return harnesses.find((h) => h.id === key) ?? { id: key, name: key === "pi" ? "Pi" : key, protocol: key === "pi" ? "rpc" : "acp", available: key === "pi", description: "", install_hint: "" };
}
const icons = new Map(); // folder => its icon as a data: address, "" for none, or the promise of either
/** The icon among a project's files. As data: it stays apart from this page, whatever an SVG has in it. */
async function projectIcon(id) {
  const res = await fetch(`/api/sessions/${id}/icon`, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status !== 200) return "";
  const blob = await res.blob();
  return new Promise((done) => { const r = new FileReader(); r.onload = () => done(r.result); r.onerror = () => done(""); r.readAsDataURL(blob); });
}
/** A project's icon, or else two letters and a colour that stand for it. `id` is a thread in it. */
function projectTag(cwd, id) {
  if (meta(id)?.scratch) return el("i", { className: "s-tag scratch-tag", innerHTML: picker.SIGNS.scratch });
  const name = folderName(cwd);
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const tag = el("i", { className: "s-tag", textContent: (words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2)).toUpperCase() });
  tag.style.setProperty("--hue", [...name].reduce((h, c) => (h * 31 + c.codePointAt(0)) % 360, 7));
  const show = (icon) => {
    if (!icon) return;
    const img = el("img", { src: icon, alt: "" });
    img.onerror = () => { icons.set(cwd, ""); img.replaceWith(letters); tag.classList.remove("pic"); };
    const letters = tag.textContent;
    tag.replaceChildren(img);
    tag.classList.add("pic");
  };
  if (!icons.has(cwd)) icons.set(cwd, projectIcon(id).catch(() => "").then((icon) => { icons.set(cwd, icon); return icon; }));
  const known = icons.get(cwd);
  if (typeof known === "string") show(known); else known.then(show);
  return tag;
}
const captainAvatar = (id) => el("span", { className: "s-tag captain-avatar", innerHTML: face(id) });
const tagOf = (s) => s.is_lead ? captainAvatar(s.id) : projectTag(projectOf(s), s.id);
function timeOf(s) {
  const since = busy.has(s.id) && session(s.id).since;
  return el("time", { className: "s-time", textContent: since ? `${Math.max(1, Math.floor((Date.now() - since) / 60000))}m` : shortAgo(s.active_at) });
}
/** Under a session's title: what it needs or does, or else where it is and who works in it. */
function subLine(s, tagged = false) {
  const need = needs(s.id);
  if (need) return el("span", { className: "s-sub need", textContent: `Needs you: ${need}` });
  if (busy.has(s.id)) return el("span", { className: "s-sub busy", textContent: session(s.id).doing || "Thinking" });
  if (snoozes.has(s.id)) return el("span", { className: "s-sub waits", textContent: "Until " + when(snoozes.get(s.id).until) });
  // It ended its turn, but something will wake it.
  const waits = crewOf(s.id).filter((c) => busy.has(c.id)).length, wakes = s.timer_at && until(s.timer_at);
  if (waits || wakes) return el("span", { className: "s-sub waits", textContent: waits ? `Waiting for ${waits} ${waits === 1 ? "thread" : "threads"}` : `Wakes in ${wakes}` });
  if (s.goal) return el("span", { className: "s-sub goal", title: s.goal, innerHTML: `${s.goal_share < 0 ? picker.SIGNS.goal : picker.vial(s.goal_share)}<span class="s-where">${esc(s.goal)}</span>${pullTag(s)}` });
  if (s.is_lead && s.about) return el("span", { className: "s-sub about", textContent: s.about, title: s.about });
  const agent = harnessInfo(s.harness), lead = meta(s.parent_id);
  // The project is only worth a word where nothing above the row says it. Then the agent is just its mark.
  const where = (sideBy !== "project" || s.pinned || s.archived || finished(s)) && !(lead && projectOf(lead) === projectOf(s));
  const who = el("span", { className: "s-who", title: `Runs in ${agent.name}`, innerHTML: harnessIcon(agent.id) });
  const compact = !where && !s.is_lead && !s.parent_id && !ownCopy(s.id) && !s.pull_url && mood(s.id) !== "failed";
  if (where || compact) { who.setAttribute("role", "img"); who.setAttribute("aria-label", who.title); } else who.append(agent.name);
  const news = [...(mood(s.id) === "failed" ? [el("span", { className: "s-bad", textContent: "Stopped early" })] : []), ...(s.pull_url ? [html(pullTag(s))] : [])];
  if (compact) return el("span", { className: "s-sub compact" }, who);
  return el("span", { className: "s-sub" }, ...(where
    ? [...(tagged ? [] : [tagOf(s)]), el("span", { className: "s-where", textContent: `${folderName(projectOf(s))}${ownCopy(s.id) ? " (copy)" : ""}`, title: s.cwd }), ...news, who]
    : [who, el("span", { className: "s-where", textContent: ownCopy(s.id) ? "own copy" : "" }), ...news]));
}
// ---- GitHub: the pull request a thread watches ----

const PULL = { open: "open", draft: "draft", running: "checks running", failing: "checks failed", conflict: "has conflicts", changes: "changes asked for", ready: "ready to merge", merged: "merged", closed: "closed" };
const html = (text) => { const t = document.createElement("template"); t.innerHTML = text; return t.content.firstChild; };
const pullTag = (s) => (s.pull_url ? `<span class="s-pull ${s.pull_status}" title="Pull request #${s.pull_number}: ${PULL[s.pull_status] ?? s.pull_status}">${picker.SIGNS.pull}${s.pull_number}</span>` : "");
/** The last pull request this thread's agent wrote about. */
function pullTold(id) {
  const recent = JSON.stringify(session(id).items.slice(-6).map((it) => it.msg?.content ?? it.body ?? ""));
  return [...recent.matchAll(/https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/g)].at(-1)?.[0] ?? "";
}
const setPull = (id, url) => guard(async () => { picker.close(); await api(`/api/sessions/${id}/pull`, { method: "POST", body: { url } }); await loadSessions(); if (url) toast("Watching it. The thread wakes when it needs something."); })();
const watchPull = guard(async (id) => {
  const url = el("input", { type: "url", value: meta(id).pull_url || pullTold(id), placeholder: "https://github.com/owner/repo/pull/12", ariaLabel: "Pull request" });
  const yes = await dialog((form) => form.append(el("h3", { textContent: "Watch a pull request" }),
    el("p", { textContent: "This thread wakes when checks fail or pass, when a member of the repository reviews or comments, and when it no longer merges. Ichor asks GitHub through gh, about once a minute." }),
    field("Address", url), row(cancel(), el("button", { value: "ok", className: "primary", textContent: "Watch" }))));
  if (yes && url.value.trim()) await setPull(id, url.value.trim());
});
function drawPull(s) {
  const b = $("pull-btn");
  const told = s && !s.pull_url && canWrite() && !inPi(s.id) ? pullTold(s.id) : "";
  b.hidden = !s || (!s.pull_url && !told);
  if (b.hidden) return;
  b.className = `quiet pull ${s.pull_url ? s.pull_status : ""}`;
  b.innerHTML = `${picker.SIGNS.pull}<span></span>`;
  b.lastChild.textContent = s.pull_url ? `#${s.pull_number} ${PULL[s.pull_status] ?? ""}` : `Watch #${told.split("/").pop()}`;
  b.title = s.pull_url || "Wake this thread when its pull request needs something";
  b.onclick = !s.pull_url ? () => setPull(s.id, told) : guard(async () => {
    const pull = await api(`/api/sessions/${s.id}/pull`);
    if (!pull) return;
    picker.open(b, () => [
      picker.heading(`${pull.title || "Pull request"} #${pull.number}`),
      ...[pull.checks && `Checks: ${pull.checks}`, pull.problem && `Can't read it now: ${pull.problem}`, !pull.state && !pull.problem && "Asking GitHub about it…"].filter(Boolean).map((t) => el("p", { className: "p-say", textContent: t })),
      picker.action({ sign: picker.SIGNS.link, title: "Open on GitHub", pick: () => { picker.close(); window.open(pull.url, "_blank", "noopener"); } }),
      ...(canWrite() ? [picker.action({ sign: picker.SIGNS.trash, title: "Stop watching", pick: () => setPull(s.id, "") })] : []),
    ], { kind: "actions" });
  });
}
const PULL_ASK = "Open a pull request for this work. If it isn't on a branch of its own yet, make one. Commit only what belongs to it, push the branch, and use gh pr create with a short title, what changed and how you checked it. Then call watch_pull_request with its address.";
$("open-pr").onclick = guard(async () => {
  const id = view.id;
  const ask = el("textarea", { rows: 6, value: PULL_ASK, ariaLabel: "What to ask for" });
  const agent = harnessInfo(meta(id).harness).name;
  const yes = await dialog((form) => form.append(el("h3", { textContent: "Open a pull request" }), el("p", { textContent: `${agent} commits, pushes to GitHub and opens it. This is what it is asked:` }), ask,
    row(cancel(), el("button", { value: "ok", className: "primary", textContent: `Ask ${agent}` }))));
  if (!yes || !ask.value.trim()) return;
  await api(`/api/sessions/${id}/messages`, { method: "POST", body: { body: ask.value.trim(), queue: true } });
  if (view.id === id) await sync(id);
});

function sessionRow(s, { archived = false, withIcon = false } = {}) {
  const a = el("a", { href: `#/s/${s.id}`, className: `s-row${s.folder_gone ? " old" : ""}${withIcon ? " faced" : ""}` });
  a.dataset.session = s.id;
  if (view.kind === "chat" && view.id === s.id) a.setAttribute("aria-current", "page");
  a.title = s.folder_gone ? "Its folder no longer exists" : titleOf(s);
  const put = canWrite() && el("button", {
    type: "button", className: "s-arch", title: archived ? "Restore from archive" : "Archive", innerHTML: archived ? picker.SIGNS.restore : picker.SIGNS.archive,
    onclick: guard(async (e) => {
      e.preventDefault();
      e.stopPropagation();
      await api(`/api/sessions/${s.id}/archive`, { method: "POST", body: { on: !archived } });
      await loadSessions();
    }),
  });
  if (put) put.setAttribute("aria-label", put.title);
  a.oncontextmenu = (e) => {
    e.preventDefault();
    const at = a.getBoundingClientRect();
    const show = () => picker.openAt(a, e.clientX || at.left + 40, e.clientY || at.bottom, threadActions(s.id));
    // Where this comes as the button goes down, letting go of it would close the menu again.
    if (e.buttons) addEventListener("pointerup", () => setTimeout(show), { once: true }); else show();
  };
  const grid = helperGrid(s.id);
  a.append(...(withIcon ? [tagOf(s)] : []), el("span", { className: "s-title", textContent: titleOf(s) }), ...(grid ? [grid] : []), s.pinned ? el("span", { className: "s-pin", title: "Pinned", innerHTML: picker.SIGNS.pin }) : "", timeOf(s), ...(put ? [put] : []), subLine(s, withIcon));
  return a;
}
let sideBy = localStorage.getItem("ichor_side_by") ?? "project";
const SHOWN_RECENT = 30;
const startThread = () => { location.hash = "#/"; drawBar(); input.focus(); };
const startScratch = () => {
  newFolder = "";
  drawHome();
  if (view.kind === "home") input.focus();
  else startThread();
};
const threadIn = guard(async () => {
  const picked = await chooseFolder(newFolder || "");
  if (!picked) return;
  newFolder = picked;
  localStorage.setItem("ichor_folder", picked);
  drawHome();
  startThread();
});
function sideHead(title, add, menu) {
  const button = (label, sign, onclick) => { const b = el("button", { type: "button", className: "dock-btn", title: label, innerHTML: sign, onclick }); b.setAttribute("aria-label", label); return b; };
  const more = menu && button("More", picker.SIGNS.dots, () => picker.open(more, menu));
  return el("div", { className: "side-sec" }, el("h2", { textContent: title }), ...(add && canWrite() ? [button(add[0], picker.SIGNS.plus, add[1])] : []), ...(more ? [more] : []));
}
const threadMenu = () => [
  picker.heading("Show threads"),
  ...[["recent", picker.SIGNS.clock, "Newest first"], ["project", picker.SIGNS.folder, "By project"]].map(([value, sign, title]) => picker.choice({ value, sign, title, on: sideBy === value, pick: () => { sideBy = value; localStorage.setItem("ichor_side_by", value); picker.close(); drawSide(); } })),
  ...(canWrite() ? [
    ...(canDecide() ? [
      menuAction(picker.SIGNS.scratch, "New thread without a project", startScratch),
      ...(me.role === "owner" ? [menuAction(picker.SIGNS.folder, "New thread in another folder…", threadIn)] : []),
    ] : []),
    menuAction(picker.SIGNS.crown, "New Captain", () => newCaptain()),
  ] : []),
];
/** The first `most` of a list, any that must stay in sight, and a button for the rest. */
function someOf(key, list, most, make, keepActive = true) {
  const open = expanded.has(key);
  const inSight = (s) => busy.has(s.id) || needs(s.id) || (view.kind === "chat" && view.id === s.id);
  return [...list.filter((s, n) => open || n < most || (keepActive && inSight(s))).flatMap(make),
    ...(list.length > most ? [el("button", { className: "more", textContent: open ? "Show fewer" : `Show all ${list.length}`, onclick: () => { open ? expanded.delete(key) : expanded.add(key); drawSide(); } })] : [])];
}
const collapsedProjects = new Set();
let historyOpen = "";
function projectRows(cwd, list, row) {
  const collapsed = collapsedProjects.has(cwd);
  const toggle = el("button", { className: "project-toggle", title: cwd, ariaExpanded: String(!collapsed),
    onclick: () => { if (collapsed) collapsedProjects.delete(cwd); else collapsedProjects.add(cwd); drawSide(); } },
    el("i", { className: "project-chev", innerHTML: picker.SIGNS.next }), projectTag(cwd, list[0].id), el("b", { textContent: folderName(cwd) }), el("small", { textContent: list.length }));
  const add = el("button", { className: "dock-btn", title: "New thread here", ariaLabel: `New thread in ${folderName(cwd)}`, innerHTML: picker.SIGNS.plus,
    onclick: () => { newFolder = cwd; localStorage.setItem("ichor_folder", cwd); drawHome(); startThread(); } });
  const more = el("button", { className: "dock-btn", title: "Project actions", ariaLabel: `Actions for ${folderName(cwd)}`, innerHTML: picker.SIGNS.dots });
  more.onclick = () => picker.open(more, () => {
    const project = list.find((t) => t.cwd === cwd && !t.folder_gone);
    const total = list.reduce((sum, t) => sum + (t.tokens_used || 0), 0);
    return [
      picker.heading(total ? `${tokens(total)} tokens in these threads` : "Project"),
      me.role === "owner" && project && menuAction(picker.SIGNS.folder, "Open in editor", guard(async () => {
        await api(`/api/sessions/${project.id}/editor`, { method: "POST" });
        toast("Opening the project on the computer running Ichor.");
      })),
      menuAction(picker.SIGNS.link, "Copy folder path", () => copyText(cwd, "Copied the folder path.")),
      canWrite() && menuAction(picker.SIGNS.plan, "Usage & limits", () => { location.hash = "#/usage"; }),
    ];
  }, { kind: "actions" });
  const head = el("div", { className: "group" }, toggle, more, ...(canWrite() ? [add] : []));
  return collapsed ? [head] : [head, el("div", { className: "project-items" }, ...someOf(cwd, list, SHOWN, row))];
}
const finished = (s) => isSettled(s, busy.has(s.id) || needs(s.id));
const safeToArchive = (s) => finished(s) && !snoozes.has(s.id) && !store.get(s.id)?.draft?.trim() &&
  !(view.kind === "chat" && view.id === s.id && input.value.trim());
function archiveSettledButton(list) {
  const archive = el("button", { className: "dock-btn", title: "Archive all settled threads", ariaLabel: "Archive all settled threads", innerHTML: picker.SIGNS.archive });
  archive.onclick = guard(async () => {
    const yes = await dialog((form) => form.append(el("h3", { textContent: `Archive ${list.length} settled thread${list.length === 1 ? "" : "s"}?` }),
      el("p", { textContent: "Only explicitly settled threads move to Archive. Threads with drafts, pending work or open pull requests stay in place." }),
      row(cancel(), el("button", { className: "primary", value: "ok", textContent: "Archive all" }))));
    if (!yes) return;
    const ids = list.map((t) => meta(t.id)).filter((t) => t && safeToArchive(t)).map((t) => t.id);
    const moved = await api("/api/archive-settled", { method: "POST", body: { ids } });
    await loadSessions();
    if (view.kind === "chat" && moved.includes(view.id)) startThread();
    toast(`Archived ${moved.length} thread${moved.length === 1 ? "" : "s"}.`);
  });
  return archive;
}
// Keep both controls reachable regardless of how far the project list has scrolled.
function drawHistory(done, archived, sleeping) {
  const box = $("thread-history");
  const previous = box.querySelector(".history-list:not([hidden])");
  const scroll = previous?.scrollTop || 0;
  const sections = [];
  const section = (id, label, icon, list) => {
    if (!list.length) {
      if (historyOpen === id) historyOpen = "";
      return;
    }
    const open = historyOpen === id;
    const toggle = el("button", { type: "button", id: id + "-toggle", className: "arch-toggle", ariaExpanded: String(open),
      onclick: () => {
        historyOpen = open ? "" : id;
        drawHistory(done, archived, sleeping);
        $(id + "-toggle").focus({ preventScroll: true });
      } }, html(icon), el("span", { textContent: label }), el("em", { textContent: list.length }), html(picker.SIGNS.next));
    toggle.setAttribute("aria-controls", id + "-list");
    const head = el("div", { className: "history-head " + id + "-head" }, toggle);
    if (id === "settled" && canWrite()) head.append(archiveSettledButton(list));
    const rows = el("div", { id: id + "-list", className: "history-list", hidden: !open });
    if (open) rows.append(...list.map((s) => sessionRow(s, { archived: id === "archive" })));
    sections.push(head, rows);
  };
  section("snoozed", "Snoozed", picker.SIGNS.clock, sleeping);
  section("settled", "Settled", picker.SIGNS.tick, done);
  section("archive", "Archive", picker.SIGNS.archive, archived);
  box.hidden = !sections.length;
  box.replaceChildren(...sections);
  const current = box.querySelector(".history-list:not([hidden])");
  if (current && current.id === previous?.id) current.scrollTop = scroll;
}
function drawSide() {
  projectNames.clear();
  for (const s of sessions) {
    if (s.scratch || s.project_name) projectNames.set(s.cwd, s.scratch ? "No project" : s.project_name);
  }
  $("me").textContent = me.name;
  $("go-plugins").classList.toggle("news", appNews.size > 0);
  refreshSnoozes();
  const { sleeping, archived, teams, done, pinned, regular, under } = sidebarGroups(sessions, snoozes, finished);
  const nested = (c) => { const b = sessionRow(c); b.classList.add("helper"); return b; };
  $("go-automations").hidden = !canWrite();
  $("go-automations").toggleAttribute("aria-current", view.kind === "automations");
  $("go-plugins").toggleAttribute("aria-current", view.kind === "plugins" || view.kind === "app");
  $("go-github").hidden = !canDecide();
  $("go-github").toggleAttribute("aria-current", view.kind === "github");
  $("go-usage").hidden = !canWrite();
  $("go-usage").toggleAttribute("aria-current", view.kind === "usage");
  $("settings").toggleAttribute("aria-current", view.kind === "settings");
  $("new-thread").hidden = !canWrite();
  const row = (s) => [sessionRow(s), ...someOf(`crew ${s.id}`, under(s), SHOWN, (c) => [nested(c)])];
  const scratch = sideBy === "project" ? regular.filter((s) => s.scratch) : [];
  const projects = scratch.length ? regular.filter((s) => !s.scratch) : regular;
  const scroll = $("sessions").parentElement.scrollTop;
  $("sessions").replaceChildren(
    ...(pinned.length ? [sideHead("Pinned"), ...pinned.flatMap(row)] : []),
    ...(scratch.length ? [sideHead("No project", canDecide() ? ["New thread without a project", startScratch] : null),
      ...someOf("scratch", scratch, SHOWN, row)] : []),
    sideHead(sideBy === "project" ? "Projects" : "Recent threads", null, threadMenu),
    ...(sideBy === "project"
      ? [...Map.groupBy(projects, projectOf)].flatMap(([cwd, list]) => projectRows(cwd, list, row))
      : someOf("threads", regular, SHOWN_RECENT, row)),
    ...(projects.length ? [] : [el("p", { className: "s-none", textContent: scratch.length ? "No active project threads." : pinned.length ? "All active threads are pinned." : "No active threads." })]),
    ...(teams.length ? [sideHead("Captains", ["New Captain", () => newCaptain()]), ...someOf("teams", teams, SHOWN, (s) => [
      sessionRow(s, { withIcon: true }),
      ...someOf(`crew ${s.id}`, under(s), SHOWN, (c) => [nested(c)]),
    ])] : []),
  );
  drawHistory(done, archived, sleeping);
  $("sessions").parentElement.scrollTop = scroll;
  drawNeeds();
  drawHome();
}
// ---- What can be done with a thread ----

const promoteScratch = guard(async (s) => {
  const name = el("input", { value: s.title.slice(0, 60), placeholder: "Project name", ariaLabel: "Project name", required: true, maxLength: 80 });
  const yes = await dialog((form) => {
    form.append(el("h3", { textContent: "Turn into project" }), name,
      el("p", { className: "dlg-hint", textContent: "Keep this conversation and its files in place. Threads sharing this folder will appear together under the new name." }),
      el("code", { className: "scratch-path", textContent: s.cwd }),
      row(cancel(), el("button", { value: "ok", className: "primary", textContent: "Create project" })));
    setTimeout(() => name.select());
  });
  if (!yes || !name.value.trim()) return;
  await api(`/api/sessions/${s.id}/promote`, { method: "POST", body: { title: name.value.trim() } });
  await loadSessions();
  toast("Project created. Files stayed in place.");
});
const scratchActions = (s) => s?.scratch ? [
  ...(canDecide() && !s.folder_gone ? [menuAction(picker.SIGNS.folder, "Turn into project…", () => promoteScratch(s))] : []),
  menuAction(picker.SIGNS.link, "Copy scratch folder path", () => copyText(s.cwd, "Copied the folder path.")),
] : [];

const renameThread = guard(async (id) => {
  const name = el("input", { value: titleOf(meta(id)), ariaLabel: "Title", maxLength: 200 });
  const yes = await dialog((form) => { form.append(el("h3", { textContent: "Rename" }), name, row(cancel(), el("button", { value: "ok", className: "primary", textContent: "Rename" }))); setTimeout(() => name.select()); });
  if (!yes || !name.value.trim()) return;
  await api(`/api/sessions/${id}/title`, { method: "POST", body: { title: name.value } });
  await loadSessions();
});
const copyText = guard(async (text, said) => { await navigator.clipboard.writeText(text); toast(said); });
const menuAction = (sign, title, run, more = {}) => picker.action({ sign, title, pick: () => { picker.close(); guard(run)(); }, ...more });
/** The menu of a thread, which opens where it was right-clicked. */
function threadActions(id) {
  let page = "main";
  const post = (what, body) => async () => { await api(`/api/sessions/${id}/${what}`, { method: "POST", body }); await loadSessions(); };
  return () => {
    const s = meta(id);
    if (!s) return [];
    const open = [menuAction(picker.SIGNS.link, "Copy link", () => copyText(`${location.origin}/#/s/${id}`, "Copied the link.")), menuAction(picker.SIGNS.hash, "Copy ID", () => copyText(id, "Copied the ID."))];
    if (!canWrite()) return open;
    const captains = sessions.filter((c) => c.is_lead && !c.archived && c.id !== id);
    if (page === "crew") return [picker.heading("Join the crew of"), ...captains.map((c) => menuAction(picker.SIGNS.crown, titleOf(c), post("crew", { captain: c.id })))];
    const own = !inPi(id);
    const here = view.kind === "home" || (view.kind === "chat" && view.id !== id && !readOnly(view.id));
    return [
      ...scratchActions(s),
      settleAction(s),
      snoozeAction(s),
      menuAction(picker.SIGNS.pin, s.pinned ? "Unpin" : "Pin", post("pin", { on: !s.pinned })),
      ...(here ? [menuAction(picker.SIGNS.hash, view.kind === "home" ? "Mention in the new thread" : "Mention in this thread", () => mentionThread(id))] : []),
      menuAction(picker.SIGNS.plus, "New thread about this", async () => { newFolder = s.scratch && canDecide() ? "" : s.cwd; location.hash = "#/"; setTimeout(() => { drawHome(); mentionThread(id); }); }),
      ...(own ? [picker.rule(),
        menuAction(picker.SIGNS.pull, s.pull_url ? "Watch another pull request…" : "Watch a pull request…", () => watchPull(id)),
        menuAction(picker.SIGNS.rename, "Rename…", () => renameThread(id)),
        menuAction(picker.SIGNS.fork, "Fork", async () => { const made = await api(`/api/sessions/${id}/fork`, { method: "POST", body: { message_id: 0 } }); await loadSessions(); location.hash = `#/s/${made.id}`; }),
      ] : []),
      ...(own && s.is_lead ? [menuAction(picker.SIGNS.crown, "Captain's rules and notes…", () => editCaptain(id)), ...(me.role === "owner" ? [menuAction(picker.SIGNS.crown, "Share this Captain…", () => shareCaptain(id))] : []), menuAction(picker.SIGNS.crown, "Turn back into a thread", post("lead", { on: false }))]
        : own && s.parent_id ? [menuAction(picker.SIGNS.crown, meta(s.parent_id)?.is_lead ? "Remove from the crew" : "Separate from its thread", post("crew", { captain: "" }))]
        : own ? [menuAction(picker.SIGNS.crown, "Make it a Captain…", () => newCaptain(id)), ...(captains.length ? [picker.action({ sign: picker.SIGNS.crown, title: "Add to a crew", more: true, pick: () => { page = "crew"; picker.refresh(); } })] : [])] : []),
      picker.rule(), ...open, picker.rule(),
      menuAction(s.archived ? picker.SIGNS.restore : picker.SIGNS.archive, s.archived ? "Restore" : "Archive", post("archive", { on: !s.archived })),
      ...(inPi(id) ? [] : [menuAction(picker.SIGNS.trash, "Delete…", () => deleteThread(id), { danger: true })]),
    ];
  };
}

// ---- Captains: threads that last, and run others ----

/** Agents to choose from, with the models known of each: `value` is `{ harness, model, model_name, effort }`. */
function agentChoice(value) {
  const agent = el("select", { ariaLabel: "Agent" }, ...harnesses.filter((h) => h.available).map((h) => el("option", { value: h.id, textContent: h.name })));
  const model = el("select", { ariaLabel: "Model" }), effort = el("select", { ariaLabel: "Effort" });
  const modelsOf = () => modelsFor(harnessInfo(agent.value));
  const drawEffort = () => {
    const levels = modelsOf().find((m) => modelKey(m) === model.value)?.levels ?? [];
    effort.replaceChildren(el("option", { value: "", textContent: "Usual effort" }), ...levels.map((l) => el("option", { value: l, textContent: picker.levelName(l) })));
    effort.hidden = !levels.length;
  };
  const drawModels = () => { model.replaceChildren(el("option", { value: "", textContent: "Usual model" }), ...modelsOf().map((m) => el("option", { value: modelKey(m), textContent: displayModel(m) }))); drawEffort(); };
  agent.onchange = drawModels;
  model.onchange = drawEffort;
  if (value.harness) agent.value = value.harness;
  drawModels();
  if (value.model) model.value = value.model;
  drawEffort();
  if (value.effort) effort.value = value.effort;
  return { node: el("div", { className: "a-pick" }, agent, model, effort), read: () => ({ harness: agent.value, model: model.value, model_name: model.value ? model.selectedOptions[0].textContent : "", effort: effort.value }) };
}
const field = (label, control, hint) => el("label", { className: "a-field" }, el("span", { textContent: label }), control, ...(hint ? [el("small", { textContent: hint })] : []));
/** The folders Ichor knows, to choose one from. */
function folderChoice(start) {
  const known = [...new Set([start, ...sessions.filter((s) => !s.scratch && !s.folder_gone && !ownCopy(s.id)).map((s) => s.cwd)])].slice(0, 40);
  const node = el("select", { ariaLabel: "Folder" }, ...known.map((f) => el("option", { value: f, title: f, textContent: f ? `${folderName(f)}  (${f.length > 46 ? `…${f.slice(-44)}` : f})` : "Ichor's own folder" })));
  node.value = start;
  return { node, read: () => node.value };
}
/** What a Captain that writes its own rules is asked first. Any agent can do it, as all have the tool. */
const SET_UP = "Set yourself up for your purpose. Look around this project first, just enough to know what it is and how it is built and checked. Then use write_note to write your rules in AGENTS.md and the rules for your crew in CREW.md: a handful of short ones each, made for this project and your purpose, and say what needs my word first. Change nothing else, and start no threads yet. End with a short summary of your rules, and ask me what you still need to know.";
/** Makes a Captain: a new thread, or `from`, which keeps what was said in it. */
const newCaptain = guard(async (from = "") => {
  const kits = await api("/api/captains");
  const name = el("input", { placeholder: "Mobile", value: from ? titleOf(meta(from)) : "", ariaLabel: "Name", required: true });
  const about = el("textarea", { rows: 3, placeholder: "The iOS app: split the work, keep track of it, and tell me what needs a decision.", ariaLabel: "What it is for" });
  const rules = el("div");
  const starts = [{ title: "Custom", description: "Start with your own brief" }, ...kits];
  const draftRules = el("input", { type: "checkbox", checked: !from });
  const draftLabel = el("label", { className: "tick" }, draftRules, "Have the agent draft rules from this brief");
  draftRules.onchange = () => choose(start);
  let start = starts[0], filled = ["", ""];
  const go = el("button", { value: "ok", className: "primary" });
  const choose = (k) => {
    start = k;
    // What someone wrote themselves stays.
    const next = k.name ? [k.title, k.about] : ["", ""];
    [name, about].forEach((box, n) => { if (!box.value || box.value === filled[n]) box.value = next[n]; });
    filled = next;
    const write = !k.name && draftRules.checked;
    about.required = write;
    go.textContent = write ? "Create and set up" : from ? "Make it a Captain" : "Create";
    rules.replaceChildren(...(k.name ? kitRules(k, false) : [draftLabel, el("p", { className: "g-note", textContent: write ? "Runs one turn now. You can edit the rules afterwards." : "No agent runs until you send a message." })]));
  };
  const cards = el("div", { className: "kits", role: "radiogroup", ariaLabel: "Start from" }, ...starts.map((k, n) => {
    const radio = el("input", { type: "radio", name: "start", checked: !n, onchange: () => choose(k) });
    const source = k.plugin && (plugins.find((p) => p.id === k.plugin)?.title ?? k.plugin);
    return el("label", { className: "kit" }, radio, captainAvatar(k.name || k.title), el("b", { textContent: k.title }), el("small", { textContent: [k.description, source && `from ${source}`].filter(Boolean).join(" · ") }));
  }));
  const pick = from ? null : agentChoice({ harness: newHarness });
  const folder = from ? null : folderChoice(newFolder ?? "");
  choose(start);
  const yes = await dialog((form) => { form.className = "captain"; form.append(
    el("h3", { textContent: from ? "Make it a Captain" : "New Captain" }),
    el("p", { textContent: "Give your Captain a job. It delegates work to other threads, reviews their reports and brings decisions back to you." }),
    cards, field("Name", name), field("What it is for", about), rules,
    ...(from ? [] : [field("Agent", pick.node), field("Folder", folder.node)]),
    row(cancel(), go)); });
  if (!yes) return;
  let id = from;
  if (!id) id = (await api("/api/sessions", { method: "POST", body: { title: name.value.trim(), cwd: folder.read(), harness: pick.read().harness } })).id;
  else if (name.value.trim() !== titleOf(meta(id))) await api(`/api/sessions/${id}/title`, { method: "POST", body: { title: name.value } });
  await api(`/api/sessions/${id}/lead`, { method: "POST", body: { on: true, about: about.value } });
  const used = start.name ? start : null;
  // Someone who makes a thread a Captain may have given it rules before.
  for (const [note, text] of used ? [["AGENTS.md", used.rules], ["CREW.md", used.crew_rules]] : []) if (text) await api(`/api/sessions/${id}/notes`, { method: "POST", body: { name: note, text } });
  await loadSessions();
  // The model is chosen in the thread, as for any other.
  const chosen = pick?.read();
  if (chosen?.model) { const [provider, ...rest] = chosen.model.split("/"); const known = harnesses.find((h) => h.id === chosen.harness)?.models?.find((m) => modelKey(m) === chosen.model); session(id).want = { harness: chosen.harness, provider, id: rest.join("/"), name: chosen.model_name, levels: known?.levels ?? [], level: chosen.effort }; }
  location.hash = `#/s/${id}`;
  if (!used && draftRules.checked) await api(`/api/sessions/${id}/messages`, { method: "POST", body: { body: SET_UP, model: chosen?.model ?? "", thinking: chosen?.effort ?? "" } });
  if (used?.budget_micros || used?.crew) {
    await loadGoals(id);
    const limits = await askLimits(id, `Limits for ${name.value.trim()}`, [`${used.title} proposes these. Change them as you like.`], "Set limits", { ask_micros: used.budget_micros, ask_crew: used.crew });
    if (limits) { await api(`/api/sessions/${id}/limits`, { method: "POST", body: limits }); await loadGoals(id); }
  }
});
/** The rules a Captain to start from brings, to read before using it. */
function kitRules(k, open = true) {
  const parts = [["Its rules", k.rules], ["Rules for its crew", k.crew_rules]].filter(([, text]) => text);
  return parts.map(([label, text]) => el("details", { className: "plugin-files", open }, el("summary", { textContent: label }), el("pre", { className: "plugin-preview", textContent: text })));
}
/** Saves a Captain as a plugin for others. Its plan, goals and chat stay here. */
const shareCaptain = guard(async (id) => {
  const notes = await api(`/api/sessions/${id}/notes`);
  const area = (label, value, rows) => el("textarea", { rows, value, ariaLabel: label });
  const noteOf = (name) => notes.find((n) => n.name === name)?.text ?? "";
  const title = el("input", { value: titleOf(meta(id)).slice(0, 60), ariaLabel: "Name", required: true, maxLength: 60 });
  const slug = el("input", { value: titleOf(meta(id)).toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 41).replace(/^-|-$/g, ""), ariaLabel: "Id", required: true, pattern: "[a-z0-9][a-z0-9\\-]{0,40}", title: "Small letters, digits and dashes" });
  const about = area("What it is for", meta(id).about, 3), rules = area("Its rules", noteOf("AGENTS.md"), 6), crew = area("Rules for its crew", noteOf("CREW.md"), 6);
  about.required = true;
  await loadGoals(id);
  const limits = session(id).goals.limits;
  const number = (label, value, max) => el("input", { type: "number", min: 0, max, step: 1, value: value || "", placeholder: "None", ariaLabel: label });
  const budget = number("Proposed budget", Math.round(limits.budget_micros / 1e6), 100000), most = number("Proposed threads at once", limits.crew, 16);
  const yes = await dialog((form) => { form.className = "captain"; form.append(el("h3", { textContent: "Share this Captain" }),
    el("p", { textContent: "This is all that others get. Take out names, addresses and anything private. Changes here don't change your Captain, and its plan, goals and chat are left out." }),
    field("Name", title), field("Plugin id", slug), field("What it is for", about), field("Its rules · AGENTS.md", rules), field("Rules for its crew · CREW.md", crew),
    field("Proposed budget in dollars", budget, "Whoever uses it decides."), field("Proposed threads at once", most),
    row(cancel(), el("button", { value: "ok", className: "primary", textContent: "Save as a plugin" }))); });
  if (!yes) return;
  const folder = await api("/api/captains", { method: "POST", body: { id: slug.value, title: title.value, about: about.value, rules: rules.value, crew_rules: crew.value, budget: Number(budget.value), crew: Number(most.value) } });
  await dialog((form) => form.append(el("h3", { textContent: "Saved as a plugin" }), el("p", { textContent: "Put this folder in a git repository, and others can add its address in Plugins → Add from Git." }), el("pre", { className: "plugin-preview", textContent: folder }),
    row(el("button", { value: "ok", className: "primary", textContent: "Done" }))));
});
const NOTES = { "AGENTS.md": ["Its rules", "What it must keep to, such as what needs your word first."], "CREW.md": ["Rules for its crew", "Every thread it starts reads these."], "NOTES.md": ["Its plan", "It keeps this itself."] };
const editCaptain = guard(async (id) => {
  const notes = await api(`/api/sessions/${id}/notes`);
  const textOfNote = (name) => notes.find((n) => n.name === name)?.text ?? "";
  const about = el("textarea", { rows: 2, value: meta(id).about, ariaLabel: "What it is for" });
  const boxes = Object.entries(NOTES).map(([name, [label, hint]]) => [name, field(`${label} · ${name}`, el("textarea", { rows: name === "NOTES.md" ? 7 : 4, value: textOfNote(name), ariaLabel: label }), hint)]);
  const yes = await dialog((form) => { form.className = "captain"; form.append(el("h3", { textContent: titleOf(meta(id)) }), field("What it is for", about), ...boxes.map(([, box]) => box), row(cancel(), el("button", { value: "ok", className: "primary", textContent: "Save" }))); });
  if (!yes) return;
  if (about.value !== meta(id).about) await api(`/api/sessions/${id}/lead`, { method: "POST", body: { on: true, about: about.value } });
  for (const [name, box] of boxes) { const text = box.querySelector("textarea").value; if (text !== textOfNote(name)) await api(`/api/sessions/${id}/notes`, { method: "POST", body: { name, text } }); }
  await loadSessions();
  toast("Saved. It hears about changed rules with your next message.");
});
// ---- Goals of a Captain, and what it may spend on them ----

async function loadGoals(id) {
  session(id).goals = await api(`/api/sessions/${id}/goals`);
  drawGoals();
}
const plainNumber = (n) => `${Math.round(n * 100) / 100}`;
/** "2M", "500k" or "1200" as a number; 0 for nothing, and NaN for what is no count. */
function countIn(text) {
  const m = /^\s*([\d.]+)\s*([km]?)\s*$/i.exec(text);
  return !text.trim() ? 0 : m ? Math.round(m[1] * { "": 1, k: 1e3, m: 1e6 }[m[2].toLowerCase()]) : NaN;
}
/** Asks what a Captain may use. `ask` is what its goal proposes. Returns null when someone changed their mind. */
async function askLimits(id, title, say, go, ask = {}) {
  const now = session(id).goals.limits;
  const dollars = ask.ask_micros || now.budget_micros || (ask.id ? 5e6 : 0), most = ask.ask_tokens || now.token_limit;
  const money = el("input", { type: "number", min: 0, step: "0.01", value: dollars ? dollars / 1e6 : "", placeholder: "No limit", ariaLabel: "Dollars" });
  const count = el("input", { value: most ? tokens(most) : "", placeholder: "No limit, or such as 2M", ariaLabel: "Tokens" });
  const crew = el("input", { type: "number", min: 1, max: 16, step: 1, required: true, value: ask.ask_crew || now.crew, ariaLabel: "Threads at once" });
  const yes = await dialog((form) => form.append(el("h3", { textContent: title }), ...say.map((textContent) => el("p", { textContent })),
    field("Dollars at API prices", money, "Only agent-reported costs count. Use a token limit for estimated usage."), field("Tokens", count), field("Threads that work at once", crew),
    el("p", { className: "g-note", textContent: "Counts from now on, for the Captain and its crew. At the limit nothing new starts; turns that already run finish." }),
    row(cancel(), el("button", { value: "ok", className: "primary", textContent: go }))));
  if (!yes) return null;
  const token_limit = countIn(count.value);
  if (Number.isNaN(token_limit)) throw new Error("Write tokens as a number, such as 500k or 2M.");
  return { budget_micros: Math.round(Number(money.value || 0) * 1e6), token_limit, crew: Number(crew.value) };
}
let goalsShown = "";
function drawGoals() {
  const id = view.kind === "chat" && meta(view.id)?.is_lead ? view.id : "";
  const v = id && session(id).goals, host = $("goals");
  const limited = v && (v.limits.budget_micros > 0 || v.limits.token_limit > 0);
  host.hidden = !v || (!v.goals.length && !limited);
  const is = host.hidden ? "" : JSON.stringify([id, v]);
  if (is === goalsShown) return; // drawing it anew would pour the blood again
  goalsShown = is;
  if (host.hidden) return host.replaceChildren();
  const act = (g, action, limits) => guard(async () => { picker.close(); await api(`/api/sessions/${id}/goals/${g.id}`, { method: "POST", body: { action, limits } }); await loadSessions(); await loadGoals(id); })();
  const launch = guard(async (g) => { const limits = await askLimits(id, "Launch this goal", [g.title, `Reached when: ${g.proof}`], "Launch", g); if (limits) await act(g, "launch", limits); });
  const STATE = { proposed: "Proposed", paused: "Paused", done: "Reached", ended: "Ended" };
  const rowOf = (g) => {
    const metric = g.kind === "metric", share = metric ? Math.min(1, Math.max(0, (g.value - g.baseline) / (g.target - g.baseline))) : 0;
    const more = el("button", { type: "button", className: "quiet g-more", innerHTML: picker.SIGNS.dots, ariaLabel: "More" });
    more.onclick = () => picker.open(more, () => [
      ...(g.status === "active" ? [picker.action({ sign: picker.SIGNS.clock, title: "Pause", pick: () => act(g, "pause") })] : []),
      ...(["active", "paused"].includes(g.status) ? [picker.action({ sign: picker.SIGNS.tick, title: "End it", pick: () => act(g, "end") })] : []),
      picker.action({ sign: picker.SIGNS.trash, title: g.status === "proposed" ? "Dismiss" : "Remove", danger: true, pick: () => act(g, "delete") }),
    ], { kind: "actions" });
    return el("div", { className: `goal ${g.status}` },
      el("div", { className: "g-head" }, el("strong", { textContent: g.title, title: g.title }),
        ...(metric ? [el("span", { className: "g-num", textContent: `${plainNumber(g.status === "proposed" ? g.baseline : g.value)}${g.unit} → ${plainNumber(g.target)}${g.unit}` })] : []),
        ...(STATE[g.status] ? [el("span", { className: `plan-badge ${{ proposed: "draft", done: "done" }[g.status] ?? ""}`, textContent: STATE[g.status] })] : []),
        ...(canWrite() ? [...(g.status === "proposed" ? [el("button", { type: "button", className: "primary", textContent: "Launch…", onclick: () => launch(g) })] : g.status === "paused" ? [el("button", { type: "button", textContent: "Go on", onclick: () => act(g, "resume") })] : []), more] : [])),
      ...(metric && ["active", "paused", "done"].includes(g.status) ? [picker.gauge(share, `${Math.round(share * 100)}% of the way`)] : []),
      ...(g.progress || g.status === "proposed" ? [el("p", { textContent: g.status === "proposed" ? `Reached when: ${g.proof}` : g.progress })] : []));
  };
  const l = v.limits;
  const used = [l.budget_micros > 0 ? `${money(l.spent_micros)} of ${money(l.budget_micros)}` : l.spent_micros > 0 && money(l.spent_micros), `${tokens(l.tokens)}${l.token_limit > 0 ? ` of ${tokens(l.token_limit)}` : ""} tokens`, `up to ${l.crew} threads`].filter(Boolean).join(" · ");
  const share = Math.max(l.budget_micros > 0 ? l.spent_micros / l.budget_micros : 0, l.token_limit > 0 ? l.tokens / l.token_limit : 0);
  host.replaceChildren(...v.goals.filter((g) => g.status !== "ended").map(rowOf),
    el("div", { className: `g-used${share >= 1 ? " low" : ""}` }, ...(limited ? [html(picker.vial(1 - share))] : []), el("span", { textContent: share >= 1 ? `Budget used up: ${used}` : used }), el("span", { className: "grow" }),
      ...(canWrite() ? [el("button", { type: "button", className: "quiet", textContent: "Limits…", onclick: guard(async () => { const limits = await askLimits(id, "What it may use", [], "Save"); if (limits) { await api(`/api/sessions/${id}/limits`, { method: "POST", body: limits }); await loadGoals(id); } }) })] : [])));
}
const CAPTAIN_COMMANDS = [{ name: "goal", description: "Propose something to reach, with a way to prove it" }, { name: "swarm", description: "Plan waves of threads that work on one goal at the same time" }];

/** What other threads need from a person, above the message box. */
function drawNeeds() {
  const list = view.kind === "chat" ? sessions.filter((s) => s.id !== view.id && needs(s.id)) : [];
  $("needs").hidden = !list.length;
  $("needs").replaceChildren(...(list.length ? [el("b", { textContent: "Needs you" })] : []), ...list.slice(0, 4).map((s) => el("a", { href: `#/s/${s.id}` }, el("span", { textContent: titleOf(s) }), el("small", { textContent: needs(s.id) }))));
}

// ---- Automations: prompts that start by themselves ----

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** A schedule in words, where it is one of the usual kinds. */
function scheduleText(cron) {
  if (!cron) return "Only by hand or webhook";
  const [m, h, d, mo, w] = cron.split(/\s+/);
  const at = /^\d+$/.test(m) && /^\d+$/.test(h) ? `${h.padStart(2, "0")}:${m.padStart(2, "0")}` : null;
  if (at && d === "*" && mo === "*") return w === "*" ? `Every day at ${at}` : w === "1-5" ? `Every weekday at ${at}` : /^[0-7]$/.test(w) ? `Every ${DAYS[w % 7]} at ${at}` : cron;
  if (/^\d+$/.test(m) && h === "*" && d === "*" && mo === "*" && w === "*") return `Every hour at :${m.padStart(2, "0")}`;
  return cron;
}
let automations = [], automationPresets = [];
const loadAutomations = guard(async () => {
  if (!canWrite()) { automations = []; automationPresets = []; return drawAutomations(); }
  const [list, presets] = await Promise.all([api("/api/automations"), automationPresets.length ? automationPresets : api("/api/automations/presets").catch(() => [])]);
  automations = list;
  automationPresets = presets;
  drawAutomations();
});
function drawAutomations() {
  const page = $("automations").firstElementChild;
  const body = (a, more) => { const { id, name, prompt, cwd, harness, model, model_name, effort, mode, cron, max_per_day } = a; return { id, name, prompt, cwd, harness, model, model_name, effort, mode, cron, max_per_day, enabled: a.enabled === 1, single: a.single === 1, ...more }; };
  const presetGrid = automationPresets.length ? [
    el("div", { className: "a-sec" }, el("h3", { textContent: automations.length ? "Templates" : "Start from a preset" }),
      el("small", { textContent: "Click any preset to customize its schedule, agent, or folder." })),
    el("div", { className: "a-presets" }, ...automationPresets.map((p) => el("button", {
      type: "button", className: "a-preset",
      onclick: () => editAutomation(null, p),
    },
      el("div", { className: "a-preset-top" }, el("b", { textContent: p.name }), el("small", { textContent: scheduleText(p.cron) })),
      el("p", { textContent: p.summary }),
      el("span", { className: "a-preset-meta", textContent: `${MODE[p.mode]?.[0] ?? p.mode}${p.single ? " · Same thread" : " · Fresh thread"}` })))),
  ] : [];
  page.replaceChildren(
    el("div", { className: "a-head" }, el("h2", { textContent: "Automations" }), el("button", { type: "button", className: "primary", textContent: "New automation", onclick: () => editAutomation() })),
    el("p", { className: "a-lead", textContent: "Prompts that run on a schedule, via webhook, or on demand while Ichor is running." }),
    ...automations.map(({ automation: a, next_at, runs }) => {
      const on = el("input", { type: "checkbox", checked: a.enabled === 1, ariaLabel: `${a.name} is on` });
      on.onchange = guard(async () => { await api("/api/automations", { method: "POST", body: body(a, { enabled: on.checked }) }); await loadAutomations(); });
      const play = el("button", { type: "button", className: "dock-btn", title: "Run now", innerHTML: picker.SIGNS.play, onclick: guard(async () => { const id = await api(`/api/automations/${a.id}/run`, { method: "POST" }); await loadSessions(); location.hash = `#/s/${id}`; }) });
      play.setAttribute("aria-label", `Run ${a.name} now`);
      const last = runs[0];
      return el("div", { className: `a-row${a.enabled ? "" : " off"}` },
        el("label", { className: "a-switch" }, on, el("i")),
        el("button", { type: "button", className: "a-open", onclick: () => editAutomation(a) }, el("b", { textContent: a.name }),
          el("span", { textContent: [scheduleText(a.cron), a.hook && "webhook", harnessInfo(a.harness).name + (a.model_name ? ` · ${a.model_name}` : ""), a.cwd && folderName(a.cwd)].filter(Boolean).join("  ·  ") })),
        el("span", { className: "a-when" }, ...(next_at ? [el("small", { textContent: `next in ${until(next_at)}` })] : []),
          ...(last ? [last.session_id ? el("a", { href: `#/s/${last.session_id}`, textContent: `ran ${shortAgo(last.at)}${shortAgo(last.at) === "now" ? "" : " ago"}` }) : el("small", { className: "bad", textContent: "didn't start", title: last.problem })] : [])),
        play);
    }),
    ...presetGrid);
}
const editAutomation = guard(async (a, preset = null) => {
  const src = a ?? preset;
  const name = el("input", { value: src?.name ?? "", placeholder: "Nightly check", ariaLabel: "Name", required: true });
  const prompt = el("textarea", { rows: 4, value: src?.prompt ?? "", placeholder: "Run the tests. If any fail, find the cause and fix it, and tell me what it was.", ariaLabel: "Prompt", required: true });
  const kinds = { "": "Only by hand or webhook", day: "Every day", work: "Every weekday", week: "Every week", hour: "Every hour", own: "Own schedule" };
  const kind = el("select", { ariaLabel: "When" }, ...Object.entries(kinds).map(([value, textContent]) => el("option", { value, textContent })));
  const day = el("select", { ariaLabel: "Day" }, ...DAYS.map((textContent, value) => el("option", { value, textContent })));
  const time = el("input", { type: "time", value: "09:00", ariaLabel: "Time" });
  const own = el("input", { value: "0 9 * * 1-5", ariaLabel: "Schedule", spellcheck: false });
  const show = () => { day.hidden = kind.value !== "week"; time.hidden = !["day", "work", "week"].includes(kind.value); own.hidden = kind.value !== "own"; };
  const setSchedule = (cron, isExisting) => {
    const [m = "0", h = "9", , , w = "*"] = (cron ?? "").split(/\s+/).map((x) => x || undefined);
    const plain = /^\d+$/.test(m) && /^\d+$/.test(h);
    kind.value = !cron ? (isExisting ? "" : "day") : scheduleText(cron) === cron ? "own" : h === "*" ? "hour" : w === "1-5" ? "work" : w === "*" ? "day" : "week";
    day.value = /^[0-7]$/.test(w) ? w % 7 : 1;
    time.value = plain ? `${h.padStart(2, "0")}:${m.padStart(2, "0")}` : "09:00";
    own.value = cron || "0 9 * * 1-5";
    show();
  };
  kind.onchange = show;
  setSchedule(src?.cron, Boolean(a));
  const cronOf = () => { const [hh, mm] = time.value.split(":").map(Number); return { "": "", day: `${mm} ${hh} * * *`, work: `${mm} ${hh} * * 1-5`, week: `${mm} ${hh} * * ${day.value}`, hour: "0 * * * *", own: own.value }[kind.value]; };
  const pick = agentChoice(a ?? { harness: newHarness, model: "" });
  const folder = folderChoice(a?.cwd ?? newFolder ?? "");
  const mode = el("select", { ariaLabel: "What it may do" }, ...Object.entries(MODE).map(([value, [title]]) => el("option", { value, textContent: title })));
  mode.value = src?.mode ?? "edit";
  const single = el("input", { type: "checkbox", checked: Boolean(a ? a.single === 1 : preset?.single) });
  const most = el("input", { type: "number", min: 0, value: a?.max_per_day ?? 0, ariaLabel: "Runs a day" });
  const hook = el("div", { className: "a-hook" });
  const drawHook = (secret) => {
    const has = secret ?? a?.hook;
    hook.replaceChildren(...(secret ? [el("input", { readOnly: true, value: `${location.origin}/api/hooks/${secret}`, onclick: (e) => e.target.select() }), el("small", { textContent: "This address is shown only now. Whoever has it can start this automation." })] : []),
      el("button", { type: "button", textContent: has ? "New address" : "Make an address", onclick: guard(async () => { a.hook = 1; drawHook(await api(`/api/automations/${a.id}/hook`, { method: "POST", body: { on: true } })); }) }),
      ...(has ? [el("button", { type: "button", textContent: "Take it away", onclick: guard(async () => { await api(`/api/automations/${a.id}/hook`, { method: "POST", body: { on: false } }); a.hook = 0; drawHook(); }) })] : []));
  };
  if (a) drawHook();
  let pickedPreset = preset?.id ?? "";
  const presetBar = !a && automationPresets.length ? el("div", { className: "a-pills" }) : null;
  const drawPills = () => {
    if (!presetBar) return;
    presetBar.replaceChildren(...automationPresets.map((p) => el("button", {
      type: "button", className: `a-pill${pickedPreset === p.id ? " on" : ""}`, textContent: p.name,
      onclick: () => {
        pickedPreset = p.id;
        name.value = p.name;
        prompt.value = p.prompt;
        setSchedule(p.cron, false);
        mode.value = p.mode;
        single.checked = Boolean(p.single);
        drawPills();
      },
    })));
  };
  drawPills();
  const answer = await dialog((form) => { form.className = "captain a-dlg"; form.append(
    el("h3", { textContent: a ? "Automation" : "New automation" }),
    ...(presetBar ? [presetBar] : []),
    field("Name", name), field("Prompt", prompt),
    field("When", el("div", { className: "a-pick" }, kind, day, time, own)),
    field("Agent", pick.node),
    el("div", { className: "a-cols" },
      field("Folder", folder.node),
      field("Permissions", mode)),
    el("div", { className: "a-cols a-foot" },
      el("label", { className: "tick" }, single, "Continue in the same thread"),
      field("Max runs / 24h", most, "0 = unlimited")),
    ...(a ? [field("Webhook", hook, "A POST to this address starts it. The agent sees what was sent, as information.")] : []),
    row(...(a ? [el("button", { value: "delete", className: "left", textContent: "Delete" })] : []), cancel(), el("button", { value: "ok", className: "primary", textContent: "Save" }))); });
  if (answer?.value === "delete") await api(`/api/automations/${a.id}`, { method: "DELETE" });
  else if (answer) await api("/api/automations", { method: "POST", body: { id: a?.id ?? "", name: name.value, prompt: prompt.value, cwd: folder.read(), ...pick.read(), mode: mode.value, cron: cronOf(), enabled: a ? a.enabled === 1 : true, single: single.checked, max_per_day: Number(most.value) || 0 } });
  await loadAutomations();
});
// ---- New session page ----

const OTHER = "\u0000other";
let newFolder = null;
function drawHome() {
  const known = [...new Set(sessions.filter((s) => !s.folder_gone && !s.scratch && !ownCopy(s.id) && (s.id !== "sess_welcome" || !canDecide())).map((s) => s.cwd))];
  const saved = localStorage.getItem("ichor_folder");
  const lastProject = saved && !sessions.some((s) => s.scratch && s.cwd === saved) ? saved : null;
  newFolder ??= lastProject || known[0] || "";
  if (newFolder !== draftFolder) {
    draftFolder = newFolder;
    draftModel = null;
    keepHarness();
    if (view.kind === "home") drawBar();
  }
  const folders = newFolder && !known.includes(newFolder) ? [newFolder, ...known] : known;
  const names = folders.map(folderName);
  const nameOf = (f) => (names.indexOf(folderName(f)) === names.lastIndexOf(folderName(f)) ? folderName(f) : f);
  const scratch = canDecide() && newFolder === "";
  chip("folder-pick", { sign: scratch ? picker.SIGNS.scratch : picker.SIGNS.folder, text: scratch ? "No project" : nameOf(newFolder), title: scratch ? "Start in a new empty folder" : newFolder }, () => [
    ...(canDecide() ? [picker.choice({ value: "scratch", sign: picker.SIGNS.scratch, title: "No project", text: "Start in a new empty folder. Files are kept.", on: scratch, pick: () => {
      picker.close();
      startScratch();
    } })] : []),
    ...(folders.length ? [picker.heading("Project folder")] : []),
    ...folders.map((f) => picker.choice({ value: f, title: nameOf(f), text: f, on: f === newFolder, pick: () => {
      newFolder = f;
      localStorage.setItem("ichor_folder", f);
      picker.close();
      drawHome();
      input.focus();
    } })),
    ...(me.role === "owner" ? [picker.choice({ value: OTHER, sign: picker.SIGNS.folder, title: "Browse folders…", text: "Pick any folder on this computer", on: false, pick: () => {
      picker.close();
      chooseFolder(newFolder).then((picked) => {
        if (picked) {
          newFolder = picked;
          localStorage.setItem("ichor_folder", picked);
          drawHome();
        }
        input.focus();
      });
    } })] : []),
  ]);
  if (!$("pool").firstChild) $("pool").append(picker.pool(() => (bloodFlows() ? busy.size : -1)));
  drawNow();
}
const bloodFlows = () => localStorage.getItem("ichor_blood") !== "off";
/** What goes on, under the message box on Home: what needs a person first, then what works, then where to go on. */
function drawNow() {
  const { asking, working, rest } = homeGroups(sessions, snoozes, finished, needs, busy);
  const said = (s) => {
    if (needs(s.id)) return needs(s.id);
    if (busy.has(s.id)) return session(s.id).doing || "Thinking";
    if (s.pull_url && !["merged", "closed"].includes(s.pull_status)) return `#${s.pull_number} ${PULL[s.pull_status] ?? ""}`;
    if (mood(s.id) === "failed") return "Stopped early";
    return s.goal || (s.timer_at && until(s.timer_at) ? `wakes in ${until(s.timer_at)}` : "");
  };
  const row = (s) => el("a", { href: `#/s/${s.id}`, title: titleOf(s), oncontextmenu: (e) => { e.preventDefault(); const show = () => picker.openAt(e.target.closest("a") ?? document.body, e.clientX, e.clientY, threadActions(s.id)); if (e.buttons) addEventListener("pointerup", () => setTimeout(show), { once: true }); else show(); } }, tagOf(s),
    el("span", { className: "n-what" }, el("b", { textContent: titleOf(s) }), el("small", { textContent: said(s) }), ...(s.goal && s.goal_share >= 0 ? [html(picker.vial(s.goal_share))] : [])), el("span", { className: "where-pill", textContent: folderName(projectOf(s)), title: s.cwd }), el("time", { dateTime: s.active_at, textContent: timeOf(s).textContent }));
  const part = (title, list, kind) => list.length ? [
    el("section", { className: kind }, el("h3", { textContent: title }),
      ...someOf("home " + kind, list, kind === "works" ? 8 : 6, (s) => [row(s)], false)),
  ] : [];
  $("recent").replaceChildren(...part("Needs you", asking, "asks"), ...part("Working now", working, "works"), ...part("Continue", rest, "rest"));
}
/** Keep the full breakdown in the popover and flag only low limits on Home. */
function drawPlanWarning(harness, rest) {
  const button = $("plans");
  button.hidden = !canWrite() || rest === null || rest > 10;
  if (button.hidden) return;
  button.textContent = `${harnessInfo(harness).name} · ${rest}% left · View limits`;
  button.onclick = () => openUsage(button);
}

/** Interactive folder browser dialog for the owner. Resolves to the chosen path, or null. */
async function chooseFolder(start) {
  let state = { path: start || "", parent: "", home: "", entries: [] };
  let filter = "";
  let chosen = null;

  const answer = await dialog((form) => {
    form.className = "folder-browser";
    const title = el("h3", { textContent: "Choose a folder" });
    const pathInput = el("input", { value: start || "", placeholder: "~/Projects", ariaLabel: "Folder path", spellcheck: false, autocomplete: "off" });
    const homeBtn = el("button", { type: "button", className: "quiet", textContent: "~", title: "Home folder" });
    const upBtn = el("button", { type: "button", className: "quiet", textContent: "↑", title: "Parent folder" });
    const goBtn = el("button", { type: "button", textContent: "Go" });
    const pathBar = el("div", { className: "fb-bar" }, homeBtn, upBtn, pathInput, goBtn);
    const crumbs = el("div", { className: "fb-crumbs" });
    const filterInput = el("input", { className: "fb-filter", placeholder: "Filter subfolders…", ariaLabel: "Filter subfolders", spellcheck: false, autocomplete: "off" });
    const errBox = el("p", { className: "fb-err", hidden: true });
    const list = el("div", { className: "fb-list", role: "listbox", ariaLabel: "Folders" });
    const useBtn = el("button", { value: "ok", className: "primary", textContent: "Use this folder" });
    const currentLabel = el("span", { className: "fb-current" });
    const foot = el("div", { className: "fb-foot" }, currentLabel, cancel(), useBtn);

    function renderList() {
      const q = filter.trim().toLowerCase();
      const shown = q ? state.entries.filter((e) => e.name.toLowerCase().includes(q)) : state.entries;
      if (!shown.length) {
        list.replaceChildren(el("div", { className: "fb-empty", textContent: q ? "No matching subfolders." : "No subfolders here — you can still use this folder." }));
        return;
      }
      list.replaceChildren(...shown.map((e) => {
        const b = el("button", {
          type: "button",
          className: "fb-item",
          title: e.path,
          onclick: () => load(e.path),
          ondblclick: () => { chosen = e.path; $("dialog").close("ok"); },
        });
        b.innerHTML = picker.SIGNS.folder;
        b.append(el("span", { className: "fb-name", textContent: e.name }));
        if (e.git) b.append(el("em", { className: "fb-git", textContent: "git" }));
        const pickOne = el("span", {
          className: "fb-pick",
          textContent: "Select",
          onclick: (ev) => { ev.stopPropagation(); chosen = e.path; $("dialog").close("ok"); },
        });
        b.append(pickOne);
        return b;
      }));
    }

    function renderCrumbs() {
      const p = state.path;
      const h = state.home;
      const rel = h && (p === h || p.startsWith(`${h}/`)) ? p.slice(h.length) : null;
      const parts = (rel === null ? p : rel).split("/").filter(Boolean);
      const nodes = [];
      let acc = rel === null ? "" : h;
      nodes.push(el("button", { type: "button", className: "fb-crumb", textContent: rel === null ? "/" : "~", onclick: () => load(rel === null ? "/" : h) }));
      for (const part of parts) {
        acc = acc === "/" ? `/${part}` : `${acc}/${part}`;
        const target = acc;
        nodes.push(el("span", { className: "fb-sep", textContent: "/" }));
        nodes.push(el("button", { type: "button", className: "fb-crumb", textContent: part, onclick: () => load(target) }));
      }
      crumbs.replaceChildren(...nodes);
    }

    async function load(path) {
      errBox.hidden = true;
      list.classList.add("loading");
      try {
        const res = await api(`/api/folders${path ? `?path=${encodeURIComponent(path)}` : ""}`);
        state = res;
        chosen = res.path;
        pathInput.value = res.path;
        currentLabel.textContent = res.path;
        currentLabel.title = res.path;
        upBtn.disabled = !res.parent;
        filter = "";
        filterInput.value = "";
        renderCrumbs();
        renderList();
      } catch (e) {
        errBox.textContent = e.message || "Could not open that folder.";
        errBox.hidden = false;
      } finally {
        list.classList.remove("loading");
      }
    }

    homeBtn.onclick = () => load(state.home || "~");
    upBtn.onclick = () => state.parent && load(state.parent);
    goBtn.onclick = () => load(pathInput.value.trim());
    pathInput.onkeydown = (e) => {
      if (e.key === "Enter") { e.preventDefault(); load(pathInput.value.trim()); }
    };
    filterInput.oninput = () => { filter = filterInput.value; renderList(); };
    form.onkeydown = (e) => {
      const items = [...list.querySelectorAll(".fb-item")];
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && items.length) {
        e.preventDefault();
        const at = items.indexOf(document.activeElement);
        const next = e.key === "ArrowDown" ? (at + 1) % items.length : (at <= 0 ? items.length - 1 : at - 1);
        items[next].focus();
      } else if (e.key === "Backspace" && !["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName) && state.parent) {
        e.preventDefault();
        load(state.parent);
      }
    };
    form.append(title, pathBar, crumbs, filterInput, errBox, list, foot);
    load(start || "");
  });
  return answer?.value === "ok" ? chosen : null;
}
function drawHeader() {
  const s = view.kind === "chat" && meta(view.id);
  const app = view.kind === "app" && apps.find((p) => p.id === view.id);
  document.body.classList.toggle("is-home", view.kind === "home");
  const settingsPart = view.kind === "settings" ? (SETTINGS.find(([id]) => id === view.id) ?? SETTINGS[0])?.[1] : "";
  const title = s ? titleOf(s) : app ? app.title : view.kind === "home" ? "Home" : view.kind === "settings" ? (settingsPart ? `Settings / ${settingsPart}` : "Settings") : { welcome: "Welcome", automations: "Automations", plugins: "Plugins", usage: "Usage", github: "Issues & PRs" }[view.kind] ?? "";
  $("title").textContent = title;
  $("project-icon").replaceChildren(...(s ? [tagOf(s)] : []));
  document.title = title && title !== "Home" ? `${title} · Ichor` : "Ichor";
  $("folder").textContent = s?.cwd ? folderName(s.cwd) : "";
  $("folder").title = s ? s.cwd : "";
  if (s?.parent_id && meta(s.parent_id)) $("folder").replaceChildren(meta(s.parent_id).is_lead ? "in the crew of " : "started by ", el("a", { href: `#/s/${s.parent_id}`, textContent: titleOf(meta(s.parent_id)) }));

  $("files-toggle").hidden = !s || readOnly(view.id);
  const changed = s ? session(view.id).changes : null;
  $("thread-tools").hidden = !s;
  $("changes-toggle").hidden = $("files-toggle").hidden || !changed?.repo;
  const count = changed?.files.length ?? 0;
  $("change-count").hidden = !count;
  $("change-count").textContent = count;
  $("changes-toggle").ariaLabel = count ? `Changes (${count})` : "Changes";
  $("tools-menu").classList.toggle("news", Boolean(s && plugins.some((p) => p.enabled && p.panel && session(s.id).news.has(p.id))));
  drawPull(s || null);
}

$("tools-menu").onclick = () => {
  const id = view.id, s = session(id);
  picker.open($("tools-menu"), () => [
    ...plugins.filter((p) => p.enabled && p.panel).map((p) =>
      menuAction(panelPlugin() === p.id ? picker.SIGNS.tick : picker.SIGNS.all, p.title + (s.news.has(p.id) ? " · New" : ""), () => panelPlugin() === p.id ? showPanel(null) : openPanel(p))),
    menuAction(panel === "artifacts" ? picker.SIGNS.tick : picker.SIGNS.layers, s.artifacts.length ? `Artifacts (${s.artifacts.length})` : "Artifacts", () => showPanel(panel === "artifacts" ? null : "artifacts")),
    ...scratchActions(meta(id)),
    settleAction(meta(id)),
    snoozeAction(meta(id)),
    !readOnly(id) && menuAction(picker.SIGNS.plan, "Project settings…", () => openProjectSettings(id)),
    meta(id)?.is_lead && canWrite() && menuAction(picker.SIGNS.crown, "Captain settings…", () => editCaptain(id)),
    ...(canWrite() && !inPi(id) ? [picker.rule(), menuAction(picker.SIGNS.trash, "Delete thread…", () => deleteThread(id), { danger: true })] : []),
  ], { kind: "actions" });
};

/** Renders the interactive Plan card above the composer when a plan is proposed or active. */
function drawPlan(id) {
  const host = $("plan-card");
  if (view.kind !== "chat" || view.id !== id) { host.hidden = true; return; }
  const plan = session(id).plan?.plan;
  if (!plan) { host.hidden = true; host.replaceChildren(); return; }
  host.hidden = false;
  if (plan.status === "draft") {
    let steps = plan.steps.map((s) => ({ ...s }));
    const renderDraft = () => {
      const list = el("div", { className: "plan-edit-list" }, ...steps.map((st, idx) => {
        const inp = el("input", { value: st.title, ariaLabel: `Step ${idx + 1}`, oninput: () => { steps[idx].title = inp.value; } });
        const rm = el("button", { type: "button", className: "quiet", textContent: "×", title: "Remove step", onclick: () => { steps.splice(idx, 1); renderDraft(); } });
        return el("div", { className: "plan-edit-row" }, el("span", { className: "plan-num", textContent: `${idx + 1}.` }), inp, rm);
      }));
      const addBtn = el("button", { type: "button", className: "quiet", textContent: "+ Add step", onclick: () => { steps.push({ id: `s${Date.now()}`, title: "", status: "pending" }); renderDraft(); list.querySelector("input:last-of-type")?.focus(); } });
      const dismissBtn = el("button", { type: "button", className: "quiet", textContent: "Dismiss", onclick: guard(() => pi(id, "update_plan", { plan: null })) });
      const approveBtn = el("button", {
        type: "button",
        className: "primary",
        textContent: "Approve & run",
        onclick: guard(async () => {
          const clean = steps.map((s, i) => ({ id: s.id || `s${i + 1}`, title: s.title.trim(), status: "pending" })).filter((s) => s.title);
          if (!clean.length) return toast("Add at least one step.");
          await pi(id, "approve_plan", { plan: { title: plan.title, status: "approved", steps: clean } });
          busy.add(id);
          drawWorking();
        }),
      });
      host.replaceChildren(
        el("div", { className: "plan-head" }, el("strong", { textContent: `Plan: ${plan.title}` }), el("span", { className: "plan-badge draft", textContent: "Waiting for approval" })),
        list,
        el("div", { className: "plan-acts" }, addBtn, el("span", { className: "grow" }), dismissBtn, approveBtn),
      );
    };
    renderDraft();
    return;
  }
  const doneCount = plan.steps.filter((s) => s.status === "done").length;
  const rows = el("ul", { className: "plan-steps" }, ...plan.steps.map((s) => el("li", { className: `st-${s.status}` },
    el("span", { className: "st-mark", textContent: s.status === "done" ? "✓" : s.status === "in_progress" ? "●" : "○" }),
    el("span", { textContent: s.title }),
  )));
  const clearBtn = el("button", { type: "button", className: "quiet", textContent: "Clear", onclick: guard(() => pi(id, "update_plan", { plan: null })) });
  host.replaceChildren(
    el("div", { className: "plan-head" }, el("strong", { textContent: plan.title }), el("span", { className: `plan-badge ${plan.status}`, textContent: `${doneCount}/${plan.steps.length}` }), clearBtn),
    rows,
  );
}

/** Renders the Checks-before-done status bar above the composer. */
function drawChecks(id) {
  const host = $("checks-bar");
  if (view.kind !== "chat" || view.id !== id) { host.hidden = true; return; }
  const c = session(id).checks;
  if (!c || (!c.results?.length && c.status !== "running")) { host.hidden = true; host.replaceChildren(); return; }
  host.hidden = false;
  const pills = (c.results ?? []).map((r) => {
    const b = el("button", {
      type: "button",
      className: `chk-pill ${r.ok ? "ok" : "bad"}`,
      textContent: `${r.ok ? "✓" : "✗"} ${r.name}`,
      title: r.command,
      onclick: async () => {
        if (!r.output && r.ok) return toast(`${r.name}: passed`);
        const ans = await dialog((form) => form.append(
          el("h3", { textContent: `${r.name} (${r.ok ? "passed" : `exit ${r.code}`})` }),
          el("p", { textContent: r.command }),
          el("pre", { className: "copy", textContent: r.output || "(no output)" }),
          row(el("button", { value: "close", textContent: "Close" }), ...(!r.ok ? [el("button", { value: "fix", className: "primary", textContent: `Send to ${agentName(id)} to fix` })] : [])),
        ));
        if (ans?.value === "fix") {
          input.value = `Check "${r.name}" (\`${r.command}\`) failed with exit code ${r.code}. Please fix it:\n\n\`\`\`\n${r.output || "(no output)"}\n\`\`\``;
          fit();
          $("composer").requestSubmit();
        }
      },
    });
    return b;
  });
  const runningNote = c.status === "running" ? el("span", { className: "chk-run", textContent: `Running ${c.current ?? "checks"}…` }) : null;
  const rerun = c.status !== "running" ? el("button", { type: "button", className: "quiet", textContent: "Re-run", onclick: guard(() => pi(id, "run_checks")) }) : null;
  const closeBtn = c.status !== "running" ? el("button", { type: "button", className: "quiet", textContent: "×", ariaLabel: "Dismiss checks", onclick: () => { session(id).checks = null; drawChecks(id); } }) : null;
  host.replaceChildren(...pills, ...(runningNote ? [runningNote] : []), el("span", { className: "grow" }), ...(rerun ? [rerun] : []), ...(closeBtn ? [closeBtn] : []));
}

/** Opens the Project Harness dialog with clean tabs: Checks, Memory, Models & Budget. */
const openProjectSettings = guard(async (id) => {
  const s = session(id);
  const cfg = await pi(id, "get_project_settings");
  s.project = cfg;
  let checks = (cfg.checks ?? []).map((c) => ({ ...c }));
  let shortcuts = (cfg.shortcuts ?? []).map((x) => ({ ...x }));
  const models = s.pi?.models ?? [];

  const answer = await dialog((form) => {
    form.className = "tabbed-dialog project-dialog";
    const head = el("div", { className: "dlg-head" },
      el("div", {}, el("h3", { textContent: folderName(meta(id)?.cwd) }), el("p", { className: "dlg-sub", textContent: meta(id)?.cwd ?? "" })),
      el("button", { type: "button", className: "dlg-x", textContent: "×", ariaLabel: "Close", onclick: () => $("dialog").close("") }),
    );

    // 1. Checks pane
    const checksWrap = el("div", { className: "proj-checks" });
    const renderChecks = () => {
      checksWrap.replaceChildren(
        ...checks.map((c, idx) => {
          const nameIn = el("input", { value: c.name, placeholder: "Name (e.g. Tests)", oninput: () => { checks[idx].name = nameIn.value; } });
          const cmdIn = el("input", { value: c.command, placeholder: "Command (e.g. blood test)", className: "mono", oninput: () => { checks[idx].command = cmdIn.value; } });
          const rm = el("button", { type: "button", className: "quiet", textContent: "×", title: "Remove check", onclick: () => { checks.splice(idx, 1); renderChecks(); renderPresets(); } });
          return el("div", { className: "proj-check-row" }, nameIn, cmdIn, rm);
        }),
        ...(checks.length ? [] : [el("p", { className: "proj-empty", textContent: "No checks yet. Add a test or build command, and Ichor runs it when an agent changed files and says it is done." })]),
      );
    };
    const presetsWrap = el("div", { className: "proj-presets" });
    const renderPresets = () => {
      const remaining = (cfg.suggestedChecks ?? []).filter((p) => !checks.some((c) => c.command === p.command));
      presetsWrap.hidden = !remaining.length;
      presetsWrap.replaceChildren(
        el("span", { className: "proj-preset-label", textContent: "Detected:" }),
        ...remaining.map((p) => el("button", {
          type: "button",
          className: "quiet proj-preset",
          textContent: `+ ${p.name}`,
          title: p.command,
          onclick: () => { checks.push({ ...p }); renderChecks(); renderPresets(); },
        })),
      );
    };
    renderChecks();
    renderPresets();
    const addCheck = el("button", { type: "button", textContent: "+ Add check", onclick: () => { checks.push({ name: "", command: "" }); renderChecks(); } });
    const runNow = el("button", { type: "button", className: "quiet", textContent: "Run now", onclick: guard(async () => {
      const clean = checks.filter((c) => c.command.trim()).map((c) => ({ name: c.name.trim() || c.command.trim(), command: c.command.trim() }));
      await pi(id, "set_project_settings", { checks: clean });
      $("dialog").close("");
      await pi(id, "run_checks");
    }) });
    const paneChecks = el("div", { className: "dlg-pane" }, checksWrap, presetsWrap, el("div", { className: "proj-inline" }, addCheck, runNow));

    // 2. Memory pane
    const memArea = el("textarea", { rows: 8, value: cfg.memory ?? "", placeholder: "Short notes agents should know about this project (how tests run, quirks, conventions)…" });
    const paneMemory = el("div", { className: "dlg-pane", hidden: true },
      el("p", { className: "dlg-hint", textContent: "Every agent that works in this folder gets these, and can add to them." }),
      memArea,
    );

    // 3. Shortcuts pane (/commands)
    const scWrap = el("div", { className: "proj-checks" });
    const renderShortcuts = () => {
      scWrap.replaceChildren(
        ...shortcuts.map((sc, idx) => {
          const nameIn = el("input", { value: sc.name, placeholder: "name (e.g. audit)", className: "mono", oninput: () => { shortcuts[idx].name = nameIn.value; } });
          const promptIn = el("input", { value: sc.prompt, placeholder: "Prompt text expanded when you run /name…", oninput: () => { shortcuts[idx].prompt = promptIn.value; } });
          const rm = el("button", { type: "button", className: "quiet", textContent: "×", title: "Remove shortcut", onclick: () => { shortcuts.splice(idx, 1); renderShortcuts(); } });
          return el("div", { className: "proj-check-row" }, nameIn, promptIn, rm);
        }),
        ...(shortcuts.length ? [] : [el("p", { className: "proj-empty", textContent: "No project shortcuts yet. Add reusable /commands (like /audit or /release) that show up in the slash menu." })]),
      );
    };
    renderShortcuts();
    const addSc = el("button", { type: "button", textContent: "+ Add shortcut", onclick: () => { shortcuts.push({ name: "", prompt: "" }); renderShortcuts(); } });
    const paneShortcuts = el("div", { className: "dlg-pane", hidden: true }, scWrap, el("div", { className: "proj-inline" }, addSc));

    // 4. Models & Budget pane
    const modelSelect = (current) => {
      const sel = el("select");
      sel.append(el("option", { value: "", textContent: "Same as session" }));
      for (const m of models) {
        const key = modelKey(m);
        sel.append(el("option", { value: key, textContent: `${modelLabel(m)} (${m.provider})`, selected: key === current }));
      }
      if (current && !models.some((m) => modelKey(m) === current)) sel.append(el("option", { value: current, textContent: current, selected: true }));
      return sel;
    };
    const folder = projectOf(meta(id));
    const projectModel = modelOptions("Default model for new threads", harnesses, modelPrefs.projects?.[folder], "Use agent settings", () => {});
    form._projectModel = () => { if (folder && !meta(id)?.scratch && projectModel.value !== (modelPrefs.projects?.[folder] ?? "")) setModelPreference("projects", folder, projectModel.value); };
    const reviewSel = modelSelect(cfg.reviewModel ?? "");
    const budgetIn = el("input", { type: "number", min: "0", step: "0.25", value: cfg.budgetUsd ? String(cfg.budgetUsd) : "", placeholder: "0 (no limit)" });
    const paneModels = el("div", { className: "dlg-pane", hidden: true },
      el("div", { className: "proj-grid" },
        ...(folder && !meta(id)?.scratch ? [field("Default model for new threads", projectModel, "This project on this device only.")] : []),
        // Pi reviews changes, with any of its models.
        ...(isPi(id) ? [el("label", {}, "Reviewer model", reviewSel)] : []),
        el("label", {}, "Spending limit ($ / session)", budgetIn),
      ),
    );

    const panes = [["Checks", paneChecks], ["Memory", paneMemory], ["Shortcuts", paneShortcuts], ["Models & budget", paneModels]];
    const tabs = el("div", { className: "dlg-tabs", role: "tablist" });
    const pickTab = (idx) => {
      panes.forEach(([, p], i) => { p.hidden = i !== idx; });
      [...tabs.children].forEach((b, i) => b.setAttribute("aria-selected", i === idx));
    };
    panes.forEach(([label], i) => {
      const b = el("button", { type: "button", role: "tab", textContent: label, onclick: () => pickTab(i) });
      b.setAttribute("aria-selected", i === 0);
      tabs.append(b);
    });

    form.append(head, tabs, paneChecks, paneMemory, paneShortcuts, paneModels, row(cancel(), el("button", { value: "save", className: "primary", textContent: "Save" })));
    form._getValues = () => ({
      checks: checks.filter((c) => c.command.trim()).map((c) => ({ name: c.name.trim() || c.command.trim(), command: c.command.trim() })),
      memory: memArea.value,
      shortcuts: shortcuts.filter((x) => x.name.trim() && x.prompt.trim()).map((x) => ({ name: x.name.trim().replace(/^\/+/, ""), prompt: x.prompt.trim() })),
      ...(isPi(id) && { reviewModel: reviewSel.value }),
      budgetUsd: Number(budgetIn.value) || 0,
    });
  });

  if (answer?.value === "save") {
    const saved = await pi(id, "set_project_settings", answer.form._getValues());
    answer.form._projectModel();
    s.project = saved;
    if (s.pi) s.pi.budgetUsd = saved.budgetUsd ?? 0;
    drawHeader();
    drawBar();
    toast("Project settings saved.");
  }
});
/** Shows a button of the message bar, and what its menu holds. Drawn again only when it changed. */
function chip(id, { sign = "", text, more = "", title = "", loud = false, wide = false }, menu) {
  const b = $(id);
  const html = `${sign}<span>${esc(text)}</span>${more ? `<em>${esc(more)}</em>` : ""}`;
  if (b.dataset.html !== html) b.innerHTML = b.dataset.html = html;
  b.title = title;
  b.classList.toggle("loud", loud);
  b.onclick = () => picker.open(b, menu, { wide });
}
const MODE = {
  ask: ["Ask first", "The agent looks around freely, and asks before it changes or runs anything."],
  edit: ["Allow edits", "Allow project edits and routine commands. Other actions may need approval."],
  full: ["Full access", "Agents can edit files and run commands without Ichor asking for approval. Use only in trusted projects."],
};
function drawBar() {
  const s = view.kind === "chat" ? session(view.id) : null;
  const working = s && busy.has(view.id);
  $("stop").hidden = !working;
  const m = s && meta(view.id);
  const activeHarness = s ? (m?.harness || "pi") : newHarness;
  const hInfo = harnessInfo(activeHarness);
  const hidePlan = !canWrite() || Boolean(s && (!m || readOnly(view.id) || inPi(view.id)));
  const planOn = s ? Boolean(s.plan?.mode) : newPlan;
  $("plan-toggle").hidden = hidePlan;
  if (!$("plan-toggle").hidden) {
    const pHtml = `${picker.SIGNS.plan}<span>Plan</span>`;
    if ($("plan-toggle").dataset.html !== pHtml) $("plan-toggle").innerHTML = $("plan-toggle").dataset.html = pHtml;
    $("plan-toggle").classList.toggle("loud", planOn);
    $("plan-toggle").title = planOn ? `Plan mode is ON: ${hInfo.name} proposes a step-by-step plan for approval before editing` : `Turn on Plan mode: ${hInfo.name} proposes a plan before changing files`;
    $("plan-toggle").ariaLabel = "Plan mode";
    $("plan-toggle").ariaPressed = planOn;
    $("plan-toggle").onclick = guard(() => {
      if (view.kind === "home") { newPlan = !newPlan; drawBar(); return; }
      return pi(view.id, "set_plan_mode", { on: !planOn });
    });
  }
  $("send").classList.toggle("steer", Boolean(working));
  $("send").innerHTML = working ? "Steer" : '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13.5V3M3.5 7.5L8 3l4.5 4.5"/></svg>';
  $("send").setAttribute("aria-label", working ? `Steer ${hInfo.name}` : "Send");
  $("send").disabled = $("later").disabled = !$("input").value.trim() && !pictures.length;
  $("later").hidden = !working;
  $("attach").hidden = !canWrite() || Boolean(s && readOnly(view.id));
  const ghostText = s && !working && !readOnly(view.id) && canWrite() && !input.value && !pictures.length ? (s.suggestion || "") : "";
  const ghost = $("ghost");
  if (ghost) {
    ghost.hidden = !ghostText;
    if (ghostText) ghost.firstElementChild.textContent = ghostText;
  }
  $("input").placeholder = ghostText ? "" : !canWrite() ? "You can watch this session" : s && readOnly(view.id) ? "This session can only be read" : working ? `Steer ${hInfo.name} while it works` : s ? `Ask ${hInfo.name} anything. @ files, # threads, / commands` : `Ask ${hInfo.name} anything. # mentions a thread`;
  $("input").disabled = s ? readOnly(view.id) : !canWrite();
  const p = s ? s.pi : canWrite() ? { model: null, models: [], levels: [], level: "" } : null;
  $("folder-pick").hidden = Boolean(s) || !canWrite();
  $("model").hidden = !p;
  drawUsage(s, activeHarness, p ? chosenModel(p, activeHarness, Boolean(s)).limitName : "");
  if (!p) return;
  drawModel(p, activeHarness, Boolean(s));
}
// ---- What threads use, and what is left of each plan ----

let plans = []; // `GET /api/limits`
async function loadLimits() {
  if (!canWrite()) return;
  plans = await api("/api/limits");
  drawBar();
  picker.refresh();
}
const UPDATING = { getting: "Getting the new version…", building: "Building it. This can take a few minutes, and you can go on working.", waiting: "Ready. Ichor restarts when no thread is working.", restarting: "Restarting…" };
let pageVersion = ""; // of the server this page came from
let updateLook;
/** Says in the sidebar that there is a newer Ichor, and how far an update is. Only its owner can get it. */
async function loadUpdate() {
  if (me.role !== "owner") return;
  clearTimeout(updateLook);
  let v;
  try { v = await api("/api/update"); } catch (err) {
    // The server is away for a moment while it is replaced. The stream looks again once it is back.
    if (!$("update").dataset.state) throw err;
    updateLook = setTimeout(() => loadUpdate().catch(() => {}), 2000);
    return;
  }
  const { version, latest, url, state, problem } = v;
  pageVersion ||= version;
  const box = $("update"), going = UPDATING[state], done = version !== pageVersion;
  box.dataset.state = going ? state : "";
  if (going) updateLook = setTimeout(() => loadUpdate().catch(() => {}), 2000);
  box.hidden = !going && !done && (!latest || localStorage.getItem("ichor_update_seen") === latest);
  if (box.hidden) return box.replaceChildren();
  const button = (textContent, onclick) => el("button", { type: "button", className: "primary", textContent, onclick });
  if (going) return box.replaceChildren(el("b", { textContent: "Updating Ichor" }), el("p", { textContent: going }));
  if (done) return box.replaceChildren(el("b", { textContent: `Ichor ${version} is running` }), el("p", { textContent: "Reload to see what is new." }), button("Reload", () => location.reload()));
  const failed = state === "failed";
  box.replaceChildren(
    el("b", { textContent: failed ? "The update failed" : `Ichor ${latest} is available` }),
    el("button", { type: "button", className: "quiet gone", textContent: "×", title: "Hide until the next version", ariaLabel: "Hide until the next version", onclick: () => { localStorage.setItem("ichor_update_seen", latest); box.hidden = true; } }),
    ...(failed ? [el("details", {}, el("summary", { textContent: "What it said" }), el("pre", { textContent: problem || "Nothing. See .ichor/update-app.log in Ichor's folder." }))] : []),
    button(failed ? "Try again" : "Update", guard(async () => { await api("/api/update/run", { method: "POST" }); await loadUpdate(); })),
    el("a", { href: url, target: "_blank", rel: "noreferrer", textContent: "What's new" }));
}
let limitsAsked = 0;
/** Asks the agents again when what is known is older than `minutes`. They answer in a few seconds. */
async function freshLimits(minutes) {
  const old = plans.some((p) => !p.updated_at || Date.now() - Date.parse(p.updated_at) > minutes * 60000);
  if (!canWrite() || !old || Date.now() - limitsAsked < 60000) return;
  limitsAsked = Date.now();
  await api("/api/limits/refresh", { method: "POST" });
}
let modelRates = [];
async function loadPrices() {
  try { modelRates = await api("/api/prices"); } catch { return; }
  picker.refresh();
  redrawAgents();
}
async function loadUsage(id) {
  const usage = await api(`/api/sessions/${id}/usage`);
  session(id).usage = usage;
  if (view.id === id) { drawBar(); picker.refresh(); }
}
/** How long until `iso`, such as "3h", or "" when it has passed. */
function until(iso) {
  const m = Math.ceil((Date.parse(iso) - Date.now()) / 60000);
  return !(m > 0) ? "" : m < 60 ? `${m}m` : m < 2880 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
}
/** The limits that count for a model: those of its group, when the plan has groups. */
function limitsFor(harness, model) {
  const all = plans.find((p) => p.id === harness)?.limits ?? [];
  const own = model ? all.filter((l) => l.models.includes(model)) : [];
  return own.length ? own : all;
}
/** How much is left of the limit that ends first, or null when none is known. */
const least = (limits) => (limits.length ? Math.min(...limits.map(left)) : null);
const left = (limit) => 100 - (limit.resets && Date.parse(limit.resets) < Date.now() ? 0 : limit.used); // its window began anew
function drawUsage(s, harness, model) {
  const u = s?.usage;
  const limits = limitsFor(harness, model);
  const rest = least(limits);
  if (!s) drawPlanWarning(harness, rest);
  const full = u?.size > 0 && u.used >= 0 ? Math.min(100, (u.used / u.size) * 100) : null;
  const budget = s?.pi?.budgetUsd ?? 0;
  const overBudget = budget > 0 && u?.cost_micros >= budget * 800000;
  const b = $("usage");
  b.hidden = !s || !u?.total && full === null && rest === null;
  if (b.hidden) return;
  const html = `${full === null ? "" : picker.drop(full / 100)}${u?.total ? `<span>${tokens(u.total)}</span>` : ""}${u?.cost_micros > 0 ? `<span class="paid${overBudget ? " low" : ""}">${money(u.cost_micros)}</span>` : ""}${u?.estimated_micros >= 0 ? `<span class="paid">≈${money(u.estimated_micros)}</span>` : ""}${rest === null ? "" : `${picker.vial(rest / 100)}<span class="${rest <= 10 ? "low" : ""}">${rest}%<i> left</i></span>`}`;
  if (b.dataset.html !== html) b.innerHTML = b.dataset.html = html;
  b.title = [u?.total && `${tokens(u.total)} tokens`, full !== null && `${Math.round(full)}% of its memory full`, u?.cost_micros > 0 && `${money(u.cost_micros)} reported`, u?.estimated_micros >= 0 && `${money(u.estimated_micros)} estimated API cost`, rest !== null && `${rest}% of the ${harnessInfo(harness).name} plan left`].filter(Boolean).join(", ");
  b.setAttribute("aria-label", `Usage: ${b.title}`);
  b.onclick = () => openUsage(b);
}
function openUsage(button, only) {
  picker.open(button, usageMenu(only), { kind: "usage" });
  freshLimits(3).catch((err) => toast(err.message));
}
/** What a thread used and what is left of every plan, or of the one `only` names. Agents answer one after the other, so
    parts that didn't change stay, and in the others the blood flows on to its new level. */
function usageMenu(only = "") {
  let was = "", kids = [];
  const fact = (name, value) => el("div", { className: "u-fact" }, el("span", { textContent: name }), el("b", { textContent: value }));
  function newBar(name) {
    const text = el("b"), tube = picker.gauge(0, "");
    const node = el("div", { className: "u-bar" }, el("div", { className: "mp-fact" }, el("span", { textContent: name }), text), tube);
    return { node, set(share, says, low) { text.textContent = says; node.classList.toggle("low", Boolean(low)); tube.set(share, `${name}: ${says}`); } };
  }
  const parts = new Map(); // by name: what each was drawn from, its node and its bars
  /** The part `id`, built anew only when `from` changed, and then with the bars it had. */
  function part(id, from, build) {
    const old = parts.get(id), is = JSON.stringify(from);
    if (old?.is === is) return old.node;
    const bars = new Map();
    const bar = (name, share, says, low, key = name) => { const b = old?.bars.get(key) ?? newBar(name); b.set(share, says, low); bars.set(key, b); return b.node; };
    const node = build(bar);
    parts.set(id, { is, node, bars });
    return node;
  }
  return () => {
    const s = view.kind === "chat" ? session(view.id) : null, u = s?.usage;
    const shown = plans.filter((p) => p.limits.length && (!only || p.id === only));
    const harness = s ? meta(view.id)?.harness || "pi" : newHarness;
    const budget = s?.pi?.budgetUsd ?? 0;
    const is = JSON.stringify([view.id, u, shown.map((p) => p.limits), harness, budget]);
    if (is === was) return kids;
    was = is;
    kids = [];
    if (u?.total || u?.size) kids.push(part(`thread ${view.id}`, [u, harness, budget], (bar) => {
      const box = el("section", { className: "u-thread" }, picker.heading("This thread"),
        el("div", { className: "u-big" }, el("b", { textContent: tokens(u.total) }), el("span", { textContent: "tokens" }), ...(u.cost_micros >= 0 ? [el("b", { textContent: money(u.cost_micros) }), el("span", { textContent: "reported by agents" })] : [])),
        el("div", { className: "u-facts" }, fact("Read", tokens(u.input)), fact("From cache", tokens(u.cached)), fact("Written", tokens(u.output))));
      if (u.estimated_micros >= 0) box.append(fact("Estimated API cost", money(u.estimated_micros)),
        el("p", { textContent: "Based on models.dev rates for usage without a reported cost. Excluded from spending limits." }));
      if (u.unpriced_tokens > 0) box.append(el("p", { textContent: `Price unavailable for ${tokens(u.unpriced_tokens)} tokens.` }));
      if (u.size > 0 && u.used >= 0) { const full = Math.min(1, u.used / u.size); box.append(bar("Memory", full, `${Math.round(full * 100)}% of ${tokens(u.size)}`, full > 0.9)); }
      if (budget > 0 && u.cost_micros >= 0) { const spent = Math.min(1, Math.max(0, u.cost_micros) / (budget * 1e6)); box.append(bar("Spending limit", spent, `${money(Math.max(0, u.cost_micros))} of $${budget.toFixed(2)}`, spent >= 0.8)); }
      return box;
    }));
    // The plan in use comes first.
    for (const p of shown.sort((a, b) => (b.id === harness) - (a.id === harness))) kids.push(part(`plan ${p.id}`, [p.name, p.limits], (bar) => {
      const head = picker.heading("");
      head.innerHTML = harnessIcon(p.id);
      head.append(p.name);
      const box = el("section", {}, head);
      let group = "";
      for (const l of p.limits) {
        if (l.group !== group) { group = l.group; box.append(el("small", { textContent: group })); }
        const n = left(l), again = n < 100 && until(l.resets);
        box.append(bar(l.name, n / 100, `${n}% left${again ? ` · back in ${again}` : ""}`, n <= 10, `${l.group}/${l.name}`));
      }
      return box;
    }));
    if (!shown.length && canWrite()) kids.push(el("p", { textContent: "Asking your agents what is left of their plans…" }));
    if (canWrite()) kids.push(part("all", 0, () => el("section", { className: "u-do" }, el("button", { type: "button", className: "pick plain", textContent: "All usage…", onclick: () => { picker.close(); location.hash = "#/usage"; } }))));
    if (s?.pi) kids.push(part("do", harness, () => el("section", { className: "u-do" },
      ...(harness === "pi" ? [el("button", { type: "button", className: "pick plain", textContent: "Sum up older messages now", onclick: () => { picker.close(); makeRoom(); } })] : []),
      el("button", { type: "button", className: "pick plain", textContent: "Project checks, memory & budget…", onclick: () => { picker.close(); openProjectSettings(view.id); } }))));
    for (const [id, { node }] of parts) if (!kids.includes(node)) parts.delete(id); // its blood stops when it is gone
    return kids;
  };
}
const usage = usagePage($("usage-page").firstElementChild, { api, guard, plans: () => plans, left: (limit) => left(limit), icon: (id) => harnessIcon(id), owner: () => me?.role === "owner", freshLimits: async () => { limitsAsked = Date.now(); await api("/api/limits/refresh", { method: "POST" }); } });
const github = githubPage($("github-page").firstElementChild, {
  ask: askGitHub, guard, ago: shortAgo, toast, dialog: (build) => dialog(build), row: (...b) => row(...b), cancel: () => cancel(), field, diff: diffHtml,
  folders: () => [...new Map(sessions.filter((s) => !s.scratch && !s.folder_gone && !ownCopy(s.id)).map((s) => [s.cwd, { cwd: s.cwd, name: folderName(s.cwd), session: s.id }])).values()],
  watchers: (url) => sessions.filter((s) => s.pull_url === url).map((s) => ({ id: s.id, title: titleOf(s) })),
  start: (cwd, text) => { newFolder = cwd; addEventListener("hashchange", () => { input.value = text; fit(); drawBar(); input.focus(); }, { once: true }); startThread(); },
});
const modelKey = (m) => (m ? `${m.provider}/${m.id}` : "");
let modelPrefs = {}, draftModel = null, draftFolder, homeSelection = null;
const preferenceKey = () => "ichor_models_" + me.workspace_id;
const modelsFor = (h, source) => catalogModels(h, modelPrefs, source);
const displayModel = (m) => m.alias || modelLabel(m);
function saveModels() {
  localStorage.setItem(preferenceKey(), JSON.stringify(modelPrefs));
  keepHarness();
  drawBar();
  picker.refresh();
  redrawAgents();
}
let modelQuery = "";
let mpFilter = "all";
let mpGroupBy = localStorage.getItem("ichor_mp_group") ?? "harness";
let mpHoverKey = null;
const stored = (key, otherwise) => { try { return JSON.parse(localStorage.getItem(key)) ?? otherwise; } catch { return otherwise; } };
let newModel = stored("ichor_acp_model", null); // { harness, provider, id, name, level } for a new session
function setNewModel(m) {
  draftModel = newModel = m;
  const last = modelPrefs.last ??= {};
  if (m) last[m.harness] = m;
  else delete last[newHarness];
  localStorage.setItem(preferenceKey(), JSON.stringify(modelPrefs));
  localStorage.setItem("ichor_acp_model", JSON.stringify(m));
  keepHarness();
}
const favorites = new Set(stored("ichor_favorites", []));
const toggleFavorite = (key) => {
  if (!favorites.delete(key)) favorites.add(key);
  localStorage.setItem("ichor_favorites", JSON.stringify([...favorites]));
  picker.refresh();
};
const harnessIcon = (id) => picker.BRANDS[id] ?? (id ? picker.BRANDS.custom : "");
const VENDORS = [[/claude|anthropic/, "Anthropic", "claude"], [/gpt|codex|openai/, "OpenAI", "codex"], [/gemini|google|antigravity/, "Google", "gemini"], [/grok|xai/, "xAI", "grok"], [/muse/, "Meta", "muse"]];
/** Who made a model: its name, and its mark. */
function vendorOf(e) {
  const text = `${e.harness === "pi" ? e.provider : `${e.id} ${e.name}`} ${e.harness}`.toLowerCase();
  const known = VENDORS.find(([words]) => words.test(text));
  if (e.harness === "pi" && !VENDORS.some(([, name]) => name.toLowerCase() === e.provider)) return { name: e.provider, icon: known ? picker.BRANDS[known[2]] : "" };
  return known ? { name: known[1], icon: picker.BRANDS[known[2]] } : { name: e.harnessName, icon: harnessIcon(e.harness) };
}
function formatContext(n) {
  if (!n || n <= 0) return "";
  return n >= 1000000 ? `${(n / 1000000).toFixed(n % 1000000 < 50000 ? 0 : 1)}M` : `${Math.round(n / 1000)}K`;
}
/** Only installed, enabled agents can offer models. */
const shownHarnesses = () => harnesses.filter((h) => h.available);
/** Every model to pick from: those of the open session, or on Home those of everything installed. */
function modelEntries(p, activeHarness, inChat) {
  const entry = (h, m) => {
    const e = { harness: h.id, harnessName: h.name, available: h.available, provider: m.provider || h.id, id: m.id, name: displayModel(m), rawName: m.name || m.id, custom: m.custom, is_default: m.default, levels: m.levels ?? [], description: m.description ?? "", contextWindow: m.contextWindow ?? m.context_window ?? 0 };
    return { ...e, key: catalogKey(e) };
  };
  if (inChat && !canSwitch(view.id)) {
    const list = p.models.length || !p.model ? p.models : [p.model];
    const h = harnessInfo(activeHarness);
    return modelsFor(h, list).map((m) => entry(h, m));
  }
  // The open session's agent knows best what it has, once it runs.
  const live = (h) => (inChat && h === activeHarness && p.models?.length ? p.models : null);
  return shownHarnesses().flatMap((h) => {
    const models = modelsFor(h, live(h.id) ?? h.models);
    return [
      ...(!live(h.id) && !h.models?.length ? [{ ...entry(h, { id: "", name: "Default model" }), placeholder: true, scanning: h.scanning, error: h.error }] : []),
      ...models.map((m) => entry(h, m)),
    ];
  });
}
function keepHarness() {
  const preferred = localStorage.getItem("ichor_harness") ?? "codex";
  const choice = resolveModel(harnesses, modelPrefs, newFolder, preferred, newModel, draftModel);
  newHarness = choice.harness;
  homeSelection = choice.model;
}
let catalogAsked = 0, catalogShown = 0;
/** Gets the agents and their models. An answer that comes after that of a later question is out of date. */
async function loadCatalog(path = "/api/catalog", how) {
  const turn = ++catalogAsked;
  const res = await api(path, how);
  if (turn < catalogShown) return;
  catalogShown = turn;
  if (Array.isArray(res?.harnesses)) harnesses = res.harnesses;
  keepHarness();
  drawBar();
  picker.refresh();
  redrawAgents();
}
const scanning = () => harnesses.some((h) => h.scanning);
let scanWatch = null;
/** Asks installed harnesses which models they have: the one named, or all of them. The server answers
    at once and reads them in the background, so this looks again until it is done. */
async function scanModels(only = "") {
  await loadCatalog(`/api/catalog/refresh${only ? `?harness=${only}` : ""}`, { method: "POST" });
  scanWatch ??= (async () => {
    try {
      while (scanning()) {
        await new Promise((next) => setTimeout(next, 600));
        await loadCatalog();
      }
    } finally {
      scanWatch = null;
      for (const h of harnesses) h.scanning = false;
      picker.refresh();
    }
  })();
  return scanWatch;
}
const DAY = 86400000;
/** Reads the models of harnesses that have none yet, or old ones. One that failed waits to be asked. */
function scanStale() {
  if (!canWrite()) return;
  for (const h of harnesses) {
    if (!h.available || h.error || h.scanning) continue;
    // Refresh older catalogs that predate provider default metadata.
    const fresh = h.models?.length && h.models.every((m) => typeof m.is_initial === "boolean") && Date.now() - Date.parse(h.updated_at) < DAY;
    if (!fresh) scanModels(h.id).catch(() => {});
  }
}
const rescan = guard((only) => scanModels(only));
function pickModel(e) {
  if (!e.available) { toast(e.installHint || `${e.harnessName} is not installed on this machine.`); return false; }
  if (view.kind === "chat") {
    const id = view.id, s = session(id), now = harnessInfo(meta(id)?.harness);
    if (e.harness === now.id && s.pi?.models.length && !s.want) return e.placeholder ? undefined : setModel(e);
    if (e.harness !== now.id && busy.has(id)) { toast(`Wait for ${now.name} to finish, then switch.`); return false; }
    const usual = usualLevels()[modelKey(e)];
    const level = e.levels.includes(usual) ? usual : "";
    s.want = e.placeholder ? null : { harness: e.harness, provider: e.provider, id: e.id, name: e.rawName, levels: e.levels, contextWindow: e.contextWindow, level };
    // At once, so that a message sent while the switch is under way doesn't ask for the last agent's model.
    if (s.pi && !s.want) s.pi.model = undefined;
    showWanted(s);
    if (e.harness !== now.id) return switchAgent(id, e.harness);
    drawBar();
    return picker.refresh();
  }
  newHarness = e.harness;
  localStorage.setItem("ichor_harness", e.harness);
  const usual = usualLevels()[modelKey(e)];
  setNewModel(e.placeholder ? null : { harness: e.harness, provider: e.provider, id: e.id, name: e.rawName, level: e.levels.includes(usual) ? usual : "" });
  drawBar();
  picker.refresh();
}
/** Whether another agent may take over a session. Pi's own files stay as they are. */
const canSwitch = (id) => { const m = meta(id); return Boolean(m) && !readOnly(id) && !inPi(id); };
const switchAgent = guard(async (id, harness) => {
  try { await api(`/api/sessions/${id}/harness`, { method: "POST", body: { harness } }); } catch (err) { session(id).want = null; await loadPi(id); throw err; }
  await loadSessions();
  picker.refresh();
});
/** What is chosen now: `{ harness, key, level }`. */
function chosenModel(p, activeHarness, inChat) {
  const h = harnessInfo(activeHarness);
  const saved = inChat ? null : homeSelection;
  const m = inChat ? (p.model && (modelsFor(h, p.models).find((item) => modelKey(item) === modelKey(p.model)) ?? p.model))
    : saved ?? modelsFor(h).find((model) => model.agentDefault);
  return {
    key: inChat && !m ? "" : catalogKey({ harness: activeHarness, provider: m?.provider || activeHarness, id: m?.id ?? "" }),
    level: (inChat ? p.level : saved?.level) ?? "",
    name: m && displayModel(m),
    limitName: m?.name || m?.id,
    implicit: !inChat && !draftModel,
  };
}
function drawModel(p, activeHarness = "pi", inChat = false) {
  const now = chosenModel(p, activeHarness, inChat);
  chip("model", {
    sign: harnessIcon(activeHarness),
    text: now.name ?? harnessInfo(activeHarness).name,
    more: now.level && !["default", "off"].includes(now.level) ? picker.levelName(now.level) : now.name ? "" : "default model",
    title: "Model, and how hard it thinks",
    wide: true,
  }, modelMenu(inChat));
}
/** The model picker: what to list, the models, and the details of one. Built once each time it
    opens and then changed in place, so that it can move smoothly and keeps its scroll position. */
function modelMenu(inChat) {
  let shell = null, rail, list, detail, group, rows = [], listed = "", detailed = "", entries = [], shown = [], now, wait;
  const button = (className, title, html, onclick) => { const b = el("button", { type: "button", className, title, innerHTML: html, onclick }); b.setAttribute("aria-label", title); return b; };
  const current = () => shown.find((e) => e.key === mpHoverKey) ?? shown.find((e) => e.key === now.key) ?? shown[0] ?? null;
  const pick = (e) => { if (pickModel(e) !== false) picker.close(); };
  const look = (key) => {
    clearTimeout(wait);
    if (mpHoverKey === key) return;
    mpHoverKey = key;
    mark();
    drawDetail();
  };
  const mark = () => {
    const at = current()?.key;
    for (const r of rows) {
      const on = r.dataset.key === now.key;
      r.classList.toggle("focus", r.dataset.key === at);
      r.classList.toggle("on", on);
      r.setAttribute("aria-checked", on);
    }
  };
  function build() {
    mpHoverKey = null;
    modelQuery = "";
    if (inChat && mpFilter !== "favorites") mpFilter = "all";
    const filters = [["all", "All models", picker.SIGNS.all], ["favorites", "Favorites", picker.SIGNS.star],
      ...(inChat && !canSwitch(view.id) ? [] : (harnesses.length ? shownHarnesses() : [harnessInfo(newHarness)]).map((h) => [h.id, h.available ? h.name : `${h.name} (not installed)`, harnessIcon(h.id), !h.available]))];
    if (!filters.some(([id]) => id === mpFilter)) mpFilter = "all";
    rail = el("div", { className: "mp-pane mp-rail" }, ...filters.map(([id, title, html, dim]) => {
      const b = button(`mp-rail-btn${dim ? " dim" : ""}`, title, html, () => { mpFilter = id; mpHoverKey = null; picker.refresh(); });
      b.dataset.filter = id;
      return b;
    }), ...((inChat && !canSwitch(view.id)) || !canWrite() ? [] : [el("span", { className: "grow" }), button("mp-rail-btn mp-scan", "Look for new models", picker.SIGNS.refresh, () => rescan())]));
    const search = el("input", { type: "search", placeholder: "Search models", ariaLabel: "Search models", autocomplete: "off", spellcheck: false, oninput: (e) => { modelQuery = e.target.value; mpHoverKey = null; picker.refresh(); } });
    search.addEventListener("keydown", (e) => {
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (e.key === "Enter" && shown.length) { e.preventDefault(); pick(current()); }
      if (!step || !shown.length) return;
      e.preventDefault();
      e.stopPropagation(); // the menu would move the focus, and typing on would no longer search
      const keys = rows.map((r) => r.dataset.key);
      look(keys[(keys.indexOf(current()?.key) + step + keys.length) % keys.length]);
      rows.find((r) => r.dataset.key === mpHoverKey)?.scrollIntoView({ block: "nearest" });
    });
    group = button("mp-group", "Change how models are grouped", "", () => {
      mpGroupBy = mpGroupBy === "harness" ? "provider" : "harness";
      localStorage.setItem("ichor_mp_group", mpGroupBy);
      picker.refresh();
    });
    list = el("div", { className: "mp-list" });
    detail = el("div", { className: "mp-pane mp-detail" });
    shell = el("div", { className: "mp-shell" }, rail, el("div", { className: "mp-pane mp-main" }, el("div", { className: "mp-head" }, search, group), list), detail);
    listed = detailed = "";
  }
  function drawList() {
    const words = modelQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    shown = entries.filter((e) => (mpFilter === "all" ? e.available : mpFilter === "favorites" ? favorites.has(e.key) : e.harness === mpFilter)
      && words.every((w) => `${e.name} ${e.id} ${e.provider} ${e.harnessName} ${vendorOf(e).name}`.toLowerCase().includes(w)));
    const what = JSON.stringify([mpFilter, mpGroupBy, modelQuery]);
    const is = JSON.stringify([what, shown.map((e) => [e.key, e.name, e.is_default, e.custom, e.scanning, favorites.has(e.key)])]);
    if (is === listed) return;
    const [again, scroll] = [listed && JSON.parse(listed)[0] === what, list.scrollTop];
    const first = !listed;
    listed = is;
    rows = [];
    const groups = Map.groupBy(shown, (e) => (mpGroupBy === "harness" ? e.harnessName : vendorOf(e).name));
    const parts = [...groups].map(([name, of]) => {
      const icon = mpGroupBy === "harness" ? harnessIcon(of[0].harness) : vendorOf(of[0]).icon;
      const head = el("h4", { innerHTML: icon });
      head.append(name);
      return el("section", {}, head, ...of.flatMap((e) => {
        if (e.placeholder && e.scanning) return [62, 48, 70].map((w) => { const bone = el("div", { className: "mp-bone" }, el("i"), el("i")); bone.style.setProperty("--w", `${w}%`); return bone; });
        const row = el("button", {
          type: "button", className: `mp-row${e.available ? "" : " dim"}`, onclick: () => pick(e), onfocus: () => look(e.key),
          // Waits a moment, so crossing other models on the way to the details doesn't change them.
          onpointerenter: () => { clearTimeout(wait); wait = setTimeout(look, 60, e.key); }, onpointerleave: () => clearTimeout(wait),
          innerHTML: `<span class="mp-mark">${e.harness === "pi" ? picker.BRANDS.pi : vendorOf(e).icon}</span><span class="mp-name">${esc(e.name)}</span>${e.custom ? "<small>Custom</small>" : ""}${e.is_default ? "<small>Default</small>" : ""}${mpGroupBy === "provider" && e.harness !== "pi" ? `<small>${esc(e.harnessName)}</small>` : ""}${favorites.has(e.key) ? `<span class="mp-fav">${picker.SIGNS.star}</span>` : ""}<span class="mp-tick">${picker.SIGNS.tick}</span>`,
        });
        row.setAttribute("role", "menuitemradio");
        row.dataset.key = e.key;
        rows.push(row);
        return [row];
      }));
    });
    if (!parts.length) {
      const [icon, title, text] = modelQuery ? [picker.SIGNS.search, "No match", "Try another name."]
        : mpFilter === "favorites" ? [picker.SIGNS.star, "No favorites yet", "Add the models you use most, and find them here."]
        : inChat && !entries.length ? [picker.SIGNS.refresh, `Waiting for ${harnessInfo(meta(view.id)?.harness).name}`, "Its models show up once it has started."]
        : [picker.BRANDS.pi, "No models yet", "They show up once an agent is installed and signed in."];
      parts.push(el("div", { className: "mp-empty", innerHTML: `${icon}<b>${esc(title)}</b><p>${esc(text)}</p>` }));
    }
    list.replaceChildren(...parts);
    const on = rows.find((r) => r.dataset.key === now.key);
    const center = () => { list.scrollTop = on && !modelQuery ? on.offsetTop - list.clientHeight / 2 : 0; };
    if (again) list.scrollTop = scroll; else center();
    if (!again && !first) list.animate?.([{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 160, easing: "ease-out" });
    if (first) requestAnimationFrame(center); // not on the page yet
  }
  let slider = null;
  function drawDetail() {
    const e = current();
    const last = e && usualLevels()[modelKey(e)];
    const level = !e ? "" : e.key === now.key ? now.level : e.levels.includes(last) ? last : "";
    const rate = e && modelRate(modelRates, e);
    const is = JSON.stringify([e, rate, favorites.has(e?.key)]);
    if (is === detailed) return slider?.set(level); // only the effort moved, so let it slide
    detailed = is;
    slider = null;
    detail.hidden = !e;
    if (!e) return;
    const fact = (name, value) => el("div", { className: "mp-fact" }, el("span", { textContent: name }), el("b", { textContent: value, title: value }));
    const head = el("div", { className: "mp-about" }, el("span", { className: "mp-mark", innerHTML: e.harness === "pi" ? picker.BRANDS.pi : vendorOf(e).icon }), el("b", { textContent: e.name }));
    const facts = [
      fact("Runs in", e.harnessName),
      ...(e.placeholder ? [] : [e.harness === "pi" ? fact("Provider", e.provider) : fact("Made by", vendorOf(e).name)]),
      ...(e.contextWindow ? [fact("Context", formatContext(e.contextWindow))] : []),
    ];
    const note = !e.available ? e.installHint || "Not installed on this machine."
      : e.scanning ? `Asking ${e.harnessName} which models it has…`
      : e.error ? `Couldn't list its models. ${e.error}`
      : e.placeholder ? `${e.harnessName} picks the model. Look for its models to choose one yourself.` : e.description;
    const setTo = guard(async (lv) => {
      if ((e.key !== now.key || now.implicit) && (await pickModel(e)) === false) return;
      await setLevel(lv);
    });
    const joins = inChat && e.available && e.harness !== (meta(view.id)?.harness || "pi");
    if (e.levels.length > 1) slider = picker.slider(e.levels, level, setTo);
    const fav = favorites.has(e.key);
    detail.replaceChildren(
      head,
      ...(e.id ? [el("code", { className: "mp-id", textContent: e.id, title: e.id })] : []),
      ...(!e.placeholder ? [el("div", { className: "mp-price", textContent: priceLabel(rate), title: "API prices from models.dev in USD per million tokens" })] : []),
      ...(note ? [el("p", { className: e.error ? "warn" : "", textContent: note })] : []),
      el("div", { className: "mp-facts" }, ...facts),
      ...(joins ? [el("p", { className: "mp-joins", textContent: `Picking it continues this thread in ${e.harnessName}, with what was said so far.` })] : []),
      ...(slider ? [slider.node] : []),
      ...(!e.available ? [] : [e.placeholder
        ? el("button", { type: "button", className: `mp-do${e.scanning ? " spin" : ""}`, disabled: e.scanning || !canWrite(), innerHTML: `${picker.SIGNS.refresh}<span>${e.scanning ? "Looking…" : e.error ? "Try again" : "Look for models"}</span>`, onclick: () => rescan(e.harness) })
        : el("button", { type: "button", className: `mp-do${fav ? " on" : ""}`, innerHTML: `${picker.SIGNS.star}<span>${fav ? "In favorites" : "Add to favorites"}</span>`, onclick: () => toggleFavorite(e.key) })]),
    );
  }
  return () => {
    if (!shell?.isConnected) build();
    const p = (inChat ? session(view.id).pi : null) ?? { model: null, models: [], levels: [], level: "" };
    const harness = inChat ? meta(view.id)?.harness || "pi" : newHarness;
    now = chosenModel(p, harness, inChat);
    entries = modelEntries(p, harness, inChat);
    for (const b of rail.querySelectorAll("[data-filter]")) { b.classList.toggle("on", b.dataset.filter === mpFilter); b.setAttribute("aria-pressed", b.dataset.filter === mpFilter); }
    const scan = rail.querySelector(".mp-scan");
    if (scan) { scan.classList.toggle("spin", scanning()); scan.disabled = scanning(); }
    group.innerHTML = `${picker.SIGNS.layers}<span>${mpGroupBy === "harness" ? "By harness" : "By provider"}</span>`;
    drawList();
    mark();
    drawDetail();
    return [shell];
  };
}
let newPlan = false;
let newHarness = localStorage.getItem("ichor_harness") ?? "codex";
/** The effort last used with each model, so switching back and forth keeps it. */
const usualLevels = () => { try { return JSON.parse(localStorage.getItem("ichor_levels")) ?? {}; } catch { return {}; } };
const setModel = guard(async (m) => {
  const usual = usualLevels()[modelKey(m)];
  const id = view.id;
  localStorage.removeItem(mineKey(id));
  await pi(id, "set_model", { provider: m.provider, modelId: m.id });
  const level = m.levels?.includes(usual) ? usual : "";
  if (level) await pi(id, "set_thinking_level", { level });
  const last = modelPrefs.last ??= {};
  last[m.harness] = { harness: m.harness, provider: m.provider, id: m.id, name: m.rawName ?? m.name, level };
  localStorage.setItem(preferenceKey(), JSON.stringify(modelPrefs));
  drawBar();
  picker.refresh();
});
const setLevel = guard(async (level) => {
  if (view.kind === "home") {
    const target = newModel ?? homeSelection;
    if (!target) return;
    setNewModel({ harness: target.harness, provider: target.provider, id: target.id, name: target.name, level });
    localStorage.setItem("ichor_levels", JSON.stringify({ ...usualLevels(), [modelKey(target)]: level }));
    drawBar();
    return picker.refresh();
  }
  if (view.kind === "chat" && session(view.id).want) {
    const s = session(view.id);
    s.want.level = level;
    localStorage.setItem("ichor_levels", JSON.stringify({ ...usualLevels(), [modelKey(s.want)]: level }));
    showWanted(s);
    drawBar();
    return picker.refresh();
  }
  const p = session(view.id).pi;
  await pi(view.id, "set_thinking_level", { level });
  p.level = level;
  localStorage.setItem("ichor_levels", JSON.stringify({ ...usualLevels(), [modelKey(p.model)]: level }));
  const harness = meta(view.id)?.harness;
  if (harness && p.model) {
    const last = modelPrefs.last ??= {};
    last[harness] = { harness, provider: p.model.provider || harness, id: p.model.id, name: p.model.name || p.model.id, level };
    localStorage.setItem(preferenceKey(), JSON.stringify(modelPrefs));
  }
  drawBar();
  picker.refresh();
});
const makeRoom = guard(async () => {
  const id = view.id;
  if (busy.has(id)) return toast(`Wait for ${agentName(id)} to finish first.`);
  toast("Summing up the older messages…");
  await pi(id, "compact", {}, 180000);
  toast(`Done. ${agentName(id)} remembers the summary.`);
  const stats = await pi(id, "get_session_stats");
  session(id).pi.context = stats.contextUsage;
  drawBar();
});

// ---- Composer -------------------------------------------------------------------------------

const input = $("input");
function fit() { input.style.height = "auto"; input.style.height = `${input.scrollHeight}px`; }

const mentions = new Map(); // "#title" -> the thread it stands for
const mentionedIn = (text) => [...mentions].filter(([title]) => text.includes(title)).map(([, id]) => id);
/** Puts a mention of a thread at the end of what is being written. */
function mentionThread(id) {
  const title = `#${titleOf(meta(id))}`;
  mentions.set(title, id);
  input.value += `${input.value && !/\s$/.test(input.value) ? " " : ""}${title} `;
  fit(); drawBar(); input.focus();
}
let menu = { items: [], at: 0 };
function closeMenu() { menu = { items: [], at: 0 }; $("menu-pop").hidden = true; }
const suggest = guard(async () => {
  const id = view.kind === "chat" ? view.id : "";
  const before = input.value.slice(0, input.selectionStart);
  const slash = /^\/(\S*)$/.exec(before);
  const at = /(?:^|\s)@(\S*)$/.exec(before);
  let items = [];
  const hash = /(?:^|\s)#([^#\n]*)$/.exec(before);
  if (hash && hash[1].length < 40 && !/^\s/.test(hash[1])) {
    const q = hash[1].toLowerCase();
    items = sessions.filter((s) => s.id !== id && !s.archived && `${titleOf(s)} ${folderName(s.cwd)}`.toLowerCase().includes(q)).slice(0, 30)
      .map((s) => ({ label: titleOf(s), hint: `${folderName(s.cwd)} · ${harnessInfo(s.harness).name}`, from: before.length - hash[1].length - 1, text: `#${titleOf(s)} `, thread: s.id }));
  } else if (!id) return closeMenu();
  else if (slash) {
    const q = slash[1].toLowerCase();
    const sc = [...(meta(id)?.is_lead ? CAPTAIN_COMMANDS : []), ...(session(id).project?.shortcuts ?? []).map((s) => ({ name: s.name, description: s.prompt.slice(0, 90) }))];
    const seen = new Set(sc.map((s) => s.name.toLowerCase()));
    for (const c of pluginCommands) if (!seen.has(c.name)) { seen.add(c.name); sc.push(c); }
    const all = [...sc, ...(session(id).pi?.commands ?? []).filter((c) => !seen.has(c.name.toLowerCase()))];
    const skill = (c) => c.source === "skill" || c.name.startsWith("skill:");
    items = all.filter((c) => c.name.toLowerCase().includes(q))
      .sort((a, b) => Number(skill(b)) - Number(skill(a))).slice(0, 30)
      .map((c) => ({ label: `/${c.name}`, hint: [skill(c) && "Skill", c.description].filter(Boolean).join(" · "), from: 0, text: `/${c.name} ` }));
  } else if (at) {
    const q = at[1].toLowerCase();
    const files = await filesOf(id);
    if (input.value.slice(0, input.selectionStart) !== before) return;
    items = files.filter((f) => f.toLowerCase().includes(q))
      .sort((a, b) => b.split("/").pop().toLowerCase().startsWith(q) - a.split("/").pop().toLowerCase().startsWith(q) || a.length - b.length)
      .slice(0, 30).map((f) => ({ label: f.split("/").pop(), hint: f.split("/").slice(0, -1).join("/"), from: before.length - at[1].length - 1, text: `@${f} ` }));
  }
  if (!items.length) return closeMenu();
  menu = { items, at: 0 };
  drawMenu();
});
function drawMenu() {
  const pop = $("menu-pop");
  pop.hidden = false;
  pop.replaceChildren(...menu.items.map((it, n) => {
    const row = el("div", { className: "opt" }, el("b", { textContent: it.label }), el("span", { textContent: it.hint }));
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", n === menu.at);
    row.onmousedown = (e) => { e.preventDefault(); choose(n); };
    return row;
  }));
  pop.children[menu.at].scrollIntoView({ block: "nearest" });
}
function choose(n) {
  const it = menu.items[n];
  if (it.thread) mentions.set(it.text.trim(), it.thread);
  input.setRangeText(it.text, it.from, input.selectionStart, "end");
  closeMenu(); fit(); drawBar(); input.focus();
}
input.oninput = () => { fit(); drawBar(); suggest(); };
input.parentElement.onclick = () => input.focus();
input.onblur = closeMenu;
input.onkeydown = (e) => {
  if (e.isComposing) return;
  if (menu.items.length) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) { e.preventDefault(); menu.at = (menu.at + step + menu.items.length) % menu.items.length; return drawMenu(); }
    if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); return choose(menu.at); }
    if (e.key === "Escape") return closeMenu();
  }
  if (e.key === "Tab" && !menu.items.length && view.kind === "chat" && !input.value && !busy.has(view.id)) {
    const s = session(view.id);
    if (s.suggestion) {
      e.preventDefault();
      input.value = s.suggestion;
      s.suggestion = "";
      fit(); drawBar(); input.focus();
      return;
    }
  }
  if (e.key === "Enter" && !e.shiftKey && !matchMedia("(hover:none)").matches) { e.preventDefault(); queueNext = e.altKey; $("composer").requestSubmit(); }
  else if (e.key === "Escape" && view.kind === "chat" && busy.has(view.id)) stop();
  else if (e.key === "Escape" && view.kind === "chat" && !input.value && session(view.id).suggestion) { session(view.id).suggestion = ""; drawBar(); }
};

// ---- Images -----------------------------------------------------------------------------------

let pictures = []; // { blob, url } for a picture, { blob, name } for any other file
const MAX_PICTURES = 10;
const MAX_FILE = 8_000_000;
const LONGEST = 1568; // pixels; models see no more than this
const fileChip = (name) => { const c = el("span", { className: "file", title: name }, el("b", { textContent: name }), el("small", { textContent: (/\.([^.]{1,6})$/.exec(name)?.[1] ?? "file").toUpperCase() })); return c; };
/** Files are told to Pi at the end of the message. */
const FILES_MARK = "\n\nAttached files:\n";
const THREADS_MARK = "\n\nMentioned threads (read_thread opens them):\n";
/** A message's own words, and what the server and this page added to them: files and mentioned threads. */
function splitFiles(whole) {
  const cut = whole.lastIndexOf(THREADS_MARK);
  const threads = cut < 0 ? [] : [...whole.slice(cut + THREADS_MARK.length).matchAll(/^- (.*) \((\S+)\)$/gm)].map(([, title, id]) => ({ title, id }));
  const body = threads.length ? whole.slice(0, cut) : whole;
  const at = body.lastIndexOf(FILES_MARK);
  const paths = at < 0 ? [] : body.slice(at + FILES_MARK.length).split("\n");
  return paths.length && paths.every((p) => p.startsWith("- /")) ? { text: body.slice(0, at), files: paths.map((p) => p.split("/").pop()), threads } : { text: body, files: [], threads };
}
function drawPictures() {
  $("attached").hidden = !pictures.length;
  $("attached").replaceChildren(...pictures.map((p) => el("div", {}, p.url ? el("img", { src: p.url, alt: "" }) : fileChip(p.name), el("button", { type: "button", textContent: "×", ariaLabel: "Remove", onclick: () => { URL.revokeObjectURL(p.url); pictures = pictures.filter((x) => x !== p); drawPictures(); } }))));
  drawBar();
}
/** A picture no larger than models can use, so sending it is quick. */
async function smaller(file) {
  const picture = await createImageBitmap(file).catch(() => { throw new Error(`${file.name || "That"} is not an image this browser can read.`); });
  const scale = Math.min(1, LONGEST / Math.max(picture.width, picture.height));
  if (scale === 1 && file.size < 2_000_000 && /^image\/(png|jpeg|webp|gif)$/.test(file.type)) return file;
  const canvas = new OffscreenCanvas(Math.round(picture.width * scale), Math.round(picture.height * scale));
  canvas.getContext("2d").drawImage(picture, 0, 0, canvas.width, canvas.height);
  const png = await canvas.convertToBlob({ type: "image/png" });
  return png.size < 2_000_000 ? png : canvas.convertToBlob({ type: "image/jpeg", quality: 0.88 });
}
const addPictures = guard(async (files) => {
  for (const file of files) {
    if (pictures.length >= MAX_PICTURES) throw new Error(`${MAX_PICTURES} files at most.`);
    if (/^image\/(png|jpeg|webp|gif|bmp|avif)$/.test(file.type)) {
      const blob = await smaller(file);
      pictures.push({ blob, url: URL.createObjectURL(blob) });
    } else {
      if (file.size > MAX_FILE) throw new Error(`${file.name} is too large; 8 MB is the most.`);
      if (!file.size) throw new Error(`${file.name} is empty, or a folder.`);
      pictures.push({ blob: file, name: file.name });
    }
    drawPictures();
  }
});
const imagesIn = (data) => [...(data?.files ?? [])];
$("attach").onclick = () => $("pick-images").click();
$("pick-images").onchange = (e) => { addPictures([...e.target.files]); e.target.value = ""; };
input.onpaste = (e) => { const files = imagesIn(e.clipboardData); if (files.length) { e.preventDefault(); addPictures(files); } };
$("composer").ondragover = (e) => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); $("composer").classList.add("drop"); } };
$("composer").ondragleave = () => $("composer").classList.remove("drop");
$("composer").ondrop = (e) => { e.preventDefault(); $("composer").classList.remove("drop"); addPictures(imagesIn(e.dataTransfer)); };
async function upload(id, { blob, name }) {
  const res = await fetch(name ? `/api/sessions/${id}/attachments?name=${encodeURIComponent(name)}` : `/api/sessions/${id}/images`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": blob.type || "application/octet-stream" }, body: blob });
  const answer = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(answer.message?.replace(/^[a-z ]+: /, "") ?? "The file could not be sent.");
  return answer;
}
function viewPicture(img) {
  const images = [...(img.closest("#log") || img.parentElement).querySelectorAll("img[data-image],img[data-project-image]")].filter((x) => x.src.startsWith("blob:"));
  let index = images.indexOf(img);
  if (index < 0) return;
  const viewer = el("dialog", { className: "picture-viewer", ariaLabel: "Image viewer" });
  const picture = el("img", { alt: "Attachment" });
  const count = el("span", { ariaLive: "polite" });
  const frame = el("div", {}, picture);
  function move(by) {
    index = (index + by + images.length) % images.length;
    picture.src = images[index].src;
    picture.alt = images[index].alt;
    count.textContent = `${index + 1} / ${images.length}`;
    frame.classList.remove("zoom");
  }
  picture.onclick = () => frame.classList.toggle("zoom");
  viewer.onkeydown = (e) => { if (e.key === "ArrowLeft") move(-1); if (e.key === "ArrowRight") move(1); };
  viewer.onclose = () => viewer.remove();
  viewer.onclick = (e) => { if (e.target === viewer || e.target === frame) viewer.close(); };
  viewer.append(frame, el("footer", {},
    el("button", { textContent: "Previous", hidden: images.length < 2, onclick: () => move(-1) }), count,
    el("button", { textContent: "Next", hidden: images.length < 2, onclick: () => move(1) }),
    el("button", { textContent: "Close", onclick: () => viewer.close() })));
  document.body.append(viewer);
  move(0);
  viewer.showModal();
}
const imageUrls = new Map(), fileImageUrls = new Map();
function releaseImages(cache) {
  for (const pending of cache.values()) pending.then((url) => URL.revokeObjectURL(url), () => {});
  cache.clear();
}
/** Pictures need the sign-in token, so an <img> can't load them by itself. */
async function showImage(img, id, cache = imageUrls) {
  const name = img.dataset.image;
  img.tabIndex = 0;
  img.setAttribute("role", "button");
  img.onclick = () => viewPicture(img);
  img.onkeydown = (e) => { if (["Enter", " "].includes(e.key)) { e.preventDefault(); img.click(); } };
  img.src = "data:,";
  const path = img.dataset.projectImage;
  const root = meta(id)?.cwd || "";
  const rel = path?.startsWith(root + "/") ? path.slice(root.length + 1) : path;
  const url = name ? `/api/sessions/${id}/images/${name}` : `/api/sessions/${id}/file?image=1&path=${encodeURIComponent(rel)}`;
  if (!cache.has(url)) cache.set(url, fetch(url, { headers: { Authorization: `Bearer ${token}` } })
    .then((r) => r.ok ? r.blob() : Promise.reject(new Error("gone"))).then((b) => URL.createObjectURL(b)));
  const pending = cache.get(url);
  try { img.src = await pending; } catch {
    if (cache.get(url) === pending) cache.delete(url);
    img.replaceWith(path || "[image no longer here]");
  }
}

// ---- Messages that wait their turn ----

function drawQueue() {
  const list = view.kind === "chat" ? session(view.id).queue : [];
  $("queue").hidden = !list.length;
  $("queue").replaceChildren(...list.map((q) => {
    const { text, files } = splitFiles(q.body);
    return el("div", {}, el("i", { textContent: "Next:" }), el("span", { textContent: `${text}${q.images || files.length ? " (with files)" : ""}`, title: q.body }),
      ...(canWrite() ? [
        el("button", { className: "quiet", textContent: busy.has(q.session_id) ? "Steer now" : "Send now", onclick: guard(() => api(`/api/queue/${q.id}/send`, { method: "POST" })) }),
        el("button", { className: "quiet", textContent: "Edit", onclick: guard(async () => { await api(`/api/queue/${q.id}`, { method: "DELETE" }); if (!input.value.trim()) input.value = q.body; else input.value += `\n${q.body}`; fit(); drawBar(); input.focus(); }) }),
        el("button", { className: "quiet", textContent: "Remove", onclick: guard(() => api(`/api/queue/${q.id}`, { method: "DELETE" })) }),
      ] : []));
  }));
}

let sending = false;
let queueNext = false;
$("later").onclick = () => { queueNext = true; $("composer").requestSubmit(); };
$("composer").onsubmit = guard(async (e) => {
  e.preventDefault();
  const text = input.value.trim() || (pictures.length ? "Have a look at this." : "");
  const queue = queueNext;
  queueNext = false;
  if (!text || sending) return;
  sending = true;
  const sent = pictures;
  closeMenu();
  const from = view;
  try {
    let id = from.id;
    const copying = from.kind === "chat" && inPi(id);
    const body = { body: text, queue, threads: mentionedIn(text) };
    if (from.kind === "home") {
      const cwd = newFolder || "";
      const chosenHarness = newHarness || "codex";
      const first = homeSelection;
      const scratch = canDecide() && newFolder === "";
      const made = await api("/api/sessions", { method: "POST", body: { cwd, scratch, harness: chosenHarness } });
      id = made.id;
      if (newPlan) {
        newPlan = false;
        await pi(id, "set_plan_mode", { on: true }).catch(() => {});
      }
      if (!made.scratch) localStorage.setItem("ichor_folder", made.cwd);
      if (first) { body.model = modelKey(first); body.thinking = first.level; }
    }
    const chosen = from.kind === "chat" ? session(id).pi : null;
    if (chosen?.model) { body.model = modelKey(chosen.model); body.thinking = chosen.level ?? ""; }
    if (sent.length) {
      const stored = await Promise.all(sent.map((p) => upload(id, p)));
      body.images = stored.filter((_, n) => !sent[n].name);
      const files = stored.filter((_, n) => sent[n].name);
      if (files.length) body.body += FILES_MARK + files.map((p) => `- ${p}`).join("\n");
    }
    await api(`/api/sessions/${id}/messages`, { method: "POST", body });
    if (from.kind === "home" && view === from) {
      draftModel = null;
      draftFolder = newFolder = null;
      keepHarness();
    }
    pictures = pictures.filter((p) => !sent.includes(p));
    drawPictures();
    // Only once the server has it, so a failed send never loses the text; and only if that text is
    // still on screen, since people may have moved on to another session meanwhile.
    if (view === from) input.value = "";
    if (copying) {
      reread(id); // the messages now come from the copy, with IDs of its own
      await loadSessions();
    }
    session(id).draft = "";
    session(id).suggestion = "";
    session(id).run = null;
    fit();
    if (from.kind === "home" || (!copying && !meta(id)?.title)) await loadSessions();
    if (view !== from) return;
    stick = true;
    if (from.kind === "home") location.hash = `#/s/${id}`; else await sync(id);
  } finally { sending = false; drawBar(); }
});
const stop = guard(() => api(`/api/sessions/${view.id}/abort`, { method: "POST" }));
$("stop").onclick = stop;

// ---- Changes: the uncommitted work in a session's folder ----------------------------------------

let panel = null; // "changes", "files", "threads", "artifacts", "plugin:<id>" or null
const panelPlugin = () => (panel?.startsWith("plugin:") ? panel.slice(7) : undefined);
function showPanel(which) {
  if (panel === "files" && which !== "files") closeFile();
  panel = which;
  $("files").hidden = !which;
  $("changes").hidden = which !== "changes";
  $("file-panel").hidden = which !== "files";
  $("artifacts-panel").hidden = which !== "artifacts";
  $("plugin-panel").hidden = !panelPlugin();
  if (!panelPlugin()) $("plugin-frame").replaceChildren();
  if (!which) { document.body.classList.remove("wide"); syncWideButtons(); }
  if (which === "artifacts" && view.kind === "chat") drawArtifacts(view.id);
  $("changes-toggle").setAttribute("aria-expanded", which === "changes");
  $("files-toggle").setAttribute("aria-expanded", which === "files");
}

function drawArtifacts(id) {
  const s = session(id);
  const arts = s.artifacts ?? [];
  const active = arts.find((a) => a.id === s.activeArtifact) ?? arts.at(-1) ?? null;
  s.activeArtifact = active?.id ?? null;
  $("artifact-title").textContent = active ? active.title : "Artifacts";
  $("artifact-save").hidden = !active;
  $("artifact-delete").hidden = !active || !canWrite();
  $("artifact-keep").hidden = active?.kind !== "html" || !canWrite();
  $("artifact-keep").onclick = guard(async () => {
    const name = el("input", { value: active.title.slice(0, 60), ariaLabel: "Name", required: true, maxLength: 60 });
    const yes = await dialog((form) => form.append(el("h3", { textContent: "Keep as an app" }), el("p", { textContent: "It gets a place in the sidebar, for everyone here. The artifact stays in this thread, and later changes to it don't change the app." }),
      field("Name", name), row(cancel(), el("button", { value: "ok", className: "primary", textContent: "Keep" }))));
    if (!yes) return;
    // One that is there already keeps its place.
    const base = name.value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 36).replace(/-$/, "") || "app";
    let app = base;
    for (let n = 2; plugins.some((p) => p.id === app); n++) app = `${base}-${n}`;
    await api("/api/plugins", { method: "POST", body: { id: app, title: name.value.trim(), description: `Made in “${titleOf(meta(id))}”`, html_view: active.content } });
    await loadApps();
    location.hash = `#/app/${app}`;
  });
  $("artifact-tabs").replaceChildren(...arts.map((a) => el("button", {
    type: "button",
    className: `art-tab${a.id === active?.id ? " on" : ""}`,
    textContent: a.title,
    onclick: () => { s.activeArtifact = a.id; drawArtifacts(id); },
  })));
  if (!active) {
    $("artifact-body").replaceChildren(el("p", { className: "empty art-empty", textContent: "Ask the agent for a dashboard, chart, diagram, or prototype and it will appear live here." }));
    return;
  }
  if (active.kind === "markdown") {
    const box = el("div", { className: "md art-md" });
    box.innerHTML = markdown(active.content);
    $("artifact-body").replaceChildren(box);
  } else {
    const html = active.kind === "svg"
      ? `<div style="display:grid;place-items:center;min-height:100vh;padding:16px">${active.content}</div>`
      : active.content;
    const frame = el("iframe", {
      title: active.title,
      sandbox: "allow-scripts allow-forms",
      srcdoc: sealed(html),
    });
    $("artifact-body").replaceChildren(frame);
  }
  $("artifact-save").onclick = guard(async () => {
    const ext = active.kind === "markdown" ? "md" : active.kind === "svg" ? "svg" : "html";
    const ans = await dialog((form) => form.append(
      el("h3", { textContent: `Save "${active.title}" to project` }),
      el("input", { name: "path", value: `${active.id}.${ext}`, required: true }),
      row(cancel(), el("button", { value: "ok", className: "primary", textContent: "Save" })),
    ));
    if (!ans) return;
    await api(`/api/sessions/${id}/file`, { method: "POST", body: { path: ans.form.elements.path.value.trim(), text: active.content, replace: true } });
    toast(`Saved ${ans.form.elements.path.value.trim()}`);
  });
  $("artifact-delete").onclick = guard(async () => {
    const doomed = active.id;
    s.artifacts = s.artifacts.filter((a) => a.id !== doomed);
    if (s.activeArtifact === doomed) s.activeArtifact = s.artifacts.at(-1)?.id ?? null;
    drawHeader();
    drawArtifacts(id);
    if (!doomed.startsWith("w-")) await pi(id, "delete_artifact", { artifactId: doomed });
  });
}

$("artifacts-close").onclick = () => showPanel(null);
function syncWideButtons() {
  const wide = document.body.classList.contains("wide");
  for (const b of document.querySelectorAll(".panel-wide")) {
    b.setAttribute("aria-pressed", String(wide));
    b.title = wide ? "Exit fullscreen" : "Fullscreen";
    b.setAttribute("aria-label", b.title);
    b.classList.toggle("on", wide);
  }
}
for (const b of document.querySelectorAll(".panel-wide")) {
  b.onclick = () => { document.body.classList.toggle("wide"); syncWideButtons(); };
}
let diffMode = localStorage.getItem("ichor_diff_mode") === "split" ? "split" : "unified";
let diffWrap = localStorage.getItem("ichor_diff_wrap") === "1";
function syncDiffToolbar() {
  $("diff-unified").setAttribute("aria-pressed", String(diffMode === "unified"));
  $("diff-split").setAttribute("aria-pressed", String(diffMode === "split"));
  $("diff-wrap").setAttribute("aria-pressed", String(diffWrap));
  $("diff-wrap").classList.toggle("on", diffWrap);
  $("change-list").classList.toggle("diff-wrap", diffWrap);
}
function redrawOpenDiffs() {
  const id = view.id;
  if (!id || panel !== "changes") return;
  for (const node of $("change-list").querySelectorAll(".change[data-open]")) {
    const f = session(id).changes?.files?.find((x) => x.path === node.dataset.path);
    if (f) { delete node.dataset.open; while (node.children.length > 1) node.lastChild.remove(); guard(() => toggleDiff(node, f))(); }
  }
}
$("diff-unified").onclick = () => { if (diffMode === "unified") return; diffMode = "unified"; localStorage.setItem("ichor_diff_mode", diffMode); syncDiffToolbar(); redrawOpenDiffs(); };
$("diff-split").onclick = () => { if (diffMode === "split") return; diffMode = "split"; localStorage.setItem("ichor_diff_mode", diffMode); syncDiffToolbar(); redrawOpenDiffs(); };
$("diff-wrap").onclick = () => { diffWrap = !diffWrap; localStorage.setItem("ichor_diff_wrap", diffWrap ? "1" : "0"); syncDiffToolbar(); };
function syncDiffAll() {
  const nodes = [...$("change-list").querySelectorAll(".change")];
  const allOpen = nodes.length > 0 && nodes.every((n) => n.dataset.open);
  $("diff-all").title = allOpen ? "Collapse all files" : "Expand all files";
  $("diff-all").setAttribute("aria-label", $("diff-all").title);
}
$("diff-all").onclick = guard(async () => {
  const nodes = [...$("change-list").querySelectorAll(".change")];
  const anyClosed = nodes.some((n) => !n.dataset.open);
  const files = session(view.id).changes?.files ?? [];
  for (const node of nodes) {
    const f = files.find((x) => x.path === node.dataset.path);
    if (!f) continue;
    if (anyClosed && !node.dataset.open) await toggleDiff(node, f);
    else if (!anyClosed && node.dataset.open) await toggleDiff(node, f);
  }
  syncDiffAll();
});
syncDiffToolbar();

function togglePanel() {
  if (panel) return showPanel(null);
  if (view.kind !== "chat") return;
  if (session(view.id).artifacts?.length) return showPanel("artifacts");
  if (!$("changes-toggle").hidden) return $("changes-toggle").click();
  if (!$("files-toggle").hidden) $("files-toggle").click();
}
async function loadChanges(id) {
  const s = session(id);
  if (readOnly(id)) return;
  s.changes = await api(`/api/sessions/${id}/changes`);
  if (view.kind !== "chat" || view.id !== id) return;
  drawHeader();
  if (panel === "changes") s.changes.repo ? drawChanges() : showPanel(null);
}
/** Files this session's Pi wrote with its own tools. Files a command or script made aren't known. */
function touchedBy(id) {
  const root = `${meta(id)?.cwd ?? ""}/`;
  const paths = new Set();
  for (const { msg } of session(id).items) {
    if (msg?.role !== "assistant") continue;
    for (const c of msg.content ?? []) {
      if (c.type === "toolCall" && ["edit", "write"].includes(c.name) && typeof c.arguments?.path === "string") paths.add(c.arguments.path.replace(/^@/, "").replace(root, "").replace(/^\.\//, ""));
    }
  }
  return paths;
}
const statOf = (f) => (f.status === "conflict" ? "conflict" : f.add === null ? f.status : `<i>+${f.add}</i> <s>−${f.del}</s>`);
function diffHtml(text, path, mode = "unified") {
  const lines = text.replace(/\n$/, "").split("\n");
  const start = lines.findIndex((l) => l.startsWith("@@"));
  if (start < 0) return `<div class="h">${esc(lines.find((l) => /^Binary|^old mode|^deleted/.test(l)) ?? "No text changes")}</div>`;
  return mode === "split" ? diffSplitLines(lines.slice(start), path) : diffLines(lines.slice(start), path);
}
function drawChanges() {
  const id = view.id;
  const s = session(id);
  const { branch, files } = s.changes;
  $("branch").textContent = branch || "Detached HEAD";
  $("branch").title = $("branch").textContent;
  const staged = files.filter((f) => f.staged);
  if (!staged.length) s.stagedOnly = false;
  $("commit-scope").value = s.stagedOnly ? "staged" : "selected";
  $("commit-scope").options[1].disabled = !staged.length;
  $("commit-scope").options[1].textContent = `Staged only (${staged.length})`;
  const touched = touchedBy(id);
  const picked = (f) => isPicked(s, touched, f);
  const rowOf = (f) => {
    const box = el("input", { type: "checkbox", checked: picked(f), disabled: s.stagedOnly || f.status === "conflict", onchange: (e) => { s.picked.set(f.path, e.target.checked); drawCommit(); } });
    box.setAttribute("aria-label", `Commit ${f.path}`);
    const name = el("span", { title: f.path });
    name.append(el("bdi", { textContent: f.path }));
    const found = notesOf(id).filter((n) => n.by && n.path === f.path).length;
    const stat = el("span", { className: "stat", innerHTML: `${found ? `<em>${found} ${found === 1 ? "finding" : "findings"}</em> ` : ""}${s.stagedOnly ? "" : statOf(f)}` });
    const node = el("div", { className: "change" }, el("div", {}, box, el("button", { type: "button", className: "open", onclick: guard(() => toggleDiff(node, f)) }, name, ...(f.staged && !s.stagedOnly ? [el("small", { textContent: "Staged" })] : []), stat)));
    node.dataset.path = f.path;
    return node;
  };
  const open = [...$("change-list").querySelectorAll(".change[data-open]")].map((n) => n.dataset.path);
  const mine = files.filter((f) => touched.has(f.path));
  const rest = files.filter((f) => !touched.has(f.path));
  const part = (title, list) => {
    if (!list.length) return [];
    if (s.stagedOnly) return [el("h3", {}, title), ...list.map(rowOf)];
    const all = list.every(picked);
    return [el("h3", {}, title, el("button", { type: "button", className: "quiet", textContent: all ? "Select none" : "Select all", onclick: () => { for (const f of list) if (f.status !== "conflict") s.picked.set(f.path, !all); drawChanges(); } })), ...list.map(rowOf)];
  };
  $("change-list").replaceChildren(...(s.stagedOnly ? part("Staged changes", staged) : [...part(`Edited by ${agentName(id)} here`, mine), ...part(mine.length ? "Other changes in this folder" : "Changes in this folder", rest)]),
    ...(files.length ? [] : [el("p", { className: "empty", textContent: "Everything is committed." })]));
  for (const node of $("change-list").querySelectorAll(".change")) if (open.includes(node.dataset.path)) guard(() => toggleDiff(node, files.find((f) => f.path === node.dataset.path)))();
  const copy = meta(id)?.parent_id && ownCopy(id);
  $("changes").classList.toggle("copy", Boolean(copy));
  if (copy) $("branch").textContent = "Its own copy";
  $("bring").hidden = !copy || !files.length;
  $("commit").hidden = copy || !files.length;
  $("open-pr").hidden = copy || !canWrite() || Boolean(meta(id)?.pull_url && !["merged", "closed"].includes(meta(id).pull_status));
  const isPiChanges = (meta(id)?.harness || "pi") === "pi";
  $("review").hidden = !files.length || !isPiChanges;
  $("review").disabled = s.reviewing;
  $("review").textContent = s.reviewing ? "Reviewing…" : "Review";
  $("diff-bar").hidden = !files.length;
  const totalAdd = files.reduce((n, f) => n + (f.add || 0), 0);
  const totalDel = files.reduce((n, f) => n + (f.del || 0), 0);
  $("diff-total").innerHTML = `${files.length} ${files.length === 1 ? "file" : "files"} · <i>+${totalAdd}</i> <s>−${totalDel}</s>`;
  syncDiffToolbar();
  syncDiffAll();
  $("branch-new").hidden = Boolean(copy) || !canDecide();
  const writers = commitWriters();
  const savedWriter = s.writer || localStorage.getItem("ichor_commit_writer") || "";
  $("commit-writer").replaceChildren(...writers.map((h) => {
    const group = el("optgroup", { label: h.name });
    group.append(el("option", { value: `${h.id}|`, textContent: `${h.name} · Default` }));
    for (const m of modelsFor(h)) {
      const mid = h.id === "pi" ? `${m.provider}/${m.id}` : m.id;
      group.append(el("option", { value: `${h.id}|${mid}`, textContent: h.id === "pi" ? `${m.provider} · ${displayModel(m)}` : displayModel(m) }));
    }
    return group;
  }));
  const allValues = [...$("commit-writer").options].map((o) => o.value);
  const preferred = savedWriter && allValues.includes(savedWriter) ? savedWriter
    : allValues.find((v) => v === `${meta(id)?.harness}|`) ?? allValues[0] ?? "";
  $("commit-writer").value = preferred;
  $("commit-writer").hidden = $("commit-gen").hidden = !writers.length;
  $("verdict").hidden = !s.reviewing && !(s.verdict && files.length);
  $("verdict").innerHTML = s.reviewing ? `${face(`${id}reviewer`, "working")}<span>The reviewer is reading your changes.</span>` : s.verdict ? `${face(`${id}reviewer`, s.verdict.findings.length ? "asking" : "awake")}<span>${esc(s.verdict.summary)}</span>` : "";
  drawNotes();
  $("commit-message").value = s.commitDraft || "";
  drawCommit(touched);
}
function isPicked(s, touched, f) {
  return s.stagedOnly ? f.staged : s.picked.get(f.path) ?? touched.has(f.path);
}
function chosen(touched = touchedBy(view.id)) {
  const s = session(view.id);
  return s.changes.files.filter((f) => f.status !== "conflict" && isPicked(s, touched, f)).map((f) => f.path);
}
const commitWriters = () => harnesses.filter((h) => h.available && ["codex", "claude", "pi"].includes(h.id));
function drawCommit(touched) {
  const id = view.id, s = session(id);
  $("bring-go").textContent = busy.has(id) ? "Still working" : `Bring into ${folderName(meta(meta(id)?.parent_id)?.cwd)}`;
  $("bring-go").disabled = busy.has(id);
  const n = chosen(touched).length;
  if (s.generatedFor && s.generatedFor !== JSON.stringify([Boolean(s.stagedOnly), chosen(touched)])) {
    s.commitDraft = $("commit-message").value = "";
    s.generatedFor = null;
  }
  const locked = busy.has(id) || s.committing || s.drafting;
  $("branch-new").disabled = Boolean(locked);
  $("commit-go").textContent = s.committing ? "Committing…" : busy.has(id) ? "Agent working" : n ? `Commit ${n} ${n === 1 ? "file" : "files"}` : "Select files";
  $("commit-go").disabled = !n || Boolean(locked) || !$("commit-message").value.trim();
  $("commit-gen").disabled = !n || Boolean(locked);
  $("commit-gen").textContent = s.drafting ? "Drafting…" : "Draft message";
  $("commit-scope").disabled = Boolean(locked);
  $("commit-writer").disabled = Boolean(locked);
}
$("commit-message").oninput = () => {
  const s = session(view.id);
  s.commitDraft = $("commit-message").value;
  s.generatedFor = null;
  drawCommit();
};
$("commit-scope").onchange = () => {
  const s = session(view.id);
  s.stagedOnly = $("commit-scope").value === "staged";
  drawChanges();
};
$("commit-writer").onchange = () => {
  session(view.id).writer = $("commit-writer").value;
  localStorage.setItem("ichor_commit_writer", $("commit-writer").value);
};
$("branch-new").onclick = guard(async () => {
  const id = view.id;
  const url = `/api/sessions/${id}/branches`;
  const branches = await api(url);
  if (view.id !== id) return;
  const name = el("input", { required: true, placeholder: "feat/sidebar", ariaLabel: "Branch name", spellcheck: false });
  const base = el("select", {}, el("option", { value: "HEAD", textContent: `Current HEAD · ${session(id).changes.branch || "detached"}` }),
    ...branches.filter(Boolean).map((b) => el("option", { value: b, textContent: b })));
  const yes = await dialog((form) => form.append(el("h3", { textContent: "Create branch" }),
    field("Branch name", name), field("Start from", base),
    el("p", { textContent: "Switches this working folder for every thread using it. Git will stop if switching would overwrite local changes." }),
    row(cancel(), el("button", { value: "ok", className: "primary", textContent: "Create and switch" }))));
  if (!yes || !name.value.trim()) return;
  await api(url, { method: "POST", body: { name: name.value.trim(), base: base.value } });
  toast(`Switched to ${name.value.trim()}.`);
  await loadChanges(id);
});
$("commit-gen").onclick = guard(async () => {
  const id = view.id, s = session(id), paths = chosen();
  const [writer = "", model = ""] = ($("commit-writer").value || "").split("|");
  if (!paths.length || !writer || s.drafting) return;
  const before = $("commit-message").value;
  const staged = Boolean(s.stagedOnly);
  s.drafting = true;
  drawCommit();
  try {
    const { message } = await pi(id, "git_commit_message", { paths, staged, writer, model }, 610000);
    if (view.id !== id || panel !== "changes") return;
    if (before !== $("commit-message").value || staged !== Boolean(s.stagedOnly) || JSON.stringify(paths) !== JSON.stringify(chosen())) {
      toast("The selection or message changed. Draft again to use the current selection.");
      return;
    }
    s.commitDraft = $("commit-message").value = message;
    s.generatedFor = JSON.stringify([staged, paths]);
  } finally {
    s.drafting = false;
    if (view.id === id && panel === "changes") drawCommit();
  }
});
// ---- Notes on lines, sent to Pi together ----

const notesKey = (id) => `ichor_notes_${id}`;
function notesOf(id) {
  const s = session(id);
  if (!s.notes) { try { s.notes = JSON.parse(localStorage.getItem(notesKey(id))) ?? []; } catch { s.notes = []; } }
  return s.notes;
}
function keepNotes(id) {
  const notes = notesOf(id);
  if (notes.length) localStorage.setItem(notesKey(id), JSON.stringify(notes)); else localStorage.removeItem(notesKey(id));
  drawNotes();
}
/** Turns a review this browser hasn't seen into notes on the lines it is about. */
function takeReview(id, r) {
  const s = session(id);
  s.verdict = r;
  const key = `ichor_review_${id}`;
  if (localStorage.getItem(key) === String(r.id)) return;
  localStorage.setItem(key, r.id);
  const notes = notesOf(id).filter((n) => !n.by);
  notes.push(...r.findings.map((f) => ({ path: f.path, line: f.line, removed: false, code: "", text: f.problem, by: `Reviewer · ${f.severity}` })));
  s.notes = notes;
  if (notes.length) localStorage.setItem(notesKey(id), JSON.stringify(notes));
}
$("review").onclick = guard(async () => {
  const id = view.id;
  await pi(id, "review");
  session(id).reviewing = true;
  drawChanges();
});
function drawNotes() {
  const n = notesOf(view.id).length;
  $("notes").hidden = !n;
  $("notes-go").textContent = `Send ${n} ${n === 1 ? "note" : "notes"} to ${agentName(view.id)}`;
}
/** Lets every line of an open diff take a note. */
function takeNotes(pre, path, text) {
  const id = view.id;
  let oldLine = 0;
  let newLine = 0;
  const lines = text.replace(/\n$/, "").split("\n");
  const shown = lines.slice(Math.max(0, lines.findIndex((l) => l.startsWith("@@"))));
  const rows = [...pre.children];
  shown.forEach((l, i) => {
    const at = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(l);
    if (at) { oldLine = Number(at[1]); newLine = Number(at[2]); return; }
    if (!rows[i] || l[0] === "\\") return;
    const line = l[0] === "-" ? oldLine : newLine;
    if (l[0] !== "+") oldLine++;
    if (l[0] !== "-") newLine++;
    const place = { path, line, removed: l[0] === "-", code: l.slice(1) };
    const mine = () => notesOf(id).find((n) => n.path === path && n.line === line && n.removed === place.removed && (n.by || n.code === place.code));
    const show = (note) => {
      const area = el("textarea", { rows: 2, value: note?.text ?? "", placeholder: `Note on line ${line}` });
      area.setAttribute("aria-label", `Note on line ${line}`);
      const box = el("div", { className: `line-note${note?.by ? " found" : ""}` }, ...(note?.by ? [el("b", { textContent: note.by })] : []), area);
      const drop = () => { const n = mine(); if (n) notesOf(id).splice(notesOf(id).indexOf(n), 1); box.remove(); keepNotes(id); };
      area.oninput = () => {
        const n = mine();
        if (!area.value.trim()) { if (n) notesOf(id).splice(notesOf(id).indexOf(n), 1); } else if (n) n.text = area.value; else notesOf(id).push({ ...place, text: area.value });
        keepNotes(id);
      };
      box.append(el("div", {}, el("button", { type: "button", className: "quiet", textContent: "Remove", onclick: drop })));
      rows[i].after(box);
      return area;
    };
    rows[i].title = "Add a note";
    rows[i].onclick = () => { if (getSelection().toString() || rows[i].nextSibling?.classList.contains("line-note")) return; show(mine()).focus(); };
    if (mine()) show(mine());
  });
}
$("notes-go").onclick = guard(async () => {
  const id = view.id;
  const notes = notesOf(id).toSorted((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
  const text = `Please go through these notes on your changes:\n\n${notes.map((n) => `${n.path}, line ${n.line}${n.removed ? " (removed)" : ""}:\n${n.by ? "" : `> ${n.code.trim() || "(empty line)"}\n`}${n.text.trim()}`).join("\n\n")}`;
  $("notes-go").disabled = true;
  try {
    await api(`/api/sessions/${id}/messages`, { method: "POST", body: { body: text } });
    session(id).notes = [];
    keepNotes(id);
    if (view.id === id) { stick = true; if (matchMedia("(max-width:820px)").matches) showPanel(null); else drawChanges(); await sync(id); }
  } finally { $("notes-go").disabled = false; }
});

async function toggleDiff(node, f) {
  if (node.dataset.open) { delete node.dataset.open; while (node.children.length > 1) node.lastChild.remove(); syncDiffAll(); return; }
  node.dataset.open = "1";
  const { diff, cut } = await api(`/api/sessions/${view.id}/diff?path=${encodeURIComponent(f.path)}&staged=${session(view.id).stagedOnly ? 1 : 0}`);
  if (!node.dataset.open || node.children.length > 1) return;
  const split = diffMode === "split";
  node.append(el("pre", { className: `diff${split ? " diff-split" : ""}`, innerHTML: diffHtml(diff, f.path, diffMode) + (cut ? `<div class="h">The rest is too long to show.</div>` : "") }),
    el("div", { className: "change-foot" },
      el("button", { type: "button", className: "quiet", textContent: "Ask about file", onclick: () => mention(f.path) }),
      el("button", { type: "button", className: "quiet", textContent: "Copy path", onclick: () => copyText(f.path, "Copied file path.") })));
  if (!split) takeNotes(node.querySelector("pre"), f.path, diff);
  syncDiffAll();
}
function mention(path) {
  input.value = `${input.value}${input.value && !/\s$/.test(input.value) ? " " : ""}@${path} `;
  if (matchMedia("(max-width:820px)").matches) showPanel(null);
  fit(); drawBar(); input.focus();
}
$("changes-toggle").onclick = guard(async () => {
  if (panel === "changes") return showPanel(null);
  showPanel("changes");
  $("commit-message").value = "";
  drawChanges();
  await loadChanges(view.id);
});
$("changes-close").onclick = () => showPanel(null);
$("bring-go").onclick = guard(async () => {
  const id = view.id;
  const captain = meta(id).parent_id;
  $("bring-go").disabled = true;
  try {
    const files = await api(`/api/sessions/${id}/copy`, { method: "POST" });
    for (const f of files) session(captain).picked.set(f, true);
    toast(files.length ? `Brought in ${files.length} ${files.length === 1 ? "file" : "files"}. Commit them from ${titleOf(meta(captain))}.` : "Nothing new to bring in.");
    await loadChanges(id);
  } finally { if (view.id === id && panel === "changes") drawCommit(); }
});
$("commit").onsubmit = guard(async (e) => {
  e.preventDefault();
  const id = view.id;
  const s = session(id), paths = chosen(), message = $("commit-message").value.trim();
  if (!paths.length || !message || s.committing || s.drafting || busy.has(id)) return;
  s.committing = true;
  drawCommit();
  try {
    const { commit } = await api(`/api/sessions/${id}/commit`, { method: "POST", body: { message, paths, staged: Boolean(s.stagedOnly) } });
    s.picked.clear();
    s.commitDraft = "";
    s.generatedFor = null;
    toast(`Committed as ${commit}.`);
    await loadChanges(id);
  } finally {
    s.committing = false;
    if (view.id === id && panel === "changes") drawCommit();
  }
});

// ---- Files ----------------------------------------------------------------------------------

async function filesOf(id) {
  const s = session(id);
  return (s.files ??= await api(`/api/sessions/${id}/files`));
}
function drawFiles(files) {
  const q = $("file-filter").value.toLowerCase();
  const hits = files.filter((f) => f.toLowerCase().includes(q));
  $("file-list").replaceChildren(...hits.slice(0, 500).map((f) => {
    const cut = f.lastIndexOf("/") + 1;
    const b = el("button", { title: f }, el("i", { textContent: f.slice(0, cut) }), f.slice(cut));
    b.onclick = guard(() => openFile(f));
    return b;
  }), ...(hits.length ? [] : [el("p", { className: "empty", textContent: "No matching files." })]));
}
async function loadFiles() { drawFiles(await filesOf(view.id)); }
async function openFile(path) {
  const image = /\.(png|jpe?g|webp|gif)$/i.test(path);
  const id = view.id;
  const text = image ? "" : await api(`/api/sessions/${id}/file?path=${encodeURIComponent(path)}`, { text: true });
  if (view.id !== id || panel !== "files") return;
  releaseImages(fileImageUrls);
  const isMarkdown = /\.(md|markdown)$/i.test(path);
  $("file-text").hidden = image || isMarkdown;
  $("file-md").hidden = !image && !isMarkdown;
  const lines = isMarkdown ? [] : codeLines(text.replace(/\n$/, ""), { path });
  $("file-text").className = lines.length < 5000 ? "lines" : "";
  if (lines.length < 5000) $("file-text").innerHTML = lines.map((l) => `<span>${l}\n</span>`).join("");
  else $("file-text").textContent = text;
  $("file-md").innerHTML = isMarkdown ? markdown(text.replace(/^---\n[\s\S]*?\n---\n/, "")) : "";
  if (image) {
    const img = el("img", { alt: path });
    img.dataset.projectImage = path;
    $("file-md").replaceChildren(img);
  }
  for (const img of $("file-md").querySelectorAll("img[data-project-image]")) {
    if (isMarkdown && !img.dataset.projectImage.startsWith("/")) img.dataset.projectImage = path.slice(0, path.lastIndexOf("/") + 1) + img.dataset.projectImage;
    showImage(img, id, fileImageUrls);
  }
  $("file-name").textContent = path;
  $("file-view").hidden = false;
  $("file-list").hidden = document.querySelector("#file-panel > .files-head").hidden = true;
}
function closeFile() {
  releaseImages(fileImageUrls);
  $("file-view").hidden = true;
  $("file-list").hidden = document.querySelector("#file-panel > .files-head").hidden = false;
}
$("files-toggle").onclick = guard(async () => { showPanel(panel === "files" ? null : "files"); if (panel) { closeFile(); await loadFiles(); } });
$("files-close").onclick = () => showPanel(null);
$("file-back").onclick = closeFile;
$("file-filter").oninput = guard(loadFiles);
$("file-mention").onclick = () => mention($("file-name").textContent);

// ---- Search ----------------------------------------------------------------------------------

let hits = [];
let hitAt = 0;
let asked = 0;
const marked = (text, q) => { const at = text.toLowerCase().indexOf(q.toLowerCase()); return at < 0 || !q ? esc(text) : `${esc(text.slice(0, at))}<mark>${esc(text.slice(at, at + q.length))}</mark>${esc(text.slice(at + q.length))}`; };
function drawHits(q, looking) {
  $("hits").innerHTML = hits.map((h, n) => `<a href="${h.href}" role="option" aria-selected="${n === hitAt}"><span class="hit-icon"></span><span>${marked(h.title, q)}</span><i>${esc(h.where)}</i>${h.text ? `<small>${marked(h.text, q)}</small>` : ""}</a>`).join("") || `<p>${looking ? "Searching…" : "Nothing found."}</p>`;
  hits.forEach((h, n) => { const s = h.id && meta(h.id); if (s) $("hits").children[n].firstChild.replaceWith(tagOf(s)); });
  $("hits").children[hitAt]?.scrollIntoView?.({ block: "nearest" });
}
const lookUp = guard(async () => {
  const q = $("query").value.trim();
  const mine = ++asked;
  const low = q.toLowerCase();
  const place = (s) => folderName(s.cwd);
  const named = sessions.filter((s) => !q || `${titleOf(s)} ${folderName(s.cwd)}`.toLowerCase().includes(low)).slice(0, q ? 12 : 8).map((s) => ({ id: s.id, href: `#/s/${s.id}`, title: titleOf(s), where: place(s) }));
  const places = [{ href: "#/", title: "New session", where: "" }, ...(canDecide() ? [{ href: "#/github", title: "Issues & PRs", where: "" }] : []), ...apps.map((a) => ({ href: `#/app/${encodeURIComponent(a.id)}`, title: a.title, where: "Plugin" }))].filter((p) => q && p.title.toLowerCase().includes(low));
  hits = [...named, ...places];
  hitAt = 0;
  drawHits(q, q.length > 1);
  if (q.length < 2) return;
  const said = await api(`/api/search?q=${encodeURIComponent(q)}`);
  if (mine !== asked) return; // typed on meanwhile
  for (const h of said) {
    const s = meta(h.session_id);
    const already = hits.find((x) => x.id === h.session_id);
    if (already) already.text = h.text; else if (s) hits.push({ id: s.id, href: `#/s/${s.id}`, title: titleOf(s), where: place(s), text: h.text });
  }
  drawHits(q);
});
let typing = 0;
$("query").oninput = () => { clearTimeout(typing); typing = setTimeout(lookUp, 90); };
$("query").onkeydown = (e) => {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (step && hits.length) { e.preventDefault(); hitAt = (hitAt + step + hits.length) % hits.length; drawHits($("query").value.trim()); }
  if (e.key === "Enter" && hits[hitAt]) { e.preventDefault(); $("palette").close(); location.hash = hits[hitAt].href.slice(0); }
};
$("hits").onclick = () => $("palette").close();
$("palette").onclick = (e) => { if (e.target === $("palette")) $("palette").close(); };
function openSearch() { if ($("palette").open || $("dialog").open) return; $("query").value = ""; $("palette").showModal(); lookUp(); }
const REPO_ISSUES_URL = "https://github.com/Dyrean/ichor/issues/new";
let lastClientError = "";
addEventListener("error", (e) => { if (e.message) lastClientError = e.message.slice(0, 220); });
addEventListener("unhandledrejection", (e) => { const msg = e.reason?.message ?? String(e.reason ?? ""); if (msg) lastClientError = msg.slice(0, 220); });

function collectDiagnostics() {
  const s = view.kind === "chat" ? session(view.id) : null;
  const activeHarness = s ? (meta(view.id)?.harness || "pi") : newHarness;
  const model = s ? s.pi?.model?.id : homeSelection?.id;
  const lines = [
    `- **Ichor version:** ${pageVersion || "dev"}`,
    `- **Screen:** ${view.kind}${panel ? ` (panel: ${panel})` : ""}`,
    `- **Agent / Model:** ${activeHarness || "none"}${model ? ` / \`${model}\`` : ""}`,
    `- **Viewport:** ${innerWidth}×${innerHeight}`,
    `- **Client:** ${navigator.platform || "unknown"} · ${(navigator.userAgent.match(/(Chrome|Firefox|Safari|Electron|WebKit)\/[\d.]+/g) ?? []).slice(0, 2).join(" ") || "browser"}`,
  ];
  if (lastClientError) lines.push(`- **Last client error:** \`${lastClientError.replace(/`/g, "'")}\``);
  return lines.join("\n");
}

async function captureWindowPng() {
  if (!navigator.mediaDevices?.getDisplayMedia) throw new Error("Window capture isn't available here — paste a screenshot with Ctrl+V instead.");
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { preferCurrentTab: true }, audio: false });
  } catch (err) {
    if (err?.name === "NotAllowedError" || err?.name === "SecurityError" || err?.name === "NotSupportedError") {
      throw new Error("Screen capture isn't allowed in this window — take a screenshot and paste it with Ctrl+V.");
    }
    throw err;
  }
  try {
    const video = el("video", { srcObject: stream, muted: true });
    await video.play();
    await new Promise((r) => requestAnimationFrame(r));
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d").drawImage(video, 0, 0);
    return await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't capture screenshot."))), "image/png"));
  } finally {
    for (const track of stream.getTracks()) track.stop();
  }
}

const openFeedbackModal = guard(async () => {
  let kind = "bug";
  let shotBlob = null;
  let shotUrl = "";
  const title = el("input", { required: true, placeholder: "Short summary of the bug or idea", ariaLabel: "Title", maxLength: 140 });
  const details = el("textarea", { rows: 5, required: true, placeholder: "What happened, what you expected, or what would make this better…", ariaLabel: "Details" });
  const includeDiag = el("input", { type: "checkbox", checked: true });
  const diagText = collectDiagnostics();
  const pills = el("div", { className: "a-pills" });
  const drawKinds = () => {
    pills.replaceChildren(...[["bug", "Bug report"], ["enhancement", "Feedback / Feature"]].map(([id, label]) => el("button", {
      type: "button", className: `a-pill${kind === id ? " on" : ""}`, textContent: label,
      onclick: () => { kind = id; title.placeholder = id === "bug" ? "Short summary of the bug" : "Short summary of your idea or feedback"; drawKinds(); },
    })));
  };
  drawKinds();

  const shotBox = el("div", { className: "fb-shot" });
  const setShot = (blob) => {
    if (shotUrl) URL.revokeObjectURL(shotUrl);
    shotBlob = blob;
    shotUrl = blob ? URL.createObjectURL(blob) : "";
    drawShot();
  };
  const copyShot = guard(async () => {
    if (!shotBlob) return;
    if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") throw new Error("Clipboard image copy isn't supported in this browser.");
    await navigator.clipboard.write([new ClipboardItem({ [shotBlob.type || "image/png"]: shotBlob })]);
    toast("Screenshot copied — paste it into the GitHub issue with Ctrl+V.");
  });
  const drawShot = () => {
    if (!shotBlob) {
      shotBox.replaceChildren(
        el("button", { type: "button", className: "quiet", textContent: "Capture current window", onclick: guard(async () => { setShot(await captureWindowPng()); toast("Captured screenshot."); }) }),
        el("small", { textContent: "Or paste any screenshot here with Ctrl+V." }),
      );
      return;
    }
    shotBox.replaceChildren(
      el("img", { src: shotUrl, alt: "Captured screenshot" }),
      el("div", { className: "fb-shot-acts" },
        el("button", { type: "button", className: "quiet", textContent: "Copy screenshot", onclick: copyShot }),
        el("button", { type: "button", className: "quiet", textContent: "Remove", onclick: () => setShot(null) }),
        el("small", { textContent: "GitHub URLs can't attach images directly — copy it and paste into the issue." })));
  };
  drawShot();

  const buildMarkdown = () => {
    const sections = [details.value.trim()];
    if (shotBlob) sections.push("<!-- Paste your copied screenshot here (Ctrl+V) -->");
    if (includeDiag.checked) sections.push(`### Diagnostics\n${diagText}`);
    return sections.filter(Boolean).join("\n\n");
  };

  const onPaste = (e) => {
    const file = imagesIn(e.clipboardData).find((f) => f.type?.startsWith("image/"));
    if (file) { e.preventDefault(); setShot(file); toast("Screenshot attached."); }
  };

  try {
    const answer = await dialog((form) => {
      form.className = "captain a-dlg";
      form.addEventListener("paste", onPaste);
      form.append(
        el("h3", { textContent: "Report issue or feedback" }),
        pills,
        field("Title", title),
        field("Details", details),
        field("Screenshot (optional)", shotBox),
        el("label", { className: "tick" }, includeDiag, "Include safe diagnostics (version, screen, agent/model — no prompts or tokens)"),
        el("details", { className: "fb-diag" }, el("summary", { textContent: "Preview diagnostics" }), el("pre", { textContent: diagText })),
        row(
          el("button", { type: "button", className: "left quiet", textContent: "Copy report", onclick: () => copyText(`# ${title.value.trim() || "Ichor issue"}\n\n${buildMarkdown()}`, "Copied report Markdown.") }),
          cancel(),
          el("button", { value: "open", className: "primary", textContent: "Open on GitHub" }),
        ),
      );
    });
    if (answer?.value === "open") {
      if (shotBlob) await copyShot().catch(() => {});
      const params = new URLSearchParams({
        title: title.value.trim(),
        labels: kind,
        body: buildMarkdown().slice(0, 6000),
      });
      window.open(`${REPO_ISSUES_URL}?${params}`, "_blank", "noopener");
    }
  } finally {
    if (shotUrl) URL.revokeObjectURL(shotUrl);
  }
});
$("report-issue").onclick = openFeedbackModal;

$("find").onclick = openSearch;
$("new-thread").prepend(html(picker.SIGNS.plus));
$("new-thread").onclick = startThread;
// The same bindings drive the settings page, tooltips and keyboard dispatch.
const bindings = [
  { id: "new", label: "New thread", keys: ["Mod+N", "Alt+N"], run: startThread, allowed: canWrite },
  { id: "scratch", label: "New thread without a project", keys: ["Mod+Shift+N", "Mod+Alt+N"], run: startScratch, allowed: canDecide },
  { id: "search", label: "Search", keys: ["Mod+K"], run: openSearch },
  { id: "sidebar", label: "Toggle sidebar", keys: ["Mod+B"], run: () => narrow.matches ? document.body.classList.toggle("nav") : hideSide(!document.body.classList.contains("side-off")) },
  { id: "settings", label: "Open settings", keys: ["Mod+,"], run: () => { location.hash = "#/settings"; } },
  { id: "captain", label: "New Captain", keys: [], run: () => newCaptain(), allowed: canWrite },
  { id: "panel", label: "Toggle side panel", keys: ["Mod+\\"], run: togglePanel, chat: true },
  { id: "files", label: "Files", keys: ["Mod+Shift+E"], run: () => $("files-toggle").click(), chat: true, button: "files-toggle" },
  { id: "changes", label: "Changes", keys: ["Mod+Shift+G"], run: () => $("changes-toggle").click(), chat: true, button: "changes-toggle" },
  { id: "artifacts", label: "Artifacts", keys: ["Mod+Shift+A"], run: () => showPanel(panel === "artifacts" ? null : "artifacts"), chat: true },
  { id: "focus", label: "Focus message box", keys: [], run: () => input.focus(), chat: true, allowed: canWrite },
];
const keyStore = "ichor_keybindings";
let overrides = {};
try { overrides = JSON.parse(localStorage.getItem(keyStore)) || {}; } catch {}
// A new default must never take over a shortcut already assigned on this device.
const keysFor = (b) => Array.isArray(overrides[b.id]) ? overrides[b.id]
  : b.keys.filter((key) => !bindings.some(({ id }) => overrides[id]?.includes?.(key)));
const keyLabel = (key) => key.replace("Mod+", /Mac|iPhone|iPad/.test(navigator.platform) ? "Cmd+" : "Ctrl+");
function keyHint(id, label) {
  const keys = keysFor(bindings.find((b) => b.id === id));
  return keys.length ? label + " (" + keyLabel(keys[0]) + ")" : label;
}
function updateHints() {
  $("new-thread").title = keyHint("new", "New thread");
  $("find").title = keyHint("search", "Search");
  $("settings").title = keyHint("settings", "Settings");
  $("side-hide").title = keyHint("sidebar", "Hide sidebar");
  for (const b of bindings) if (b.button) $(b.button).title = keyHint(b.id, b.label);
}
updateHints();
function chord(e) {
  if (e.isComposing || e.getModifierState("AltGraph") || !(e.ctrlKey || e.metaKey || e.altKey)) return "";
  const key = /^Key[A-Z]$/.test(e.code) && e.altKey ? e.code.slice(3) : e.key.toUpperCase();
  if (key.length !== 1 || key === " " || key === "+") return "";
  return (e.ctrlKey || e.metaKey ? "Mod+" : "") + (e.altKey ? "Alt+" : "") + (e.shiftKey ? "Shift+" : "") + key;
}
addEventListener("keydown", (e) => {
  if (e.defaultPrevented || !me || document.querySelector("dialog[open]")) return;
  const key = chord(e);
  if (!key) return;
  const action = bindings.find((b) => keysFor(b).includes(key));
  if (!action || (action.allowed && !action.allowed()) || (action.chat && view.kind !== "chat") || (action.button && $(action.button).hidden)) return;
  e.preventDefault();
  if (!e.repeat) { picker.close(); action.run(); }
});

function drawShortcuts(box) {
  const save = (id, keys) => {
    if (keys == null) delete overrides[id];
    else overrides[id] = keys;
    localStorage.setItem(keyStore, JSON.stringify(overrides));
    updateHints();
    drawSide();
    drawShortcuts(box);
    box.querySelector('[data-binding="' + id + '"]')?.focus();
  };
  const item = (b) => {
    const keys = keysFor(b);
    const status = el("p", { className: "key-status", role: "status" });
    const record = el("button", { type: "button", className: "key-record", ariaLabel: "Change shortcut for " + b.label });
    record.dataset.binding = b.id;
    const restore = () => {
      record.classList.remove("listening");
      record.replaceChildren(...(keys.length ? keys.map((key) => el("kbd", { textContent: keyLabel(key) })) : ["Assign"]));
      status.textContent = "";
    };
    restore();
    record.onblur = restore;
    record.onclick = () => {
      record.focus();
      record.classList.add("listening");
      record.textContent = "Press keys…";
      status.textContent = "Use Ctrl, Cmd or Alt with a letter, number or punctuation. Backspace clears the shortcut. Esc cancels.";
    };
    record.onkeydown = (e) => {
      if (!record.classList.contains("listening") || e.key === "Tab") return;
      e.stopPropagation();
      e.preventDefault();
      if (e.repeat || e.isComposing) return;
      if (e.key === "Escape") return restore();
      if (e.key === "Backspace" || e.key === "Delete") return save(b.id, []);
      const key = chord(e);
      if (!key) return;
      const conflict = bindings.find((other) => other !== b && keysFor(other).includes(key));
      if (conflict) { status.textContent = keyLabel(key) + " already runs " + conflict.label + ". Try another shortcut."; return; }
      save(b.id, [key]);
    };
    const reset = el("button", { className: "quiet", textContent: "Reset", ariaLabel: "Reset " + b.label, disabled: !overrides[b.id] && keys.length === b.keys.length, onclick: () => {
      const conflict = bindings.find((other) => other !== b && keysFor(other).some((k) => b.keys.includes(k)));
      if (conflict) { status.textContent = "Change the shortcut for " + conflict.label + " first."; return; }
      save(b.id);
    } });
    reset.onblur = restore;
    return el("div", {}, el("div", { className: "key-row" }, el("span", { textContent: b.label }), record, reset), status);
  };
  const group = (label, chat) => el("section", { className: "key-group" }, el("h3", { textContent: label }),
    ...bindings.filter((b) => Boolean(b.chat) === chat && (!b.allowed || b.allowed())).map(item));
  box.replaceChildren(el("div", { className: "settings-title" }, el("h2", { textContent: "Keyboard shortcuts" }),
    el("button", { textContent: "Reset all", disabled: !Object.keys(overrides).length, onclick: () => { overrides = {}; save("new"); } })),
    el("p", { className: "dlg-hint", textContent: "Select a shortcut to change it on this device. Your browser or operating system may reserve some combinations." }),
    group("Navigation", false), group("In a thread", true));
}

/** The parts of the Settings page: `[address, name, for whom, draw]`, where `draw(box)` fills it. */
const SETTINGS = [
  ["general", "General", () => true, drawGeneral],
  ["look", "Appearance", () => true, drawLook],
  ["shortcuts", "Shortcuts", () => true, drawShortcuts],
  ["agents", "Agents", canWrite, drawAgents],
  ["instructions", "Instructions", () => me.role === "owner", drawInstructions],
  ["import", "Import", () => me.role === "owner", drawImports],
  ["devices", "Devices", () => me.role === "owner", drawAccess],
];
const setting = (name, text, control) => el("label", { className: "set-row" }, el("span", {}, el("b", { textContent: name }), el("small", { textContent: text })), control);
const pickOne = (label, list, now, pick) => { const n = el("select", { ariaLabel: label }, ...list.map(([value, textContent]) => el("option", { value, textContent }))); n.value = now; n.onchange = guard(() => pick(n.value)); return n; };
function onOff(label, on, change, disabled = false) {
  const box = el("input", { type: "checkbox", checked: on, disabled, ariaLabel: label });
  box.onchange = guard(async () => { try { await change(box.checked); } catch (err) { box.checked = !box.checked; throw err; } });
  return el("span", { className: "a-switch" }, box, el("i"));
}
const SETTINGS_ICONS = {
  general: '<svg class="sign" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.8M8 12.4v1.8M1.8 8h1.8M12.4 8h1.8M3.6 3.6l1.3 1.3M11.1 11.1l1.3 1.3M12.4 3.6l-1.3 1.3M4.9 11.1l-1.3 1.3"/></svg>',
  look: '<svg class="sign" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2a6 6 0 100 12 1.8 1.8 0 001.8-1.8c0-.5-.2-.9-.5-1.2-.3-.3-.1-.8.3-.8H11a3 3 0 003-3c0-2.9-2.7-5.2-6-5.2z"/><circle cx="5.2" cy="6.5" r=".7"/><circle cx="8" cy="5" r=".7"/><circle cx="10.8" cy="6.5" r=".7"/></svg>',
  shortcuts: '<svg class="sign" viewBox="0 0 16 16" aria-hidden="true"><rect x="1.8" y="3.5" width="12.4" height="9" rx="1.8"/><path d="M4.5 6.5h1M7.5 6.5h1M10.5 6.5h1M5 9.5h6"/></svg>',
  agents: '<svg class="sign" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="4" width="10" height="8" rx="2"/><path d="M8 2v2M6 8h.01M10 8h.01M6 10.5h4"/></svg>',
  instructions: '<svg class="sign" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 2.5h9a1 1 0 011 1v9a1 1 0 01-1 1h-9a1 1 0 01-1-1v-9a1 1 0 011-1zM5.5 6h5M5.5 8.5h5M5.5 11h3"/></svg>',
  import: '<svg class="sign" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5v7M5.5 7L8 9.5 10.5 7M3 11.5v1.5a1 1 0 001 1h8a1 1 0 001-1v-1.5"/></svg>',
  devices: '<svg class="sign" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="8" rx="1.3"/><path d="M5.5 13.5h5M8 11v2.5"/></svg>',
};
function drawSettings() {
  $("settings-page").scrollTop = 0;
  const parts = SETTINGS.filter(([, , allowed]) => allowed());
  const part = parts.find(([id]) => id === view.id) ?? parts[0];
  const box = el("div", { className: "set-box" });
  $("settings-page").firstElementChild.replaceChildren(el("div", { className: "set-in" },
    el("nav", { ariaLabel: "Settings" }, ...parts.map(([id, name]) => {
      const a = el("a", { href: `#/settings/${id}`, innerHTML: `${SETTINGS_ICONS[id] ?? ""}<span>${esc(name)}</span>` });
      if (id === part[0]) a.setAttribute("aria-current", "page");
      return a;
    })), box));
  guard(() => part[3](box))();
}
const agentPreference = () => pickOne("Agent for new threads", harnesses.filter((h) => h.available).map((h) => [h.id, h.name]), localStorage.getItem("ichor_harness") ?? newHarness, (id) => { draftModel = null; localStorage.setItem("ichor_harness", id); keepHarness(); });

async function drawInstructions(box) {
  box.classList.add("instructions");
  const drafts = new Map();
  const choices = sessions.filter((s) => !s.folder_gone && !s.source);
  const thread = el("select", { ariaLabel: "Preview thread", hidden: !choices.length });
  for (const [folder, list] of Map.groupBy(choices, projectOf)) {
    thread.append(el("optgroup", { label: folder || "Ichor folder" }, ...list.map((s) =>
      el("option", { value: s.id, textContent: `${titleOf(s)} · ${harnessInfo(s.harness).name}` }))));
  }
  const selected = choices.find((s) => projectOf(s) === newFolder && !s.archived) ?? choices[0];
  if (selected) thread.value = selected.id;
  const form = el("div");
  const preview = el("pre"), effective = el("pre");
  const status = el("span", { role: "status" });
  const refresh = el("button", { type: "button", textContent: "Refresh", onclick: () => load() });
  const details = el("details", {}, el("summary", { textContent: "All active instructions" }), effective);
  box.replaceChildren(
    el("h2", { className: "settings-title", textContent: "Instructions" }),
    el("p", { className: "dlg-hint", textContent: "Optional rules for all agents. Changes apply on the next new turn. Leave both fields empty to use the agent’s defaults." }),
    ...(choices.length ? [el("label", {}, "Thread to preview", thread)] : []), form,
    el("div", { className: "settings-title" }, el("h3", { textContent: "Next turn preview" }), refresh),
    status, preview, details,
    el("p", { className: "dlg-hint", textContent: "Shows saved instructions Ichor will add to your next regular message, including project memory, thread roles and plan mode when applicable. Previously sent rules stay in the conversation. Provider prompts, message history, undo notices and attachments are separate." }));
  function render(data) {
    const editor = (scope, title, help, saved) => {
      const key = scope === "global" ? "" : data.folder;
      const input = el("textarea", { rows: 4, ariaLabel: title, value: drafts.get(key) ?? saved, placeholder: "No custom instructions" });
      const save = el("button", { type: "button", className: "primary", textContent: "Save" });
      const revert = el("button", { type: "button", className: "quiet", textContent: "Discard edits", onclick: () => { input.value = saved; input.oninput(); } });
      input.oninput = () => {
        const dirty = input.value.trim() !== saved;
        if (dirty) drafts.set(key, input.value); else drafts.delete(key);
        revert.hidden = save.disabled = !dirty;
      };
      input.oninput();
      save.onclick = guard(async () => {
        await load({ session: thread.value, scope, text: input.value }, key);
      });
      return el("section", {}, el("div", { className: "settings-title" }, el("h3", { textContent: title }), revert, save),
        el("p", { className: "dlg-hint", textContent: help }), input);
    };
    form.replaceChildren(editor("global", "Global instructions", "Shared by all projects and writers in this workspace.", data.workspace));
    if (data.folder) form.append(editor("project", "Project instructions", data.folder, data.project));
    preview.textContent = data.pending || "No additional instructions to send.";
    effective.textContent = data.effective;
    details.hidden = !data.effective || data.effective === data.pending;
  }
  async function load(edit, key) {
    if (thread.disabled) return;
    thread.disabled = refresh.disabled = form.inert = true;
    status.textContent = edit ? "Saving…" : "Loading…";
    try {
      const data = edit ? await api("/api/instructions", { method: "POST", body: edit })
        : await api("/api/instructions?session=" + encodeURIComponent(thread.value));
      if (edit) drafts.delete(key);
      render(data);
      status.textContent = edit ? "Saved" : "";
    } catch (error) {
      if (!edit) { form.replaceChildren(); preview.textContent = ""; details.hidden = true; }
      status.textContent = error.message;
    } finally {
      thread.disabled = refresh.disabled = form.inert = false;
    }
  }
  thread.onchange = () => load();
  await load();
}

async function drawImports(box, welcome = false) {
  const ready = harnesses.filter((h) => h.available);
  const finish = () => { history.replaceState(null, "", "#/"); return route(); };
  const leave = el("button", { textContent: "Skip for now", onclick: guard(finish) });
  const submit = el("button", { className: "primary", disabled: true, textContent: "Import selected" });
  const status = el("p", { role: "status", textContent: "Looking for conversations on this computer…" });
  const list = el("div");
  const filter = el("input", { type: "search", placeholder: "Find a project, thread or agent", ariaLabel: "Filter threads", hidden: true });
  box.classList.add("imports");
  box.replaceChildren(
    el("h2", { textContent: welcome ? "Welcome to Ichor" : "Import threads" }),
    ...(welcome ? [ready.length ? el("div", { className: "welcome-agents" }, ...ready.map((h) =>
      el("span", {}, el("i", { className: "set-mark", innerHTML: harnessIcon(h.id) }), h.name))) :
      el("a", { href: "#/settings/agents", textContent: "Set up your first agent" }),
      ...(ready.length ? [setting("Start new threads with", "You can switch agents at any time.", agentPreference())] : []),
      el("h3", { textContent: "Bring in earlier work?" })] : []),
    el("p", { textContent: "Select whole projects or individual threads. Everyone in this workspace can read imported copies. Your original conversations stay untouched." }),
    el("div", { className: "import-actions" }, submit, ...(welcome ? [leave] : [])),
    status, filter, list);
  let items;
  try { items = await api("/api/imports"); }
  catch (err) {
    status.textContent = err.message;
    submit.disabled = false;
    submit.textContent = "Try again";
    submit.onclick = guard(() => drawImports(box, welcome));
    return;
  }
  const selected = new Set();
  const update = () => {
    submit.disabled = !selected.size;
    submit.textContent = selected.size ? `Import ${selected.size} thread${selected.size === 1 ? "" : "s"}` : "Import selected";
  };
  function draw() {
    const query = filter.value.toLowerCase().trim();
    const groups = new Map();
    for (const t of items) {
      if (!`${t.cwd} ${t.title} ${harnessInfo(t.harness).name}`.toLowerCase().includes(query)) continue;
      if (!groups.has(t.cwd)) groups.set(t.cwd, []);
      groups.get(t.cwd).push(t);
    }
    filter.hidden = !items.length;
    status.textContent = !items.length ? "No new threads found. Check agent access in Settings → Agents." :
      !groups.size ? "No matches." : `${groups.size} project${groups.size === 1 ? "" : "s"} · Expand a project to choose threads.`;
    list.replaceChildren();
    for (const [cwd, rows] of groups) {
      const all = el("input", { type: "checkbox", ariaLabel: `Select ${cwd}` });
      const checks = [];
      const sync = () => {
        const n = rows.filter((t) => selected.has(t.id)).length;
        all.checked = n === rows.length;
        all.indeterminate = n > 0 && n < rows.length;
        update();
      };
      const names = [...new Set(rows.map((t) => harnessInfo(t.harness).name))].join(", ");
      const details = el("details", { open: Boolean(query) },
        el("summary", {}, el("b", { textContent: folderName(cwd) || cwd }), el("small", { textContent: `${rows.length} thread${rows.length === 1 ? "" : "s"} · ${names} · ${shortAgo(rows[0].active_at)}` })),
        el("small", { textContent: cwd }));
      for (const t of rows) {
        const check = el("input", { type: "checkbox", checked: selected.has(t.id) });
        check.onchange = () => { if (check.checked) selected.add(t.id); else selected.delete(t.id); sync(); };
        checks.push(check);
        details.append(el("label", {}, check, el("span", { textContent: t.title }),
          el("small", { textContent: `${harnessInfo(t.harness).name} · ${shortAgo(t.active_at)}` })));
      }
      all.onchange = () => {
        rows.forEach((t, i) => {
          checks[i].checked = all.checked;
          if (all.checked) selected.add(t.id); else selected.delete(t.id);
        });
        sync();
      };
      sync();
      list.append(el("div", { className: "import-project" }, all, details));
    }
  }
  items.sort((a, b) => Date.parse(b.active_at) - Date.parse(a.active_at));
  filter.oninput = draw;
  draw();
  submit.onclick = guard(async () => {
    const ids = [...selected];
    submit.disabled = leave.disabled = filter.disabled = list.inert = true;
    let done = 0;
    const failed = [];
    try {
      for (const id of ids) {
        status.textContent = `Importing ${++done} of ${ids.length}…`;
        try {
          await api("/api/imports", { method: "POST", body: { id } });
          selected.delete(id);
        } catch (err) { failed.push(err.message); }
      }
      await loadSessions();
      if (!box.isConnected) return;
      if (failed.length) {
        for (let i = items.length - 1; i >= 0; i--) if (ids.includes(items[i].id) && !selected.has(items[i].id)) items.splice(i, 1);
        draw();
        status.textContent = `${failed.length} failed. ${failed[0]}`;
      } else {
        toast(`Imported ${done} thread${done === 1 ? "" : "s"}.`);
        if (welcome) await finish(); else await drawImports(box);
      }
    } finally {
      leave.disabled = filter.disabled = list.inert = false;
      update();
    }
  });
}

async function drawGeneral(box) {
  const { version, latest, on } = await api("/api/update");
  box.replaceChildren(
    el("h2", { className: "settings-title", textContent: "General" }),
    ...(canWrite() ? [
      setting("Agent for new threads", "You can still pick another one for each thread.", agentPreference()),
    ] : []),
    setting("Order of threads", "How the sidebar lists them.", pickOne("Order of threads", [["recent", "Newest first"], ["project", "By project"]], sideBy, (by) => { sideBy = by; localStorage.setItem("ichor_side_by", by); drawSide(); })),
    setting("Default snooze", "Hide a thread on this device. A known quota reset takes priority.", pickOne("Default snooze", durations, snoozeDefault(), (v) => localStorage.setItem("ichor_duration", v))),
    setting("Notify when snooze ends", "Requires notifications and an open Ichor window.", onOff("Notify when snooze ends", localStorage.getItem("ichor_wake_notify") === "on", (on) => localStorage.setItem("ichor_wake_notify", on ? "on" : "off"))),
    setting("Notifications", canNotify() ? "When an agent is done or needs you." : "Your browser only allows these on localhost or over HTTPS.", onOff("Notifications", wantsNotes(), async (on) => {
      if (on && (await Notification.requestPermission()) !== "granted") throw new Error("Your browser blocks notifications from Ichor. Allow them in its settings for this site.");
      localStorage.setItem("ichor_notify", on ? "on" : "off");
    }, !canNotify())),
    ...(native ? [setting("Server", "Open the Ichor of another computer.", el("button", { type: "button", textContent: "Switch server", onclick: guard(() => native.home()) }))] : []),
    ...(me.role === "owner" ? [setting("Look for new versions", "Asks GitHub once a day which release is the newest. Nothing about you is sent.", onOff("Look for new versions", on, async (want) => { await api("/api/update", { method: "POST", body: { on: want } }); }))] : []),
    el("p", { className: "dlg-hint" }, `Ichor ${version}. ${latest ? `Version ${latest} is available: update in the sidebar` : "To get the newest one"}, ${latest ? "or " : ""}run `, el("code", { textContent: "ichor update" }), " on the computer it runs on. Your other choices here are kept on this device."),
  );
}
async function drawLook(box) {
  const themes = [null, ...(await api("/api/themes"))];
  const grid = el("div", { className: "swatches" });
  const draw = () => grid.replaceChildren(...themes.map((t) => {
    const b = swatch(t, () => { useTheme(t); draw(); });
    if (!t?.id.startsWith("vscode-") || !canWrite()) return b;
    return el("div", {}, b, el("button", { type: "button", className: "gone", textContent: "×", title: `Remove ${t.theme.name}`, ariaLabel: `Remove ${t.theme.name}`, onclick: guard(async () => {
      await api(`/api/themes/${t.id}`, { method: "DELETE" });
      themes.splice(themes.indexOf(t), 1);
      if (themeNow()?.id === t.id) useTheme(null);
      draw();
    }) }));
  }));
  draw();
  box.replaceChildren(
    el("h2", { className: "settings-title", textContent: "Appearance" }),
    el("div", { className: "home-preview", ariaHidden: "true" }, picker.pool(() => bloodFlows() ? busy.size : -1), el("span", { textContent: "Home preview" })),
    setting("Animated home background", matchMedia("(prefers-reduced-motion: reduce)").matches ? "Reduced motion is on, so the background stays still." : "The waves move faster while agents work.", onOff("Animated home background", bloodFlows(), (on) => localStorage.setItem("ichor_blood", on ? "" : "off"))),
    el("div", { className: "dlg-sec-head" }, el("span", { textContent: "Theme" }), ...(canWrite() ? [el("button", { type: "button", className: "quiet", textContent: "Import from VS Code", onclick: () => importTheme().then(() => view.kind === "settings" && drawSettings()) })] : [])),
    grid);
}
// The Agents page: every agent in a list, and what can be changed of the one that is open beside it.
let agentOpen = "";
function modelOptions(label, agents, selected, empty, change) {
  const options = [["", empty]];
  for (const h of agents.filter((h) => h.available)) {
    for (const m of modelsFor(h)) {
      const prefix = agents.length > 1 ? h.name + " · " : "";
      const vendor = h.id === "pi" ? m.provider + " · " : "";
      options.push([catalogKey(m), prefix + vendor + displayModel(m) + (m.custom ? " · Custom" : "")]);
    }
  }
  if (selected && !options.some(([key]) => key === selected)) options.push([selected, "Unavailable · " + selected]);
  return pickOne(label, options, selected || "", change);
}

function setModelPreference(group, key, value) {
  const prefs = modelPrefs[group] ??= {};
  if (group === "defaults" && key === newHarness || group === "projects" && key === newFolder) draftModel = null;
  if (value) prefs[key] = value;
  else delete prefs[key];
  saveModels();
}

async function editModel(h, model) {
  const id = el("input", { required: true, value: model?.id ?? "", readOnly: Boolean(model), maxLength: 200, spellcheck: false, placeholder: "Exact model ID" });
  const alias = el("input", { value: model?.alias ?? "", maxLength: 80, placeholder: model?.name || "Use model ID" });
  const result = await dialog((form) => {
    form.append(el("h3", { textContent: h.name + (model ? " · Display name" : " · Add custom model") }),
      field("Model ID", id, model ? "The ID sent to the agent stays the same." : "Access to unlisted models is unverified. The agent can reject the ID when you send a message."),
      field("Display name", alias, "Optional. Only visible on this device."),
      row(cancel(), el("button", { value: "save", className: "primary", textContent: "Save" })));
    form.onsubmit = (event) => {
      const key = id.value.trim();
      if (model) return;
      if (!validModelId(key) || modelsFor(harnessInfo(h.id)).some((m) => m.id === key)) {
        event.preventDefault();
        id.setCustomValidity(validModelId(key) ? "That ID already exists. Edit its display name instead." : "Enter a valid model ID without spaces.");
        id.reportValidity();
      }
    };
    id.oninput = () => id.setCustomValidity("");
  });
  if (result?.value !== "save") return;
  const edit = { harness: h.id, provider: model?.provider || h.id, id: id.value.trim(), alias: alias.value.trim(), manual: !model || Boolean(model.custom) };
  const edits = (modelPrefs.edits ?? []).filter((m) => catalogKey(m) !== catalogKey(edit));
  if (edit.alias || edit.manual) edits.push(edit);
  modelPrefs.edits = edits;
  saveModels();
}

function modelSettings(h) {
  const models = modelsFor(h);
  const selected = modelPrefs.defaults?.[h.id];
  const original = models.find((m) => m.agentDefault);
  const choice = modelOptions("Default model", [h], selected, "Last choice or agent default", (key) => setModelPreference("defaults", h.id, key));
  const list = el("details", {}, el("summary", { textContent: "Manage models (" + models.length + ")" }));
  const remove = (m) => {
    const key = catalogKey(m);
    modelPrefs.edits = modelPrefs.edits.filter((edit) => catalogKey(edit) !== key);
    if (m.custom || m.manual) {
      if (selected === key) delete modelPrefs.defaults[h.id];
      for (const [folder, value] of Object.entries(modelPrefs.projects ?? {})) if (value === key) delete modelPrefs.projects[folder];
      if (modelPrefs.last?.[h.id] && catalogKey(modelPrefs.last[h.id]) === key) delete modelPrefs.last[h.id];
      if (newModel && catalogKey(newModel) === key) {
        draftModel = newModel = null;
        localStorage.removeItem("ichor_acp_model");
      }
    }
    saveModels();
  };
  const missing = (modelPrefs.edits ?? []).filter((m) => m.harness === h.id && !models.some((item) => catalogKey(item) === catalogKey(m)));
  for (const m of [...models, ...missing]) {
    const unavailable = !h.available || missing.includes(m);
    const status = unavailable ? "Unavailable" : m.custom ? "Custom · Unverified" : m.agentDefault ? "Agent default" : "";
    const rate = modelRate(modelRates, m);
    list.append(el("div", { className: "ag-model" },
      el("div", {}, el("b", { textContent: displayModel(m) }),
        el("small", { textContent: [h.id === "pi" && m.provider, m.id, status].filter(Boolean).join(" · ") }),
        ...(rate ? [el("small", { textContent: priceLabel(rate) })] : [])),
      ...(!unavailable ? [el("button", { className: "quiet", type: "button", textContent: "Rename", onclick: guard(() => editModel(h, m)) })] : []),
      ...(m.custom || missing.includes(m) ? [el("button", { className: "quiet", type: "button", textContent: "Remove", onclick: () => remove(m) })] : [])));
  }
  return el("section", { className: "ag-models" },
    el("div", { className: "settings-title" }, el("h3", { textContent: "Models" }),
      ...(acceptsModelId(h.id) && h.available ? [el("button", { type: "button", className: "quiet", textContent: "+ Add model", onclick: guard(() => editModel(h)) })] : [])),
    field("Default model", choice, (original ? "Agent default · " + displayModel(original) + ". " : "") + "New threads on this device. Project defaults take priority."),
    list);
}

let redrawAgents = () => {};
async function drawAgents(box) {
  const owner = me.role === "owner";
  const list = el("div", { className: "ag-list" }), side = el("div", { className: "ag-side" });
  const controls = [];
  if (canDecide()) {
    const preference = await api("/api/default-mode");
    const label = "Permissions for new threads";
    const select = pickOne(label, Object.entries(MODE).map(([id, [name]]) => [id, name]), preference.mode, async (mode) => {
      select.disabled = true;
      try {
        await api("/api/default-mode", { method: "POST", body: { mode } });
        preference.mode = mode;
        row.querySelector("small").textContent = MODE[mode][1];
      } catch (err) { select.value = preference.mode; throw err; }
      finally { select.disabled = false; }
    });
    const row = setting(label, MODE[preference.mode][1], select);
    controls.push(row);
  }
  box.replaceChildren(...controls, el("div", { className: "ag-panes" }, list, side), el("p", { className: "dlg-hint", textContent: "Each agent uses its own sign-in. When one says it isn't signed in, start it once in a terminal." }));
  let configs = owner ? await api("/api/providers") : [];
  const save = async (body) => { const id = await api("/api/providers", { method: "POST", body }); configs = await api("/api/providers"); await loadCatalog(); draw(); return id; };
  const says = (h) => (!h.installed ? "Not installed" : !h.enabled ? "Switched off" : h.scanning ? "Asking for its models…" : h.error ? "Needs a look" : h.models.length ? `Ready · ${h.models.length} ${h.models.length === 1 ? "model" : "models"}` : "Ready");
  const test = guard(async (h) => {
    await scanModels(h.id);
    draw();
    const now = harnessInfo(h.id);
    if (!now.error) toast(now.installed ? `${now.name} works.` : `${now.name} is not installed.`);
  });
  const text = (h, label, hint, value, placeholder, key) => {
    const input = el("input", { value, placeholder, spellcheck: false, disabled: !owner, ariaLabel: label });
    input.onchange = guard(async () => { try { await save({ id: h.id, [key]: input.value }); if (key === "bin") test(h); } catch (err) { input.value = value; throw err; } });
    return setting(label, hint, input);
  };
  const lines = (h, label, hint, value, key) => {
    const area = el("textarea", { rows: Math.max(2, value.length), value: value.join("\n"), spellcheck: false, ariaLabel: label });
    area.onchange = guard(async () => { try { await save({ id: h.id, [key]: area.value.split("\n").filter((l) => l.trim()) }); test(h); } catch (err) { area.value = value.join("\n"); throw err; } });
    return field(label, area, hint);
  };
  function draw() {
    if (!box.isConnected) return;
    // Someone is typing here: what changed elsewhere can wait.
    const typing = side.contains(document.activeElement) && document.activeElement.matches("input:not([type=checkbox]),textarea");
    const shown = harnesses.filter((h) => h.added);
    if (!shown.some((h) => h.id === agentOpen)) agentOpen = shown.find((h) => h.id === newHarness)?.id ?? shown[0]?.id ?? "codex";
    list.replaceChildren(...shown.map((h) => {
      const open = el("button", { type: "button", className: "ag-open", onclick: () => { agentOpen = h.id; draw(); }, innerHTML: `<span class="set-mark">${harnessIcon(h.id)}</span>` });
      open.append(el("span", {}, el("b", { textContent: h.name }), el("code", { textContent: h.version ? `v${h.version}` : "" }), el("small", { className: h.error && h.enabled ? "bad" : "", textContent: says(h) })));
      open.setAttribute("aria-current", h.id === agentOpen);
      return el("div", { className: `ag-row${h.enabled ? "" : " off"}` }, open, onOff(`Use ${h.name}`, h.enabled, (on) => save({ id: h.id, enabled: on }), !owner));
    }), ...(owner ? [el("button", { type: "button", className: "ag-add", innerHTML: `${picker.SIGNS.plus}<span>Add agent</span>`, onclick: () => add() })] : []));
    if (!typing) drawDetails(harnessInfo(agentOpen), configs.find((c) => c.id === agentOpen) ?? { bin: "", args: [], env: [], notes: "", command: [], name: "" });
  }
  function drawDetails(h, c) {
    const rest = least(plans.find((p) => p.id === h.id)?.limits ?? []);
    const again = el("button", { type: "button", className: "u-again", title: "Test it, and look for new models", disabled: !h.available || h.scanning || !canWrite(), innerHTML: picker.SIGNS.refresh, onclick: () => test(h) });
    again.setAttribute("aria-label", again.title);
    again.classList.toggle("turning", Boolean(h.scanning));
    const head = el("div", { className: "ag-head", innerHTML: `<span class="set-mark">${harnessIcon(h.id)}</span>` }, el("h3", { textContent: h.name }), el("code", { textContent: h.version ? `v${h.version}` : "" }), again);
    const about = !h.installed ? h.install_hint : h.error && h.enabled ? h.error : `${says(h)}${rest === null ? "" : ` · ${rest}% of its plan left`}`;
    const caps = [...store.values()].map((s) => s.capabilities).filter((cap) => cap?.harness === h.id);
    const mcpState = ["claude", "codex", "pi"].includes(h.id) ? "builtin"
      : caps.some((cap) => cap.mcp === true) ? "connected"
      : caps.some((cap) => cap.mcp === false) ? "unsupported" : "auto";
    const mcpText = mcpState === "builtin" ? "Auto-registered per thread (artifacts, widgets, plans, threads)"
      : mcpState === "connected" ? "Connected · auto-registered per thread (artifacts, widgets, plans, threads)"
      : mcpState === "unsupported" ? "Not advertised in the last handshake — artifacts & workspace tools may be unavailable"
      : "Auto-registered per thread when the agent supports HTTP MCP";
    side.replaceChildren(head,
      el("div", { className: "ag-status" }, el("b", { textContent: "Status" }), el("small", { className: h.installed && h.error && h.enabled ? "bad" : "", textContent: about })),
      el("div", { className: "ag-status" }, el("b", { textContent: "Ichor MCP" }), el("small", { className: mcpState === "unsupported" ? "bad" : mcpState === "connected" ? "good" : "", textContent: mcpText })),
      modelSettings(h),
      ...(owner ? [text(h, "Name", "What Ichor calls it.", c.name || (h.custom ? h.name : ""), h.name, "name")] : []),
      h.has_logs
        ? setting("Usage access", "Ichor counts tokens from its logs for the Usage page. What was counted before stays.", onOff("Usage access", h.usage_access, (on) => save({ id: h.id, usage_access: on }), !owner))
        : setting("Usage access", "Ichor can't read this agent's logs. It still counts what the agent reports in your threads.", el("span", {})),
      ...(!owner ? [] : [
        text(h, "Program", h.custom ? "Its whole path, or a name in your PATH." : "Leave it empty for the one in your PATH.", c.bin, h.binary || "Not found", "bin"),
        ...(h.custom ? [lines(h, "Arguments", "One on each line, exactly as the program gets them.", c.args, "args"), lines(h, "Environment", "NAME=value, one on each line. Values are never shown again.", c.env, "env"), lines(h, "Notes", "", c.notes ? c.notes.split("\n") : [], "notes")] : []),
        ...(c.command.length ? [el("div", { className: "ag-status" }, el("b", { textContent: "Starts with" }), el("code", { textContent: c.command.join(" ") }))] : []),
        ...(h.custom || (!h.installed && h.added) ? [el("p", {}, el("button", { type: "button", className: "quiet ag-gone", textContent: "Remove", onclick: guard(() => remove(h)) }))] : []),
      ]));
  }
  async function remove(h) {
    const yes = await dialog((form) => form.append(el("h3", { textContent: `Remove ${h.name}?` }), el("p", { textContent: "Its threads stay, and can go on with another agent." }), row(cancel(), el("button", { value: "ok", className: "primary", textContent: "Remove" }))));
    if (!yes) return;
    await api(`/api/providers/${encodeURIComponent(h.id)}`, { method: "DELETE" });
    configs = await api("/api/providers");
    await loadCatalog();
    draw();
  }
  const add = guard(async () => {
    const known = harnesses.filter((h) => !h.added);
    const pick = await dialog((form) => form.append(el("h3", { textContent: "Add an agent" }),
      el("div", { className: "ag-known" }, ...known.map((h) => { const b = el("button", { value: h.id, innerHTML: `<span class="set-mark">${harnessIcon(h.id)}</span>` }); b.append(el("span", {}, el("b", { textContent: h.name }), el("small", { textContent: h.install_hint }))); return b; }),
        (() => { const b = el("button", { value: "custom", innerHTML: `<span class="set-mark">${picker.BRANDS.custom}</span>` }); b.append(el("span", {}, el("b", { textContent: "Another agent" }), el("small", { textContent: "Any program that speaks the Agent Client Protocol" }))); return b; })()),
      row(cancel())));
    if (!pick) return;
    if (pick.value !== "custom") { agentOpen = pick.value; await save({ id: pick.value, enabled: true }); return harnessInfo(pick.value).installed ? test(harnessInfo(pick.value)) : undefined; }
    const name = el("input", { placeholder: "My agent", ariaLabel: "Name", required: true, maxLength: 60 });
    const bin = el("input", { placeholder: "/usr/local/bin/my-agent", ariaLabel: "Program", required: true, spellcheck: false });
    const args = el("textarea", { rows: 2, placeholder: "acp", ariaLabel: "Arguments", spellcheck: false });
    const env = el("textarea", { rows: 2, placeholder: "NAME=value", ariaLabel: "Environment", spellcheck: false });
    const notes = el("textarea", { rows: 2, ariaLabel: "Notes" });
    const split = (area) => area.value.split("\n").filter((l) => l.trim());
    const yes = await dialog((form) => form.append(el("h3", { textContent: "Add an agent" }), el("p", { textContent: "Ichor starts this program with all of your rights on this computer. Add only what you trust." }),
      field("Name", name), field("Program", bin, "Its whole path, or a name in your PATH."), field("Arguments", args, "One on each line. Most agents want acp or --acp."), field("Environment", env, "NAME=value, one on each line. Optional."), field("Notes", notes, "Optional."),
      row(cancel(), el("button", { value: "ok", className: "primary", textContent: "Add" }))));
    if (!yes) return;
    agentOpen = await save({ name: name.value, bin: bin.value, args: split(args), env: split(env), notes: notes.value });
    draw();
    await test(harnessInfo(agentOpen));
  });
  redrawAgents = draw;
  draw();
}

/** A theme's button: its main colours above its name. */
function swatch(t, onclick) {
  const c = t?.theme.colors ?? { bg: "light-dark(#fdfdfd,#121212)", accent: "light-dark(#a81c26,#e4505a)", text: "light-dark(#171717,#eaeaea)", panel: "light-dark(#f4f4f4,#171717)" };
  const b = el("button", { type: "button", onclick });
  const strip = el("span");
  if (!t || isColor(c.bg)) strip.style.background = c.bg;
  for (const k of ["accent", "text", "panel"]) { const dot = el("i"); if (!t || isColor(c[k])) dot.style.background = c[k]; strip.append(dot); }
  b.append(strip, el("b", { textContent: t ? String(t.theme.name ?? t.id) : "System" }));
  b.setAttribute("aria-pressed", (t?.id ?? null) === (themeNow()?.id ?? null));
  return b;
}

const OPEN_VSX = "https://open-vsx.org/api";
const MAX_VSIX = 40_000_000;
/** Finds VS Code themes by name or in a file, and adds the ones you pick. */
function importTheme() {
  return dialog((form) => {
    const query = el("input", { type: "search", placeholder: "Dracula, Catppuccin, One Dark…", ariaLabel: "Theme name" });
    const out = el("div", { className: "found-themes" });
    const say = (text) => out.replaceChildren(el("p", { textContent: text }));
    /** Shows the themes of one extension or file; pressing one adds and uses it. */
    const offer = (themes) => {
      const grid = el("div", { className: "swatches" });
      const draw = () => grid.replaceChildren(...themes.map((theme) => {
        const one = { id: themeId(theme.name), theme };
        return swatch(one, guard(async () => { await api(`/api/themes/${one.id}`, { method: "POST", body: theme }); useTheme(one); draw(); }));
      }));
      draw();
      out.replaceChildren(el("p", { textContent: "Press one to add and use it." }), grid);
    };
    const attempt = (fn) => async (...args) => { try { await fn(...args); } catch (err) { say(err.message); } };
    let asked = 0;
    const search = attempt(async () => {
      const words = query.value.trim();
      const mine = ++asked;
      if (words.length < 2) return out.replaceChildren();
      const res = await fetch(`${OPEN_VSX}/-/search?category=Themes&size=12&query=${encodeURIComponent(words)}`).catch(() => null);
      if (mine !== asked) return;
      if (!res?.ok) throw new Error("Can't reach open-vsx.org right now. You can still choose a file.");
      const { extensions } = await res.json();
      if (mine !== asked) return;
      if (!extensions.length) return say("No theme by that name.");
      out.replaceChildren(...extensions.map((x) => {
        const b = el("button", { type: "button", className: "choice" }, el("b", { textContent: x.displayName ?? x.name }), el("small", { textContent: `${x.namespace} · ${x.downloadCount.toLocaleString()} downloads` }));
        b.onclick = attempt(async () => {
          asked++;
          say(`Getting ${x.displayName ?? x.name}…`);
          const file = await fetch(x.files.download).catch(() => null);
          if (!file?.ok) throw new Error("That theme can't be downloaded right now.");
          if (Number(file.headers.get("content-length")) > MAX_VSIX) throw new Error("That extension is too large.");
          offer(await themesInVsix(await file.arrayBuffer()));
        });
        return b;
      }));
    });
    let typing = 0;
    query.oninput = () => { clearTimeout(typing); typing = setTimeout(search, 350); };
    query.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); clearTimeout(typing); search(); } };
    const pick = el("input", { type: "file", accept: ".json,.jsonc,.vsix", hidden: true });
    pick.onchange = attempt(async () => {
      const [file] = pick.files;
      if (!file) return;
      asked++;
      if (file.size > MAX_VSIX) throw new Error("That file is too large.");
      offer(/\.vsix$/i.test(file.name) ? await themesInVsix(await file.arrayBuffer()) : [themeInFile(await file.text(), file.name)]);
    });
    form.append(el("h3", { textContent: "Import from VS Code" }), el("p", { textContent: "Search open-vsx.org, or choose a theme file (.json or .vsix)." }), query, pick, out,
      row(el("button", { type: "button", textContent: "Choose a file", onclick: () => pick.click() }), el("button", { value: "ok", className: "primary", textContent: "Done" })));
  });
}

/** Which of your own devices can sign in, with Tailscale instructions. */
async function drawAccess(box) {
  const { devices } = await api("/api/access");
  const remove = (path, sure) => {
    const b = el("button", { type: "button", className: "quiet", textContent: "Remove" });
    b.onclick = guard(async () => {
      if (b.textContent === "Remove") { b.textContent = sure; return; }
      await api(path, { method: "DELETE" });
      await drawAccess(box);
    });
    return b;
  };
  box.replaceChildren(
    el("div", { className: "dlg-sec-head" },
      el("span", { textContent: "Signed-in devices" }),
      el("button", { type: "button", className: "quiet", textContent: "+ Add device", onclick: () => { $("dialog").close(""); addDevice(); } }),
    ),
    el("ul", { className: "access" }, ...devices.map((d) => el("li", {}, el("span", { textContent: d.name, title: d.name }), el("small", { textContent: d.here ? "this device" : d.online ? "online" : `used ${shortAgo(d.seen_at)}` }), remove(`/api/devices/${d.id}`, d.here ? "Sign out?" : "Sure?")))),
    el("p", { className: "dlg-hint", textContent: "To reach Ichor from your phone or another computer over Tailscale, run:" }),
    el("pre", { className: "copy", textContent: "tailscale serve 7777" }),
  );
}
const addDevice = guard(async () => {
  const answer = await dialog((form) => form.append(el("h3", { textContent: "Add a device" }),
    el("p", { textContent: "Open Ichor on the new device and enter the code it shows." }),
    el("input", { id: "code", name: "code", autocomplete: "off", spellcheck: false, maxLength: 9, placeholder: "ABCD-2345", ariaLabel: "Code" }),
    row(cancel(), el("button", { value: "link", textContent: "Make a link instead" }), el("button", { value: "ok", className: "primary", textContent: "Approve" }))));
  if (!answer) return;
  if (answer.value === "ok") {
    const name = await api("/api/devices/approve", { method: "POST", body: { code: answer.form.elements.code.value } });
    return toast(`${name} can sign in now.`);
  }
  const href = `${location.origin}/#join=${await api("/api/devices/link", { method: "POST" })}`;
  await dialog((form) => {
    const copy = el("button", { type: "button", className: "primary", textContent: "Copy link", onclick: guard(async () => { await navigator.clipboard.writeText(href); copy.textContent = "Copied"; }) });
    form.append(el("h3", { textContent: "Link for your device" }), el("p", { textContent: "It signs in one device with full access, once, in the next 10 minutes. Send it only to yourself." }), el("input", { readOnly: true, value: href, onfocus: (e) => e.target.select() }), row(el("button", { textContent: "Done", value: "ok" }), copy));
  });
});

// ---- Dialogs --------------------------------------------------------------------------------

// Resolves with the submitted button's value and the form, or null when dismissed.
let dialogs = Promise.resolve();
function dialog(build) {
  const run = () => new Promise((resolve) => {
    const d = $("dialog");
    const form = el("form", { method: "dialog" });
    build(form);
    d.replaceChildren(form);
    d.returnValue = "";
    d.onclick = (e) => { if (e.target === d) d.close(""); };
    d.onclose = () => resolve(d.returnValue ? { value: d.returnValue, form } : null);
    d.showModal();
  });
  return (dialogs = dialogs.then(run));
}
const row = (...buttons) => el("div", { className: "row" }, ...buttons);
const cancel = () => el("button", { type: "button", textContent: "Cancel", onclick: () => $("dialog").close("") });

// Pi extensions can ask the person something; Pi waits until it gets an answer.
async function askUser(id, req) {
  // Extensions announce themselves while Pi starts; only problems are worth interrupting for then.
  if (req.method === "notify") return (session(id).pi || ["warning", "error"].includes(req.notifyType)) && view.id === id ? toast(req.message) : undefined;
  if (!["select", "confirm", "input", "editor"].includes(req.method) || !canWrite()) return;
  const s = session(id);
  if (view.kind !== "chat" || view.id !== id) { s.question = req; if (meta(id)) tell(id, `${titleOf(meta(id))} needs you`, needs(id)); drawSide(); return; }
  if (s.asked.has(req.id)) return;
  s.asked.add(req.id);
  s.question = null;
  drawSide();
  const answer = await dialog((form) => {
    form.append(el("h3", { textContent: req.title ?? "The agent has a question" }));
    if (req.message) form.append(el("p", { textContent: req.message }));
    if (req.method === "select") form.append(...req.options.map((o, n) => el("button", { className: "choice", value: `o${n}`, textContent: o })), row(cancel()));
    else if (req.method === "confirm") form.append(row(el("button", { value: "no", textContent: "No" }), el("button", { value: "yes", className: "primary", textContent: "Yes" })));
    else form.append(el(req.method === "editor" ? "textarea" : "input", { name: "text", rows: 8, value: req.prefill ?? "", placeholder: req.placeholder ?? "" }), row(cancel(), el("button", { value: "ok", className: "primary", textContent: "Submit" })));
  });
  const body = { type: "extension_ui_response", id: req.id };
  if (!answer) body.cancelled = true;
  else if (req.method === "confirm") body.confirmed = answer.value === "yes";
  else body.value = req.method === "select" ? req.options[+answer.value.slice(1)] : answer.form.elements.text.value;
  await api(`/api/sessions/${id}/command`, { method: "POST", body });
}

const deleteThread = guard(async (id) => {
  const captain = meta(id).parent_id;
  const yes = await dialog((form) => form.append(el("h3", { textContent: `Delete “${titleOf(meta(id))}”?` }), el("p", { textContent: meta(id).scratch ? `Its conversation will be removed. Files stay in ${meta(id).cwd}.` : meta(id).is_lead ? "Its rules and notes go with it. Its crew stays, as threads of their own." : ownCopy(id) ? "Its copy of the project is deleted too, including work that was not brought in. Files in your project stay as they are." : "Its messages and boards are removed for everyone. Files the agent changed stay as they are." }), row(cancel(), el("button", { value: "ok", className: "primary", textContent: "Delete" }))));
  if (!yes) return;
  await api(`/api/sessions/${id}`, { method: "DELETE" });
  store.delete(id);
  if (view.id === id) location.hash = meta(captain) ? `#/s/${captain}` : "#/";
  else await loadSessions();
});

// ---- Apps -----------------------------------------------------------------------------------

// Apps and panels are written by agents and strangers, so they run in frames of no origin with no network. The only
// way out is this bridge, which is why they never see this device's key.
const BRIDGE = `(()=>{let n=0;const wait=new Map(),subs=[],docs=[],agents=[],themes=[];
const call=(op,...args)=>new Promise((ok,no)=>{wait.set(++n,{ok,no});parent.postMessage({ichor:"call",n,op,args},"*")});
addEventListener("message",(e)=>{if(e.source!==parent)return;const m=e.data||{};
if(m.ichor==="change")subs.forEach((f)=>f());
else if(m.ichor==="agent"){ichor.agent=m.name;agents.forEach((f)=>f(m.name))}
else if(m.ichor==="theme"){const r=document.documentElement.style;r.colorScheme=m.scheme||"light dark";for(const[k,v]of Object.entries(m.vars||{}))r.setProperty(k,v);ichor.theme=m.theme;themes.forEach((f)=>f(m.theme))}
else if(m.ichor==="document")docs.forEach((f)=>f({name:m.name,version:m.version}));
else if(m.ichor==="reply"){const w=wait.get(m.n);wait.delete(m.n);if(w)m.error?w.no(new Error(m.error)):w.ok(m.value)}});
const off=(l,f)=>(l.push(f),()=>{const at=l.indexOf(f);if(at>=0)l.splice(at,1)});
window.ichor={...FACTS,list:(kind)=>call("list",kind),save:(o)=>call("save",o),remove:(id)=>call("remove",id),onChange:(f)=>off(subs,f),onAgent:(f)=>off(agents,f),onTheme:(f)=>off(themes,f),settings:()=>call("settings"),toast:(msg)=>call("toast",msg),openThread:(id)=>call("openThread",id),
docs:{list:()=>call("docs.list"),read:(name)=>call("docs.read",name),write:(name,text,more)=>call("docs.write",name,text,more),remove:(name)=>call("docs.remove",name),onChange:(f)=>off(docs,f)},
files:{list:()=>call("files.list"),read:(path)=>call("files.read",path)},
attach:(image,text)=>call("attach",image,text),draft:(text)=>call("draft",text),saveToProject:(name,text)=>call("saveToProject",name,text)};})()`;
const THEME_VARS = ["bg", "fg", "muted", "line", "panel", "accent", "on-accent"];
function currentThemeState() {
  const css = getComputedStyle(document.documentElement);
  const vars = Object.fromEntries(THEME_VARS.map((v) => [`--${v}`, css.getPropertyValue(`--${v}`)]));
  const scheme = document.documentElement.style.colorScheme;
  const theme = scheme || (matchMedia("(prefers-color-scheme:dark)").matches ? "dark" : "light");
  return { theme, scheme, vars };
}
function syncFrameThemes() {
  const msg = { ichor: "theme", ...currentThemeState() };
  for (const [frame] of frames) if (frame.isConnected) frame.contentWindow?.postMessage(msg, "*");
}
/** A whole page around a plugin's HTML: sealed, in this theme's colours, with the bridge. */
function sealed(html, agent = "your agent") {
  const { theme, scheme, vars } = currentThemeState();
  const cssVars = Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(";");
  const facts = JSON.stringify({ theme, canWrite: canWrite(), agent });
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';script-src 'unsafe-inline';img-src data: blob:;font-src data:;media-src data: blob:;form-action 'none'"><style>:root{color-scheme:${scheme || "light dark"};${cssVars}}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif}</style><script>${BRIDGE.replace("FACTS", () => facts)}<\/script>${html}`;
}
const frames = new Map(); // frame -> { plugin, session }: what it is, and so what it may ask for
let appShown = "";
function openApp() {
  const p = apps.find((a) => a.id === view.id);
  const html = p ? sealed(p.html_view) : "<p style='font:15px system-ui;padding:20px'>This app is no longer installed.</p>";
  if (html === appShown) return;
  frames.set($("frame"), { plugin: plugins.find((x) => x.id === view.id) ?? { id: view.id, needs: [] } });
  $("frame").srcdoc = appShown = html;
}
async function openPanel(p) {
  const id = view.id;
  showPanel(`plugin:${p.id}`);
  session(id).news.delete(p.id);
  $("plugin-title").textContent = p.title;
  drawHeader();
  $("plugin-frame").replaceChildren(el("p", { className: "empty", textContent: "Opening…" }));
  const html = await api(`/api/plugins/${encodeURIComponent(p.id)}/panel`, { text: true });
  if (view.id !== id || panelPlugin() !== p.id) return;
  // A new frame each time, so a late message can never count for another session.
  const frame = el("iframe", { title: p.title });
  frame.setAttribute("sandbox", "allow-scripts allow-forms");
  frames.set(frame, { plugin: p, session: id });
  frame.srcdoc = sealed(html, agentName(id));
  $("plugin-frame").replaceChildren(frame);
}
$("plugin-close").onclick = () => { showPanel(null); drawHeader(); };

const readObject = (o) => { let data = {}; try { data = JSON.parse(o.data_json); } catch {} return { id: o.id, kind: o.kind, title: o.title, data }; };
/** What apps can ask for. */
const CALLS = {
  list: async (_, kind) => (await api(`/api/objects${kind ? `?kind=${encodeURIComponent(kind)}` : ""}`)).map(readObject),
  save: async (_, o) => readObject(await api("/api/objects", { method: "POST", body: { id: String(o.id ?? ""), kind: String(o.kind), title: String(o.title ?? ""), data_json: JSON.stringify(o.data ?? {}) } })),
  remove: async (_, id) => { await api(`/api/objects/${encodeURIComponent(id)}`, { method: "DELETE" }); return true; },
  settings: async (of) => (of.plugin.settings?.length ? (await api(`/api/plugins/${encodeURIComponent(of.plugin.id)}/settings`)).values : {}),
  openThread: (_, id) => { if (!meta(String(id))) throw new Error("That thread is gone."); location.hash = `#/s/${id}`; return true; },
  draft: (of, text) => {
    // From an app it starts a new thread, which the person still has to send. An app that isn't in view may not.
    if (of.session ? view.id !== of.session : view.kind !== "app" || view.id !== of.plugin.id) throw new Error("That is not open.");
    if (!of.session) { draftHome(String(text ?? "").slice(0, 4000)); return true; }
    input.value = String(text ?? "").slice(0, 4000);
    fit();
    input.focus();
    return true;
  },
  toast: (_, msg) => { const text = String(msg ?? "").trim().slice(0, 200); if (text) toast(text); return true; },
};
const docPath = (of, name) => `/api/sessions/${of.session}/document?${new URLSearchParams({ plugin: of.plugin.id, name: String(name) })}`;
const mayRead = (of) => { if (!of.plugin.needs.includes("read-files")) throw new Error("This plugin may not read files."); };
/** What panels can ask for too. Each only reaches its own documents, in the session it was opened in. */
const PANEL_CALLS = {
  "docs.list": async (of) => (await api(`/api/sessions/${of.session}/documents`)).filter((d) => d.plugin === of.plugin.id).map((d) => ({ name: d.name, version: d.version, by: d.updated_by })),
  "docs.read": async (of, name) => { const d = await api(docPath(of, name)); return { name: d.name, text: d.text, version: d.version }; },
  "docs.write": (of, name, text, { version = 0, picture = "" } = {}) => api(`/api/sessions/${of.session}/document`, { method: "POST", body: { plugin: of.plugin.id, name: String(name), text: String(text), version: Number(version), picture: String(picture) } }),
  "docs.remove": async (of, name) => { await api(docPath(of, name), { method: "DELETE" }); return true; },
  "files.list": (of) => { mayRead(of); return api(`/api/sessions/${of.session}/files`); },
  "files.read": (of, path) => { mayRead(of); return api(`/api/sessions/${of.session}/file?path=${encodeURIComponent(path)}`, { text: true }); },
  // These two act for the person, so the person sees what happens: a picture in the message box, a question with the path.
  attach: async (of, image, text) => {
    const [, type, data] = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(image) ?? [];
    if (!data || view.id !== of.session) throw new Error("That isn't a picture.");
    await addPictures([new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], "picture", { type })]);
    if (!input.value.trim()) { input.value = String(text ?? "").slice(0, 300); fit(); }
    drawBar();
    input.focus();
    return true;
  },
  saveToProject: async (of, name, text) => {
    if (!canWrite()) throw new Error("You can only watch.");
    const where = folderName(meta(of.session).cwd);
    const answer = await dialog((form) => form.append(el("h3", { textContent: `Save to ${where}` }), el("p", { textContent: `${of.plugin.title} wants to save a file in this project.` }), el("input", { name: "path", value: String(name).slice(0, 120), ariaLabel: "Path in the project", required: true }), row(cancel(), el("button", { value: "ok", className: "primary", textContent: "Save" }))));
    if (!answer) return false;
    const path = answer.form.elements.path.value.trim();
    const put = (replace) => api(`/api/sessions/${of.session}/file`, { method: "POST", body: { path, text: String(text), replace } });
    try { await put(false); } catch (err) {
      if (err.status !== 409) throw err;
      if (!(await dialog((form) => form.append(el("h3", { textContent: `Replace ${path}?` }), el("p", { textContent: "There is a file with that name." }), row(cancel(), el("button", { value: "ok", className: "primary", textContent: "Replace" })))))) return false;
      await put(true);
    }
    toast(`Saved ${path}.`);
    if (session(of.session).pi) loadChanges(of.session).catch(() => {});
    return true;
  },
};
addEventListener("message", async (e) => {
  const m = e.data ?? {};
  if (m.ichor !== "call") return;
  const [frame, of] = [...frames].find(([f]) => f.isConnected && f.contentWindow === e.source) ?? [];
  if (!frame) return;
  const reply = (r) => e.source?.postMessage({ ichor: "reply", n: m.n, ...r }, "*");
  const own = (calls) => (Object.hasOwn(calls, m.op) ? calls[m.op] : undefined);
  const fn = own(CALLS) ?? (of.session ? own(PANEL_CALLS) : undefined);
  try { reply(fn ? { value: await fn(of, ...(Array.isArray(m.args) ? m.args : [])) } : { error: "Unknown call" }); } catch (err) { reply({ error: err.message }); }
});
matchMedia("(prefers-color-scheme:dark)").addEventListener("change", syncFrameThemes);

// ---- Plugins: finding out what there is, and trying it ----

let homeDraft = "", panelWanted = "";
/** Opens a new thread with this written down, for the person to choose an agent and send it. */
function draftHome(text) {
  homeDraft = text;
  if (view.kind === "home") route(); else location.hash = "#/";
}
function pluginIcon(p) {
  const box = el("span", { className: "x-icon", ariaHidden: "true" });
  // As a mask it takes the theme's colour, and nothing in it can run.
  if (p.icon) box.append(Object.assign(el("i"), { style: `mask-image:url("data:image/svg+xml,${encodeURIComponent(p.icon).replace(/'/g, "%27")}")` }));
  else box.textContent = p.title.slice(0, 1).toUpperCase();
  return box;
}
/** Opens a plugin's panel in the thread used last. */
function openInThread(p) {
  const last = sessions.find((s) => !s.archived && !readOnly(s.id));
  if (!last) { toast(`Start a thread first. Then select Tools → ${p.title}.`); location.hash = "#/"; return; }
  panelWanted = p.id;
  location.hash = `#/s/${last.id}`;
}
function drawExplore() {
  const owner = me.role === "owner";
  const card = (p) => {
    const has = [p.app && "App", p.panel && "Thread panel", p.mcp.length ? "Agent tools" : p.guide && "Agent access"].filter(Boolean);
    const open = !p.enabled ? (owner ? el("button", { type: "button", textContent: "Turn on", onclick: guard(() => setPluginEnabled(p, true)) }) : null)
      : p.app ? el("a", { className: "btn", href: `#/app/${encodeURIComponent(p.id)}`, textContent: "Open" }) : p.panel ? el("button", { type: "button", textContent: "Open in a thread", onclick: () => openInThread(p) }) : null;
    return el("article", { className: `x-card${p.enabled ? "" : " off"}` },
      el("div", { className: "x-head" }, pluginIcon(p), el("div", {}, el("b", { textContent: p.title + (appNews.has(p.id) ? " · New" : "") }), el("small", { textContent: has.join(" · ") })), ...(open ? [open] : []),
        ...(owner && (p.enabled || p.settings.length || p.source || p.removable) ? [pluginMenu(p)] : [])),
      ...(owner && (p.source || p.code) ? [el("small", { className: "x-source", textContent: [p.code && "Contains code", p.source].filter(Boolean).join(" · ") })] : []),
      ...(p.description ? [el("p", { textContent: p.description })] : []),
      ...(p.enabled && canWrite() && p.examples.length ? [el("div", { className: "x-try" }, ...p.examples.map((text) => el("button", { type: "button", className: "quiet", title: "Write this in a new thread", textContent: `“${text}”`, onclick: () => draftHome(text) })))] : []));
  };
  const idea = el("input", { placeholder: "A habit tracker, a map of our servers, a timer…", ariaLabel: "What the plugin should do", required: true });
  const make = el("form", { className: "x-make" }, idea, el("button", { className: "primary", textContent: "Make it" }));
  make.onsubmit = (e) => { e.preventDefault(); draftHome(`Make me a plugin for Ichor: ${idea.value.trim()}\n\nRead Ichor's plugin docs first. Give it a guide.md, so that you and other agents can use it with me, and tell me how to try it.`); };
  const on = plugins.filter((p) => p.enabled), off = plugins.filter((p) => !p.enabled);
  $("plugins-page").firstElementChild.replaceChildren(
    el("div", { className: "x-top" }, el("h2", { textContent: "Plugins" }), ...(owner ? [el("button", { type: "button", textContent: "Add from Git", onclick: () => addPlugin() })] : [])),
    el("p", { className: "x-about", textContent: "Open a plugin or choose an example to start a thread." }),
    el("div", { className: "x-grid" }, ...on.map(card)),
    ...(off.length ? [el("h3", { textContent: "Turned off" }), el("div", { className: "x-grid" }, ...off.map(card))] : []),
    ...(canWrite() ? [el("h3", { textContent: "Make your own" }), el("p", { className: "x-about", textContent: "Describe a plugin for your agent to build, or save an existing page from Tools → Artifacts → Keep as app." }), make] : []));
}

// ---- Plugins: turning them on, adding and removing them ----

const CAN = { "read-files": "Reads files in the session's folder" };
/** What a plugin has and may do, in plain words. */
function contents(p) {
  const some = (l, one, many) => (l?.length ? [`${l.length} ${l.length === 1 ? one : many}: ${l.join(", ")}`] : []);
  return [
    ...(p.app ? ["An app on the Plugins page"] : []), ...(p.panel ? ["A panel beside each session"] : []), ...(p.guide ? ["Instructions for agents"] : []),
    ...some(p.roles, "role for threads", "roles for threads"), ...some(p.themes, "theme", "themes"),
    ...some(p.commands?.map((c) => `/${c}`), "command", "commands"), ...some(p.captains?.map((k) => k.title), "Captain", "Captains"), ...some(p.settings, "setting", "settings"), ...p.needs.map((n) => CAN[n] ?? n),
  ];
}
async function refreshPlugins() {
  await loadApps();
  if (view.kind === "plugins") drawExplore();
}
async function setPluginEnabled(p, on) {
  await api(`/api/plugins/${encodeURIComponent(p.id)}/enabled`, { method: "POST", body: { on } });
  await refreshPlugins();
}
async function removePlugin(p) {
  const yes = await dialog((form) => form.append(el("h3", { textContent: `Remove ${p.title}?` }),
    el("p", { textContent: "This removes the plugin for everyone in this workspace." }),
    row(cancel(), el("button", { value: "ok", className: "primary", textContent: "Remove" }))));
  if (!yes) return;
  await api(`/api/plugins/${encodeURIComponent(p.id)}`, { method: "DELETE" });
  await refreshPlugins();
}
function pluginMenu(p) {
  const button = el("button", { type: "button", className: "dock-btn", ariaLabel: `Manage ${p.title}`, title: `Manage ${p.title}`, innerHTML: picker.SIGNS.dots });
  button.setAttribute("aria-haspopup", "menu");
  button.onclick = () => picker.open(button, () => [
    p.enabled && menuAction(picker.SIGNS.power, "Turn off", () => setPluginEnabled(p, false)),
    p.settings.length && menuAction(picker.SIGNS.edit, "Configure…", () => configurePlugin(p)),
    p.source && menuAction(picker.SIGNS.refresh, "Update…", () => addPlugin(p.source)),
    (p.removable || p.source) && menuAction(picker.SIGNS.trash, "Remove…", () => removePlugin(p), { danger: true }),
  ], { kind: "actions" });
  return button;
}
/** A form for what a plugin lets its owner set. Secrets never come back from the server, only whether there is one. */
const configurePlugin = guard(async (p) => {
  const now = await api(`/api/plugins/${encodeURIComponent(p.id)}/settings`);
  const answer = await dialog((form) => form.append(el("h3", { textContent: `Configure ${p.title}` }),
    ...p.settings.flatMap((s) => {
      const value = now.values[s.key] ?? "";
      const saved = now.secret_set.includes(s.key);
      const about = s.description ? [el("p", { textContent: s.description })] : [];
      if (s.kind === "toggle") return [el("label", { className: "tick" }, el("input", { type: "checkbox", name: s.key, checked: value === "true" }), s.label), ...about];
      const input = s.kind === "select"
        ? el("select", { name: s.key }, ...[...new Set([value, ...s.options])].map((o) => el("option", { value: o, textContent: o || "Choose…", selected: o === value })))
        : el("input", { name: s.key, type: s.kind === "secret" ? "password" : "text", autocomplete: "off", value, placeholder: saved ? "Saved. Type to replace it." : s.placeholder });
      return [el("label", {}, s.label, input), ...(saved ? [el("label", { className: "tick" }, el("input", { type: "checkbox", name: `${s.key} clear` }), `Forget the saved ${s.label}`)] : []), ...about];
    }),
    row(cancel(), el("button", { value: "ok", className: "primary", textContent: "Save" }))));
  if (!answer) return;
  const field = (name) => answer.form.elements.namedItem(name);
  const values = Object.fromEntries(p.settings.map((s) => [s.key, s.kind === "toggle" ? String(field(s.key).checked) : field(s.key).value]));
  await api(`/api/plugins/${encodeURIComponent(p.id)}/settings`, { method: "POST", body: { values, clear: p.settings.map((s) => s.key).filter((k) => field(`${k} clear`)?.checked) } });
  toast(`${p.title} is set up.`);
});
const addPlugin = guard(async (source) => {
  if (!source) {
    const answer = await dialog((form) => form.append(el("h3", { textContent: "Add a plugin" }), el("p", { textContent: "A git address, or a folder on the server's computer. You see what is in it before anything is installed." }),
      el("input", { name: "source", placeholder: "https://github.com/someone/plugin", ariaLabel: "Where the plugin is", required: true }), row(cancel(), el("button", { value: "ok", className: "primary", textContent: "Look" }))));
    if (!answer) return;
    source = answer.form.elements.source.value.trim();
  }
  const token = await api("/api/plugin-downloads", { method: "POST", body: { source } });
  let found = { status: "working" };
  for (let n = 0; found.status === "working"; n++) {
    if (n > 160) throw new Error("The download takes too long. Try again later.");
    await new Promise((r) => setTimeout(r, n < 10 ? 150 : 500));
    found = await api(`/api/plugin-downloads/${token}`);
  }
  if (found.status === "failed") throw new Error(found.error);
  const old = plugins.find((p) => p.id === found.id);
  if (old && !old.source) throw new Error(`A plugin called ${found.id} already comes with Ichor.`);
  if (old?.hash === found.hash) return toast(`${found.title} is up to date.`);
  const answer = await dialog((form) => {
    const agree = el("input", { type: "checkbox", name: "code" });
    const go = el("button", { value: "ok", className: "primary", textContent: old ? "Update" : "Install", disabled: found.code });
    agree.onchange = () => { go.disabled = !agree.checked; };
    const files = Array.isArray(found.files) ? found.files : [];
    const isCode = (f) => /^harness\/pi\/extension\.(ts|mjs|js)$/.test(f) || found.mcp.some((word) => word.replace(/^\.\//, "") === f);
    const preview = el("pre", { className: "plugin-preview", hidden: true });
    let shownFile = "";
    const inspect = async (path) => {
      if (shownFile === path && !preview.hidden) { preview.hidden = true; return; }
      shownFile = path;
      preview.hidden = false;
      preview.textContent = "Loading…";
      try {
        preview.textContent = await api(`/api/plugin-downloads/${token}/file?${new URLSearchParams({ path })}`, { text: true });
      } catch (err) {
        preview.textContent = err.message;
      }
    };
    const fileList = files.length ? el("details", { className: "plugin-files", open: found.code },
      el("summary", { textContent: `Inspect files (${files.length})` }),
      el("div", { className: "plugin-file-list" }, ...files.map((f) => el("button", {
        type: "button",
        className: isCode(f) ? "quiet loud" : "quiet",
        textContent: f,
        onclick: () => inspect(f),
      }))),
      preview,
    ) : null;
    form.append(el("h3", { textContent: `${old ? "Update" : "Install"} ${found.title}?` }), el("p", { textContent: [found.description, found.version && `Version ${found.version}.`, found.commit && `Commit ${found.commit.slice(0, 10)}.`].filter(Boolean).join(" ") }),
      el("ul", { className: "contains" }, ...contents(found).map((c) => el("li", { textContent: c })), ...(found.mcp.length ? [el("li", { textContent: `Tools for every agent, by running: ${found.mcp.join(" ")}` })] : []), ...(found.pi_code ? [el("li", { textContent: "An extension that only Pi threads use" })] : []),
        ...(found.code ? [el("li", { className: "danger", textContent: "Contains code that runs with all of your rights on this computer: it can read, change and send anything you can." })] : [])),
      ...found.captains.flatMap((k) => [el("p", { textContent: `${k.title}: ${k.about}` }), ...kitRules(k)]),
      ...(fileList ? [fileList] : []),
      ...(found.code ? [el("label", { className: "tick" }, agree, "I trust whoever made this")] : []),
      row(cancel(), go));
  });
  if (!answer) return;
  await api(`/api/plugin-downloads/${token}/install`, { method: "POST", body: { allow_code: found.code && answer.form.elements.code.checked } });
  await refreshPlugins();
  toast(`${found.title} is ${old ? "updated" : "installed"}.`);
});

// ---- Routing --------------------------------------------------------------------------------

const route = guard(async () => {
  if (view.kind === "chat") session(view.id).draft = input.value;
  if (location.hash === "#/settings/plugins") history.replaceState(null, "", "#/plugins");
  const rawHash = location.hash.slice(1);
  const [pathPart, queryPart] = rawHash.split("?");
  const [, kind, id] = pathPart.split("/");
  if (kind === "new" && queryPart) {
    const cwd = new URLSearchParams(queryPart).get("cwd");
    if (cwd) {
      newFolder = cwd;
      localStorage.setItem("ichor_folder", cwd);
    }
    history.replaceState(null, "", "#/");
  }
  view = kind === "welcome" && me.role === "owner" ? { kind } : kind === "s" && id ? { kind: "chat", id } : kind === "app" && id ? { kind: "app", id: decodeURIComponent(id) } : ["automations", "usage", "plugins"].includes(kind) ? { kind } : kind === "github" ? { kind, path: pathPart.split("/").slice(2) } : kind === "settings" ? { kind, id } : { kind: "home" };
  if (view.kind === "chat" && meta(id)) {
    if (snoozes.has(id)) historyOpen = "snoozed";
    else if (meta(id).archived) historyOpen = "archive";
    else if (finished(meta(id))) historyOpen = "settled";
    else collapsedProjects.delete(projectOf(meta(id)));
  }
  document.body.classList.remove("nav");
  showPanel(null);
  closeMenu();
  for (const [k, page] of [["home", "home"], ["chat", "chat"], ["app", "app"], ["automations", "automations"], ["plugins", "plugins-page"], ["usage", "usage-page"], ["github", "github-page"], ["settings", "settings-page"]]) $(page).hidden = (view.kind === "welcome" ? "settings" : view.kind) !== k;
  drawSide(); drawHeader();
  if (view.kind === "app") { if (appNews.delete(view.id)) drawSide(); return openApp(); }
  if (view.kind === "automations") return loadAutomations();
  if (view.kind === "plugins") return drawExplore();
  if (view.kind === "usage") return usage.open();
  if (view.kind === "github") {
    const [owner, name, what, number] = view.path;
    // Answers come on the event stream, which is only there once this is done.
    github.open(owner && name && `${owner}/${name}`, what, number, Boolean($("offline").dataset.first));
    return;
  }
  if (view.kind === "welcome") {
    const box = el("div", { className: "welcome-import" });
    $("settings-page").firstElementChild.replaceChildren(box);
    return guard(() => drawImports(box, true))();
  }
  if (view.kind === "settings") return drawSettings();
  $(view.kind === "home" ? "home-slot" : "chat-slot").append($("composer"));
  input.value = view.kind === "chat" ? session(view.id).draft : homeDraft;
  homeDraft = "";
  drawQueue();
  drawGoals();
  drawPlan(view.id);
  drawChecks(view.id);
  $("jump").hidden = true;
  fit();
  if (view.kind === "chat") {
    // A link can be to a session made a moment ago.
    const here = view.id;
    if (!meta(here)) { await loadSessions(); if (view.id !== here) return; }
    if (!meta(here)) { location.hash = "#/"; return; }
    // Pi may have continued or rewound it since; its file is the truth.
    if (inPi(here)) reread(here);
    paint();
    await Promise.all([sync(here), loadRun(here), loadUsage(here), ...(meta(here).is_lead ? [loadGoals(here)] : [])]);
    drawHeader(); // it may tell of a pull request
    const wanted = view.id === here && plugins.find((p) => p.id === panelWanted && p.enabled);
    panelWanted = "";
    if (wanted) await openPanel(wanted);
    if (matchMedia("(hover:hover)").matches) input.focus();
    const waits = session(here).question;
    if (waits && session(here).pi) {
      // Someone may have answered it from another browser.
      const { questions } = await pi(here, "get_state");
      session(here).question = null;
      drawSide(); drawHeader();
      for (const q of questions) askUser(here, q).catch((err) => toast(err.message));
    }
    if (!readOnly(here)) loadChanges(here).catch((err) => toast(err.message));
    if (!session(here).pi && !$("offline").dataset.first) await loadPi(here);
  } else {
    drawBar();
    if (matchMedia("(hover:hover)").matches) input.focus();
  }
});
addEventListener("hashchange", route);
const hideSide = (on) => { document.body.classList.toggle("side-off", on); localStorage.setItem("ichor_side_off", on ? "1" : ""); };
hideSide(Boolean(localStorage.getItem("ichor_side_off")));
const narrow = matchMedia("(max-width:820px)");
$("menu").onclick = () => (narrow.matches ? document.body.classList.toggle("nav") : hideSide(false));
$("side-hide").onclick = () => (narrow.matches ? document.body.classList.remove("nav") : hideSide(true));
$("go-back").onclick = () => history.back();
$("go-on").onclick = () => history.forward();
$("scrim").onclick = () => document.body.classList.remove("nav");

// ---- Sidebar widths: drag, arrow keys, or double-click to reset ----

const SIZES = { side: { min: 170, start: 252, grows: 1 }, files: { min: 240, start: 420, grows: -1 } };
function resize(name, width) {
  const { min } = SIZES[name];
  const max = Math.max(min, innerWidth * (name === "side" ? 0.4 : 0.6));
  const w = Math.round(Math.min(max, Math.max(min, width)));
  document.documentElement.style.setProperty(`--${name}`, `${w}px`);
  document.querySelector(`[data-size=${name}]`).setAttribute("aria-valuenow", w);
  localStorage.setItem(`ichor_${name}`, w);
}
for (const grip of document.querySelectorAll(".grip")) {
  const name = grip.dataset.size;
  const { start, grows } = SIZES[name];
  const saved = Number(localStorage.getItem(`ichor_${name}`));
  if (saved) document.documentElement.style.setProperty(`--${name}`, `${saved}px`);
  let from = null;
  const done = () => { from = null; grip.classList.remove("on"); document.body.classList.remove("sizing"); };
  grip.onmousedown = (e) => e.preventDefault(); // or the browser starts dragging a link beside it
  grip.onpointerdown = (e) => {
    if (e.button) return;
    grip.setPointerCapture(e.pointerId); // keeps the drag alive over an app's frame
    from = { x: e.clientX, width: grip.parentElement.offsetWidth };
    grip.classList.add("on");
    document.body.classList.add("sizing");
  };
  grip.onpointermove = (e) => { if (from) resize(name, from.width + (e.clientX - from.x) * grows); };
  grip.onpointerup = grip.onpointercancel = done;
  grip.ondblclick = () => resize(name, start);
  grip.onkeydown = (e) => {
    const step = { ArrowLeft: -20, ArrowRight: 20 }[e.key];
    if (step) { e.preventDefault(); resize(name, grip.parentElement.offsetWidth + step * grows); }
  };
}
// ---- Signing in ----

/** What this device calls itself in the owner's list. */
function deviceName() {
  if (native) return native.device;
  const ua = navigator.userAgent;
  const app = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const on = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  return on ? `${app} on ${on}` : app;
}
const claim = (secret) => api("/api/pair/claim", { method: "POST", body: { secret, name: deviceName() } });
function signIn(key) {
  token = key;
  localStorage.setItem("ichor_token", key);
}
$("gate-form").onsubmit = (e) => {
  e.preventDefault();
  const found = /[#?&](token|join)=([\w-]+)/.exec($("gate-input").value);
  if (!found) return toast("That isn't an Ichor link.");
  location.hash = `${found[1]}=${found[2]}`;
  location.reload();
};
/** Shows a code until the owner lets this device in. */
async function waitAtGate() {
  $("gate").hidden = false;
  $("side").hidden = $("menu").hidden = true;
  document.querySelector("header").hidden = true;
  for (;;) {
    try {
      const { secret, code } = await api("/api/pair", { method: "POST", body: { name: deviceName() } });
      const shown = `${code.slice(0, 4)}-${code.slice(4)}`;
      $("gate-code").textContent = shown;
      $("gate-run").textContent = `ichor approve ${shown}`;
      for (;;) {
        await new Promise((again) => setTimeout(again, 2000));
        const { key } = await claim(secret);
        if (key) { signIn(key); return location.reload(); }
      }
    } catch (err) {
      // An old code gets a new one; anything else is worth saying.
      if (err.status !== 404) { toast(err.message); await new Promise((again) => setTimeout(again, 8000)); }
    }
  }
}

async function start() {
  try {
    try {
      me = await api("/api/me");
    } catch (err) {
      if (err.status !== 401 || given?.[1] !== "join") throw err;
      signIn((await claim(given[2])).key);
      me = await api("/api/me");
    }
  } catch (err) {
    if (err.status !== 401) toast(err.message);
    if ([401, 404].includes(err.status)) await waitAtGate();
    return;
  }
  // Keep an explicitly restricted choice from the old device-only picker.
  const legacyMode = localStorage.getItem("ichor_mode");
  if (canDecide() && ["ask", "edit"].includes(legacyMode)) {
    const current = await api("/api/default-mode");
    if (!current.saved) await api("/api/default-mode", { method: "POST", body: { mode: legacyMode } });
    localStorage.removeItem("ichor_mode");
  }
  readSnoozes();
  modelPrefs = stored(preferenceKey(), {}) ?? {};
  void loadPrices();
  let catalogRes = null;
  [sessions, apps, plugins, pluginCommands, catalogRes] = await Promise.all([api("/api/sessions"), api("/api/plugins"), api("/api/plugins/all"), api("/api/plugin-commands"), api("/api/catalog").catch(() => null)]);
  harnesses = Array.isArray(catalogRes?.harnesses) ? catalogRes.harnesses : await api("/api/harnesses").catch(() => []);
  keepHarness();
  $("offline").dataset.first = "1"; // the stream's first "ready" loads the open session's Pi state
  if (me.role === "owner" && ["", "#/"].includes(location.hash) && !localStorage.getItem(`ichor_welcome_import_${me.workspace_id}`)) {
    localStorage.setItem(`ichor_welcome_import_${me.workspace_id}`, "1");
    history.replaceState(null, "", "#/welcome");
  }
  await route();
  connect();
  delete $("offline").dataset.first;
  scanStale();
  loadLimits().then(() => freshLimits(30)).catch((err) => toast(err.message));
}
start();
