import { face } from "/faces.js";
import { esc, markdown, useHighlighter } from "/markdown.js";
import * as picker from "/picker.js";
import { count as tokens, dollars as money, usagePage } from "/usage.js";
import { themeId, themeInFile, themesInVsix } from "/vscode-theme.js";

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

function toast(message) {
  const t = el("div", { className: "toast", textContent: message });
  $("toasts").append(t);
  setTimeout(() => t.remove(), 7000);
}
const guard = (fn) => async (...args) => {
  try { return await fn(...args); } catch (err) { toast(err.message); }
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
}
const themeNow = () => { try { return JSON.parse(localStorage.getItem("ichor_theme")); } catch { return null; } };
applyTheme(themeNow()?.theme);
function useTheme(one) {
  if (one) localStorage.setItem("ichor_theme", JSON.stringify(one)); else localStorage.removeItem("ichor_theme");
  applyTheme(one?.theme);
  if (shiki) recolor();
  if (view.kind === "app") openApp();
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

let shiki = null;
let shikiLoad = null;
const MAX_HIGHLIGHT = 200_000;
const highlighted = new Map();
function loadShiki() {
  shikiLoad ??= import("/vendor/highlighter.js").then((m) => {
    shiki = m;
    recolor();
  }).catch(() => {}); // plain text is fine without it
}
/** Draws all code again, in the colours of the theme in use. */
function recolor() {
  shiki.useCodeTheme(themeNow()?.theme);
  highlighted.clear();
  rendered = new WeakMap(); doneParts = new WeakMap();
  if (view.kind === "chat") { paint(); if (panel === "changes") drawChanges(); if (!$("file-view").hidden) openFile($("file-name").textContent).catch(() => {}); }
}
/** The lines of `code` as HTML, coloured when `lang` (or the language of the file `path`) is known. */
function codeLines(code, { lang, path }) {
  const plain = () => code.split("\n").map(esc);
  if (code.length > MAX_HIGHLIGHT) return plain();
  if (!shiki) { loadShiki(); return plain(); }
  const name = lang ?? shiki.languageOf(path ?? "");
  const key = `${name}\n${code}`;
  let lines = highlighted.get(key);
  if (!lines) {
    lines = (name && shiki.highlightLines(code, name)) || plain();
    if (highlighted.size > 300) highlighted.clear();
    highlighted.set(key, lines);
  }
  return lines;
}
const codeHtml = (code, of) => codeLines(code, of).join("\n");
useHighlighter((code, lang) => codeHtml(code, { lang }));
/** Diff lines as HTML. `mark` is how many characters come before the code on each line. */
function diffLines(lines, path, mark = 1) {
  const code = codeLines(lines.map((l) => (l[0] === "@" ? "" : l.slice(mark))).join("\n"), { path });
  return lines.map((l, n) => (l[0] === "@" ? `<div class="h">${esc(l)}</div>` : `<div class="hl ${l[0] === "+" ? "a" : l[0] === "-" ? "d" : ""}">${esc(l.slice(0, mark))}${code[n] || " "}</div>`)).join("");
}

// ---- State ----------------------------------------------------------------------------------

let me = null;
let sessions = [];
let harnesses = [];
const heldBack = new Set(); // plugins the person was told about
let plugins = [];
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
const meta = (id) => sessions.find((s) => s.id === id);
/** How a session is doing, as its face shows it. */
function mood(id) {
  const s = store.get(id);
  if (s?.question || s?.permissions.size) return "asking";
  if (busy.has(id)) return "working";
  if (["failed", "interrupted"].includes(meta(id)?.run_status)) return "failed";
  return view.kind === "chat" && view.id === id ? "awake" : "asleep";
}
const faceOf = (id) => { const t = document.createElement("template"); t.innerHTML = face(id, mood(id)); return t.content.firstChild; };
const titleOf = (s) => s.title || "New session";
const folderName = (cwd) => (cwd ? cwd.split("/").filter(Boolean).pop() ?? "/" : "Ichor");
// A session that exists only in Pi's files: shown from there, and copied here by the first message.
const helpersOf = (id) => sessions.filter((s) => s.captain_id === id);
/** The title of a thread that a tool call names, by ID or title. */
const threadNamed = (who) => (meta(who) ? titleOf(meta(who)) : who);
/** The threads that work for one: its crew, those it started, or a team's helpers. */
const crewOf = (id) => sessions.filter((s) => s.parent_id === id || s.captain_id === id);
const workingHelpers = (id) => helpersOf(id).filter((h) => busy.has(h.id));
/** The folder of a thread's project, also when it works in a copy of it. */
const projectOf = (s) => (ownCopy(s.id) && meta(s.parent_id || s.captain_id)?.cwd) || s.cwd;
const ownCopy = (id) => /\/\.ichor\/worktrees\/[^/]+/.test(meta(id)?.cwd ?? "");
/** What a session wants from a person, in a few words, or "". */
function needs(id) {
  const s = store.get(id);
  if (s?.question) return s.question.title ?? "a question";
  const p = s?.permissions.values().next().value;
  const goals = meta(id)?.proposed;
  if (!p && goals) return goals === 1 ? "a goal to launch" : `${goals} goals to launch`;
  return p ? `may it ${{ bash: `run ${(p.args.command ?? "").replace(/^export GIT_EDITOR.*\n/, "").split("\n")[0]}`, edit: `edit ${p.args.path}`, write: `write ${p.args.path}` }[p.tool] ?? `use ${p.tool.replace(/^mcp__/, "").replace(/_+/g, " ")}`}?` : "";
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
  if (view.kind === "chat") draw(view.id); // helper cards show how their sessions went
}
/** Another agent took over a session, here or in another browser: what is known of the last one is out of date. */
function meetAgent(id) {
  const s = session(id);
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
  if (!models.some((m) => modelKey(m) === modelKey(want))) return toast(`${harnessInfo(meta(id)?.harness).name} doesn't have ${want.name} any more, so it uses its own choice.`);
  await pi(id, "set_model", { provider: want.provider, modelId: want.id });
  if (want.level && want.levels.includes(want.level)) await pi(id, "set_thinking_level", { level: want.level });
}
async function loadApps() {
  [apps, plugins] = await Promise.all([api("/api/plugins"), api("/api/plugins/all")]);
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
        s.items.push(item);
      }
    } while (s.again);
    if (view.id === id) drawQueue();
  })().finally(() => { s.syncing = null; draw(id); });
  return s.syncing;
}

async function loadRun(id) {
  const runs = await api("/api/runs");
  session(id).run = runs.find((r) => r.session_id === id) ?? null;
  draw(id);
}

// ---- Pi commands: sent over HTTP, answered on the event stream ---------------------------------

const waiting = new Map();
async function pi(id, type, args = {}, ms = 20000) {
  const key = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
  const reply = new Promise((resolve, reject) => {
    waiting.set(key, { resolve, reject });
    setTimeout(() => { if (waiting.delete(key)) reject(new Error("Pi didn't answer in time.")); }, ms);
  });
  reply.catch(() => {});
  try {
    await api(`/api/sessions/${id}/command`, { method: "POST", body: { id: key, type, ...args } });
  } catch (err) {
    waiting.delete(key);
    throw err;
  }
  return reply;
}

/** The models of a session again, after someone's computer came or went. */
async function loadModels(id) {
  const isPi = (meta(id)?.harness || "pi") === "pi";
  // Another harness only knows its model once it has started, which is when this runs.
  const [{ models }, state] = await Promise.all([pi(id, "get_available_models"), isPi ? null : pi(id, "get_state")]);
  const p = session(id).pi;
  Object.assign(p, { models }, state?.model && { model: state.model, level: state.thinkingLevel });
  keepModels(p);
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
  const find = (m) => p.models.find((x) => modelKey(x) === modelKey(m));
  const now = find(p.model);
  p.foreign = Boolean(p.model) && !now; // someone else's answered last
  if (now) return;
  const own = find(mine?.model) ?? (() => { try { return find(JSON.parse(localStorage.getItem("ichor_models")).model); } catch { return undefined; } })() ?? p.models[0];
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
  if (s.pi.model && (meta(id)?.harness || "pi") === "pi") localStorage.setItem("ichor_models", JSON.stringify({ models: usable, model: { provider: s.pi.model.provider, id: s.pi.model.id, name: s.pi.model.name }, level: s.pi.level }));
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
    await Promise.all([loadSessions(), loadApps()]);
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
    else if (kind === "history.changed") { if (view.kind === "usage") await usage.changed(); }
    else if (kind === "automations.changed") { if (view.kind === "automations") await loadAutomations(); }
    else if (kind === "models.changed") { me = await api("/api/me"); if (view.kind === "chat" && session(view.id).pi) await loadModels(view.id); drawBar(); picker.refresh(); }
    else if (kind.startsWith("object.")) $("frame").contentWindow?.postMessage({ ichor: "change" }, "*");
    else if (kind.startsWith("plugin.")) { await loadApps(); drawHeader(); if (panelPlugin() && !plugins.some((p) => p.enabled && p.id === panelPlugin())) showPanel(null); }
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
  const s = session(id);
  // A Captain's cards show what its helpers are doing.
  if (meta(id)?.captain_id === view.id) queueMicrotask(() => draw(view.id));
  switch (ev.type) {
    case "response": {
      const w = waiting.get(ev.id);
      waiting.delete(ev.id);
      // Taken in right here, in its place among the other events: a permission asked for a moment later must not be lost.
      if (w && ev.success && ev.command === "get_state") takeState(id, ev.data);
      if (w) ev.success ? w.resolve(ev.data) : w.reject(new Error(ev.error || "Pi refused that command."));
      if (ev.command === "prompt" && (!ev.success || ["handled", "finished"].includes(ev.data?.disposition))) await settled(id);
      return;
    }
    case "command_start": s.status = `Running ${ev.message.split(/\s/)[0]}…`; break;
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
      s.tools.set(ev.toolCallId, "");
      const verb = TOOLS[ev.toolName]?.[0];
      s.doing = `${NOW[verb] ?? verb ?? `Using ${/^mcp__(.+?)__/.exec(ev.toolName)?.[1] ?? ev.toolName}`} ${ev.detail ?? ""}`.trim();
      drawWorking();
      break;
    }
    case "tool_execution_update": s.tools.set(ev.toolCallId, textOf(ev.partialResult)); break;
    case "compaction_start": s.status = "Summarising older messages…"; break;
    case "compaction_end": s.status = ""; if (ev.errorMessage) toast(ev.errorMessage); break;
    case "auto_retry_start": s.status = "The model provider had a problem. Trying again…"; break;
    case "auto_retry_end": s.status = ""; break;
    case "agent_settled":
      await settled(id);
      // A helper's Captain hears from it; you hear from the Captain when all is done.
      if (meta(id) && !meta(id).captain_id && !ev.aborted && !workingHelpers(id).length) tell(id, titleOf(meta(id)), ev.error ? `Didn't finish: ${ev.error}` : "Pi is done.");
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
  if (view.kind === "chat" && view.id === id) await Promise.all([sync(id), loadRun(id)]);
  await Promise.all([loadSessions(), loadApps()]);
  if (panel === "files" && view.id === id) await loadFiles();
  if (!exited && s.pi) {
    const stats = await pi(id, "get_session_stats");
    s.pi.context = stats.contextUsage; s.pi.cost = stats.cost; s.pi.budgetUsd = stats.budgetUsd ?? 0;
    drawBar();
    await loadChanges(id);
  }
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
  start_helper: ["Started", (a) => a.name], review_helper: ["Reviewed", (a) => a.helper], bring_in_helper: ["Brought in", (a) => a.helper],
  message_helper: ["Messaged", (a) => a.helper], stop_helper: ["Stopped", (a) => a.helper], list_helpers: ["Checked on helpers", () => ""],
};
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
  const known = TOOLS[call.name];
  const result = s.results.get(call.id);
  const running = !result && live;
  let verb = known?.[0] ?? call.name.replace(/^mcp__/, "").replace(/_+/g, " ");
  if (running) verb = NOW[verb] ?? verb;
  const detail = known ? known[1](args) : Object.values(args).find((v) => typeof v === "string");
  const arg = String(detail ?? "").split("\n").find((l) => l.trim()) ?? "";
  const diff = result?.details?.diff;
  const out = result ? textOf(result) : s.tools.get(call.id) ?? "";
  let stat = "";
  let add = 0;
  let del = 0;
  if (result?.isError) stat = "failed";
  else if (diff) {
    add = diff.split("\n").filter((l) => l[0] === "+").length;
    del = diff.split("\n").filter((l) => l[0] === "-").length;
    stat = `<i>+${add}</i> <s>−${del}</s>`;
  } else if (!result && !live) stat = "not finished";
  else if (result?.durationMs > 1500) stat = `${(result.durationMs / 1000).toFixed(1)}s`;

  let body = "";
  if (diff && !result.isError) {
    // Pi's own diffs put a line number, as wide as the longest one, after the mark.
    const width = Math.max(1, ...diff.split("\n").map((l) => /^[ +-]\s*\d+ /.exec(l)?.[0].length ?? 0));
    body = `<pre class="diff">${diffLines(diff.split("\n"), args.path, width)}</pre>`;
  } else {
    if (call.name === "bash" && args.command && arg !== args.command) body += `<pre>${codeHtml(args.command, { lang: "bash" })}</pre>`;
    else if (call.name === "write" && args.content) body += `<pre>${codeHtml(args.content, { path: args.path })}</pre>`;
    else if (!known && Object.keys(args).length) body += `<pre>${esc(JSON.stringify(args, null, 2))}</pre>`;
    else if (call.name === "codemode" && args.code) body += `<pre>${codeHtml(args.code, { lang: "js" })}</pre>`;
    if (out && !(call.name === "write" && result && !result.isError)) body += `<pre>${call.name === "read" && !result?.isError ? codeHtml(out, { path: args.path ?? "" }) : esc(out)}</pre>`;
  }
  return {
    did: { tool: call.name, name: /^mcp__(.+?)__/.exec(call.name)?.[1] ?? verb, path: args.path, add, del, failed: result?.isError === true },
    cls: `step${result?.isError ? " bad" : ""}${running ? " run" : ""}`,
    summary: `<span class="verb">${esc(verb)}</span><span class="arg">${esc(arg)}</span><span class="stat">${stat}</span>`,
    body: body || `<p class="empty">No output</p>`,
  };
}

