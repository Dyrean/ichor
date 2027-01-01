import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const js = readFileSync(new URL("../web/app.js", import.meta.url), "utf8");
const block = (start, end) => js.slice(js.indexOf(start), js.indexOf(end, js.indexOf(start)));
function pickerFor(role, saved, sessions) {
  const state = { saved };
  const input = { value: "Draft", focus() {} };
  const me = { role };
  const env = {
    sessions, me, input, draftFolder: null, draftModel: null, keepHarness() {}, drawBar() {}, view: { kind: "home" }, ownCopy: () => false,
    canDecide: () => ["owner", "editor"].includes(role),
    picker: { SIGNS: {}, choice: (o) => o, heading: (title) => ({ title }), close() {} },
    folderName: (f) => f, drawNow() {}, $: () => ({ firstChild: true }),
    chip: (_, label, menu) => Object.assign(state, { label, choices: menu() }),
    localStorage: { getItem: () => state.saved, setItem: (_, v) => { state.saved = v; } },
  };
  runInNewContext(block("const startScratch =", "const threadIn =") +
    block("const OTHER =", "const bloodFlows =") + "\ndrawHome()", env);
  return state;
}

test("No project is a one-off choice that excludes scratch paths and keeps the last project", () => {
  const state = pickerFor("owner", "/work", [{ id: "a", cwd: "/work" }, { id: "b", cwd: "/hidden", scratch: 1 }]);
  assert.equal(state.label.text, "/work");
  assert(!state.choices.some((c) => c.value === "/hidden"));
  state.choices.find((c) => c.value === "scratch").pick();
  assert.equal(state.label.text, "No project");
  assert.equal(state.saved, "/work");
  state.choices.find((c) => c.value === "/work").pick();
  assert.equal(state.label.text, "/work");
});

test("the starter thread does not make the server folder the default for new owners", () => {
  const starter = [{ id: "sess_welcome", cwd: "/server" }];
  assert.equal(pickerFor("owner", null, starter).label.text, "No project");
  const guest = pickerFor("guest", null, starter);
  assert(!guest.choices.some((c) => c.value === "scratch"));
});
