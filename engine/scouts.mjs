// Scouts and the reviewer: short-lived agents inside a session's own Pi Durable file. They can only look; the
// permission gate refuses everything else in any conversation but the session's own.
import { arr, int, obj, opt, str } from "@earendil-works/pi-schema";
import { AssistantEntry, defineExtension, defineTool, section, UsageDoc } from "@earendil-works/pi-durable";
import { changes, diff } from "./git.mjs";
import { lenderOf } from "./lent.mjs";

const MAX_DIFF = 150_000;
const MAX_TURNS = 40;

/** Adds up nested counters, such as token usage. */
export function addUp(all) {
  const sum = {};
  for (const one of all) {
    for (const [k, v] of Object.entries(one ?? {})) {
      if (typeof v === "number") sum[k] = (sum[k] ?? 0) + v;
      else if (v && typeof v === "object") sum[k] = addUp([sum[k], v]);
      else sum[k] ??= v;
    }
  }
  return sum;
}

/**
 * `harness()` is the open Harness, `lookTools` the tools these agents get, `modelFor(name)` turns "provider/id" into a
 * model reference, `own()` is the session's own model and thinking level, and `keep(kind, data, requestId)` writes a record to the session.
 */
export function createScouts({ cwd, harness, context, roles, lookTools, modelFor, roleModel, own, crew, emit, keep }) {
  const progress = new Map(); // conversation id -> shows a line under the call that started it
  const agentOf = (role, tools) => {
    const override = roleModel?.(role.name);
    const wanted = override || role.model;
    return {
      extensions: { remove: [scouts, ...crew] },
      tools, modelTools: null, instructions: role.prompt, cwd, maxTurns: MAX_TURNS,
      model: (wanted && lenderOf(own().model) === undefined && modelFor(wanted)) || own().model,
      thinkingLevel: role.thinking ?? own().thinkingLevel,
    };
  };
  const pick = (name) => {
    const role = roles.get(name.toLowerCase());
    if (!role) throw new Error(`No role called ${name}. There are: ${[...roles.keys()].join(", ")}.`);
    return role;
  };

  const scout = defineTool({
    name: "scout",
    description: "Send a scout to answer one question about the code or its history. It searches and reads by itself, can't change anything, and returns only its answer, which keeps this conversation short. Send several at once for separate questions.",
    parameters: obj({
      task: str({ description: "The question, with everything the scout needs to know. It sees nothing of this conversation." }),
      role: opt(str({ description: "A role to use instead of scout" })),
    }),
    replay: "safe",
    execute: async (args, api, ctx) => {
      const role = pick(args.role || "scout");
      const child = await api.commit(async (tx) => {
        // A call repeated after a restart finds the scout it already sent.
        const sent = (await tx.scanConversations({ ownerTaskId: api.taskId }, 1)).items[0];
        return sent?.id ?? (await tx.createConversation({ ownership: { kind: "task", taskId: api.taskId }, agent: agentOf(role, lookTools) })).id;
      }, ctx);
      progress.set(child, (line) => api.output(`${line}\n`));
      try {
        const conversation = await api.conversation(child, ctx);
        const settled = await (await conversation.submit({ type: "input", content: args.task, requestId: `scout:${api.taskId}` }, ctx)).wait(ctx);
        const usage = await harness().snapshot(UsageDoc, child, context);
        const spent = Object.values(usage?.models ?? {});
        const answer = settled.status === "done" ? await harness().commit((tx) => tx.entry(AssistantEntry, settled.answer), context) : undefined;
        const text = (answer?.model?.[0].content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("\n").trim();
        return {
          output: [{ type: "text", text: text || `The scout came back without an answer (${settled.reason ?? "it said nothing"}).` }],
          isError: !text,
          ...(spent.length && { usage: addUp(spent) }),
        };
      } finally { progress.delete(child); }
    },
  });

  const scouts = defineExtension({
    name: "scouts",
    tools: [scout],
    sections: [section("roles", () => `Roles for scouts and helpers:\n${[...roles.values()].map((r) => `- ${r.name}: ${r.description}${r.looksOnly ? " (only looks)" : ""}`).join("\n")}`)],
  });

  const report = defineTool({
    name: "report_findings",
    description: "Hand in the review. Call it exactly once, at the end, also when you found nothing.",
    parameters: obj({
      summary: str({ description: "One or two sentences: is this good to commit?" }),
      findings: arr(obj({
        path: str({ description: "The file, as named in the diff" }),
        line: int({ description: "The line in the new version" }),
        severity: str({ description: "high, medium or low" }),
        problem: str({ description: "What goes wrong and when, in plain words" }),
      })),
    }),
    replay: "safe",
    execute: async (args, api) => {
      const data = { id: api.taskId, summary: args.summary, findings: args.findings.map((f) => ({ ...f, path: f.path.replace(/^(\.|[ab])\//, "") })) };
      await keep("bloodroam.review", data, `review:${api.taskId}`);
      reviewing = false;
      emit({ type: "review", ...data });
      return { output: [{ type: "text", text: "Handed in." }], control: { terminate: true } };
    },
  });
  const reviewer = defineExtension({ name: "reviewer", tools: [report] });

  let reviewing = false;
  async function review() {
    if (reviewing) throw new Error("A review is already going on.");
    const { repo, files } = await changes(cwd);
    if (!repo || !files.length) throw new Error("There are no changes to review.");
    let text = "";
    const left = [];
    for (const f of files) {
      const one = text.length < MAX_DIFF ? (await diff(cwd, f.path)).diff : "";
      if (one && text.length + one.length <= MAX_DIFF) text += `${one}\n`; else left.push(f.path);
    }
    reviewing = true;
    try {
      const conversation = await harness().createConversation({ ownership: { kind: "ownerless" }, agent: agentOf(pick("reviewer"), [...lookTools, report]) }, context);
      const sent = await conversation.submit({ type: "input", content: `Review these uncommitted changes. Hand in what you find with report_findings.\n\n${text}${left.length ? `\nToo long to include, read them yourself:\n${left.join("\n")}` : ""}` }, context);
      sent.wait(context).then((settled) => {
        if (!reviewing) return;
        reviewing = false;
        emit({ type: "review", error: settled.status === "done" ? "The reviewer ended without a report." : `The review stopped: ${settled.detail ?? settled.reason}` });
      }).catch((err) => { reviewing = false; emit({ type: "review", error: err.message }); });
    } catch (err) { reviewing = false; throw err; }
  }

  return { scouts, reviewer, review, reviewing: () => reviewing, progress: (conversation, line) => progress.get(conversation)?.(line) };
}
