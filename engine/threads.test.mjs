import assert from "node:assert/strict";
import { test } from "node:test";
import { createThreads } from "./threads.mjs";
import { needsPerson } from "./permissions.mjs";

const LIST = [
  { name: "read_thread", description: "Read", _meta: { ichor: "free" }, annotations: { readOnlyHint: true }, inputSchema: { type: "object", properties: { thread: { type: "string" } }, required: ["thread"] } },
  { name: "start_thread", description: "Start", _meta: { ichor: "ask" }, inputSchema: { type: "object", properties: { task: { type: "string" }, report: { type: "boolean" } }, required: ["task"] } },
  { name: "create_artifact", description: "Pi has its own", inputSchema: { type: "object", properties: {} } },
];

test("Pi gets the server's thread tools, and only those", async () => {
  const sent = [];
  const ask = async (path, body) => {
    sent.push([path, body]);
    if (body.method === "tools/list") return { result: { tools: LIST } };
    return body.params.name === "read_thread" ? { result: { content: [{ type: "text", text: "said" }] } } : { result: { isError: true, content: [{ type: "text", text: "no" }] } };
  };
  const { extension: { tools }, kind } = await createThreads({ session: "s1", ask });
  assert.deepEqual(tools.map((t) => t.name), ["read_thread", "start_thread"]);
  assert.deepEqual(["read_thread", "start_thread", "create_artifact"].map(kind), ["free", "ask", undefined]);
  assert.equal(tools[0].replay, "safe");
  assert.notEqual(tools[1].replay, "safe");
  assert.equal((await tools[0].execute({ thread: "x" })).output[0].text, "said");
  assert.equal(sent[1][0], "/api/sessions/s1/mcp");
  await assert.rejects(tools[1].execute({ task: "x" }), /no/);
});

test("looking at threads is free, starting them is not when Pi has to ask", () => {
  const need = (name, mode) => needsPerson({ mode, name, args: {}, cwd: "/tmp", readOnly: ["read_thread", "list_threads"].includes(name) });
  assert.equal(need("read_thread", "ask"), undefined);
  assert.equal(need("list_threads", "ask"), undefined);
  assert.ok(need("start_thread", "ask"));
  assert.ok(need("bring_in_thread", "ask"));
  assert.equal(need("start_thread", "edit"), undefined);
});
