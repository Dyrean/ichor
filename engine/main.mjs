// One Ichor session's agent, on Pi Durable. Speaks JSON lines: commands on stdin, records on stdout.
//
//   node main.mjs --session ID --dir DIR --cwd DIR --after ENTRY [--model PROVIDER/ID] [--context TEXT] [--legacy DIR] [--extension FILE] [--import FILE] [--role captain|helper --name NAME] [--mode ask|edit|full]
//
// `--import` names a session file of Pi's terminal app to copy in before the first message; the file is only read.
// Everything is committed to DIR/ID.sqlite before it is reported. `--after` is the newest transcript entry the server
// already saved, so entries committed while it was down are reported again and nothing is lost between the two.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { getSupportedThinkingLevels } from "@earendil-works/pi-ai/models";
import { CodemodeSandbox } from "@earendil-works/pi-codemode";
import * as pi from "@earendil-works/pi-coding-agent";
import { createRegistry, Harness, UsageDoc } from "@earendil-works/pi-durable";
import { createCodemodeExtension } from "@earendil-works/pi-durable/codemode";
import { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { createToolSearchExtension } from "@earendil-works/pi-durable/tool-search";
import { CodingTools } from "@earendil-works/pi-durable/tools";
import { createCrew } from "./crew.mjs";
import * as git from "./git.mjs";
import { liveEvents, settledEvent } from "./live.mjs";
import { createPermissions, MODES } from "./permissions.mjs";
import { createPiHost } from "./pi-host.mjs";
import { createDocuments } from "./documents.mjs";
import { createArtifacts } from "./artifacts.mjs";
import { createPlanner } from "./plan.mjs";
import { createWidgets } from "./widgets.mjs";
import { loadPlugins } from "./plugins.mjs";
import { createProjectStore, detectSuggestedChecks, runChecks } from "./project.mjs";
import { loadRoles } from "./roles.mjs";
import { createThreads } from "./threads.mjs";
import { createScouts } from "./scouts.mjs";
import { createUndo } from "./undo.mjs";

const { values: args } = parseArgs({
  options: { session: { type: "string" }, dir: { type: "string" }, cwd: { type: "string" }, after: { type: "string", default: "0" }, model: { type: "string" }, context: { type: "string", default: "" }, legacy: { type: "string" }, extension: { type: "string" }, plugins: { type: "string", default: "[]" }, import: { type: "string", default: "" }, role: { type: "string", default: "" }, name: { type: "string", default: "" }, mode: { type: "string", default: "edit" } },
});
const emit = (record) => process.stdout.write(`${JSON.stringify(record)}\n`);

// Extensions print to the console; stdout belongs to the protocol.
console.log = console.info = console.debug = console.error;

mkdirSync(args.dir, { recursive: true });
const file = join(args.dir, `${args.session}.sqlite`);
// Durable allows one process per session file. The lock is the operating system's, so it ends with its process.
const lock = new DatabaseSync(`${file}.lock`, { timeout: 10_000 });
lock.exec("BEGIN EXCLUSIVE");

const isNew = !existsSync(file);
const models = await pi.ModelRuntime.create({});
const hosted = await models.getAvailable();
const registry = createRegistry();
const builtins = [
  CodingTools,
  createCodemodeExtension({ inlineBudget: pi.SettingsManager.create(args.cwd).getSettings().codemode?.inlineBudget, sandbox: new CodemodeSandbox({ memoryLimitBytes: 256 * 1024 * 1024 }) }),
  createToolSearchExtension(),
];
for (const extension of builtins) registry.install(extension);

let piSettings;
const harness = await Harness.open(await openNodeSqliteStorage(file), {
  models,
  registry,
  env: ({ cwd }) => new NodeExecutionEnv({ cwd: cwd ?? args.cwd }),
  settings: () => piSettings && { compaction: piSettings.getCompactionSettings(), retry: piSettings.getRetrySettings() },
  onReport: (r) => console.error(`${r.kind}: ${r.error?.stack ?? r.error}`),
}, context);

// ---- Model choice: this session's, else the last one picked in Ichor, else Pi's own default ----

const prefsFile = join(args.dir, "preferences.json");
const readPrefs = () => { try { return JSON.parse(readFileSync(prefsFile, "utf8")); } catch { return {}; } };
// Renamed into place, since other sessions read it at any time.
const savePrefs = (change) => {
  writeFileSync(`${prefsFile}.${process.pid}`, JSON.stringify({ ...readPrefs(), ...change }));
  renameSync(`${prefsFile}.${process.pid}`, prefsFile);
};
const usable = (ref) => ref && hosted.find((m) => m.provider === ref.provider && (m.id === ref.modelId || m.id === ref.id));
const namedModel = (name) => hosted.find((m) => `${m.provider}/${m.id}` === name || m.id === name);
async function defaultModel() {
  if (args.model) {
    const found = namedModel(args.model);
    if (found) return found;
  }
  const preferred = readPrefs().model;
  const saved = preferred && hosted.find((m) => m.provider === preferred.provider && m.id === preferred.modelId);
  if (saved) return saved;
  const { session } = await pi.createAgentSession({ cwd: args.cwd, modelRuntime: models, sessionManager: pi.SessionManager.inMemory(args.cwd), noTools: "all" });
  return session.model;
}
/** What Pi's terminal app would send the model next for one of its session files, without changing the file. */
function readPiSession(path) {
  const entries = pi.parseSessionEntries(readFileSync(path, "utf8"));
  pi.migrateSessionEntries(entries);
  const { messages, model, thinkingLevel } = pi.buildSessionContext(entries.filter((e) => e.type !== "session"));
  return { model, thinkingLevel, messages: pi.convertToLlm(messages).filter((m) => ["user", "assistant", "toolResult"].includes(m.role)) };
}
const ref = (m) => ({ provider: m.provider, modelId: m.id });

const root = await harness.root(context, { agent: { cwd: args.cwd } });
let agent = await root.agent(context);
const source = args.import ? readPiSession(args.import) : undefined;
if (!usable(agent.model)) {
  const model = usable(source?.model) ?? (await defaultModel());
  await root.configure({ cwd: args.cwd, ...(model && { model: ref(model) }), ...(isNew && { thinkingLevel: source?.thinkingLevel ?? readPrefs().thinking ?? pi.SettingsManager.create(args.cwd).getDefaultThinkingLevel() ?? "medium" }) }, context);
  agent = await root.agent(context);
}
const model = () => agent.model && models.getModel(agent.model.provider, agent.model.modelId);
const configure = async (change) => {
  const before = agent;
  await root.configure(change, context);
  agent = await root.agent(context);
  if (agent.thinkingLevel !== before.thinkingLevel || agent.model?.provider !== before.model?.provider || agent.model?.modelId !== before.model?.modelId) {
    const m = model();
    emit({ type: "agent_changed", model: m && { provider: m.provider, id: m.id, name: m.name }, thinkingLevel: agent.thinkingLevel });
  }
};

// ---- Transcript ----

async function* entriesAfter(id) {
  for (;;) {
    const page = await root.entries({ minEntryId: id + 1, order: "ascending" }, 100, undefined, context);
    if (!page.items.length) return;
    for (const entry of page.items) { yield entry; id = entry.id; }
  }
}
let live = {};
let reported = Number(args.after);
let lastAnswer;
function reportEntry(entry) {
  const message = entry.model?.[0];
  if (message?.role === "assistant") lastAnswer = message;
  if (entry.kind === "pi.compaction") lastAnswer = undefined;
  const shown = entry.kind === "pi.assistant" || entry.kind === "pi.tool-result" || entry.kind === "ichor.injected";
  if (shown) emit({ type: "message_end", entryId: entry.id, message });
}
const contextUsage = () => {
  const window = model()?.contextWindow;
  if (!window) return undefined;
  const tokens = lastAnswer?.usage?.totalTokens || null;
  return { tokens, contextWindow: window, percent: tokens === null ? null : (tokens / window) * 100 };
};

// ---- Pi extensions ----

const questions = new Map();
const failed = (err) => emit({ type: "server_error", message: err.message ?? String(err) });
async function compact(instructions) {
  const id = await root.compact(instructions, context);
  const { outcome } = (await harness.waitForTask(id, context)).state;
  if (outcome.status !== "completed") throw new Error(outcome.error?.message ?? "Couldn't summarise the conversation.");
  if (outcome.result.submissionId === undefined && outcome.result.entryId === undefined) throw new Error("There is nothing to summarise yet.");
}
// ---- Captain and helpers ----

const plugins = loadPlugins(JSON.parse(args.plugins));
if (plugins.refused.length) emit({ type: "held_back", titles: plugins.refused });
const roles = loadRoles(args.cwd, undefined, plugins.roleDirs);
const crew = createCrew({
  roles,
  session: args.session, cwd: args.cwd, root: join(dirname(args.dir), "worktrees"),
  choice: () => ({ model: agent.model ? `${agent.model.provider}/${agent.model.modelId}` : "", thinking: agent.thinkingLevel }),
});
if (args.role === "captain") registry.install(crew.extension);
const documents = createDocuments({ session: args.session, helper: args.role === "helper", panels: plugins.panels, guides: plugins.guides });
const artifacts = createArtifacts({ emit, keep: (data) => note("ichor.artifact", data) });
const widgets = createWidgets();
// Helpers of a team have their lead. Without these tools Pi still works, so a server that doesn't answer is no reason to stop.
const threads = args.role === "helper" ? undefined : await createThreads({ session: args.session }).catch((err) => void console.error(`no thread tools: ${err.message}`));
const project = createProjectStore({ rootDir: dirname(args.dir), cwd: args.cwd, emit });
const planner = createPlanner({ emit, keep: (data) => note("ichor.plan", data) });
const scouting = createScouts({
  cwd: args.cwd, harness: () => harness, context, roles, crew: [crew.extension, ...(threads ? [threads.extension] : []), documents, artifacts.extension, widgets, planner.extension], emit,
  lookTools: CodingTools.tools.filter((t) => t.name === "read" || t.name === "bash"),
  own: () => ({ model: agent.model, thinkingLevel: agent.thinkingLevel }),
  modelFor: (name) => { const m = namedModel(name); return m && ref(m); },
  roleModel: (name) => { const cfg = project.get(); return name.toLowerCase() === "reviewer" ? cfg.reviewModel : cfg.scoutModel; },
  keep: (kind, data, requestId) => root.submit({ type: "write", entry: { kind, data }, requestId }, context),
});
registry.install(scouting.scouts);
registry.install(documents);
registry.install(artifacts.extension);
registry.install(widgets);
if (threads) registry.install(threads.extension);
registry.install(project.memoryExtension);
if (args.role !== "helper") registry.install(planner.extension);
registry.install(scouting.reviewer);
// Reports are the reviewer's to write.
await root.configure({ extensions: { remove: [scouting.reviewer] } }, context);
let lastReview;
let lastChecks = null;
let checkAttempts = 0;
let turnTouched = false;
const READ_ONLY_TOOLS = new Set(["read", "ls", "grep", "find", "tool_search", "scout", "list_helpers", "review_helper", "list_documents", "read_document", "propose_plan", "update_plan_step", "render_widget"]);
/** Whether a tool may change files, after which the project's checks have to run. */
const touches = (name) => (threads?.kind(name) ? threads.kind(name) === "change" : !READ_ONLY_TOOLS.has(name));
const MAX_CHECK_RETRIES = 3;
async function sessionCost() {
  const usage = await harness.snapshot(UsageDoc, root.id, context);
  return Object.values(usage?.models ?? {}).concat(Object.values(usage?.tools ?? {})).reduce((sum, u) => sum + (u.cost?.total ?? 0), 0);
}
/** What this session used so far, for the server to keep. */
async function reportUsage() {
  const state = await harness.snapshot(UsageDoc, root.id, context);
  const all = Object.values(state?.models ?? {}).concat(Object.values(state?.tools ?? {}));
  if (!all.length) return;
  const sum = (count) => Math.round(all.reduce((n, u) => n + (count(u) ?? 0), 0));
  const now = contextUsage();
  emit({ type: "usage", total: sum((u) => u.totalTokens), input: sum((u) => u.input), output: sum((u) => u.output), cached: sum((u) => u.cacheRead), cost_micros: sum((u) => (u.cost?.total ?? 0) * 1e6), used: now?.tokens ?? -1, size: now?.contextWindow ?? 0 });
}
const HELPER = `You are ${args.name}, a helper doing one part of a larger job for a Captain.
- Do exactly the task you were given. If something outside it needs changing, say so in your report instead.
- Your folder may be your own copy of the project: work only inside it, and don't commit, push or switch branches. Ignored files such as .env aren't in a copy.
- End with a short report: what you changed, what you checked and how it went, and anything left open. The Captain sees only that report and your changes.`;

// A helper's model is its Captain's choice, not the person's new favourite.
const remember = (change) => { if (args.role !== "helper") savePrefs(change); };
const setModel = async (m) => {
  const levels = getSupportedThinkingLevels(m);
  const level = levels.includes(agent.thinkingLevel) ? agent.thinkingLevel : levels.includes("medium") ? "medium" : levels.at(-1);
  await configure({ model: ref(m), thinkingLevel: level });
  remember({ model: ref(m) });
};
const setThinking = async (level) => { await configure({ thinkingLevel: level }); remember({ thinking: level }); };
const host = await createPiHost({
  cwd: args.cwd, models, registry, builtinTools: builtins.flatMap((e) => e.tools), workspaceContext: args.role === "helper" ? HELPER : args.context, extensions: [args.extension, ...plugins.extensions].filter(Boolean),
  host: {
    emit,
    ask: (request) => new Promise((resolve) => {
      const id = crypto.randomUUID();
      questions.set(id, { request: { id, ...request }, resolve });
      emit({ type: "extension_ui_request", id, ...request });
    }),
    submit: (text, whenBusy) => root.submit({ type: "input", content: text, whenBusy, entry: { kind: "ichor.injected" } }, context).catch(failed),
    write: (entry) => root.submit({ type: "write", entry }, context).catch(failed),
    idle: () => !live.run,
    waitForIdle: () => root.waitForIdle(context),
    abort: () => { root.abort(context).catch(failed); },
    compact, contextUsage, model, setModel,
    thinking: () => agent.thinkingLevel,
    setThinking: (level) => { configure({ thinkingLevel: level }).catch(failed); },
    setHidden: (tools) => configure({ modelTools: tools.length ? { remove: tools } : null }).catch(failed),
  },
});
piSettings = host.settings;
// Extensions have read it by now. Left there, a simple `env` would print this person's key into the conversation.
delete process.env.ICHOR_TOKEN;

// ---- Permissions ----

const permissions = createPermissions({
  cwd: args.cwd, mode: args.mode, readOnly: (name) => host.readOnly(name) || threads?.kind(name) === "free", emit,
  remember: (rules) => root.submit({ type: "write", entry: { kind: "ichor.allowed", data: { rules } } }, context),
  signal: (...a) => harness.signal(...a, context),
  looksOnly: (conversation) => conversation !== root.id,
  onLook: (conversation, call) => scouting.progress(conversation, call.name === "bash" ? call.arguments.command.replace(/^export GIT_EDITOR=.*\n/, "").split("\n")[0] : `${call.name} ${call.arguments.path ?? ""}`),
});

// ---- Undo: messages the model no longer sees, and files as they were around each run ----

const undo = createUndo({ cwd: args.cwd, store: join(dirname(args.dir), "undo", args.session) });
const left = new Set(); // entries taken back
let lastUndo = null; // the newest undo or redo, while nothing was sent after it
function trackUndo(entry) {
  if (entry.kind === "ichor.undo") {
    for (const e of entry.edits) left.add(e.target);
    lastUndo = { type: "undone", undoId: entry.id, requestId: entry.data.requestId, at: entry.data.at, entry };
  } else if (entry.kind === "ichor.redo") {
    for (const e of entry.edits) left.delete(e.target);
    lastUndo = { type: "redone", undoId: entry.data.undoId };
  } else if (entry.kind === "pi.user") lastUndo = null;
}
const undoEvent = () => { const { entry, ...event } = lastUndo; return event; };
const remembered = async () => undo.take().catch((err) => { console.error(`files not remembered: ${err.message}`); });
const note = (kind, data) => root.submit({ type: "write", entry: { kind, data } }, context);

const SAID = new Set(["pi.user", "pi.assistant", "pi.tool-result", "ichor.injected", "ichor.message"]);
/** Everything from the message sent as `requestId` on: the entries to take back and the runs that made them. */
async function since(requestId) {
  if (live.run) throw new Error("Pi is still working. Stop it first.");
  await settling;
  const sent = await harness.commit((tx) => tx.submissionByRequest(root.id, requestId), context);
  if (!sent?.entry) throw new Error("This message can't be undone.");
  if (left.has(sent.entry)) throw new Error("This message was already undone.");
  const runs = [];
  const before = (await root.entries({ maxEntryId: sent.entry - 1 }, 5, undefined, context)).items.find((e) => e.kind === "ichor.before" || e.kind === "pi.user");
  if (before?.kind === "ichor.before") runs.push({ before: before.data.tree });
  const entries = [];
  for await (const e of entriesAfter(sent.entry - 1)) {
    if (e.kind === "pi.compaction" || e.kind === "pi.reset") throw new Error("The conversation was summarised after this message, so it can't be undone.");
    if (e.kind === "ichor.before") runs.push({ before: e.data.tree });
    if (e.kind === "ichor.after" && runs.length) runs.at(-1).after = e.data.tree;
    if (SAID.has(e.kind) && !left.has(e.id)) entries.push(e);
  }
  return { entries, runs };
}
async function takeBack({ requestId, files }) {
  const { entries, runs } = await since(requestId);
  const plan = files && runs.length ? await undo.plan(runs) : undefined;
  // Files first: if this is cut off, undoing again finishes the job.
  if (plan) await undo.restore(plan.files);
  const entry = await root.commit((tx) => tx.appendEntry(root.id, {
    kind: "ichor.undo",
    data: { requestId, at: new Date().toISOString(), ...(plan && { now: plan.now, paths: plan.files.map((f) => f.path) }) },
    edits: entries.map((e) => ({ target: e.id, action: "omit" })),
  }), context);
  trackUndo(entry);
  await findLastAnswer();
  emit(undoEvent());
}
async function putBack() {
  if (lastUndo?.type !== "undone") throw new Error("There is nothing to put back.");
  if (live.run) throw new Error("Pi is still working. Stop it first.");
  const { id: undoId, data, edits } = lastUndo.entry;
  if (data.now) await undo.restore(data.paths.map((path) => ({ path, tree: data.now })));
  const targets = new Set(edits.map((e) => e.target));
  const again = [];
  for await (const e of entriesAfter(edits[0].target - 1)) if (targets.has(e.id)) again.push({ target: e.id, action: "replace", messages: e.model ?? [] });
  trackUndo(await root.commit((tx) => tx.appendEntry(root.id, { kind: "ichor.redo", data: { undoId }, edits: again }), context));
  await findLastAnswer();
  emit(undoEvent());
}
async function findLastAnswer() {
  lastAnswer = undefined;
  for (const e of (await root.entries({}, 100, undefined, context)).items) if (e.kind === "pi.assistant" && !left.has(e.id)) { lastAnswer = e.model[0]; return; }
}
let settling = Promise.resolve();

for await (const entry of entriesAfter(0)) {
  host.replay(entry);
  trackUndo(entry);
  planner.replay(entry);
  artifacts.replay(entry);
  if (entry.kind === "ichor.allowed") permissions.allow(entry.data.rules);
  if (entry.kind === "ichor.review") lastReview = entry.data;
  if (entry.id > reported) reportEntry(entry);
  else if (entry.kind === "pi.assistant") lastAnswer = entry.model[0];
  reported = Math.max(reported, entry.id);
}
// Copied when the first message arrives, so work done in the terminal until then is included.
let imported = !args.import || reported > 0;
async function importPiSession() {
  if (imported) return;
  const { messages } = readPiSession(args.import);
  // One commit: the whole conversation is there, or none of it.
  await root.commit(async (tx) => {
    for (const message of messages) await tx.appendEntry(root.id, { kind: "ichor.imported", model: [message] });
  }, context);
  imported = true;
}
// What was said before Pi joined: in the session this one was forked from, or here with another agent.
const seedFile = join(args.dir, `${args.session}.seed.json`);
if (existsSync(seedFile)) {
  try {
    const said = JSON.parse(readFileSync(seedFile, "utf8")).join("\n\n").slice(-60_000);
    const content = `${isNew ? "This conversation so far, some of it with another agent" : "Since your last answer, this conversation went on with another agent"}:\n\n${said}`;
    await root.submit({ type: "write", entry: { kind: "ichor.forked", model: [{ role: "user", content, timestamp: Date.now() }] } }, context);
    unlinkSync(seedFile);
  } catch (err) {
    console.error(`could not read what was said before: ${err.message}`);
  }
}
// A session from before Durable: give the model what was said, since only its text carries over.
if (isNew && args.legacy && existsSync(args.legacy)) {
  const old = readdirSync(args.legacy).find((f) => f.endsWith(`_${args.session}.jsonl`));
  if (old) {
    const said = pi.SessionManager.open(join(args.legacy, old)).buildSessionContext().messages
      .filter((m) => m.role === "user" || m.role === "assistant")
      .map((m) => [m.role, typeof m.content === "string" ? m.content : m.content.filter((c) => c.type === "text").map((c) => c.text).join("\n")])
      .filter(([, text]) => text.trim()).map(([role, text]) => `${role}: ${text}`).join("\n\n");
    if (said) await root.submit({ type: "write", entry: { kind: "ichor.history", model: [{ role: "user", content: `Earlier in this conversation:\n\n${said.slice(-60_000)}`, timestamp: Date.now() }] } }, context);
  }
}
await findLastAnswer();
await host.start(isNew ? "new" : "resume");
// Last, so it judges what will really run, after extensions had their say.
registry.install(permissions.extension());
if (lastUndo) emit(undoEvent()); // the server may have stopped before it noted this

// ---- Reporting: entries first, then live state, so a finished message never flickers ----

const watch = await root.watch(context);
/** What a tool call is about, in one short line, for people looking at another session. */
function toolDetail(callId) {
  const args = lastAnswer?.content.find((c) => c.type === "toolCall" && c.id === callId)?.arguments ?? {};
  const text = args.path ?? args.command ?? args.pattern ?? Object.values(args).find((v) => typeof v === "string") ?? "";
  return text.split("\n").find((l) => l.trim())?.trim().slice(0, 160) ?? "";
}
async function report(view) {
  for await (const entry of entriesAfter(reported)) { reported = entry.id; host.replay(entry); planner.replay(entry); artifacts.replay(entry); reportEntry(entry); if (entry.kind === "pi.user") lastUndo = null; if (entry.kind === "ichor.review") lastReview = entry.data; }
  const next = view.docs["pi.live"] ?? {};
  const before = live;
  live = next;
  for (const event of liveEvents(before, next)) {
    if (event.type === "tool_execution_start" && touches(event.toolName)) turnTouched = true;
    emit(event.type === "tool_execution_start" ? { ...event, detail: toolDetail(event.toolCallId) } : event);
  }
  if (next.run && !before.run) await host.emit({ type: "agent_start" });
  if (!next.run && before.run) {
    permissions.clear();
    settling = remembered().then((tree) => tree && note("ichor.after", { tree }));
    await settling;
    const settled = settledEvent(next);
    const cfg = project.get();
    const awaitingPlanApproval = planner.state().plan?.status === "draft";
    const shouldCheck = turnTouched && !settled.aborted && !settled.error && !awaitingPlanApproval && args.role !== "helper" && cfg.checks.length;
    turnTouched = false;
    if (shouldCheck) {
      const checkRes = await runChecks(args.cwd, cfg.checks, (ev) => { lastChecks = ev; emit({ type: "checks_state", ...ev }); });
      if (!checkRes.ok && checkAttempts < MAX_CHECK_RETRIES) {
        const overBudget = cfg.budgetUsd > 0 && (await sessionCost()) >= cfg.budgetUsd;
        if (!overBudget) {
          checkAttempts += 1;
          const failedText = checkRes.results
            .filter((r) => !r.ok)
            .map((r) => `Check "${r.name}" (\`${r.command}\`) failed with exit code ${r.code}:\n\`\`\`\n${r.output || "(no output)"}\n\`\`\``)
            .join("\n\n");
          await root.submit({
            type: "input",
            content: `Project checks failed (attempt ${checkAttempts}/${MAX_CHECK_RETRIES}). Fix the issues so all checks pass:\n\n${failedText}`,
            whenBusy: "steer",
          }, context);
          return;
        }
      }
    }
    await host.emit({ type: "agent_end", messages: lastAnswer ? [lastAnswer] : [] });
    await host.emit({ type: "agent_settled", aborted: settled.aborted });
    await reportUsage();
    emit(settled);
  }
}
await report(watch.value);
await reportUsage(); // sessions from before the server kept it
watch.start((call) => (call.kind === "value" ? report(call.value).catch(failed) : undefined));
harness.resume();

// ---- Commands ----

// `resumed` marks a prompt the server sends again after a restart, because its run hadn't ended. Durable knows it by
// its `requestId`, so it is never submitted twice.
async function prompt({ message, images = [], prefix = "", model: choice, thinking, requestId, resumed }) {
  requestId ||= undefined;
  const earlier = requestId && (await harness.commit((tx) => tx.submissionByRequest(root.id, requestId), context));
  // Sent again after a restart, and already part of a run that is still going.
  if (earlier && live.run) return { disposition: "started" };
  if (earlier?.status === "done" || earlier?.status === "unanswered") {
    const { aborted, error } = settledEvent(earlier.status === "done" ? undefined : live);
    return { disposition: "finished", aborted, error };
  }
  if (earlier) return { disposition: "started" };
  await importPiSession();
  if (!live.run) {
    const budget = project.get().budgetUsd;
    if (budget > 0) {
      const spent = await sessionCost();
      if (spent >= budget) throw new Error(`Session spending limit ($${budget.toFixed(2)}) reached ($${spent.toFixed(2)} spent). Raise or clear the limit in Project settings to continue.`);
    }
    checkAttempts = 0;
    turnTouched = false;
    const before = model();
    const chosen = (choice && hosted.find((m) => `${m.provider}/${m.id}` === choice)) || before || (await defaultModel());
    if (chosen && (chosen.provider !== before?.provider || chosen.id !== before?.id)) await setModel(chosen);
    if (thinking && getSupportedThinkingLevels(model()).includes(thinking)) await setThinking(thinking);
  }
  // Expand project prompt shortcuts (e.g. `/audit extra context`) before Pi's slash-command check.
  const shortcutMatch = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(message.trim());
  if (shortcutMatch) {
    const sc = (project.get().shortcuts ?? []).find((s) => s.name.toLowerCase() === shortcutMatch[1].toLowerCase());
    if (sc) {
      const extra = shortcutMatch[2]?.trim();
      message = extra ? `${sc.prompt}\n\n${extra}` : sc.prompt;
    }
  }
  if (host.isCommand(message)) {
    // A command may have done half its work, so it is not run a second time.
    if (resumed) return live.run ? { disposition: "started" } : { disposition: "finished", error: "Ichor restarted while this command was running." };
    emit({ type: "command_start", message });
    await host.runCommand(message);
    return { disposition: live.run ? "started" : "handled" };
  }
  const busy = live.run !== undefined;
  const text = await host.prepare(message, busy);
  if (text === undefined) return { disposition: live.run ? "started" : "handled" };
  if (!busy) {
    await configure({ instructions: host.instructions() || null });
    await settling;
    const tree = await remembered();
    if (tree) await note("ichor.before", { tree });
  }
  const content = images.length
    ? [{ type: "text", text: prefix + text }, ...images.map((path) => ({ type: "image", data: readFileSync(path).toString("base64"), mimeType: `image/${path.split(".").pop().replace("jpg", "jpeg")}` }))]
    : prefix + text;
  await root.submit({ type: "input", content, whenBusy: "steer", requestId }, context);
  return { disposition: busy ? "queued" : "started" };
}

const commands = {
  prompt,
  abort: () => root.abort(context).then(() => undefined),
  compact: ({ customInstructions }) => compact(customInstructions),
  get_state: () => ({ model: model(), thinkingLevel: agent.thinkingLevel, questions: [...questions.values()].map((q) => q.request), permissions: permissions.requests(), canRedo: lastUndo?.type === "undone", review: lastReview, reviewing: scouting.reviewing(), project: project.get(), plan: planner.state(), checks: lastChecks, artifacts: artifacts.list() }),
  get_project_settings: () => ({ ...project.get(), suggestedChecks: detectSuggestedChecks(args.cwd) }),
  set_project_settings: ({ checks, memory, shortcuts, scoutModel, reviewModel, budgetUsd }) => project.save({
    ...(checks !== undefined && { checks }),
    ...(memory !== undefined && { memory }),
    ...(shortcuts !== undefined && { shortcuts }),
    ...(scoutModel !== undefined && { scoutModel }),
    ...(reviewModel !== undefined && { reviewModel }),
    ...(budgetUsd !== undefined && { budgetUsd }),
  }),
  async run_checks() {
    const cfg = project.get();
    if (!cfg.checks.length) {
      lastChecks = { status: "passed", results: [] };
      emit({ type: "checks_state", ...lastChecks });
      return lastChecks;
    }
    return runChecks(args.cwd, cfg.checks, (ev) => { lastChecks = ev; emit({ type: "checks_state", ...ev }); });
  },
  set_plan_mode: ({ on }) => planner.setMode(on),
  update_plan: ({ plan }) => planner.setPlan(plan),
  delete_artifact: ({ artifactId, id }) => artifacts.remove(artifactId ?? id),
  async approve_plan({ plan }) {
    const next = await planner.approve(plan);
    if (!live.run) {
      checkAttempts = 0;
      await configure({ instructions: host.instructions() || null });
      await root.submit({
        type: "input",
        content: `Plan "${next.plan.title}" is approved. Carry out the steps in order and call update_plan_step as you start and finish each step.`,
        whenBusy: "steer",
      }, context);
    }
    return next;
  },
  review: () => scouting.review(),
  answer_permission: ({ permissionId, id, ...rest }) => permissions.answer({ id: permissionId ?? id, ...rest }),
  set_mode({ mode }) {
    if (!MODES.includes(mode)) throw new Error(`Unknown mode: ${mode}`);
    permissions.setMode(mode);
    registry.install(permissions.extension()); // wakes calls that wait, so the new mode decides about them
  },
  async undo_preview({ requestId }) {
    const { runs } = await since(requestId);
    const known = runs.length > 0 && (await undo.available());
    return { known, files: known ? (await undo.plan(runs)).files.map(({ path, edited }) => ({ path, edited })) : [] };
  },
  undo: takeBack,
  redo: putBack,
  set_captain({ on }) { on ? registry.install(crew.extension) : registry.uninstall(crew.extension); },
  crew_bring_in: async ({ helper }) => ({ files: (await crew.bring(helper)).files }),
  git_changes: () => git.changes(args.cwd),
  git_diff: ({ path }) => git.diff(args.cwd, path),
  git_commit: ({ message, paths }) => git.commit(args.cwd, message, paths),
  async git_commit_message({ paths = [] }) {
    const m = model();
    if (!m) throw new Error("No model selected to generate a commit message.");
    const picked = Array.isArray(paths) && paths.length ? paths : (await git.changes(args.cwd)).files.map((f) => f.path);
    if (!picked.length) throw new Error("Select at least one changed file first.");
    let combined = "";
    for (const p of picked) {
      if (combined.length >= 16_000) break;
      try {
        const d = (await git.diff(args.cwd, p)).diff || "";
        combined += `\n--- ${p} ---\n${d.slice(0, 4000)}\n`;
      } catch {}
    }
    const res = await models.completeSimple(m, {
      systemPrompt: "Write a concise, clear git commit message for the given diff. Use a single crisp subject line (<= 72 chars, imperative mood). Add a blank line and 2-3 short bullet points only if the diff spans multiple distinct changes. Output ONLY the commit message, with no markdown fences or extra commentary.",
      messages: [{ role: "user", content: `Files (${picked.length}): ${picked.join(", ")}\n${combined.slice(0, 16_000)}`, timestamp: Date.now() }],
    });
    const text = (res?.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("").trim().replace(/^```[^\n]*\n?|\n?```$/g, "").trim();
    if (!text) throw new Error("Model returned an empty commit message.");
    return { message: text };
  },
  get_available_models: () => ({ models: hosted.map((m) => ({ provider: m.provider, id: m.id, name: m.name, contextWindow: m.contextWindow ?? 0, levels: getSupportedThinkingLevels(m) })) }),
  get_commands: () => ({
    commands: [
      ...(project.get().shortcuts ?? []).map((s) => ({ name: s.name, description: s.prompt.slice(0, 90), shortcut: true })),
      ...host.commands(),
    ],
  }),
  async set_model({ provider, modelId }) {
    const found = hosted.find((m) => m.provider === provider && m.id === modelId);
    if (!found) throw new Error(`Model not available: ${provider}/${modelId}`);
    await setModel(found);
    return { provider, id: modelId, name: found.name };
  },
  set_thinking_level: ({ level }) => setThinking(level),
  async get_session_stats() {
    const cost = await sessionCost();
    return { contextUsage: contextUsage(), cost, budgetUsd: project.get().budgetUsd };
  },
};

async function handle(line) {
  const command = JSON.parse(line);
  if (command.type === "extension_ui_response") {
    questions.get(command.id)?.resolve(command.cancelled ? undefined : command);
    questions.delete(command.id);
    return;
  }
  const reply = { type: "response", id: command.id, command: command.type };
  try {
    if (!Object.hasOwn(commands, command.type)) throw new Error(`Unknown command: ${command.type}`);
    emit({ ...reply, success: true, data: await commands[command.type](command) });
  } catch (err) {
    // A message that fails while Pi works must not look like the end of the run it was meant to steer.
    if (command.type === "prompt" && live.run) {
      emit({ type: "command_output", level: "error", message: err.message ?? String(err) });
      return emit({ ...reply, success: true, data: { disposition: "started" } });
    }
    emit({ ...reply, success: false, error: err.message ?? String(err) });
  }
}

let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  // Closing leaves unfinished work pending; the next process continues it.
  setTimeout(() => process.exit(0), 3000);
  await Promise.allSettled([harness.close(context), host.stop()]);
  process.exit(0);
}
process.on("SIGTERM", close);
process.on("SIGHUP", close);
process.stdin.on("end", close);
process.stdout.on("error", close);

let rest = "";
process.stdin.setEncoding("utf8").on("data", (chunk) => {
  const lines = (rest + chunk).split("\n");
  rest = lines.pop();
  for (const line of lines) if (line.trim()) handle(line).catch(failed);
});