const count = (n, one, many) => `${n === 1 ? one[0] : n} ${n === 1 ? one[1] : many}`;
/** One line for a run of steps, such as "Read 3 files, ran 9 commands". */
function sumUp(steps) {
  const kinds = new Map();
  for (const { did } of steps) {
    if (!did) continue;
    const kind = ["read", "edit", "write", "bash", "codemode"].includes(did.tool) ? did.tool : ["grep", "find", "ls"].includes(did.tool) ? "look" : /_helpers?$/.test(did.tool) ? "crew" : did.tool === "scout" ? "scout" : "other";
    if (!kinds.has(kind)) kinds.set(kind, []);
    kinds.get(kind).push(did);
  }
  const files = (list) => count(new Set(list.map((d) => d.path)).size, ["a", "file"], "files");
  const say = {
    read: (l) => `read ${files(l)}`, edit: (l) => `edited ${files(l)}`, write: (l) => `wrote ${files(l)}`,
    bash: (l) => `ran ${count(l.length, ["a", "command"], "commands")}`, codemode: (l) => `ran ${count(l.length, ["a", "script"], "scripts")}`,
    look: () => "looked through files", crew: () => "worked with helpers", scout: (l) => `sent ${count(l.length, ["a", "scout"], "scouts")}`,
    other: (l) => (new Set(l.map((d) => d.name)).size === 1 ? `used ${l[0].name}` : `used ${l.length} other tools`),
  };
  const text = [...kinds].map(([kind, list]) => say[kind](list)).join(", ") || "thought";
  return text[0].toUpperCase() + text.slice(1);
}
/** Folds each run of two or more steps into one line. Its number names it, since runs are only ever added. */
function fold(list, live) {
  const out = [];
  let groups = 0;
  for (let i = 0; i < list.length;) {
    let end = i;
    while (list[end]?.step && !list[end].alone) end++;
    if (end === i) { out.push(list[i++]); continue; }
    const steps = list.slice(i, end);
    groups++;
    if (steps.length === 1) out.push(steps[0]);
    else {
      // While Pi works, the newest step is the interesting one.
      const now = live && !list.slice(end).some((p) => p.cls !== "working");
      const last = steps.at(-1);
      const did = steps.map((p) => p.did).filter(Boolean);
      const add = did.reduce((n, d) => n + d.add, 0);
      const del = did.reduce((n, d) => n + d.del, 0);
      const failed = did.filter((d) => d.failed).length;
      const stat = [now && `${steps.length} steps`, add + del > 0 && `<i>+${add}</i> <s>−${del}</s>`, failed > 0 && `${failed} failed`].filter(Boolean).join(" · ");
      out.push({
        key: `group.${groups}`, step: true, children: steps, cls: `step fold${now && / run/.test(last.cls) ? " run" : ""}`,
        summary: now ? `${last.summary.replace(/<span class="stat">.*$/, "")}<span class="stat">${stat}</span>` : `<span class="verb">${esc(sumUp(steps))}</span><span class="stat">${stat}</span>`,
      });
    }
    i = end;
  }
  return out;
}

/** A tool call that waits for a person: what exactly, why it asks, and the answers. */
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
  const what = { bash: "run this command", edit: `change ${a.path}`, write: `write ${a.path}` }[p.tool] ?? `use ${p.tool.replace(/^mcp__/, "").replace(/_+/g, " ")}`;
  const edits = p.tool === "edit" ? (a.edits ?? [{ oldText: a.oldText ?? "", newText: a.newText ?? "" }]) : [];
  const shown = p.tool === "bash" ? `<pre>${codeHtml(a.command.replace(/^export GIT_EDITOR=.*\n/, ""), { lang: "bash" })}</pre>`
    : p.tool === "write" ? `<pre>${codeHtml(a.content ?? "", { path: a.path })}</pre>`
    : p.tool === "edit" ? `<pre class="diff">${edits.map((e) => diffLines([...e.oldText.split("\n").map((l) => `-${l}`), ...e.newText.split("\n").map((l) => `+${l}`)], a.path)).join("")}</pre>`
    : `<pre>${codeHtml(JSON.stringify(a, null, 2), { lang: "json" })}</pre>`;
  const always = p.rules?.map((r) => r.replace(/^tool mcp__/, "").replace(/^tool /, "").replace(/__/g, " ")).join(" and ");
  const acts = canWrite() ? `<div class="acts" data-permission="${p.id}" data-session="${id}"><button class="primary" data-answer="yes">Allow</button>${always ? `<button data-answer="always">Always allow ${esc(always)} here</button>` : ""}<button data-answer="no">Don't allow</button><input placeholder="Or say what to do instead" aria-label="What to do instead"></div>` : "";
  return { key: `permission.${id}.${p.id}`, cls: "permission", html: `<h3>${face(id, "asking")}<span>${esc(who ?? "Pi")} wants to ${esc(what)}</span></h3>${shown}<p>It asks because this ${esc(p.why)}.</p>${acts}` };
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

