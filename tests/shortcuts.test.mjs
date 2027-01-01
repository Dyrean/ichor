import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const app = readFileSync(new URL("../web/app.js", import.meta.url), "utf8");
function shortcuts(platform, overrides = {}) {
  const buttons = {}, calls = [];
  let dispatch;
  const env = {
    navigator: { platform }, localStorage: { getItem: () => JSON.stringify(overrides) },
    $: (id) => buttons[id] ??= { click: () => calls.push(id) },
    addEventListener: (_, fn) => { dispatch = fn; },
    me: {}, document: { querySelector: () => null }, picker: { close() {} },
    canWrite: () => true, canDecide: () => true, view: { kind: "chat" },
    startThread: () => calls.push("new"), startScratch: () => calls.push("scratch"),
    openSearch: () => calls.push("search"), togglePanel() {},
  };
  runInNewContext(app.slice(app.indexOf("const bindings ="), app.indexOf("function drawShortcuts(")), env);
  const press = (key, mods = {}) => dispatch({ key, ctrlKey: true, getModifierState: () => false, preventDefault() {}, ...mods });
  return { buttons, calls, press };
}

test("thread and file shortcuts agree with hints and ignore auto-repeat", () => {
  const { buttons, calls, press } = shortcuts("Linux");
  assert.equal(buttons["new-thread"].title, "New thread (Ctrl+N)");
  assert.equal(buttons["files-toggle"].title, "Files (Ctrl+Shift+E)");
  press("n");
  press("n", { repeat: true });
  press("N", { shiftKey: true });
  press("E", { shiftKey: true });
  press("n", { ctrlKey: false, altKey: true });
  assert.deepEqual(calls, ["new", "scratch", "files-toggle", "new"]);
});

test("custom assignments win over new defaults and macOS displays Cmd", () => {
  const { buttons, calls, press } = shortcuts("MacIntel", { search: ["Mod+N"] });
  assert.equal(buttons.find.title, "Search (Cmd+N)");
  assert.equal(buttons["new-thread"].title, "New thread (Alt+N)");
  press("n", { ctrlKey: false, metaKey: true });
  assert.deepEqual(calls, ["search"]);
});
