import assert from "node:assert/strict";
import { test } from "node:test";
import { liveEvents, partialEvents, settledEvent } from "./live.mjs";
import { expandTemplate } from "./pi-host.mjs";

const inner = (events) => events.map((e) => e.assistantMessageEvent);

test("a growing message is sent as deltas", () => {
  const before = { content: [{ type: "text", text: "Hel" }] };
  const after = { content: [{ type: "text", text: "Hello" }, { type: "toolCall", id: "c1", name: "bash", arguments: {} }] };
  assert.deepEqual(inner(partialEvents(before, after)), [
    { type: "text_delta", contentIndex: 0, delta: "lo" },
    { type: "toolcall_start", contentIndex: 1, id: "c1", toolName: "bash" },
  ]);
});

test("rewritten text replaces what was sent", () => {
  const events = partialEvents({ content: [{ type: "text", text: "abc" }] }, { content: [{ type: "text", text: "xyz" }] });
  assert.deepEqual(inner(events), [{ type: "text_end", contentIndex: 0, content: "xyz" }]);
});

test("a run that was already going is announced to a new process", () => {
  const live = { run: { turns: 1 }, tools: [{ callId: "c1", name: "bash", status: "running", output: "a\n" }] };
  assert.deepEqual(liveEvents({}, live).map((e) => e.type), ["agent_start", "tool_execution_start", "tool_execution_update"]);
  assert.deepEqual(liveEvents(live, live), []);
});

test("a retried answer starts a new message", () => {
  const message = (text) => ({ timestamp: 1, content: [{ type: "text", text }] });
  const events = liveEvents({ run: {}, generation: { attempt: 1, message: message("half") } }, { run: {}, generation: { attempt: 2, message: message("half again") } });
  assert.equal(events[0].type, "message_start");
  assert.equal(events.at(-1).assistantMessageEvent.delta, "half again");
});

test("how a run ended", () => {
  assert.deepEqual(settledEvent({}), { type: "agent_settled", aborted: false, error: "" });
  assert.equal(settledEvent({ runFailure: { reason: "aborted" } }).aborted, true);
  assert.equal(settledEvent({ runFailure: { reason: "model_error", detail: "429" } }).error, "429");
  assert.match(settledEvent({ runFailure: { reason: "no_model" } }).error, /Sign in/);
});

test("prompt templates take arguments", () => {
  const prompts = [{ name: "fix", content: "Fix $1 in $2. All: $@. Rest: ${@:2}" }];
  assert.equal(expandTemplate('/fix "the bug" app.js', prompts), "Fix the bug in app.js. All: the bug app.js. Rest: app.js");
  assert.equal(expandTemplate("/other x", prompts), "/other x");
});
