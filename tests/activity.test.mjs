import assert from "node:assert/strict";
import { test } from "node:test";
import { activityName, extractToolPath, fold, parseInlineScript, sameOutput, summarizeToolArg } from "../web/activity.js";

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

test("inline scripts parse into their real language and summarize cleanly", () => {
  const py = 'python3 -c "\nimport urllib.request, json\nprint(1)\n"';
  const parsed = parseInlineScript(py);
  assert.equal(parsed.lang, "python");
  assert.equal(parsed.header, "python3 -c");
  assert.equal(parsed.code, "import urllib.request, json\nprint(1)");
  assert.equal(summarizeToolArg("bash", py), "python3 -c import urllib.request, json");

  const heredoc = "python3 - <<'EOF'\nimport sys\nprint(sys.version)\nEOF";
  const hd = parseInlineScript(heredoc);
  assert.equal(hd.lang, "python");
  assert.equal(hd.code, "import sys\nprint(sys.version)");
  assert.equal(summarizeToolArg("bash", heredoc), "python3 - <<'EOF' import sys");

  assert.equal(parseInlineScript("git status"), null);
  assert.equal(summarizeToolArg("bash", "git status"), "git status");
});

test("tool summaries clean up ACP paths, escaped quotes and echoed outputs", () => {
  assert.equal(summarizeToolArg("read", "File ../../../../.gemini/antigravity-cli/mcp/ichor/render_widget.json"), "…/.gemini/antigravity-cli/mcp/ichor/render_widget.json");
  assert.equal(extractToolPath("read", {}, "File ../../../../.gemini/antigravity-cli/mcp/ichor/render_widget.json"), "../../../../.gemini/antigravity-cli/mcp/ichor/render_widget.json");
  assert.equal(summarizeToolArg("grep", '\\"SPCX\\" stock price'), '"SPCX" stock price');
  assert.equal(sameOutput("echo hi\n", "  echo hi  "), true);
  assert.equal(sameOutput("echo hi", "hi"), false);
});
