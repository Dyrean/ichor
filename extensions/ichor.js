// Ichor's part inside Pi, which only runs JavaScript there. It decides nothing itself: `src/pi.blood` does.
// It is loaded with `pi --mode rpc --extension`, next to the person's own extensions.

// Read once, and then out of reach of the commands Pi runs. A reload of the extensions finds them here again.
const own = (globalThis[Symbol.for("ichor")] ??= { url: process.env.ICHOR_MCP_URL, key: process.env.ICHOR_MCP_TOKEN, servers: JSON.parse(process.env.ICHOR_PLUGIN_SERVERS || "[]") });
delete process.env.ICHOR_MCP_URL;
delete process.env.ICHOR_MCP_TOKEN;
delete process.env.ICHOR_PLUGIN_SERVERS;

export default function (pi) {
  if (own.url) {
    pi.registerMcpServer("ichor", {
      url: own.url,
      headers: { Authorization: `Bearer ${own.key}` },
      exposure: "direct",
      description: "Ichor, where this session runs: other threads and agents, plans, artifacts, boards and notes",
    });
  }

  for (const { name, command, args } of own.servers) pi.registerMcpServer(name, { command, args });

  // Ichor sends no prompt before it has seen this, so nothing ever runs without the check below.
  pi.on("session_start", (_event, ctx) => ctx.ui.setStatus("ichor", "ready"));

  pi.on("tool_call", async (event, ctx) => {
    const readOnly = pi.getAllTools().find((t) => t.name === event.toolName)?.annotations?.readOnlyHint === true;
    const said = await ctx.ui.input("ichor:tool", JSON.stringify({ tool: event.toolName, args: event.input, readOnly }));
    if (said !== "yes") return { block: true, reason: said || "This was stopped." };
  });

  // Where each run began, so an undo can go back to it. Pi then no longer knows what came after.
  const marks = (ctx) => ctx.sessionManager.getEntries().filter((e) => e.type === "custom" && e.customType === "ichor.run");
  const command = (name, handler) => pi.registerCommand(name, { description: "Used by Ichor", handler });
  command("ichor-run", async (run) => { pi.appendEntry("ichor.run", { run }); });
  command("ichor-back", async (run, ctx) => {
    const mark = marks(ctx).find((e) => e.data.run === run);
    if (mark) await ctx.navigateTree(mark.id);
    ctx.ui.setStatus("ichor.back", mark ? "done" : "unknown");
  });
  command("ichor-forth", async (run, ctx) => {
    const mark = marks(ctx).find((e) => e.data.run === run);
    if (!mark) return;
    // The newest of what grew from there.
    const after = new Set([mark.id]);
    let last = mark.id;
    for (const e of ctx.sessionManager.getEntries()) if (after.has(e.parentId)) { after.add(e.id); last = e.id; }
    await ctx.navigateTree(last);
  });
}