const ENDED = { completed: "Done", aborted: "Stopped", failed: "Failed", interrupted: "Failed" };
function helperCard(id, name) {
  const h = meta(id);
  if (!h) return `<a><span></span><b>${esc(name)}</b><small>This helper was deleted.</small></a>`;
  const s = store.get(id);
  const need = needs(id);
  const now = need ? `Needs you: ${need}` : busy.has(id) ? s?.doing || "Thinking" : "";
  return `<a href="#/s/${id}">${face(id, mood(id))}<b>${esc(titleOf(h))}</b><i class="${["failed", "interrupted"].includes(h.run_status) || need ? "bad" : ""}">${need ? "Waiting" : now ? "Working" : ENDED[h.run_status] ?? ""}</i><small>${esc(now || (ownCopy(id) ? "In its own copy of the project" : "Only looking"))}</small></a>`;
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
function parts(id) {
  const s = session(id);
  const out = [];
  const people = new Set(s.items.filter((i) => i.row.author_kind === "human" && !/^(Thread|Automation): /.test(i.row.author)).map((i) => i.row.author));
  const live = busy.has(id);
  const blocks = (content, key, streaming) => content.forEach((c, n) => {
    if (!c) return;
    if (c.type === "text" && c.text.trim()) out.push({ key: `${key}.${n}`, cls: "md", html: blockHtml(c, c.text) });
    else if (c.type === "thinking" && c.thinking?.trim()) {
      out.push({ key: `${key}.${n}`, step: true, cls: `step${streaming && n === content.length - 1 ? " run" : ""}`, summary: `<span class="verb">${streaming && n === content.length - 1 ? "Thinking" : "Thought"}</span>`, body: `<div class="thought md">${blockHtml(c, c.thinking)}</div>` });
    } else if (c.type === "toolCall") {
      const res = s.results.get(c.id);
      const started = c.name === "start_helper" && res?.details?.helper;
      const widget = c.name === "render_widget" && res?.details?.widget;
      if (started) out.push({ key: `helper.${c.id}`, cls: "helper-card", html: helperCard(started, c.arguments.name) });
      else if (widget) out.push({ key: `widget.${c.id}`, cls: "widget-card", html: widgetCard(widget, c.id) });
      else out.push({ key: `tool.${c.id}`, step: true, ...toolParts(c, s, live) });
    }
  });
  // Pi can only take back what it did itself since it last took over.
  const switched = s.items.findLast((i) => i.row.author_kind === "switch")?.row.id ?? 0;
  for (const [n, { row, msg }] of s.items.entries()) {
    const key = `m${row.id}`;
    if (msg?.role === "user") {
      // Sent to Pi by a command or extension, not typed by anyone.
      const text = typeof msg.content === "string" ? msg.content : textOf(msg);
      out.push({ key, step: true, alone: true, cls: "step", summary: `<span class="verb">Instructions</span><span class="arg">${esc(text.split("\n").find((l) => l.trim()) ?? "")}</span>`, body: `<pre>${esc(text)}</pre>` });
    } else if (msg) {
      if (msg.role !== "assistant") continue;
      blocks(msg.content ?? [], key, false);
      if (msg.stopReason === "error") out.push({ key: `${key}.err`, cls: "note err", html: esc(msg.errorMessage || "The model provider returned an error.") });
    } else if (row.author_kind === "human" && /^\/\S/.test(row.body)) {
      out.push({ key, cls: "command", html: esc(row.body) });
    } else if (row.author_kind === "output") {
      out.push({ key, cls: "output", html: commandOutput(row.body) });
    } else if (row.author_kind === "human") {
      const { text, files, threads } = splitFiles(row.body);
      const sender = /^(Thread|Automation): (.+)$/s.exec(row.author);
      const canUndo = row.run_id && row.id > switched;
      const msgActs = !live && canWrite() ? `<span class="you-acts"><button type="button" class="fork" data-fork="${row.id}" title="Fork a new session from this message">Fork</button>${canUndo ? `<button type="button" class="undo" data-undo="${row.id}">Undo</button>` : ""}</span>` : "";
      out.push({ key, cls: "you", html: `${sender ? `<div class="who">${sender[1] === "Thread" ? "From the thread" : "From the automation"} ${esc(sender[2])}</div>` : people.size > 1 || row.author === "Captain" ? `<div class="who">${row.author === "Captain" ? "From the lead" : `${esc(row.author)}${answeredBy(s.items, n)}`}</div>` : ""}${esc(text)}${files.length ? `<div class="pics">${files.map((f) => fileChip(f).outerHTML).join("")}</div>` : ""}${threads.length ? `<div class="pics">${threads.map((t) => `<a class="t-chip" href="#/s/${esc(t.id)}">${picker.SIGNS.hash}${esc(meta(t.id) ? titleOf(meta(t.id)) : t.title)}</a>`).join("")}</div>` : ""}${row.images ? `<div class="pics">${row.images.split(",").map((n) => `<img data-image="${esc(n)}" alt="Attached image">`).join("")}</div>` : ""}${msgActs}` });
    } else if (row.author_kind === "switch") {
      const to = harnesses.find((h) => row.body.endsWith(` ${h.name}`));
      out.push({ key, cls: "switched", html: `<span>${to ? harnessIcon(to.id) : ""}${esc(row.body)}</span>` });
    } else if (row.author_kind === "report") {
      out.push(reportPart(key, row));
    } else if (row.author_kind === "error") out.push({ key, cls: "note err", html: esc(row.body) });
    else out.push({ key, cls: "md", html: markdown(row.body) });
  }
  if (s.partial) blocks(s.partial, `p${s.lastId}`, true);
  if (s.status) out.push({ key: "status", cls: "working", html: `${face(id, "working")}<span>${esc(s.status)}</span>` });
  else if (live && !s.tools.size && !s.partial?.some(Boolean)) out.push({ key: "working", cls: "working", html: `${face(id, "working")}<span>Working…</span>` });
  for (const p of s.permissions.values()) out.push(permissionPart(id, p));
  for (const h of helpersOf(id)) for (const p of store.get(h.id)?.permissions.values() ?? []) out.push(permissionPart(h.id, p, titleOf(h)));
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
  return fold(out, live);
}

const nodes = new Map();
let shown = null;
let stick = true;
let frame = 0;
function draw(id) {
  if (view.kind !== "chat" || view.id !== id || frame) return;
  frame = requestAnimationFrame(() => { frame = 0; paint(); });
}
function paint() {
  if (view.kind !== "chat") return;
  const id = view.id;
  const log = $("log");
  if (shown !== id) { log.replaceChildren(); nodes.clear(); shown = id; stick = true; }
  place(log, parts(id), nodes);
  for (const img of log.querySelectorAll("img[data-image]:not([src])")) showImage(img, id);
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
  stick = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  $("jump").hidden = stick;
};
$("log").addEventListener("keydown", (e) => {
  const box = e.key === "Enter" && e.target.closest?.("[data-permission]");
  if (box && e.target.matches("input") && e.target.value.trim()) { e.preventDefault(); guard(answerPermission)(box, "no"); }
});
$("jump").onclick = () => { stick = true; $("jump").hidden = true; $("scroll").scrollTop = $("scroll").scrollHeight; };
$("log").onclick = guard(async (e) => {
  const copy = e.target.closest("[data-copy]");
  if (copy) {
    await navigator.clipboard.writeText(copy.previousSibling.textContent);
    copy.textContent = "Copied";
    setTimeout(() => { copy.textContent = "Copy"; }, 1500);
  }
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

function link(href, label, current) {
  const a = el("a", { className: "link", href }, el("span", { textContent: label, title: label }));
  if (current) a.setAttribute("aria-current", "page");
  return a;
}
/** What agents are doing, in the rows they have in the sidebar. */
function drawWorking() {
  for (const id of busy) {
    const s = meta(id);
    for (const row of document.querySelectorAll(`#side [data-session="${CSS.escape(id)}"]`)) { row.querySelector(".s-sub")?.replaceWith(subLine(s)); row.querySelector(".s-time")?.replaceWith(timeOf(s)); }
  }
  if (view.kind === "home") drawNow();
}
setInterval(() => { if (busy.size) drawWorking(); }, 30000);
let archiveOpen = false;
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
  return el("span", { className: "h-grid", title: `${hs.length} helper ${hs.length === 1 ? "thread" : "threads"}` },
    ...hs.slice(0, 9).map((h) => el("i", { className: mood(h.id) })));
}
function harnessInfo(id) {
  const key = id || "pi";
  return harnesses.find((h) => h.id === key) ?? { id: key, name: key === "pi" ? "Pi" : key, protocol: key === "pi" ? "pi-durable" : "acp", available: key === "pi", description: "", install_hint: "" };
}
/** Two letters and a colour that stand for a project. */
function projectTag(cwd) {
  const name = folderName(cwd);
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const tag = el("i", { className: "s-tag", textContent: (words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2)).toUpperCase() });
  tag.style.setProperty("--hue", [...name].reduce((h, c) => (h * 31 + c.codePointAt(0)) % 360, 7));
  return tag;
}
function timeOf(s) {
  const since = busy.has(s.id) && session(s.id).since;
  return el("time", { className: "s-time", textContent: since ? `${Math.max(1, Math.floor((Date.now() - since) / 60000))}m` : shortAgo(s.active_at) });
}
/** Under a session's title: what it needs or does, or else where it is and who works in it. */
function subLine(s) {
  const need = needs(s.id);
  if (need) return el("span", { className: "s-sub need", textContent: `Needs you: ${need}` });
  if (busy.has(s.id)) return el("span", { className: "s-sub busy", textContent: session(s.id).doing || "Thinking" });
  // It ended its turn, but something will wake it.
  const waits = crewOf(s.id).filter((c) => busy.has(c.id)).length, wakes = s.timer_at && until(s.timer_at);
  if (waits || wakes) return el("span", { className: "s-sub waits", textContent: waits ? `Waiting for ${waits} ${waits === 1 ? "thread" : "threads"}` : `Wakes in ${wakes}` });
  if (s.goal) return el("span", { className: "s-sub goal", title: s.goal, innerHTML: `${s.goal_share < 0 ? picker.SIGNS.goal : picker.vial(s.goal_share)}<span class="s-where">${esc(s.goal)}</span>${pullTag(s)}` });
  if (s.is_lead && s.about) return el("span", { className: "s-sub about", textContent: s.about, title: s.about });
  const agent = harnessInfo(s.harness), lead = meta(s.parent_id || s.captain_id);
  // The project is only worth a word where nothing above the row says it. Then the agent is just its mark.
  const where = sideBy !== "project" && !(lead && projectOf(lead) === projectOf(s));
  const who = el("span", { className: "s-who", title: `Runs in ${agent.name}`, innerHTML: harnessIcon(agent.id) });
  if (where) { who.setAttribute("role", "img"); who.setAttribute("aria-label", who.title); } else who.append(agent.name);
  const news = [...(mood(s.id) === "failed" ? [el("span", { className: "s-bad", textContent: "didn't finish" })] : []), ...(s.pull_url ? [html(pullTag(s))] : [])];
  return el("span", { className: "s-sub" }, ...(where
    ? [projectTag(projectOf(s)), el("span", { className: "s-where", textContent: `${folderName(projectOf(s))}${ownCopy(s.id) ? " (copy)" : ""}`, title: s.cwd }), ...news, who]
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

function sessionRow(s, { archived = false, withFace = false } = {}) {
  const a = el("a", { href: `#/s/${s.id}`, className: `s-row${s.folder_gone ? " old" : ""}${withFace ? " faced" : ""}` });
  a.dataset.session = s.id;
  if (view.kind === "chat" && view.id === s.id) a.setAttribute("aria-current", "page");
  if (s.folder_gone) a.title = "Its folder no longer exists";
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
  a.append(...(withFace ? [faceOf(s.id)] : []), el("span", { className: "s-title", textContent: titleOf(s) }), ...(grid ? [grid] : []), s.pinned ? el("span", { className: "s-pin", title: "Pinned", innerHTML: picker.SIGNS.pin }) : "", timeOf(s), ...(put ? [put] : []), subLine(s));
  return a;
}
let sideBy = localStorage.getItem("ichor_side_by") ?? "recent";
const SHOWN_RECENT = 30;
const startThread = () => { location.hash = "#/"; drawBar(); input.focus(); };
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
  ...(canWrite() ? [picker.heading("New thread"), picker.choice({ value: "folder", sign: picker.SIGNS.plus, title: "In another folder…", on: false, pick: () => { picker.close(); threadIn(); } })] : []),
];
/** The first `most` of a list, any that must stay in sight, and a button for the rest. */
function someOf(key, list, most, make) {
  const open = expanded.has(key);
  const inSight = (s) => busy.has(s.id) || needs(s.id) || (view.kind === "chat" && view.id === s.id);
  return [...list.filter((s, n) => open || n < most || inSight(s)).flatMap(make),
    ...(list.length > most ? [el("button", { className: "more", textContent: open ? "Show fewer" : `Show all ${list.length}`, onclick: () => { open ? expanded.delete(key) : expanded.add(key); drawSide(); } })] : [])];
}
function drawSide() {
  $("me").textContent = me.name;
  $("apps").replaceChildren(...(apps.length ? [el("div", { className: "side-sec" }, el("h2", { textContent: "Apps" }))] : []),
    ...apps.map((p) => link(`#/app/${encodeURIComponent(p.id)}`, p.title, view.kind === "app" && view.id === p.id)));
  const own = sessions.filter((s) => !s.captain_id && !s.archived);
  const archived = sessions.filter((s) => !s.captain_id && s.archived);
  const leads = (s) => s.is_lead === 1 || s.is_captain === 1 || helpersOf(s.id).length > 0;
  const first = (list) => [...list].sort((a, b) => (b.pinned ?? 0) - (a.pinned ?? 0));
  const teams = first(own.filter(leads));
  // One that works for another is shown with it, as long as that one is in the list.
  const listed = new Set(own.map((s) => s.id));
  const threads = first(own.filter((s) => !leads(s) && !(s.parent_id && listed.has(s.parent_id))));
  const under = (s) => crewOf(s.id).filter((c) => !c.archived);
  const nested = (c) => { const b = sessionRow(c); b.classList.add("helper"); return b; };
  $("go-automations").hidden = !canWrite();
  $("go-automations").toggleAttribute("aria-current", view.kind === "automations");
  $("go-usage").hidden = !canWrite();
  $("go-usage").toggleAttribute("aria-current", view.kind === "usage");
  $("settings").toggleAttribute("aria-current", view.kind === "settings");
  const invite = canWrite() && !teams.length && el("button", { type: "button", className: "s-row faced", onclick: () => newCaptain(), innerHTML: `${face("ichor-team", "awake")}<span class="s-title">New Captain</span><span class="s-sub about">Runs a crew of threads</span>` });
  const row = (s) => [sessionRow(s), ...someOf(`crew ${s.id}`, under(s), SHOWN, (c) => [nested(c)])];
  const scroll = $("sessions").parentElement.scrollTop;
  $("sessions").replaceChildren(
    ...(teams.length || invite ? [sideHead("Captains", invite ? null : ["New Captain", () => newCaptain()]), ...(invite ? [invite] : someOf("teams", teams, SHOWN, (s) => [
      sessionRow(s, { withFace: true }),
      ...someOf(`crew ${s.id}`, under(s), SHOWN, (c) => [nested(c)]),
    ]))] : []),
    sideHead("Threads", ["New thread", startThread], threadMenu),
    ...(sideBy === "project"
      ? [...Map.groupBy(threads, (s) => s.cwd)].flatMap(([cwd, list]) => { const head = el("div", { className: "group", title: cwd }, projectTag(cwd)); head.append(folderName(cwd)); return [head, ...someOf(cwd, list, SHOWN, row)]; })
      : someOf("threads", threads, SHOWN_RECENT, row)),
    ...(threads.length ? [] : [el("p", { className: "s-none", textContent: "No threads yet." })]),
  );
  $("sessions").parentElement.scrollTop = scroll;
  $("archive-wrap").hidden = !archived.length;
  if (archived.length) {
    const toggle = el("button", {
      type: "button",
      className: `arch-toggle${archiveOpen ? " open" : ""}`,
      onclick: () => { archiveOpen = !archiveOpen; drawSide(); },
    });
    toggle.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="3" rx="1"/><path d="M3 6v6.5A1.5 1.5 0 004.5 14h7a1.5 1.5 0 001.5-1.5V6M6.5 9.5h3"/></svg><span>Archive</span><em>${archived.length}</em><i>›</i>`;
    $("archive-wrap").replaceChildren(toggle, ...(archiveOpen ? archived.map((s) => sessionRow(s, { archived: true })) : []));
  }
  drawNeeds();
  drawHome();
}
// ---- What can be done with a thread ----

const renameThread = guard(async (id) => {
  const name = el("input", { value: titleOf(meta(id)), ariaLabel: "Title", maxLength: 200 });
  const yes = await dialog((form) => { form.append(el("h3", { textContent: "Rename" }), name, row(cancel(), el("button", { value: "ok", className: "primary", textContent: "Rename" }))); setTimeout(() => name.select()); });
  if (!yes || !name.value.trim()) return;
  await api(`/api/sessions/${id}/title`, { method: "POST", body: { title: name.value } });
  await loadSessions();
});
const copyText = guard(async (text, said) => { await navigator.clipboard.writeText(text); toast(said); });
/** The menu of a thread, which opens where it was right-clicked. */
function threadActions(id) {
  let page = "main";
  const act = (sign, title, run, more = {}) => picker.action({ sign, title, pick: () => { picker.close(); guard(run)(); }, ...more });
  const post = (what, body) => async () => { await api(`/api/sessions/${id}/${what}`, { method: "POST", body }); await loadSessions(); };
  return () => {
    const s = meta(id);
    if (!s) return [];
    const open = [act(picker.SIGNS.link, "Copy link", () => copyText(`${location.origin}/#/s/${id}`, "Copied the link.")), act(picker.SIGNS.hash, "Copy ID", () => copyText(id, "Copied the ID."))];
    if (!canWrite()) return open;
    const captains = sessions.filter((c) => c.is_lead && !c.archived && c.id !== id);
    if (page === "crew") return [picker.heading("Join the crew of"), ...captains.map((c) => act(picker.SIGNS.crown, titleOf(c), post("crew", { captain: c.id })))];
    const own = !inPi(id) && !s.captain_id, plain = own && s.is_captain !== 1;
    const here = view.kind === "home" || (view.kind === "chat" && view.id !== id && !readOnly(view.id));
    return [
      act(picker.SIGNS.pin, s.pinned ? "Unpin" : "Pin", post("pin", { on: !s.pinned })),
      ...(here ? [act(picker.SIGNS.hash, view.kind === "home" ? "Mention in the new thread" : "Mention in this thread", () => mentionThread(id))] : []),
      act(picker.SIGNS.plus, "New thread about this", async () => { newFolder = s.cwd; location.hash = "#/"; setTimeout(() => { drawHome(); mentionThread(id); }); }),
      ...(own ? [picker.rule(),
        act(picker.SIGNS.pull, s.pull_url ? "Watch another pull request…" : "Watch a pull request…", () => watchPull(id)),
        act(picker.SIGNS.rename, "Rename…", () => renameThread(id)),
        act(picker.SIGNS.fork, "Fork", async () => { const made = await api(`/api/sessions/${id}/fork`, { method: "POST", body: { message_id: 0 } }); await loadSessions(); location.hash = `#/s/${made.id}`; }),
      ] : []),
      ...(plain && s.is_lead ? [act(picker.SIGNS.crown, "Captain's rules and notes…", () => editCaptain(id)), act(picker.SIGNS.crown, "Turn back into a thread", post("lead", { on: false }))]
        : plain && s.parent_id ? [act(picker.SIGNS.crown, meta(s.parent_id)?.is_lead ? "Remove from the crew" : "Separate from its thread", post("crew", { captain: "" }))]
        : plain ? [act(picker.SIGNS.crown, "Make it a Captain…", () => newCaptain(id)), ...(captains.length ? [picker.action({ sign: picker.SIGNS.crown, title: "Add to a crew", more: true, pick: () => { page = "crew"; picker.refresh(); } })] : [])] : []),
      picker.rule(), ...open, picker.rule(),
      act(s.archived ? picker.SIGNS.restore : picker.SIGNS.archive, s.archived ? "Restore" : "Archive", post("archive", { on: !s.archived })),
      ...(inPi(id) ? [] : [act(picker.SIGNS.trash, "Delete…", () => deleteThread(id), { danger: true })]),
    ];
  };
}

// ---- Captains: threads that last, and run others ----

/** Agents to choose from, with the models known of each: `value` is `{ harness, model, model_name, effort }`. */
function agentChoice(value) {
  const agent = el("select", { ariaLabel: "Agent" }, ...harnesses.filter((h) => h.available).map((h) => el("option", { value: h.id, textContent: h.name })));
  const model = el("select", { ariaLabel: "Model" }), effort = el("select", { ariaLabel: "Effort" });
  const modelsOf = () => (agent.value === "pi" ? fresh()?.models ?? [] : harnesses.find((h) => h.id === agent.value)?.models ?? []);
  const drawEffort = () => {
    const levels = modelsOf().find((m) => modelKey(m) === model.value)?.levels ?? [];
    effort.replaceChildren(el("option", { value: "", textContent: "Usual effort" }), ...levels.map((l) => el("option", { value: l, textContent: picker.levelName(l) })));
    effort.hidden = !levels.length;
  };
  const drawModels = () => { model.replaceChildren(el("option", { value: "", textContent: "Usual model" }), ...modelsOf().map((m) => el("option", { value: modelKey(m), textContent: m.name ?? m.id }))); drawEffort(); };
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
  const known = [...new Set([start, ...sessions.filter((s) => !s.folder_gone && !ownCopy(s.id)).map((s) => s.cwd)])].slice(0, 40);
  const node = el("select", { ariaLabel: "Folder" }, ...known.map((f) => el("option", { value: f, title: f, textContent: f ? `${folderName(f)}  (${f.length > 46 ? `…${f.slice(-44)}` : f})` : "Ichor's own folder" })));
  node.value = start;
  return { node, read: () => node.value };
}
/** Makes a Captain: a new thread, or `from`, which keeps what was said in it. */
const newCaptain = guard(async (from = "") => {
  const name = el("input", { placeholder: "Mobile", value: from ? titleOf(meta(from)) : "", ariaLabel: "Name", required: true });
  const about = el("textarea", { rows: 3, placeholder: "The iOS app: split the work, keep track of it, and tell me what needs a decision.", ariaLabel: "What it is for" });
  const pick = from ? null : agentChoice({ harness: newHarness });
  const folder = from ? null : folderChoice(newFolder ?? "");
  const yes = await dialog((form) => form.append(
    el("h3", { textContent: from ? "Make it a Captain" : "New Captain" }),
    el("p", { textContent: "A Captain is a thread that lasts. It starts other threads for the work, reads their reports, and tells you only what needs you." }),
    field("Name", name), field("What it is for", about),
    ...(from ? [] : [field("Agent", pick.node), field("Folder", folder.node)]),
    row(cancel(), el("button", { value: "ok", className: "primary", textContent: from ? "Make it a Captain" : "Create" }))));
  if (!yes) return;
  let id = from;
  if (!id) id = (await api("/api/sessions", { method: "POST", body: { title: name.value.trim(), cwd: folder.read(), mode: newMode, harness: pick.read().harness } })).id;
  else if (name.value.trim() !== titleOf(meta(id))) await api(`/api/sessions/${id}/title`, { method: "POST", body: { title: name.value } });
  await api(`/api/sessions/${id}/lead`, { method: "POST", body: { on: true, about: about.value } });
  await loadSessions();
  // The model is chosen in the thread, as for any other.
  const chosen = pick?.read();
  if (chosen?.model) { const [provider, ...rest] = chosen.model.split("/"); const known = (chosen.harness === "pi" ? fresh()?.models : harnesses.find((h) => h.id === chosen.harness)?.models)?.find((m) => modelKey(m) === chosen.model); session(id).want = { harness: chosen.harness, provider, id: rest.join("/"), name: chosen.model_name, levels: known?.levels ?? [], level: chosen.effort }; }
  location.hash = `#/s/${id}`;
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
    field("Dollars at API prices", money, "Codex and Antigravity don't say what they cost. Limit tokens for those."), field("Tokens", count), field("Threads that work at once", crew),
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
let automations = [];
const loadAutomations = guard(async () => { automations = canWrite() ? await api("/api/automations") : []; drawAutomations(); });
function drawAutomations() {
  const page = $("automations").firstElementChild;
  const body = (a, more) => { const { id, name, prompt, cwd, harness, model, model_name, effort, mode, cron, max_per_day } = a; return { id, name, prompt, cwd, harness, model, model_name, effort, mode, cron, max_per_day, enabled: a.enabled === 1, single: a.single === 1, ...more }; };
  page.replaceChildren(
    el("div", { className: "a-head" }, el("span", { className: "grow" }), el("button", { type: "button", className: "primary", textContent: "New automation", onclick: () => editAutomation() })),
    el("p", { className: "a-lead", textContent: "Prompts that start by themselves: on a schedule, when an address is called, or when you press play. They run while Ichor runs." }),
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
    ...(automations.length ? [] : [el("div", { className: "mp-empty a-empty", innerHTML: `${picker.drop(1)}<b>Nothing runs by itself yet</b><p>Such as “every weekday at 9, look for failing tests and fix them”. You can also ask any agent to set one up.</p>` })]));
}
const editAutomation = guard(async (a) => {
  const name = el("input", { value: a?.name ?? "", placeholder: "Nightly check", ariaLabel: "Name", required: true });
  const prompt = el("textarea", { rows: 5, value: a?.prompt ?? "", placeholder: "Run the tests. If any fail, find the cause and fix it, and tell me what it was.", ariaLabel: "Prompt", required: true });
  const [m = "0", h = "9", , , w = "*"] = (a?.cron ?? "").split(/\s+/).map((x) => x || undefined);
  const plain = /^\d+$/.test(m) && /^\d+$/.test(h);
  const kinds = { "": "Only by hand or webhook", day: "Every day", work: "Every weekday", week: "Every week", hour: "Every hour", own: "Own schedule" };
  const said = !a?.cron ? (a ? "" : "day") : scheduleText(a.cron) === a.cron ? "own" : h === "*" ? "hour" : w === "1-5" ? "work" : w === "*" ? "day" : "week";
  const kind = el("select", { ariaLabel: "When" }, ...Object.entries(kinds).map(([value, textContent]) => el("option", { value, textContent })));
  kind.value = said;
  const day = el("select", { ariaLabel: "Day" }, ...DAYS.map((textContent, value) => el("option", { value, textContent })));
  day.value = /^[0-7]$/.test(w) ? w % 7 : 1;
  const time = el("input", { type: "time", value: plain ? `${h.padStart(2, "0")}:${m.padStart(2, "0")}` : "09:00", ariaLabel: "Time" });
  const own = el("input", { value: a?.cron ?? "0 9 * * 1-5", ariaLabel: "Schedule", spellcheck: false });
  const show = () => { day.hidden = kind.value !== "week"; time.hidden = !["day", "work", "week"].includes(kind.value); own.hidden = kind.value !== "own"; };
  kind.onchange = show;
  show();
  const cronOf = () => { const [hh, mm] = time.value.split(":").map(Number); return { "": "", day: `${mm} ${hh} * * *`, work: `${mm} ${hh} * * 1-5`, week: `${mm} ${hh} * * ${day.value}`, hour: "0 * * * *", own: own.value }[kind.value]; };
  const pick = agentChoice(a ?? { harness: newHarness, model: "" });
  const folder = folderChoice(a?.cwd ?? newFolder ?? "");
  const mode = el("select", { ariaLabel: "What it may do" }, ...Object.entries(MODE).map(([value, [title]]) => el("option", { value, textContent: title })));
  mode.value = a?.mode ?? "edit";
  const single = el("input", { type: "checkbox", checked: a?.single === 1 });
  const most = el("input", { type: "number", min: 0, value: a?.max_per_day ?? 0, ariaLabel: "Runs a day" });
  const hook = el("div", { className: "a-hook" });
  const drawHook = (secret) => {
    const has = secret ?? a?.hook;
    hook.replaceChildren(...(secret ? [el("input", { readOnly: true, value: `${location.origin}/api/hooks/${secret}`, onclick: (e) => e.target.select() }), el("small", { textContent: "This address is shown only now. Whoever has it can start this automation." })] : []),
      el("button", { type: "button", textContent: has ? "New address" : "Make an address", onclick: guard(async () => { a.hook = 1; drawHook(await api(`/api/automations/${a.id}/hook`, { method: "POST", body: { on: true } })); }) }),
      ...(has ? [el("button", { type: "button", textContent: "Take it away", onclick: guard(async () => { await api(`/api/automations/${a.id}/hook`, { method: "POST", body: { on: false } }); a.hook = 0; drawHook(); }) })] : []));
  };
  if (a) drawHook();
  const answer = await dialog((form) => { form.className = "captain"; form.append(
    el("h3", { textContent: a ? "Automation" : "New automation" }), field("Name", name), field("Prompt", prompt),
    field("When", el("div", { className: "a-pick" }, kind, day, time, own)), field("Agent", pick.node), field("Folder", folder.node),
    field("What it may do", mode, "It may wait for you when it has to ask. You see that under “Needs you”."),
    el("label", { className: "tick" }, single, "Go on in the same thread every time"),
    field("Runs in 24 hours, at most", most, "0 for any number."),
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
  const known = [...new Set(sessions.filter((s) => !s.folder_gone && !s.captain_id).map((s) => s.cwd))];
  const saved = localStorage.getItem("ichor_folder");
  newFolder ??= (saved || known[0]) ?? "";
  const folders = newFolder && !known.includes(newFolder) ? [newFolder, ...known] : known;
  const names = folders.map(folderName);
  const nameOf = (f) => (names.indexOf(folderName(f)) === names.lastIndexOf(folderName(f)) ? folderName(f) : f);
  chip("folder-pick", { sign: picker.SIGNS.folder, text: nameOf(newFolder), title: newFolder }, () => [
    picker.heading("Where Pi works"),
    ...[...folders, ...(folders.length ? [] : [""])].map((f) => picker.choice({ value: f, title: nameOf(f), text: f, on: f === newFolder, pick: () => {
      newFolder = f;
      localStorage.setItem("ichor_folder", f);
      picker.close();
      drawHome();
      input.focus();
    } })),
    picker.choice({ value: OTHER, sign: picker.SIGNS.folder, title: "Browse folders…", text: "Pick any folder on this computer", on: false, pick: () => {
      picker.close();
      chooseFolder(newFolder).then((picked) => {
        if (picked) {
          newFolder = picked;
          localStorage.setItem("ichor_folder", picked);
          drawHome();
        }
        input.focus();
      });
    } }),
  ]);
  $("home-title").replaceChildren("What should we build in ", el("button", { type: "button", textContent: nameOf(newFolder), title: "Choose another folder", disabled: !canWrite(), onclick: () => $("folder-pick").click() }), "?");
  if (!$("pool").firstChild) $("pool").append(picker.pool(() => (bloodFlows() ? busy.size : -1)));
  drawNow();
}
const bloodFlows = () => localStorage.getItem("ichor_blood") !== "off";
/** What goes on, under the message box on Home: what needs a person first, then what works, then where to go on. */
function drawNow() {
  const open = sessions.filter((s) => !s.archived);
  const said = (s) => {
    if (needs(s.id)) return needs(s.id);
    if (busy.has(s.id)) return session(s.id).doing || "Thinking";
    if (s.pull_url && !["merged", "closed"].includes(s.pull_status)) return `#${s.pull_number} ${PULL[s.pull_status] ?? ""}`;
    if (mood(s.id) === "failed") return "didn't finish";
    return s.goal || (s.timer_at && until(s.timer_at) ? `wakes in ${until(s.timer_at)}` : "");
  };
  const waits = (s) => needs(s.id) || (!busy.has(s.id) && ["ready", "changes", "failing", "conflict"].includes(s.pull_status));
  const asking = open.filter(waits).slice(0, 6);
  const working = open.filter((s) => busy.has(s.id) && !asking.includes(s)).slice(0, 8);
  const rest = open.filter((s) => !s.captain_id && !s.parent_id && !asking.includes(s) && !working.includes(s)).slice(0, Math.max(3, 6 - asking.length - working.length));
  const row = (s) => el("a", { href: `#/s/${s.id}`, oncontextmenu: (e) => { e.preventDefault(); const show = () => picker.openAt(e.target.closest("a") ?? document.body, e.clientX, e.clientY, threadActions(s.id)); if (e.buttons) addEventListener("pointerup", () => setTimeout(show), { once: true }); else show(); } }, faceOf(s.id),
    el("span", { className: "n-what" }, el("b", { textContent: titleOf(s) }), el("small", { textContent: said(s) }), ...(s.goal && s.goal_share >= 0 ? [html(picker.vial(s.goal_share))] : [])), el("span", { className: "where-pill", textContent: folderName(projectOf(s)), title: s.cwd }), el("time", { dateTime: s.active_at, textContent: timeOf(s).textContent }));
  const part = (title, list, kind) => (list.length ? [el("section", { className: kind }, el("h3", { textContent: title }), ...list.map(row))] : []);
  $("recent").replaceChildren(...part("Needs you", asking, "asks"), ...part("Working now", working, "works"), ...part("Continue", rest, "rest"));
  drawPlans();
}
/** What is left of each plan, on Home: the limit that ends first. */
function drawPlans() {
  const known = plans.filter((p) => p.limits.length);
  $("plans").hidden = !known.length;
  const buttons = known.map((p) => {
    const n = least(p.limits);
    // A menu may be open over the button, so it stays the same one.
    const b = [...$("plans").children].find((k) => k.dataset.plan === p.id) ?? el("button", { type: "button", onclick: () => openUsage(b, p.id) });
    b.dataset.plan = p.id;
    Object.assign(b, { className: `quiet${n <= 10 ? " low" : ""}`, innerHTML: `${harnessIcon(p.id)}${picker.vial(n / 100)}<span>${n}%</span>`, title: `${p.name}: ${n}% left` });
    b.setAttribute("aria-label", b.title);
    return b;
  });
  if (buttons.length !== $("plans").children.length || buttons.some((b, i) => b !== $("plans").children[i])) $("plans").replaceChildren(...buttons);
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
  const title = s ? titleOf(s) : app ? app.title : view.kind === "home" ? "Home" : view.kind === "settings" ? (settingsPart ? `Settings / ${settingsPart}` : "Settings") : { automations: "Automations", usage: "Usage" }[view.kind] ?? "";
  $("title").textContent = title;
  $("face").replaceChildren(...(s ? [faceOf(s.id)] : []));
  document.title = title && title !== "Home" ? `${title} · Ichor` : "Ichor";
  $("folder").textContent = s?.cwd ? folderName(s.cwd) : "";
  $("folder").title = s ? s.cwd : "";
  if (s?.parent_id && meta(s.parent_id)) $("folder").replaceChildren(meta(s.parent_id).is_lead ? "in the crew of " : "started by ", el("a", { href: `#/s/${s.parent_id}`, textContent: titleOf(meta(s.parent_id)) }));
  if (s?.captain_id && meta(s.captain_id)) $("folder").replaceChildren("helper of ", el("a", { href: `#/s/${s.captain_id}`, textContent: titleOf(meta(s.captain_id)) }));
  $("files-toggle").hidden = !s || readOnly(view.id);
  const changed = s ? session(view.id).changes : null;
  const panels = s ? plugins.filter((p) => p.enabled && p.panel) : [];
  $("panel-toggles").replaceChildren(...panels.map((p) => {
    const b = el("button", { className: `quiet${session(view.id).news.has(p.id) ? " news" : ""}`, textContent: p.title, title: p.description, onclick: guard(() => (panelPlugin() === p.id ? showPanel(null) : openPanel(p))) });
    b.setAttribute("aria-expanded", panelPlugin() === p.id);
    return b;
  }));
  $("changes-toggle").hidden = $("files-toggle").hidden || !changed?.repo;
  $("changes-toggle").textContent = changed?.files.length ? `Changes ${changed.files.length}` : "Changes";
  const arts = s ? session(view.id).artifacts : [];
  $("artifacts-toggle").hidden = !s || !arts.length;
  $("artifacts-toggle").textContent = arts.length ? `Artifacts ${arts.length}` : "Artifacts";
  const hs = s ? helpersOf(view.id) : [];
  $("threads-toggle").hidden = !s || !hs.length;
  $("threads-toggle").textContent = hs.length ? `Threads ${hs.length}` : "Threads";
  $("dock-artifacts").hidden = $("dock-panel").hidden = !s;
  $("dock-artifacts").classList.toggle("has-dot", arts.length > 0);
  $("dock-files").hidden = !s || readOnly(view.id);
  const proj = s ? session(view.id).project : null;
  drawPull(s || null);
  $("captain-btn").hidden = !s || !s.is_lead || !canWrite();
  $("captain-btn").onclick = () => editCaptain(view.id);
  $("project-btn").hidden = !s || readOnly(view.id) || Boolean(s.captain_id);
  $("project-btn").textContent = proj?.checks?.length ? `Project (${proj.checks.length})` : "Project";
  $("project-btn").onclick = () => openProjectSettings(view.id);
  $("delete").hidden = !s || !canWrite() || inPi(view.id);
}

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
        sel.append(el("option", { value: key, textContent: `${m.name ?? m.id} (${m.provider})`, selected: key === current }));
      }
      if (current && !models.some((m) => modelKey(m) === current)) sel.append(el("option", { value: current, textContent: current, selected: true }));
      return sel;
    };
    const scoutSel = modelSelect(cfg.scoutModel ?? "");
    const reviewSel = modelSelect(cfg.reviewModel ?? "");
    const budgetIn = el("input", { type: "number", min: "0", step: "0.25", value: cfg.budgetUsd ? String(cfg.budgetUsd) : "", placeholder: "0 (no limit)" });
    const paneModels = el("div", { className: "dlg-pane", hidden: true },
      el("div", { className: "proj-grid" },
        // Only Pi has scouts and a reviewer.
        ...(isPi(id) ? [el("label", {}, "Scout model", scoutSel), el("label", {}, "Reviewer model", reviewSel)] : []),
        el("label", {}, "Spending limit ($ / session)", budgetIn),
      ),
    );

    const panes = [["Checks", paneChecks], ["Memory", paneMemory], ["Shortcuts", paneShortcuts], [isPi(id) ? "Models & budget" : "Budget", paneModels]];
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
      ...(isPi(id) && { scoutModel: scoutSel.value, reviewModel: reviewSel.value }),
      budgetUsd: Number(budgetIn.value) || 0,
    });
  });

  if (answer?.value === "save") {
    const saved = await pi(id, "set_project_settings", answer.form._getValues());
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
  ask: ["Ask first", "Pi looks around freely, and asks before it changes or runs anything."],
  edit: ["Edit freely", "Pi edits this project and runs everyday commands. It asks before anything risky."],
  full: ["Full access", "Pi never asks. Only where you can afford to lose things."],
};
const TEAM = {
  solo: ["Solo", "Pi does all of the work itself."],
  team: ["Team", "Pi leads. It can split big work between up to 4 helpers that work at the same time, each on its own copy of the project. It checks what they did and brings it in."],
};
function drawBar() {
  const s = view.kind === "chat" ? session(view.id) : null;
  const working = s && busy.has(view.id);
  $("stop").hidden = !working && !(s && workingHelpers(view.id).length);
  const m = s && meta(view.id);
  const activeHarness = s ? (m?.harness || "pi") : newHarness;
  const hInfo = harnessInfo(activeHarness);
  const isPi = activeHarness === "pi";
  const settled = !canWrite() || Boolean(s && (!m || readOnly(view.id) || inPi(view.id)));
  const mode = s ? m?.mode ?? "edit" : newMode;
  $("mode").hidden = settled;
  chip("mode", { sign: picker.SIGNS[mode], text: MODE[mode][0], title: MODE[mode][1], loud: mode === "full" }, () => [
    picker.heading(`What ${hInfo.name} may do`),
    ...Object.entries(MODE).map(([value, [title, text]]) => picker.choice({ value, sign: picker.SIGNS[value], title, text, on: value === mode, pick: () => setMode(value) })),
  ]);
  const team = (s ? m?.is_captain === 1 : newTeam) ? "team" : "solo";
  $("team").hidden = settled || !s || team === "solo" || Boolean(m?.captain_id); // teams from before Captains keep their switch
  chip("team", { sign: picker.SIGNS[team], text: TEAM[team][0], title: TEAM[team][1] }, () => [
    picker.heading("Who does the work"),
    ...Object.entries(TEAM).map(([value, [title, text]]) => picker.choice({ value, sign: picker.SIGNS[value], title, text, on: value === team, pick: () => setTeam(value === "team") })),
  ]);
  const planOn = s ? Boolean(s.plan?.mode) : newPlan;
  $("plan-toggle").hidden = settled || Boolean(m?.captain_id);
  if (!$("plan-toggle").hidden) {
    const pHtml = `${picker.SIGNS.plan}<span>Plan</span>`;
    if ($("plan-toggle").dataset.html !== pHtml) $("plan-toggle").innerHTML = $("plan-toggle").dataset.html = pHtml;
    $("plan-toggle").classList.toggle("loud", planOn);
    $("plan-toggle").title = planOn ? "Plan mode is ON: Pi proposes a step-by-step plan for approval before editing" : "Turn on Plan mode: Pi proposes a plan before changing files";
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
  $("input").placeholder = !canWrite() ? "You can watch this session" : s && readOnly(view.id) ? "This session can only be read" : working ? `Steer ${hInfo.name} while it works` : s ? `Ask ${hInfo.name} anything. @ files, # threads, / commands` : `Ask ${hInfo.name} anything. # mentions a thread`;
  $("input").disabled = s ? readOnly(view.id) : !canWrite();
  const p = s ? s.pi : canWrite() ? (fresh() ?? { model: null, models: [], levels: [], level: "" }) : null;
  $("folder-pick").hidden = Boolean(s) || !canWrite();
  $("model").hidden = !p;
  drawUsage(s, activeHarness, p ? chosenModel(p, activeHarness, Boolean(s)).name : "");
  if (!p) return;
  drawModel(p, activeHarness, Boolean(s));
}
// ---- What threads use, and what is left of each plan ----

let plans = []; // `GET /api/limits`
async function loadLimits() {
  if (!canWrite()) return;
  plans = await api("/api/limits");
  drawBar();
  drawPlans();
  picker.refresh();
}
let limitsAsked = 0;
/** Asks the agents again when what is known is older than `minutes`. They answer in a few seconds. */
async function freshLimits(minutes) {
  const old = plans.some((p) => !p.updated_at || Date.now() - Date.parse(p.updated_at) > minutes * 60000);
  if (!canWrite() || !old || Date.now() - limitsAsked < 60000) return;
  limitsAsked = Date.now();
  await api("/api/limits/refresh", { method: "POST" });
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
  const full = u?.size > 0 && u.used >= 0 ? Math.min(100, (u.used / u.size) * 100) : null;
  const budget = s?.pi?.budgetUsd ?? 0;
  const overBudget = harness === "pi" && budget > 0 && u?.cost_micros >= budget * 800000;
  const b = $("usage");
  b.hidden = !s || !u?.total && full === null && rest === null;
  if (b.hidden) return;
  const html = `${full === null ? "" : picker.drop(full / 100)}${u?.total ? `<span>${tokens(u.total)}</span>` : ""}${u?.cost_micros > 0 ? `<span class="paid${overBudget ? " low" : ""}">${money(u.cost_micros)}</span>` : ""}${rest === null ? "" : `${picker.vial(rest / 100)}<span class="${rest <= 10 ? "low" : ""}">${rest}%<i> left</i></span>`}`;
  if (b.dataset.html !== html) b.innerHTML = b.dataset.html = html;
  b.title = [u?.total && `${tokens(u.total)} tokens`, full !== null && `${Math.round(full)}% of its memory full`, u?.cost_micros > 0 && `${money(u.cost_micros)} at API prices`, rest !== null && `${rest}% of the ${harnessInfo(harness).name} plan left`].filter(Boolean).join(", ");
  b.setAttribute("aria-label", `Usage: ${b.title}`);
  b.onclick = () => openUsage(b);
}
function openUsage(button, only) {
  picker.open(button, usageMenu(only), { kind: "usage" });
  freshLimits(3).catch((err) => toast(err.message));
}
/** What a thread used and what is left of every plan, or of the one `only` names. Built once and kept while nothing
    changes, so the blood flows on. */
function usageMenu(only = "") {
  let was = "", kids = [];
  const fact = (name, value) => el("div", { className: "u-fact" }, el("span", { textContent: name }), el("b", { textContent: value }));
  const bar = (name, share, says, low) => el("div", { className: `u-bar${low ? " low" : ""}` }, el("div", { className: "mp-fact" }, el("span", { textContent: name }), el("b", { textContent: says })), picker.gauge(share, `${name}: ${says}`));
  return () => {
    const s = view.kind === "chat" ? session(view.id) : null, u = s?.usage;
    const shown = plans.filter((p) => p.limits.length && (!only || p.id === only));
    const harness = s ? meta(view.id)?.harness || "pi" : newHarness;
    const budget = s?.pi?.budgetUsd ?? 0;
    const is = JSON.stringify([view.id, u, shown.map((p) => p.limits), harness, budget]);
    if (is === was) return kids;
    was = is;
    kids = [];
    if (u?.total || u?.size) {
      const box = el("section", { className: "u-thread" }, picker.heading("This thread"),
        el("div", { className: "u-big" }, el("b", { textContent: tokens(u.total) }), el("span", { textContent: "tokens" }), ...(u.cost_micros >= 0 ? [el("b", { textContent: money(u.cost_micros) }), el("span", { textContent: "at API prices" })] : [])),
        el("div", { className: "u-facts" }, fact("Read", tokens(u.input)), fact("From cache", tokens(u.cached)), fact("Written", tokens(u.output))));
      if (u.cost_partial) box.append(el("p", { textContent: "Some of it ran in an agent that doesn't say what it costs." }));
      else if (u.total && u.cost_micros < 0) box.append(el("p", { textContent: `${harnessInfo(harness).name} doesn't say what this costs.` }));
      if (u.size > 0 && u.used >= 0) { const full = Math.min(1, u.used / u.size); box.append(bar("Memory", full, `${Math.round(full * 100)}% of ${tokens(u.size)}`, full > 0.9)); }
      if (harness === "pi" && budget > 0) { const spent = Math.min(1, Math.max(0, u.cost_micros) / (budget * 1e6)); box.append(bar("Spending limit", spent, `${money(Math.max(0, u.cost_micros))} of $${budget.toFixed(2)}`, spent >= 0.8)); }
      kids.push(box);
    }
    // The plan in use comes first.
    for (const p of shown.sort((a, b) => (b.id === harness) - (a.id === harness))) {
      const head = picker.heading("");
      head.innerHTML = harnessIcon(p.id);
      head.append(p.name);
      const box = el("section", {}, head);
      let group = "";
      for (const l of p.limits) {
        if (l.group !== group) { group = l.group; box.append(el("small", { textContent: group })); }
        const n = left(l), again = n < 100 && until(l.resets);
        box.append(bar(l.name, n / 100, `${n}% left${again ? ` · back in ${again}` : ""}`, n <= 10));
      }
      kids.push(box);
    }
    if (!shown.length && canWrite()) kids.push(el("p", { textContent: "Asking your agents what is left of their plans…" }));
    if (canWrite()) kids.push(el("section", { className: "u-do" }, el("button", { type: "button", className: "pick plain", textContent: "All usage…", onclick: () => { picker.close(); location.hash = "#/usage"; } })));
    if (s && harness === "pi" && s.pi) kids.push(el("section", { className: "u-do" },
      el("button", { type: "button", className: "pick plain", textContent: "Sum up older messages now", onclick: () => { picker.close(); makeRoom(); } }),
      el("button", { type: "button", className: "pick plain", textContent: "Project checks, memory & budget…", onclick: () => { picker.close(); openProjectSettings(view.id); } })));
    return kids;
  };
}
const usage = usagePage($("usage-page").firstElementChild, { api, guard, plans: () => plans, left: (limit) => left(limit), icon: (id) => harnessIcon(id), owner: () => me?.role === "owner", freshLimits: async () => { limitsAsked = Date.now(); await api("/api/limits/refresh", { method: "POST" }); } });
const modelKey = (m) => (m ? `${m.provider}/${m.id}` : "");
const catalogKey = (e) => `${e.harness}:${e.provider}/${e.id}`;
let modelQuery = "";
let mpFilter = "all";
let mpGroupBy = localStorage.getItem("ichor_mp_group") ?? "harness";
let mpHoverKey = null;
const stored = (key, otherwise) => { try { return JSON.parse(localStorage.getItem(key)) ?? otherwise; } catch { return otherwise; } };
let newAcpModel = stored("ichor_acp_model", null); // { harness, provider, id, name, level } for a new session that isn't Pi's
const setAcpModel = (m) => { newAcpModel = m; localStorage.setItem("ichor_acp_model", JSON.stringify(m)); };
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
/** The agents that lists show: installed or added, and not switched off. One that this thread runs in always shows. */
const shownHarnesses = (now = "") => harnesses.filter((h) => (h.added && h.enabled) || h.id === now);
/** Every model to pick from: those of the open session, or on Home those of everything installed. */
function modelEntries(p, activeHarness, inChat) {
  const entry = (h, m) => {
    const e = { harness: h.id, harnessName: h.name, available: h.available, provider: m.provider || h.id, id: m.id, name: m.name || m.id, levels: m.levels ?? [], description: m.description ?? "", contextWindow: m.contextWindow ?? m.context_window ?? 0 };
    return { ...e, key: catalogKey(e) };
  };
  if (inChat && !canSwitch(view.id)) {
    const list = p.model && !p.models.some((m) => modelKey(m) === modelKey(p.model)) ? [p.model, ...p.models] : p.models;
    return list.map((m) => entry(harnessInfo(activeHarness), m));
  }
  // The open session's agent knows best what it has, once it runs.
  const live = (h) => (inChat && h === activeHarness && p.models?.length ? p.models : null);
  return [
    ...(shownHarnesses(activeHarness).some((h) => h.id === "pi") ? live("pi") ?? fresh()?.models ?? [] : []).map((m) => entry(harnessInfo("pi"), m)),
    ...shownHarnesses(activeHarness).filter((h) => h.id !== "pi").flatMap((h) => (live(h.id) ?? h.models)?.length
      ? (live(h.id) ?? h.models).map((m) => entry(h, m))
      : [{ ...entry(h, { id: "", name: h.available ? "Default model" : "Not installed" }), isDefault: true, installHint: h.install_hint, scanning: h.scanning, error: h.error }]),
  ];
}
/** The agent for new threads is the one chosen last, unless it was switched off or removed since. */
function keepHarness() {
  if (!harnesses.length) return;
  const chosen = localStorage.getItem("ichor_harness") ?? "pi";
  newHarness = (harnesses.find((h) => h.id === chosen && h.available) ?? harnesses.find((h) => h.available))?.id ?? "pi";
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
    if (h.protocol !== "acp" || !h.available || h.error || h.scanning) continue;
    // Models saved before efforts were kept apart from them have no description field.
    const fresh = h.models?.length && h.models.every((m) => m.description !== undefined) && Date.now() - Date.parse(h.updated_at) < DAY;
    if (!fresh) scanModels(h.id).catch(() => {});
  }
}
const rescan = guard((only) => scanModels(only));
function pickModel(e) {
  if (!e.available) { toast(e.installHint || `${e.harnessName} is not installed on this machine.`); return false; }
  if (view.kind === "chat") {
    const id = view.id, s = session(id), now = harnessInfo(meta(id)?.harness);
    if (e.harness === now.id && s.pi?.models.length && !s.want) return e.isDefault ? undefined : setModel(e);
    if (e.harness !== now.id && busy.has(id)) { toast(`Wait for ${now.name} to finish, then switch.`); return false; }
    const usual = usualLevels()[modelKey(e)];
    const level = e.levels.includes(usual) ? usual : e.harness !== "pi" ? "" : e.levels.includes("medium") ? "medium" : e.levels.at(-1) ?? "";
    s.want = e.isDefault ? null : { harness: e.harness, provider: e.provider, id: e.id, name: e.name, levels: e.levels, contextWindow: e.contextWindow, level };
    // At once, so that a message sent while the switch is under way doesn't ask for the last agent's model.
    if (s.pi && !s.want) s.pi.model = undefined;
    showWanted(s);
    if (e.harness !== now.id) return switchAgent(id, e.harness);
    drawBar();
    return picker.refresh();
  }
  newHarness = e.harness;
  localStorage.setItem("ichor_harness", e.harness);
  if (e.harness === "pi") return setModel({ provider: e.provider, id: e.id, name: e.name, levels: e.levels });
  newTeam = newPlan = false;
  const usual = usualLevels()[modelKey(e)];
  setAcpModel(e.isDefault ? null : { harness: e.harness, provider: e.provider, id: e.id, name: e.name, level: e.levels.includes(usual) ? usual : "" });
  drawBar();
  picker.refresh();
}
/** Whether another agent may take over a session. Teams are Pi's, and Pi's own files stay as they are. */
const canSwitch = (id) => { const m = meta(id); return Boolean(m) && !readOnly(id) && !inPi(id) && !m.captain_id && m.is_captain !== 1; };
const switchAgent = guard(async (id, harness) => {
  try { await api(`/api/sessions/${id}/harness`, { method: "POST", body: { harness } }); } catch (err) { session(id).want = null; await loadPi(id); throw err; }
  await loadSessions();
  picker.refresh();
});
/** What is chosen now: `{ harness, key, level }`. */
function chosenModel(p, activeHarness, inChat) {
  if (!inChat && activeHarness !== "pi") {
    const m = newAcpModel?.harness === activeHarness ? newAcpModel : null;
    return { key: catalogKey({ harness: activeHarness, provider: m?.provider ?? activeHarness, id: m?.id ?? "" }), level: m?.level ?? "", name: m?.name };
  }
  return { key: p.model ? `${activeHarness}:${modelKey(p.model)}` : "", level: p.level ?? "", name: p.model?.name ?? p.model?.id };
}
function drawModel(p, activeHarness = "pi", inChat = false) {
  const isPi = activeHarness === "pi";
  const now = chosenModel(p, activeHarness, inChat);
  const levels = isPi && p.levels.length > 1 ? p.levels : [];
  chip("model", {
    sign: harnessIcon(activeHarness),
    text: now.name ?? (isPi ? "Choose a model" : harnessInfo(activeHarness).name),
    more: levels.length || (!isPi && now.level && now.level !== "default") ? picker.levelName(now.level) : !isPi && !now.name ? "default model" : "",
    title: "Model, and how hard it thinks",
    wide: true,
  }, modelMenu(inChat));
}
/** The model picker: what to list, the models, and the details of one. Built once each time it
    opens and then changed in place, so that it can move smoothly and keeps its scroll position. */
function modelMenu(inChat) {
  let shell = null, rail, list, detail, group, rows = [], listed = "", detailed = "", entries = [], shown = [], now, piLevel = "", wait;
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
      ...(inChat && !canSwitch(view.id) ? [] : (harnesses.length ? shownHarnesses(inChat ? meta(view.id)?.harness || "pi" : "") : [harnessInfo("pi")]).map((h) => [h.id, h.available ? h.name : `${h.name} (not installed)`, harnessIcon(h.id), !h.available]))];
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
    const is = JSON.stringify([what, shown.map((e) => [e.key, e.name, e.scanning, favorites.has(e.key)])]);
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
        if (e.isDefault && e.scanning) return [62, 48, 70].map((w) => { const bone = el("div", { className: "mp-bone" }, el("i"), el("i")); bone.style.setProperty("--w", `${w}%`); return bone; });
        const row = el("button", {
          type: "button", className: `mp-row${e.available ? "" : " dim"}`, onclick: () => pick(e), onfocus: () => look(e.key),
          // Waits a moment, so crossing other models on the way to the details doesn't change them.
          onpointerenter: () => { clearTimeout(wait); wait = setTimeout(look, 60, e.key); }, onpointerleave: () => clearTimeout(wait),
          innerHTML: `<span class="mp-mark">${e.harness === "pi" ? picker.BRANDS.pi : vendorOf(e).icon}</span><span class="mp-name">${esc(e.name)}</span>${mpGroupBy === "provider" && e.harness !== "pi" ? `<small>${esc(e.harnessName)}</small>` : ""}${favorites.has(e.key) ? `<span class="mp-fav">${picker.SIGNS.star}</span>` : ""}<span class="mp-tick">${picker.SIGNS.tick}</span>`,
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
        : [picker.BRANDS.pi, "No models yet", "Pi's models show up after your first session with it."];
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
    // Picking another of Pi's models keeps the effort, unless that model was used with one before.
    const level = !e ? "" : e.key === now.key ? now.level : e.levels.includes(last) ? last : e.harness === "pi" ? piLevel : "";
    const is = JSON.stringify([e, favorites.has(e?.key)]);
    if (is === detailed) return slider?.set(level); // only the effort moved, so let it slide
    detailed = is;
    slider = null;
    detail.hidden = !e;
    if (!e) return;
    const fact = (name, value) => el("div", { className: "mp-fact" }, el("span", { textContent: name }), el("b", { textContent: value, title: value }));
    const head = el("div", { className: "mp-about" }, el("span", { className: "mp-mark", innerHTML: e.harness === "pi" ? picker.BRANDS.pi : vendorOf(e).icon }), el("b", { textContent: e.name }));
    const facts = [
      fact("Runs in", e.harnessName),
      ...(e.isDefault ? [] : [e.harness === "pi" ? fact("Provider", e.provider) : fact("Made by", vendorOf(e).name)]),
      ...(e.contextWindow ? [fact("Context", formatContext(e.contextWindow))] : []),
    ];
    const note = !e.available ? e.installHint || "Not installed on this machine."
      : e.scanning ? `Asking ${e.harnessName} which models it has…`
      : e.error ? `Couldn't list its models. ${e.error}`
      : e.isDefault ? `${e.harnessName} picks the model. Look for its models to choose one yourself.` : e.description;
    const setTo = guard(async (lv) => {
      if (e.key !== now.key && (await pickModel(e)) === false) return;
      await setLevel(lv);
    });
    const joins = inChat && e.available && e.harness !== (meta(view.id)?.harness || "pi");
    if (e.levels.length > 1) slider = picker.slider(e.levels, level, setTo);
    const fav = favorites.has(e.key);
    detail.replaceChildren(
      head,
      ...(note ? [el("p", { className: e.error ? "warn" : "", textContent: note })] : []),
      el("div", { className: "mp-facts" }, ...facts),
      ...(joins ? [el("p", { className: "mp-joins", textContent: `Picking it continues this thread in ${e.harnessName}, with what was said so far.` })] : []),
      ...(slider ? [slider.node] : []),
      ...(!e.available ? [] : [e.isDefault
        ? el("button", { type: "button", className: `mp-do${e.scanning ? " spin" : ""}`, disabled: e.scanning || !canWrite(), innerHTML: `${picker.SIGNS.refresh}<span>${e.scanning ? "Looking…" : e.error ? "Try again" : "Look for models"}</span>`, onclick: () => rescan(e.harness) })
        : el("button", { type: "button", className: `mp-do${fav ? " on" : ""}`, innerHTML: `${picker.SIGNS.star}<span>${fav ? "In favorites" : "Add to favorites"}</span>`, onclick: () => toggleFavorite(e.key) })]),
    );
  }
  return () => {
    if (!shell?.isConnected) build();
    const p = (inChat ? session(view.id).pi : fresh()) ?? { model: null, models: [], levels: [], level: "" };
    const harness = inChat ? meta(view.id)?.harness || "pi" : newHarness;
    now = chosenModel(p, harness, inChat);
    piLevel = p.level ?? "";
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
let newTeam = false;
let newPlan = false;
let newHarness = localStorage.getItem("ichor_harness") ?? "pi";
let newMode = localStorage.getItem("ichor_mode") ?? "edit";
if (!Object.hasOwn(MODE, newMode)) newMode = "edit";
const setMode = guard(async (mode) => {
  picker.close();
  if (view.kind === "home") { newMode = mode; localStorage.setItem("ichor_mode", mode); return drawBar(); }
  try { await api(`/api/sessions/${view.id}/mode`, { method: "POST", body: { mode } }); } finally { await loadSessions(); drawBar(); }
});
const setTeam = guard(async (on) => {
  picker.close();
  if (view.kind === "home") { newTeam = on; return drawBar(); }
  await api(`/api/sessions/${view.id}/captain`, { method: "POST", body: { on } });
  await loadSessions();
  drawBar();
});
/** What a new session will use: the models last seen, starting from the ones last used. */
let newChoice = null;
function fresh() {
  if (!newChoice) { try { newChoice = JSON.parse(localStorage.getItem("ichor_models")); } catch {} }
  if (!newChoice?.models?.length || !newChoice.model) return null;
  const levels = levelsOf(newChoice);
  if (levels.length && !levels.includes(newChoice.level)) newChoice.level = levels.includes("medium") ? "medium" : levels.at(-1);
  return { ...newChoice, levels };
}
/** The effort last used with each model, so switching back and forth keeps it. */
const usualLevels = () => { try { return JSON.parse(localStorage.getItem("ichor_levels")) ?? {}; } catch { return {}; } };
const setModel = guard(async (m) => {
  const usual = usualLevels()[modelKey(m)];
  if (view.kind === "home") newChoice = { ...newChoice, model: m, level: m.levels?.includes(usual) ? usual : newChoice.level };
  else {
    const id = view.id;
    localStorage.removeItem(mineKey(id));
    await pi(id, "set_model", { provider: m.provider, modelId: m.id });
    if (m.levels?.includes(usual)) await pi(id, "set_thinking_level", { level: usual });
  }
  drawBar();
  picker.refresh();
});
const setLevel = guard(async (level) => {
  if (view.kind === "home" && newHarness !== "pi") {
    if (!newAcpModel) return;
    setAcpModel({ ...newAcpModel, level });
    localStorage.setItem("ichor_levels", JSON.stringify({ ...usualLevels(), [modelKey(newAcpModel)]: level }));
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
  const p = view.kind === "home" ? newChoice : session(view.id).pi;
  if (view.kind === "chat") await pi(view.id, "set_thinking_level", { level });
  p.level = level;
  localStorage.setItem("ichor_levels", JSON.stringify({ ...usualLevels(), [modelKey(p.model)]: level }));
  drawBar();
  picker.refresh();
});
const makeRoom = guard(async () => {
  const id = view.id;
  if (busy.has(id)) return toast("Wait for Pi to finish first.");
  toast("Summing up the older messages…");
  await pi(id, "compact", {}, 180000);
  toast("Done. Pi remembers the summary.");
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
    const all = [...sc, ...(session(id).pi?.commands ?? []).filter((c) => !seen.has(c.name.toLowerCase()))];
    items = all.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 30)
      .map((c) => ({ label: `/${c.name}`, hint: c.description ?? "", from: 0, text: `/${c.name} ` }));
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
input.onblur = closeMenu;
input.onkeydown = (e) => {
  if (e.isComposing) return;
  if (menu.items.length) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) { e.preventDefault(); menu.at = (menu.at + step + menu.items.length) % menu.items.length; return drawMenu(); }
    if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); return choose(menu.at); }
    if (e.key === "Escape") return closeMenu();
  }
  if (e.key === "Enter" && !e.shiftKey && !matchMedia("(hover:none)").matches) { e.preventDefault(); queueNext = e.altKey; $("composer").requestSubmit(); }
  else if (e.key === "Escape" && view.kind === "chat" && busy.has(view.id)) stop();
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
const imageUrls = new Map();
/** Pictures need the sign-in token, so an <img> can't load them by itself. */
async function showImage(img, id) {
  const name = img.dataset.image;
  img.src = "data:,";
  if (!imageUrls.has(name)) imageUrls.set(name, fetch(`/api/sessions/${id}/images/${name}`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => (r.ok ? r.blob() : Promise.reject(new Error("gone")))).then((b) => URL.createObjectURL(b)));
  try { img.src = await imageUrls.get(name); } catch { imageUrls.delete(name); img.replaceWith("[image no longer here]"); }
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
      const chosenHarness = newHarness || "pi";
      const made = await api("/api/sessions", { method: "POST", body: { cwd, captain: chosenHarness === "pi" && newTeam, mode: newMode, harness: chosenHarness } });
      id = made.id;
      newTeam = false;
      if (chosenHarness === "pi" && newPlan) {
        newPlan = false;
        await pi(id, "set_plan_mode", { on: true }).catch(() => {});
      }
      localStorage.setItem("ichor_folder", made.cwd);
      const p = chosenHarness === "pi" ? fresh() : null;
      const acp = newAcpModel?.harness === chosenHarness ? newAcpModel : null;
      if (p) { body.model = `${p.model.provider}/${p.model.id}`; body.thinking = p.level ?? ""; }
      else if (acp) { body.model = modelKey(acp); body.thinking = acp.level; }
      newFolder = null;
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
    session(id).run = null;
    fit();
    if (from.kind === "home") await loadSessions();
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
  panel = which;
  $("files").hidden = !which;
  $("changes").hidden = which !== "changes";
  $("file-panel").hidden = which !== "files";
  $("threads-panel").hidden = which !== "threads";
  $("artifacts-panel").hidden = which !== "artifacts";
  $("plugin-panel").hidden = !panelPlugin();
  if (!panelPlugin() && which !== "artifacts") { $("plugin-frame").replaceChildren(); document.body.classList.remove("wide"); }
  if (which === "artifacts" && view.kind === "chat") drawArtifacts(view.id);
  if (which === "threads" && view.kind === "chat") drawThreads(view.id);
  for (const b of $("panel-toggles").children) b.setAttribute("aria-expanded", false);
  $("changes-toggle").setAttribute("aria-expanded", which === "changes");
  $("files-toggle").setAttribute("aria-expanded", which === "files");
  $("threads-toggle").setAttribute("aria-expanded", which === "threads");
  $("artifacts-toggle").setAttribute("aria-expanded", which === "artifacts");
}

function drawArtifacts(id) {
  const s = session(id);
  const arts = s.artifacts ?? [];
  const active = arts.find((a) => a.id === s.activeArtifact) ?? arts.at(-1) ?? null;
  s.activeArtifact = active?.id ?? null;
  $("artifact-title").textContent = active ? active.title : "Artifacts";
  $("artifact-save").hidden = !active;
  $("artifact-delete").hidden = !active || !canWrite();
  $("artifact-tabs").replaceChildren(...arts.map((a) => el("button", {
    type: "button",
    className: `art-tab${a.id === active?.id ? " on" : ""}`,
    textContent: a.title,
    onclick: () => { s.activeArtifact = a.id; drawArtifacts(id); },
  })));
  if (!active) {
    $("artifact-body").replaceChildren(el("p", { className: "empty art-empty", textContent: "Ask Pi for a dashboard, chart, diagram, or prototype and it will appear live here." }));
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

function drawThreads(id) {
  const hs = helpersOf(id);
  $("threads-title").textContent = `Threads (${hs.length})`;
  if (!hs.length) {
    $("threads-list").replaceChildren(el("p", { className: "empty art-empty", textContent: "No helper threads yet. Switch to Team mode and give Pi a multi-part task." }));
    return;
  }
  $("threads-list").replaceChildren(...hs.map((h) => {
    const st = busy.has(h.id) ? (needs(h.id) ? "Waiting on you" : "Working…") : h.run_status === "failed" ? "Failed" : "Ready";
    const card = el("div", { className: "thread-card" });
    const head = el("a", { href: `#/s/${h.id}`, className: "thread-go" },
      el("span", { className: dotClass(h.id) }),
      el("strong", { textContent: titleOf(h) }),
      el("span", { className: `thread-st ${mood(h.id)}`, textContent: st }),
    );
    card.append(head);
    if (!busy.has(h.id)) {
      const bring = el("button", {
        type: "button",
        className: "quiet",
        textContent: "Bring changes in",
        onclick: guard(async () => {
          const { files } = await pi(id, "crew_bring_in", { helper: h.id }, 60000);
          toast(files.length ? `Brought in ${files.length} ${files.length === 1 ? "file" : "files"}.` : "Nothing new to bring in.");
          await loadChanges(id);
        }),
      });
      card.append(el("div", { className: "thread-acts" }, bring));
    }
    return card;
  }));
}

$("artifacts-toggle").onclick = () => showPanel(panel === "artifacts" ? null : "artifacts");
$("artifacts-close").onclick = () => showPanel(null);
$("artifact-wide").onclick = () => { const wide = document.body.classList.toggle("wide"); $("artifact-wide").textContent = wide ? "Beside chat" : "Wide"; };
$("threads-toggle").onclick = () => showPanel(panel === "threads" ? null : "threads");
$("threads-close").onclick = () => showPanel(null);
$("dock-artifacts").onclick = () => showPanel(panel === "artifacts" ? null : "artifacts");
$("dock-files").onclick = () => showPanel(panel === "changes" || panel === "files" ? null : ($("changes-toggle").hidden ? "files" : "changes"));
$("dock-panel").onclick = () => {
  if (panel) return showPanel(null);
  if (view.kind !== "chat") return;
  if (session(view.id).artifacts?.length) return showPanel("artifacts");
  if (!$("changes-toggle").hidden) return showPanel("changes");
  if (!$("files-toggle").hidden) return showPanel("files");
};
async function loadChanges(id) {
  const s = session(id);
  if (readOnly(id)) return;
  s.changes = await pi(id, "git_changes");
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
      if (c.type === "toolCall" && c.name === "bring_in_helper") for (const f of session(id).results.get(c.id)?.details?.files ?? []) paths.add(f);
      if (c.type === "toolCall" && ["edit", "write"].includes(c.name) && typeof c.arguments?.path === "string") paths.add(c.arguments.path.replace(/^@/, "").replace(root, "").replace(/^\.\//, ""));
    }
  }
  return paths;
}
const statOf = (f) => (f.status === "conflict" ? "conflict" : f.add === null ? f.status : `<i>+${f.add}</i> <s>−${f.del}</s>`);
function diffHtml(text, path) {
  const lines = text.replace(/\n$/, "").split("\n");
  const start = lines.findIndex((l) => l.startsWith("@@"));
  if (start < 0) return `<div class="h">${esc(lines.find((l) => /^Binary|^old mode|^deleted/.test(l)) ?? "No text changes")}</div>`;
  return diffLines(lines.slice(start), path);
}
function drawChanges() {
  const id = view.id;
  const s = session(id);
  const { branch, files } = s.changes;
  $("branch").textContent = branch || "No branch";
  const touched = touchedBy(id);
  const picked = (f) => isPicked(s, touched, f);
  const rowOf = (f) => {
    const box = el("input", { type: "checkbox", checked: picked(f), disabled: f.status === "conflict", onchange: (e) => { s.picked.set(f.path, e.target.checked); drawCommit(); } });
    box.setAttribute("aria-label", `Commit ${f.path}`);
    const name = el("span", { title: f.path });
    name.append(el("bdi", { textContent: f.path }));
    const found = notesOf(id).filter((n) => n.by && n.path === f.path).length;
    const stat = el("span", { className: "stat", innerHTML: `${found ? `<em>${found} ${found === 1 ? "finding" : "findings"}</em> ` : ""}${statOf(f)}` });
    const node = el("div", { className: "change" }, el("div", {}, box, el("button", { type: "button", className: "open", onclick: guard(() => toggleDiff(node, f)) }, name, stat)));
    node.dataset.path = f.path;
    return node;
  };
  const open = [...$("change-list").querySelectorAll(".change[data-open]")].map((n) => n.dataset.path);
  const mine = files.filter((f) => touched.has(f.path));
  const rest = files.filter((f) => !touched.has(f.path));
  const part = (title, list) => {
    if (!list.length) return [];
    const all = list.every(picked);
    return [el("h3", {}, title, el("button", { type: "button", className: "quiet", textContent: all ? "Select none" : "Select all", onclick: () => { for (const f of list) if (f.status !== "conflict") s.picked.set(f.path, !all); drawChanges(); } })), ...list.map(rowOf)];
  };
  $("change-list").replaceChildren(...part("Edited by Pi here", mine), ...part(mine.length ? "Other changes in this folder" : "Changes in this folder", rest),
    ...(files.length ? [] : [el("p", { className: "empty", textContent: "Everything is committed." })]));
  for (const node of $("change-list").querySelectorAll(".change")) if (open.includes(node.dataset.path)) guard(() => toggleDiff(node, files.find((f) => f.path === node.dataset.path)))();
  const copy = (meta(id)?.captain_id || meta(id)?.parent_id) && ownCopy(id);
  $("changes").classList.toggle("copy", Boolean(copy));
  if (copy) $("branch").textContent = "Its own copy";
  $("bring").hidden = !copy || !files.length;
  $("commit").hidden = copy || !files.length;
  $("open-pr").hidden = copy || !canWrite() || Boolean(meta(id)?.pull_url && !["merged", "closed"].includes(meta(id).pull_status));
  const isPiChanges = (meta(id)?.harness || "pi") === "pi";
  $("review").hidden = !files.length || !isPiChanges;
  $("review").disabled = s.reviewing;
  $("review").textContent = s.reviewing ? "Reviewing…" : "Review";
  $("commit-gen").hidden = !isPiChanges;
  $("verdict").hidden = !s.reviewing && !(s.verdict && files.length);
  $("verdict").innerHTML = s.reviewing ? `${face(`${id}reviewer`, "working")}<span>The reviewer is reading your changes.</span>` : s.verdict ? `${face(`${id}reviewer`, s.verdict.findings.length ? "asking" : "awake")}<span>${esc(s.verdict.summary)}</span>` : "";
  drawNotes();
  if (!$("commit-message").value) $("commit-message").value = titleOf(meta(id));
  drawCommit(touched);
}
function isPicked(s, touched, f) {
  return s.picked.get(f.path) ?? touched.has(f.path);
}
function chosen(touched = touchedBy(view.id)) {
  const s = session(view.id);
  return s.changes.files.filter((f) => f.status !== "conflict" && isPicked(s, touched, f)).map((f) => f.path);
}
function drawCommit(touched) {
  $("bring-go").textContent = busy.has(view.id) ? "Still working" : `Bring into ${folderName(meta(meta(view.id)?.captain_id || meta(view.id)?.parent_id)?.cwd)}`;
  $("bring-go").disabled = busy.has(view.id);
  const n = chosen(touched).length;
  $("commit-go").textContent = busy.has(view.id) ? "Pi is still working" : n ? `Commit ${n} ${n === 1 ? "file" : "files"}` : "Choose files to commit";
  $("commit-go").disabled = !n || busy.has(view.id);
  $("commit-gen").disabled = !n || busy.has(view.id);
}
$("commit-gen").onclick = guard(async () => {
  const id = view.id;
  const paths = chosen();
  if (!paths.length) return toast("Select at least one file first.");
  $("commit-gen").disabled = true;
  const prev = $("commit-gen").textContent;
  $("commit-gen").textContent = "Generating…";
  try {
    const { message } = await pi(id, "git_commit_message", { paths }, 60000);
    if (view.id === id && message) $("commit-message").value = message;
  } finally {
    $("commit-gen").textContent = prev;
    if (view.id === id) drawCommit();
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
  $("notes-go").textContent = `Send ${n} ${n === 1 ? "note" : "notes"} to Pi`;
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
  if (node.dataset.open) { delete node.dataset.open; while (node.children.length > 1) node.lastChild.remove(); return; }
  node.dataset.open = "1";
  const { diff, cut } = await pi(view.id, "git_diff", { path: f.path });
  if (!node.dataset.open || node.children.length > 1) return;
  node.append(el("pre", { className: "diff", innerHTML: diffHtml(diff, f.path) + (cut ? `<div class="h">The rest is too long to show.</div>` : "") }),
    el("button", { type: "button", className: "ask", textContent: "Ask Pi about this file", onclick: () => mention(f.path) }));
  takeNotes(node.querySelector("pre"), f.path, diff);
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
  const captain = meta(id).captain_id || meta(id).parent_id;
  $("bring-go").disabled = true;
  try {
    const files = meta(id).captain_id ? (await pi(captain, "crew_bring_in", { helper: id }, 60000)).files : await api(`/api/sessions/${id}/copy`, { method: "POST" });
    for (const f of files) session(captain).picked.set(f, true);
    toast(files.length ? `Brought in ${files.length} ${files.length === 1 ? "file" : "files"}. Commit them from ${titleOf(meta(captain))}.` : "Nothing new to bring in.");
    await loadChanges(id);
  } finally { if (view.id === id && panel === "changes") drawCommit(); }
});
$("commit").onsubmit = guard(async (e) => {
  e.preventDefault();
  const id = view.id;
  $("commit-go").disabled = true;
  $("commit-go").textContent = "Committing…";
  try {
    const { commit } = await pi(id, "git_commit", { message: $("commit-message").value, paths: chosen() }, 130000);
    session(id).picked.clear();
    $("commit-message").value = "";
    toast(`Committed as ${commit}.`);
    await loadChanges(id);
  } finally { if (view.id === id && panel === "changes") drawCommit(); }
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
  const text = await api(`/api/sessions/${view.id}/file?path=${encodeURIComponent(path)}`, { text: true });
  const isMarkdown = /\.(md|markdown)$/i.test(path);
  $("file-text").hidden = isMarkdown;
  $("file-md").hidden = !isMarkdown;
  const lines = isMarkdown ? [] : codeLines(text.replace(/\n$/, ""), { path });
  $("file-text").className = lines.length < 5000 ? "lines" : "";
  if (lines.length < 5000) $("file-text").innerHTML = lines.map((l) => `<span>${l}\n</span>`).join("");
  else $("file-text").textContent = text;
  $("file-md").innerHTML = isMarkdown ? markdown(text.replace(/^---\n[\s\S]*?\n---\n/, "")) : "";
  $("file-name").textContent = path;
  $("file-view").hidden = false;
  $("file-list").hidden = document.querySelector("#file-panel > .files-head").hidden = true;
}
function closeFile() {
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
  $("hits").innerHTML = hits.map((h, n) => `<a href="${h.href}" role="option" aria-selected="${n === hitAt}">${h.id ? face(h.id, mood(h.id)) : "<span></span>"}<span>${marked(h.title, q)}</span><i>${esc(h.where)}</i>${h.text ? `<small>${marked(h.text, q)}</small>` : ""}</a>`).join("") || `<p>${looking ? "Searching…" : "Nothing found."}</p>`;
  $("hits").children[hitAt]?.scrollIntoView?.({ block: "nearest" });
}
const lookUp = guard(async () => {
  const q = $("query").value.trim();
  const mine = ++asked;
  const low = q.toLowerCase();
  const place = (s) => (s.captain_id ? `helper · ${folderName(s.cwd)}` : folderName(s.cwd));
  const named = sessions.filter((s) => !q || `${titleOf(s)} ${folderName(s.cwd)}`.toLowerCase().includes(low)).slice(0, q ? 12 : 8).map((s) => ({ id: s.id, href: `#/s/${s.id}`, title: titleOf(s), where: place(s) }));
  const places = [{ href: "#/", title: "New session", where: "" }, ...apps.map((a) => ({ href: `#/app/${encodeURIComponent(a.id)}`, title: a.title, where: "App" }))].filter((p) => q && p.title.toLowerCase().includes(low));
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
$("find").onclick = openSearch;
addEventListener("keydown", (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); openSearch(); return; }
  if ($("palette").open || $("dialog").open) return;
  if (mod && !e.shiftKey && !e.altKey && e.key === "\\") { e.preventDefault(); $("dock-panel").click(); return; }
  if ((e.altKey && !mod && e.key.toLowerCase() === "n") || (mod && e.shiftKey && e.key.toLowerCase() === "n")) { e.preventDefault(); location.hash = "#/"; input.focus(); return; }
  if (mod && e.shiftKey && e.key.toLowerCase() === "a" && view.kind === "chat") { e.preventDefault(); showPanel(panel === "artifacts" ? null : "artifacts"); return; }
  if (mod && e.shiftKey && e.key.toLowerCase() === "g" && view.kind === "chat" && !$("changes-toggle").hidden) { e.preventDefault(); showPanel(panel === "changes" ? null : "changes"); }
});

/** The parts of the Settings page: `[address, name, for whom, draw]`, where `draw(box)` fills it. */
const SETTINGS = [
  ["general", "General", () => true, drawGeneral],
  ["look", "Appearance", () => true, drawLook],
  ["agents", "Agents", canWrite, drawAgents],
  ["plugins", "Plugins", () => me.role === "owner", drawPlugins],
  ["devices", "Devices", () => me.role === "owner", drawAccess],
];
const setting = (name, text, control) => el("label", { className: "set-row" }, el("span", {}, el("b", { textContent: name }), el("small", { textContent: text })), control);
const pickOne = (label, list, now, pick) => { const n = el("select", { ariaLabel: label }, ...list.map(([value, textContent]) => el("option", { value, textContent }))); n.value = now; n.onchange = guard(() => pick(n.value)); return n; };
function onOff(label, on, change, disabled = false) {
  const box = el("input", { type: "checkbox", checked: on, disabled, ariaLabel: label });
  box.onchange = guard(async () => { try { await change(box.checked); } catch (err) { box.checked = !box.checked; throw err; } });
  return el("span", { className: "a-switch" }, box, el("i"));
}
function drawSettings() {
  const parts = SETTINGS.filter(([, , allowed]) => allowed());
  const part = parts.find(([id]) => id === view.id) ?? parts[0];
  const box = el("div", { className: "set-box" });
  $("settings-page").firstElementChild.replaceChildren(el("div", { className: "set-in" },
    el("nav", { ariaLabel: "Settings" }, ...parts.map(([id, name]) => { const a = el("a", { href: `#/settings/${id}`, textContent: name }); if (id === part[0]) a.setAttribute("aria-current", "page"); return a; })), box));
  guard(() => part[3](box))();
}
async function drawGeneral(box) {
  const { version } = await api("/api/health");
  box.replaceChildren(
    ...(canWrite() ? [
      setting("Agent for new threads", "You can still pick another one for each thread.", pickOne("Agent for new threads", harnesses.filter((h) => h.available).map((h) => [h.id, h.name]), newHarness, (id) => { newHarness = id; localStorage.setItem("ichor_harness", id); })),
      setting("What agents may do", "For new threads, until you change it there.", pickOne("What agents may do", Object.entries(MODE).map(([id, [name]]) => [id, name]), newMode, (mode) => { newMode = mode; localStorage.setItem("ichor_mode", mode); })),
    ] : []),
    setting("Order of threads", "How the sidebar lists them.", pickOne("Order of threads", [["recent", "Newest first"], ["project", "By project"]], sideBy, (by) => { sideBy = by; localStorage.setItem("ichor_side_by", by); drawSide(); })),
    setting("Notifications", canNotify() ? "When an agent is done or needs you." : "Your browser only allows these on localhost or over HTTPS.", onOff("Notifications", wantsNotes(), async (on) => {
      if (on && (await Notification.requestPermission()) !== "granted") throw new Error("Your browser blocks notifications from Ichor. Allow them in its settings for this site.");
      localStorage.setItem("ichor_notify", on ? "on" : "off");
    }, !canNotify())),
    ...(native ? [setting("Server", "Open the Ichor of another computer.", el("button", { type: "button", textContent: "Switch server", onclick: guard(() => native.home()) }))] : []),
    el("p", { className: "dlg-hint" }, `Ichor ${version}. To get the newest one, run `, el("code", { textContent: "ichor update" }), " on the computer it runs on. The choices here are kept on this device."),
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
    setting("Living blood on Home", "It flows faster while agents work.", onOff("Living blood on Home", bloodFlows(), (on) => localStorage.setItem("ichor_blood", on ? "" : "off"))),
    el("div", { className: "dlg-sec-head" }, el("span", { textContent: "Theme" }), ...(canWrite() ? [el("button", { type: "button", className: "quiet", textContent: "Import from VS Code", onclick: () => importTheme().then(() => view.kind === "settings" && drawSettings()) })] : [])),
    grid);
}
// The Agents page: every agent in a list, and what can be changed of the one that is open beside it.
let agentOpen = "pi";
let redrawAgents = () => {};
async function drawAgents(box) {
  const owner = me.role === "owner";
  const list = el("div", { className: "ag-list" }), side = el("div", { className: "ag-side" });
  box.replaceChildren(el("div", { className: "ag-panes" }, list, side), el("p", { className: "dlg-hint", textContent: "Each agent uses its own sign-in. When one says it isn't signed in, start it once in a terminal." }));
  let configs = owner ? await api("/api/providers") : [];
  const save = async (body) => { const id = await api("/api/providers", { method: "POST", body }); configs = await api("/api/providers"); await loadCatalog(); draw(); return id; };
  const says = (h) => (!h.installed ? "Not installed" : !h.enabled ? "Switched off" : h.scanning ? "Asking for its models…" : h.error ? "Needs a look" : h.id === "pi" ? "Ready" : h.models.length ? `Ready · ${h.models.length} ${h.models.length === 1 ? "model" : "models"}` : "Ready");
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
    if (!shown.some((h) => h.id === agentOpen)) agentOpen = shown[0]?.id ?? "pi";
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
    const about = !h.installed ? h.install_hint : h.error && h.enabled ? h.error : h.id === "pi" ? "Comes with Ichor, and uses the models you signed in to with Pi." : `${says(h)}${rest === null ? "" : ` · ${rest}% of its plan left`}`;
    side.replaceChildren(head,
      el("div", { className: "ag-status" }, el("b", { textContent: "Status" }), el("small", { className: h.installed && h.error && h.enabled ? "bad" : "", textContent: about })),
      ...(owner ? [text(h, "Name", "What Ichor calls it.", c.name || (h.custom ? h.name : ""), h.name, "name")] : []),
      h.has_logs
        ? setting("Usage access", "Ichor counts tokens from its logs for the Usage page. What was counted before stays.", onOff("Usage access", h.usage_access, (on) => save({ id: h.id, usage_access: on }), !owner))
        : setting("Usage access", "Ichor can't read this agent's logs. It still counts what the agent reports in your threads.", el("span", {})),
      ...(!owner ? [] : h.id === "pi" ? [setting("Program", "Pi runs in Ichor's own engine.", el("code", { textContent: "engine/main.mjs" }))] : [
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
  b.append(strip, el("b", { textContent: t ? String(t.theme.name ?? t.id) : "Ichor" }));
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
    form.append(el("h3", { textContent: req.title ?? "Pi has a question" }));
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

$("delete").onclick = () => deleteThread(view.id);
const deleteThread = guard(async (id) => {
  const captain = meta(id).captain_id || meta(id).parent_id;
  const yes = await dialog((form) => form.append(el("h3", { textContent: `Delete “${titleOf(meta(id))}”?` }), el("p", { textContent: meta(id).is_lead ? "Its rules and notes go with it. Its crew stays, as threads of their own." : helpersOf(id).length ? "Its helpers and their copies of the project are deleted too, including work that was not brought in. Files in your project stay as they are." : ownCopy(id) ? "Its copy of the project is deleted too, including work that was not brought in. Files in your project stay as they are." : "Its messages and boards are removed for everyone. Files Pi changed stay as they are." }), row(cancel(), el("button", { value: "ok", className: "primary", textContent: "Delete" }))));
  if (!yes) return;
  await api(`/api/sessions/${id}`, { method: "DELETE" });
  store.delete(id);
  if (view.id === id) location.hash = meta(captain) ? `#/s/${captain}` : "#/";
  else await loadSessions();
});

// ---- Apps -----------------------------------------------------------------------------------

// Apps and panels are written by agents and strangers, so they run in frames of no origin with no network. The only
// way out is this bridge, which is why they never see this device's key.
const BRIDGE = `(()=>{let n=0;const wait=new Map(),subs=[],docs=[];
const call=(op,...args)=>new Promise((ok,no)=>{wait.set(++n,{ok,no});parent.postMessage({ichor:"call",n,op,args},"*")});
addEventListener("message",(e)=>{if(e.source!==parent)return;const m=e.data||{};
if(m.ichor==="change")subs.forEach((f)=>f());
else if(m.ichor==="document")docs.forEach((f)=>f({name:m.name,version:m.version}));
else if(m.ichor==="reply"){const w=wait.get(m.n);wait.delete(m.n);if(w)m.error?w.no(new Error(m.error)):w.ok(m.value)}});
const off=(l,f)=>(l.push(f),()=>{const at=l.indexOf(f);if(at>=0)l.splice(at,1)});
window.ichor={...FACTS,list:(kind)=>call("list",kind),save:(o)=>call("save",o),remove:(id)=>call("remove",id),onChange:(f)=>off(subs,f),
docs:{list:()=>call("docs.list"),read:(name)=>call("docs.read",name),write:(name,text,more)=>call("docs.write",name,text,more),remove:(name)=>call("docs.remove",name),onChange:(f)=>off(docs,f)},
files:{list:()=>call("files.list"),read:(path)=>call("files.read",path)},
attach:(image,text)=>call("attach",image,text),saveToProject:(name,text)=>call("saveToProject",name,text)};})()`;
/** A whole page around a plugin's HTML: sealed, in this theme's colours, with the bridge. */
function sealed(html) {
  const css = getComputedStyle(document.documentElement);
  const vars = ["bg", "fg", "muted", "line", "panel", "accent", "on-accent"].map((v) => `--${v}:${css.getPropertyValue(`--${v}`)}`).join(";");
  const scheme = document.documentElement.style.colorScheme;
  const theme = scheme || (matchMedia("(prefers-color-scheme:dark)").matches ? "dark" : "light");
  const facts = JSON.stringify({ theme, canWrite: canWrite() });
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';script-src 'unsafe-inline';img-src data: blob:;font-src data:;media-src data: blob:;form-action 'none'"><style>:root{color-scheme:${scheme || "light dark"};${vars}}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif}</style><script>${BRIDGE.replace("FACTS", () => facts)}<\/script>${html}`;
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
  frame.setAttribute("sandbox", "allow-scripts");
  frames.set(frame, { plugin: p, session: id });
  frame.srcdoc = sealed(html);
  $("plugin-frame").replaceChildren(frame);
}
$("plugin-close").onclick = () => { showPanel(null); drawHeader(); };
$("plugin-wide").onclick = () => { $("plugin-wide").textContent = document.body.classList.toggle("wide") ? "Narrow" : "Wide"; };

const readObject = (o) => { let data = {}; try { data = JSON.parse(o.data_json); } catch {} return { id: o.id, kind: o.kind, title: o.title, data }; };
/** What apps can ask for. */
const CALLS = {
  list: async (_, kind) => (await api(`/api/objects${kind ? `?kind=${encodeURIComponent(kind)}` : ""}`)).map(readObject),
  save: async (_, o) => readObject(await api("/api/objects", { method: "POST", body: { id: String(o.id ?? ""), kind: String(o.kind), title: String(o.title ?? ""), data_json: JSON.stringify(o.data ?? {}) } })),
  remove: async (_, id) => { await api(`/api/objects/${encodeURIComponent(id)}`, { method: "DELETE" }); return true; },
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
  const reply = (r) => e.source.postMessage({ ichor: "reply", n: m.n, ...r }, "*");
  const own = (calls) => (Object.hasOwn(calls, m.op) ? calls[m.op] : undefined);
  const fn = own(CALLS) ?? (of.session ? own(PANEL_CALLS) : undefined);
  try { reply(fn ? { value: await fn(of, ...(Array.isArray(m.args) ? m.args : [])) } : { error: "Unknown call" }); } catch (err) { reply({ error: err.message }); }
});
matchMedia("(prefers-color-scheme:dark)").addEventListener("change", () => { if (view.kind === "app") openApp(); });

// ---- Plugins: turning them on, adding and removing them ----

const CAN = { "read-files": "Reads files in the session's folder" };
/** What a plugin has and may do, in plain words. */
function contents(p) {
  const some = (l, one, many) => (l?.length ? [`${l.length} ${l.length === 1 ? one : many}: ${l.join(", ")}`] : []);
  return [
    ...(p.app ? ["An app in the sidebar"] : []), ...(p.panel ? ["A panel beside each session"] : []), ...(p.guide ? ["Instructions for Pi"] : []),
    ...some(p.roles, "role for helpers", "roles for helpers"), ...some(p.themes, "theme", "themes"), ...p.needs.map((n) => CAN[n] ?? n),
  ];
}
async function drawPlugins(box) {
  plugins = await api("/api/plugins/all");
  const remove = (p) => {
    const b = el("button", { type: "button", className: "quiet", textContent: "Remove" });
    b.onclick = guard(async () => {
      if (b.textContent === "Remove") { b.textContent = "Sure?"; return; }
      await api(`/api/plugins/${p.id}`, { method: "DELETE" });
      await drawPlugins(box);
    });
    return b;
  };
  box.replaceChildren(el("ul", { className: "access plugins" }, ...plugins.map((p) => {
    const on = el("input", { type: "checkbox", checked: p.enabled, ariaLabel: `Use ${p.title}` });
    on.onchange = guard(async () => { await api(`/api/plugins/${p.id}/enabled`, { method: "POST", body: { on: on.checked } }); });
    return el("li", {}, on, el("div", {}, el("b", { textContent: p.title }), el("small", { textContent: [p.description.replace(/\.$/, ""), p.code && "contains code", p.source && `from ${p.source}`].filter(Boolean).join(" · ") })),
      ...(p.source ? [el("button", { type: "button", className: "quiet", textContent: "Update", onclick: () => { $("dialog").close(""); addPlugin(p.source); } }), remove(p)] : []));
  })), el("button", { type: "button", textContent: "Add a plugin", onclick: () => { $("dialog").close(""); addPlugin(); } }));
}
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
    form.append(el("h3", { textContent: `${old ? "Update" : "Install"} ${found.title}?` }), el("p", { textContent: [found.description, found.version && `Version ${found.version}.`, found.commit && `Commit ${found.commit.slice(0, 10)}.`].filter(Boolean).join(" ") }),
      el("ul", { className: "contains" }, ...contents(found).map((c) => el("li", { textContent: c })), ...(found.code ? [el("li", { className: "danger", textContent: "Contains code that runs with all of your rights on this computer: it can read, change and send anything you can." })] : [])),
      ...(found.code ? [el("label", { className: "tick" }, agree, "I trust whoever made this")] : []),
      row(cancel(), go));
  });
  if (!answer) return;
  await api(`/api/plugin-downloads/${token}/install`, { method: "POST", body: { allow_code: found.code && answer.form.elements.code.checked } });
  toast(`${found.title} is ${old ? "updated" : "installed"}.`);
});

// ---- Routing --------------------------------------------------------------------------------

const route = guard(async () => {
  if (view.kind === "chat") session(view.id).draft = input.value;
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
  view = kind === "s" && id ? { kind: "chat", id } : kind === "app" && id ? { kind: "app", id: decodeURIComponent(id) } : ["automations", "usage"].includes(kind) ? { kind } : kind === "settings" ? { kind, id } : { kind: "home" };
  document.body.classList.remove("nav");
  showPanel(null);
  closeMenu();
  for (const [k, page] of [["home", "home"], ["chat", "chat"], ["app", "app"], ["automations", "automations"], ["usage", "usage-page"], ["settings", "settings-page"]]) $(page).hidden = view.kind !== k;
  drawSide(); drawHeader();
  if (view.kind === "app") return openApp();
  if (view.kind === "automations") return loadAutomations();
  if (view.kind === "usage") return usage.open();
  if (view.kind === "settings") return drawSettings();
  $(view.kind === "home" ? "home-slot" : "chat-slot").append($("composer"));
  input.value = view.kind === "chat" ? session(view.id).draft : "";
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
    if (matchMedia("(hover:hover)").matches) input.focus();
    const waits = session(here).question;
    if (waits && session(here).pi) {
      // Someone may have answered it from another browser.
      const { questions } = await pi(here, "get_state");
      session(here).question = null;
      drawSide(); drawHeader();
      for (const q of questions) askUser(here, q).catch((err) => toast(err.message));
    }
    if (session(here).pi) loadChanges(here).catch((err) => toast(err.message));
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
  let catalogRes = null;
  [sessions, apps, plugins, catalogRes] = await Promise.all([api("/api/sessions"), api("/api/plugins"), api("/api/plugins/all"), api("/api/catalog").catch(() => null)]);
  harnesses = Array.isArray(catalogRes?.harnesses) ? catalogRes.harnesses : await api("/api/harnesses").catch(() => []);
  keepHarness();
  $("offline").dataset.first = "1"; // the stream's first "ready" loads the open session's Pi state
  await route();
  connect();
  delete $("offline").dataset.first;
  scanStale();
  loadLimits().then(() => freshLimits(30)).catch((err) => toast(err.message));
}
start();
