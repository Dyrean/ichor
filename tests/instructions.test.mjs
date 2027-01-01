import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const app = readFileSync(new URL("../web/app.js", import.meta.url), "utf8");
const draw = app.slice(app.indexOf("async function drawInstructions"), app.indexOf("async function drawImports"));

test("instruction drafts stay with their folder and refreshing never writes", async () => {
  const el = (tag, props = {}, ...kids) => ({
    tag, ...props, kids, classList: { add() {} }, value: props.value ?? "",
    append(...more) { this.kids.push(...more); },
    replaceChildren(...all) { this.kids = all; },
  });
  const box = el("div");
  const all = (node) => typeof node === "string" ? [] : [node, ...node.kids.flatMap(all)];
  const find = (match) => all(box).find(match);
  const sessions = [{ id: "a", cwd: "/one" }, { id: "b", cwd: "/two" }];
  const writes = [];
  const api = async (url, options) => {
    if (options) writes.push(options.body);
    const id = options?.body.session ?? url.split("=")[1];
    const folder = sessions.find((s) => s.id === id).cwd;
    const project = writes.findLast((w) => w.session === id)?.text ?? "";
    return { folder, project, workspace: "", pending: project, effective: project };
  };
  const render = runInNewContext(draw + "\ndrawInstructions", {
    el, guard: (f) => f, sessions, projectOf: (s) => s.cwd, titleOf: (s) => s.id,
    harnessInfo: () => ({ name: "Codex" }), newFolder: "/one", api, Map,
  });
  await render(box);
  const project = () => find((n) => n.ariaLabel === "Project instructions");
  const picker = find((n) => n.tag === "select");
  project().value = "Use tabs";
  project().oninput();
  picker.value = "b";
  await picker.onchange();
  assert.equal(project().value, "");
  picker.value = "a";
  await picker.onchange();
  await find((n) => n.textContent === "Refresh").onclick({ type: "click" });
  assert.equal(writes.length, 0);
  assert.equal(project().value, "Use tabs");
  await find((n) => n.textContent === "Save" && !n.disabled).onclick();
  assert.deepEqual({ ...writes[0] }, { session: "a", scope: "project", text: "Use tabs" });
  assert.equal(find((n) => n.tag === "pre").textContent, "Use tabs");
});
