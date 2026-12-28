import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseModel, createLent, lenderOf } from "./lent.mjs";
import { pack } from "./wire.mjs";

const host = { provider: "openai", id: "big" };
const ali = { provider: "lent-7", id: "x/one" };
const eve = { provider: "lent-8", id: "x/two" };

test("nobody spends another person's model", () => {
  const pick = (o) => chooseModel({ own: [], fallback: host, ...o });
  assert.equal(pick({ sender: 7, wanted: ali, current: host }), ali);
  assert.equal(pick({ sender: 7, wanted: eve, current: host }), host); // asked for Eve's
  assert.equal(pick({ sender: 1, current: ali }), host); // the host goes on after Ali
  assert.equal(pick({ sender: 7, ownOnly: true, wanted: host, current: eve, own: [ali] }), ali);
  assert.equal(pick({ sender: 0, wanted: ali, current: host }), ali); // a lead's task for its helper
  assert.throws(() => pick({ sender: 7, ownOnly: true, current: host }), /none is connected/);
  assert.equal(lenderOf(host), undefined);
});

/** A pretend ModelRuntime, and what the engine told the server. */
function setup(options) {
  const said = [];
  let provider;
  const models = { registerProvider: (_, p) => { provider = p; }, unregisterProvider() {}, getModel: (p, id) => ({ provider: p, id, api: provider.api }) };
  const lent = createLent({ models, emit: (e) => said.push(e), ...options });
  lent.update([{ id: 7, name: "Ali", models: [{ id: "x/one", name: "One" }] }]);
  const call = (signal) => provider.streamSimple(lent.models()[0], { messages: [] }, { reasoning: "low", signal, onPayload() {} });
  return { said, lent, call };
}
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

test("an answer arrives whole, credited to its lender", async () => {
  const { said, lent, call } = setup();
  const stream = call();
  assert.deepEqual([said[0].type, said[0].person, said[0].options], ["model_call", 7, { reasoning: "low" }]);
  const partial = { content: [{ type: "text", text: "" }, { type: "toolCall", id: "c", name: "read", arguments: { path: "a" } }] };
  const events = [
    { type: "start", partial }, { type: "text_start", contentIndex: 0, partial }, { type: "text_delta", contentIndex: 0, delta: "Hel", partial }, { type: "text_delta", contentIndex: 0, delta: "lo", partial },
    { type: "toolcall_start", contentIndex: 1, partial }, { type: "toolcall_delta", contentIndex: 1, delta: "{", partial }, { type: "toolcall_end", contentIndex: 1, partial },
    { type: "done", reason: "toolUse", message: { role: "assistant", content: [], provider: "x", model: "one", usage: {}, stopReason: "toolUse" } },
  ];
  lent.receive({ callId: said[0].callId, events: JSON.parse(JSON.stringify(events.map(pack).filter(Boolean))) });
  const got = [];
  for await (const e of stream) got.push(e);
  assert.equal(got.find((e) => e.type === "toolcall_end").partial.content[0].text, "Hello");
  assert.deepEqual(got.find((e) => e.type === "toolcall_end").toolCall.arguments, { path: "a" });
  assert.deepEqual([(await stream.result()).provider, (await stream.result()).model], ["lent-7", "x/one"]);
});

test("waits for someone who is away, then says so", async () => {
  const { said, lent, call } = setup({ wait: 30, every: 10 });
  const stream = call();
  const away = () => lent.receive({ callId: said.at(-1).callId, events: [{ type: "away" }] });
  away();
  await tick(20);
  assert.equal(said.length, 2); // asked again
  await tick(20);
  away();
  assert.match((await stream.result()).errorMessage, /Ali's computer isn't connected/);
});

test("stopping reaches the lender", async () => {
  const { said, call } = setup();
  const stop = new AbortController();
  const stream = call(stop.signal);
  stop.abort();
  assert.equal((await stream.result()).stopReason, "aborted");
  assert.equal(said.at(-1).type, "model_cancel");
});
