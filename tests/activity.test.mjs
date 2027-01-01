import assert from "node:assert/strict";
import { test } from "node:test";
import { activityName, fold } from "../web/activity.js";

function call(key, name, extra = {}) {
  return { key, step: true, cls: "step", summary: "Action",
    did: { tool: activityName(name), add: 0, del: 0, ...extra } };
}

test("one group summarizes mixed agents, unique edited paths and actual diff counts", () => {
  const calls = [call("a", "Read"), call("b", "grep"), call("c", "execute"), call("d", "Bash"),
    call("e", "Edit", { path: "main", add: 3 }), call("f", "write", { path: "main", del: 2 })];
  const result = fold(calls);
  assert.equal(result.length, 1);
  assert.deepEqual(result[0].children, calls);
  assert.match(result[0].summary, /1 read · 1 search · 2 commands · 1 file changed/);
  assert.match(result[0].summary, /\+3.*−2/);
});

test("a reply, instructions, or permission prompt always interrupts grouping", () => {
  const a = call("a", "bash"), b = call("b", "read");
  for (const boundary of [{ cls: "md" }, { cls: "permission" }, { step: true, alone: true }]) {
    assert.deepEqual(fold([a, boundary, b]), [a, boundary, b]);
  }
});

test("failures stay visible and missing file paths never imply one changed file", () => {
  const steps = [call("a", "edit", { failed: true }), call("b", "edit")];
  const [group] = fold(steps);
  assert.match(group.summary, /2 edits/);
  assert.match(group.summary, /1 failed/);
  assert.equal(fold([call("z", "read"), call("x", "read"), { cls: "md" }, ...steps]).at(-1).key, group.key);
});

test("a running call stays visible when another parallel call finishes first", () => {
  const running = { ...call("a", "bash"), cls: "step run", summary: '<span class="verb">Running</span><span class="stat"></span>' };
  const [group] = fold([running, call("b", "read")]);
  assert.match(group.summary, /Running.*2 steps/);
  assert.match(group.cls, /run/);
});
