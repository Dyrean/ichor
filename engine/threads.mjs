// Pi's side of the tools that work with other threads: listing, reading, starting and messaging them, timers, and a
// Captain's files. The server has them already, for every agent, so this only passes them on: what they do and how they
// are described is in `src/threads.blood`.
import { bool, num, obj, opt, str } from "@earendil-works/pi-schema";
import { defineExtension, defineTool } from "@earendil-works/pi-durable";
import { api } from "./api.mjs";

const KINDS = { string: str, boolean: bool, integer: num, number: num };

/** The parameters of a tool, from the JSON Schema the server describes them with. */
export function parametersOf({ properties = {}, required = [] }) {
  return obj(Object.fromEntries(Object.entries(properties).map(([name, p]) => {
    const kind = (KINDS[p.type] ?? str)(p.description ? { description: p.description } : undefined);
    return [name, required.includes(name) ? kind : opt(kind)];
  })));
}

export async function createThreads({ session, ask = api }) {
  let calls = 0;
  const call = async (method, params) => {
    const answer = await ask(`/api/sessions/${session}/mcp`, { jsonrpc: "2.0", id: ++calls, method, params });
    if (answer.error) throw new Error(answer.error.message);
    return answer.result;
  };
  const { tools } = await call("tools/list");
  const ours = new Map(tools.filter((t) => t._meta?.ichor).map((t) => [t.name, t]));
  const extension = defineExtension({
    name: "threads",
    tools: [...ours.values()].map((t) => defineTool({
      name: t.name,
      description: t.description,
      parameters: parametersOf(t.inputSchema),
      // Looking twice after a crash is harmless. Starting something twice is not.
      ...(t.annotations?.readOnlyHint && { replay: "safe" }),
      execute: async (args) => {
        const { content, isError } = await call("tools/call", { name: t.name, arguments: args });
        const text = content.map((c) => c.text).join("\n");
        if (isError) throw new Error(text);
        return { output: [{ type: "text", text }] };
      },
    })),
  });
  /** `kind(name)` is "free", "ask" or "change" for a tool of these, and undefined for any other. */
  return { extension, kind: (name) => ours.get(name)?._meta.ichor };
}
