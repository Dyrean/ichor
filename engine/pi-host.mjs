// Runs the user's Pi setup (extensions, MCP servers, skills, project instructions) on Pi Durable, by
// hosting Pi's own extension runner. Extensions that need the terminal UI do nothing here.
import { AsyncLocalStorage } from "node:async_hooks";
import * as pi from "@earendil-works/pi-coding-agent";
import { defineExtension, defineTool, hook, section, ToolTask } from "@earendil-works/pi-durable";

const json = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const textOf = (content) => (typeof content === "string" ? content : content.filter((c) => c.type === "text").map((c) => c.text).join("\n"));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Substitutes `/template args` the way Pi does. */
export function expandTemplate(text, prompts) {
  const [, name, rest] = /^\/(\S+)\s*([\s\S]*)$/.exec(text) ?? [];
  const template = prompts.find((p) => p.name === name);
  if (!template) return text;
  const args = [...rest.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
  return template.content
    .replace(/\$\{@:(\d+)(?::(\d+))?\}/g, (_, from, count) => args.slice(from - 1, count ? from - 1 + +count : undefined).join(" "))
    .replace(/\$(\d+)/g, (_, n) => args[n - 1] ?? "")
    .replace(/\$ARGUMENTS|\$@/g, () => args.join(" "));
}

/**
 * `host` is what the engine provides: `emit(record)`, `ask(request)`, `submit(text, whenBusy)`, `write(entry)`,
 * `idle()`, `abort()`, `compact(instructions)`, `model()`, `thinking()`, `setModel(model)`, `setThinking(level)`,
 * `contextUsage()`, `setHidden(tools)`, `waitForIdle()`.
 */
export async function createPiHost({ cwd, models, registry, builtinTools, workspaceContext, extensions: extensionPaths = [], host }) {
  const agentDir = pi.getAgentDir();
  // A repository must not run its own extensions here unless the user trusted it in Pi.
  const projectTrusted = new pi.ProjectTrustStore(agentDir).get(cwd) === true;
  const settings = pi.SettingsManager.create(cwd, agentDir, { projectTrusted });
  const loader = new pi.DefaultResourceLoader({
    cwd, agentDir, settingsManager: settings, noThemes: true, packageCommandOutput: "ignore",
    additionalExtensionPaths: extensionPaths,
    extensionFactories: [{ name: "mcp", builtin: true, factory: pi.createMcpExtension() }],
  });
  await loader.reload();

  const { extensions, runtime, errors } = loader.getExtensions();
  const sessions = pi.SessionManager.inMemory(cwd);
  const runner = new pi.ExtensionRunner(extensions, runtime, cwd, sessions, new pi.ModelRegistry(models));
  const { skills } = loader.getSkills();
  const { prompts } = loader.getPrompts();

  // ---- Tools ----
  const exposure = (def) => def.exposure ?? "direct";
  const extensionTools = () => runner.getAllRegisteredTools().map((t) => t.definition).filter((def) => exposure(def) !== "hidden");
  const known = new Set(builtinTools.map((t) => t.name));
  const active = new Set(known);
  let installed = [];

  function toDurable(def) {
    const kind = exposure(def);
    return defineTool({
      name: def.name,
      description: def.description,
      parameters: json(def.parameters),
      ...(def.outputSchema && { structuredOutputSchema: json(def.outputSchema) }),
      ...(def.namespace && { namespace: { name: def.namespace.name, description: def.namespace.description ?? def.namespace.name, instructions: def.namespace.instructions } }),
      ...(kind === "codemode" && { callers: ["tools"] }),
      ...(kind === "model-only" && { callers: ["model"] }),
      ...(kind === "deferred" && { deferred: true }),
      ...(def.prepareArguments && { prepareArguments: def.prepareArguments }),
      execute: async (args, api, context) => {
        const signal = context.abortSignal;
        const r = await def.execute(api.callId, args, signal, undefined, runner.createToolContext(api.callId, signal));
        return {
          output: r.content,
          details: json(r.details),
          structuredOutput: json(r.structuredContent),
          isError: r.isError === true,
          usage: r.usage,
          ...(r.terminate && { control: { terminate: true } }),
        };
      },
    });
  }

  function refreshTools() {
    const defs = extensionTools();
    for (const def of defs) {
      if (known.has(def.name)) continue;
      known.add(def.name);
      if (["direct", "model-only"].includes(exposure(def)) && def.defaultActive !== false) active.add(def.name);
    }
    installed = defs.map(toDurable);
    const pending = [...runtime.pendingNamespaces.values()].map(({ namespace: n }) => ({ name: n.name, description: n.description ?? n.name, pending: true }));
    registry.install(defineExtension({ name: "pi-extensions", tools: installed, namespaces: pending, hooks: [guards], sections }));
  }
  const applyActive = () => host.setHidden([...builtinTools, ...installed].filter((t) => !active.has(t.name) && (!t.callers || t.callers.includes("model")) && !t.deferred));

  // ---- Guards: an extension that blocks a call or redacts a result must never be skipped ----
  const guards = hook(ToolTask, {
    beforeTool: async (call) => {
      if (!runner.hasHandlers("tool_call")) return undefined;
      const input = structuredClone(call.arguments);
      try {
        const verdict = await runner.emitToolCall({ type: "tool_call", toolName: call.name, toolCallId: call.id, input });
        if (verdict?.block) return { block: verdict.reason || "Blocked by an extension" };
      } catch (err) {
        return { block: `An extension failed while checking this call: ${err.message ?? err}` };
      }
      return same(input, call.arguments) ? undefined : { arguments: json(input) };
    },
    afterTool: async (call, result) => {
      if (!runner.hasHandlers("tool_result")) return undefined;
      const content = result.output ?? [];
      let changed;
      try {
        changed = await runner.emitToolResult({
          type: "tool_result", toolName: call.name, toolCallId: call.id, input: call.arguments,
          content, details: result.details, structuredContent: result.structuredOutput, isError: result.isError === true, usage: result.usage,
        });
      } catch (err) {
        return { output: [{ type: "text", text: `Result withheld: an extension failed while checking it (${err.message ?? err}).` }], isError: true };
      }
      if (!changed) return undefined;
      const output = changed.content ?? content;
      let structuredOutput = changed.structuredContent ?? result.structuredOutput;
      // Scripts read bash output from here, so a redaction has to reach it as well.
      if (changed.structuredContent === undefined && !same(output, content) && typeof structuredOutput?.output === "string") {
        structuredOutput = { ...structuredOutput, output: textOf(output) };
      }
      return { ...result, output, structuredOutput: json(structuredOutput), details: json(changed.details ?? result.details), isError: changed.isError ?? result.isError };
    },
  });

  // ---- Prompt ----
  let extra = {};
  const sections = [
    section("preamble", () => "You are a coding assistant running inside Pi. Help people inspect files, run commands and change code. Prefer read, edit and write for files and bash for everything else. Be concise, and say plainly what you did and did not check. When a tool result says the tool was interrupted, Bloodroam restarted while it ran; nobody cancelled it. Check what it got done, run it again if that is safe, and carry on until the whole task is finished.", { tag: false }),
    section("workspace", () => workspaceContext || undefined),
    section("environment", () => `Working folder: ${cwd}\nPlatform: ${process.platform}`),
    section("project_instructions", () => loader.getAgentsFiles().agentsFiles.map((f) => `# ${f.path}\n\n${f.content}`).join("\n\n") || undefined),
    section("skills", () => pi.formatSkillsForPrompt(skills, "read").trim() || undefined),
  ];

  // ---- Browser UI for extensions ----
  const command = new AsyncLocalStorage();
  const show = (message, level = "info") => {
    if (command.getStore()) host.emit({ type: "command_output", message, level });
    // Shown by `/mcp`; too common to interrupt every new session with.
    else if (message.startsWith("MCP servers need attention")) console.error(message);
    else if (level !== "info") host.emit({ type: "extension_ui_request", method: "notify", message, notifyType: level });
  };
  const nothing = () => {};
  // Terminal-only features. The runner copies this object's own keys, so each needs an entry.
  const terminalOnly = [
    "setStatus", "setWorkingMessage", "setWorkingVisible", "setWorkingIndicator", "setHiddenThinkingLabel", "setWidget",
    "setFooter", "setHeader", "setTitle", "pasteToEditor", "setEditorText", "addAutocompleteProvider",
    "setEditorComponent", "getEditorComponent", "setToolsExpanded", "getTheme",
  ];
  const ui = {
    ...Object.fromEntries(terminalOnly.map((name) => [name, nothing])),
    setTheme: () => ({ success: false, error: "Themes are only available in the terminal" }),
    select: async (title, options) => (await host.ask({ method: "select", title, options }))?.value,
    confirm: async (title, message) => (await host.ask({ method: "confirm", title, message }))?.confirmed === true,
    input: async (title, placeholder) => (await host.ask({ method: "input", title, placeholder }))?.value,
    editor: async (title, prefill) => (await host.ask({ method: "editor", title, prefill }))?.value,
    notify: show,
    custom: async () => undefined,
    getEditorText: () => "",
    onTerminalInput: () => nothing,
    getAllThemes: () => [],
    getToolsExpanded: () => false,
    theme: new Proxy({}, { get: () => (...args) => String(args.at(-1) ?? "") }),
  };

  const commands = () => [
    ...runner.getRegisteredCommands().map((c) => ({ name: c.invocationName, description: c.description, source: "extension" })),
    ...prompts.map((p) => ({ name: p.name, description: p.description, source: "prompt" })),
    ...skills.map((s) => ({ name: `skill:${s.name}`, description: s.description, source: "skill" })),
  ];

  const whenBusy = (options) => (options?.deliverAs === "followUp" ? "followUp" : "steer");
  runner.bindCore({
    sendMessage: (message, options) => {
      const text = textOf(message.content);
      if (options?.triggerTurn || options?.deliverAs) host.submit(text, whenBusy(options));
      else host.write({ kind: "bloodroam.message", model: [{ role: "user", content: text, timestamp: Date.now() }] });
      if (message.display) show(text);
    },
    sendUserMessage: (content, options) => host.submit(textOf(content), whenBusy(options)),
    appendEntry: (customType, data) => {
      sessions.appendCustomEntry(customType, data);
      host.write({ kind: "bloodroam.extension-state", data: { customType, data: json(data) ?? null } });
    },
    appendUsage: nothing,
    setSessionName: nothing,
    getSessionName: () => undefined,
    setLabel: nothing,
    getActiveTools: () => [...active],
    getAllTools: () => [...builtinTools, ...extensionTools()].map((t) => ({
      // Tells Pi's MCP support that these reach its tools. Both wait for connecting servers themselves.
      ...(["codemode", "tool_search"].includes(t.name) && { reachesTools: () => [] }),
      name: t.name, description: t.description, parameters: t.parameters, exposure: t.exposure ?? "direct", namespace: t.namespace, sourceInfo: { path: "", source: "local", scope: "user", origin: "top-level" } })),
    getSettings: () => settings.getSettings(),
    setActiveTools: (names) => { active.clear(); for (const n of names) if (known.has(n)) active.add(n); applyActive(); },
    refreshTools,
    getCommands: commands,
    setModel: async (model) => { if (!models.hasConfiguredAuth(model.provider)) return false; await host.setModel(model); return true; },
    getThinkingLevel: host.thinking,
    setThinkingLevel: host.setThinking,
  }, {
    getModel: host.model,
    getScopedModels: () => [],
    isIdle: host.idle,
    isProjectTrusted: () => projectTrusted,
    getSignal: () => undefined,
    abort: host.abort,
    hasPendingMessages: () => false,
    shutdown: nothing,
    getContextUsage: host.contextUsage,
    compact: (options) => { host.compact(options?.customInstructions).then(options?.onComplete, options?.onError); },
    getSystemPrompt: () => "",
  });
  const cannot = async () => { show("That command switches sessions, which only works in Pi's terminal.", "warning"); return { cancelled: true }; };
  runner.bindCommandContext({ waitForIdle: host.waitForIdle, newSession: cannot, fork: cannot, navigateTree: cannot, switchSession: cannot, reload: async () => show("Restart Bloodroam to reload extensions.") });
  runner.setUIContext(ui, "rpc");
  runner.onError((e) => host.emit({ type: "server_error", message: `Extension ${e.extensionPath.split("/").slice(-2).join("/")}: ${e.error}` }));
  for (const e of errors) host.emit({ type: "server_error", message: `Extension failed to load: ${e.path}: ${e.error}` });

  refreshTools();

  return {
    settings,
    commands,
    /** Whether an extension's tool says it only looks. */
    readOnly: (name) => runner.getToolDefinition(name)?.annotations?.readOnlyHint === true,
    emit: (event) => runner.emit(event),
    /** Rebuilds what extensions see of the conversation, from Durable's transcript. */
    replay(entry) {
      if (entry.kind === "bloodroam.extension-state") sessions.appendCustomEntry(entry.data.customType, entry.data.data);
      else for (const m of entry.model ?? []) if (["user", "assistant", "toolResult"].includes(m.role)) sessions.appendMessage(m);
    },
    async start(reason) {
      await runner.emit({ type: "session_start", reason });
      refreshTools();
      applyActive();
      for (const { ready } of runtime.pendingNamespaces.values()) ready.catch(nothing).then(refreshTools);
    },
    isCommand: (text) => text.startsWith("/") && runner.getCommand(text.slice(1).split(/\s/, 1)[0]) !== undefined,
    runCommand: (text) => command.run(true, async () => {
      const [, name, args] = /^\/(\S+)\s*([\s\S]*)$/.exec(text);
      await runner.getCommand(name).handler(args, runner.createCommandContext());
    }),
    /** The text the model gets for a message, or undefined when an extension took it. */
    async prepare(text, busy) {
      const input = await runner.emitInput(text, undefined, "rpc", busy ? "steer" : undefined);
      if (input.action === "handled") return undefined;
      let prompt = input.action === "transform" ? input.text : text;
      const [, name, rest] = /^\/skill:(\S+)\s*([\s\S]*)$/.exec(prompt) ?? [];
      const skill = skills.find((s) => s.name === name);
      if (skill) {
        const { readFile } = await import("node:fs/promises");
        const body = (await readFile(skill.filePath, "utf8")).replace(/^---\n[\s\S]*?\n---\n/, "").trim();
        prompt = `<skill name="${skill.name}" location="${skill.filePath}">\nReferences are relative to ${skill.baseDir}.\n\n${body}\n</skill>${rest ? `\n\n${rest}` : ""}`;
      } else prompt = expandTemplate(prompt, prompts);
      if (!busy) {
        const before = await runner.emitBeforeAgentStart({ messageType: "user", prompt }, { cwd, skills, selectedTools: [...active], sections: {}, contextFiles: loader.getAgentsFiles().agentsFiles });
        const o = before.systemPromptOptions;
        extra = { ...o.sections, ...(o.appendSystemPrompt && { append: o.appendSystemPrompt }), ...(o.forceSystemPrompt && { override: o.forceSystemPrompt }) };
        for (const m of before.messages) await host.write({ kind: "bloodroam.message", model: [{ role: "user", content: textOf(m.content), timestamp: Date.now() }] });
      }
      return prompt;
    },
    /** Prompt sections extensions added for this run. */
    instructions: () => Object.entries(extra).map(([key, text]) => `<${key}>\n${text}\n</${key}>`).join("\n\n"),
    async stop() {
      await runner.emit({ type: "session_shutdown", reason: "quit" });
      await models.settleCredentialWrites();
    },
  };
}
