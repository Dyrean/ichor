import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

test("refreshing saved servers keeps an edited startup folder visible", async () => {
  const elements = {};
  const document = {
    body: { classList: { add() {}, toggle() {} } },
    getElementById(id) { return elements[id] ??= { replaceChildren() {}, select() {} }; },
  };
  const window = {};
  const state = { servers: [], home: "/home/me", folder: "/home/me/ichor" };
  const postMessage = (json) => {
    const { id, name } = JSON.parse(json);
    assert.equal(name, "state");
    window.ichorAnswer(id, true, state);
  };
  const script = readFileSync(new URL("../app/ui/app.js", import.meta.url), "utf8");
  window.webkit = { messageHandlers: { ichor: { postMessage } } };
  await runInNewContext(script, { window, document, KEY: "test", clearTimeout });
  assert.equal(elements.folder.value, "~/ichor");
  elements.change.onclick();
  elements.folder.value = "~/other";
  await window.refresh();
  assert.equal(elements.where.hidden, false);
  assert.equal(elements.folder.value, "~/other");
  assert.equal(elements.folder.required, true);
});
